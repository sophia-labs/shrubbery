/**
 * REAL INTEGRATION: the wires of a document, read from gardend and kept up with whoever changes them.
 *
 * Nothing here has an editor or a page. "Another client" is another MCP session on the same engine.
 */
import { existsSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket as NodeWebSocket } from 'ws'
import type * as Y from 'yjs'
import { CommandRegistryImpl, createContextChannels, createShellNavigation, type NavigationRequest } from '@shrubbery/nucleus'
import { createValidatedLayoutDocument } from '@shrubbery/nucleus/layout'
import { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import { createDocumentWires, type DocumentWires, type DocumentWiresService } from '@shrubbery/runtime/editor-services/document-wires'
import { createGraphIndexes, type GraphIndexService } from '@shrubbery/runtime/editor-services/graph-index'
import { FaceRegistry } from '@shrubbery/runtime/layout/face-registry'
import { createDocWiresFace, createDocWiresResourceAdapter, type DocWiresPage, type DocWiresResourceOptions } from '@shrubbery/runtime/layout/faces/doc-wires-face'
import { createLeafHosts } from '@shrubbery/runtime/layout/leaf-host'
import { LayoutResourceBroker } from '@shrubbery/runtime/layout/resource-broker'
import { LayoutSurfaceController } from '@shrubbery/runtime/layout/surface-host'
import type { ShWiresPanel } from '@shrubbery/runtime/wires-panel/wires-panel'
import { graphCanBeChanged } from '../src/cell/document-access.js'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { LoopbackRestClient } from '../src/cell/loopback-rest.js'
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
  let rest: LoopbackRestClient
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
    rest = new LoopbackRestClient(elsewhere)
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

  it('keeps what it has read when a later reading fails, and tries again by itself', async () => {
    let broken = false
    let readings = 0
    // Refused for real: the engine is asked about a graph it does not have.
    const flaky = createDocumentWires({
      rest: {
        query(graphId, sparql) {
          readings += 1
          return contract.rest.query(broken ? 'no-such-graph' : graphId, sparql)
        },
      },
      wire: contract.wire, pool, baseUrl: () => cell.apiUrl, headers: () => ({ authorization: `Bearer ${cell.token}` }), fetch: nodeFetch,
    })
    await wire('goes', 'a', 'quiet')
    const { wires, release } = flaky.acquire(GRAPH, 'a')
    await wires.ready
    const before = wires.bundle!
    expect(ids(wires)!.out).toContain('goes')
    const told: unknown[] = []
    wires.subscribe(() => told.push(wires.error))

    broken = true
    readings = 0
    await elsewhere.toolsCall('delete', { graphId: GRAPH, type: 'wires', wireId: 'goes' })
    await expect.poll(() => readings, { timeout: 10_000 }).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect([wires.bundle === before, wires.error, told]).toEqual([true, null, []])
    broken = false
    await expect.poll(() => ids(wires)!.out, { timeout: 10_000 }).not.toContain('goes')
    expect(told).toEqual([null])

    // Asked for, and failed: that is told, and the list stays.
    broken = true
    const now = wires.bundle
    await wires.refresh()
    expect([wires.bundle === now, wires.error !== null]).toEqual([true, true])
    release()
  })

  it('reads once after refreshing many, and nothing twice when it is opened', async () => {
    const many = Array.from({ length: 5 }, (_, at) => `many-${at}`)
    await note('hub')
    for (const id of many) await wire(id, 'hub', 'quiet')
    let readings = 0
    const counted = createDocumentWires({
      rest: { query: (graphId, sparql) => { readings += 1; return contract.rest.query(graphId, sparql) } },
      wire: contract.wire, pool, baseUrl: () => cell.apiUrl, headers: () => ({ authorization: `Bearer ${cell.token}` }),
      // The real requests, further apart than what the room says is waited for.
      fetch: (async (url: string, init?: RequestInit) => {
        const answer = await nodeFetch(url, init)
        await new Promise((resolve) => setTimeout(resolve, 300))
        return answer
      }) as typeof fetch,
    })
    const { wires, release } = counted.acquire(GRAPH, 'hub')
    await wires.ready
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    expect([ids(wires)!.out.length, readings]).toEqual([5, 1])
    readings = 0
    await wires.refreshSnapshots(many)
    expect(readings).toBe(1)
    release()
  })

  it('takes a time that the projection writes shorter for the same time', async () => {
    await note('timed')
    await wire('timed', 'timed', 'quiet')
    const room = pool.acquire({ kind: 'workspace', graphId: GRAPH }, 'the one who sets the time')
    await room.provider.whenSynced
    const entry = () => (room.provider.doc as Y.Doc).getMap('wires').get('timed') as Y.Map<unknown> | undefined
    await expect.poll(() => entry() !== undefined, { timeout: 10_000 }).toBe(true)
    let readings = 0
    const counted = createDocumentWires({
      rest: { query: (graphId, sparql) => { readings += 1; return contract.rest.query(graphId, sparql) } },
      wire: contract.wire, pool, baseUrl: () => cell.apiUrl, headers: () => ({}), fetch: nodeFetch,
    })
    const { wires, release } = counted.acquire(GRAPH, 'timed')
    await wires.ready
    entry()!.set('snapshotAt', '2026-12-23T10:00:00.500Z')
    await expect.poll(() => wires.bundle?.outgoingWires[0]?.snapshotAt, { timeout: 10_000 }).toBe('2026-12-23T10:00:00.5Z')
    readings = 0
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    expect(readings).toBe(0)
    release()
    room.release()
  })

  it('asks the engine and not a copy, once the copy is known to be behind', async () => {
    const asked: string[] = []
    const service = createDocumentWires({
      rest: { query: (graphId, sparql) => { asked.push('copy'); return contract.rest.query(graphId, sparql) } },
      live: { query: (graphId, sparql) => { asked.push('engine'); return contract.restConcrete.query(graphId, sparql) } },
      wire: contract.wire, pool, baseUrl: () => cell.apiUrl, headers: () => ({}), fetch: nodeFetch,
    })
    const { wires, release } = service.acquire(GRAPH, 'quiet')
    await wires.ready
    await wires.refresh()
    expect(asked).toEqual(['copy', 'copy'])
    await wire('beyond-the-copy', 'quiet', 'b')
    await expect.poll(() => ids(wires)!.out, { timeout: 10_000 }).toContain('beyond-the-copy')
    expect(asked.slice(2)).not.toContain('copy')
    await wires.remove('beyond-the-copy')
    release()
  })

  describe('the leaf', () => {
    const closers: (() => Promise<void> | void)[] = []
    let refused: string | null = null
    afterEach(async () => {
      for (const close of closers.splice(0).reverse()) await close()
    })

    /** A page with this one leaf on it, following the open document. */
    async function open(documentId: string | null, page?: DocWiresPage, canChange: DocWiresResourceOptions['canChange'] = (graphId) => graphCanBeChanged(rest, graphId), graphIndexes?: GraphIndexService) {
      const stage = document.createElement('div')
      document.body.append(stage)
      const context = createContextChannels()
      const navigations: NavigationRequest[] = []
      const selections: unknown[] = []
      context.subscribe('selection', () => selections.push(context.get('selection')))
      const show = (id: string | null) => context.set('active-document', id === null ? null : { kind: 'document', graphId: GRAPH, documentId: id })
      const navigation = createShellNavigation({
        document(request) {
          navigations.push(request)
          if (request.target.documentId === refused) return { status: 'refused', reason: 'not-found' }
          context.set('active-document', request.target)
          return { status: 'opened', leafId: null }
        },
      })
      const questions: string[] = []
      const hosts = createLeafHosts({
        shell: { context, navigation, commands: new CommandRegistryImpl() },
        ui: () => ({ confirm: async ({ title }) => questions.push(title ?? '') > 0 }),
      })
      const registry = new FaceRegistry()
      registry.register(createDocWiresFace())
      registry.seal()
      const broker = new LayoutResourceBroker()
      broker.registerAdapter(createDocWiresResourceAdapter({
        wires: service,
        canChange,
        ...(graphIndexes ? { graphIndexes } : {}),
        ...(page ? { page } : {}),
      }))
      show(documentId)
      const now = new Date().toISOString()
      const layout = createValidatedLayoutDocument({
        schemaVersion: 1, layoutId: 'wires', scope: 'session', graphId: null, rootNodeId: 'leaf', createdAt: now, updatedAt: now,
        nodes: { leaf: { kind: 'leaf', id: 'leaf', descriptorRevision: 0, descriptor: { schemaVersion: 1, faceId: 'doc.wires', resource: { kind: 'channel', channel: 'active-document' } } } },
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
      const panel = () => stage.querySelector('sh-wires-panel') as ShWiresPanel | null
      const root = () => panel()!.shadowRoot!
      return {
        stage, panel, show, context, hosts, navigations, selections, questions,
        ids: () => [...root().querySelectorAll('[data-wire-id]')].map((card) => card.getAttribute('data-wire-id')),
        control: (wireId: string, name: string) => root().querySelector<HTMLButtonElement>(`[data-wire-id="${wireId}"] [data-wire-panel-${name}]`),
        root,
      }
    }
    const soon = { timeout: 10_000 }

    it('shows a document’s wires with nothing else on the page, and takes the next document in the same panel', async () => {
      await wire('leaf-out', 'a', 'c')
      const leaf = await open('a')
      await expect.poll(leaf.ids, soon).toEqual(['a-b', 'leaf-out', 'c-a'])
      const panel = leaf.panel()
      expect(panel!.getAttribute('aria-busy')).toBe('false')
      expect(leaf.hosts.header('leaf')).toMatchObject({ title: 'Wires' })
      leaf.show('b')
      await expect.poll(leaf.ids, soon).toEqual(['a-b'])
      expect(leaf.panel()).toBe(panel)
      await wire('late', 'c', 'b')
      await expect.poll(leaf.ids, soon).toEqual(['a-b', 'late'])
      leaf.show(null)
      await expect.poll(() => leaf.stage.textContent, soon).toBe('Open a document to see its wires.')
      expect(pool.snapshot().attachmentCount).toBe(0)
    })

    it('says which wire was chosen and asks for its other end, and then says nothing more', async () => {
      const leaf = await open('a')
      await expect.poll(leaf.ids, soon).toContain('a-b')
      leaf.root().querySelector<HTMLElement>('[data-wire-id="a-b"] .endpoint-title')!.click()
      await expect.poll(() => leaf.navigations.length, soon).toBe(1)
      expect(leaf.navigations[0]).toMatchObject({ target: { kind: 'document', graphId: GRAPH, documentId: 'b' } })
      await expect.poll(() => leaf.selections, soon).toEqual([{ kind: 'wire', graphId: GRAPH, wireId: 'a-b' }, null])
    })

    it('does not go on naming a wire whose other end could not be opened', async () => {
      const leaf = await open('a')
      closers.push(() => { refused = null })
      refused = 'b'
      await expect.poll(leaf.ids, soon).toContain('a-b')
      leaf.root().querySelector<HTMLElement>('[data-wire-id="a-b"] .endpoint-title')!.click()
      await expect.poll(() => leaf.selections, soon).toEqual([{ kind: 'wire', graphId: GRAPH, wireId: 'a-b' }, null])
      expect(leaf.context.get('active-document')).toMatchObject({ documentId: 'a' })
    })

    it('opens a wire’s passage, and deletes a wire in the engine', async () => {
      await wire('to-delete', 'a', 'quiet')
      const leaf = await open('a')
      await expect.poll(() => leaf.control('to-delete', 'delete') !== null, soon).toBe(true)
      leaf.control('to-delete', 'context')!.click()
      await expect.poll(() => leaf.root().querySelector('.context-inline')?.textContent ?? '', soon).toContain('What quiet says.')
      leaf.control('to-delete', 'delete')!.click()
      await expect.poll(leaf.ids, soon).not.toContain('to-delete')
      expect(JSON.stringify(await elsewhere.toolsCall('get_wires', { graphId: GRAPH, documentId: 'quiet' }))).not.toContain('to-delete')
    })

    it('does not read a passage again when the panel comes back while the document is still open', async () => {
      const held = service.acquire(GRAPH, 'a')
      closers.push(() => held.release())
      const first = await open('a')
      await expect.poll(() => first.control('a-b', 'context') !== null, soon).toBe(true)
      first.control('a-b', 'context')!.click()
      await expect.poll(() => first.root().querySelector('.context-inline')?.textContent ?? '', soon).toContain('What b says.')
      await closers.pop()!()
      const again = await open('a')
      await expect.poll(() => again.control('a-b', 'context') !== null, soon).toBe(true)
      again.control('a-b', 'context')!.click()
      await again.panel()!.updateComplete
      // At once: a passage that was asked for would still say that it is loading.
      expect(again.root().querySelector('.context-inline')!.textContent).toContain('What b says.')
      // Refreshed, by whoever holds the wires, it is to be read again.
      await held.wires.refreshSnapshots(['a-b'])
      expect(held.wires.contexts.has('a-b')).toBe(false)
    })

    it('leaves open what the person has opened when the list changes, until its wire goes or another document comes', async () => {
      await note('long')
      for (let at = 0; at < 14; at += 1) await wire(`long-${10 + at}`, 'long', 'quiet')
      const leaf = await open('long')
      await expect.poll(() => leaf.root().querySelector('[data-wire-panel-show-more]') !== null, soon).toBe(true)
      const some = leaf.ids().length
      leaf.root().querySelector<HTMLElement>('[data-wire-panel-show-more]')!.click()
      await expect.poll(() => leaf.ids().length, soon).toBe(14)
      expect(some).toBeLessThan(14)
      leaf.control('long-12', 'context')!.click()
      const passage = () => leaf.root().querySelector('.context-inline')?.textContent ?? ''
      await expect.poll(passage, soon).toContain('What quiet says.')
      await wire('long-30', 'long', 'quiet')
      await expect.poll(() => leaf.ids().length, soon).toBe(15)
      expect(passage()).toContain('What quiet says.')
      await elsewhere.toolsCall('delete', { graphId: GRAPH, type: 'wires', wireId: 'long-12' })
      await expect.poll(() => leaf.ids().length, soon).toBe(14)
      expect(passage()).toBe('')
      leaf.show('a')
      await expect.poll(leaf.ids, soon).toContain('a-b')
      leaf.show('long')
      await expect.poll(() => leaf.ids().length, soon).toBe(some)
    })

    it('offers + and the pins only to a page that answers them, and nothing that writes to someone who may not', async () => {
      const alone = await open('a')
      await expect.poll(() => alone.control('a-b', 'delete') !== null, soon).toBe(true)
      expect([alone.root().querySelector('[data-wire-panel-wire-document]'), alone.control('a-b', 'pin')]).toEqual([null, null])

      const page: DocWiresPage = { failed() {}, refreshedAll() {}, title: () => null }
      const shell = await open('a', page)
      await expect.poll(() => shell.root().querySelector('[data-wire-panel-wire-document]') !== null, soon).toBe(true)

      const kept = await open('c', page, () => false)
      await expect.poll(kept.ids, soon).toContain('c-a')
      await kept.panel()!.updateComplete
      expect(kept.root().querySelector('[data-wire-panel-wire-document], [data-wire-panel-refresh-all], [data-wire-panel-refresh], [data-wire-panel-delete]')).toBeNull()
      expect(kept.control('c-a', 'context')).not.toBeNull()
      // Not by an event either.
      kept.panel()!.dispatchEvent(new CustomEvent('mn-wire-delete-request', { detail: { wireId: 'c-a' } }))
      await service.context({ graphId: GRAPH, documentId: 'c' })
      expect(JSON.stringify(await elsewhere.toolsCall('get_wires', { graphId: GRAPH, documentId: 'c' }))).toContain('c-a')
    })

    it('is named by the page until the graph has been read, and lets the wires go when the graph cannot be', async () => {
      const page: DocWiresPage = { failed() {}, refreshedAll() {}, title: (_graphId, documentId) => `The page's ${documentId}` }
      const indexes = createGraphIndexes()
      const leaf = await open('a', page, undefined, indexes)
      await expect.poll(() => leaf.root().querySelector('.subject')?.textContent, soon).toBe("The page's a")
      indexes.publish(GRAPH, [{ kind: 'document', id: 'a', title: 'Note a', parentId: null, order: 0, documentKind: null, textReadOnly: false, sourceFile: null }])
      await expect.poll(() => leaf.root().querySelector('.subject')?.textContent, soon).toBe('Note a')

      const attached = pool.snapshot().attachmentCount
      const adapter = createDocWiresResourceAdapter({ wires: service, canChange: () => true, graphIndexes: { acquire() { throw new Error('This graph has been closed.') } } })
      await expect(adapter.load({ kind: 'document', graphId: GRAPH, documentId: 'quiet' })).rejects.toThrow('closed')
      expect(pool.snapshot().attachmentCount).toBe(attached)
    })

    it('tells the page what failed, or asks the person to read it where there is no page', async () => {
      const failures: string[] = []
      const shell = await open('b', { failed: (what) => void failures.push(what), refreshedAll() {}, title: () => null })
      const alone = await open('b')
      for (const leaf of [shell, alone]) {
        await expect.poll(() => leaf.control('a-b', 'refresh') !== null, soon).toBe(true)
        leaf.panel()!.dispatchEvent(new CustomEvent('mn-wire-refresh-request', { detail: { wireId: 'no-such-wire' } }))
      }
      await expect.poll(() => [failures, alone.questions], soon).toEqual([['refresh'], ['Could not refresh the wires.']])
    })
  })
})
