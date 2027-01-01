/**
 * Organism shell-feature composition root.
 *
 * Add independent feature controllers to this list. `main.ts` is already wired
 * to the resulting host at every lifecycle boundary, so feature work does not
 * need to edit the monolithic shell again.
 */

import { HostedBilling } from './hosted-billing.js'
import { HostedTakeHome } from './hosted-take-home.js'
import { HostedUsageExplorer } from './usage-explorer.js'
import type { AuthProfile } from '@shrubbery/nucleus/contract'
import type {
  ChromePresenceFollowDetail,
  ChromePresenceOpenDetail,
  ChromePresenceSelfUpdateDetail,
  MnBottomBar,
  MnSettingsActionDetail,
  MnSettingsSelectChangeDetail,
  MnSettingsToggleChangeDetail,
} from '@shrubbery/components'
import type { ShrubberyContract } from '@shrubbery/nucleus'
import type { RenderWorkspaceOptions } from '@shrubbery/runtime'
import { purgeHostedChatWindows, purgeRideChatState } from '@shrubbery/runtime'
import {
  applyEditorMaterial,
  applySkin,
  applyTheme,
  isVisualIdentitySkin,
  type Theme,
  type VisualIdentitySkin,
} from '@shrubbery/tokens'
import {
  type AccessGrantGateway,
  type AccessGrantUi,
  OrganismAccessGrantController,
} from './access-grant-controller.js'
import {
  OrganismChromeController,
  revealFollowedPresenceCursor,
} from './chrome-controller.js'
import { createReadingFeature } from './reading-feature.js'
import type { ReadingPlace } from './reading-pane.js'
import { PRESENCE_COLORS } from './crdt-presence.js'
import { GardendLocalAiSettings } from './local-ai-settings.js'
import { createGrapevineFeature } from './grapevine-feature.js'
import { createChoreographModesFeature } from './choreograph-modes-feature.js'
import { createFlowAppFeature } from './flow-feature.js'
import { flowAppEnabled } from './flow-workspace.js'
import {
  PHANES_CONTROL_GRAPH_ID,
  PhanesControlApi,
  type PhanesControlMcp,
} from './phanes-control-api.js'
import type { ProviderSecretStore } from './provider-secret-store.js'
import { GardendSettingsOperations } from './settings-operations.js'
import {
  DEFAULT_SKIN,
  readAppearancePreferences,
  readAccessibilityPreferences,
  readEditorMaterialPreference,
  readEditorTypePreferences,
  readValueGutterPreference,
  applyEditorTypePreferences,
  resolveThemePreference,
} from './settings-service.js'
import type { ShellContext } from './shell-context.js'
import {
  createShellFeatureHost,
  type ShellFeature,
  type ShellFeatureHost,
} from './shell-feature-host.js'
import { OrganismTtsController, type TtsEditorHost } from './tts-controller.js'
import './phanes-control-editor.js'
import {
  AGENT_STUDIO_GRAPH_ID,
  AgentStudioApi,
} from './agent-studio-api.js'
import type { MnPhanesControlEditor } from './phanes-control-editor.js'
import { HostedSettingsCapabilities, hostedCapabilitiesOf, hostedGraphSettingsWritable } from './settings-capabilities.js'
import './agent-studio-editor.js'
import { createGatewayApiKeyClient, type ApiKeyGatewayRootTransport } from './api-key-client.js'
import { ApiKeyStore } from './api-key-store.js'
import type { MnAgentStudioEditor } from './agent-studio-editor.js'
import { nativeInvoke } from './native-host.js'
import { activeSelfHostSession, createShellSettingsService } from './self-host.js'
import { ZoteroSettings } from './zotero-settings.js'

