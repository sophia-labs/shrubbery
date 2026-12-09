/**
 * The tree is the workspace: REAL INTEGRATION over a spawned gardend, no mocks.
 *
 * The page is the shell's own contract (`createGardendContract`, the self-host shape: the cell's key, a
 * WebSocket) and the tree's source as `main.ts` wires it (`openWorkspaceTree` on the shared EditorRoomPool's
 * workspace room). Another writer (a second MCP client with the same key, as an agent or Sophia's chat would
 * be) creates, renames, moves and trashes; the tree must show each change within seconds with no pull of the
 * graph at all, agree with the cell's own projection of the workspace, and never be drawn from an older one.
 *
 * The second half is the incident of 2026-12-09 (Sophia.app, graph `drama`): a browser that holds a complete
 * local copy of a graph the cell no longer gives a complete copy of (past `source_pull`'s capacity, refused for
 * the real reason). Its reads must be the cell's, at once after a reload and from then on; the copy answers
 * only when the cell cannot.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { WebSocket as NodeWebSocket } from 'ws'
import { EditorRoomPool } from '@shrubbery/runtime'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { loadSidebarRows, type SidebarRows } from '../src/cell/sidebar-documents.js'
import { MemorySourceRuntimeStorage } from '../src/cell/source-mirror-runtime.js'
import { openWorkspaceTree, type WorkspaceTree, type WorkspaceTreeRows } from '../src/cell/workspace-tree.js'

const GARDEN_BIN = resolveGardendBin()
const WS = NodeWebSocket as unknown as new (url: string | URL, protocols?: string | string[]) => unknown
const MIB = 1024 * 1024

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

async function until<T>(read: () => T | Promise<T>, ok: (value: T) => boolean, label: string, timeoutMs = 10_000): Promise<{ value: T; ms: number }> {
  const started = Date.now()
  let value = await read()
  while (!ok(value)) {
    if (Date.now() - started > timeoutMs) throw new Error(`${label}: not within ${timeoutMs} ms; last ${JSON.stringify(value)}`)
    await sleep(50)
    value = await read()
  }
  return { value, ms: Date.now() - started }
}

/** "Folder/Document" paths of the document tree, sorted. */
function paths(rows: Pick<SidebarRows, 'docs' | 'folders'> | null): string[] {
  if (!rows) return []
  const folders = new Map(rows.folders.map(folder => [folder.id, folder]))
  const pathOf = (parentId: string | null, label: string): string => {
    const parent = parentId ? folders.get(parentId) : undefined
    return parent ? pathOf(parent.parentId, `${parent.label}/${label}`) : label
  }
  return rows.docs.map(doc => pathOf(doc.parentId, doc.label)).sort()
}

/** What the tree draws of each row, without the order (the projection keeps it as a float: see below). */
function drawn(rows: WorkspaceTreeRows | SidebarRows): unknown {
  const byId = <T extends { readonly id: string }>(list: readonly T[]): T[] => [...list].sort((a, b) => a.id.localeCompare(b.id))
  return {
    docs: byId(rows.docs).map(({ order: _order, createdAt: _createdAt, ...rest }) => rest),
    folders: byId(rows.folders).map(({ order: _order, ...rest }) => rest),
    artifacts: byId(rows.artifacts).map(({ order: _order, ...rest }) => rest),
  }
}

/** A real HTTP front for the cell that passes requests and refuses WebSocket upgrades: a room that cannot connect. */
async function httpOnlyFront(cellApiUrl: string): Promise<{ readonly url: string; close(): Promise<void> }> {
  const target = new URL(cellApiUrl)
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(chunk as Buffer))
    req.on('end', () => {
      const upstream = httpRequest({
        host: target.hostname,
        port: target.port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: target.host },
      }, answer => {
        res.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(res)
      })
      upstream.on('error', error => {
        res.writeHead(502)
        res.end(String(error))
      })
      upstream.end(Buffer.concat(chunks))
    })
  })
  server.on('upgrade', (_req, socket) => socket.destroy())
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>(resolve => {
      server.closeAllConnections()
      server.close(() => resolve())
    }),
  }
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

let cell: GardendCell
let elsewhere: LoopbackMcpClient
const transportOf = (base: string) => ({ mcpUrl: `${base}/mcp`, healthUrl: `${base}/health`, token: cell.token, origin: 'http://127.0.0.1' })
const call = (name: string, args: Record<string, unknown>): ReturnType<LoopbackMcpClient['toolsCall']> => elsewhere.toolsCall(name, args)

