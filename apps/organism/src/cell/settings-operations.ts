/**
 * Shell-owned Settings operations backed by gardend's authenticated REST API.
 *
 * The controlled settings component never sees fetch, bearer tokens, files, or
 * object URLs. This controller owns those effects and exposes a small immutable
 * snapshot that the settings service projects into rows/jobs.
 */

import type {
  MnSettingsActionDetail,
  MnSettingsJob,
  MnSettingsSection,
} from '@shrubbery/components'
import { t, type ShrubberyContract } from '@shrubbery/nucleus'
import { graphSubject } from '@shrubbery/runtime/editor-services/sparql-terms'
import { cellAuthHeaders } from './cell-auth-headers.js'
import { formatFileSize } from './files-policy.js'
import { gardenGraphHref } from './garden-home-route.js'
import { tellLeftOut, type ToldLeftOut } from './graph-archive-left-out.js'
import { isWholeGzip, readGraphArchiveManifest } from './graph-archive-manifest.js'
import {
  GardendDocumentTransferService,
  pickDocumentFiles,
  saveBlob,
  type GardendDocumentTransferOptions,
} from './document-transfer.js'

export type SettingsOperationStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  /** Lost track of it: it may have finished, may yet, or may not. */
  | 'unknown'

export interface SettingsRestorePoint {
  readonly restorePointId: string
  readonly timestamp: string
  readonly label: string
  readonly trigger: string
  readonly documentCount: number
  readonly sizeBytes: number
  readonly isLatest: boolean
}

export interface SettingsOperationProgress {
  readonly id: string
  readonly label: string
  readonly sectionId: string
  readonly status: SettingsOperationStatus
  readonly detail: string
  readonly progress: number | null
  /** What a finished operation left behind, and nothing brings back: it is not to be read past. */
  readonly losses?: readonly string[]
  /** What else the reader must know of a finished operation, one sentence or two each. */
  readonly notes?: readonly string[]
  /** The engine's own warnings, as it gave them. */
  readonly warnings?: readonly string[]
  /** What the engine said, word for word, where `detail` says it for the reader. */
  readonly engine?: string
  /** Where the reader can go from here. */
  readonly link?: { readonly label: string; readonly href: string }
}

type Told = Pick<SettingsOperationProgress, 'losses' | 'notes' | 'warnings' | 'link'>

export interface GardendSettingsOperationsSnapshot {
  readonly current: SettingsOperationProgress | null
  readonly restorePoints: readonly SettingsRestorePoint[]
  readonly historyStatus: 'idle' | 'loading' | 'ready' | 'error'
  readonly historyError: string
}

export interface PickSettingsFilesOptions {
  readonly accept: string
  readonly multiple: boolean
  readonly directory?: boolean
}

export interface GardendSettingsOperationsOptions {
  readonly fetch?: typeof fetch
  readonly transfer?: Pick<GardendDocumentTransferService, 'uploadFiles'>
  readonly transferOptions?: GardendDocumentTransferOptions
  readonly pickFiles?: (options: PickSettingsFilesOptions) => Promise<readonly File[] | null>
  readonly prompt?: (message: string, initialValue?: string) => string | null | Promise<string | null>
  readonly confirm?: (options: {
    readonly title: string
    readonly message: string
    readonly confirmLabel: string
  }) => boolean | Promise<boolean>
  readonly save?: (blob: Blob, filename: string) => void
  readonly pollIntervalMs?: number
  readonly jobTimeoutMs?: number
  readonly sleep?: (ms: number) => Promise<void>
  readonly now?: () => number
  /** Where an import that is still running is written down, for the page after a reload. */
  readonly storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
}

interface JsonRecord {
  readonly [key: string]: unknown
}

interface JobResult {
  readonly status: JsonRecord
  readonly result: JsonRecord | null
}

const SETTINGS_DOCUMENT_ACCEPT = [
  '.pdf', '.epub', '.docx', '.md', '.markdown', '.txt', '.html', '.htm',
  '.xml', '.log', '.csv', '.json', '.yaml', '.yml', '.ini', '.cfg',
  '.conf', '.py', '.js', '.ts', '.tsx', '.jsx', '.css', '.scss', '.less',
  '.sh', '.sql', '.graphql', '.gql', '.toml',
].join(',')

const ARCHIVE_ACTIONS = new Set([
  'import-obsidian',
  'import-notion',
  'import-roam',
])

const GRAPH_ACTIONS = new Set([
  'duplicate-graph',
  'export-graph',
  'export-graph-statements',
  'import-graph',
])

/** What the engine will not do in a single-graph cell, which is what hosted Sophia runs. */
const NOT_HOSTED = new Set(['duplicate-graph', 'import-graph'])

/** An outcome whose message is the whole report; `engine` is what the engine itself said of it. */
class Outcome extends Error {
  constructor(message: string, readonly engine = '', readonly status: 'failed' | 'unknown' = 'failed') {
    super(message)
  }
}

class RequestFailure extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** The engine answered, and the answer was no: it did nothing. */
function isRefusal(error: unknown): error is RequestFailure {
  return error instanceof RequestFailure && error.status >= 400 && error.status < 500
}

/** The job ended, and not well. */
class JobFailure extends Error {}

/**
 * How a job ended is not known. `unheard`: asking later may tell. `unwatched`: the engine stopped watching it, and its
 * work goes on. `silent`: the engine says that it runs, long after it would have ended. `forgotten`: the engine does not
 * know it. Of the last two, only what is there can tell.
 */
class LostTrack extends Error {
  constructor(message: string, readonly how: 'unheard' | 'unwatched' | 'silent' | 'forgotten' = 'unheard') {
    super(message)
  }
}

/** gardend will not make a graph of this id: there is one, or there was one. */
const NAME_TAKEN = /\bgraph\b.*already exists/i

/** gardend stops waiting for a job, records it as failed, and leaves its work in the queue to be done. */
const STILL_QUEUED = /remains durably queued/i

/** A read of a job's state is tried this many times more before the job is given up as lost. */
const POLL_RETRIES = 5
const POLL_TIMEOUT_MS = 30_000

/**
 * gardend waits ten minutes for an import and ten more for what it writes after, then records how it stands. One that is
 * still said to run half a minute later is one that nobody watches: the engine was stopped meanwhile, did the work when
 * it came back, and left the record.
 */
const IMPORT_WATCHED_MS = 2 * 600_000 + 30_000

interface ImportUnderWay {
  readonly jobId: string
  readonly graph: string
  /** No graph had this id when the import was sent, so one that has it now is the import's. */
  readonly fresh: boolean
  /** When this page learned of it, by its own clock: the engine's may be another. */
  readonly since: number
  /** What its archive says that it lacks. */
  readonly lacks: ToldLeftOut
}