interface FeatureContract {
  readonly auth?: {
    userId(): string
    profile?(): AuthProfile | null
    token?(): string | null | undefined
    whenReady?(): Promise<void>
    signOut?(): Promise<void>
  }
  readonly runtime?: {
    graphBaseUrl(graphId: string): string
  }
  readonly providerSecrets?: ProviderSecretStore
  readonly rawMcp?: PhanesControlMcp
  readonly gateway?: {
    readonly gatewayBaseUrl: string
    graphs(): Promise<unknown>
    /** The owner a graph call routes to (GatewayTransport.ownerOf). */
    ownerOf?(graphId: string): string | undefined
  } & Partial<ApiKeyGatewayRootTransport>
}

/** The owner the contract routes this graph to, or undefined (unknown, or ambiguous: the check then refuses). */
function graphOwnerOf(contract: FeatureContract | null, graphId: string): string | undefined {
  try { return contract?.gateway?.ownerOf?.(graphId) } catch { return undefined }
}

const phanesControlApis = new WeakMap<object, PhanesControlApi>()
const agentStudioApis = new WeakMap<object, AgentStudioApi>()

/** A transport is not permission. Only a subject-bound server grant admits Phanes. */
function phanesControlApiFor(value: unknown): PhanesControlApi | undefined {
  if (!value || typeof value !== 'object') return undefined
  const contract = value as FeatureContract
  const { rawMcp, auth, gateway } = contract
  if (!rawMcp || typeof rawMcp.callTool !== 'function'
    || !auth || typeof auth.token !== 'function' || !gateway?.gatewayBaseUrl) return undefined
  const key = value
  let api = phanesControlApis.get(key)
  if (!api) {
    api = new PhanesControlApi(rawMcp, new HostedSettingsCapabilities({
      userId: () => auth.userId(), token: () => auth.token!(), whenReady: () => auth.whenReady?.() ?? Promise.resolve(),
    }, gateway.gatewayBaseUrl))
    phanesControlApis.set(key, api)
  }
  return api
}

function agentStudioApiFor(value: unknown): AgentStudioApi | undefined {
  if (!value || typeof value !== 'object') return undefined
  const rawMcp = (value as Partial<FeatureContract>).rawMcp
  if (!rawMcp || typeof rawMcp !== 'object') return undefined
  const key = rawMcp as object
  let api = agentStudioApis.get(key)
  if (!api) {
    api = new AgentStudioApi(rawMcp)
    agentStudioApis.set(key, api)
  }
  return api
}

export const ORGANISM_APPEARANCE_CHANGE_EVENT = 'mn-organism-appearance-change'

export interface OrganismAppearanceChangeDetail {
  readonly skin?: VisualIdentitySkin
  readonly theme?: Theme
}


function browserStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'object' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

/** The snapshot has the pending pane selection before the DOM catches up.
 * The fixed #mn-editor-host id always belongs to the primary pane. */
function projectedEditor(context: ShellContext<unknown>, snapshot: Readonly<RenderWorkspaceOptions>): HTMLElement | null {
  const panes = snapshot.centerPanes?.projection
  if (!panes) return context.host.querySelector('#mn-editor-host')
  const pane = panes.panes.find(item => item.id === panes.activePaneId)
  if (pane?.current.kind !== 'document' || pane.current.graphId !== context.graphId || pane.current.documentId !== context.documentId) return null
  const token = pane.id.replace(/[^a-zA-Z0-9_-]/g, '-')
  const selector = `sh-editor-host[data-center-pane-host="${token}"]`
  return context.host.querySelector<HTMLElement>(selector)
    ?? context.host.querySelector('sh-center-panes')?.shadowRoot?.querySelector<HTMLElement>(selector)
    ?? null
}

function editorText(context: ShellContext<unknown>, snapshot: Readonly<RenderWorkspaceOptions>): string | null {
  const host = projectedEditor(context, snapshot) as { liveEditor?: { getText(): string } | null } | null
  return host?.liveEditor?.getText() ?? null
}

type SettingsOperationsContract = Pick<ShrubberyContract, 'auth' | 'runtime' | 'ui'>

function settingsOperationsContract(value: unknown): SettingsOperationsContract | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<SettingsOperationsContract>
  return candidate.auth
    && typeof candidate.auth.token === 'function'
    && typeof candidate.auth.userId === 'function'
    && candidate.runtime
    && typeof candidate.runtime.graphBaseUrl === 'function'
    && candidate.ui
    && typeof candidate.ui.confirm === 'function'
    ? candidate as SettingsOperationsContract
    : null
}

