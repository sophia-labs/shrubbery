/**
 * REAL INTEGRATION: what the Version history leaf asks of gardend.
 *
 * Both sides of a comparison are stored XML flattened by one function, so a document that has not changed must
 * compare as equal; the engine's own text and the editor's do not.
 */
import { existsSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { WebSocket as NodeWebSocket } from 'ws'
import {
  createDocumentHistoryService,
  readVersionPair,
  type DocumentHistoryService,
} from '@shrubbery/runtime/editor-services/document-history-service'
import { NoteChangedSinceHistoryOpened } from '@shrubbery/runtime/editor-services/document-history-restore'
import { createDocumentSnapshotService } from '@shrubbery/runtime/editor-services/document-snapshot-service'
import { documentCanBeChanged } from '../src/cell/document-access.js'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GARDEN_BIN = resolveGardendBin()
const GRAPH = 'history'

/** Real HTTP. happy-dom's `fetch` applies a browser's cross-origin rules and drops the token. */
const nodeFetch = ((url: string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
  const request = httpRequest(url, { method: init.method, headers: init.headers as Record<string, string> }, (answer) => {
    const chunks: Buffer[] = []
    answer.on('data', (chunk: Buffer) => chunks.push(chunk))
    answer.on('end', () => {
      const status = answer.statusCode ?? 0
      resolve(new Response(status === 204 ? null : Buffer.concat(chunks), { status, statusText: answer.statusMessage }))
    })
  })
  request.on('error', reject)
  request.end(init.body as string | undefined)
})) as typeof fetch

/** One of each block the editor writes, with the marks and atoms that hold text. */
const EVERYTHING = [
  '<heading level="2">Tidal creek</heading>',
  '<paragraph>The creek <bold>fills</bold> &amp; empties, 3 &lt; 4. <tagChip name="tides"/> <wikilink targetDocId="year" label="The year"/></paragraph>',
  '<bulletList><listItem><paragraph>one</paragraph></listItem><listItem><paragraph>two</paragraph></listItem></bulletList>',
  '<orderedList><listItem><paragraph>first</paragraph></listItem></orderedList>',
  '<blockquote><paragraph>said <italic>once</italic><hardBreak/>and again</paragraph></blockquote>',
  '<codeBlock language="py">x = 1\n  y &lt; 2</codeBlock>',
  '<horizontalRule/>',
  '<table><tableRow><tableCell><paragraph>high</paragraph></tableCell><tableCell><paragraph>06:12</paragraph></tableCell></tableRow></table>',
].join('')

