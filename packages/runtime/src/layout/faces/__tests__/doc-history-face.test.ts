/**
 * The Version history leaf in the real layout engine: a real registry, broker, interpreter, leaf hosts and editor
 * room, over a history kept in memory. This package cannot load the panel component, so what the leaf tells it is
 * read off a plain element of that name. The panel's drawing is tested in components; the two together against a real
 * engine in apps/organism/scripts/leaf-gardend-browser.mts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Doc as YDoc } from 'yjs'
import { CommandRegistryImpl, createContextChannels, createShellNavigation, type ConfirmOpts } from '@shrubbery/nucleus'
import { deepFreeze, type LayoutDocument, type ResourceLocator } from '@shrubbery/nucleus/layout'
import { FaceRegistry } from '../../face-registry.js'
import { LayoutInterpreter } from '../../layout-interpreter.js'
import { createLeafHosts } from '../../leaf-host.js'
import { createMemoryLeafViewStateStore } from '../../leaf-view-state.js'
import { LayoutResourceBroker } from '../../resource-broker.js'
import { EditorRoomPool } from '../../../collab/editor-room-pool.js'
import { NoteChangedSinceHistoryOpened } from '../../../editor-services/document-history-restore.js'
import { versionTimeInWords, type DocumentHistoryService } from '../../../editor-services/document-history-service.js'
import { InProcessCrdtBackend } from '../../../harness/in-process-crdt-backend.js'
import type { DocHistoryCursorDetail, DocHistorySnapshot } from '../../../render-workspace.js'
import { createDocHistoryFace, createDocHistoryResourceAdapter, DOC_HISTORY_FACE_ID } from '../doc-history-face.js'
import { createHojaDocumentResourceAdapter } from '../hoja-document-face.js'

const DAY = Date.UTC(2026, 5, 1, 9)
const HOUR = 3_600_000

/** One document and its versions, kept in memory: the same promises the engine makes, with no engine. */
function memoryHistory(texts: readonly string[] = ['one', 'two', 'three']) {
  const versions = texts.map((text, index) => ({
    text,
    snapshot: { id: `v${index + 1}`, createdAt: DAY + index * HOUR, label: null } as DocHistorySnapshot,
  })).reverse()
  const document = { text: texts.at(-1) ?? '', revision: texts.length }
  const service: DocumentHistoryService = {
    list: async (_graph, documentId, limit) => {
      if (documentId === 'absent') throw new Error('document not found: absent')
      return { snapshots: versions.slice(0, limit).map(({ snapshot }) => snapshot), totalCount: versions.length }
    },
    async text(_graph, _document, version) {
      if (version === 'live') return { ...document, basis: 'xml', title: 'Tidal creek' }
      const found = versions.find(({ snapshot }) => snapshot.id === version)
      if (!found) throw new Error(`snapshot not found: ${version}`)
      return { text: found.text, basis: 'xml', revision: null, title: null }
    },
    async save() {
      if (document.text === 'full') throw new Error('disk full')
      const index = versions.length + 1
      versions.unshift({ text: document.text, snapshot: { id: `v${index}`, createdAt: DAY + index * HOUR, label: null, isManual: true } })
    },
    async bookmark() {},
    async remove(_graph, _document, id) {
      versions.splice(versions.findIndex(({ snapshot }) => snapshot.id === id), 1)
    },
    async restore({ snapshotId, expectedRevision }) {
      if (expectedRevision !== document.revision) throw new NoteChangedSinceHistoryOpened(expectedRevision ?? -1, document.revision)
      document.text = versions.find(({ snapshot }) => snapshot.id === snapshotId)!.text
      document.revision += 1
      return 'restored'
    },
    html: async () => '',
  }
  return { service, document }
}

type Panel = HTMLElement & {
  status: string
  error: string
  snapshots: readonly DocHistorySnapshot[]
  olderId: string
  newerId: string
  olderText: string
  newerText: string
  diffStatus: string
  diffStyle: string
  beforeMissing: boolean
  readOnly: boolean
  actionError: string
}

