import { describe, expect, it, vi } from 'vitest'
import '@shrubbery/components'
import { synchronizedCrdtProviderLifecycle } from '@shrubbery/nucleus'
import type { ProviderHandle } from '@shrubbery/nucleus'
import type { MnBottomBar } from '@shrubbery/components'
import { createCenterPanesState, projectCenterPanes } from '@shrubbery/runtime'
import {
  createOrganismShellFeatureHost,
  ORGANISM_APPEARANCE_CHANGE_EVENT,
} from '../shell-features.js'
import { createShellContext } from '../shell-context.js'
import { createGraphIndexes, type GraphIndex, type GraphIndexEntry } from '@shrubbery/runtime/editor-services/graph-index'

function indexOf(graphId: string, entries: readonly GraphIndexEntry[]): GraphIndex {
  const indexes = createGraphIndexes()
  indexes.publish(graphId, entries)
  return indexes.index(graphId)
}
const document_ = (id: string, title: string): GraphIndexEntry & { kind: 'document' } => (
  { id, title, kind: 'document', documentKind: null, parentId: null, order: 1, textReadOnly: false, sourceFile: null }
)

function context(
  host: HTMLElement,
  rerender = vi.fn(),
  options: {
    graphId?: string
    documentId?: string | null
    toolsCall?: (name: string, args: Record<string, unknown>) => Promise<unknown>
    graphIndex?: GraphIndex
  } = {},
) {
  return createShellContext({
    host,
    graphId: options.graphId ?? 'graph-a',
    documentId: options.documentId === undefined ? 'doc-a' : options.documentId,
    app: 'garden',
    source: 'CELL_LIVE',
    deploymentMode: 'playground',
    contract: {
      auth: {
        token: () => 'local-token',
        userId: () => 'local-user',
        whenReady: () => Promise.resolve(),
      },
      runtime: { graphBaseUrl: () => 'http://127.0.0.1:7777' },
      ...(options.toolsCall ? { mcp: { toolsCall: options.toolsCall } } : {}),
    },
    location: new URL('http://localhost/'),
    ...(options.graphIndex ? { graphIndex: options.graphIndex } : {}),
    rerender,
  })
}

class Awareness {
  clientID?: number
  readonly states = new Map<number, unknown>([
    [2, { user: { name: 'Vera', color: '#2563eb' } }],
  ])
  readonly listeners = new Set<() => void>()
  private localState: Record<string, unknown> | null = null
  getStates(): Map<number, unknown> { return this.states }
  getLocalState(): Record<string, unknown> | null { return this.localState }
  setLocalState(state: Record<string, unknown> | null): void {
    this.localState = state
    if (this.clientID !== undefined) {
      if (state) this.states.set(this.clientID, state)
      else this.states.delete(this.clientID)
    }
    for (const callback of this.listeners) callback()
  }
  setLocalStateField(field: string, value: unknown): void {
    this.setLocalState({ ...(this.localState ?? {}), [field]: value })
  }
  on(_event: 'change', callback: () => void): void { this.listeners.add(callback) }
  off(_event: 'change', callback: () => void): void { this.listeners.delete(callback) }
}