/**
 * A file of `mib` MiB of noise, stored in the graph as the Files pane stores one (`POST /artifacts/{graph}/files`,
 * multipart). Sent with node:http: the test environment's `fetch` is the page's, and does not carry the key.
 */
async function storeFile(graphId: string, name: string, mib: number): Promise<void> {
  const boundary = `----shrubbery-${randomBytes(12).toString('hex')}`
  const part = (field: string, extra: string, body: Buffer): Buffer => Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"${extra}\r\n\r\n`),
    body,
    Buffer.from('\r\n'),
  ])
  const body = Buffer.concat([
    part('file', `; filename="${name}"\r\nContent-Type: application/octet-stream`, randomBytes(mib * MIB)),
    part('artifactId', '', Buffer.from(`art-${name.replace(/[^a-z0-9]+/gi, '-')}`)),
    Buffer.from(`--${boundary}--\r\n`),
  ])
  const target = new URL(`${cell.apiUrl}/artifacts/${encodeURIComponent(graphId)}/files`)
  const answer = await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const request = httpRequest({
      host: target.hostname,
      port: target.port,
      path: target.pathname,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cell.token}`,
        Origin: 'http://127.0.0.1',
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.byteLength,
      },
    }, response => {
      const chunks: Buffer[] = []
      response.on('data', chunk => chunks.push(chunk as Buffer))
      response.on('end', () => resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }))
    })
    request.on('error', reject)
    request.end(body)
  })
  if (answer.status < 200 || answer.status >= 300) throw new Error(`storing ${name} failed: HTTP ${answer.status} ${answer.text.slice(0, 300)}`)
}

beforeAll(async () => {
  if (!existsSync(GARDEN_BIN)) {
    throw new Error(`gardend binary not found at ${GARDEN_BIN}. This test requires the real binary; set GARDEN_BIN.`)
  }
  cell = await spawnGardend({ env: { GARDEN_NO_UPDATE_CHECK: '1' } })
  elsewhere = new LoopbackMcpClient(transportOf(cell.apiUrl))
}, 60_000)

afterAll(async () => {
  if (cell) await cell.kill()
})

describe('REAL INTEGRATION — the tree is read from the workspace room', () => {
  const GRAPH = 'shrubbery-tree-it'
  let page: GardendContract
  let pool: EditorRoomPool
  let tree: WorkspaceTree
  let changes = 0

  const treePaths = (): string[] => paths(tree.rows())

  beforeAll(async () => {
    await call('create_graph', { graph_id: GRAPH, title: 'Tree' })
    await call('create_folder', { graphId: GRAPH, folderId: 'folder-parts', name: 'Parts' })
    await call('create_document', { graphId: GRAPH, documentId: 'doc-alpha', title: 'Alpha' })
    page = createGardendContract({ transport: transportOf(cell.apiUrl), crdtWebSocketPolyfill: WS })
    pool = new EditorRoomPool(page.crdt)
  }, 60_000)

  afterAll(() => {
    tree?.stop()
    pool?.destroyAll()
  })

  it('has no rows before it has the cell\'s workspace, then the cell\'s tree, with no pull of the graph', async () => {
    tree = openWorkspaceTree({
      pool,
      auth: page.auth,
      graphId: GRAPH,
      fetchSnapshot: page.workspaceSnapshot,
      onChange: () => { changes += 1 },
      unavailable: error => { throw error },
    })
    expect(tree.rows()).toBeNull()
    expect(await tree.ready(10_000)).toBe(true)
    expect(treePaths()).toEqual(['Alpha'])
    await until(() => changes, count => count === 1, 'the first tree is announced once')
    // The page never asked for a complete copy of the graph: the tree does not need one.
    expect(page.sourceMirror.bundleFor(GRAPH)).toBeUndefined()
    expect(pool.snapshot().rooms.map(room => [room.kind, room.refCount])).toEqual([['workspace', 1]])
  })

  it('shows a document, a whiteboard and a folder made elsewhere, a rename, a move and a trash', async () => {
    await until(() => tree.synchronized(), Boolean, 'the room is in step')
    await call('create_document', { graphId: GRAPH, documentId: 'doc-beta', title: 'Beta' })
    const created = await until(treePaths, list => list.includes('Beta'), 'create')
    expect(created.ms).toBeLessThan(3000)
    const board = JSON.parse(mcpText(await call('whiteboard_create', { graphId: GRAPH, title: 'Proposed core' }))) as { documentId: string }
    await until(treePaths, list => list.includes('Proposed core'), 'whiteboard')
    expect(tree.rows()!.docs.find(doc => doc.id === board.documentId)).toMatchObject({ label: 'Proposed core', documentKind: 'whiteboard' })
    await call('create_folder', { graphId: GRAPH, folderId: 'folder-later', name: 'Later' })
    await until(() => tree.rows()!.folders.map(folder => folder.id), ids => ids.includes('folder-later'), 'folder')
    await call('rename', { graph_id: GRAPH, entity_type: 'document', entity_id: 'doc-beta', new_name: 'Beta (renamed)' })
    await until(treePaths, list => list.includes('Beta (renamed)') && !list.includes('Beta'), 'rename')
    await call('move_documents', { graphId: GRAPH, documentIds: ['doc-beta'], parentId: 'folder-parts' })
    await until(treePaths, list => list.includes('Parts/Beta (renamed)'), 'move')
    await call('create_document', { graphId: GRAPH, documentId: 'doc-gone', title: 'Gone' })
    await until(treePaths, list => list.includes('Gone'), 'second create')
    await call('delete_document', { graphId: GRAPH, documentId: 'doc-gone' })
    await until(treePaths, list => !list.includes('Gone'), 'trash')
    expect(treePaths()).toEqual(['Alpha', 'Parts/Beta (renamed)', 'Proposed core'])
    expect(page.sourceMirror.bundleFor(GRAPH)).toBeUndefined()
  })

  it('draws what the cell\'s own projection of the workspace draws (and keeps the order exact)', async () => {
    await storeFile(GRAPH, 'scan.bin', 1)
    await until(() => tree.rows()!.artifacts.length, count => count === 1, 'the stored file')
    // gardend writes the projection just after it broadcasts a write: ask until it has caught up.
    const projection = await until(
      () => loadSidebarRows(page.restConcrete, GRAPH),
      rows => JSON.stringify(drawn(rows)) === JSON.stringify(drawn(tree.rows()!)),
      'the projection and the tree agree',
    )
    expect(drawn(tree.rows()!)).toEqual(drawn(projection.value))
    // The projection's order is an xsd:float: epoch-millisecond orders round to ~100 s. The workspace's is exact.
    const exact = tree.rows()!.docs.find(doc => doc.id === 'doc-beta')!.order
    const projected = projection.value.docs.find(doc => doc.id === 'doc-beta')!.order
    expect(Number.isInteger(exact)).toBe(true)
    expect(Math.abs(projected - exact)).toBeLessThan(200_000)
  })

  it('a body write is no tree change; six entries moved by one call are one', async () => {
    await sleep(500)
    let before = changes
    await call('write_document', { graph_id: GRAPH, document_id: 'doc-alpha', content: '# Alpha\n\nA body written elsewhere.' })
    await sleep(1500)
    expect(changes).toBe(before)
    for (const index of [1, 2, 3, 4, 5, 6]) {
      await call('create_document', { graphId: GRAPH, documentId: `doc-burst-${index}`, title: `Burst ${index}` })
    }
    await until(treePaths, list => [1, 2, 3, 4, 5, 6].every(index => list.includes(`Burst ${index}`)), 'six creates')
    await sleep(500)
    before = changes
    await call('move_documents', { graphId: GRAPH, documentIds: [1, 2, 3, 4, 5, 6].map(index => `doc-burst-${index}`), parentId: 'folder-parts' })
    await until(treePaths, list => [1, 2, 3, 4, 5, 6].every(index => list.includes(`Parts/Burst ${index}`)), 'one move of six')
    await sleep(500)
    expect(changes - before).toBe(1)
  })

  it('a hidden page is not asked to draw, and is asked once when shown; its rows were the newest all along', async () => {
    await sleep(500)
    const before = changes
    setVisibility('hidden')
    try {
      await call('create_document', { graphId: GRAPH, documentId: 'doc-hidden', title: 'While hidden' })
      await until(treePaths, list => list.includes('While hidden'), 'rows while hidden')
      await sleep(500)
      expect(changes).toBe(before)
    } finally {
      setVisibility('visible')
    }
    await until(() => changes, count => count === before + 1, 'asked once when shown')
  })

  it('the page\'s own write that went straight to the cell is in the tree after one catch-up', async () => {
    // No complete copy of this graph: the page's tools go to the cell, as for any graph past the capacity.
    await page.mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'doc-own', title: 'My own' })
    expect(await tree.catchUp()).toBe(true)
    expect(treePaths()).toContain('My own')
  })

  it('with a complete copy, the page\'s own queued write shows at once, and stays through its delivery', async () => {
    await page.sourceMirror.sync(GRAPH)
    expect(page.sourceMirror.copyStanding(GRAPH)).toBe('current')
    await page.mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'doc-queued', title: 'Queued here' })
    const outbox = (): ReturnType<ReturnType<GardendContract['sourceMirror']['manager']>['outboxRecords']> => page.sourceMirror.manager(GRAPH).outboxRecords()
    // Drawn with no wait: either the intent is replayed on top, or the cell has already said it applied it.
    expect(paths(tree.rows(outbox()))).toContain('Queued here')
    const seen: boolean[] = []
    await until(() => {
      seen.push(paths(tree.rows(outbox())).includes('Queued here'))
      return treePaths()
    }, list => list.includes('Queued here'), 'the cell applied it and the room said so')
    expect(seen.every(Boolean)).toBe(true)
  })

  it('a room that cannot connect still gives the cell\'s tree, and catches up by asking the cell', async () => {
    const front = await httpOnlyFront(cell.apiUrl)
    const offRoom = createGardendContract({ transport: transportOf(front.url), crdtWebSocketPolyfill: WS })
    const offPool = new EditorRoomPool(offRoom.crdt)
    const offTree = openWorkspaceTree({
      pool: offPool,
      auth: offRoom.auth,
      graphId: GRAPH,
      fetchSnapshot: offRoom.workspaceSnapshot,
      outOfStepMs: 150,
      onChange: () => {},
    })
    try {
      expect(await offTree.ready(10_000)).toBe(true)
      expect(offTree.synchronized()).toBe(false)
      expect(paths(offTree.rows())).toContain('Alpha')
      await call('create_document', { graphId: GRAPH, documentId: 'doc-off-room', title: 'Made while the room was down' })
      await until(() => paths(offTree.rows()), list => list.includes('Made while the room was down'), 'caught up without the room')
      expect(offTree.synchronized()).toBe(false)
    } finally {
      offTree.stop()
      offPool.destroyAll()
      await front.close()
    }
  })

  it('stopped, it has no rows and lets go of its room lease', async () => {
    tree.stop()
    expect(tree.rows()).toBeNull()
    expect(await tree.ready(100)).toBe(false)
    expect(pool.snapshot().rooms).toEqual([])
  })
})

describe('REAL INTEGRATION — a local copy the cell no longer refreshes does not answer for the cell', () => {
  const GRAPH = 'shrubbery-frozen-copy-it'
  /** One browser's storage across two page loads. */
  const browserStorage = new MemorySourceRuntimeStorage()
  let firstLoad: GardendContract
  let reloaded: GardendContract

  const docLabels = async (contract: GardendContract): Promise<string[]> =>
    (await loadSidebarRows(contract.rest, GRAPH)).docs.map(doc => doc.label).sort()

  const pullVerdict = async (): Promise<string> => {
    try {
      await call('source_pull', { graphId: GRAPH })
      return 'ok'
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return /capacity|too_large/i.test(message) ? 'source_bundle_too_large' : message
    }
  }

  beforeAll(async () => {
    await call('create_graph', { graph_id: GRAPH, title: 'Frozen copy' })
    await call('create_document', { graphId: GRAPH, documentId: 'doc-alpha', title: 'Alpha' })
    firstLoad = createGardendContract({ transport: transportOf(cell.apiUrl), crdtWebSocketPolyfill: WS, sourceMirrorStorage: browserStorage })
    await firstLoad.sourceMirror.sync(GRAPH)
  }, 60_000)

  it('a current copy answers; a change the cell announces sends reads to the cell before any pull', async () => {
    expect(firstLoad.sourceMirror.copyStanding(GRAPH)).toBe('current')
    await call('create_document', { graphId: GRAPH, documentId: 'doc-beta', title: 'Beta' })
    // Nothing has told the page: its copy is still what answers (this is what the workspace room is for).
    expect(await docLabels(firstLoad)).toEqual(['Alpha'])
    const epoch = firstLoad.sourceMirror.manager(GRAPH).get().epoch
    firstLoad.sourceMirror.authorityChanged(GRAPH)
    expect(firstLoad.sourceMirror.copyStanding(GRAPH)).toBe('behind')
    expect(await until(() => docLabels(firstLoad), labels => labels.includes('Beta'), 'the cell answers')).toMatchObject({ value: ['Alpha', 'Beta'] })
    // The read above was the cell's: the copy had not been pulled again yet.
    expect(firstLoad.sourceMirror.manager(GRAPH).get().epoch).toBe(epoch)
    // The burst goes quiet, the copy is pulled once, and answers again.
    await until(() => firstLoad.sourceMirror.copyStanding(GRAPH), standing => standing === 'current', 'the copy is pulled when the burst is quiet')
    expect(firstLoad.sourceMirror.manager(GRAPH).get().epoch).not.toBe(epoch)
    expect(await docLabels(firstLoad)).toEqual(['Alpha', 'Beta'])
  })

  it('the graph grows past what one pull carries, and writes go on being made elsewhere', async () => {
    await storeFile(GRAPH, 'past-capacity.bin', 33)
    expect(await pullVerdict()).toBe('source_bundle_too_large')
    await call('create_document', { graphId: GRAPH, documentId: 'doc-after', title: 'Made after the last copy' })
    await call('rename', { graph_id: GRAPH, entity_type: 'document', entity_id: 'doc-alpha', new_name: 'Alpha (renamed)' })
  }, 120_000)

  it('after a reload the copy of the earlier session never answers while the cell can', async () => {
    reloaded = createGardendContract({ transport: transportOf(cell.apiUrl), crdtWebSocketPolyfill: WS, sourceMirrorStorage: browserStorage })
    await reloaded.sourceMirror.open(GRAPH)
    // The copy is there, complete, and one session old.
    expect(reloaded.sourceMirror.bundleFor(GRAPH)).toBeDefined()
    expect(reloaded.sourceMirror.copyStanding(GRAPH)).toBe('unverified')
    const want = ['Alpha (renamed)', 'Beta', 'Made after the last copy']
    // Before any pull has been tried, while it is refused, and after: always the cell's tree.
    expect(await docLabels(reloaded)).toEqual(want)
    const samples: string[][] = []
    const pulling = reloaded.sourceMirror.sync(GRAPH).then(() => 'pulled', () => 'refused')
    let settled = false
    void pulling.then(() => { settled = true })
    while (!settled) {
      samples.push(await docLabels(reloaded))
      await sleep(10)
    }
    expect(await pulling).toBe('refused')
    expect(reloaded.sourceMirror.manager(GRAPH).get().errorCode).toBe('source_bundle_too_large')
    expect(reloaded.sourceMirror.copyStanding(GRAPH)).toBe('refused')
    samples.push(await docLabels(reloaded))
    expect(samples.filter(labels => JSON.stringify(labels) !== JSON.stringify(want))).toEqual([])
    // The copy itself is still the old one: it was not what answered.
    expect(reloaded.sourceMirror.bundleFor(GRAPH)!.documents.map(document => document.documentId).sort()).toEqual(['doc-alpha', 'doc-beta'])
  })

  it('a refused graph is an online graph: the page\'s own write goes to the cell, and the next read has it', async () => {
    await reloaded.mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'doc-own', title: 'Written from the page' })
    expect(reloaded.sourceMirror.manager(GRAPH).outboxRecords().filter(record => record.status === 'pending')).toEqual([])
    expect(await docLabels(reloaded)).toEqual(['Alpha (renamed)', 'Beta', 'Made after the last copy', 'Written from the page'])
    // The cell has it (asked through the other client).
    const workspace = JSON.stringify(await call('get_workspace', { graphId: GRAPH }))
    expect(workspace).toContain('doc-own')
    expect(workspace).toContain('doc-after')
  })

  it('a refused graph is still followed: a later announcement asks again, at the cost of one refusal', async () => {
    const publishes: (string | null)[] = []
    const stop = reloaded.sourceMirror.subscribe((_graphId, state) => publishes.push(state.phase))
    await reloaded.sourceMirror.followAuthority(GRAPH)
    stop()
    // It asked (the mirror went to pulling) and was refused again.
    expect(publishes).toContain('pulling')
    expect(reloaded.sourceMirror.manager(GRAPH).get().errorCode).toBe('source_bundle_too_large')
    expect(reloaded.sourceMirror.copyStanding(GRAPH)).toBe('refused')
  })

  it('when the cell cannot answer, the copy does (what it is kept for)', async () => {
    const front = await httpOnlyFront(cell.apiUrl)
    const partitioned = createGardendContract({ transport: transportOf(front.url), crdtWebSocketPolyfill: WS, sourceMirrorStorage: browserStorage })
    await partitioned.sourceMirror.open(GRAPH)
    expect(await docLabels(partitioned)).toContain('Made after the last copy')
    await front.close()
    // The network is gone: the last complete copy is the tree.
    expect(await docLabels(partitioned)).toEqual(['Alpha', 'Beta'])
  })
})