async function until(holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5_000
  while (!holds()) {
    if (Date.now() > deadline) throw new Error(`never happened: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function layout(resource: ResourceLocator, params?: { readonly before: number }): LayoutDocument {
  return deepFreeze({
    schemaVersion: 1,
    layoutId: 'history',
    scope: 'session',
    graphId: null,
    rootNodeId: 'history',
    nodes: {
      history: {
        kind: 'leaf',
        id: 'history',
        descriptor: { schemaVersion: 1, faceId: DOC_HISTORY_FACE_ID, resource, ...(params ? { params } : {}) },
        descriptorRevision: 0,
      },
    },
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
  })
}

const creek: ResourceLocator = { kind: 'document', graphId: 'g1', documentId: 'creek' }

describe('doc.history', () => {
  let root: HTMLElement
  let interpreter: LayoutInterpreter
  let viewState: ReturnType<typeof createMemoryLeafViewStateStore>

  beforeEach(() => {
    viewState = createMemoryLeafViewStateStore()
    root = document.createElement('div')
    document.body.append(root)
  })
  afterEach(async () => {
    await interpreter.dispose()
    root.remove()
  })

  async function open(
    history: DocumentHistoryService,
    { resource = creek, params, mayChange = true, answer = true }: {
      resource?: ResourceLocator
      params?: { readonly before: number }
      mayChange?: boolean
      answer?: boolean
    } = {},
  ) {
    const asked: ConfirmOpts[] = []
    const pool = new EditorRoomPool(new InProcessCrdtBackend())
    const registry = new FaceRegistry()
    registry.register(createDocHistoryFace({
      loadPanel: async () => {
        if (!customElements.get('mn-doc-history-panel')) customElements.define('mn-doc-history-panel', class extends HTMLElement {})
      },
    }))
    const broker = new LayoutResourceBroker()
    broker.registerAdapter(createDocHistoryResourceAdapter({ pool, history, canChange: async () => mayChange }))
    const commands = new CommandRegistryImpl()
    const hosts = createLeafHosts({
      shell: { context: createContextChannels(), navigation: createShellNavigation({}), commands },
      ui: () => ({
        confirm: async (options) => {
          asked.push(options)
          return answer
        },
      }),
      viewState,
    })
    interpreter = new LayoutInterpreter(root, { registry, broker, leafHosts: () => hosts })
    const result = await interpreter.reconcile(layout(resource, params), { width: 800, height: 600 })
    expect(result.ok).toBe(true)
    const panel = root.querySelector('mn-doc-history-panel') as Panel
    const settled = (): Promise<void> => until(() => panel.getAttribute('aria-busy') === 'false' && panel.diffStatus !== 'loading', 'the first load')
    await settled()
    const run = (id: string): Promise<void> => commands.get(id, 'history')!.run({} as never) as Promise<void>
    const choose = async (olderId: string, newerId = 'live'): Promise<void> => {
      panel.dispatchEvent(new CustomEvent<DocHistoryCursorDetail>('mn-doc-history-cursor-change', { detail: { olderId, newerId, focusedSide: 'older' } }))
      await settled()
    }
    return { panel, pool, hosts, commands, asked, run, choose }
  }

  it('compares the newest version with the live document, alone and with no editor', async () => {
    const { panel, hosts } = await open(memoryHistory().service)
    expect(panel).toMatchObject({ status: 'ready', olderId: 'v3', newerId: 'live', olderText: 'three', newerText: 'three', diffStatus: 'ready', readOnly: false })
    expect(root.querySelector('sh-editor-host')).toBeNull()
    expect(hosts.header('history')).toMatchObject({ title: 'Version history', status: 'Tidal creek' })
  })

  it('opens at the version from before a moment, or says there is none', async () => {
    expect((await open(memoryHistory().service, { params: { before: DAY + 1.5 * HOUR } })).panel.olderId).toBe('v2')
    await interpreter.dispose()
    viewState = createMemoryLeafViewStateStore()
    expect((await open(memoryHistory().service, { params: { before: DAY } })).panel).toMatchObject({ olderId: '', beforeMissing: true })
  })

  it('keeps the chosen comparison for a remount, but not for another document', async () => {
    const { panel, choose } = await open(memoryHistory().service)
    await choose('v1', 'v2')
    panel.dispatchEvent(new CustomEvent('mn-doc-history-diff-style-change', { detail: { diffStyle: 'unified' } }))
    expect(panel).toMatchObject({ olderText: 'one', newerText: 'two' })
    const next = await layoutOf({ ...creek, documentId: 'marsh' })
    expect(next).toMatchObject({ olderId: 'v3', newerId: 'live', diffStyle: 'unified' })

    async function layoutOf(resource: ResourceLocator): Promise<Panel> {
      const doc = layout(resource)
      const node = doc.nodes.history!
      await interpreter.reconcile(
        { ...doc, nodes: { history: { ...node, descriptorRevision: 1 } as typeof node } },
        { width: 800, height: 600 },
      )
      const moved = root.querySelector('mn-doc-history-panel') as Panel
      expect(moved).not.toBe(panel)
      await until(() => moved.getAttribute('aria-busy') === 'false', 'the second load')
      return moved
    }
  })

  it('reads the live side again once an outside write has been still for a second', async () => {
    const { service, document } = memoryHistory()
    const { panel, pool } = await open(service)
    Object.assign(document, { text: 'written elsewhere', revision: 4 })
    const lease = await pool.acquire({ kind: 'doc', graphId: 'g1', docId: 'creek' }, 'elsewhere')
    ;(lease.provider.doc as YDoc).getMap('test').set('written', true)
    await until(() => panel.newerText === 'written elsewhere', 'the live side follows')
    expect(panel.olderId).toBe('v3')
    lease.release()
  })

  it('asks before restoring, in words, and restores what was chosen', async () => {
    const { service, document } = memoryHistory()
    const { asked, run, choose } = await open(service)
    await choose('v1')
    await run('history.restore')
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ variant: 'danger', confirmLabel: 'Restore' })
    expect(asked[0]!.message).toContain('Tidal creek')
    expect(asked[0]!.message).toContain(versionTimeInWords(DAY))
    expect(asked[0]!.message).not.toContain('v1')
    expect(document.text).toBe('one')
  })

  it('does nothing when the answer is no', async () => {
    const { service, document } = memoryHistory()
    const { panel, run, choose } = await open(service, { answer: false })
    await choose('v1')
    await run('history.restore')
    panel.dispatchEvent(new CustomEvent('mn-doc-history-delete', { detail: { snapshotId: 'v1' } }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(document.text).toBe('three')
    expect(panel.snapshots).toHaveLength(3)
  })

  it('refuses to restore over a change the person has not seen, then shows it', async () => {
    const { service, document } = memoryHistory()
    const { panel, run, choose } = await open(service)
    await choose('v1')
    Object.assign(document, { text: 'written elsewhere', revision: 9 })
    await run('history.restore')
    expect(document.text).toBe('written elsewhere')
    expect(panel.actionError).toMatch(/^The document changed after you opened its history\./)
    expect(panel.newerText).toBe('written elsewhere')
    await run('history.restore')
    expect(document.text).toBe('one')
    expect(panel.actionError).toBe('')
  })

  it('shows a failed save in the panel', async () => {
    const { service, document } = memoryHistory()
    const { panel, run } = await open(service)
    document.text = 'full'
    await run('history.save-version')
    expect(panel.actionError).toBe('disk full')
    document.text = 'room again'
    await run('history.save-version')
    expect(panel.actionError).toBe('')
    expect(panel.snapshots).toHaveLength(4)
  })

  it('offers a reader nothing that writes', async () => {
    const { service } = memoryHistory()
    const { panel, commands, asked } = await open(service, { mayChange: false })
    expect(panel.readOnly).toBe(true)
    const offered = (id: string): boolean => commands.get(id, 'history')!.when!({} as never)
    expect(offered('history.save-version')).toBe(false)
    expect(offered('history.restore')).toBe(false)
    // An event the panel would not send, in case something does.
    panel.dispatchEvent(new CustomEvent('mn-doc-history-delete', { detail: { snapshotId: 'v1' } }))
    expect(asked).toEqual([])
  })

  it('says what is wrong with an unknown document, then the exact error', async () => {
    const { panel } = await open(memoryHistory().service, { resource: { ...creek, documentId: 'absent' } })
    expect(panel).toMatchObject({ status: 'error', error: 'This graph has no such document. (document not found: absent)' })
  })
})

describe('the resource', () => {
  it('shares the editor\'s room under its own attachment, and lets it go', async () => {
    const pool = new EditorRoomPool(new InProcessCrdtBackend())
    const editor = createHojaDocumentResourceAdapter(pool)
    const history = createDocHistoryResourceAdapter({ pool, history: memoryHistory().service, canChange: async () => true })
    expect(history.accepts({ kind: 'query', graphId: 'g', queryId: 'q' })).toBe(false)
    const editorRoom = await editor.load(creek)
    const historyRoom = await history.load(creek)
    expect(historyRoom.room.provider.doc).toBe(editorRoom.provider.doc)
    expect(pool.snapshot().rooms.map(({ refCount }) => refCount)).toEqual([2])
    editor.dispose(editorRoom, 'editor')
    expect(pool.snapshot().rooms.map(({ refCount }) => refCount)).toEqual([1])
    history.dispose(historyRoom, 'history')
    expect(pool.snapshot().roomCount).toBe(0)
  })
})
