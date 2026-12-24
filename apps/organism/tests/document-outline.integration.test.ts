/**
 * REAL INTEGRATION: the outline of a document, read from its room in gardend, and the leaf that shows it.
 *
 * Nothing here has an editor. "Another client" is another MCP session on the same engine.
 */
import { existsSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket as NodeWebSocket } from 'ws'
import type { MnDocumentOutline } from '@shrubbery/components/document-outline'
import { CommandRegistryImpl, createContextChannels, createShellNavigation, type NavigationRequest } from '@shrubbery/nucleus'
import { createValidatedLayoutDocument } from '@shrubbery/nucleus/layout'
import { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import { createDocumentOutlines, type DocumentOutlineService } from '@shrubbery/runtime/editor-services/document-outline'
import { FaceRegistry } from '@shrubbery/runtime/layout/face-registry'
import { createDocOutlineFace, createDocOutlineResourceAdapter, type DocOutlinePage } from '@shrubbery/runtime/layout/faces/doc-outline-face'
import { createLeafHosts } from '@shrubbery/runtime/layout/leaf-host'
import { LayoutResourceBroker } from '@shrubbery/runtime/layout/resource-broker'
import { LayoutSurfaceController } from '@shrubbery/runtime/layout/surface-host'
import { createGardendContract } from '../src/cell/gardend-contract.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GARDEN_BIN = resolveGardendBin()
const GRAPH = 'outlined'
const soon = { timeout: 10_000 }

describe('REAL INTEGRATION: the outline of a document', () => {
  let cell: GardendCell
  let elsewhere: LoopbackMcpClient
  let pool: EditorRoomPool
  let service: DocumentOutlineService

  const write = (documentId: string, content: string) =>
    elsewhere.toolsCall('write_document', { graphId: GRAPH, documentId, format: 'xml', awaitDurable: true, content })

  beforeAll(async () => {
    if (!existsSync(GARDEN_BIN)) {
      throw new Error(`gardend binary not found at ${GARDEN_BIN}. This test REQUIRES the real binary (set GARDEN_BIN).`)
    }
    cell = await spawnGardend({ readyTimeoutMs: 60_000 })
    const transport = { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' }
    elsewhere = new LoopbackMcpClient(transport)
    pool = new EditorRoomPool(createGardendContract({ transport, crdtWebSocketPolyfill: NodeWebSocket as never }).crdt)
    service = createDocumentOutlines({ pool })
    await elsewhere.toolsCall('create_graph', { graph_id: GRAPH, title: 'Outlined' })
    for (const id of ['a', 'b', 'plain']) await elsewhere.toolsCall('create_document', { graphId: GRAPH, documentId: id, title: `Note ${id}` })
    await write('a', '<heading level="1">One</heading><paragraph>First.</paragraph><heading level="2">Two <strong>bold</strong></heading><paragraph>Second.</paragraph>')
    await write('b', '<heading level="1">Other</heading><paragraph>Third.</paragraph>')
    await write('plain', '<paragraph>No heading here.</paragraph>')
  })
  afterAll(async () => { await cell?.kill() })

  it('reads what the engine holds, hears another client, and lets the room go', async () => {
    const { outline, release } = service.acquire(GRAPH, 'b')
    expect(outline.ready).toBe(false)
    const shown = () => outline.headings().map(({ level, text }) => `${level} ${text}`)
    await expect.poll(() => outline.ready, soon).toBe(true)
    expect(shown()).toEqual(['1 Other'])
    await write('b', '<heading level="1">Other</heading><paragraph>Third.</paragraph><heading level="3">Added</heading>')
    await expect.poll(shown, soon).toEqual(['1 Other', '3 Added'])
    release()
    expect(pool.snapshot().attachmentCount).toBe(0)
  })

  describe('the leaf', () => {
    const closers: (() => Promise<void> | void)[] = []
    afterEach(async () => {
      for (const close of closers.splice(0).reverse()) await close()
    })

    /** A page with this one leaf on it, following the open document. */
    async function open(documentId: string | null, page?: DocOutlinePage) {
      const stage = document.body.appendChild(document.createElement('div'))
      const context = createContextChannels()
      const navigations: NavigationRequest[] = []
      const show = (id: string | null) => context.set('active-document', id === null ? null : { kind: 'document', graphId: GRAPH, documentId: id })
      const navigation = createShellNavigation({ document(request) { navigations.push(request); return { status: 'opened', leafId: null } } })
      const hosts = createLeafHosts({ shell: { context, navigation, commands: new CommandRegistryImpl() } })
      const registry = new FaceRegistry()
      registry.register(createDocOutlineFace({ loadPanel: () => import('@shrubbery/components/document-outline') }))
      registry.seal()
      const broker = new LayoutResourceBroker()
      broker.registerAdapter(createDocOutlineResourceAdapter({ outlines: service, ...(page ? { page } : {}) }))
      show(documentId)
      const now = new Date().toISOString()
      const layout = createValidatedLayoutDocument({
        schemaVersion: 1, layoutId: 'outline', scope: 'session', graphId: null, rootNodeId: 'leaf', createdAt: now, updatedAt: now,
        nodes: { leaf: { kind: 'leaf', id: 'leaf', descriptorRevision: 0, descriptor: { schemaVersion: 1, faceId: 'doc.outline', resource: { kind: 'channel', channel: 'active-document' } } } },
      }, { isFaceRegistered: registry.toFaceRegistrationPredicate() })
      if (!layout.ok) throw new Error(JSON.stringify(layout.diagnostics))
      const controller = new LayoutSurfaceController(stage, { registry, broker, leafHosts: () => hosts })
      closers.push(async () => {
        await controller.dispose()
        stage.remove()
      })
      controller.setSize(320, 700)
      controller.setDocument(layout.doc)
      await controller.whenReady()
      const panel = () => stage.querySelector('mn-document-outline') as MnDocumentOutline
      const rows = () => [...panel().shadowRoot!.querySelectorAll<HTMLElement>('[data-heading-id]')]
      return {
        stage, panel, rows, show, context, hosts, navigations,
        texts: () => rows().map((row) => row.textContent),
        commands: () => [...panel().shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>('[data-outline-command]')],
      }
    }

    it('shows the headings with nothing else on the page, follows in the same panel, and publishes nothing', async () => {
      const leaf = await open('a')
      await expect.poll(leaf.texts, soon).toEqual(['One', 'Two bold'])
      expect(leaf.commands()).toEqual([])
      expect(leaf.hosts.header('leaf')).toMatchObject({ title: 'Outline', status: '2 headings' })
      const panel = leaf.panel()
      leaf.show('plain')
      await expect.poll(() => leaf.panel().shadowRoot!.querySelector('mn-empty-state')?.getAttribute('title'), soon).toBe('No headings yet')
      expect(leaf.panel()).toBe(panel)
      expect(leaf.context.get('active-document')).toMatchObject({ documentId: 'plain' })
      expect(leaf.context.get('selection')).toBeNull()
      leaf.show(null)
      await expect.poll(() => leaf.stage.textContent, soon).toBe('Open a document to see its outline.')
      expect(pool.snapshot().attachmentCount).toBe(0)
    })

    it('asks the page to go to a heading, and marks the one that the active block stands under', async () => {
      const leaf = await open('a')
      await expect.poll(() => leaf.rows().length, soon).toBe(2)
      const [one, two] = leaf.rows().map((row) => row.dataset.headingId!)
      leaf.rows()[1]!.click()
      expect(leaf.navigations).toMatchObject([{ target: { kind: 'document', graphId: GRAPH, documentId: 'a' }, at: { blockId: two } }])
      const marked = async (blockId: string, documentId = 'a') => {
        leaf.context.set('active-block', { kind: 'block', graphId: GRAPH, documentId, blockId })
        await leaf.panel().updateComplete
        return leaf.rows().filter((row) => row.getAttribute('aria-current') === 'true').map((row) => row.dataset.headingId)
      }
      expect(await marked(one!)).toEqual([one])
      const blocks = JSON.stringify(await elsewhere.toolsCall('query_blocks', { graphId: GRAPH, documentId: 'a' }))
      const ids = [...blocks.matchAll(/block_?[iI]d\\*"\s*:\s*\\*"([^"\\]+)/g)].map(([, id]) => id!)
      const last = ids[ids.indexOf(two!) + 1]!
      expect(await marked(last)).toEqual([two])
      expect(await marked(two!, 'b')).toEqual([])
    })

    it('offers a person who may not write only what does not write, and runs nothing else for them', async () => {
      const ran: string[] = []
      const told = new Set<() => void>()
      const page = { mayChange: false, zoomedInto: null as string | null, here: true }
      const leaf = await open('a', {
        canChange: () => page.mayChange,
        editor: () => (page.here ? { zoomedInto: page.zoomedInto } : null),
        run: (command) => ran.push(command),
        subscribe(listener) { told.add(listener); return () => { told.delete(listener) } },
      })
      const change = async (next: Partial<typeof page>) => {
        Object.assign(page, next)
        for (const listener of told) listener()
        await leaf.panel().updateComplete
      }
      await expect.poll(() => leaf.rows().length, soon).toBe(2)
      const names = () => leaf.commands().map((button) => button.dataset.outlineCommand)
      expect(names()).toEqual(['selectParent', 'selectAll', 'zoomIn', 'zoomOut'])
      leaf.panel().dispatchEvent(new CustomEvent('mn-outline-command', { detail: { command: 'moveUp' } }))
      leaf.commands()[2]!.click()
      expect(ran).toEqual(['zoomIn'])
      await change({ mayChange: true })
      expect(names()).toHaveLength(9)
      await change({ zoomedInto: leaf.rows()[1]!.dataset.headingId! })
      expect(leaf.texts()).toEqual(['Two bold'])
      await change({ here: false, zoomedInto: null })
      expect(leaf.commands().every(({ disabled }) => disabled)).toBe(true)
      expect(leaf.texts()).toEqual(['One', 'Two bold'])
    })
  })
})
