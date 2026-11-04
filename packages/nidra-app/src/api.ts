/**
 * Nidra's service, as the page reaches it: everything same-origin under gardend, which proxies
 * `/services/nidra/…` to the local service it supervises, mints who calls, and streams the answer.
 * The engine's own API is under `/services/nidra/api/…`; the service's own routes under `/services/nidra/nidra/…`.
 */
import { readChatStream, type ChatEvent } from './sse.js'
import type { ModelSettings, SettingsPayload } from './settings.js'
import type { Row } from './rows.js'

export const SERVICE_ID = 'nidra'
export const DEFAULT_GRAPH_ID = 'nidra'

export class NidraHttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message)
    this.name = 'NidraHttpError'
  }
}

/** The words of an error body: `error`, `detail`, `message` or `reason`, whichever it has. */
export function errorWords(body: unknown, fallback: string): string {
  if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 400)
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>
    for (const key of ['error', 'detail', 'message', 'reason']) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
      if (value && typeof value === 'object' && typeof (value as { message?: unknown }).message === 'string') return (value as { message: string }).message
    }
    if (Array.isArray(record.detail) && record.detail.length) {
      const first = record.detail[0] as { msg?: unknown }
      if (typeof first?.msg === 'string') return first.msg
    }
  }
  return fallback
}

export type HealthView =
  | { readonly kind: 'running'; readonly graphId: string }
  | { readonly kind: 'starting'; readonly graphId: string; readonly reason: string | null }
  | { readonly kind: 'error'; readonly graphId: string; readonly reason: string }
  /** gardend has no service named nidra here. */
  | { readonly kind: 'absent'; readonly reason: string }
  /** The service exists but is not running (stopped, or this computer cannot run it). */
  | { readonly kind: 'off'; readonly reason: string; readonly unavailable: boolean }
  /** This key may not reach the service. */
  | { readonly kind: 'refused'; readonly reason: string }

/** What `GET /services/nidra/health` (status and body) says about the service. */
export function interpretHealth(status: number, body: unknown): HealthView {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const graphId = typeof record.graphId === 'string' && record.graphId.trim() ? record.graphId.trim() : DEFAULT_GRAPH_ID
  if (status === 401 || status === 403) return { kind: 'refused', reason: errorWords(body, 'This key may not reach Nidra: it needs the owner’s key.') }
  if (status === 404) return { kind: 'absent', reason: errorWords(body, 'This Sophia has no Nidra service.') }
  if (status === 503 && record.code === 'service_unavailable') return { kind: 'off', reason: errorWords(body, 'This computer cannot run Nidra.'), unavailable: true }
  if (status >= 500 && record.state === undefined) return { kind: 'off', reason: errorWords(body, 'Nidra’s service is not running.'), unavailable: false }
  const state = typeof record.state === 'string' ? record.state : ''
  const reason = typeof record.reason === 'string' && record.reason.trim() ? record.reason.trim() : null
  if (record.ok === true && (state === 'running' || state === '')) return { kind: 'running', graphId }
  if (state === 'error') return { kind: 'error', graphId, reason: reason ?? 'Nidra’s engine stopped with an error.' }
  if (state === 'starting' || state === 'running' || status === 200) return { kind: 'starting', graphId, reason }
  return { kind: 'off', reason: reason ?? errorWords(body, `Nidra answered ${status}.`), unavailable: false }
}

export interface HistoryItem {
  readonly id: string
  readonly question: string
  readonly answer: string
  readonly sql: string
  readonly rows: Row[] | null
  readonly thoughts: string
  readonly targetDb: string | null
  readonly askedBy: string
  readonly askedAt: string
  readonly ok: boolean
  readonly error: string | null
  readonly seconds: number | null
}

export interface FindHit {
  readonly iri: string
  readonly score: number
  readonly says: string
  readonly type?: string
}

export interface SourcesView {
  readonly graphId: string
  readonly envSources: ReadonlyArray<{ readonly label: string; readonly dialect: string; readonly redacted: string }>
  readonly databases: ReadonlyArray<{ readonly name: string; readonly dialect: string | null; readonly pulled: string | null; readonly tables: number | null; readonly columns: number | null }>
}

