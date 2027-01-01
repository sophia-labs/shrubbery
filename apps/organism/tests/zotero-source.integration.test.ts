/**
 * REAL INTEGRATION: a source is cited, read and linked through a real gardend that supervises the real Zotero service.
 * Only Zotero's side of the wire is a stand-in, with an invented library.
 */
import { request as httpRequest } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket as NodeWebSocket } from 'ws'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { actOnZotero, checkZotero } from '../src/cell/zotero-connection.js'
import {
  QUOTES_FROM_PREDICATE,
  createZoteroGroundingWire,
  loadZoteroSource,
  materializeZoteroSource,
  openLocalZotero,
  searchZoteroItems,
} from '../src/cell/zotero-source.js'
import { LIBRARY, startZoteroStandIn, type ZoteroStandIn } from './support/zotero-stand-in.js'

const GRAPH = 'marsh'

/** Real HTTP. happy-dom's `fetch` applies a browser's cross-origin rules and drops the token. */
const nodeFetch = ((url: string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
  const request = httpRequest(url, { method: init.method, headers: init.headers as Record<string, string> }, (answer) => {
    const chunks: Buffer[] = []
    answer.on('data', (chunk: Buffer) => chunks.push(chunk))
    answer.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: answer.statusCode, statusText: answer.statusMessage })))
  })
  request.on('error', reject)
  request.end(init.body as string | undefined)
})) as typeof fetch

function contractOf(cell: GardendCell, token = cell.token): GardendContract {
  return createGardendContract({
    transport: { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token, origin: 'http://127.0.0.1' },
    crdtWebSocketPolyfill: NodeWebSocket as never,
  })
}
/** The same graph, read from a page that is not on the owner's computer. */
const fromTheWeb = (contract: GardendContract): GardendContract => ({
  ...contract, auth: contract.auth, mcp: contract.mcp, rawMcp: contract.rawMcp,
  runtime: { ...contract.runtime, graphBaseUrl: id => contract.runtime.graphBaseUrl(id), mode: () => 'hosted' },
}) as GardendContract