interface HostedAccessContract {
  /** The production CognitoAuthSession also has `snapshot()`, whose `identity` is the signed-in email. */
  readonly auth: { userId(): string; snapshot?(): { readonly identity?: string } }
  readonly gateway: AccessGrantGateway
  readonly ui: AccessGrantUi
}

/** `?access=1` (Home's Share button): the dialog opens once the graph has loaded, and the parameter leaves the URL. */
export function accessOpenRequested(location: URL): boolean {
  return location.searchParams.get('access') === '1'
}

export function withoutAccessOpenRequest(location: URL): URL {
  const url = new URL(location.href)
  url.searchParams.delete('access')
  return url
}

function hostedAccessContract(value: unknown): HostedAccessContract | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<HostedAccessContract>
  return candidate.auth
    && typeof candidate.auth.userId === 'function'
    && candidate.gateway
    && typeof candidate.gateway.access === 'function'
    && typeof candidate.gateway.putAccess === 'function'
    && typeof candidate.gateway.deleteAccess === 'function'
    && candidate.ui
    && typeof candidate.ui.confirm === 'function'
    ? candidate as HostedAccessContract
    : null
}

function applyPreference(
  detail: MnSettingsToggleChangeDetail | MnSettingsSelectChangeDetail,
): void {
  const root = document.documentElement
  if ('value' in detail && detail.settingId === 'theme') {
    const preference = detail.value === 'light' || detail.value === 'dark'
      ? detail.value
      : 'system'
    const theme = resolveThemePreference(preference)
    applyTheme({ theme, target: root })
    applyTheme({ theme, target: document.body })
    document.dispatchEvent(new CustomEvent<OrganismAppearanceChangeDetail>(
      ORGANISM_APPEARANCE_CHANGE_EVENT,
      { detail: { theme } },
    ))
  } else if ('value' in detail && detail.settingId === 'skin') {
    const skin = isVisualIdentitySkin(detail.value) ? detail.value : DEFAULT_SKIN
    applySkin({ skin, target: root })
    applySkin({ skin, target: document.body })
    document.dispatchEvent(new CustomEvent<OrganismAppearanceChangeDetail>(
      ORGANISM_APPEARANCE_CHANGE_EVENT,
      { detail: { skin } },
    ))
  } else if ('checked' in detail && detail.settingId === 'reducedMotion') {
    root.toggleAttribute('data-reduced-motion', detail.checked)
  } else if ('checked' in detail && detail.settingId === 'reducedTransparency') {
    root.toggleAttribute('data-reduced-transparency', detail.checked)
  } else if ('value' in detail && detail.settingId === 'editorMaterial') {
    const material = detail.value === 'paper' || detail.value === 'classic-word'
      ? detail.value
      : 'continuous'
    applyEditorMaterial({ material, target: root })
  } else if ('value' in detail && (detail.settingId === 'editorFont' || detail.settingId === 'lineWidth' || detail.settingId === 'textSize')) {
    // The service persisted the change before calling here.
    applyEditorTypePreferences(readEditorTypePreferences(browserStorage()), root)
  } else if ('checked' in detail && detail.settingId === 'valueGutter') {
    root.toggleAttribute('data-value-gutter', detail.checked)
  } else if ('checked' in detail && detail.settingId === 'panelLabels') {
    root.toggleAttribute('data-panel-labels', detail.checked)
  }
}

function applyStoredAppearance(): void {
  applyEditorTypePreferences(readEditorTypePreferences(browserStorage()), document.documentElement)
  const appearance = readAppearancePreferences(browserStorage())
  const accessibility = readAccessibilityPreferences(browserStorage())
  const theme = resolveThemePreference(appearance.theme)
  document.documentElement.toggleAttribute('data-reduced-motion', accessibility.reducedMotion)
  document.documentElement.toggleAttribute('data-reduced-transparency', accessibility.reducedTransparency)
  document.documentElement.toggleAttribute('data-value-gutter', readValueGutterPreference(browserStorage()))
  for (const target of [document.documentElement, document.body]) {
    applySkin({ skin: appearance.skin, target })
    applyTheme({ theme, target })
  }
}

