/**
 * Self-host mode: this bundle served by a person's own gardend, same origin, at `/`.
 *
 * Chosen at BUILD time (`VITE_SHRUBBERY_SELF_HOST=1`, `pnpm build:selfhost`). The hosted build never
 * reads `/self-host.json`: on the hosted edge an unknown path can answer the app shell with a 200.
 *
 * The seam is the desktop app's local mode. There, Tauri hands the shell a loopback manifest and
 * the ordinary gardend contract takes over. Here the manifest is the page's own origin plus
 * `GET /self-host.json`, which says how the person got in:
 *   - `cloudflare-access`: Cloudflare Access is the login. The edge attaches its signed header to
 *     every request (the browser carries the Access cookie, WebSockets included), so the shell sends
 *     no Authorization and no bearer subprotocol. Sign out is Access's own logout path.
 *   - `key`: the open-URL `gardend serve` printed, `http://127.0.0.1:<port>/#key=<token>`. The key is
 *     stored in this browser and the fragment stripped; then it travels as `Authorization: Bearer`
 *     and the `bearer.<token>` WebSocket subprotocol, exactly as in local mode.
 * A page on a loopback origin (`127.0.0.1`, `localhost`) is always the person's own computer talking
 * to gardend directly: no Cloudflare edge is in the path, so it signs in with the key even when
 * gardend says `cloudflare-access` (gardend takes a valid bearer before looking for an Access pass).
 *
 * Nothing here talks to a gateway or Cognito. Chat reaches Choreograph only through gardend's own proxy on
 * this origin, and only when gardend says it has one configured (`GET /api/choreograph/status`): see
 * {@link readSelfHostChat}. Every URL is this page's origin plus a path, never a host of its own, so the
 * same bundle works on 127.0.0.1, on localhost forwarded into WSL2, and behind Cloudflare.
 */

import type { MnSettingsActionDetail, MnSettingsSection } from '@shrubbery/components'
import type { ChatEndpoint } from '@shrubbery/runtime'
import { createGardendContract, type GardendContract } from './gardend-contract.js'
import type { LoopbackTransport } from './loopback-mcp.js'
import { CELL_ERROR_PANEL_CLASS } from './default-workspace-ui.js'
import {
  DefaultOrganismSettingsService,
  createDefaultSettingsService,
  type DefaultSettingsServiceOptions,
  type OrganismSettingsSnapshot,
} from './settings-service.js'
import { openLocalCellGraph } from './tauri-local-bootstrap.js'
import { t } from '@shrubbery/nucleus'
import { SelfHostServices, SERVICES_SECTION } from './self-host-services.js'
import { MODEL_KEYS_SECTION, SelfHostModelKeys } from './self-host-model-keys.js'
import { parseVisitorFences, readAccountIdToken, type VisitorState } from './visitor-mode.js'
import {
  CLOUDFLARE_ACCESS_LOGOUT_PATH,
  selfHostSignIn,
  readSelfHostDescriptor,
  keyFromPastedText,
  claimSelfHostKey,
  forgetSelfHostKey,
  selfHostTransport,
  type SelfHostAuthMode,
  type SelfHostPublic,
  type SelfHostDescriptor,
  type KeyStorage,
} from './self-host-session.js'

export * from './self-host-session.js'

export interface SelfHostSession {
  readonly descriptor: SelfHostDescriptor
  readonly origin: string
  /** How this page signed in ({@link selfHostSignIn}): a loopback page uses the key even under Access. */
  readonly auth: SelfHostAuthMode
  /** The key this browser holds (key mode only). Cloudflare Access mode sends no bearer at all. */
  readonly token: string | undefined
  /** Who the cell sees: the Access email, else this self-host. */
  readonly userId: string
  readonly email: string | null
  /** A public Sophia opened without the owner's key: who the visitor is, and where they may write. */
  readonly visitor?: VisitorState | null
  signOut(): void
}

let activeSession: SelfHostSession | null = null

/** The session the self-host boot established, or null in every other build and boot path. */
export function activeSelfHostSession(): SelfHostSession | null {
  return activeSession
}

