/**
 * The programs gardend runs beside itself (Chat, Sophia Compute and others), as Settings shows them: what each is
 * doing, whether it is on, and what it last wrote.
 *
 * Reading: `/self-host.json` lists every service and needs no key; `/api/services/{id}/status` says more, to a caller
 * who may read services. Changing: `service_enable` and `service_disable` on `/control/mcp`, which last across a
 * restart and answer the owner's key alone.
 *
 * A consent (the graphs a service was given) is never given or withdrawn without a question. What to ask is read from
 * the engine at the moment of the switch, not from what the page drew earlier.
 */
import { t } from '@shrubbery/nucleus'
import { parseSelfHostDescriptor, SELF_HOST_DESCRIPTOR_PATH, type SelfHostServiceState } from './self-host-session.js'

export const SERVICES_SECTION = 'services'
/** Settings, open at Services; leaving it comes back to `from`. */
export function servicesSettingsPath(from: string): string {
  return `/settings?${new URLSearchParams({ settings: SERVICES_SECTION, ...(from && from !== '/' ? { returnTo: from } : {}) })}`
}

export interface ServiceConsent {
  readonly grant: string
  readonly graphs: readonly string[]
}

export type ServiceState =
  | 'running' | 'starting' | 'silent' | 'stopped' | 'restarting' | 'error' | 'unavailable' | 'needs_owner' | 'not_installed'

export interface ServiceRow {
  readonly id: string
  readonly state: ServiceState
  /** Starts with Sophia. Null: the engine does not say. */
  readonly on: boolean | null
  /** The engine's own words about the state. */
  readonly detail: string
}

/** Who this page is to the engine: only the owner's key may turn a service on or off. */
export type ServicesControl = 'owner' | 'not_owner' | 'not_here'

export interface ServicesSnapshot {
  readonly rows: readonly ServiceRow[]
  readonly control: ServicesControl
  /** This caller may read a service's status and its log. */
  readonly logs: boolean
}

/** What has to be answered before a switch may change. */
export type ServiceQuestion =
  | { readonly kind: 'withdraw'; readonly id: string; readonly graphs: readonly string[] }
  | { readonly kind: 'grant'; readonly id: string; readonly grant: string; readonly graphs: readonly { readonly id: string; readonly title: string }[] }

/** `at` in milliseconds; null when the engine did not say. */
export interface ServiceLogLine { readonly at: number | null; readonly line: string }

export class ServiceRefused extends Error {
  constructor(readonly code: string | number | null, message: string) {
    super(message)
    this.name = 'ServiceRefused'
  }
}

type Json = Record<string, unknown>
const record = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {})
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const sameGraphs = (a: readonly string[], b: readonly string[]): boolean => [...a].sort().join('\n') === [...b].sort().join('\n')

/** gardend writes a time as milliseconds in a string; a date as a reader writes one is taken too. */
const instant = (value: unknown): number => {
  const said = text(value)
  return /^\d+$/.test(said) ? Number(said) : Date.parse(said)
}

const ORDER = ['vehicle', 'choreograph', 'grapevine', 'nidra', 'zotero']
const rank = (id: string): number => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)

const READ_TIMEOUT_MS = 10_000
/** Turning one off waits for it to end: the engine gives a service 8 s, and may have another to end first. */
const CHANGE_TIMEOUT_MS = 60_000
const POLL_MS = 3_000
/** A service that still does not answer after this is not starting any more. */
const STARTING_MS = 60_000
const LOG_LINES = 200

export function serviceState(listed: SelfHostServiceState, status: Json | null, now: number): ServiceState {
  if (!listed.configured) return 'not_installed'
  const state = text(status?.state) || listed.state
  if (state === 'running') {
    const health = record(status?.health)
    if (health.ok !== false) return 'running'
    const since = instant(status?.startedAt)
    return Number.isFinite(since) && now - since > STARTING_MS ? 'silent' : 'starting'
  }
  if (state === 'restarting' || state === 'error' || state === 'unavailable' || state === 'needs_owner') return state
  return state === 'unconfigured' ? 'not_installed' : 'stopped'
}

export interface SelfHostServicesAccess {
  readonly origin: string
  /** The key this browser holds; none under Cloudflare Access, whose cookie travels by itself. */
  readonly token?: string
}

export class SelfHostServices {
  private snapshot: ServicesSnapshot | null = null
  private failure = ''
  private readonly listeners = new Set<() => void>()
  private watching = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  /** A reading begun before a change says how things were: its answer is dropped. */
  private changes = 0
  private readonly fetchImpl: typeof fetch

