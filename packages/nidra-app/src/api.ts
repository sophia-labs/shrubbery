/**
 * Nidra's service, as the page reaches it: everything same-origin under gardend, which proxies
 * `/services/nidra/…` to the local service it supervises, mints who calls, and streams the answer.
 * The engine's own API is under `/services/nidra/api/…`; the service's own routes under `/services/nidra/nidra/…`.
 */
import type { Row } from './rows.js'

export const SERVICE_ID = 'nidra'
export const DEFAULT_GRAPH_ID = 'nidra'
/** Nidra's being in Sophia Compute: the headed chat workflow it lives in. */
export const NIDRA_WORKFLOW = 'nidra-chat-v1'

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

/** One step of the engine's agent, as the service recorded it (times are the service's clock, ms since the epoch). */
export interface RecordedStep {
  readonly node: string
  readonly label: string
  readonly startedAt: number
  readonly endedAt: number | null
  readonly thought: string | null
}

export interface HistoryItem {
  readonly id: string
  readonly question: string
  readonly answer: string | null
  readonly sql: string | null
  readonly rows: Row[] | null
  readonly rowCount?: number | null
  readonly thoughts: string | null
  readonly targetDb: string | null
  readonly askedBy: string | null
  readonly askedAt: string
  readonly ok: boolean
  readonly error: string | null
  readonly seconds: number | null
  readonly steps?: RecordedStep[] | null
  readonly sqlColumns?: string[] | null
  /** Who relayed it: `choreograph` when Nidra's being asked, null when a person asked on the old Ask page. */
  readonly via?: string | null
  readonly runId?: string | null
  readonly sessionId?: string | null
  readonly agentId?: string | null
  readonly partialAnswer?: string | null
}

/** A question as a tool returns it (`nidra_ask`, `nidra_question`) and as `/nidra/asks` lists the ones in flight. */
export interface AskView {
  readonly status: 'running' | 'answered' | 'failed'
  readonly questionId: string
  readonly question: string
  readonly answer: string | null
  readonly sql: string | null
  readonly columns: readonly string[]
  readonly rows: readonly Row[]
  readonly rowCount: number | null
  readonly rowsShown: number
  readonly sqlColumns: readonly string[] | null
  readonly steps: ReadonlyArray<{ readonly node: string; readonly label: string; readonly seconds: number | null; readonly thought: string | null; readonly done: boolean }>
  readonly seconds: number | null
  readonly error: string | null
  readonly partialAnswer: string | null
  readonly iri: string
}

export interface WhoAmI {
  readonly userId: string
  readonly role: string
  readonly mayWrite: boolean
}

/** Who Nidra's being is, as Sophia Compute states it on its registry entry (`nidra-chat-v1` host facts). */
export interface BeingFacts {
  readonly label: string
  readonly face: string
  readonly agentId: string
  readonly agentUri: string
  readonly registeredName: string
  readonly home: string
  readonly witness: { readonly memory: string; readonly song: string; readonly salience: string }
  readonly tools: readonly string[]
}

export interface ComputeNidra {
  readonly being: BeingFacts
  readonly defaults?: { readonly inference?: { readonly provider: string; readonly model: string } }
  readonly routing: {
    readonly provider: string
    readonly model: string
    readonly knownProvider: boolean
    readonly baseUrl: string | null
    readonly keyEnv: string | null
    readonly keyConfigured: boolean
    readonly maxCostUsd: number
    readonly maxTurns: number
  }
}

/** What the service says the engine runs on (round 2: Compute's routing, read-only). */
export interface SettingsView {
  readonly engine: { readonly endpoint: string; readonly model: string; readonly keySet: boolean; readonly keyFrom: string | null }
  readonly routing: { readonly provider: string; readonly model: string; readonly from: string; readonly reason: string | null; readonly checkedAt: string | null; readonly keyEnv: string | null }
  readonly being: BeingFacts | null
  readonly editable: false
}

/** A run of Nidra in Sophia Compute (`GET /api/workflows/runs`). */
export interface ComputeRun {
  readonly runId: string
  readonly workflowName: string
  readonly graphId: string
  readonly status: string
  readonly startedAt: number
  readonly endedAt: number | null
  readonly durationMs: number | null
  readonly agentCount?: number
  readonly totalTokens?: number
}

/** An Agent Session's record, the parts this page reads. */
export interface AgentSessionRecord {
  readonly session?: Record<string, unknown>
  readonly document?: { readonly source?: Record<string, unknown>; readonly transcript?: { readonly order?: unknown; readonly items?: unknown } }
  readonly events?: unknown
}

/** One piece of testimony in a witness's memory (sophia-memory-core), as the Glossary and an answer show it. */
export interface Testimony {
  readonly subject: string
  readonly content: string
  readonly witness: string | null
  readonly at: string | null
  readonly tags: readonly string[]
  readonly about: readonly string[]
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