function createSession(
  descriptor: SelfHostDescriptor,
  auth: SelfHostAuthMode,
  origin: string,
  token: string | undefined,
  storage: KeyStorage | null,
  assign: (url: string) => void,
): SelfHostSession {
  const email = auth === 'cloudflare-access' ? descriptor.user?.email ?? null : null
  return {
    descriptor,
    origin,
    auth,
    token,
    userId: email ?? 'garden-self-host',
    email,
    visitor: null,
    signOut() {
      if (auth === 'cloudflare-access') {
        assign(CLOUDFLARE_ACCESS_LOGOUT_PATH)
        return
      }
      forgetSelfHostKey(storage)
      assign('/')
    },
  }
}

/**
 * gardend refusing an act the person's grant does not cover: MCP answers JSON-RPC -32003
 * "loopback token missing required scope …", REST answers HTTP 403.
 */
export function isPermissionRefusal(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const code = (error as { code?: unknown }).code
  const status = (error as { status?: unknown }).status
  return code === -32003 || code === 403 || status === 403 || /missing required scope/.test(error.message)
}

export class SelfHostAccessError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'SelfHostAccessError'
  }
}

/**
 * One cheap authenticated call (`initialize`) before anything else, so a revoked key turns into the
 * key screen rather than a workspace error, and a person Access admitted but gardend did not gets a
 * plain sentence.
 */
async function probeAccess(transport: LoopbackTransport, fetchImpl: typeof fetch): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  if (transport.token) headers.Authorization = `Bearer ${transport.token}`
  const response = await fetchImpl(transport.mcpUrl, {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'self-host-probe',
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'sophia-self-host', version: '1' } },
    }),
  })
  if (response.ok) return
  const body = await response.text().catch(() => '')
  throw new SelfHostAccessError(
    `gardend answered HTTP ${response.status} at ${transport.mcpUrl}${body ? `: ${body.slice(0, 300)}` : ''}`,
    response.status,
  )
}

export type SelfHostBoot =
  | {
      readonly kind: 'ready'
      readonly session: SelfHostSession
      readonly contract: GardendContract
      readonly graphId: string
      readonly seededUxConfig: boolean
      /** False once gardend has refused this person a graph write (they are a member, not an admin). */
      readonly mayCreateGraphs: boolean
    }
  | { readonly kind: 'needs-key'; readonly reason: 'missing' | 'rejected' }

export interface SelfHostBootOptions {
  readonly location: Pick<Location, 'href' | 'origin'>
  readonly storage: KeyStorage | null
  readonly replaceUrl: (url: string) => void
  readonly assign: (url: string) => void
  readonly requestedGraphId?: string | null
  readonly storedGraphId?: string | null
  readonly fetch?: typeof fetch
}

/** The write fences gardend gives the caller of `transport` (`tools/list` `_meta["sophia.writeFence"]`). */
async function readWriteFences(transport: LoopbackTransport, fetchImpl: typeof fetch) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  if (transport.token) headers.Authorization = `Bearer ${transport.token}`
  try {
    const response = await fetchImpl(transport.mcpUrl, {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ jsonrpc: '2.0', id: 'visitor-fence', method: 'tools/list', params: {} }),
    })
    if (!response.ok) return []
    const body = await response.json() as { result?: { _meta?: Record<string, unknown> } }
    return parseVisitorFences(body.result?._meta?.['sophia.writeFence'])
  } catch {
    return []
  }
}

export interface VisitorBootOptions extends SelfHostBootOptions {
  /** Where the site's sign-in kept the person's tokens (session first, then local storage). */
  readonly tokenStorages?: readonly (Pick<Storage, 'getItem'> | null)[]
}

/**
 * A public Sophia opened without the owner's key: an anonymous reader, or a person signed in with a Sophia
 * account (the ID token the site's sign-in left in this browser) who may write in the visitors' folder.
 */