export interface CompileStatus {
  readonly calculated?: boolean
  readonly running?: boolean
  readonly last_success_at?: string | null
  readonly last_failure_at?: string | null
}

export interface EngineDatabase {
  readonly id: string
  readonly name: string
  readonly description: string | null
  readonly num_of_schemas?: number
}

export interface Zone {
  readonly id: string
  readonly name: string
  readonly color?: string | null
  readonly enabled?: boolean
}

export interface Term {
  readonly id: string
  readonly name: string
  readonly description: string | null
  readonly synonyms?: readonly string[] | null
  readonly name_certified?: boolean
  readonly description_certified?: boolean
  readonly certification?: string | null
  readonly zones?: readonly Zone[] | null
  readonly schema_names?: readonly string[] | null
  readonly tags?: readonly unknown[] | null
}

export interface TermsPage {
  readonly terms: Term[]
  readonly total: number
  readonly column_attribute_counts?: ReadonlyArray<{ readonly term_id: string; readonly count: number }>
}

export interface ColumnAttribute {
  readonly id: string
  readonly name: string
  readonly description: string | null
  readonly source_column?: string | null
  readonly datatype?: string | null
  readonly certified?: boolean
  readonly sample_values?: unknown
  readonly primary_column?: ColumnRef | null
  readonly referenced_columns?: ReadonlyArray<ColumnRef> | null
}

/** A catalog column an attribute maps to, as the engine names it (`id` is the catalog_column row's id). */
export interface ColumnRef {
  readonly id?: string
  readonly column_name?: string
  readonly table_name?: string
}

export interface SqlAttribute {
  readonly id: string
  readonly name: string
  readonly description: string | null
  readonly sql?: string | null
  readonly expression?: string | null
  readonly source?: string | null
  readonly certified?: boolean
  readonly database_name?: string | null
}

export interface ServiceStatus {
  readonly state?: string
  readonly configured?: boolean
  readonly enabled?: boolean
  readonly reason?: string
  readonly lastError?: string
}

export class NidraClient {
  readonly base: string

  constructor(
    readonly origin: string,
    private readonly token: () => string | undefined,
  ) {
    this.base = `${origin.replace(/\/+$/, '')}/services/${SERVICE_ID}`
  }

  private headers(json: boolean): Headers {
    const headers = new Headers({ accept: 'application/json' })
    if (json) headers.set('content-type', 'application/json')
    const token = this.token()
    if (token) headers.set('authorization', `Bearer ${token}`)
    return headers
  }