export async function settingsAction(
  context: ShellContext<unknown>,
  detail: MnSettingsActionDetail,
  apiBaseUrl: string,
  mcpUrl: string,
): Promise<void> {
  const contract = context.contract as FeatureContract | null
  if (detail.actionId === 'sign-out' && contract?.auth?.signOut) {
    // The text of earlier conversations that a chat keeps to show again is private text this
    // sign-in read: it goes first, whether or not the provider can be reached to end the session.
    purgeHostedChatWindows(browserStorage())
    purgeRideChatState(browserStorage())
    await contract.auth.signOut()
    globalThis.location?.assign('/signin')
    return
  }
  if (detail.actionId === 'copy-api-url' || detail.actionId === 'copy-mcp-url') {
    const value = detail.actionId === 'copy-api-url' ? apiBaseUrl : mcpUrl
    // navigator.clipboard exists only in secure contexts (HTTPS, localhost); the settings page shows this message.
    const clipboard = globalThis.navigator?.clipboard
    if (!clipboard?.writeText) {
      throw new Error(`Copying needs the clipboard, which this browser offers only over HTTPS or on localhost.${value ? ` The URL: ${value}` : ''}`)
    }
    await clipboard.writeText(value)
    return
  }
  if (detail.actionId === 'open-history' && context.documentId) {
    document.dispatchEvent(new CustomEvent('mn-editor-history-open', {
      detail: { documentId: context.documentId },
      bubbles: true,
      composed: true,
    }))
  }
}

const settingsOperationsOfGraph = new Map<string, GardendSettingsOperations>()

/** One controller for each graph while the page lives: an import goes on, and is reported, though Settings was left. */
function settingsOperations(
  contract: SettingsOperationsContract,
  context: Pick<ShellContext<unknown>, 'graphId' | 'documentId'>,
  runtimeMode: 'local' | 'hosted',
  base: string,
): GardendSettingsOperations {
  const owner = graphOwnerOf(contract as FeatureContract, context.graphId)
  const make = () => new GardendSettingsOperations(contract, context.graphId, context.documentId, runtimeMode)
  // Graph ids are unique only per owner: one whose owner is not known is not kept, lest it answer for another's.
  if (runtimeMode === 'hosted' && !owner) return make()
  const key = JSON.stringify([runtimeMode, base, contract.auth.userId(), owner ?? '', context.graphId])
  const kept = settingsOperationsOfGraph.get(key)
  if (kept) {
    kept.revisit(contract, context.documentId)
    return kept
  }
  const operations = make()
  settingsOperationsOfGraph.set(key, operations)
  return operations
}

const SETTINGS_ACTIONS = new Set(['sign-out', 'copy-api-url', 'copy-mcp-url', 'open-history'])