async function bootstrapVisitor(
  options: VisitorBootOptions,
  descriptor: SelfHostDescriptor,
  publicSophia: SelfHostPublic,
  fetchImpl: typeof fetch,
): Promise<SelfHostBoot> {
  const origin = options.location.origin
  let token = readAccountIdToken(publicSophia.accounts?.tokenStorageKey, options.tokenStorages ?? []) ?? undefined
  let transport = selfHostTransport(origin, token)
  try {
    await probeAccess(transport, fetchImpl)
  } catch (error) {
    if (!(error instanceof SelfHostAccessError) || error.status !== 401 || !token) throw error
    // An expired or foreign sign-in: read on as an anonymous visitor.
    token = undefined
    transport = selfHostTransport(origin, undefined)
    await probeAccess(transport, fetchImpl)
  }
  const fences = token ? await readWriteFences(transport, fetchImpl) : []
  const fence = fences[0] ?? null
  const preferred = options.requestedGraphId
    ?? fence?.graphId
    ?? publicSophia.visitorFolders[0]?.graphId
    ?? options.storedGraphId
    ?? publicSophia.graphs[0]
    ?? null
  const signInUrl = new URL('/', origin).toString()
  const visitor: VisitorState = { kind: token ? 'account' : 'anonymous', fence, signInUrl }
  const session: SelfHostSession = {
    descriptor,
    origin,
    auth: 'key',
    token,
    userId: fence?.account ?? 'visitor',
    email: null,
    visitor,
    signOut() {
      for (const storage of options.tokenStorages ?? []) {
        try { (storage as Storage | null)?.removeItem?.(publicSophia.accounts?.tokenStorageKey ?? '') } catch { /* nothing stored */ }
      }
      options.assign('/')
    },
  }
  const contract = createGardendContract({
    transport,
    userId: session.userId,
    ...(fence ? { displayName: fence.name } : {}),
  })
  const { graphId } = await openLocalCellGraph(contract, {
    requestedGraphId: preferred && publicSophia.graphs.includes(preferred) ? preferred : publicSophia.graphs[0] ?? null,
    storedGraphId: null,
    tolerateRefusal: () => true,
  })
  activeSession = session
  return { kind: 'ready', session, contract, graphId, seededUxConfig: false, mayCreateGraphs: false }
}

/** Resolve the self-host's own gardend and return the normal live-cell contract on a chosen graph. */
export async function bootstrapSelfHostCell(options: VisitorBootOptions): Promise<SelfHostBoot> {
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis)
  const descriptor = await readSelfHostDescriptor(fetchImpl)
  const url = new URL(options.location.href)
  const origin = options.location.origin
  const auth = selfHostSignIn(descriptor, origin)
  let token: string | undefined
  if (auth === 'key') {
    token = claimSelfHostKey(url, options.storage, options.replaceUrl) ?? undefined
    if (!token && descriptor.public && descriptor.public.graphs.length > 0) {
      return bootstrapVisitor(options, descriptor, descriptor.public, fetchImpl)
    }
    if (!token) return { kind: 'needs-key', reason: 'missing' }
  } else if (/(^#|&)key=/.test(url.hash)) {
    // A key link opened through Access: the key is not needed, and must not linger in the address.
    claimSelfHostKey(url, null, options.replaceUrl)
  }

  const transport = selfHostTransport(origin, token)
  try {
    await probeAccess(transport, fetchImpl)
  } catch (error) {
    if (error instanceof SelfHostAccessError && auth === 'key' && error.status === 401) {
      forgetSelfHostKey(options.storage)
      return { kind: 'needs-key', reason: 'rejected' }
    }
    if (error instanceof SelfHostAccessError && auth === 'cloudflare-access' && (error.status === 401 || error.status === 403)) {
      throw new Error(
        `Cloudflare Access let you in, but this Sophia did not accept the sign-in${descriptor.user?.email ? ` for ${descriptor.user.email}` : ''}. `
        + `Ask its owner to add your email to gardend's Access settings.\n\n${error.message}`,
      )
    }
    throw error
  }

  const session = createSession(descriptor, auth, origin, token, options.storage, options.assign)
  const contract = createGardendContract({ transport, userId: session.userId })
  const { graphId, seededUxConfig, refused } = await openLocalCellGraph(contract, {
    requestedGraphId: options.requestedGraphId,
    storedGraphId: options.storedGraphId,
    // A member (an Access login outside the admin list, or a scoped key) may not load RDF or
    // create graphs: the layout seed is skipped and the built-in default layout is shown.
    tolerateRefusal: isPermissionRefusal,
  })
  activeSession = session
  return { kind: 'ready', session, contract, graphId, seededUxConfig, mayCreateGraphs: !refused }
}

// ── Chat on the agent core: the `vehicle` service gardend runs for this self-host ──

/** Where gardend mounts the agent core's host (`vehicle-host`, the ride protocol v2). */
export const SELF_HOST_VEHICLE_MOUNT = '/services/vehicle'

