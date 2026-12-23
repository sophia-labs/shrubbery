/**
 * REAL INTEGRATION: the wires of a document, read from gardend and kept up with whoever changes them.
 *
 * Nothing here has an editor or a page. "Another client" is another MCP session on the same engine.
 */
import { existsSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket as NodeWebSocket } from 'ws'
import { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import { createDocumentWires, type DocumentWires, type DocumentWiresService } from '@shrubbery/runtime/editor-services/document-wires'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GARDEN_BIN = resolveGardendBin()
const GRAPH = 'wired'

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

const ids = ({ bundle }: DocumentWires) => bundle && {
  out: bundle.outgoingWires.map(({ id }) => id),
  in: bundle.incomingWires.map(({ id }) => id),
}

describe('REAL INTEGRATION: the wires of a document', () => {
  let cell: GardendCell
  let contract: GardendContract
  let elsewhere: LoopbackMcpClient
  let pool: EditorRoomPool
  let service: DocumentWiresService

  const wire = (wireId: string, sourceDocumentId: string, targetDocumentId: string, predicate = 'supports', rest = {}) =>
    elsewhere.toolsCall('create_wires', { graphId: GRAPH, wires: [{ wireId, sourceDocumentId, targetDocumentId, predicate, ...rest }] })
  const note = async (documentId: string) => {
    await elsewhere.toolsCall('create_document', { graphId: GRAPH, documentId, title: `Note ${documentId}` })
    await elsewhere.toolsCall('write_document', { graphId: GRAPH, documentId, format: 'xml', awaitDurable: true, content: `<paragraph>What ${documentId} says.</paragraph><paragraph>And more.</paragraph>` })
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
    service = createDocumentWires({
      rest: contract.rest,
      wire: contract.wire,
      pool,
      baseUrl: () => cell.apiUrl,
      headers: () => ({ authorization: `Bearer ${cell.token}` }),
      fetch: nodeFetch,
    })
    await elsewhere.toolsCall('create_graph', { graph_id: GRAPH, title: 'Wired' })
    for (const id of ['a', 'b', 'c', 'quiet']) await note(id)
  })
  afterAll(async () => { await cell?.kill() })

  it('reads both directions, shares one reading between those who hold it, and lets the room go', async () => {
    await wire('a-b', 'a', 'b')
    await wire('c-a', 'c', 'a', 'contradicts')
    const first = service.acquire(GRAPH, 'a')
    const second = service.acquire(GRAPH, 'a')
    expect(second.wires).toBe(first.wires)
    expect(first.wires.bundle).toBeNull()
    await first.wires.ready
    expect(ids(first.wires)).toEqual({ out: ['a-b'], in: ['c-a'] })
    expect(first.wires.bundle!.outgoingWires[0]).toMatchObject({ predicateLabel: 'supports', otherDocumentId: 'b', otherTitle: 'Note b' })
    expect(pool.snapshot().rooms.map(({ kind, refCount }) => [kind, refCount])).toEqual([['workspace', 1]])
    first.release()
    first.release()
    expect(pool.snapshot().attachmentCount).toBe(1)
    second.release()
    expect(pool.snapshot().attachmentCount).toBe(0)
  })

  it('hears a wire that another client makes, corrects and deletes, and nothing of the wires of others', async () => {
    const held = service.acquire(GRAPH, 'b')
    const other = service.acquire(GRAPH, 'quiet')
    await Promise.all([held.wires.ready, other.wires.ready])
    let told = 0
    let othersTold = 0
    held.wires.subscribe(() => { told += 1 })
    other.wires.subscribe(() => { othersTold += 1 })

    await wire('b-c', 'b', 'c', 'enables')
    await expect.poll(() => ids(held.wires), { timeout: 10_000 }).toEqual({ out: ['b-c'], in: ['a-b'] })
    const read = held.wires.bundle!.outgoingWires[0]!.snapshotAt!
    expect(told).toBe(1)

    const refreshed = await nodeFetch(`${cell.apiUrl}/wires/${GRAPH}/b-c/refresh`, { method: 'POST', headers: { authorization: `Bearer ${cell.token}` } })
    expect(refreshed.ok).toBe(true)
    await expect.poll(() => held.wires.bundle!.outgoingWires[0]!.snapshotAt, { timeout: 10_000 }).not.toBe(read)

    await elsewhere.toolsCall('delete', { graphId: GRAPH, type: 'wires', wireId: 'b-c' })
    await expect.poll(() => ids(held.wires), { timeout: 10_000 }).toEqual({ out: [], in: ['a-b'] })
    expect(othersTold).toBe(0)
    held.release()
    other.release()
  })

  it('keeps the same bundle when a reading finds nothing new', async () => {
    const { wires, release } = service.acquire(GRAPH, 'a')
    await wires.ready
    const before = wires.bundle
    await wires.refresh()
    expect(wires.bundle).toBe(before)
    release()
  })

  it('takes a renamed title afresh, and deletes', async () => {
    await wire('q-b', 'quiet', 'b')
    const { wires, release } = service.acquire(GRAPH, 'quiet')
    await wires.ready
    await elsewhere.toolsCall('rename', { graphId: GRAPH, entityType: 'document', entityId: 'b', newName: 'Note b, renamed' })
    await wires.refresh()
    expect(wires.bundle!.outgoingWires[0]!.otherTitle).toBe('Note b')
    await wires.refreshSnapshots(['q-b'])
    await expect.poll(() => wires.bundle!.outgoingWires[0]!.otherTitle, { timeout: 10_000 }).toBe('Note b, renamed')
    await wires.remove('q-b')
    await expect.poll(() => ids(wires), { timeout: 10_000 }).toEqual({ out: [], in: [] })
    expect(JSON.stringify(await elsewhere.toolsCall('get_wires', { graphId: GRAPH, documentId: 'quiet' }))).not.toContain('q-b')
    release()
  })

  it('reads the passage at the end of a wire', async () => {
    const whole = await service.context({ graphId: GRAPH, documentId: 'c' })
    expect(whole.blocks.map(({ text }) => text)).toContain('What c says.')
    await expect(service.context({ graphId: GRAPH, documentId: 'nowhere' })).rejects.toThrow(/HTTP 4/)
  })

  it('says why it could not read, and recovers', async () => {
    let broken = true
    const flaky = createDocumentWires({
      rest: { query: (graphId, sparql) => broken ? contract.rest.query('no-such-graph', sparql) : contract.rest.query(graphId, sparql) },
      wire: contract.wire, pool, baseUrl: () => cell.apiUrl, headers: () => ({}), fetch: nodeFetch,
    })
    const { wires, release } = flaky.acquire(GRAPH, 'a')
    await wires.ready
    expect([wires.bundle, String(wires.error)]).toEqual([null, expect.stringMatching(/no-such-graph|not found/i)])
    broken = false
    await wires.refresh()
    expect([ids(wires), wires.error]).toEqual([{ out: ['a-b'], in: ['c-a'] }, null])
    release()
  })
})
