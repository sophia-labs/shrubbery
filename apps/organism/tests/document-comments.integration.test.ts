/**
 * REAL INTEGRATION: the comments of a document, read from its room on gardend and kept up with whoever changes them.
 *
 * Nothing here has an editor or a page. "Another client" is another MCP session on the same engine, or a second
 * connection to the room.
 */
import { existsSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket as NodeWebSocket } from 'ws'
import type * as Y from 'yjs'
import type { MnCommentsPanel } from '@shrubbery/components/comments-panel'
import { CommandRegistryImpl, createContextChannels, createShellNavigation, type NavigationRequest } from '@shrubbery/nucleus'
import { createValidatedLayoutDocument } from '@shrubbery/nucleus/layout'
import { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import { createDocumentComments, type DocumentComments, type DocumentCommentsService } from '@shrubbery/runtime/editor-services/document-comments'
import { FaceRegistry } from '@shrubbery/runtime/layout/face-registry'
import { createDocCommentsFace, createDocCommentsResourceAdapter, type DocCommentsPage, type DocCommentsResourceOptions } from '@shrubbery/runtime/layout/faces/doc-comments-face'
import { createLeafHosts } from '@shrubbery/runtime/layout/leaf-host'
import { LayoutResourceBroker } from '@shrubbery/runtime/layout/resource-broker'
import { LayoutSurfaceController } from '@shrubbery/runtime/layout/surface-host'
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

    await comment(doc, 'a', 'on-tide', 'every tide')
    await expect.poll(() => ids(comments), heard).toEqual(['on-tide'])
    expect(told).toBeGreaterThan(0)
    expect(comments.list[0]).toMatchObject({ text: 'On every tide', quotedText: 'every tide', resolved: false, forViewer: true })
    expect(comments.list).toBe(comments.list)
    await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'on-tide', action: 'resolve' })
    await expect.poll(() => comments.list[0]?.resolved, heard).toBe(true)

    await comment(doc, 'a', 'on-panne', 'saltier')
    await expect.poll(() => marked(doc, 'on-panne'), heard).toEqual(['saltier'])
    comments.point('on-panne')
    await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'on-panne', action: 'delete' })
    await expect.poll(() => ids(comments), heard).toEqual(['on-tide'])
    expect(comments.pointed).toBeNull()
    await expect.poll(() => marked(doc, 'on-panne'), heard).toEqual([])

    expect(marked(doc, 'on-tide')).toEqual(['every tide'])
    // Read by the engine, so it is the room that holds it and not only this copy. Its answer carries block ids of
    // random hex, so what is looked for is an id that hex cannot spell.
    const read = async () => JSON.stringify(await elsewhere.toolsCall('read_document', { graphId: GRAPH, documentId: 'a', format: 'xml' }))
    await expect.poll(read, heard).toContain('on-tide')
    expect(comments.remove('on-tide')).toEqual({ existed: true, marked: true })
    await expect.poll(read, heard).not.toMatch(/commentMark|on-tide/)
    expect(await read()).toContain('every tide')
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
    again.comments.draft = null
    again.release()
  })

  it('says that a document cannot be reached, and reads it once it is there', async () => {
    const { comments, release } = service.acquire(GRAPH, 'later')
    expect(comments.problem).toBeNull()
    await expect.poll(() => comments.problem, heard).toBe('unreachable')
    expect(comments.ready).toBe(false)
    await elsewhere.toolsCall('create_document', { graphId: GRAPH, documentId: 'later', title: 'Later' })
    await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'later', commentId: 'here', action: 'set', text: 'Here now' })
    await expect.poll(() => [comments.ready, comments.problem, ids(comments)], { timeout: 20_000 }).toEqual([true, null, ['here']])
    release()
  })

  describe('the leaf', () => {
    const closers: (() => Promise<void> | void)[] = []
    const base = { author: 'Owner', authorId: 'owner', createdAt: 1, updatedAt: 1, resolved: false }
    afterEach(async () => {
      for (const close of closers.splice(0).reverse()) await close()
      const { comments, release } = await open('a')
      for (const { id } of comments.list) comments.remove(id)
      comments.draft = null
      release()
    })

    /** A page with this one leaf on it, following the open document. */
    async function mount(documentId: string | null, { page, canChange = () => true }: { page?: DocCommentsPage; canChange?: DocCommentsResourceOptions['canChange'] } = {}) {
      const stage = document.createElement('div')
      document.body.append(stage)
      const context = createContextChannels()
      const navigations: NavigationRequest[] = []
      const show = (id: string | null) => context.set('active-document', id === null ? null : { kind: 'document', graphId: GRAPH, documentId: id })
      const navigation = createShellNavigation({ document(request) {
        navigations.push(request)
        return { status: 'opened', leafId: null }
      } })
      const hosts = createLeafHosts({ shell: { context, navigation, commands: new CommandRegistryImpl() } })
      const registry = new FaceRegistry()
      registry.register(createDocCommentsFace({ loadPanel: () => import('@shrubbery/components/comments-panel') }))
      registry.seal()
      const broker = new LayoutResourceBroker()
      broker.registerAdapter(createDocCommentsResourceAdapter({ comments: service, canChange, ...(page ? { page } : {}) }))
      show(documentId)
      const now = new Date().toISOString()
      const layout = createValidatedLayoutDocument({
        schemaVersion: 1, layoutId: 'comments', scope: 'session', graphId: null, rootNodeId: 'leaf', createdAt: now, updatedAt: now,
        nodes: { leaf: { kind: 'leaf', id: 'leaf', descriptorRevision: 0, descriptor: { schemaVersion: 1, faceId: 'doc.comments', resource: { kind: 'channel', channel: 'active-document' } } } },
      }, { isFaceRegistered: registry.toFaceRegistrationPredicate() })
      if (!layout.ok) throw new Error(JSON.stringify(layout.diagnostics))
      const controller = new LayoutSurfaceController(stage, { registry, broker, leafHosts: () => hosts })
      closers.push(async () => {
        await controller.dispose()
        stage.remove()
      })
      controller.setSize(420, 700)
      controller.setDocument(layout.doc)
      await controller.whenReady()
      const panel = () => stage.querySelector('mn-comments-panel') as MnCommentsPanel | null
      const inside = <T extends HTMLElement>(selector: string) => panel()?.shadowRoot?.querySelector<T>(selector) ?? null
      return {
        stage, panel, show, context, hosts, navigations, inside,
        cards: () => [...panel()?.shadowRoot?.querySelectorAll('[data-comment-id]') ?? []].map((card) => card.getAttribute('data-comment-id')),
        control: (id: string, name: string) => inside(`[data-comment-id="${id}"] ${name}`),
      }
    }

    it('shows a document’s comments with nothing else on the page, and takes the next document in the same panel', async () => {
      const a = await open('a')
      closers.push(() => a.release())
      a.comments.set('one', { ...base, text: 'First' })
      const leaf = await mount('a')
      await expect.poll(leaf.cards, heard).toEqual(['one'])
      const panel = leaf.panel()
      expect(leaf.hosts.header('leaf')).toMatchObject({ title: 'Comments' })
      await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'two', action: 'set', text: 'From elsewhere' })
      await expect.poll(leaf.cards, heard).toEqual(['one', 'two'])
      leaf.show('b')
      await expect.poll(leaf.cards, heard).toEqual(['h'])
      expect(leaf.panel()).toBe(panel)
      leaf.show(null)
      await expect.poll(() => leaf.stage.textContent, heard).toBe('Open a document to see its comments.')
    })

    it('says which comment was chosen, asks for its passage, and says nothing more once it is gone', async () => {
      const { comments, release } = await open('a')
      closers.push(release)
      comments.set('one', { ...base, text: 'First', quotedText: 'low marsh', blockId: 'block-1' })
      const leaf = await mount('a')
      await expect.poll(leaf.cards, heard).toEqual(['one'])
      leaf.control('one', '.comment-quoted-text')!.click()
      const at = { commentId: 'one', blockId: 'block-1' }
      expect(leaf.navigations).toEqual([{ target: { kind: 'document', graphId: GRAPH, documentId: 'a' }, at, origin: 'comments' }])
      await expect.poll(() => leaf.context.get('selection'), heard).toEqual({ kind: 'comment', graphId: GRAPH, documentId: 'a', ...at })
      expect(comments.pointed).toBe('one')
      await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'one', action: 'delete' })
      await expect.poll(() => leaf.context.get('selection'), heard).toBeNull()
    })

    it('edits, resolves, reopens and deletes in the room, and tells its page what it deleted', async () => {
      const { comments, release } = await open('a')
      closers.push(release)
      comments.set('one', { ...base, text: 'First' })
      const deleted: unknown[] = []
      const leaf = await mount('a', { page: {
        place: (_graphId, _documentId, list) => list.map((comment) => ({ ...comment, location: 'p. 4' })),
        otherView: () => 'original',
        showInOtherView: () => {},
        deleted: (...what) => deleted.push(what),
        subscribe: () => () => {},
      } })
      await expect.poll(leaf.cards, heard).toEqual(['one'])
      expect(leaf.inside('.comment-location')!.textContent).toBe('p. 4')
      expect(leaf.control('one', '.comment-cross')).not.toBeNull()
      leaf.control('one', '.comment-text')!.click()
      await leaf.panel()!.updateComplete
      const field = leaf.inside<HTMLTextAreaElement>('textarea')!
      field.value = 'Second'
      field.dispatchEvent(new Event('input'))
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))
      expect(comments.entry('one')!.text).toBe('Second')
      for (const resolved of [true, false]) {
        await leaf.panel()!.updateComplete
        leaf.control('one', '.resolve')!.click()
        expect(comments.entry('one')!.resolved).toBe(resolved)
      }
      await leaf.panel()!.updateComplete
      leaf.control('one', '.delete')!.click()
      expect(comments.entry('one')).toBeNull()
      expect(deleted).toEqual([[GRAPH, 'a', 'one', false]])
    })

    it('keeps words that are being typed through a change from elsewhere, and gives them to the next panel', async () => {
      const { comments, release } = await open('a')
      comments.set('one', { ...base, text: 'First' })
      const leaf = await mount('a')
      await expect.poll(leaf.cards, heard).toEqual(['one'])
      leaf.control('one', '.comment-text')!.click()
      await leaf.panel()!.updateComplete
      const field = leaf.inside<HTMLTextAreaElement>('textarea')!
      field.value = 'First, and'
      field.dispatchEvent(new Event('input'))
      await elsewhere.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'a', commentId: 'two', action: 'set', text: 'From elsewhere' })
      await expect.poll(leaf.cards, heard).toEqual(['one', 'two'])
      expect(leaf.inside('textarea')).toBe(field)
      expect(field.value).toBe('First, and')
      // Another document and back.
      leaf.show('b')
      await expect.poll(leaf.cards, heard).toEqual(['h'])
      expect(leaf.inside('textarea')).toBeNull()
      leaf.show('a')
      await expect.poll(() => leaf.inside<HTMLTextAreaElement>('textarea')?.value, heard).toBe('First, and')
      // Nobody has the panel or the document open for a while.
      await closers.pop()!()
      release()
      const again = await mount('a')
      const words = () => again.inside<HTMLTextAreaElement>('textarea')?.value ?? again.control('one', '.comment-text')?.textContent?.trim()
      await expect.poll(words, heard).toBe('First, and')
    })

    it('stops offering what writes when the page learns that the person may not', async () => {
      const { comments, release } = await open('a')
      closers.push(release)
      comments.set('one', { ...base, text: 'First' })
      let may = true
      const drawn = new Set<() => void>()
      const leaf = await mount('a', { canChange: () => may, page: {
        place: (_graphId, _documentId, list) => list,
        otherView: () => null,
        showInOtherView: () => {},
        deleted: () => {},
        subscribe: (listener) => { drawn.add(listener); return () => { drawn.delete(listener) } },
      } })
      await expect.poll(leaf.cards, heard).toEqual(['one'])
      const offered = () => leaf.panel()!.shadowRoot!.querySelectorAll('button').length
      expect(offered()).toBe(2)
      may = false
      for (const listener of drawn) listener()
      await expect.poll(offered, heard).toBe(0)
      leaf.panel()!.dispatchEvent(new CustomEvent('mn-comment-delete', { detail: { id: 'one' } }))
      expect(comments.entry('one')).not.toBeNull()
    })

    it('offers nothing that writes until it is known that the person may, or once they may not', async () => {
      const { comments, release } = await open('a')
      closers.push(release)
      comments.set('one', { ...base, text: 'First' })
      let say!: (answer: boolean) => void
      const leaf = await mount('a', { canChange: () => new Promise((resolve) => { say = resolve }) })
      await expect.poll(leaf.cards, heard).toEqual(['one'])
      const offered = () => leaf.panel()!.shadowRoot!.querySelectorAll('button').length
      expect(offered()).toBe(0)
      say(true)
      await expect.poll(offered, heard).toBe(2)
      const refused = await mount('a', { canChange: () => Promise.reject(new Error('not known')) })
      await expect.poll(refused.cards, heard).toEqual(['one'])
      expect(refused.inside('button')).toBeNull()
      // Even if something still asks for it.
      refused.panel()!.dispatchEvent(new CustomEvent('mn-comment-delete', { detail: { id: 'one' } }))
      expect(comments.entry('one')).not.toBeNull()
    })
  })
})