/** The self-host's chat over the ride protocol: gardend's `vehicle` service, on this origin. */
export interface SelfHostRide {
  /** `${origin}/services/vehicle`; every request names its graph below it (`/g/<graph>/sessions...`). */
  readonly baseUrl: string
  /** The self-host key (key mode); none under Cloudflare Access, whose cookie travels same-origin. */
  readonly token: string | undefined
  /** What gardend said of the service when the page loaded. */
  readonly state: string
  /** With state `unavailable`: why chat cannot run on this computer (gardend's words). */
  readonly reason?: string
}

/**
 * The ride endpoint, when `/self-host.json` lists the `vehicle` service as configured; else null (the chat
 * keeps S1's Choreograph path, or stays hidden). gardend mints who calls and the graph on every request, so
 * the page sends neither.
 */
export function selfHostRideEndpoint(session: SelfHostSession): SelfHostRide | null {
  const vehicle = session.descriptor.services.vehicle
  if (!vehicle?.configured) return null
  let base: URL
  try {
    base = new URL(SELF_HOST_VEHICLE_MOUNT, session.origin)
  } catch {
    return null
  }
  return {
    baseUrl: `${base.origin}${base.pathname}`,
    token: session.token,
    state: vehicle.state,
    ...(vehicle.state === 'unavailable' && vehicle.reason ? { reason: vehicle.reason } : {}),
  }
}

// ── Chat: the Choreograph gardend runs for this self-host ─────────────────────

/** gardend's word on its local Choreograph (public to any grant with `services.read`, members included). */
export const SELF_HOST_CHOREOGRAPH_STATUS_PATH = '/api/choreograph/status'
/** Where gardend mounts Choreograph when the status names no mount of its own. */
const DEFAULT_CHOREOGRAPH_MOUNT = '/services/choreograph'
const CHOREOGRAPH_STATUS_TIMEOUT_MS = 5_000

/**
 * Who the chat speaks as: the user gardend asserts to its Choreograph (`X-User-ID`). Choreograph refuses
 * an invocation whose `actorRef` is not `user:<that id>` (403 `actor_mismatch`), and lists only that
 * user's conversations. gardend 0.1.3 asserts its profile id, `default`, for every caller
 * (`loopback_service_routes.rs`), so the chat is `default` too, whoever signed in. When gardend asserts
 * the person instead (the Access email, a client token's id), this is the one line to change.
 */
export function selfHostChatActor(_session: SelfHostSession): string {
  return 'default'
}

/**
 * The owner of every graph on this gardend, as Choreograph names principals: its profile's, `user:default`. The
 * gateway forces the owner into each invocation it forwards; gardend 0.1.3 does not, and without one Choreograph
 * refuses to start either chat workflow (409 `workspace_chat_requires_owner_scope`). Read live against Choreograph
 * `de822be` under Vera's gardend, 2026-10-13. When gardend forces the binding itself, its value wins.
 */
export function selfHostGraphOwner(_session: SelfHostSession): string {
  return 'user:default'
}

/** The parts of `GET /api/choreograph/status` the chat reads. */
export interface SelfHostChoreographStatus {
  /** `unconfigured`, `stopped`, `running` or `error`. */
  readonly state: string
  /** gardend has a service manifest for Choreograph. */
  readonly configured: boolean
  readonly proxyMount: string
}

export function parseSelfHostChoreographStatus(value: unknown): SelfHostChoreographStatus | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.configured !== 'boolean') return null
  const mount = typeof record.proxyMount === 'string' ? record.proxyMount.trim() : ''
  return {
    state: typeof record.state === 'string' ? record.state : '',
    configured: record.configured,
    proxyMount: mount || DEFAULT_CHOREOGRAPH_MOUNT,
  }
}

/** Where this self-host's chat reaches Choreograph, and as whom. */
export interface SelfHostChat {
  /**
   * `${origin}${proxyMount}/api`: gardend strips its mount, and Choreograph's own routes are `/api/…`,
   * so the chat's paths (`/workflows`, `/invocations`, `/agent-sessions/…`) line up unchanged.
   */
  readonly baseUrl: string
  /** The self-host key (key mode); none under Cloudflare Access, whose cookie travels same-origin. */
  readonly token: string | undefined
  readonly userId: string
  /** The graph owner each invocation names (`graph.ownerPrincipal`). */
  readonly graphOwner: string
  /** What gardend said of the service when the page asked. */
  readonly state: string
}