const HISTORY_ACTIONS = new Set([
  'refresh-history',
  'create-restore-point',
])

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asRecord(value: unknown): JsonRecord {
  return isRecord(value) ? value : {}
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** A count the engine gave, or `null` when it gave none. Zero is a count. */
function countOf(...values: unknown[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue
    const count = Number(value)
    if (Number.isSafeInteger(count) && count >= 0) return count
  }
  return null
}

function nested(record: JsonRecord, ...keys: string[]): JsonRecord {
  for (const key of keys) {
    const value = record[key]
    if (isRecord(value)) return value
  }
  return {}
}

function firstText(records: readonly JsonRecord[], keys: readonly string[]): string {
  for (const record of records) {
    for (const key of keys) {
      const value = text(record[key])
      if (value) return value
    }
  }
  return ''
}

function errorText(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (!isRecord(value)) return fallback
  for (const key of ['error', 'message', 'detail']) {
    const candidate = value[key]
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
    if (isRecord(candidate)) {
      const nestedMessage = errorText(candidate, '')
      if (nestedMessage) return nestedMessage
    }
  }
  return fallback
}

async function responseValue(response: Response): Promise<unknown> {
  if (response.status === 204) return null
  const body = await response.text()
  if (!body.trim()) return null
  try {
    return JSON.parse(body) as unknown
  } catch {
    return body
  }
}

function safeGraphFilename(graphId: string, extension: string): string {
  const base = graphId.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'graph'
  return `${base}.${extension}`
}

/** The graph an archive's name speaks of: without the date an export adds, or the "(1)" a browser does. */
function graphIdFromFilename(file: File): string {
  const base = file.name
    .replace(/(?:\.tar\.gz|\.tgz|\.gz)$/i, '')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
  return base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'imported-graph'
}

/** `{id}-copy`, or the first of `-copy-2`, `-copy-3`… that no graph has. */
function copyId(graphId: string, taken: ReadonlySet<string> | null): string {
  const first = `${graphId.replace(/-copy(?:-\d+)?$/, '')}-copy`
  let id = first
  for (let number = 2; taken?.has(id); number += 1) id = `${first}-${number}`
  return id
}

function localDate(time: number): string {
  const date = new Date(time)
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

function sessionStore(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

function formatTimestamp(value: string): string {
  if (!value) return 'Unknown time'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function parseRestorePoint(value: unknown): SettingsRestorePoint | null {
  if (!isRecord(value)) return null
  const restorePointId = text(value.restorePointId ?? value.restore_point_id)
  if (!restorePointId) return null
  const createdAt = value.timestamp ?? value.createdAt ?? value.created_at
  const timestamp = typeof createdAt === 'number'
    ? new Date(createdAt).toISOString()
    : text(createdAt)
  return Object.freeze({
    restorePointId,
    timestamp,
    label: text(value.label) || restorePointId,
    trigger: text(value.trigger) || 'manual',
    documentCount: finiteNumber(value.documentCount ?? value.document_count),
    sizeBytes: finiteNumber(value.sizeBytes ?? value.size_bytes),
    isLatest: value.isLatest === true || value.is_latest === true,
  })
}

function operationJob(current: SettingsOperationProgress | null): MnSettingsJob[] {
  if (!current) return []
  return [{
    id: current.id,
    label: current.label,
    status: current.status,
    detail: current.detail,
    progress: current.progress,
    losses: current.losses,
    notes: current.notes,
    warnings: current.warnings,
    engine: current.engine,
    link: current.link,
    disabled: true,
  }]
}

function actionDescription(actionId: string, hosted = false): string {
  switch (actionId) {
    case 'duplicate-graph': return 'Makes an independent copy of this graph.'
    case 'export-graph': return hosted
      ? t('Downloads this graph’s documents, statements and current memories as one archive (.tar.gz). Left out: attached files and images, version history and restore points, the contents of the Trash, archived memories, records filed through the Emporium, and agents’ own memories and sessions.')
      : t('Downloads this graph’s documents, statements and current memories as one archive (.tar.gz) that Import graph can read. Left out: attached files and images, version history and restore points, the contents of the Trash, archived memories, records filed through the Emporium, and agents’ own memories and sessions.')
    case 'export-graph-statements': return t('Statements only, as a TriG file for other tools. It also holds the engine’s projections and filed records, which the archive does not.')
    case 'import-graph': return t('Makes a new graph from an archive (.tar.gz) that Export graph made.')
    case 'import-files': return 'Choose documents to add to this graph.'
    case 'import-obsidian': return 'Import an Obsidian or Logseq vault ZIP; wikilinks become wires.'
    case 'import-notion': return 'Import a Notion Markdown & CSV export ZIP.'
    case 'import-roam': return 'Import a Roam Research JSON export ZIP.'
    case 'refresh-history': return 'Reload graph restore points from gardend.'
    case 'create-restore-point': return 'Capture a new graph-wide restore point before risky work.'
    default: return ''
  }
}

function disabledDescription(actionId: string, runtimeMode: 'local' | 'hosted'): string {
  switch (actionId) {
    case 'rename-graph':
      return 'Unavailable: graph rename is not exposed through the shell’s workspace identity handoff.'
    case 'manage-billing':
      return runtimeMode === 'local'
        ? 'Unavailable in the local Garden runtime.'
        : 'Unavailable: no billing portal handoff is configured for this shell.'
    case 'refresh-usage':
      return 'Unavailable: no authoritative usage summary service is configured.'
    case 'clear-local-cache':
      return 'Unavailable: Garden does not expose a safe graph-independent cache purge route.'
    case 'graph-maintenance':
      return 'Unavailable: gardend has no single graph-maintenance job contract.'
    default:
      return 'Unavailable in this runtime.'
  }
}

/**
 * One operation and what is said of it. Its section shows the last one started there, and with it each import whose end
 * has not been on show; what any other still has to say is said to nobody.
 */
class OperationRun {
  said: SettingsOperationProgress
  /** Whether the section's other operations wait for this one. */
  holds = true
  /** Whether its end was on show. */
  seen = false
  /** The import it follows, which the page after a reload follows too, until its end is known and was on show. */
  job: ImportUnderWay | null = null
  ended = false

  constructor(
    said: Pick<SettingsOperationProgress, 'id' | 'label' | 'sectionId' | 'detail'>,
    private readonly changed: (run: OperationRun) => void,
  ) {
    this.said = Object.freeze({ ...said, status: 'running', progress: null })
  }

  get active(): boolean {
    return this.said.status === 'running' || this.said.status === 'queued'
  }

  private say(next: Partial<SettingsOperationProgress>): void {
    this.said = Object.freeze({ ...this.said, ...next })
    this.changed(this)
  }

  update(detail: string, progress: number | null = null, status: SettingsOperationStatus = 'running'): void {
    this.say({ detail, progress, status })
  }

  succeed(detail: string, told: Told = {}): void {
    this.say({ ...told, detail, progress: 100, status: 'succeeded' })
  }

  cancel(detail = 'Cancelled by the user.'): void {
    this.update(detail, null, 'cancelled')
  }

  fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    if (error instanceof Outcome) {
      this.say({ detail: message, engine: error.engine, progress: null, status: error.status })
      return
    }
    const graphOps = this.said.sectionId === 'graph-ops'
    const readOnly = this.said.id.startsWith('export-graph') || this.said.id === 'refresh-history'
    const plain = isRefusal(error) && (graphOps || error.status === 403)
      ? t('The engine refused this. Nothing was changed.')
      : readOnly
        ? t('This did not finish. Nothing was changed. You can try again.')
        : t('This did not finish. Not known whether anything changed. Check before you try again.')
    // A plain sentence first; the exact error follows, complete.
    if (graphOps) this.say({ detail: plain, engine: message, progress: null, status: 'failed' })
    else this.update(`${plain}\n${message}`, null, 'failed')
  }
}

export class GardendSettingsOperations {
  private readonly fetchImpl: typeof fetch
  private transfer: Pick<GardendDocumentTransferService, 'uploadFiles'>
  private readonly pickFiles: (options: PickSettingsFilesOptions) => Promise<readonly File[] | null>
  private readonly promptValue: NonNullable<GardendSettingsOperationsOptions['prompt']>
  private readonly confirmValue: NonNullable<GardendSettingsOperationsOptions['confirm']>
  private readonly saveValue: NonNullable<GardendSettingsOperationsOptions['save']>
  private readonly pollIntervalMs: number
  private readonly jobTimeoutMs: number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private readonly subscribers = new Set<() => void>()
  private readonly storage: GardendSettingsOperationsOptions['storage']
  /** The last operation started in each section, and of those the last. */
  private readonly runs = new Map<string, OperationRun>()
  /** Imports that another operation of the section came after, and whose end was not on show then. The newest is first. */
  private earlier: readonly OperationRun[] = []
  private latest: OperationRun | null = null
  private restorePoints: readonly SettingsRestorePoint[] = Object.freeze([])
  private historyStatus: GardendSettingsOperationsSnapshot['historyStatus'] = 'idle'
  private historyError = ''
  private historyLoadedAt = 0
  /** Ids the engine refused: a deleted graph keeps its own, and no list has it. */
  private readonly refusedIds = new Set<string>()

  constructor(
    private contract: Pick<ShrubberyContract, 'auth' | 'runtime' | 'ui'>,
    readonly graphId: string,
    private documentId: string | null,
    private readonly runtimeMode: 'local' | 'hosted',
    private readonly options: GardendSettingsOperationsOptions = {},
  ) {
    const fetchImpl = options.fetch ?? globalThis.fetch
    if (typeof fetchImpl !== 'function') throw new Error('GardendSettingsOperations: fetch is unavailable')
    this.fetchImpl = fetchImpl.bind(globalThis)
    this.transfer = this.transferService()
    this.pickFiles = options.pickFiles ?? (input => pickDocumentFiles({
      accept: input.accept,
      multiple: input.multiple,
      directory: input.directory,
    }))
    this.promptValue = options.prompt ?? ((message, initialValue = '') => this.contract.ui.prompt
      ? this.contract.ui.prompt({ title: message, value: initialValue })
      : (globalThis.prompt?.(message, initialValue) ?? null))
    this.confirmValue = options.confirm ?? (input => this.contract.ui.confirm({
      title: input.title,
      message: input.message,
      confirmLabel: input.confirmLabel,
      cancelLabel: 'Cancel',
      variant: 'danger',
    }))
    this.saveValue = options.save ?? ((blob, filename) => saveBlob(blob, filename))
    this.pollIntervalMs = Math.max(0, options.pollIntervalMs ?? 500)
    this.jobTimeoutMs = Math.max(1, options.jobTimeoutMs ?? 15 * 60_000)
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    this.now = options.now ?? Date.now
    this.storage = options.storage === undefined ? sessionStore() : options.storage
    this.resumeImports()
  }

  private transferService(): Pick<GardendDocumentTransferService, 'uploadFiles'> {
    return this.options.transfer ?? new GardendDocumentTransferService(this.contract, {
      ...this.options.transferOptions,
      fetch: this.options.transferOptions?.fetch ?? this.fetchImpl,
    })
  }

  /**
   * Settings is opened again on this graph, with the connection and the open document of today. Work goes on and is
   * reported; a report that has been on show was read, and is not told again.
   */
  revisit(contract: Pick<ShrubberyContract, 'auth' | 'runtime' | 'ui'>, documentId: string | null): void {
    this.documentId = documentId
    if (!this.subscribers.size) {
      this.earlier = this.earlier.filter(run => !run.seen)
      for (const [sectionId, run] of this.runs) {
        if (!run.seen) continue
        this.runs.delete(sectionId)
        if (this.latest === run) this.latest = null
      }
    }
    if (contract === this.contract) return
    this.contract = contract
    this.transfer = this.transferService()
  }

  subscribe(callback: () => void): () => void {
    this.subscribers.add(callback)
    return () => this.subscribers.delete(callback)
  }

  /** `section`, as `decorateSections` gave it, is what the reader has before them. An end that is there is not kept for later. */
  shown(section: MnSettingsSection | undefined): void {
    for (const run of [...this.runs.values(), ...this.earlier]) {
      if (run.active || run.seen || run.said.sectionId !== section?.id) continue
      if (!section.jobs?.some(job => job.status === run.said.status && job.detail === run.said.detail)) continue
      run.seen = true
      if (run.job && run.ended) this.forgetImport(run.job.jobId)
    }
  }

  snapshot(): GardendSettingsOperationsSnapshot {
    return Object.freeze({
      current: this.latest?.said ?? null,
      restorePoints: this.restorePoints,
      historyStatus: this.historyStatus,
      historyError: this.historyError,
    })
  }

  supports(actionId: string): boolean {
    return actionId === 'import-files'
      || ARCHIVE_ACTIONS.has(actionId)
      || GRAPH_ACTIONS.has(actionId)
      || HISTORY_ACTIONS.has(actionId)
      || actionId.startsWith('restore-point:')
  }

  private emit(): void {
    for (const callback of this.subscribers) callback()
  }

  /** Do `work` and report it. Two at once would each write the graph, so the graph's operations take turns. */
  private async perform(
    id: string,
    label: string,
    sectionId: string,
    detail: string,
    work: (run: OperationRun) => Promise<void>,
    holds = true,
  ): Promise<void> {
    if (sectionId === 'graph-ops' && this.graphBusy()) return
    const run = new OperationRun({ id, label, sectionId, detail }, changed => {
      if (this.runs.get(changed.said.sectionId) === changed || this.earlier.includes(changed)) this.emit()
    })
    run.holds = holds
    if (sectionId === 'graph-ops') {
      const before = this.runs.get(sectionId)
      this.earlier = [...before ? [before] : [], ...this.earlier].filter(other => other.job && !other.seen)
    }
    this.runs.set(sectionId, run)
    this.latest = run
    this.emit()
    try {
      await work(run)
    } catch (error) {
      run.fail(error)
    }
  }

  private graphBusy(): boolean {
    const run = this.runs.get('graph-ops')
    return Boolean(run?.active && run.holds)
  }

  private apiBase(): string {
    const base = this.contract.runtime.graphBaseUrl(this.graphId).replace(/\/+$/, '')
    if (!base) throw new Error(`No API base is available for graph ${this.graphId}`)
    return base
  }

  private headers(extra: Record<string, string> = {}): Headers {
    return new Headers(cellAuthHeaders(this.contract, extra))
  }

  private async respond(path: string, init: RequestInit, label: string): Promise<Response> {
    const response = await this.fetchImpl(`${this.apiBase()}${path}`, {
      ...init,
      headers: this.headers(Object.fromEntries(new Headers(init.headers).entries())),
    })
    if (!response.ok) {
      throw new RequestFailure(
        errorText(await responseValue(response), `${label} failed: HTTP ${response.status}`),
        response.status,
      )
    }
    return response
  }

  private async request(path: string, init: RequestInit = {}, label = 'Settings operation'): Promise<unknown> {
    return responseValue(await this.respond(path, init, label))
  }

  private async json(path: string, method: 'POST' | 'PUT', body: unknown, label: string): Promise<unknown> {
    return this.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, label)
  }

  private async submitMultipart(path: string, file: File, fields: Readonly<Record<string, string>>, label: string): Promise<JsonRecord> {
    const form = new FormData()
    form.append('file', file)
    for (const [name, value] of Object.entries(fields)) {
      if (value.trim()) form.append(name, value.trim())
    }
    return asRecord(await this.request(path, { method: 'POST', body: form }, label))
  }

  /**
   * Read how a job stands. A read that fails says nothing of the job, so it is tried again, later each time; but an
   * engine that answers that it has no such job will not find it later.
   */
  private async poll(path: string, label: string, failed?: () => void): Promise<unknown> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.request(path, { cache: 'no-store', signal: AbortSignal.timeout(POLL_TIMEOUT_MS) }, label)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        if (error instanceof RequestFailure && error.status === 404) throw new LostTrack(reason, 'forgotten')
        failed?.()
        if (attempt >= POLL_RETRIES) throw new LostTrack(reason)
        await this.sleep(this.pollIntervalMs * 2 ** attempt)
      }
    }
  }

  /** `under`: an import, which has its own limit, and says which it is. */
  private async waitForJob(run: OperationRun, submit: JsonRecord, label: string, under?: ImportUnderWay): Promise<JobResult> {
    const jobId = text(submit.job_id ?? submit.jobId)
    if (!jobId) throw new LostTrack(`${label} did not return a job_id`, 'unwatched')
    // An engine that does not answer may be starting again, and then the job's record never ends: nothing waits for that.
    const letGo = (): void => {
      if (!run.holds) return
      run.holds = false
      this.emit()
    }
    const startedAt = this.now()
    while (true) {
      if (!under && this.now() - startedAt > this.jobTimeoutMs) throw new LostTrack(`${label} timed out`)
      const status = asRecord(await this.poll(`/graphs/jobs/${encodeURIComponent(jobId)}`, `Read ${label} status`, letGo))
      const phase = text(status.status).toLowerCase()
      const progress = nested(status, 'progress')
      const percent = typeof progress.percent === 'number' ? progress.percent : null
      const message = under ? t('Importing {graph}…', { graph: under.graph }) : text(progress.message) || `${label}: ${phase || 'running'}`
      if (phase === 'failed' || phase === 'cancelled') {
        const reason = errorText(status.error ?? status.detail, `${label} ${phase}`)
        // Cancelling ends the engine's record of the job, not the work it has begun.
        throw phase === 'cancelled' || STILL_QUEUED.test(reason) ? new LostTrack(reason, 'unwatched') : new JobFailure(reason)
      }
      if (under && phase !== 'succeeded' && this.now() - under.since > IMPORT_WATCHED_MS) {
        throw new LostTrack(`${label}: ${phase || 'running'} since ${new Date(under.since).toLocaleString()}`, 'silent')
      }
      run.update(message, percent, phase === 'queued' ? 'queued' : 'running')
      if (phase === 'succeeded') {
        const resultPayload = await this.poll(`/graphs/jobs/${encodeURIComponent(jobId)}/result`, `Read ${label} result`, letGo)
        return { status, result: isRecord(resultPayload) ? resultPayload : null }
      }
      await this.sleep(this.pollIntervalMs)
    }
  }

  /** The graphs there are, or `null` when the engine does not say. */
  private async graphIds(): Promise<ReadonlySet<string> | null> {
    try {
      const answer = await this.request('/graphs/catalog', {
        cache: 'no-store', signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
      }, 'Read the graph list')
      const graphs = Array.isArray(answer) ? answer : asRecord(answer).graphs
      if (!Array.isArray(graphs)) return null
      return new Set(graphs.map(graph => text(asRecord(graph).graph_id ?? asRecord(graph).graphId ?? asRecord(graph).id)))
    } catch {
      return null
    }
  }

  private async chooseOne(accept: string): Promise<File | null> {
    const files = await this.pickFiles({ accept, multiple: false })
    return files?.[0] ?? null
  }

  private async importFiles(run: OperationRun): Promise<void> {
    const files = await this.pickFiles({ accept: SETTINGS_DOCUMENT_ACCEPT, multiple: true })
    if (!files?.length) {
      run.cancel()
      return
    }
    run.update(`Importing ${files.length} file${files.length === 1 ? '' : 's'}…`, 0)
    const result = await this.transfer.uploadFiles(this.graphId, files, {
      onFileStart: (file, index, total) => {
        run.update(`Importing ${file.name} (${index + 1}/${total})`, total ? (index / total) * 100 : 0)
      },
      onProgress: (file, progress) => {
        run.update(progress.message || `Importing ${file.name}`, progress.percent ?? null, progress.status)
      },
    })
    if (result.cancelled) {
      run.cancel(`Cancelled after importing ${result.succeeded.length} file${result.succeeded.length === 1 ? '' : 's'}.`)
      return
    }
    if (result.failed.length) {
      throw new Error(
        `Imported ${result.succeeded.length}; ${result.failed.length} failed: ${result.failed.map(item => `${item.file.name}: ${item.error.message}`).join('; ')}`,
      )
    }
    run.succeed(`Imported ${result.succeeded.length} file${result.succeeded.length === 1 ? '' : 's'}${result.skipped.length ? `; skipped ${result.skipped.length}` : ''}.`)
  }

  private async importArchive(run: OperationRun, label: string, kind: 'obsidian' | 'notion' | 'roam'): Promise<void> {
    const file = await this.chooseOne('.zip,application/zip')
    if (!file) {
      run.cancel()
      return
    }
    run.update(`Uploading ${file.name}…`, 5)
    const submit = await this.submitMultipart(
      `/graphs/${encodeURIComponent(this.graphId)}/imports/${kind}`,
      file,
      {},
      label,
    )
    const terminal = await this.waitForJob(run, submit, label)
    const result = terminal.result ?? nested(terminal.status, 'detail', 'result_inline', 'resultInline')
    const documents = finiteNumber(result.documentsCreated ?? result.documents_created)
    const wires = finiteNumber(result.wiresCreated ?? result.wires_created)
    run.succeed(`${label} complete: ${documents} document${documents === 1 ? '' : 's'}, ${wires} wire${wires === 1 ? '' : 's'}.`)
  }

  private async duplicateGraph(run: OperationRun): Promise<void> {
    const taken = await this.graphIds()
    const newGraphId = text(await this.promptValue('New graph ID', this.freeId(this.graphId, taken)))
    if (!newGraphId) {
      run.cancel()
      return
    }
    if (taken?.has(newGraphId)) throw new Outcome(t('A graph named {graph} already exists. Nothing was copied.', { graph: newGraphId }))
    const titleAnswer = await this.promptValue('New graph title (optional)', '')
    if (titleAnswer === null) {
      run.cancel()
      return
    }
    const newTitle = text(titleAnswer)
    run.update(`Duplicating ${this.graphId} as ${newGraphId}…`)
    const submit = asRecord(await this.json(
      `/graphs/${encodeURIComponent(this.graphId)}/duplicate`,
      'POST',
      { new_graph_id: newGraphId, ...(newTitle ? { new_title: newTitle } : {}) },
      'Duplicate graph',
    ))
    let terminal: JobResult
    try {
      terminal = await this.waitForJob(run, submit, 'Duplicate graph')
    } catch (error) {
      if (error instanceof JobFailure && NAME_TAKEN.test(error.message)) throw await this.nameTaken(newGraphId, 'copied', error.message)
      if (!(error instanceof LostTrack)) throw error
      if (error.how === 'forgotten') throw await this.whatIsThere(newGraphId, error.message, false)
      throw new Outcome(
        t('Lost track of the copy. It may still finish as {graph}. Look for it in your graphs before trying again.', { graph: newGraphId }),
        error.message, 'unknown',
      )
    }
    const result = terminal.result ?? nested(terminal.status, 'detail', 'result_inline', 'resultInline')
    const resultId = text(result.newGraphId ?? result.new_graph_id) || newGraphId
    run.succeed(`Duplicate complete: ${resultId}.`)
  }

  private async exportGraph(run: OperationRun): Promise<void> {
    const tooOld = (engine = ''): Outcome => new Outcome(
      t('This version of the Garden engine cannot make a graph archive, so nothing was downloaded. Export statements (TriG) still works.'),
      engine,
    )
    let response: Response
    try {
      response = await this.respond(`/graphs/${encodeURIComponent(this.graphId)}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: 'archive', include_artifacts: false }),
      }, 'Export graph')
    } catch (error) {
      if (!isRefusal(error)) throw error
      if (error.status === 400 && /format/i.test(error.message)) throw tooOld(error.message)
      throw new Outcome(error.status === 409
        ? t('Another archive of this graph is being made. Nothing was downloaded. Wait for it to finish, then export again.')
        : t('The engine refused to make this archive. Nothing was downloaded.'), error.message)
    }
    // An engine from before the archive does not know `format`: it passes over it and starts a TriG job.
    if (!/gzip/i.test(response.headers.get('content-type') ?? '')) throw tooOld()

    const archive = await response.blob()
    const manifest = await readGraphArchiveManifest(archive)
    const whole = await isWholeGzip(archive)
    if (!manifest || whole === false) throw new Outcome(t('The archive the engine made could not be read. Nothing was saved.'))
    const filename = safeGraphFilename(`${this.graphId}-${localDate(this.now())}`, 'tar.gz')
    this.saveValue(archive, filename)
    const told = tellLeftOut(manifest, 'export', await this.filedMemories(manifest))
    run.succeed(this.withCounts(this.downloadStarted(filename, archive), {
      documents: countOf(manifest.document_count),
      statements: countOf(manifest.rdf_triple_count),
      memories: countOf(nested(manifest, 'carried').memories),
    }), {
      losses: told.losses,
      notes: [whole === null ? t('This browser cannot check the file for damage.') : '', ...told.notes].filter(Boolean),
    })
  }

  /**
   * How many records of the graph's memory projection have a text that none of its memories has: the manifest counts the
   * statements of both together. `null` when the engine does not say.
   */
  private async filedMemories(manifest: JsonRecord): Promise<number | null> {
    if (!finiteNumber(nested(nested(nested(manifest, 'left_out'), 'reserved_graphs'), 'projection:memory').statements)) return 0
    try {
      const answer = asRecord(await this.request('/api/sparql/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
        body: JSON.stringify({
          graphId: this.graphId,
          query: `PREFIX mem: <http://mnemosyne.dev/memory#> PREFIX mnemo: <https://mnemosyne.local/ns#>
SELECT (COUNT(DISTINCT ?record) AS ?count) WHERE {
  GRAPH <${graphSubject(this.graphId)}:projection:memory> { ?record a mem:MemoryRecord ; mem:content ?text }
  FILTER NOT EXISTS { ?memory mnemo:content ?text ; a mnemo:Memory }
}`,
        }),
      }, 'Count the filed memories'))
      const row = asRecord(Array.isArray(answer.rows) ? answer.rows[0] : null)
      return countOf(/^"(\d+)"/.exec(text(row.count))?.[1])
    } catch {
      return null
    }
  }

  /** The page hands the file to the browser; whether it reached the disk, only the browser knows. */
  private downloadStarted(filename: string, file: Blob): string {
    return t('Download started: {filename} ({size}).', { filename, size: formatFileSize(file.size) })
  }

  /** `sentence`, then the counts that are known, on their own line. */
  private withCounts(sentence: string, counts: {
    readonly documents: number | null
    readonly statements?: number | null
    readonly memories: number | null
  }): string {
    const known = [
      counts.documents === null ? '' : t('Documents: {number}', { number: counts.documents }),
      counts.statements == null ? '' : t('Statements: {number}', { number: counts.statements }),
      counts.memories === null ? '' : t('Memories: {number}', { number: counts.memories }),
    ].filter(Boolean).join(' · ')
    return known ? `${sentence}\n${known}` : sentence
  }

  private async exportStatements(run: OperationRun): Promise<void> {
    const submit = asRecord(await this.json(
      `/graphs/${encodeURIComponent(this.graphId)}/export`,
      'POST',
      { include_artifacts: false },
      'Export statements',
    ))
    const terminal = await this.waitForJob(run, submit, 'Export statements')
    const result = terminal.result ?? nested(terminal.status, 'detail', 'result_inline', 'resultInline')
    const data = typeof result.data === 'string' ? result.data : ''
    if (!data) throw new Error('Export statements completed without RDF data')
    const mediaType = text(result.mediaType ?? result.media_type) || 'application/trig'
    const filename = safeGraphFilename(this.graphId, 'trig')
    const file = new Blob([data], { type: mediaType })
    this.saveValue(file, filename)
    run.succeed(this.withCounts(this.downloadStarted(filename, file), {
      documents: null,
      statements: countOf(result.quadCount, result.quad_count),
      memories: null,
    }))
  }

  /** The file is asked for before anything waits: a picker that is closed does not always say so. */
  private async chooseGraphArchive(): Promise<void> {
    if (this.graphBusy()) return
    const file = await this.chooseOne('.tar.gz,.tgz,application/gzip')
    if (!file) return
    while (this.graphBusy()) await this.sleep(Math.max(this.pollIntervalMs, 50))
    return this.perform('import-graph', 'Import graph archive', 'graph-ops', t('Importing {graph}…', { graph: file.name }),
      run => this.importGraph(run, file))
  }

  private freeId(graphId: string, taken: ReadonlySet<string> | null): string {
    return copyId(graphId, new Set([...taken ?? [], ...this.refusedIds]))
  }

  private async importGraph(run: OperationRun, file: File): Promise<void> {
    const taken = await this.graphIds()
    const newGraphId = text(await this.promptValue('Imported graph ID', this.freeId(graphIdFromFilename(file), taken)))
    if (!newGraphId) {
      run.cancel()
      return
    }
    // Known before anything is sent: a failure must never point the reader at a graph that was there before.
    if (taken?.has(newGraphId)) throw this.graphExists(newGraphId)
    const titleAnswer = await this.promptValue('Imported graph title (optional)', '')
    if (titleAnswer === null) {
      run.cancel()
      return
    }
    const newTitle = text(titleAnswer)
    run.update(t('Uploading {file} as {graph}…', { file: file.name, graph: newGraphId }))
    const manifest = await readGraphArchiveManifest(file)
    let submit: JsonRecord
    try {
      submit = await this.submitMultipart('/graphs/import', file, {
        new_graph_id: newGraphId,
        ...(newTitle ? { new_title: newTitle } : {}),
      }, 'Import graph archive')
    } catch (error) {
      if (isRefusal(error)) throw new Outcome(t('The engine refused this import. Nothing was imported.'), error.message)
      // The answer was lost, or was a server's error: the archive may have arrived.
      throw this.importLost(newGraphId, error)
    }
    const job: ImportUnderWay = {
      jobId: text(submit.job_id ?? submit.jobId), graph: newGraphId, fresh: taken !== null, since: this.now(),
      lacks: manifest ? tellLeftOut(manifest, 'import') : { losses: [], notes: [] },
    }
    if (job.jobId) this.rememberImport(job)
    await this.followImport(run, job)
  }

  private graphExists(graph: string, engine = ''): Outcome {
    return new Outcome(t('A graph named {graph} already exists. Nothing was imported.', { graph }), engine)
  }

  private importLost(graph: string, error: unknown): Outcome {
    return new Outcome(
      t('Lost track of the import. It may still finish as {graph}. Look for it in your graphs before trying again.', { graph }),
      error instanceof Error ? error.message : String(error), 'unknown',
    )
  }

  /** The engine says the id is taken. When no graph has it, a deleted one keeps it. */
  private async nameTaken(graph: string, done: 'imported' | 'copied', engine: string): Promise<Outcome> {
    this.refusedIds.add(graph)
    const graphs = await this.graphIds()
    if (!graphs) {
      return new Outcome(done === 'copied'
        ? t('The name {graph} is already taken. Nothing was copied. Choose another name.', { graph })
        : t('The name {graph} is already taken. Nothing was imported. Choose another name.', { graph }), engine)
    }
    if (graphs.has(graph)) {
      return done === 'copied'
        ? new Outcome(t('A graph named {graph} already exists. Nothing was copied.', { graph }), engine)
        : this.graphExists(graph, engine)
    }
    return new Outcome(done === 'copied'
      ? t('The name {graph} belonged to a graph that was deleted, and cannot be used again. Nothing was copied. Choose another name.', { graph })
      : t('The name {graph} belonged to a graph that was deleted, and cannot be used again. Nothing was imported. Choose another name.', { graph }), engine)
  }

  /** The engine will not say how it ended: say what there is. `runs`: it says of an import that it runs still. */
  private async whatIsThere(graph: string, engine: string, runs: boolean): Promise<Outcome> {
    const graphs = await this.graphIds()
    if (runs) {
      return new Outcome(!graphs
        ? t('The engine has not said how this import ended. Look for {graph} in your graphs before you import it a second time.', { graph })
        : graphs.has(graph)
          ? t('The engine has not said how this import ended. There is a graph named {graph}; it may still be filling. Check what is in it before you rely on it.', { graph })
          : t('The engine has not said how this import ended. There is no graph named {graph} yet. Look again before you import it a second time.', { graph }), engine, 'unknown')
    }
    return new Outcome(!graphs
      ? t('The engine can no longer say how this ended. Look for {graph} in your graphs.', { graph })
      : graphs.has(graph)
        ? t('The engine can no longer say how this ended. There is a graph named {graph}. Check what is in it before you rely on it.', { graph })
        : t('The engine can no longer say how this ended. There is no graph named {graph}.', { graph }), engine, 'unknown')
  }

  /** An import that the engine says failed. It makes the graph before it fills it, so look what is there. */
  private async importFailed({ graph, fresh }: ImportUnderWay, engine: string): Promise<Outcome> {
    if (NAME_TAKEN.test(engine)) return this.nameTaken(graph, 'imported', engine)
    const graphs = await this.graphIds()
    if (graphs && !graphs.has(graph)) return new Outcome(t('The import failed. Nothing was imported: there is no graph named {graph}.', { graph }), engine)
    return new Outcome(graphs && fresh
      ? t('The import failed. A graph named {graph} is in your list and may hold only part of the archive. Import again under another name.', { graph })
      : t('The import failed. There may be a graph named {graph} with only part of the archive. Import again under another name.', { graph }), engine)
  }

  private async followImport(run: OperationRun, job: ImportUnderWay): Promise<void> {
    const newGraphId = job.graph
    run.job = job
    let terminal: JobResult
    try {
      terminal = await this.waitForJob(run, { job_id: job.jobId }, 'Import graph archive', job)
    } catch (error) {
      if (error instanceof JobFailure) {
        run.ended = true
        throw await this.importFailed(job, error.message)
      }
      if (error instanceof LostTrack && error.how !== 'unheard') run.ended = true
      if (error instanceof LostTrack && (error.how === 'silent' || error.how === 'forgotten')) {
        throw await this.whatIsThere(newGraphId, error.message, error.how === 'silent')
      }
      throw this.importLost(newGraphId, error)
    }
    run.ended = true
    const result = terminal.result ?? nested(terminal.status, 'detail', 'result_inline', 'resultInline')
    const resultId = text(result.graphId ?? result.graph_id ?? result.newGraphId ?? result.new_graph_id) || newGraphId
    const memories = countOf(result.memories_restored, result.memoriesRestored)
    run.succeed(this.withCounts(t('Graph archive imported as {graph}.', { graph: resultId }), {
      // Its `rdf_triple_count` is everything in the new graph's store, projections too: not what was imported.
      documents: countOf(result.document_count, result.documentCount),
      memories,
    }), {
      losses: job.lacks.losses,
      notes: [
        memories ? t('{count} memories came from the file. Recall gives what its author wrote as this graph’s own.', { count: memories }) : '',
        ...job.lacks.notes,
      ].filter(Boolean),
      warnings: Array.isArray(result.warnings) ? result.warnings.map(text).filter(Boolean) : [],
      link: { label: t('Open {graph}', { graph: resultId }), href: gardenGraphHref({ graphId: resultId }) },
    })
  }

  private importKey(): string {
    return `shrubbery.organism.graph-import:${this.contract.auth.userId()}:${this.apiBase()}:${this.graphId}`
  }

  /** The imports whose end has not been on show, in the order they were sent. */
  private rememberedImports(): readonly ImportUnderWay[] {
    try {
      const jobs: unknown = JSON.parse(this.storage?.getItem(this.importKey()) ?? '[]')
      const sentences = (value: unknown): string[] => Array.isArray(value) ? value.map(text).filter(Boolean) : []
      return (Array.isArray(jobs) ? jobs.map(asRecord) : []).map(job => ({
        jobId: text(job.jobId),
        graph: text(job.graph),
        fresh: job.fresh === true,
        since: finiteNumber(job.since) || this.now(),
        lacks: { losses: sentences(nested(job, 'lacks').losses), notes: sentences(nested(job, 'lacks').notes) },
      })).filter(job => job.jobId && job.graph)
    } catch {
      return []
    }
  }

  private writeImports(jobs: readonly ImportUnderWay[]): void {
    try {
      if (jobs.length) this.storage?.setItem(this.importKey(), JSON.stringify(jobs))
      else this.storage?.removeItem(this.importKey())
    } catch {
      // A browser that keeps nothing loses the reports on a reload, and nothing else.
    }
  }

  private rememberImport(job: ImportUnderWay): void {
    this.writeImports([...this.rememberedImports(), job])
  }

  private forgetImport(jobId: string): void {
    this.writeImports(this.rememberedImports().filter(job => job.jobId !== jobId))
  }

  /** The imports this tab started before it was reloaded go on in the engine: take up their reports again. Nothing waits for them. */
  private resumeImports(): void {
    for (const job of this.rememberedImports()) {
      void this.perform('import-graph', 'Import graph archive', 'graph-ops', t('Importing {graph}…', { graph: job.graph }),
        run => this.followImport(run, job), false)
    }
  }

  async refreshHistory(emit = true): Promise<void> {
    this.historyStatus = 'loading'
    this.historyError = ''
    if (emit) this.emit()
    try {
      const payload = asRecord(await this.request(
        `/v1/time-travel/${encodeURIComponent(this.graphId)}/restore-points?limit=50`,
        { cache: 'no-store' },
        'Load graph history',
      ))
      const values = Array.isArray(payload.restorePoints)
        ? payload.restorePoints
        : Array.isArray(payload.restore_points) ? payload.restore_points : []
      this.restorePoints = Object.freeze(values.map(parseRestorePoint).filter((item): item is SettingsRestorePoint => Boolean(item)))
      this.historyStatus = 'ready'
      this.historyLoadedAt = this.now()
    } catch (error) {
      this.historyStatus = 'error'
      this.historyError = error instanceof Error ? error.message : String(error)
    }
    if (emit) this.emit()
  }

  async ensureHistoryLoaded(): Promise<void> {
    if (this.historyStatus === 'loading') return
    if (this.historyStatus === 'ready' && this.now() - this.historyLoadedAt < 10_000) return
    await this.refreshHistory(false)
  }

  private async createRestorePoint(run: OperationRun): Promise<void> {
    const label = await this.promptValue('Restore point label (optional)', '')
    if (label === null) {
      run.cancel()
      return
    }
    run.update('Capturing graph-wide restore point…', 10)
    const result = asRecord(await this.json(
      `/v1/time-travel/${encodeURIComponent(this.graphId)}/restore-points`,
      'POST',
      { trigger: 'manual', ...(text(label) ? { label: text(label) } : {}) },
      'Create restore point',
    ))
    const point = parseRestorePoint(result)
    await this.refreshHistory(false)
    const createdLabel = point?.label ?? (text(result.restorePointId ?? result.restore_point_id) || 'successfully')
    run.succeed(`Created restore point ${createdLabel}.`)
  }

  private async restorePoint(run: OperationRun, restorePointId: string): Promise<void> {
    const point = this.restorePoints.find(item => item.restorePointId === restorePointId)
    const confirmed = await this.confirmValue({
      title: 'Restore graph',
      message: `Restore ${this.graphId} to ${point?.label ?? restorePointId} (${formatTimestamp(point?.timestamp ?? '')})? Gardend will capture a pre-restore backup first.`,
      confirmLabel: 'Restore graph',
    })
    if (!confirmed) {
      run.cancel()
      return
    }
    run.update(`Starting restore to ${point?.label ?? restorePointId}…`, 5)
    const started = asRecord(await this.json(
      `/v1/time-travel/${encodeURIComponent(this.graphId)}/restores`,
      'POST',
      { restorePointId, dryRun: false },
      'Restore graph',
    ))
    const operationId = text(started.operationId ?? started.operation_id)
    if (!operationId) throw new Error('Restore graph did not return an operationId')
    const startedAt = this.now()
    while (true) {
      if (this.now() - startedAt > this.jobTimeoutMs) throw new Error('Restore graph timed out')
      const status = asRecord(await this.poll(
        `/v1/time-travel/${encodeURIComponent(this.graphId)}/restores/${encodeURIComponent(operationId)}`,
        'Read restore status',
      ))
      const state = text(status.state).toLowerCase()
      const progress = typeof status.percent === 'number' ? status.percent : null
      run.update(text(status.message) || `Restore: ${state}`, progress)
      if (state === 'failed' || state === 'rolled_back') {
        throw new Error(errorText(status.error ?? status.detail, `Restore ${state}`))
      }
      if (state === 'succeeded') break
      await this.sleep(this.pollIntervalMs)
    }
    await this.refreshHistory(false)
    const restoredLabel = point?.label && point.label !== restorePointId
      ? `${point.label} (${restorePointId})`
      : restorePointId
    run.succeed(`Restored ${this.graphId} to ${restoredLabel}.`)
  }

  async action({ actionId }: MnSettingsActionDetail): Promise<void> {
    if (this.runtimeMode === 'hosted' && NOT_HOSTED.has(actionId)) return
    switch (actionId) {
      case 'import-files':
        return this.perform(actionId, 'Import files', 'imports', 'Waiting for files…', run => this.importFiles(run))
      case 'import-obsidian':
      case 'import-notion':
      case 'import-roam': {
        const [kind, label] = actionId === 'import-obsidian'
          ? ['obsidian', 'Import Obsidian vault'] as const
          : actionId === 'import-notion' ? ['notion', 'Import Notion archive'] as const : ['roam', 'Import Roam archive'] as const
        return this.perform(actionId, label, 'imports', 'Waiting for a ZIP archive…', run => this.importArchive(run, label, kind))
      }
      case 'duplicate-graph':
        return this.perform(actionId, 'Duplicate graph', 'graph-ops', 'Waiting for a new graph ID…', run => this.duplicateGraph(run))
      case 'export-graph':
        return this.perform(actionId, 'Export graph', 'graph-ops', t('Making an archive of {graph}…', { graph: this.graphId }),
          run => this.exportGraph(run))
      case 'export-graph-statements':
        return this.perform(actionId, 'Export statements (TriG)', 'graph-ops', `Exporting ${this.graphId} as TriG…`,
          run => this.exportStatements(run))
      case 'import-graph':
        return this.chooseGraphArchive()
      case 'refresh-history':
        return this.perform(actionId, 'Refresh graph history', 'history', 'Loading restore points…', async run => {
          await this.refreshHistory(false)
          if (this.historyStatus === 'error') throw new Error(this.historyError)
          run.succeed(`Loaded ${this.restorePoints.length} restore point${this.restorePoints.length === 1 ? '' : 's'}.`)
        })
      case 'create-restore-point':
        return this.perform(actionId, 'Create restore point', 'history', 'Waiting for an optional label…', run => this.createRestorePoint(run))
      default:
        if (!actionId.startsWith('restore-point:')) throw new Error(`Unsupported gardend Settings action: ${actionId}`)
        return this.perform(actionId, 'Restore graph', 'history', 'Waiting for confirmation…',
          run => this.restorePoint(run, actionId.slice('restore-point:'.length)))
    }
  }

  decorateSections(sections: readonly MnSettingsSection[]): readonly MnSettingsSection[] {
    const state = this.snapshot()
    const hosted = this.runtimeMode === 'hosted'
    const jobsOf = (sectionId: string): MnSettingsJob[] => [
      ...operationJob(this.runs.get(sectionId)?.said ?? null),
      ...sectionId === 'graph-ops' ? this.earlier.flatMap(run => operationJob(run.said)) : [],
    ]
    return sections.map(section => {
      if (section.id === 'graph-ops') {
        const busy = this.graphBusy()
        const absent = (id: string): boolean => hosted && NOT_HOSTED.has(id)
        const actions = (section.actions ?? []).map(action => ({
          ...action,
          disabled: GRAPH_ACTIONS.has(action.id) ? busy || absent(action.id) : action.disabled,
          description: absent(action.id)
            ? t('Not available in hosted Sophia yet.')
            : GRAPH_ACTIONS.has(action.id) ? actionDescription(action.id, hosted) : action.description,
          ...(action.id === 'export-graph' ? {
            secondary: {
              id: 'export-graph-statements',
              label: t('Export statements (TriG)'),
              description: actionDescription('export-graph-statements'),
              disabled: busy,
            },
          } : {}),
        }))
        return {
          ...section,
          actions,
          metrics: [{ id: 'current-graph', label: 'Working on', value: this.graphId }, ...(section.metrics ?? [])],
          jobs: jobsOf(section.id),
        }
      }
      if (section.id === 'imports') {
        return {
          ...section,
          actions: (section.actions ?? []).map(action => ({
            ...action,
            disabled: action.id === 'import-files' || ARCHIVE_ACTIONS.has(action.id) ? false : action.disabled,
            description: actionDescription(action.id) || action.description,
          })),
          jobs: jobsOf(section.id),
          notes: [
            'An import is reported as done only once it has finished.',
            ...(section.notes ?? []),
          ],
        }
      }
      if (section.id === 'history') {
        const points = state.restorePoints.slice(0, 10)
        const restoreActions = points.map(point => ({
          id: `restore-point:${point.restorePointId}`,
          label: `Restore “${point.label}”`,
          description: `${formatTimestamp(point.timestamp)} · ${point.documentCount} document${point.documentCount === 1 ? '' : 's'} · ${point.trigger}`,
          variant: 'danger' as const,
        }))
        const latest = state.restorePoints.find(point => point.isLatest) ?? state.restorePoints[0]
        return {
          ...section,
          metrics: [
            { id: 'restore-count', label: 'Restore points', value: String(state.restorePoints.length), tone: state.historyStatus === 'error' ? 'danger' : 'neutral' },
            { id: 'latest-restore', label: 'Latest', value: latest ? formatTimestamp(latest.timestamp) : 'None' },
          ],
          actions: [
            ...(section.actions ?? []).map(action => action.id === 'open-history'
              ? {
                  ...action,
                  disabled: !this.documentId,
                  description: this.documentId
                    ? 'Open snapshot history for the active document.'
                    : 'Unavailable: open a document before requesting document history.',
                }
              : action),
            { id: 'refresh-history', label: 'Refresh graph history', description: actionDescription('refresh-history') },
            { id: 'create-restore-point', label: 'Create restore point', description: actionDescription('create-restore-point') },
            ...restoreActions,
          ],
          jobs: jobsOf(section.id),
          notes: [
            ...(state.historyStatus === 'error' ? [`History read failed: ${state.historyError}`] : []),
            ...(state.restorePoints.length > points.length ? [`Showing the newest ${points.length} of ${state.restorePoints.length} restore points.`] : []),
            'A graph restore is destructive, requires confirmation, and gardend captures a pre-restore backup before applying it.',
          ],
        }
      }
      if (section.id === 'billing') {
        return {
          ...section,
          actions: (section.actions ?? []).map(action => ({
            ...action,
            disabled: true,
            description: disabledDescription(action.id, this.runtimeMode),
          })),
        }
      }
      if (section.id === 'usage' || section.id === 'privacy') {
        return {
          ...section,
          actions: (section.actions ?? []).map(action => action.disabled
            ? { ...action, description: disabledDescription(action.id, this.runtimeMode) }
            : action),
        }
      }
      return section
    })
  }
}
