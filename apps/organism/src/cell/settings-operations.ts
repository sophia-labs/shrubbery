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
import { cellAuthHeaders } from './cell-auth-headers.js'
import { formatFileSize } from './files-policy.js'
import { gardenGraphHref } from './garden-home-route.js'
import { readGraphArchiveManifest } from './graph-archive-manifest.js'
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
  /** What the reader must know of a finished operation, one sentence or two each. */
  readonly notes?: readonly string[]
  /** The engine's own warnings, as it gave them. */
  readonly warnings?: readonly string[]
  /** What the engine said, word for word, where `detail` says it for the reader. */
  readonly engine?: string
  /** Where the reader can go from here. */
  readonly link?: { readonly label: string; readonly href: string }
}

type Told = Pick<SettingsOperationProgress, 'notes' | 'warnings' | 'link'>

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

/** How a job ended is not known. `settled`: asking again will not tell. */
class LostTrack extends Error {
  constructor(message: string, readonly settled = false) {
    super(message)
  }
}

/** gardend stops waiting for a job, records it as failed, and leaves its work in the queue to be done. */
const STILL_QUEUED = /remains durably queued/i

/** A read of a job's state is tried this many times more before the job is given up as lost. */
const POLL_RETRIES = 5
const POLL_TIMEOUT_MS = 30_000

/** Locks, and the search index the engine makes again: every graph has them, and nobody loses them. */
const WORKING_FILES = ['.graph-record-lock', '.history-locks', 'LOCK', 'indexes']

/** The graphs that hold what an agent made for itself. An archive takes none of them. */
const AGENT_GRAPHS = [
  'projection:memory:agent', 'projection:salience', 'projection:song', 'projection:session', 'projection:agent-world',
]

interface ImportUnderWay {
  readonly jobId: string
  readonly graph: string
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
      ? t('Downloads this graph’s documents, statements and current memories as one archive (.tar.gz). Left out: attached files and images, version history and restore points, the contents of the Trash, archived memories, and agents’ own memories and sessions.')
      : t('Downloads this graph’s documents, statements and current memories as one archive (.tar.gz) that Import graph can read. Left out: attached files and images, version history and restore points, the contents of the Trash, archived memories, and agents’ own memories and sessions.')
    case 'export-graph-statements': return t('Statements only, as a TriG file for other tools. It includes the engine’s own projections, so it counts more statements than the archive.')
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
 * One operation and what is said of it. Its section shows the last one started there: what an earlier one still has to
 * say is said to nobody, and never on another's report.
 */
class OperationRun {
  said: SettingsOperationProgress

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
  private latest: OperationRun | null = null
  private restorePoints: readonly SettingsRestorePoint[] = Object.freeze([])
  private historyStatus: GardendSettingsOperationsSnapshot['historyStatus'] = 'idle'
  private historyError = ''
  private historyLoadedAt = 0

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
    this.resumeImport()
  }

  private transferService(): Pick<GardendDocumentTransferService, 'uploadFiles'> {
    return this.options.transfer ?? new GardendDocumentTransferService(this.contract, {
      ...this.options.transferOptions,
      fetch: this.options.transferOptions?.fetch ?? this.fetchImpl,
    })
  }

  /** Settings is opened again on this graph: the reports stay, the connection and the open document are today's. */
  revisit(contract: Pick<ShrubberyContract, 'auth' | 'runtime' | 'ui'>, documentId: string | null): void {
    this.documentId = documentId
    if (contract === this.contract) return
    this.contract = contract
    this.transfer = this.transferService()
  }