describe('REAL INTEGRATION: Zotero sources', () => {
  let zotero: ZoteroStandIn
  let cell: GardendCell
  let contract: GardendContract
  const itsFetch = globalThis.fetch

  const write = (documentId: string, block: string): Promise<unknown> => contract.rawMcp.callTool('create_document_once', {
    graph_id: GRAPH, document_id: documentId, title: documentId, order: 1,
    tiptapJson: { type: 'doc', content: [{ type: 'paragraph', attrs: { 'data-block-id': block }, content: [{ type: 'text', text: `What ${documentId} says.` }] }] },
  })

  beforeAll(async () => {
    globalThis.fetch = nodeFetch
    zotero = await startZoteroStandIn()
    cell = await spawnGardend({ readyTimeoutMs: 60_000, env: { GARDEN_SERVICES_DIR: zotero.servicesDir } })
    contract = contractOf(cell)
    await contract.rawMcp.callTool('create_graph', { graph_id: GRAPH, title: 'Marsh' })
    // The engine starts the service with itself; it is up within a moment.
    for (let tries = 0; (await checkZotero(contract, GRAPH)).state !== 'ready'; tries += 1) {
      if (tries > 80) throw new Error('the Zotero service did not come up')
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  })
  afterAll(async () => {
    await cell?.kill()
    await zotero?.close()
    globalThis.fetch = itsFetch
  })
  beforeEach(async () => {
    zotero.mode = 'ok'
    zotero.rows = LIBRARY
    zotero.installed(true)
    zotero.opened.length = 0
    await zotero.start()
  })

  it('finds a source and saves its details once, with none of its notes', async () => {
    const found = await searchZoteroItems(contract, GRAPH, 'okonkwo')
    expect(found).toEqual([expect.objectContaining({ key: 'TIDEPOOL', title: 'Salt and patience in the upper marsh', citation: 'Okonkwo and Lind (2019)' })])
    expect(await materializeZoteroSource(contract, GRAPH, 'TIDEPOOL')).toBe('zot-TIDEPOOL')
    const read = async (): Promise<Record<string, unknown>> => await contract.rawMcp.callTool('read_document', { graphId: GRAPH, documentId: 'zot-TIDEPOOL' }) as Record<string, unknown>
    const saved = await read()
    expect(saved.title).toBe('Zotero · Salt and patience in the upper marsh')
    expect([...String(saved.content).matchAll(/<paragraph[^>]*>([^<]*)</g)].map(match => match[1])).toEqual([
      'Zotero item TIDEPOOL', 'Salt and patience in the upper marsh', 'Okonkwo and Lind · 2019', '10.5555/marsh.2019.4',
      'https://example.org/marsh', 'zotero://select/library/items/TIDEPOOL',
    ])
    await zotero.stop()
    expect(await materializeZoteroSource(contract, GRAPH, 'TIDEPOOL')).toBe('zot-TIDEPOOL')
    expect((await read()).revision).toBe(saved.revision)
    await expect(materializeZoteroSource(contract, GRAPH, 'FERNBOOK')).rejects.toMatchObject({ connection: { state: 'not-running' } })
    await expect(materializeZoteroSource(contract, GRAPH, '../TIDEPO')).rejects.toThrow('not a Zotero key')
  })

  it('leaves alone a document of another kind that has the name', async () => {
    await write('zot-MINE0001', 'mine')
    await expect(materializeZoteroSource(contract, GRAPH, 'MINE0001')).rejects.toThrow('A different document already uses zot-MINE0001')
  })

  it('wires the citing block to the source once, waiting for a block the engine has not received', async () => {
    const wire = { sourceDocumentId: 'later', sourceBlockId: 'later-1', targetArtifactId: 'zot-TIDEPOOL', predicate: QUOTES_FROM_PREDICATE }
    const wiring = createZoteroGroundingWire(contract, GRAPH, wire)
    await new Promise(resolve => setTimeout(resolve, 400))
    await write('later', 'later-1')
    await wiring
    await createZoteroGroundingWire(contract, GRAPH, wire)
    const { incomingWires } = await loadZoteroSource(contract, GRAPH, 'zot-TIDEPOOL')
    expect(incomingWires).toEqual([expect.objectContaining({
      predicateUri: QUOTES_FROM_PREDICATE, otherDocumentId: 'later', otherBlockId: 'later-1', otherTitle: 'later',
    })])
  })

  it('reads a source live, and what the graph has of it when Zotero cannot be read', async () => {
    const live = await loadZoteroSource(contract, GRAPH, 'zot-TIDEPOOL')
    expect(live).toMatchObject({ notice: null, error: null, connection: { state: 'ready', version: '9.0.4', total: 2 } })
    expect(live.item).toMatchObject({ title: 'Salt and patience in the upper marsh', localPdfs: [{ key: 'TIDEFILE', title: 'Full text' }] })
    expect(live.annotations.map(annotation => annotation.key)).toEqual(['TIDENOTE', 'TIDEMARK', 'TIDEDRAW'])

    await zotero.stop()
    const closed = await loadZoteroSource(contract, GRAPH, 'zot-TIDEPOOL')
    expect(closed).toMatchObject({
      item: { key: 'TIDEPOOL', title: 'Salt and patience in the upper marsh' }, annotations: [], error: null,
      connection: { state: 'not-running' }, notice: { title: 'Zotero is not open', action: { id: 'launch' } },
    })
    expect(closed.incomingWires).toHaveLength(1)
    expect(await loadZoteroSource(contract, GRAPH, 'zot-FERNBOOK')).toMatchObject({ item: null, incomingWires: [], error: null })

    const away = await loadZoteroSource(fromTheWeb(contract), GRAPH, 'zot-TIDEPOOL')
    expect(away).toMatchObject({ item: { title: 'Salt and patience in the upper marsh' }, connection: { state: 'hosted' } })
    expect(away.incomingWires).toHaveLength(1)
  })

  it('says that an item is gone from the library, and still shows what was cited', async () => {
    zotero.rows = LIBRARY.filter(row => row.key !== 'TIDEPOOL')
    expect(await loadZoteroSource(contract, GRAPH, 'zot-TIDEPOOL')).toMatchObject({
      item: { title: 'Salt and patience in the upper marsh' }, connection: { state: 'not-found' }, error: null,
    })
  })

  it('tells every state apart through the engine, and opens Zotero', async () => {
    for (const [mode, state] of [['off', 'api-off'], ['old', 'too-old'], ['empty', 'empty'], ['garbage', 'error']] as const) {
      zotero.mode = mode
      expect((await checkZotero(contract, GRAPH)).state).toBe(state)
    }
    zotero.mode = 'ok'
    await zotero.stop()
    zotero.installed(false)
    expect(await checkZotero(contract, GRAPH)).toEqual({ state: 'not-installed' })
    zotero.installed(true)
    expect(await checkZotero(contract, GRAPH)).toEqual({ state: 'not-running' })
    expect(await actOnZotero(contract, GRAPH, 'launch')).toMatchObject({ state: 'ready' })
    await openLocalZotero(contract, GRAPH, 'zotero://open-pdf/library/items/TIDEFILE')
    expect(zotero.opened).toEqual([['-b', 'org.zotero.zotero'], ['zotero://open-pdf/library/items/TIDEFILE']])
    for (const url of ['https://example.org', 'zotero://select/groups/1/items/TIDEPOOL', 'zotero://select/library/items/TIDEPOOL/x', 'file:///etc/passwd']) {
      await expect(openLocalZotero(contract, GRAPH, url)).rejects.toThrow('not a link to a source')
    }
    expect(zotero.opened).toHaveLength(2)
  })

  it('knows the service is off and turns it on, and that an engine has none', async () => {
    const stopped = await fetch(`${cell.apiUrl}/api/services/zotero/stop`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}` } })
    expect(stopped.status).toBe(200)
    expect(await checkZotero(contract, GRAPH)).toEqual({ state: 'service-stopped' })
    await expect(searchZoteroItems(contract, GRAPH, 'salt')).rejects.toMatchObject({ connection: { state: 'service-starting' } })
    expect(await actOnZotero(contract, GRAPH, 'start')).toMatchObject({ state: 'ready' })

    const bare = await spawnGardend({ readyTimeoutMs: 60_000, env: { GARDEN_SERVICES_DIR: `${zotero.servicesDir}/none` } })
    try {
      expect(await checkZotero(contractOf(bare), GRAPH)).toEqual({ state: 'service-missing' })
    } finally {
      await bare.kill()
    }
    expect(await checkZotero(contractOf(bare), GRAPH)).toEqual({ state: 'unreachable' })
  })

  it('makes no request at all from the web', async () => {
    const asked = zotero.requests.length
    expect(await checkZotero(fromTheWeb(contract), GRAPH)).toEqual({ state: 'hosted' })
    await expect(searchZoteroItems(fromTheWeb(contract), GRAPH, 'salt')).rejects.toMatchObject({ connection: { state: 'hosted' } })
    await expect(openLocalZotero(fromTheWeb(contract), GRAPH, 'zotero://select/library/items/TIDEPOOL')).rejects.toMatchObject({ connection: { state: 'hosted' } })
    expect(zotero.requests).toHaveLength(asked)
  })
})