describe('createOrganismShellFeatureHost', () => {
  it('projects the current hosted profile through the real settings feature', async () => {
    const host = createOrganismShellFeatureHost()
    let profile = { userId: 'subject-1', username: 'vera', name: 'Véra', email: 'vera@example.test', emailVerified: true }
    const base = context(document.createElement('div'))
    const hosted = { ...base, deploymentMode: 'hosted' as const, contract: {
      ...base.contract, auth: { ...base.contract!.auth, profile: () => profile },
    } }
    try {
      const service = host.routeOptions(hosted, {}).settingsService!
      expect(await service.load()).toMatchObject({ runtimeMode: 'hosted', account: profile, userName: 'Véra', userEmail: profile.email })
      profile = { ...profile, name: 'Updated name', email: '' }
      expect(await service.load()).toMatchObject({ runtimeMode: 'hosted', account: profile, userName: 'Updated name', userEmail: '' })
    } finally { host.destroy() }
  })
  it('persists and reapplies the classic Word page and the editor font through the shell seam', async () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    })
    document.documentElement.removeAttribute('data-editor-material')
    const root = document.createElement('div')
    const shellContext = context(root)
    const firstHost = createOrganismShellFeatureHost()
    try {
      const service = firstHost.routeOptions(shellContext, {}).settingsService!
      await service.select({
        sectionId: 'appearance',
        settingId: 'editorMaterial',
        value: 'classic-word',
      })
      expect(document.documentElement.dataset.editorMaterial).toBe('classic-word')
      await service.select({ sectionId: 'appearance', settingId: 'editorFont', value: 'source-sans' })
      expect(document.documentElement.style.getPropertyValue('--mn-editor-font')).toContain('Source Sans')
      document.documentElement.style.removeProperty('--mn-editor-font')

      document.documentElement.removeAttribute('data-editor-material')
      const restoredHost = createOrganismShellFeatureHost()
      restoredHost.workspaceSnapshot(shellContext, {})
      expect(document.documentElement.dataset.editorMaterial).toBe('classic-word')
      expect(document.documentElement.style.getPropertyValue('--mn-editor-font')).toContain('Source Sans')
      restoredHost.destroy()
      await service.select({ sectionId: 'appearance', settingId: 'editorFont', value: 'default' })
      expect(document.documentElement.style.getPropertyValue('--mn-editor-font')).toBe('')

      await service.select({
        sectionId: 'appearance',
        settingId: 'editorMaterial',
        value: 'continuous',
      })
      expect(document.documentElement.hasAttribute('data-editor-material')).toBe(false)
    } finally {
      firstHost.destroy()
      vi.unstubAllGlobals()
      document.documentElement.removeAttribute('data-editor-material')
    }
  })

  it('applies 98 through the same persisted Settings/chrome appearance seam', async () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    })
    const changes: unknown[] = []
    const listener = (event: Event) => changes.push((event as CustomEvent).detail)
    document.addEventListener(ORGANISM_APPEARANCE_CHANGE_EVENT, listener)
    const host = createOrganismShellFeatureHost()
    try {
      const service = host.routeOptions(context(document.createElement('div')), {}).settingsService!
      await service.select({ sectionId: 'appearance', settingId: 'skin', value: '98' })
      await service.select({ sectionId: 'appearance', settingId: 'theme', value: 'dark' })
      expect(document.documentElement.dataset.skin).toBe('98')
      expect(document.body.dataset.skin).toBe('98')
      expect(document.documentElement.dataset.theme).toBe('dark')
      expect(changes).toEqual([{ skin: '98' }, { theme: 'dark' }])

      document.documentElement.removeAttribute('data-skin')
      document.documentElement.dataset.theme = 'light'
      host.workspaceSnapshot(context(document.createElement('div')), {})
      expect(document.documentElement.dataset.skin).toBe('98')
      expect(document.documentElement.dataset.theme).toBe('dark')
    } finally {
      host.destroy()
      document.removeEventListener(ORGANISM_APPEARANCE_CHANGE_EVENT, listener)
      vi.unstubAllGlobals()
      document.documentElement.removeAttribute('data-skin')
      document.body.removeAttribute('data-skin')
      document.documentElement.dataset.theme = 'light'
      document.body.dataset.theme = 'light'
    }
  })

  it('contributes a capability-scoped controlled settings service without a main.ts adapter', async () => {
    const host = createOrganismShellFeatureHost()
    const root = document.createElement('div')
    const options = host.routeOptions(context(root), {})
    const snapshot = await options.settingsService!.load()
    expect(snapshot.userName).toBe('local-user')
    expect(snapshot.sections.map(section => section.id)).toEqual([
      'account', 'appearance', 'interface', 'api-mcp',
    ])
    expect(snapshot.sections.map(section => section.id)).not.toContain('local-ai')
    expect(snapshot.sections.find(section => section.id === 'api-mcp')?.metrics).toEqual([
      { id: 'api-base', label: 'API base', value: 'http://127.0.0.1:7777' },
      { id: 'mcp-url', label: 'MCP endpoint', value: 'http://127.0.0.1:7777/mcp' },
    ])
    host.destroy()
  })

  it('keeps one operations controller for a graph while Settings is left and opened again', async () => {
    const made = (graphId: string, deploymentMode: 'playground' | 'hosted' = 'playground', documentId: string | null = null) => createShellContext({
      host: document.createElement('div'), graphId, documentId, app: 'garden', source: 'CELL_LIVE', deploymentMode,
      contract: {
        auth: { token: () => 'local-token', userId: () => 'visits-user', isAuthenticated: () => true, whenReady: () => Promise.resolve(), onChange: () => () => undefined },
        runtime: { mode: () => 'local' as const, isGateway: () => false, graphBaseUrl: () => 'http://127.0.0.1:9' },
        ui: { confirm: async () => true, icon: () => ({}) as never, presenceColors: [] },
      },
      location: new URL('http://localhost/settings'), rerender: vi.fn(),
    })
    const host = createOrganismShellFeatureHost()
    const visit = async (...args: Parameters<typeof made>) => {
      const service = host.routeOptions(made(...args), {}).settingsService!
      let told = 0
      const leave = service.subscribe!(() => { told += 1 })
      return { service, leave, told: () => told }
    }
    const first = await visit('graph-visits')
    first.leave()
    const second = await visit('graph-visits', 'playground', 'doc-b')
    const other = await visit('graph-other')
    const hosted = await visit('graph-visits', 'hosted')
    // An action begun in the first visit, whose view is gone, is seen by the second and by no other graph.
    await first.service.action({ sectionId: 'history', actionId: 'refresh-history' })
    expect(first.told()).toBe(0)
    expect(second.told()).toBeGreaterThan(0)
    expect([other.told(), hosted.told()]).toEqual([0, 0])
    host.destroy()
  })

  it('activates authenticated gardend Settings operations through the production feature seam', async () => {
    const requests: Array<{ url: string; authorization: string | null }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('authorization'),
      })
      return new Response(JSON.stringify({ restorePoints: [], nextCursor: null, totalCount: 0 }), {
        headers: { 'content-type': 'application/json' },
      })
    }))
    try {
      const root = document.createElement('div')
      const shellContext = createShellContext({
        host: root,
        graphId: 'graph-a',
        documentId: 'doc-a',
        app: 'garden',
        source: 'CELL_LIVE',
        deploymentMode: 'playground',
        contract: {
          auth: {
            token: () => 'local-token',
            userId: () => 'local-user',
            isAuthenticated: () => true,
            whenReady: () => Promise.resolve(),
            onChange: () => () => undefined,
          },
          runtime: {
            mode: () => 'local' as const,
            isGateway: () => false,
            graphBaseUrl: () => 'http://127.0.0.1:7777',
          },
          ui: {
            confirm: async () => true,
            icon: () => ({}) as never,
            presenceColors: [],
          },
        },
        location: new URL('http://localhost/settings'),
        rerender: vi.fn(),
      })
      const host = createOrganismShellFeatureHost()
      const service = host.routeOptions(shellContext, {}).settingsService!
      const snapshot = await service.load()

      expect(requests.map(request => request.url)).toEqual(expect.arrayContaining([
        'http://127.0.0.1:7777/v1/time-travel/graph-a/restore-points?limit=50',
        'http://127.0.0.1:7777/api/semantic/model/status',
        'http://127.0.0.1:7777/api/semantic/models',
        'http://127.0.0.1:7777/api/semantic/index/status/graph-a',
        'http://127.0.0.1:7777/api/artifacts/ingestion/approaches',
        'http://127.0.0.1:7777/api/artifacts/ingestion/docling/status',
        'http://127.0.0.1:7777/api/artifacts/ingestion/pdf/pipeline',
      ]))
      expect(requests.every(request => request.authorization === 'Bearer local-token')).toBe(true)
      expect(snapshot.sections.find(section => section.id === 'imports')?.actions?.every(action => action.disabled === false)).toBe(true)
      expect(snapshot.sections.find(section => section.id === 'graph-ops')?.actions?.filter(action => !action.disabled).map(action => action.id)).toEqual([
        'duplicate-graph', 'export-graph', 'import-graph',
      ])
      expect(snapshot.sections.find(section => section.id === 'local-ai')).toBeDefined()
      expect(service.subscribe).toBeTypeOf('function')
      host.destroy()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('counts the selected pane before the DOM active flag changes and leaves an empty split blank', () => {
    const root = document.createElement('div')
    for (const [id, value] of [['primary', 'old'], ['secondary', 'selected document']]) {
      const el = document.createElement('sh-editor-host')
      if (id === 'primary') el.id = 'mn-editor-host'
      el.dataset.centerPaneHost = id
      Object.defineProperty(el, 'liveEditor', { value: { getText: () => value } })
      root.appendChild(el)
    }
    const shell = createOrganismShellFeatureHost()
    const stats = (empty: boolean) => shell.workspaceSnapshot(context(root), {
      centerPanes: {
        projection: projectCenterPanes(createCenterPanesState({
          primaryPaneId: 'primary', secondaryPaneId: 'secondary', activePaneId: 'secondary',
          primaryLocation: { kind: 'document', documentId: 'doc-b', graphId: 'graph-a', title: 'Other' },
          secondaryLocation: empty ? { kind: 'home', graphId: 'graph-a' }
            : { kind: 'document', documentId: 'doc-a', graphId: 'graph-a', title: 'Selected' },
        })),
        editorHosts: new Map(),
      },
    }).chrome?.documentStats
    try {
      expect(stats(false)?.words).toBe(2)
      expect(stats(true)).toBeNull()
    } finally {
      shell.destroy()
    }
  })

  it('projects live editor/sidebar/provider state and subscribes through the provider hook', async () => {
    const root = document.createElement('div')
    const editor = document.createElement('div') as unknown as HTMLElement & {
      liveEditor: { getText(): string }
    }
    editor.id = 'mn-editor-host'
    editor.liveEditor = { getText: () => 'One two three' }
    root.appendChild(editor)
    const rerender = vi.fn()
    const shellContext = context(root, rerender, { graphIndex: indexOf('graph-a', [document_('doc-a', 'Living Map')]) })
    const awareness = new Awareness()
    const provider: ProviderHandle = {
      doc: {},
      awareness,
      lifecycle: synchronizedCrdtProviderLifecycle(),
      whenRenderable: Promise.resolve(),
      whenEditable: Promise.resolve(),
      whenSynced: Promise.resolve(),
      renderSource: Promise.resolve('live'),
      destroy() {},
    }
    const host = createOrganismShellFeatureHost()
    const unbind = host.bindProvider(provider, shellContext)
    const snapshot = host.workspaceSnapshot(shellContext, {
      chrome: { activeApp: 'garden' },
      sidebar: {
        sections: [{ id: 'docs', label: 'Docs', nodes: [
          { id: 'doc-a', label: 'Living Map', kind: 'document' },
          { id: 'artifact-a', label: 'Diagram', kind: 'artifact' },
        ] }],
      },
    })

    expect(snapshot.chrome).toMatchObject({
      activeApp: 'garden',
      itemCount: 2,
      documentStats: { words: 3, characters: 13 },
      presence: [{ id: '2', name: 'Vera', color: '#2563eb' }],
      runtimeMode: 'local',
    })
    expect(snapshot.chrome?.breadcrumbs?.[1]).toMatchObject({
      id: 'doc-a',
      label: 'Living Map',
      current: true,
    })
    await Promise.resolve()
    expect(rerender).toHaveBeenCalled()
    unbind()
    expect(awareness.listeners.size).toBe(0)
    host.destroy()
  })

  it('names a note beside a file in the breadcrumb, though the sidebar leaves that note out', () => {
    const shellContext = context(document.createElement('div'), vi.fn(), { graphIndex: indexOf('graph-a', [document_('doc-a', 'Notes on the survey')]) })
    const host = createOrganismShellFeatureHost()
    const snapshot = host.workspaceSnapshot(shellContext, { chrome: { activeApp: 'garden' }, sidebar: { sections: [{ id: 'docs', label: 'Docs', nodes: [] }] } })
    expect(snapshot.chrome?.breadcrumbs?.[1]).toMatchObject({ id: 'doc-a', label: 'Notes on the survey' })
    host.destroy()
  })

  it('wires controlled presence inspect, exact-tab follow, and real self awareness updates', async () => {
    const root = document.createElement('div')
    const bar = document.createElement('mn-bottom-bar') as MnBottomBar
    root.append(bar)
    const editorHost = document.createElement('div')
    editorHost.id = 'mn-editor-host'
    const editorShadow = editorHost.attachShadow({ mode: 'open' })
    const remoteCursor = document.createElement('span')
    remoteCursor.className = 'ProseMirror-yjs-cursor'
    remoteCursor.dataset.presenceClientId = 'ada-tab'
    remoteCursor.scrollIntoView = vi.fn()
    editorShadow.append(remoteCursor)
    root.append(editorHost)

    const awareness = new Awareness()
    awareness.clientID = 1
    awareness.setLocalState({
      user: {
        userId: 'vera', name: 'Vera', color: '#2563eb', type: 'human',
        clientId: 'vera-tab', deviceId: 'vera-device',
      },
      presence: {
        humanId: 'vera', deviceId: 'vera-device', clientId: 'vera-tab',
        connectionEpoch: 1, publishedAt: 1,
      },
    })
    awareness.states.set(2, {
      user: {
        userId: 'ada', name: 'Ada', color: '#16a34a', type: 'human',
        clientId: 'ada-tab', deviceId: 'ada-device',
      },
      cursor: { anchor: {}, head: {} },
      presence: {
        humanId: 'ada', deviceId: 'ada-device', clientId: 'ada-tab',
        connectionEpoch: 1, publishedAt: 2,
      },
    })
    const provider: ProviderHandle = {
      doc: {},
      awareness,
      lifecycle: synchronizedCrdtProviderLifecycle(),
      whenRenderable: Promise.resolve(),
      whenEditable: Promise.resolve(),
      whenSynced: Promise.resolve(),
      renderSource: Promise.resolve('live'),
      destroy() {},
    }
    const rerender = vi.fn()
    const shellContext = context(root, rerender)
    const host = createOrganismShellFeatureHost()
    host.bindProvider(provider, shellContext)

    const project = () => host.workspaceSnapshot(shellContext, { chrome: {} })
    let snapshot = project()
    bar.presence = snapshot.chrome?.presence ?? []
    host.afterWorkspaceRender(shellContext, snapshot)
    const ada = bar.presence.find(person => person.id === 'human:ada')!
    const vera = bar.presence.find(person => person.id === 'human:vera')!

    bar.dispatchEvent(new CustomEvent('mn-presence-open', {
      detail: { person: ada }, bubbles: true, composed: true,
    }))
    snapshot = project()
    bar.presence = snapshot.chrome?.presence ?? []
    host.afterWorkspaceRender(shellContext, snapshot)
    expect(bar.openPresenceId).toBe('human:ada')

    bar.dispatchEvent(new CustomEvent('mn-presence-follow', {
      detail: { person: ada, session: ada.sessions![0], following: true },
      bubbles: true, composed: true,
    }))
    snapshot = project()
    host.afterWorkspaceRender(shellContext, snapshot)
    expect(bar.followedPresenceClientId).toBe('ada-tab')
    expect(remoteCursor.dataset.presenceFollowed).toBe('true')
    expect(remoteCursor.scrollIntoView).toHaveBeenCalled()

    bar.dispatchEvent(new CustomEvent('mn-presence-self-update', {
      detail: { person: vera, name: 'Vera Prime', color: '#7c3aed' },
      bubbles: true, composed: true,
    }))
    expect(awareness.getLocalState()?.user).toMatchObject({
      userId: 'vera', name: 'Vera Prime', color: '#7c3aed', type: 'human',
    })
    host.destroy()
  })

  it('derives reader availability from source metadata and persists Make Editable through MCP', async () => {
    const root = document.createElement('div')
    const editor = document.createElement('div') as HTMLElement & {
      originalFileView?: { available?: boolean; filename?: string }
    }
    editor.id = 'mn-editor-host'
    root.appendChild(editor)
    const rerender = vi.fn()
    const toolsCall = vi.fn(async () => ({ success: true, readOnly: false }))
    const shellContext = context(root, rerender, {
      toolsCall,
      graphIndex: indexOf('graph-a', [{
        ...document_('doc-a', 'Imported Paper'),
        // An import's TEXT is read-only; its row moves like any other.
        textReadOnly: true,
        sourceFile: {
          storageKey: 'local://artifacts/paper/original/paper.pdf',
          originalFilename: 'paper.pdf',
          mimeType: 'application/pdf',
          fileType: 'pdf',
        },
      }]),
    })
    const host = createOrganismShellFeatureHost()
    const base = {}

    const first = host.workspaceSnapshot(shellContext, base)
    host.afterWorkspaceRender(shellContext, first)
    expect(first.editorDocumentAccess).toMatchObject({ readOnly: true, makeEditableStatus: 'idle' })
    expect(editor.originalFileView).toMatchObject({ available: true, filename: 'paper.pdf' })

    root.dispatchEvent(new CustomEvent('mn-editor-make-editable', { bubbles: true }))
    await Promise.resolve()
    await Promise.resolve()
    expect(toolsCall).toHaveBeenCalledWith('make_document_editable', {
      graphId: 'graph-a',
      documentId: 'doc-a',
    })
    const after = host.workspaceSnapshot(shellContext, base)
    expect(after.editorDocumentAccess).toMatchObject({ readOnly: false, makeEditableStatus: 'idle' })

    const otherGraph = context(root, rerender, {
      graphId: 'graph-b',
      toolsCall,
      graphIndex: indexOf('graph-b', [{ ...document_('doc-a', 'Same ID, no source'), textReadOnly: true }]),
    })
    const isolated = host.workspaceSnapshot(otherGraph, {})
    host.afterWorkspaceRender(otherGraph, isolated)
    expect(isolated.editorDocumentAccess).toMatchObject({ readOnly: true })
    expect(editor.originalFileView).toMatchObject({ available: false })
    host.destroy()
  })
})