function settingsFeature<TContract>(): ShellFeature<TContract> {
  return {
    id: 'settings-controller',
    workspaceSnapshot() {
      applyStoredAppearance()
      applyEditorMaterial({
        material: readEditorMaterialPreference(browserStorage()),
        target: document.documentElement,
      })
    },
    routeOptions(context) {
      applyStoredAppearance()
      applyEditorMaterial({
        material: readEditorMaterialPreference(browserStorage()),
        target: document.documentElement,
      })
      const contract = context.contract as FeatureContract | null
      const runtimeMode = context.deploymentMode === 'hosted' ? 'hosted' : 'local'
      const base = contract?.runtime?.graphBaseUrl(context.graphId) ?? ''
      const invoke = nativeInvoke()
      const operationsContract = settingsOperationsContract(context.contract)
      const operations = operationsContract
        ? settingsOperations(operationsContract, context, runtimeMode, base)
        : undefined
      const localAi = operationsContract
        ? new GardendLocalAiSettings(operationsContract, context.graphId, {
            runtimeMode,
            canWrite: runtimeMode === 'hosted' ? () => hostedGraphSettingsWritable(
              operationsContract.auth, context.graphId,
              () => contract?.gateway?.graphs() ?? Promise.resolve([]),
              graphOwnerOf(contract, context.graphId),
            ) : undefined,
          })
        : undefined
      const phanesControl = phanesControlApiFor(context.contract)
      return {
        settingsService: createShellSettingsService({
          apiKeyGraphs: runtimeMode === 'hosted' && contract?.gateway ? async () => {
            const subject = contract.auth?.userId()
            const rows = await contract.gateway!.graphs()
            if (!subject || subject !== contract.auth?.userId() || !Array.isArray(rows)) throw new Error('Graph list unavailable')
            return rows.filter((row): row is { owner: string; graphId: string; title?: string } =>
              typeof row?.owner === 'string' && typeof row?.graphId === 'string')
          } : undefined,
          apiKeyStore: runtimeMode === 'hosted' && contract?.gateway?.listApiKeys && contract.gateway.createApiKey && contract.gateway.deleteApiKey
            ? new ApiKeyStore(createGatewayApiKeyClient(contract.gateway as ApiKeyGatewayRootTransport))
            : undefined,
          runtimeMode,
          userName: contract?.auth?.userId() ?? (runtimeMode === 'local' ? 'Local user' : ''),
          account: runtimeMode === 'hosted' ? () => contract?.auth?.profile?.() ?? (
            contract?.auth?.userId() ? {
              userId: contract.auth.userId(), username: '', name: '', email: '', emailVerified: null,
            } : null
          ) : undefined,
          apiBaseUrl: base,
          mcpUrl: base ? `${base.replace(/\/$/, '')}/mcp` : '',
          storage: browserStorage(),
          invoke,
          providerSecrets: contract?.providerSecrets,
          usageExplorer: runtimeMode === 'hosted' && contract?.auth?.token && contract.gateway?.gatewayBaseUrl
            ? new HostedUsageExplorer({ userId: () => contract.auth!.userId(), token: () => contract.auth!.token!(), whenReady: () => contract.auth!.whenReady?.() ?? Promise.resolve() }, contract.gateway.gatewayBaseUrl)
            : undefined,
          takeHome: runtimeMode === 'hosted' && contract?.auth?.token && contract.gateway?.gatewayBaseUrl
            ? new HostedTakeHome({
                userId: () => contract.auth!.userId(), token: () => contract.auth!.token!(),
                whenReady: () => contract.auth!.whenReady?.() ?? Promise.resolve(),
              }, contract.gateway.gatewayBaseUrl, undefined, undefined, undefined, hostedCapabilitiesOf(contract))
            : undefined,
          billing: runtimeMode === 'hosted' && contract?.auth?.token && contract.gateway?.gatewayBaseUrl
            ? new HostedBilling({
                userId: () => contract.auth!.userId(), token: () => contract.auth!.token!(),
                whenReady: () => contract.auth!.whenReady?.() ?? Promise.resolve(),
              }, contract.gateway.gatewayBaseUrl)
            : undefined,
          operations,
          localAi,
          zotero: operationsContract && !activeSelfHostSession()?.visitor
            ? new ZoteroSettings(operationsContract, context.graphId)
            : undefined,
          phanesControl,
          onPreferenceChange: applyPreference,
          isActionAvailable: actionId => SETTINGS_ACTIONS.has(actionId) && (
            actionId !== 'sign-out' || typeof contract?.auth?.signOut === 'function'
          ) && (actionId !== 'open-history' || Boolean(context.documentId)),
          onAction: detail => settingsAction(context, detail, base, base ? `${base.replace(/\/$/, '')}/mcp` : ''),
        }),
      }
    },
  }
}

/**
 * Bind the graph-authored Phanes workspace stamp to its host-owned authority.
 * The graph chooses the admitted presentation tag; code fixes the target graph
 * and refuses to hand the cross-graph capability to the same tag in any other
 * workspace.
 */