  /** What the engine runs on and how Compute routes Nidra (read-only since round 2). */
  settings(): Promise<SettingsView> {
    return this.request(`${this.base}/nidra/settings`)
  }

  whoami(): Promise<WhoAmI> {
    return this.request(`${this.base}/nidra/whoami`)
  }

  /** The questions in flight and the ones just finished, each with its steps so far. */
  asks(signal?: AbortSignal): Promise<{ asks: AskView[] }> {
    return this.request(`${this.base}/nidra/asks`, { signal })
  }

  /** Say which Compute run and session asked a question (the service adds it to the question's record, once). */
  linkQuestion(id: string, link: { runId: string; sessionId: string }): Promise<{ ok: boolean; added?: number }> {
    return this.request(`${this.base}/nidra/questions/${encodeURIComponent(id)}/link`, { method: 'POST', body: link })
  }

  question(id: string): Promise<{ question: HistoryItem; live: boolean }> {
    return this.request(`${this.base}/nidra/questions/${encodeURIComponent(id)}`)
  }

  /**
   * Certify (or withdraw) one part of a term through the service: the engine's own PATCH, and the service's receipt
   * of who and when in the graph. The person's testimony is written beside it with `testify`.
   */
  certify(input: { termId: string; part: 'name' | 'description' | 'column_attribute' | 'sql_attribute'; attributeId?: string; certified: boolean; note?: string }): Promise<{ ok: boolean; iri: string }> {
    return this.request(`${this.base}/nidra/certify`, {
      method: 'POST',
      body: { term_id: input.termId, part: input.part, ...(input.attributeId ? { attribute_id: input.attributeId } : {}), certified: input.certified, ...(input.note ? { note: input.note } : {}) },
    })
  }

  // ── Sophia Compute (Choreograph), where Nidra's being lives ──────────────────────────────────────────

  get computeBase(): string {
    return `${this.origin.replace(/\/+$/, '')}/services/choreograph/api`
  }

  /** Nidra's registry entry in Compute: the being and its routing; null when this Compute has no Nidra. */
  async computeNidra(signal?: AbortSignal): Promise<ComputeNidra | null> {
    const body = await this.request<{ workflows?: Array<{ name?: string; host?: ComputeNidra }> }>(`${this.computeBase}/workflows`, { signal })
    const entry = (body.workflows ?? []).find(workflow => workflow.name === NIDRA_WORKFLOW)
    return entry?.host?.being ? entry.host : null
  }

  /** Nidra's runs in this graph, newest first. */
  async runs(graphId: string, limit = 100): Promise<ComputeRun[]> {
    const body = await this.request<{ runs?: ComputeRun[] }>(`${this.computeBase}/workflows/runs?graph_id=${encodeURIComponent(graphId)}&limit=${limit}`)
    return (body.runs ?? []).filter(run => run.workflowName === NIDRA_WORKFLOW)
  }

  /** The Agent Session a run's pilot speaks in (its conversation), with the model it ran on. */
  async runSession(runId: string): Promise<{ sessionId: string; model: string | null; agentId: string | null } | null> {
    const body = await this.request<{ agents?: Array<{ label?: string; sessionId?: string; model?: string; agentId?: string }> }>(`${this.computeBase}/workflows/runs/${encodeURIComponent(runId)}/agents`)
    const pilot = (body.agents ?? []).find(agent => agent.label === 'pilot-headed' && agent.sessionId)
    return pilot ? { sessionId: pilot.sessionId!, model: pilot.model ?? null, agentId: pilot.agentId ?? null } : null
  }

  /** An Agent Session's record: its transcript, with every tool call and what it returned. */
  agentSession(sessionId: string): Promise<AgentSessionRecord> {
    return this.request(`${this.computeBase}/agent-sessions/${encodeURIComponent(sessionId)}`)
  }

  // ── gardend's own tools (/mcp), as the person ──────────────────────────────────────────────────────

  private mcpSession: string | null = null

  private async mcpPost(body: unknown): Promise<unknown> {
    const headers = this.headers(true)
    headers.set('accept', 'application/json, text/event-stream')
    if (this.mcpSession) headers.set('mcp-session-id', this.mcpSession)
    const response = await fetch(`${this.origin.replace(/\/+$/, '')}/mcp`, { method: 'POST', headers, body: JSON.stringify(body), credentials: 'same-origin' })
    const session = response.headers.get('mcp-session-id')
    if (session) this.mcpSession = session
    const text = await response.text()
    let payload: unknown = null
    for (const line of text.split('\n')) {
      const candidate = line.replace(/^data:\s*/, '').trim()
      if (candidate.startsWith('{')) {
        try {
          payload = JSON.parse(candidate)
        } catch {
          // not this line
        }
      }
    }
    if (!response.ok && !payload) throw new NidraHttpError(`gardend answered ${response.status}`, response.status, text)
    return payload
  }