describe('REAL INTEGRATION: document history', () => {
  let cell: GardendCell
  let contract: GardendContract
  let history: DocumentHistoryService

  const write = (documentId: string, content: string) =>
    contract.mcp.toolsCall('write_document', { graphId: GRAPH, documentId, content, format: 'xml', awaitDurable: true })
  const create = async (documentId: string, ...contents: string[]) => {
    await contract.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: `Note ${documentId}` })
    for (const content of contents) await write(documentId, content)
  }
  const saved = async (documentId: string): Promise<string> => {
    await history.save(GRAPH, documentId)
    const { snapshots } = await history.list(GRAPH, documentId, 10)
    expect(snapshots[0]!.isManual).toBe(true)
    return snapshots[0]!.id
  }

  beforeAll(async () => {
    if (!existsSync(GARDEN_BIN)) {
      throw new Error(`gardend binary not found at ${GARDEN_BIN}. This test REQUIRES the real binary (set GARDEN_BIN).`)
    }
    cell = await spawnGardend({ readyTimeoutMs: 60_000 })
    contract = createGardendContract({
      transport: { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' },
      crdtWebSocketPolyfill: NodeWebSocket as never,
    })
    history = createDocumentHistoryService({
      snapshots: createDocumentSnapshotService({
        resolveBaseUrl: () => cell.apiUrl,
        headers: () => ({ authorization: `Bearer ${cell.token}` }),
      }, nodeFetch),
      tools: contract.rawMcp,
    })
    await contract.mcp.toolsCall('create_graph', { graph_id: GRAPH, title: 'History' })
  })
  afterAll(async () => { await cell?.kill() })

  it('lists versions newest first, with how many are kept beyond the limit', async () => {
    await create('listed', '<paragraph>one</paragraph>', '<paragraph>two</paragraph>', '<paragraph>three</paragraph>')
    const newest = await saved('listed')
    const all = await history.list(GRAPH, 'listed', 50)
    expect(all.snapshots[0]!.id).toBe(newest)
    expect(all.totalCount).toBe(all.snapshots.length)
    const one = await history.list(GRAPH, 'listed', 1)
    expect(one.snapshots.map(({ id }) => id)).toEqual([newest])
    expect(one.totalCount).toBe(all.snapshots.length)
  })

  it('reads two versions of an unchanged document as equal, whatever is in it, and loses nothing', async () => {
    await create('same', EVERYTHING)
    const first = await saved('same')
    const second = await saved('same')
    const { older, newer } = await readVersionPair(history, GRAPH, 'same', first, second)
    const live = await history.text(GRAPH, 'same', 'live')
    expect(older.text).toBe(newer.text)
    expect(live.text).toBe(older.text)
    expect(live.revision).toEqual(expect.any(Number))
    expect(live.title).toBe('Tidal creek')
    expect(live.text.split('\n')).toEqual([
      '## Tidal creek',
      expect.stringMatching(/^The creek \*\*fills\*\* & empties, 3 < 4\. #tides\s?\[\[The year\]\]$/),
      '- one',
      '- two',
      '1. first',
      expect.stringMatching(/^> said \*once\*$/),
      '> and again',
      '```py',
      'x = 1',
      '  y < 2',
      '```',
      '---',
      '| high | 06:12 |',
    ])
  })

  it('reads every page of a long document', async () => {
    const lines = Array.from({ length: 900 }, (_, index) => `Line ${index} ${'of the tide table '.repeat(6)}`.trim())
    await create('long', lines.map((line) => `<paragraph>${line}</paragraph>`).join(''))
    expect((await history.text(GRAPH, 'long', 'live')).text.split('\n')).toEqual(lines)
  })

  it('restores a version exactly', async () => {
    await create('restored', EVERYTHING)
    const version = await saved('restored')
    const before = await history.text(GRAPH, 'restored', version)
    await write('restored', '<paragraph>Something else.</paragraph>')
    const { revision, text } = await history.text(GRAPH, 'restored', 'live')
    expect(text).toBe('Something else.')
    await expect(history.restore({ graphId: GRAPH, documentId: 'restored', snapshotId: version, expectedRevision: revision }))
      .resolves.toBe('restored')
    expect((await history.text(GRAPH, 'restored', 'live')).text).toBe(before.text)
  })

  it('refuses to restore over a change the person has not seen, and writes nothing', async () => {
    await create('changed', '<paragraph>First.</paragraph>')
    const version = await saved('changed')
    const { revision } = await history.text(GRAPH, 'changed', 'live')
    await write('changed', '<paragraph>Written elsewhere.</paragraph>')
    await expect(history.restore({ graphId: GRAPH, documentId: 'changed', snapshotId: version, expectedRevision: revision }))
      .rejects.toBeInstanceOf(NoteChangedSinceHistoryOpened)
    expect((await history.text(GRAPH, 'changed', 'live')).text).toBe('Written elsewhere.')
  })

  it('keeps a labelled copy, deletes a version, and reports what the engine refuses in its own words', async () => {
    await create('kept', '<paragraph>Keep me.</paragraph>')
    const version = await saved('kept')
    await history.bookmark(GRAPH, 'kept', version, 'Before the storm')
    const { snapshots } = await history.list(GRAPH, 'kept', 10)
    expect(snapshots.map(({ label }) => label)).toContain('Before the storm')
    await history.remove(GRAPH, 'kept', version)
    expect((await history.list(GRAPH, 'kept', 10)).snapshots.map(({ id }) => id)).not.toContain(version)

    await expect(history.list(GRAPH, 'absent', 10)).rejects.toThrow(/^document not found: absent$/)
    await expect(history.list('nowhere', 'kept', 10)).rejects.toThrow(/^graph not found: nowhere$/)
  })

  it('knows a read-only document', async () => {
    await create('mine', '<paragraph>Mine.</paragraph>')
    expect(await documentCanBeChanged(contract.restConcrete, GRAPH, 'mine')).toBe(true)

    const room = contract.crdt.open({ kind: 'workspace', graphId: GRAPH }, undefined)
    try {
      await room.whenSynced
      const entry = (room.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('mine')!
      entry.set('readOnly', true)
      await expect.poll(() => documentCanBeChanged(contract.restConcrete, GRAPH, 'mine'), { timeout: 20_000 }).toBe(false)
    } finally {
      room.destroy()
    }
  })
})