export function createPhanesControlWorkspaceFeature<TContract>(): ShellFeature<TContract> {
  let generation = 0
  const priorDisplay = new WeakMap<HTMLElement, { value: string; priority: string }>()
  return {
    id: 'phanes-control-workspace',
    afterWorkspaceRender(context) {
      const current = ++generation
      const controls = context.host.querySelectorAll<MnPhanesControlEditor>('mn-phanes-control-editor')
      const api = context.graphId === PHANES_CONTROL_GRAPH_ID
        ? phanesControlApiFor(context.contract)
        : undefined
      for (const control of controls) {
        control.workspaceSurface = true
        control.api = null
        if (!priorDisplay.has(control)) priorDisplay.set(control, {
          value: control.style.getPropertyValue('display'), priority: control.style.getPropertyPriority('display'),
        })
        control.hidden = true
        control.style.setProperty('display', 'none', 'important')
      }
      if (!api || !controls.length) return
      void api.refreshAuthorization().then(allowed => {
        if (!allowed || current !== generation || !api.isAvailable()) return
        for (const control of controls) {
          if (!context.host.contains(control)) continue
          const display = priorDisplay.get(control)!
          control.hidden = false
          if (display.value) control.style.setProperty('display', display.value, display.priority)
          else control.style.removeProperty('display')
          control.api = api
        }
      }).catch(() => { /* Remain hidden with no API on any capability failure. */ })
    },
    destroy() { generation += 1 },
  }
}

export function createAgentStudioWorkspaceFeature<TContract>(): ShellFeature<TContract> {
  return {
    id: 'agent-studio-workspace',
    afterWorkspaceRender(context) {
      const editors = context.host.querySelectorAll<MnAgentStudioEditor>('mn-agent-studio-editor')
      const api = context.graphId === AGENT_STUDIO_GRAPH_ID
        ? agentStudioApiFor(context.contract)
        : undefined
      for (const editor of editors) {
        editor.workspaceSurface = true
        editor.api = api ?? null
      }
    },
  }
}