  private async request<T>(url: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
    const response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: this.headers(init.body !== undefined),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
      signal: init.signal,
    })
    const text = await response.text()
    let body: unknown = text
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      // keep the text
    }
    if (!response.ok) throw new NidraHttpError(errorWords(body, `${response.status} ${response.statusText}`.trim()), response.status, body)
    return body as T
  }

  async health(signal?: AbortSignal): Promise<HealthView> {
    try {
      const response = await fetch(`${this.base}/health`, { headers: this.headers(false), credentials: 'same-origin', signal, cache: 'no-store' })
      const text = await response.text()
      let body: unknown = text
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        // keep the text
      }
      return interpretHealth(response.status, body)
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') throw error
      return { kind: 'off', reason: 'Sophia did not answer. Is it running?', unavailable: false }
    }
  }

  serviceStatus(): Promise<ServiceStatus> {
    return this.request(`${this.origin}/api/services/${SERVICE_ID}/status`)
  }

  startService(): Promise<ServiceStatus> {
    return this.request(`${this.origin}/api/services/${SERVICE_ID}/start`, { method: 'POST' })
  }

  /** `GET {base}/api{path}`: the engine's own API. */
  engine<T>(path: string, signal?: AbortSignal): Promise<T> {
    return this.request(`${this.base}/api${path}`, { signal })
  }

  enginePost<T>(path: string, body: unknown = {}): Promise<T> {
    return this.request(`${this.base}/api${path}`, { method: 'POST', body })
  }

  databases(): Promise<{ data: EngineDatabase[]; count: number }> {
    return this.engine('/datasources/dbs')
  }

  terms(query: string, skip = 0, limit = 100): Promise<TermsPage> {
    const params = new URLSearchParams({ skip: String(skip), limit: String(limit) })
    if (query.trim()) params.set('query', query.trim())
    return this.engine(`/terms?${params}`)
  }

  columnAttributes(termId: string): Promise<{ data: ColumnAttribute[] }> {
    return this.engine(`/terms/${encodeURIComponent(termId)}/column-attributes`)
  }

  sqlAttributes(termId: string): Promise<{ data: SqlAttribute[] }> {
    return this.engine(`/terms/${encodeURIComponent(termId)}/sql-attributes`)
  }

  /** One term, with its certification state worked out again (the rollup over its parts). */
  term(termId: string): Promise<{ data: Term }> {
    return this.engine(`/terms/${encodeURIComponent(termId)}`)
  }

  /** `PATCH {base}/api{path}`: the engine's own partial updates. */
  enginePatch<T>(path: string, body: unknown): Promise<T> {
    return this.request(`${this.base}/api${path}`, { method: 'PATCH', body })
  }

  /** Certify (or not) a term's name or its description. */
  certifyTerm(termId: string, part: 'name' | 'description', certified: boolean): Promise<unknown> {
    return this.enginePatch(`/terms/${encodeURIComponent(termId)}`, part === 'name' ? { name_certified: certified } : { description_certified: certified })
  }

  certifyColumnAttribute(termId: string, attributeId: string, certified: boolean): Promise<unknown> {
    return this.enginePatch(`/terms/${encodeURIComponent(termId)}/column-attributes/${encodeURIComponent(attributeId)}`, { certified })
  }

  certifySqlAttribute(attributeId: string, certified: boolean): Promise<unknown> {
    return this.enginePatch(`/sql-attributes/${encodeURIComponent(attributeId)}`, { certified })
  }

  connections(): Promise<{ data: Array<Record<string, unknown>>; count: number }> {
    return this.engine('/connections')
  }

  connectionsFromEnvironment(): Promise<boolean> {
    return this.engine('/connections/source')
  }

  compileStatus(): Promise<CompileStatus> {
    return this.engine('/semantic-compilation/status')
  }

  compile(): Promise<unknown> {
    return this.enginePost('/semantic-compilation/trigger')
  }

  history(limit = 50): Promise<{ items: HistoryItem[] }> {
    return this.request(`${this.base}/nidra/history?limit=${limit}`)
  }

  find(q: string, types: readonly string[], k = 25, signal?: AbortSignal): Promise<{ hits: FindHit[] }> {
    const params = new URLSearchParams({ q, k: String(k) })
    if (types.length) params.set('types', types.join(','))
    return this.request(`${this.base}/nidra/find?${params}`, { signal })
  }

  sources(): Promise<SourcesView> {
    return this.request(`${this.base}/nidra/sources`)
  }

  ingest(database: string): Promise<{ status: string }> {
    return this.request(`${this.base}/nidra/ingest`, { method: 'POST', body: { database } })
  }

  settings(): Promise<ModelSettings> {
    return this.request(`${this.base}/nidra/settings`)
  }

  saveSettings(payload: SettingsPayload): Promise<{ accepted: string[]; restarting: boolean }> {
    return this.request(`${this.base}/nidra/settings`, { method: 'PUT', body: payload })
  }

  /** Ask one question; events arrive as the engine sends them. Resolves when the stream ends. */
  async ask(question: string, targetDb: string | null, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<void> {
    const body: Record<string, unknown> = { question }
    if (targetDb) body.target_db = targetDb
    const headers = this.headers(true)
    headers.set('accept', 'text/event-stream')
    const response = await fetch(`${this.base}/api/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), credentials: 'same-origin', signal })
    if (!response.ok || !response.body) {
      const text = await response.text().catch(() => '')
      let parsed: unknown = text
      try {
        parsed = text ? JSON.parse(text) : null
      } catch {
        // keep the text
      }
      throw new NidraHttpError(errorWords(parsed, `The engine answered ${response.status}.`), response.status, parsed)
    }
    await readChatStream(response.body, onEvent)
  }
}