/**
 * The chat endpoint gardend's status describes, or null when it has no Choreograph configured. The mount
 * must be a path on this origin: a status that pointed anywhere else is not followed.
 */
export function selfHostChatEndpoint(
  session: SelfHostSession,
  status: SelfHostChoreographStatus,
): SelfHostChat | null {
  if (!status.configured) return null
  const mount = status.proxyMount.replace(/\/+$/, '')
  if (!mount.startsWith('/') || mount.startsWith('//')) return null
  let base: URL
  try {
    base = new URL(`${mount}/api`, session.origin)
  } catch {
    return null
  }
  if (base.origin !== new URL(session.origin).origin) return null
  return {
    baseUrl: `${base.origin}${base.pathname}`,
    token: session.token,
    userId: selfHostChatActor(session),
    graphOwner: selfHostGraphOwner(session),
    state: status.state,
  }
}

/** The chat's endpoint as `assembleChatServices` takes it: gardend's proxy, the key, gardend's user. */
export function selfHostChatEndpointOption(chat: SelfHostChat): ChatEndpoint {
  return {
    graphBaseUrl: () => chat.baseUrl,
    token: () => chat.token,
    userId: () => chat.userId,
    graphOwner: () => chat.graphOwner,
  }
}

/**
 * Ask this gardend whether it runs Choreograph, and if it does, where the chat reaches it. Anything else
 * (unconfigured, a gardend without the route, a refusal, a slow or malformed answer) is null: chat stays
 * hidden, exactly as before there was a Choreograph to show.
 */
export async function readSelfHostChat(
  session: SelfHostSession,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<SelfHostChat | null> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (session.token) headers.Authorization = `Bearer ${session.token}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHOREOGRAPH_STATUS_TIMEOUT_MS)
  try {
    const response = await fetchImpl(`${session.origin.replace(/\/+$/, '')}${SELF_HOST_CHOREOGRAPH_STATUS_PATH}`, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) return null
    const status = parseSelfHostChoreographStatus(await response.json())
    return status ? selfHostChatEndpoint(session, status) : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** The short screen shown when a key-mode self-host is opened without its key. */
export function renderSelfHostKeyScreen(
  host: HTMLElement,
  options: {
    readonly reason: 'missing' | 'rejected'
    readonly onKey: (key: string) => void
  },
): HTMLElement {
  const doc = host.ownerDocument
  for (const child of Array.from(host.children)) {
    if (child.classList.contains('boot-placeholder') || child.classList.contains('self-host-key')) child.remove()
  }
  const panel = doc.createElement('section')
  // Same frame as the cell error panel, so it reads as part of the app.
  panel.className = `${CELL_ERROR_PANEL_CLASS} self-host-key`
  panel.setAttribute('aria-labelledby', 'self-host-key-title')

  const title = doc.createElement('div')
  title.id = 'self-host-key-title'
  title.className = `${CELL_ERROR_PANEL_CLASS}__title`
  title.textContent = 'Open Sophia with your link'
  panel.appendChild(title)

  const lines = options.reason === 'rejected'
    ? [
        'This browser had a key, but your Sophia did not accept it. It may have been revoked.',
        'Open the link that `gardend serve` printed when it started, or paste it here.',
      ]
    : [
        'This Sophia runs on your own computer, and this browser does not have its key yet.',
        'Open the link that `gardend serve` printed when it started (it ends in #key=…), or paste it here.',
      ]
  for (const line of lines) {
    const p = doc.createElement('p')
    p.style.cssText = 'max-width:min(480px,90%);margin:0;font-size:14px;line-height:1.5'
    p.textContent = line
    panel.appendChild(p)
  }

  const form = doc.createElement('form')
  form.className = 'self-host-key__form'
  const input = doc.createElement('input')
  input.type = 'password'
  input.autocomplete = 'off'
  input.placeholder = 'http://127.0.0.1:…/#key=…'
  input.setAttribute('aria-label', 'Sophia link or key')
  input.style.cssText = 'width:100%;box-sizing:border-box;font:inherit;padding:6px 8px'
  const submit = doc.createElement('button')
  submit.type = 'submit'
  submit.className = `${CELL_ERROR_PANEL_CLASS}__retry`
  submit.textContent = 'Open'
  const problem = doc.createElement('p')
  problem.className = `${CELL_ERROR_PANEL_CLASS}__message`
  problem.setAttribute('role', 'status')
  problem.hidden = true
  form.style.cssText = 'width:min(480px,90%);display:flex;flex-direction:column;align-items:center;gap:8px'
  form.append(input, submit, problem)
  form.addEventListener('submit', event => {
    event.preventDefault()
    const key = keyFromPastedText(input.value)
    if (!key) {
      problem.hidden = false
      problem.textContent = 'That does not look like the link. It ends in #key= followed by the key.'
      return
    }
    options.onKey(key)
  })
  panel.appendChild(form)
  host.appendChild(panel)
  return panel
}

/**
 * Start again from the root with a pasted key in the address, as if the person had opened the link.
 * (`reloadAt` must really reload: a change of fragment alone does not.)
 */
export function acceptPastedSelfHostKey(key: string, reloadAt: (url: string) => void): void {
  reloadAt(`/#key=${encodeURIComponent(key)}`)
}