function chromeFeature<TContract>(): ShellFeature<TContract> {
  let controller: OrganismChromeController | null = null
  let listeningRoot: HTMLElement | null = null
  const ensure = (context: ShellContext<TContract>): OrganismChromeController => {
    controller ??= new OrganismChromeController({
      runtimeMode: context.deploymentMode === 'hosted' ? 'hosted' : 'local',
      requestRender: context.rerender,
    })
    return controller
  }
  const onPresenceOpen = (event: Event): void => {
    const detail = (event as CustomEvent<ChromePresenceOpenDetail>).detail
    if (detail?.person?.id) controller?.openPresence(detail.person.id)
  }
  const onPresenceClose = (): void => controller?.closePresence()
  const onPresenceFollow = (event: Event): void => {
    const detail = (event as CustomEvent<ChromePresenceFollowDetail>).detail
    if (!detail?.session?.clientId) return
    controller?.setFollowedPresenceClient(detail.session.clientId, detail.following)
  }
  const onPresenceSelfUpdate = (event: Event): void => {
    const detail = (event as CustomEvent<ChromePresenceSelfUpdateDetail>).detail
    if (!detail?.person?.id) return
    controller?.updateSelfPresence(detail.person.id, {
      ...(detail.name === undefined ? {} : { name: detail.name }),
      ...(detail.color === undefined ? {} : { color: detail.color }),
    })
  }
  const onPresenceOverflowToggle = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly open?: boolean }>).detail
    controller?.setPresenceOverflowOpen(Boolean(detail?.open))
  }
  const listen = (root: HTMLElement): void => {
    if (listeningRoot === root) return
    if (listeningRoot) {
      listeningRoot.removeEventListener('mn-presence-open', onPresenceOpen)
      listeningRoot.removeEventListener('mn-presence-close', onPresenceClose)
      listeningRoot.removeEventListener('mn-presence-follow', onPresenceFollow)
      listeningRoot.removeEventListener('mn-presence-self-update', onPresenceSelfUpdate)
      listeningRoot.removeEventListener('mn-presence-overflow-toggle', onPresenceOverflowToggle)
    }
    listeningRoot = root
    root.addEventListener('mn-presence-open', onPresenceOpen)
    root.addEventListener('mn-presence-close', onPresenceClose)
    root.addEventListener('mn-presence-follow', onPresenceFollow)
    root.addEventListener('mn-presence-self-update', onPresenceSelfUpdate)
    root.addEventListener('mn-presence-overflow-toggle', onPresenceOverflowToggle)
  }
  return {
    id: 'workspace-chrome-controller',
    bindProvider(provider, context) {
      ensure(context).bindProvider(provider)
      return () => controller?.bindProvider(null)
    },
    workspaceSnapshot(context, snapshot) {
      const projection = ensure(context).snapshot({
        graphId: context.graphId,
        documentId: context.documentId,
        documentTitle: (context.documentId && context.graphIndex?.entry(context.documentId)?.title) || null,
        sidebarSections: snapshot.sidebar?.sections,
        editorText: editorText(context as ShellContext<unknown>, snapshot),
      })
      return {
        chrome: {
          ...snapshot.chrome,
          ...projection,
          documentExportAvailable: Boolean(context.documentId),
          onBreadcrumbOpen: ({ breadcrumb }) => {
            if (breadcrumb.kind === 'graph') {
              context.host.dispatchEvent(new CustomEvent('mn-navigate-home', {
                bubbles: true,
                composed: true,
              }))
            }
          },
          onBreadcrumbMenuOpen: (detail) => {
            context.host.dispatchEvent(new CustomEvent('mn-breadcrumb-menu-open', {
              detail,
              bubbles: true,
              composed: true,
            }))
          },
        },
      }
    },
    afterWorkspaceRender(context) {
      listen(context.host)
      const bar = context.host.querySelector('mn-bottom-bar') as MnBottomBar | null
      const interaction = controller?.interactionState()
      if (bar && interaction) {
        bar.openPresenceId = interaction.openPresenceId
        bar.followedPresenceClientId = interaction.followedPresenceClientId
        bar.selfPresenceEditable = interaction.selfPresenceEditable
        bar.presenceColors = PRESENCE_COLORS
        bar.presenceOverflowOpen = interaction.presenceOverflowOpen
      }
      revealFollowedPresenceCursor(
        context.host,
        interaction?.followedPresenceClientId ?? null,
      )
    },
    destroy() {
      if (listeningRoot) {
        listeningRoot.removeEventListener('mn-presence-open', onPresenceOpen)
        listeningRoot.removeEventListener('mn-presence-close', onPresenceClose)
        listeningRoot.removeEventListener('mn-presence-follow', onPresenceFollow)
        listeningRoot.removeEventListener('mn-presence-self-update', onPresenceSelfUpdate)
        listeningRoot.removeEventListener('mn-presence-overflow-toggle', onPresenceOverflowToggle)
      }
      controller?.destroy()
      controller = null
      listeningRoot = null
    },
  }
}