  constructor(private readonly access: SelfHostServicesAccess, fetchImpl: typeof fetch = globalThis.fetch) {
    this.fetchImpl = fetchImpl.bind(globalThis) as typeof fetch
  }

  current(): ServicesSnapshot | null { return this.snapshot }
  error(): string { return this.failure }

  subscribe(callback: () => void): () => void {
    this.listeners.add(callback)
    return () => { this.listeners.delete(callback) }
  }

  /** Keep reading until the returned function is called. A page nobody is looking at is not read for. */
  watch(): () => void {
    this.watching += 1
    if (this.watching === 1) void this.tick()
    let released = false
    return () => {
      if (released) return
      released = true
      this.watching -= 1
      if (this.watching === 0) { clearTimeout(this.timer); this.timer = undefined }
    }
  }

  private async tick(): Promise<void> {
    if (!globalThis.document?.hidden || !this.snapshot) await this.load().catch(() => undefined)
    if (this.watching === 0) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.tick() }, POLL_MS)
  }

  async load(): Promise<ServicesSnapshot> {
    const change = this.changes
    try {
      const response = await this.request(SELF_HOST_DESCRIPTOR_PATH, {}, READ_TIMEOUT_MS)
      if (!response.ok) throw new Error(t('Sophia did not answer (HTTP {status}).', { status: response.status }))
      const listed = Object.entries(parseSelfHostDescriptor(await response.json()).services)
      const control = this.snapshot?.control === undefined ? await this.readControl() : this.snapshot.control
      let logs = true
      const rows = await Promise.all(listed.map(async ([id, service]): Promise<ServiceRow> => {
        const status = service.configured ? await this.readStatus(id) : null
        if (status === 'refused') logs = false
        const more = status === 'refused' ? null : status
        return {
          id,
          state: serviceState(service, more, Date.now()),
          on: typeof more?.enabled === 'boolean' ? more.enabled : service.enabled ?? null,
          detail: text(more?.reason) || service.reason || text(more?.lastError),
        }
      }))
      rows.sort((a, b) => Number(a.state === 'not_installed') - Number(b.state === 'not_installed') || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))
      if (change === this.changes || !this.snapshot) {
        this.snapshot = { rows, control, logs }
        this.failure = ''
        this.changed()
      }
      return { rows, control, logs }
    } catch (error) {
      if (change === this.changes) { this.failure = error instanceof Error ? error.message : String(error); this.changed() }
      throw error
    }
  }

  /**
   * On, now and at every start. Answers a question instead when the service asks for graphs it was never given:
   * `graphs` is the owner's answer, and an empty list means "without them".
   */
  async turnOn(id: string, graphs?: readonly string[]): Promise<ServiceQuestion | null> {
    const row = await this.settings(id)
    const grant = text(row.requestsGrant)
    const consent = consentOf(row)
    if (grant && !consent && graphs === undefined) {
      return { kind: 'grant', id, grant, graphs: await this.graphs() }
    }
    // A consent given elsewhere since the question was asked is not written over.
    await this.change('service_enable', { serviceId: id, ...(grant && !consent && graphs?.length ? { grant, graphs } : {}) })
    return null
  }

  /** Off, now and at every start. That withdraws the service's consent, so `agreed` must name the graphs it has. */
  async turnOff(id: string, agreed?: readonly string[]): Promise<ServiceQuestion | null> {
    const consent = consentOf(await this.settings(id))
    if (consent && !(agreed && sameGraphs(agreed, consent.graphs))) return { kind: 'withdraw', id, graphs: consent.graphs }
    await this.change('service_disable', { serviceId: id })
    return null
  }

  /** Start one that is on and not running. Its consent stays as it is, given or not. */
  async startAgain(id: string): Promise<void> {
    await this.change('service_enable', { serviceId: id })
  }

  async log(id: string): Promise<readonly ServiceLogLine[]> {
    const response = await this.request(`/api/services/${id}/logs?tail=${LOG_LINES}`, {}, READ_TIMEOUT_MS)
    const body = record(await response.json().catch(() => null))
    if (!response.ok) throw new ServiceRefused(response.status, text(body.error) || t('Sophia did not answer (HTTP {status}).', { status: response.status }))
    return (Array.isArray(body.lines) ? body.lines : []).map(record).map(line => ({ at: Number.isFinite(instant(line.ts)) ? instant(line.ts) : null, line: typeof line.line === 'string' ? line.line : '' }))
  }

  private async change(tool: 'service_enable' | 'service_disable', args: Json): Promise<void> {
    this.changes += 1
    let said: Json
    try {
      said = await this.tool(tool, args, CHANGE_TIMEOUT_MS)
    } finally {
      this.changes += 1
      await this.load().catch(() => undefined)
    }
    // Saved, and yet not started: the row says why when the engine knows, and this does when it does not.
    if (tool === 'service_enable' && said.started === false && text(said.error)) throw new ServiceRefused('not_started', text(said.error))
  }

  private async readControl(): Promise<ServicesControl> {
    try {
      await this.tool('service_settings', {}, READ_TIMEOUT_MS)
      return 'owner'
    } catch (error) {
      if (!(error instanceof ServiceRefused)) throw error
      // -32601: an engine built without these tools (the desktop build).
      return error.code === -32601 || error.code === 404 ? 'not_here' : 'not_owner'
    }
  }

  private async settings(id: string): Promise<Json> {
    const said = await this.tool('service_settings', { serviceId: id }, READ_TIMEOUT_MS)
    const row = (Array.isArray(said.services) ? said.services : []).map(record).find(service => service.serviceId === id)
    if (!row) throw new ServiceRefused('unknown_service', t('Sophia has no service called {id}.', { id }))
    return row
  }

  private async graphs(): Promise<{ id: string; title: string }[]> {
    const response = await this.request('/graphs/catalog', {}, READ_TIMEOUT_MS)
    if (!response.ok) throw new Error(t('Sophia did not answer (HTTP {status}).', { status: response.status }))
    const body: unknown = await response.json()
    const rows = Array.isArray(body) ? body : record(body).graphs
    return (Array.isArray(rows) ? rows : []).map(record)
      .map(graph => ({ id: text(graph.graph_id) || text(graph.graphId) || text(graph.id), title: text(graph.title) || text(graph.name) }))
      .filter(graph => graph.id)
      .map(graph => ({ id: graph.id, title: graph.title || graph.id }))
      .sort((a, b) => a.title.localeCompare(b.title))
  }

  private async readStatus(id: string): Promise<Json | 'refused' | null> {
    const response = await this.request(`/api/services/${id}/status`, {}, READ_TIMEOUT_MS).catch(() => null)
    if (response?.status === 401 || response?.status === 403) return 'refused'
    return response?.ok ? record(await response.json().catch(() => null)) : null
  }

  private async tool(name: string, args: Json, timeout: number): Promise<Json> {
    const response = await this.request('/control/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } }),
    }, timeout)
    const body = record(await response.json().catch(() => null))
    const error = record(body.error)
    if (Object.keys(error).length || !response.ok) {
      throw new ServiceRefused(
        text(record(error.data).reason) || (typeof error.code === 'number' ? error.code : response.status),
        text(error.message) || text(body.error) || t('Sophia did not answer (HTTP {status}).', { status: response.status }),
      )
    }
    const result = record(body.result)
    if (result.structuredContent) return record(result.structuredContent)
    const said = text(record((Array.isArray(result.content) ? result.content : [])[0]).text)
    if (result.isError) throw new ServiceRefused(null, said)
    try { return record(JSON.parse(said)) } catch { return {} }
  }

  private request(path: string, init: RequestInit, timeout: number): Promise<Response> {
    return this.fetchImpl(`${this.access.origin}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers, ...(this.access.token ? { Authorization: `Bearer ${this.access.token}` } : {}) },
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(timeout),
    })
  }

  private changed(): void { for (const listener of this.listeners) listener() }
}

function consentOf(row: Json): ServiceConsent | null {
  const grant = record(row.grant)
  return text(grant.grant)
    ? { grant: text(grant.grant), graphs: (Array.isArray(grant.graphs) ? grant.graphs : []).filter((graph): graph is string => typeof graph === 'string') }
    : null
}

/** What a person calls a service: a name where it has one, the id it is installed under where it has not. */
export function serviceName(id: string): string {
  switch (id) {
    case 'vehicle': return t('services.chat')
    case 'choreograph': return 'Sophia Compute'
    case 'grapevine': return 'Sophia Chat'
    case 'nidra': return 'Nidra'
    case 'zotero': return 'Zotero'
    default: return id
  }
}

export function serviceLine(id: string): string {
  switch (id) {
    case 'vehicle': return t('Answers you in the chat beside a document.')
    case 'choreograph': return t('Runs workflows, and the agents that take part in them.')
    case 'grapevine': return t('Keeps the rooms where people and agents talk.')
    case 'nidra': return t('Answers questions about your databases in plain words.')
    case 'zotero': return t('Brings your Zotero library into a graph.')
    default: return t('Installed in this Sophia under this name.')
  }
}