  subscribe(callback: () => void): () => void {
    this.subscribers.add(callback)
    return () => this.subscribers.delete(callback)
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
  ): Promise<void> {
    if (sectionId === 'graph-ops' && this.graphBusy()) return
    const run = new OperationRun({ id, label, sectionId, detail }, changed => {
      if (this.runs.get(changed.said.sectionId) === changed) this.emit()
    })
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
    return this.runs.get('graph-ops')?.active ?? false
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

  /** Read how a job stands. A read that fails says nothing of the job, so it is tried again, later each time. */
  private async poll(path: string, label: string): Promise<unknown> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.request(path, { cache: 'no-store', signal: AbortSignal.timeout(POLL_TIMEOUT_MS) }, label)
      } catch (error) {
        if (attempt >= POLL_RETRIES) throw new LostTrack(error instanceof Error ? error.message : String(error))
        await this.sleep(this.pollIntervalMs * 2 ** attempt)
      }
    }
  }

  private async waitForJob(run: OperationRun, submit: JsonRecord, label: string): Promise<JobResult> {
    const jobId = text(submit.job_id ?? submit.jobId)
    if (!jobId) throw new LostTrack(`${label} did not return a job_id`, true)
    const startedAt = this.now()
    while (true) {
      if (this.now() - startedAt > this.jobTimeoutMs) throw new LostTrack(`${label} timed out`)
      const status = asRecord(await this.poll(`/graphs/jobs/${encodeURIComponent(jobId)}`, `Read ${label} status`))
      const phase = text(status.status).toLowerCase()
      const progress = nested(status, 'progress')
      const percent = typeof progress.percent === 'number' ? progress.percent : null
      const message = text(progress.message) || `${label}: ${phase || 'running'}`
      if (phase === 'failed' || phase === 'cancelled') {
        const reason = errorText(status.error ?? status.detail, `${label} ${phase}`)
        throw STILL_QUEUED.test(reason) ? new LostTrack(reason, true) : new JobFailure(reason)
      }
      run.update(message, percent, phase === 'queued' ? 'queued' : 'running')
      if (phase === 'succeeded') {
        const resultPayload = await this.poll(`/graphs/jobs/${encodeURIComponent(jobId)}/result`, `Read ${label} result`)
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
    const suggested = `${this.graphId}-copy`
    const newGraphId = text(await this.promptValue('New graph ID', suggested))
    if (!newGraphId) {
      run.cancel()
      return
    }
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
      if (!(error instanceof LostTrack)) throw error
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
    if (!manifest) throw new Outcome(t('The archive the engine made could not be read. Nothing was saved.'))
    const filename = safeGraphFilename(`${this.graphId}-${localDate(this.now())}`, 'tar.gz')
    this.saveValue(archive, filename)
    const memories = countOf(nested(manifest, 'carried').memories)
    run.succeed(this.withCounts(this.downloadStarted(filename, archive), {
      documents: countOf(manifest.document_count),
      statements: countOf(manifest.rdf_triple_count),
      memories,
    }), { notes: this.leftOut(nested(manifest, 'left_out'), memories) })
  }

  /** The page hands the file to the browser; whether it reached the disk, only the browser knows. */
  private downloadStarted(filename: string, file: Blob): string {
    return t('Download started: {filename} ({size}).', { filename, size: formatFileSize(file.size) })
  }

  /** What an archive does not hold of its graph, a sentence for each kind there is any of. */
  private leftOut(leftOut: JsonRecord, memories: number | null): readonly string[] {
    const some = (value: unknown, say: (count: number) => string): string => {
      const count = finiteNumber(value)
      return count > 0 ? say(count) : ''
    }
    const reserved = Object.entries(nested(leftOut, 'reserved_graphs'))
      .map(([name, graph]) => ({ own: AGENT_GRAPHS.includes(name), count: finiteNumber(asRecord(graph).statements) }))
    const statements = (own: boolean): number => reserved
      .reduce((sum, graph) => graph.own === own ? sum + graph.count : sum, 0)
    return [
      some(nested(leftOut, 'documents_without_ydoc').count, count => t('Left out of the archive: {count} documents whose text is kept only in their record, not as an editable page. Lists of archived memories are kept this way. They are still in this graph.', { count })),
      some(finiteNumber(leftOut.attached_files) + finiteNumber(leftOut.images), count => t('Left out of the archive: {count} attached files and images. They are still in this graph.', { count })),
      some(leftOut.trashed_documents, () => t('Titles of documents in the Trash are in the archive; their contents are not.')),
      memories ? t('Memories keep their text, not their sources, kind or tags.') : '',
      some(nested(leftOut, 'memory_archives').memories, count => t('{count} archived memories are not in the archive.', { count })),
      some(leftOut.memories_without_statements, count => t('{count} memories have no statements and are not in the archive.', { count })),
      leftOut.restore_points === null
        ? t('Restore points are not in the archive; the engine could not count them.')
        : some(leftOut.restore_points, count => t('{count} restore points are not in the archive.', { count })),
      some(nested(leftOut, 'document_history').documents, count => t('The version history of {count} documents is not in the archive.', { count })),
      some(statements(true), count => t('{count} statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.', { count })),
      some(statements(false), count => t('{count} statements the engine keeps for itself, its projections among them, are not in the archive.', { count })),
      some(Array.isArray(leftOut.other_graph_files) ? leftOut.other_graph_files.filter(name => !WORKING_FILES.includes(String(name))).length : 0, count => t('{count} other files the engine keeps for this graph are not in the archive.', { count })),
    ].filter(Boolean)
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

  private async importGraph(run: OperationRun): Promise<void> {
    const file = await this.chooseOne('.tar.gz,.tgz,application/gzip')
    if (!file) {
      run.cancel()
      return
    }
    const taken = await this.graphIds()
    const newGraphId = text(await this.promptValue('Imported graph ID', copyId(graphIdFromFilename(file), taken)))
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
    const jobId = text(submit.job_id ?? submit.jobId)
    if (jobId) this.rememberImport({ jobId, graph: newGraphId })
    await this.followImport(run, submit, newGraphId)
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

  /** An import that the engine says failed. It makes the graph before it fills it, so look what is there. */
  private async importFailed(graph: string, engine: string): Promise<Outcome> {
    if (/\bgraph\b.*already exists/i.test(engine)) return this.graphExists(graph, engine)
    const graphs = await this.graphIds()
    if (!graphs) return new Outcome(t('The import failed. A graph named {graph} may be in your list with only part of the archive. Delete it before importing again.', { graph }), engine)
    return new Outcome(graphs.has(graph)
      ? t('The import failed. A graph named {graph} is in your list with only part of the archive. Delete it before importing again.', { graph })
      : t('The import failed. Nothing was imported: there is no graph named {graph}.', { graph }), engine)
  }

  private async followImport(run: OperationRun, submit: JsonRecord, newGraphId: string): Promise<void> {
    let terminal: JobResult
    try {
      terminal = await this.waitForJob(run, submit, 'Import graph archive')
    } catch (error) {
      if (error instanceof JobFailure) {
        this.rememberImport(null)
        throw await this.importFailed(newGraphId, error.message)
      }
      if (error instanceof LostTrack && error.settled) this.rememberImport(null)
      throw this.importLost(newGraphId, error)
    }
    this.rememberImport(null)
    const result = terminal.result ?? nested(terminal.status, 'detail', 'result_inline', 'resultInline')
    const resultId = text(result.graphId ?? result.graph_id ?? result.newGraphId ?? result.new_graph_id) || newGraphId
    const memories = countOf(result.memories_restored, result.memoriesRestored)
    run.succeed(this.withCounts(t('Graph archive imported as {graph}.', { graph: resultId }), {
      // Its `rdf_triple_count` is everything in the new graph's store, projections too: not what was imported.
      documents: countOf(result.document_count, result.documentCount),
      memories,
    }), {
      notes: memories ? [t('{count} memories came from the file. Recall gives what its author wrote as this graph’s own.', { count: memories })] : [],
      warnings: Array.isArray(result.warnings) ? result.warnings.map(text).filter(Boolean) : [],
      link: { label: t('Open {graph}', { graph: resultId }), href: gardenGraphHref({ graphId: resultId }) },
    })
  }

  private importKey(): string {
    return `shrubbery.organism.graph-import:${this.contract.auth.userId()}:${this.apiBase()}:${this.graphId}`
  }

  private rememberImport(job: ImportUnderWay | null): void {
    try {
      if (job) this.storage?.setItem(this.importKey(), JSON.stringify(job))
      else this.storage?.removeItem(this.importKey())
    } catch {
      // A browser that keeps nothing loses the report on a reload, and nothing else.
    }
  }

  /** An import this tab started before it was reloaded goes on in the engine: take up its report again. */
  private resumeImport(): void {
    let job: JsonRecord
    try {
      job = asRecord(JSON.parse(this.storage?.getItem(this.importKey()) ?? 'null'))
    } catch {
      return
    }
    const [jobId, graph] = [text(job.jobId), text(job.graph)]
    if (!jobId || !graph) return
    void this.perform('import-graph', 'Import graph archive', 'graph-ops', t('Importing {graph}…', { graph }),
      run => this.followImport(run, { job_id: jobId }, graph))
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
        return this.perform(actionId, 'Import graph archive', 'graph-ops', t('Waiting for a graph archive…'), run => this.importGraph(run))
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
    const jobsOf = (sectionId: string): MnSettingsJob[] => operationJob(this.runs.get(sectionId)?.said ?? null)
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