function selfHostAccountSection(section: MnSettingsSection, session: SelfHostSession): MnSettingsSection {
  const signOut = session.auth === 'cloudflare-access'
    ? { id: 'sign-out', label: 'Sign out', description: 'End the Cloudflare Access sign-in in this browser.', variant: 'danger' as const }
    : { id: 'sign-out', label: 'Forget this key', description: 'Remove the key from this browser. Open the link gardend serve printed to come back.', variant: 'danger' as const }
  return {
    ...section,
    metrics: [
      ...(section.metrics ?? []).map(metric => metric.id === 'runtime'
        ? { ...metric, value: 'Self-hosted' }
        : metric.id === 'identity' && session.email ? { ...metric, value: session.email } : metric),
      { id: 'sign-in', label: 'Sign-in', value: session.auth === 'cloudflare-access' ? 'Cloudflare Access' : 'Key' },
    ],
    actions: [...(section.actions ?? []).filter(action => action.id !== 'sign-out'), signOut],
  }
}

/** Settings over a self-host: the Access identity (or the key), and a way out of it. */
export class SelfHostSettingsService extends DefaultOrganismSettingsService {
  /** A visitor of a public Sophia has no business with what runs on its computer. */
  readonly localServices?: SelfHostServices
  /** Shown to the owner alone: the engine answers nobody else about its keys. */
  readonly modelKeys?: SelfHostModelKeys

  constructor(options: DefaultSettingsServiceOptions, private readonly session: SelfHostSession) {
    super(options)
    if (session.visitor) return
    this.localServices = new SelfHostServices(session)
    this.modelKeys = new SelfHostModelKeys(session)
  }

  override async load(): Promise<OrganismSettingsSnapshot> {
    const [snapshot, ownsKeys] = await Promise.all([super.load(), this.modelKeys?.load().then(() => true, () => false)])
    return {
      ...snapshot,
      userName: this.session.email ?? snapshot.userName,
      userEmail: this.session.email ?? snapshot.userEmail,
      sections: [
        ...snapshot.sections.map(section => section.id === 'account'
          ? selfHostAccountSection(section, this.session)
          : section),
        ...(ownsKeys ? [{
          id: MODEL_KEYS_SECTION,
          title: t('Model keys'),
          description: t('The keys for the companies whose models Sophia uses.'),
          group: 'integrations',
          icon: 'lock',
          contentSlot: MODEL_KEYS_SECTION,
        }] : []),
        ...(this.localServices ? [{
          id: SERVICES_SECTION,
          title: t('Services'),
          description: t('Programs that Sophia runs for you on this computer.'),
          group: 'integrations',
          icon: 'plug',
          contentSlot: SERVICES_SECTION,
        }] : []),
      ],
    }
  }

  override async action(detail: MnSettingsActionDetail): Promise<void> {
    if (detail.actionId === 'sign-out') {
      this.session.signOut()
      return
    }
    await super.action(detail)
  }
}

/** The settings service for the shell: the self-host one when this boot is a self-host. */
export function createShellSettingsService(options: DefaultSettingsServiceOptions): DefaultOrganismSettingsService {
  const session = activeSelfHostSession()
  return session ? new SelfHostSettingsService(options, session) : createDefaultSettingsService(options)
}