function hostedAccessFeature<TContract>(): ShellFeature<TContract> {
  let controller: OrganismAccessGrantController | null = null
  let autoOpenedGraphId: string | null = null
  const ensure = (context: ShellContext<TContract>): OrganismAccessGrantController => {
    controller ??= new OrganismAccessGrantController({ requestRender: context.rerender })
    return controller
  }
  return {
    id: 'hosted-access-grants',
    workspaceSnapshot(context, snapshot) {
      const contract = context.deploymentMode === 'hosted'
        ? hostedAccessContract(context.contract)
        : null
      const currentUserId = contract?.auth.userId().trim() ?? ''
      if (!contract || !currentUserId || !context.graphId.trim()) {
        controller?.setScope(null)
        return {
          chrome: {
            ...snapshot.chrome,
            access: null,
          },
        }
      }
      // By key: the open graph is the active workspace, and another owner's graph may share its id.
      const activeKey = snapshot.chrome?.activeWorkspaceId || context.graphId
      const workspace = snapshot.chrome?.workspaces?.find(item => (item.key || item.graphId) === activeKey)
      if (workspace?.localCreation) {
        // A local Owner placeholder is not hosted grant-management authority.
        controller?.setScope(null)
        return { chrome: { ...snapshot.chrome, access: null } }
      }
      const graphCrumb = snapshot.chrome?.breadcrumbs?.find(item => item.kind === 'graph')
      const active = ensure(context)
      const accessOwner = graphOwnerOf(contract as unknown as FeatureContract, context.graphId)
      let identity = ''
      try { identity = contract.auth.snapshot?.().identity?.trim() ?? '' } catch { identity = '' }
      active.setScope({
        gateway: contract.gateway,
        ui: contract.ui,
        graphId: context.graphId,
        graphTitle: workspace?.title || graphCrumb?.label || context.graphId,
        currentUserId,
        roleHint: workspace?.role ?? 'unknown',
        ...(identity.includes('@') ? { currentUserEmail: identity } : identity ? { currentUserName: identity } : {}),
        ...(accessOwner ? { owner: accessOwner } : {}),
        // Left: the graph is gone from this account. Home reads the catalog afresh on its own page.
        onLeft: () => { globalThis.location?.assign('/home') },
      })
      // Home's Share button lands on `/g/<id>?access=1`: open the dialog once the graph's tree is in.
      if (
        accessOpenRequested(context.location)
        && autoOpenedGraphId !== activeKey
        && workspace
        && snapshot.sidebar?.status === 'ready'
      ) {
        autoOpenedGraphId = activeKey
        active.requestOpen()
        try {
          const history = globalThis.history
          if (history && globalThis.location?.href === context.location.href) {
            history.replaceState(history.state, '', withoutAccessOpenRequest(context.location).href)
          }
        } catch { /* the request is already honoured; a stale address is only cosmetic */ }
      }
      return {
        chrome: {
          ...snapshot.chrome,
          access: active.snapshot(),
        },
      }
    },
    destroy() {
      controller?.destroy()
      controller = null
    },
  }
}

function ttsFeature<TContract>(): ShellFeature<TContract> {
  let controller: OrganismTtsController | null = null
  const ensure = (context: ShellContext<TContract>): OrganismTtsController => {
    controller ??= new OrganismTtsController({ requestRender: context.rerender })
    return controller
  }
  return {
    id: 'browser-tts-controller',
    bindProvider(_provider, context) {
      const active = ensure(context)
      active.setScope(context.graphId, context.documentId)
      // Provider cleanup can run inside Organism's authoritative render path;
      // reset synchronously without recursively requesting another render.
      return () => active.stop(false)
    },
    workspaceSnapshot(context, snapshot) {
      const active = ensure(context)
      active.setScope(context.graphId, context.documentId)
      active.setEditorHost(projectedEditor(context, snapshot) as TtsEditorHost | null)
      return { tts: active.snapshot() }
    },
    afterWorkspaceRender(context, snapshot) {
      ensure(context).setEditorHost(projectedEditor(context, snapshot) as TtsEditorHost | null)
    },
    destroy() {
      controller?.destroy()
      controller = null
    },
  }
}

export function createOrganismShellFeatureHost<TContract = unknown>(reading: ReadingPlace | null = null): ShellFeatureHost<TContract> {
  const features: readonly ShellFeature<TContract>[] = [
    settingsFeature<TContract>(),
    createPhanesControlWorkspaceFeature<TContract>(),
    createAgentStudioWorkspaceFeature<TContract>(),
    ttsFeature<TContract>(),
    createChoreographModesFeature<TContract>(),
    createGrapevineFeature<TContract>(),
    createFlowAppFeature<TContract>({ enabled: flowAppEnabled(import.meta.env) }),
    createReadingFeature<TContract>(reading),
    chromeFeature<TContract>(),
    hostedAccessFeature<TContract>(),
  ]
  return createShellFeatureHost(features)
}