  /** Call one of gardend's MCP tools with the person's own key (their authority, never the service's). */
  async tool<T>(name: string, args: Record<string, unknown>): Promise<T> {
    if (!this.mcpSession) {
      await this.mcpPost({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'nidra-page', version: '2' } } })
      await this.mcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' })
    }
    const payload = (await this.mcpPost({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args } })) as
      | { error?: { message?: string }; result?: { isError?: boolean; structuredContent?: unknown; content?: Array<{ type: string; text?: string }> } }
      | null
    if (!payload) throw new Error(`${name}: gardend said nothing`)
    if (payload.error) throw new Error(`${name}: ${payload.error.message ?? 'refused'}`)
    const result = payload.result ?? {}
    const text = (result.content ?? []).map(part => part.text ?? '').join(' ')
    if (result.isError) throw new Error(`${name}: ${text.slice(0, 300)}`)
    if (result.structuredContent !== undefined && result.structuredContent !== null) return result.structuredContent as T
    try {
      return JSON.parse(text) as T
    } catch {
      return text as unknown as T
    }
  }

  /**
   * What the witnesses of this graph said about its terms (sophia-memory-core records tagged `nidra`): each witness's
   * own membrane read with Emporium's object query, newest first.
   */
  async testimonies(graphId: string, witnesses: readonly string[]): Promise<Testimony[]> {
    const out: Testimony[] = []
    for (const witness of new Set(witnesses)) {
      const result = await this.tool<{ objects?: Array<{ subject: string; predicates?: Record<string, string[]> }> }>('emporium_query', {
        // Read as of now: a record the memory lane writes is a head of its own lineage, which the object query counts as
        // current only at a time (without `as_of` it found the record and called no head current, gardend 0.1.4).
        graph_id: graphId, vocab: 'sophia-memory-core', class: 'MemoryRecord', criteria: { tag: 'nidra' }, observer: witness,
        as_of: new Date(Date.now() + 60_000).toISOString(),
      })
      for (const object of result.objects ?? []) out.push(testimonyOf(object, witness))
    }
    return out.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
  }

  /**
   * Write testimony as the person: one memory record (sophia-memory-core, through Emporium's write) in the person's own
   * membrane of the graph, witnessed by them. `about` names what it is about (a term, a column, a question).
   */
  testify(input: { graphId: string; witness: string; content: string; tags: readonly string[]; about: ReadonlyArray<{ readonly uri: string; readonly label: string; readonly kind?: 'ArtifactReference' | 'ToolResult' | 'ConversationTurn' }> }): Promise<{ ok: boolean; results?: Array<{ subject: string; outcome: string }>; violations?: unknown }> {
    return this.tool('emporium_write', {
      graph_id: input.graphId,
      vocab: 'sophia-memory-core',
      observer: input.witness,
      records: [{
        content: input.content,
        kind: 'ClaimMemory',
        scope: 'graph',
        contentOrientation: 'knowledge',
        visibility: 'shared',
        status: 'active',
        tags: ['nidra', ...input.tags],
        sourceRefs: input.about.map(ref => ({ sourceKind: ref.kind ?? 'ArtifactReference', externalUri: ref.uri, label: ref.label })),
      }],
    })
  }
}

const MEM = 'http://mnemosyne.dev/memory#'

/** An N-Triples literal or IRI as its plain value. */
function plain(term: string | undefined): string | null {
  if (!term) return null
  if (term.startsWith('<') && term.endsWith('>')) return term.slice(1, -1)
  const match = /^"((?:[^"\\]|\\.)*)"/.exec(term)
  return match ? match[1].replace(/\\(["\\nrt])/g, (_, ch: string) => ({ n: '\n', r: '\r', t: '\t' })[ch] ?? ch) : term
}

/** One hydrated memory record (Emporium's object query: `{ subject, predicates: { iri: [terms] } }`) as testimony. */
export function testimonyOf(object: { subject: string; predicates?: Record<string, string[]> }, witness: string): Testimony {
  const p = object.predicates ?? {}
  const one = (name: string) => plain(p[`${MEM}${name}`]?.[0])
  return {
    subject: object.subject,
    content: one('content') ?? '',
    witness: one('observedBy') ?? `urn:sophia:agent:${witness}`,
    at: one('createdAt') ?? one('observedAt'),
    tags: (p[`${MEM}tag`] ?? []).map(term => plain(term) ?? '').filter(Boolean),
    about: (p[`${MEM}references`] ?? []).map(term => plain(term) ?? '').filter(Boolean),
  }
}
