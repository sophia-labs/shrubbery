/**
 * REAL INTEGRATION: the comments of a document, read from its room on gardend and kept up with whoever changes them.
 *
 * Nothing here has an editor or a page. "Another client" is another MCP session on the same engine, or a second
 * connection to the room.
 */
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket as NodeWebSocket } from 'ws'
import type * as Y from 'yjs'
import { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import { createDocumentComments, type DocumentComments, type DocumentCommentsService } from '@shrubbery/runtime/editor-services/document-comments'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GARDEN_BIN = resolveGardendBin()
const GRAPH = 'commented'
const heard = { timeout: 10_000 }

const ids = ({ list }: DocumentComments) => list.map(({ id }) => id).sort()
const blocks = (doc: Y.Doc) => doc.getXmlFragment('content').toArray() as Y.XmlElement[]
/** The passages that carry a comment's mark, as this copy of the room has them. */
const marked = (doc: Y.Doc, commentId: string): string[] => blocks(doc)
  .flatMap((block) => block.toArray() as Y.XmlText[])
  .flatMap((text) => text.toDelta() as { insert: string; attributes?: { commentMark?: { commentId?: string } } }[])
  .filter(({ attributes }) => attributes?.commentMark?.commentId === commentId)
  .map(({ insert }) => insert)

describe('REAL INTEGRATION: the comments of a document', () => {
  let cell: GardendCell
  let contract: GardendContract
  let elsewhere: LoopbackMcpClient
  let pool: EditorRoomPool
  let service: DocumentCommentsService

  const open = async (documentId: string) => {
    const lease = service.acquire(GRAPH, documentId)
    await expect.poll(() => lease.comments.ready, heard).toBe(true)
    return lease
  }
  /** A comment on a passage, made by a tool: gardend writes the entry and marks the words. */
  const comment = async (doc: Y.Doc, documentId: string, commentId: string, find: string) => {
    const block = blocks(doc).find((each) => each.toString().includes(find))!
    await elsewhere.toolsCall('edit_comment', {
      graphId: GRAPH, documentId, commentId, action: 'set', text: `On ${find}`, blockId: block.getAttribute('data-block-id'), find,
    })
  }

  beforeAll(async () => {
    if (!existsSync(GARDEN_BIN)) {
      throw new Error(`gardend binary not found at ${GARDEN_BIN}. This test REQUIRES the real binary (set GARDEN_BIN).`)
    }
    cell = await spawnGardend({ readyTimeoutMs: 60_000 })
    const transport = { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' }
    contract = createGardendContract({ transport, crdtWebSocketPolyfill: NodeWebSocket as never })
    elsewhere = new LoopbackMcpClient(transport)
    pool = new EditorRoomPool(contract.crdt)
    service = createDocumentComments({ pool, viewerIds: () => ['owner'], hasText: (_graphId, documentId) => documentId !== 'board' })
    await elsewhere.toolsCall('create_graph', { graph_id: GRAPH, title: 'Commented' })
    for (const documentId of ['a', 'b']) {
      await elsewhere.toolsCall('create_document', { graphId: GRAPH, documentId, title: `Note ${documentId}` })
      await elsewhere.toolsCall('write_document', {
        graphId: GRAPH, documentId, format: 'xml', awaitDurable: true,
        content: '<paragraph>The low marsh floods on every tide.</paragraph><paragraph>The panne is saltier than the sea.</paragraph>',
      })
    }
  })
  afterAll(async () => { await cell?.kill() })

  it('shares one reading, opens no room for what has no text, and lets the room go', async () => {
    const first = await open('a')
    const second = service.acquire(GRAPH, 'a')
    expect(second.comments).toBe(first.comments)
    expect(first.comments.list).toEqual([])
    const board = service.acquire(GRAPH, 'board')
    expect(board.comments).toMatchObject({ ready: true, list: [] })
    expect(board.comments.update('c', { text: 'x' })).toBe(false)
    expect(pool.snapshot().rooms.map(({ kind, refCount }) => [kind, refCount])).toEqual([['doc', 1]])
    board.release()
    first.release()
    first.release()
    expect(pool.snapshot().attachmentCount).toBe(1)
    second.release()
    expect(pool.snapshot().attachmentCount).toBe(0)
  })

  it('hears a comment that a tool makes, resolves and deletes, and its deletion here leaves no mark in the room', async () => {
    const room = pool.acquire({ kind: 'doc', graphId: GRAPH, docId: 'a' }, 'the-test')
    const doc = room.provider.doc as Y.Doc
    const { comments, release } = await open('a')
    let told = 0
    comments.subscribe(() => { told += 1 })

    await comment(doc, 'a', 'c1', 'every tide')
    await expect.poll(() => ids(comments), heard).toEqual(['c1'])
    expect(told).toBeGreaterThan(0)
    expect(comments.list[0]).toMatchObject({ text: 'On every tide', quotedText: 'every tide', resolved: false, forViewer: true })
    expect(comments.list).toBe(comments.list)
    await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'c1', action: 'resolve' })
    await expect.poll(() => comments.list[0]?.resolved, heard).toBe(true)

    await comment(doc, 'a', 'c2', 'saltier')
    await expect.poll(() => marked(doc, 'c2'), heard).toEqual(['saltier'])
    comments.point('c2')
    await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'c2', action: 'delete' })
    await expect.poll(() => ids(comments), heard).toEqual(['c1'])
    expect(comments.pointed).toBeNull()
    await expect.poll(() => marked(doc, 'c2'), heard).toEqual([])

    expect(marked(doc, 'c1')).toEqual(['every tide'])
    expect(comments.remove('c1')).toEqual({ existed: true, marked: true })
    // Read by the engine, so it is the room that holds it and not only this copy.
    await expect.poll(async () => {
      const read = JSON.stringify(await elsewhere.toolsCall('read_document', { graphId: GRAPH, documentId: 'a', format: 'xml' }))
      return read.includes('every tide') && !/commentMark|c1/.test(read)
    }, heard).toBe(true)
    release()
    room.release()
  })

  it('writes what a person does, and keeps their unsaved words after everyone has gone', async () => {
    const first = await open('b')
    const base = { author: 'Owner', authorId: 'owner', createdAt: 1, updatedAt: 1, resolved: false }
    first.comments.set('h', { ...base, text: '', kind: 'highlight', color: 'green', quotedText: 'low marsh' })
    expect(first.comments.edit('h', 'Which one?')).toBe(true)
    expect(first.comments.list[0]).toMatchObject({ text: 'Which one?', color: 'green' })
    expect(first.comments.list[0]!.kind).toBeUndefined()
    expect(first.comments.resolve('h', true)).toBe(true)
    expect(first.comments.entry('h')!.updatedAt).toBeGreaterThan(1)
    expect(first.comments.edit('gone', 'x')).toBe(false)
    first.comments.draft = { commentId: 'h', text: 'Which one, th' }
    first.release()

    const again = await open('b')
    expect(again.comments).not.toBe(first.comments)
    expect(again.comments.draft).toEqual({ commentId: 'h', text: 'Which one, th' })
    expect(again.comments.list[0]).toMatchObject({ id: 'h', text: 'Which one?', resolved: true })
    again.release()
  })
})
