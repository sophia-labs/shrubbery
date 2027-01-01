/**
 * Shell-owned runtime for the invisible source-aware store behind Surfaces.
 *
 * The durable protocol and mirror state machine live in @shrubbery/source.
 * This module supplies the deployment-specific pieces: authenticated MCP,
 * IndexedDB, a real local Oxigraph read engine, document-cache promotion, and
 * a RestClient that can continue read behavior after a cold network loss.
 */

import * as Oxigraph from 'oxigraph'
import { prepareOxigraph } from './prepare-oxigraph.js'
import type { Quad, Term } from 'oxigraph'
import * as Y from 'yjs'
import type { AuthProvider, RestClient } from '@shrubbery/nucleus'
import {
  inferQueryBlockQueryKind,
  makeQueryBlockService,
  type QueryBlockService,
} from '@shrubbery/runtime'
import {
  McpSourceSyncTransport,
  OfflineSemanticSearchIndex,
  GraphLifecycleManager,
  MemoryGraphLifecycleStorage,
  MemorySourceMirrorStorage,
  SourceMirrorManager,
  createProvisionalSourceBundle,
  buildResolveCurrentOperation,
  documentIdOf,
  type SourceBundle,
  type SourceOperation,
  type SourceOutboxRecord,
  type SourceAuthority,
  type SourceMirrorState,
  type SourceSyncToolCaller,
  type OfflineSemanticSearchHit,
  type GraphLifecycleTransport,
  type GraphLifecycleStorage,
  type SourceMirrorStorage,
  type ResolveCurrentIntent,
  sourceOperationsForToolMutation,
  sourceMirrorKey,
  retryable,
  PERMANENT_CODES,
  type SourceFaultCode,
} from '@shrubbery/source'
import {
  type DocumentActivationManager,
  type DocumentRemoteSnapshot,
} from './document-activation.js'
import { IndexedDbSourceMirrorStorage } from './source-mirror-indexeddb.js'
import {
  applyOfflineWorkspaceOverlay,
  offlineWorkspaceOverlay,
  offlineWorkspaceOverlayKey,
} from './offline-workspace-overlay.js'
import { randomUUID } from '@shrubbery/nucleus/web-crypto'

/**
 * What this page knows about its complete local copy of a graph, against the authority (the cell):
 *
 * - `unverified`: read from this browser's storage; no pull has landed in this page's life. It is some earlier
 *   session's copy, of unknown age.
 * - `current`: a pull landed, and the authority has announced no change since that pull began.
 * - `behind`: the authority announced a change (`authorityChanged`, `followAuthority`) and the pull that
 *   follows it has not landed.
 * - `refused`: the authority refused the latest complete pull for good (`refusesCompleteCopy`: above all, the
 *   graph is past `source_pull`'s capacity). The copy is frozen at its last epoch, and stays so until a pull
 *   succeeds.
 *
 * Only a `current` copy answers a read while the cell can (`cellAnswers` has the two short exceptions that keep
 * a person's own change on screen). Any other is the fallback for when it cannot (a cold network loss), which
 * is what the copy is for. Until 2026-12-09 any complete copy answered, however old:
 * a refused graph's tree stayed at its last pull, and every reload showed the cell's tree for a moment (the
 * first read ran before the copy opened) and then the copy's (`plans/2026-12-09-sidebar-truth`).
 */
export type LocalCopyStanding = 'unverified' | 'current' | 'behind' | 'refused'

/** A pull refusal no retry can cure (PERMANENT_CODES; above all `source_bundle_too_large`). */
export function refusesCompleteCopy(code: SourceFaultCode | null | undefined): boolean {
  return code != null && PERMANENT_CODES.includes(code)
}

/** How long this page's own applied intent keeps reads on the copy while the pull that witnesses it is awaited. */
export const OWN_INTENT_WITNESS_WAIT_MS = 30_000
/** After the cell failed to answer a read: how long reads go straight to the local copy. */
export const CELL_UNREACHABLE_HOLD_MS = 5000
/** Quiet time after an announced change before the copy is pulled again, and the longest a steady stream waits. */
export const AUTHORITY_FOLLOW_SETTLE_MS = 1500
export const AUTHORITY_FOLLOW_MAX_WAIT_MS = 15_000

interface MirrorEntry {
  readonly userId: string
  readonly graphId: string
  readonly manager: SourceMirrorManager
  opened: Promise<void> | null
  syncing: Promise<void> | null
  /** Work was queued while `syncing` was under way, after its flush: run one more pass before it settles. */
  syncAgain: boolean
  /** A pull that begins after the authority's latest announcement (followAuthority), while one is waiting. */
  followUp: Promise<void> | null
  /** See LocalCopyStanding. */
  standing: LocalCopyStanding
  /** Counts the authority's announced changes; a pull that began before the latest one does not make the copy current. */
  announced: number
  /** Counts the pulls the authority refused for good: each one ends a followed burst of changes on a refused graph. */
  refusals: number
  /** The cell did not answer a read: until this time (epoch ms) reads use the copy without asking. */
  cellUnreachableUntil: number
  /** The pull that follows a burst of announced changes (authorityChanged), while it waits for quiet. */
  followTimer: ReturnType<typeof setTimeout> | null
  followFirstAt: number | null
}

interface SurfaceServiceEntry {
  readonly identity: string
  readonly service: QueryBlockService
}

export interface SourceMirrorRuntimeOptions {
  readonly liveRest: RestClient
  readonly caller: SourceSyncToolCaller
  readonly auth: AuthProvider
  readonly documentActivation: DocumentActivationManager
  readonly storage?: SourceMirrorStorage & GraphLifecycleStorage
  readonly graphLifecycleTransport?: GraphLifecycleTransport
  /**
   * The local key a graph is filed under (`localGraphKey`): the bare id for the account's own graphs (the
   * default), owner-qualified in the runtime of another account's graphs. Storage and read identities use it;
   * the authority is always asked for the real id.
   */
  readonly graphKey?: (graphId: string) => string
  readonly authority?: (graphId: string) => SourceAuthority | undefined
}

/** Local copies kept in memory: the store of a page without IndexedDB, and of tests that need one across two pages. */
export class MemorySourceRuntimeStorage implements SourceMirrorStorage, GraphLifecycleStorage {
  private readonly mirror = new MemorySourceMirrorStorage()
  private readonly lifecycle = new MemoryGraphLifecycleStorage()

  readMirror: SourceMirrorStorage['readMirror'] = key => this.mirror.readMirror(key)
  commitMirror: SourceMirrorStorage['commitMirror'] = record => this.mirror.commitMirror(record)
  putOutbox: SourceMirrorStorage['putOutbox'] = record => this.mirror.putOutbox(record)
  listOutbox: SourceMirrorStorage['listOutbox'] = key => this.mirror.listOutbox(key)
  putGraphLifecycleIntent: GraphLifecycleStorage['putGraphLifecycleIntent'] =
    intent => this.lifecycle.putGraphLifecycleIntent(intent)
  listGraphLifecycleIntents: GraphLifecycleStorage['listGraphLifecycleIntents'] =
    userId => this.lifecycle.listGraphLifecycleIntents(userId)
  deleteGraphLifecycleIntent = (key: string): Promise<void> => this.lifecycle.deleteGraphLifecycleIntent(key)
  discardMirror = (key: string): Promise<void> => this.mirror.discardMirror(key)
}

function decodeBase64(value: string): Uint8Array {
  const binary = globalThis.atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function encodeBase64(value: Uint8Array): string {
  let binary = ''
  for (const byte of value) binary += String.fromCharCode(byte)
  return globalThis.btoa(binary)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The resident `resolveCurrent`-candidate operation ids for one conflict,
 * read off the untyped wire `bundle.conflicts` the same defensive way
 * `contested-surface.ts`'s `objectKeyForConflict` and `source-object-
 * runtime.ts`'s `contestFromWire` already do (master §3 Slice 6). Kept
 * local rather than shared: each of those three call sites narrows exactly
 * the one or two fields it needs off the SAME untyped shape, matching this
 * codebase's own established pattern for this wire boundary (Ask A's typed
 * client-side `SourceConflict`/`SourceConflictCandidate` faces live in
 * `@shrubbery/runtime`'s `source-object-service.ts`, not `@shrubbery/source`
 * — D-4 — so importing them here would be a layering violation, not a
 * simplification).
 */
function knownCandidateOperationIdsFor(
  bundle: SourceBundle | undefined,
  conflictId: string,
): readonly string[] {
  if (!bundle) return []
  for (const candidate of bundle.conflicts) {
    if (!isRecord(candidate) || candidate.conflictId !== conflictId) continue
    const candidates = candidate.candidates
    if (!Array.isArray(candidates)) return []
    return candidates
      .filter(isRecord)
      .map(entry => entry.operationId)
      .filter((value): value is string => typeof value === 'string')
  }
  return []
}

class MirrorQueryEngine {
  private readonly stores = new Map<
    string,
    { readonly identity: string; readonly store: InstanceType<typeof Oxigraph.Store> }
  >()

  async query(
    bundle: SourceBundle,
    outbox: ReturnType<SourceMirrorManager['outboxRecords']>,
    sparql: string,
  ): Promise<unknown> {
    await prepareOxigraph()
    const overlay = offlineWorkspaceOverlay(bundle, outbox)
    const identity = `${bundle.epoch}\u001f${overlay.key}`
    let resident = this.stores.get(bundle.graphId)
    if (!resident || resident.identity !== identity) {
      const store = new Oxigraph.Store()
      store.load(bundle.projectionSnapshot.data, { format: 'application/n-quads' })
      applyOfflineWorkspaceOverlay(store, bundle.graphId, overlay)
      resident = { identity, store }
      this.stores.set(bundle.graphId, resident)
    }
    const kind = inferQueryBlockQueryKind(sparql)
    const result = resident.store.query(sparql)
    if (kind === 'ask') {
      if (typeof result !== 'boolean') {
        throw new Error('SourceMirror: ASK did not return a boolean')
      }
      return {
        resultType: 'boolean',
        variables: [],
        rows: [],
        boolean: result,
        graph: null,
        quadCount: resident.store.size,
      }
    }
    if (kind === 'select') {
      if (!Array.isArray(result) || result.some(row => !(row instanceof Map))) {
        throw new Error('SourceMirror: SELECT did not return solution mappings')
      }
      const solutions = result as Array<Map<string, Term>>
      const variables: string[] = []
      const rows = solutions.map(solution => {
        const row: Record<string, string> = {}
        for (const [variable, term] of solution) {
          if (!variables.includes(variable)) variables.push(variable)
          // RDF/JS Oxigraph term Display is the same boundary representation
          // emitted by Garden's Rust Oxigraph service: <iri>, _:blank, or a
          // quoted literal with optional language/datatype.
          row[variable] = term.toString()
        }
        return row
      })
      return {
        resultType: 'solutions',
        variables,
        rows,
        boolean: null,
        graph: null,
        quadCount: resident.store.size,
      }
    }
    if (!Array.isArray(result) || result.some(value => value instanceof Map)) {
      throw new Error(`SourceMirror: ${kind.toUpperCase()} did not return graph quads`)
    }
    const graph = (result as Quad[]).map(quad => `${quad.toString()} .\n`).join('')
    return {
      resultType: 'graph',
      variables: [],
      rows: [],
      boolean: null,
      graph,
      quadCount: resident.store.size,
      // QueryBlockService historically consumes `data`; retain it alongside
      // the exact Garden graph field so offline and online callers agree.
      data: graph,
      mediaType: 'application/n-quads',
    }
  }

  retire(graphId: string): void {
    this.stores.delete(graphId)
  }
}

/**
 * One registry per contract/auth lifetime. It starts from a committed mirror
 * synchronously with session activation, then performs flush→pull in the
 * background. Every successful epoch change creates a new Surface query
 * service identity, which is the runtime's retained-derived invalidation
 * boundary.
 */
export class SourceMirrorRuntime {
  readonly rest: RestClient
  /** On-demand passage searches can see room edits that never invalidate the workspace copy. */
  readonly passages: Pick<RestClient, 'query'>
  private readonly storage: SourceMirrorStorage & GraphLifecycleStorage
  private readonly transport: McpSourceSyncTransport
  private readonly entries = new Map<string, MirrorEntry>()
  private readonly queryEngine = new MirrorQueryEngine()
  private readonly semanticIndexes = new Map<
    string,
    { readonly epoch: string; readonly index: OfflineSemanticSearchIndex }
  >()
  private readonly lifecycleManagers = new Map<string, GraphLifecycleManager>()
  private readonly observers = new Set<(graphId: string, state: SourceMirrorState) => void>()
  private readonly surfaceServices = new Map<string, SurfaceServiceEntry>()
  private readonly syncRetryTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly syncRetryAttempts = new Map<string, number>()

  constructor(private readonly options: SourceMirrorRuntimeOptions) {
    this.storage = options.storage ?? (
      globalThis.indexedDB
        ? new IndexedDbSourceMirrorStorage(globalThis.indexedDB)
        : new MemorySourceRuntimeStorage()
    )
    this.transport = new McpSourceSyncTransport(options.caller)
    // Surface Activation warms the local query engine while the app shell is
    // available. A later graph partition must not discover an unfetched WASM
    // dependency at the moment the user first needs an offline projection.
    void prepareOxigraph().catch(() => {
      // The next local query can retry a failed download;
      // construction remains non-blocking so live transport can still boot.
    })
    const queryProjection = async (graphId: string, sparql: string, preferLive: boolean) => {
      const resident = this.usableBundle(graphId)
      if (!resident) return options.liveRest.query(graphId, sparql)
      const entry = this.entry(graphId)
      if (this.cellAnswers(entry, resident, preferLive)) {
        // Even a current copy can predate a Yjs body edit. Ask the cell only when it can answer.
        // The copy is kept for when the cell cannot, as graphs() keeps its last listing.
        try {
          return await options.liveRest.query(graphId, sparql)
        } catch {
          entry.cellUnreachableUntil = Date.now() + CELL_UNREACHABLE_HOLD_MS
        }
      }
      // Read again: the await above may have seen a new epoch land, or the graph fenced.
      const bundle = this.usableBundle(graphId)
      if (!bundle) return options.liveRest.query(graphId, sparql)
      return this.queryEngine.query(bundle, entry.manager.outboxRecords(), sparql)
    }
    this.passages = { query: (graphId, sparql) => queryProjection(graphId, sparql, true) }
    this.rest = {
      graphs: async () => {
        try {
          return await options.liveRest.graphs()
        } catch (error) {
          // Law VI, REVERSED filter (master §3 Slice 7, WS3 §4.6). A fenced
          // graph used to be dropped here — the exact opposite of the
          // product's own confess-absence doctrine. It now stays LISTED,
          // carrying a `lifetime` field the shell renders as "moved on
          // without you". Listed is not readable: `usableBundle`,
          // `toolsCall`'s fallthrough, and `surfaceQueryService`'s identity
          // tuple below all keep gating on `state.fenced`, unchanged.
          const graphs = [...this.entries.values()]
            .filter(entry => (
              entry.manager.get().complete
              && !this.locallyDeleted(
                entry.graphId,
                entry.manager.get().graphIncarnation,
              )
            ))
            .map(entry => {
              const state = entry.manager.get()
              const pendingTitle = [...entry.manager.outboxRecords()]
                .reverse()
                .find(record => (
                  record.operation.kind === 'graphMetadata'
                  && record.status !== 'conflict'
                  && record.status !== 'rejected-stale'
                  && typeof record.operation.title === 'string'
                ))?.operation.title
              const lifecycle = [...this.lifecycleManagers.values()]
                .flatMap(manager => manager.records())
                .find(intent => (
                  intent.kind === 'create'
                  && intent.graphId === entry.graphId
                  && intent.graphIncarnation === state.graphIncarnation
                ))
              return {
                graphId: entry.graphId,
                title: typeof pendingTitle === 'string'
                  ? pendingTitle
                  : lifecycle?.title
                    ?? entry.manager.bundle()?.graphMetadata?.title
                    ?? entry.graphId,
                offline: true,
                provisional: entry.manager.bundle()?.provisional === true,
                // `parkedDocuments` is honestly 0 here: this runtime has no
                // access to the document-activation recovery store — the
                // shell composes the real count (main.ts, master §5.4).
                // `parkedOperations` is the TOTAL undeliverable outbox
                // count (document-bearing + graph-scoped): both are real
                // stuck typed changes, and FB-8's copy ("unsent changes")
                // does not narrow to document-bearing ones alone.
                ...(state.fenced ? {
                  lifetime: {
                    kind: 'moved-on' as const,
                    previousIncarnation: state.graphIncarnation ?? '',
                    parkedOperations: state.parked + state.nonDocumentParked,
                    parkedDocuments: 0,
                  },
                } : {}),
              }
            })
          if (
            graphs.length > 0
            || this.entries.size > 0
            || [...this.lifecycleManagers.values()].some(manager => manager.records().length > 0)
          ) return graphs
          throw error
        }
      },
      query: (graphId, sparql) => queryProjection(graphId, sparql, false),
      // Raw SPARQL UPDATE has no source-kind reconciliation contract. It stays
      // an online-only administrative escape hatch; offline authoring uses
      // manager.enqueue() with a typed, stable source intent.
      update: (graphId, sparql) => options.liveRest.update(graphId, sparql),
      documentUpdate: async (graphId, documentId, request) => {
        const mirrored = this.documentSnapshot(graphId, documentId)
        if (mirrored) return mirrored.update
        if (!options.liveRest.documentUpdate) {
          throw new Error('SourceMirror: neither mirror nor live RestClient has documentUpdate')
        }
        return options.liveRest.documentUpdate(graphId, documentId, request)
      },
    }
  }

  subscribe(observer: (graphId: string, state: SourceMirrorState) => void): () => void {
    this.observers.add(observer)
    return () => this.observers.delete(observer)
  }

  graphLifecycle(): GraphLifecycleManager {
    if (!this.options.graphLifecycleTransport) {
      throw new Error('SourceMirrorRuntime: graph lifecycle transport is unavailable')
    }
    const userId = this.options.auth.userId().trim()
    if (!userId) throw new Error('SourceMirrorRuntime: userId is required')
    let manager = this.lifecycleManagers.get(userId)
    if (!manager) {
      manager = new GraphLifecycleManager({
        userId,
        storage: this.storage,
        transport: this.options.graphLifecycleTransport,
      })
      this.lifecycleManagers.set(userId, manager)
    }
    return manager
  }

  async openGraphLifecycle(): Promise<GraphLifecycleManager> {
    const manager = this.graphLifecycle()
    await manager.open()
    return manager
  }

  /**
   * Commit the empty source authority for a client-minted graph lifetime.
   * The lifecycle intent must be persisted first; callers can then navigate,
   * create documents, and cold-restart while the gateway is unreachable.
   */
  async provisionGraph(
    graphId: string,
    graphIncarnation: string,
  ): Promise<SourceMirrorManager> {
    const manager = await this.open(graphId)
    if (!manager.bundle()) {
      const workspace = new Y.Doc()
      const lifecycle = [...this.lifecycleManagers.values()]
        .flatMap(candidate => candidate.records())
        .find(intent => (
          intent.kind === 'create'
          && intent.graphId === graphId
          && intent.graphIncarnation === graphIncarnation
        ))
      const bundle = await createProvisionalSourceBundle({
        graphId,
        graphIncarnation,
        title: lifecycle?.title,
        workspaceUpdateBase64: encodeBase64(Y.encodeStateAsUpdate(workspace)),
      })
      await manager.bootstrap(bundle)
      await this.options.documentActivation.importCompleteMirror(
        this.options.auth.userId(),
        graphId,
        [],
      )
      this.publish(this.entry(graphId))
    } else if (manager.get().graphIncarnation !== graphIncarnation) {
      throw new Error(
        `SourceMirrorRuntime: graph ${graphId} already has incarnation ${manager.get().graphIncarnation}`,
      )
    }
    return manager
  }

  /**
   * Discard a workspace saved on this device that the cloud never created: its lifecycle intent, its mirror
   * and outbox, and its cached documents. Only after the person confirms; never for a graph the cloud holds.
   */
  async discardLocalCreation(operationId: string): Promise<void> {
    const lifecycle = await this.openGraphLifecycle()
    const intent = lifecycle.records().find(record => record.operationId === operationId)
    if (!intent || intent.kind !== 'create' || intent.status === 'applied') {
      throw new Error('SourceMirrorRuntime: only a local creation the cloud never applied can be discarded')
    }
    const userId = this.options.auth.userId().trim()
    const localKey = this.graphKey(intent.graphId)
    const mirrorKey = sourceMirrorKey({ userId, graphId: intent.graphId, ...(localKey !== intent.graphId ? { localKey } : {}) })
    if (!this.storage.discardMirror) throw new Error('SourceMirrorRuntime: this mirror store cannot discard')
    await lifecycle.discard(operationId)
    await this.storage.discardMirror(mirrorKey)
    this.entries.delete(this.entryKey(userId, intent.graphId))
    this.queryEngine.retire(intent.graphId)
    this.semanticIndexes.delete(intent.graphId)
    this.surfaceServices.delete(intent.graphId)
    await this.options.documentActivation.pruneGraph(userId, intent.graphId, [])
  }

  backgroundFlushGraphLifecycle(): void {
    if (!this.options.graphLifecycleTransport) return
    void this.openGraphLifecycle()
      .then(async manager => {
        const records = await manager.flush()
        const deleted = new Set(records
          .filter(intent => intent.kind === 'delete' && intent.status !== 'conflict')
          .map(intent => `${intent.graphId}\u001f${intent.graphIncarnation}`))
        for (const intent of records) {
          if (
            intent.kind === 'create'
            && intent.status === 'applied'
            && !deleted.has(`${intent.graphId}\u001f${intent.graphIncarnation}`)
          ) {
            this.backgroundSync(intent.graphId)
          } else if (intent.kind === 'delete' && intent.status === 'applied') {
            this.queryEngine.retire(intent.graphId)
            this.semanticIndexes.delete(intent.graphId)
            this.surfaceServices.delete(intent.graphId)
          }
        }
      })
      .catch(() => {
        // Durable records retain error/attempt testimony and will retry on the
        // next activation or online event.
      })
  }

  /**
   * Preserve the concrete MCP client's surface while routing recognized
   * product mutations through the durable source outbox. Reads and
   * administrative escape hatches continue to use the live client.
   */
  wrapMcpClient<T extends {
    toolsCall(name: string, args: Record<string, unknown>): Promise<unknown>
  }>(client: T): T {
    const runtime = this
    return new Proxy(client, {
      get(target, property, receiver) {
        if (property === 'toolsCall') {
          return (name: string, args: Record<string, unknown>): Promise<unknown> =>
            runtime.toolsCall(target, name, args)
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  }

  manager(graphId: string): SourceMirrorManager {
    return this.entry(graphId).manager
  }

  /** Open only local durability. This never waits for or initiates a network request. */
  async open(graphId: string): Promise<SourceMirrorManager> {
    const entry = this.entry(graphId)
    if (!entry.opened) {
      entry.opened = entry.manager.open().then(() => {
        this.rememberUndeliveredCreates(entry)
        this.publish(entry)
      })
    }
    await entry.opened
    return entry.manager
  }

  /**
   * Reconcile durable outbox receipts, pull a complete authority bundle, then
   * make every document available to Document Activation. A transport failure
   * leaves the last verified epoch usable; an identity conflict remains loud.
   */
  async sync(graphId: string): Promise<SourceMirrorManager> {
    const entry = this.entry(graphId)
    // A corrupt local epoch must never become authoritative, but it also must
    // not permanently prevent a clean authority pull from repairing the
    // mirror. `open()` has already published the exact local failure.
    try {
      await this.open(graphId)
    } catch {
      // Continue with an unfenced first pull. SourceMirrorManager discards the
      // invalid resident record before rejecting open().
    }
    if (entry.syncing) {
      // A sync under way may already be past its flush: an intent queued now (a new note's create) would sit
      // in the outbox until some later trigger. Ask the running sync for one more pass instead.
      if (entry.manager.get().pending > 0) entry.syncAgain = true
    } else {
      entry.syncing = (async () => {
        do {
          entry.syncAgain = false
          try {
            // A brand-new installation has no graph incarnation yet. There can
            // be no valid outbox records before a complete fenced mirror exists,
            // so its first synchronization is pull-only.
            const state = entry.manager.get()
            if (state.graphIncarnation && state.pending > 0) {
              await entry.manager.flush()
              this.confirmAppliedCreates(entry)
            }
            const announcedBefore = entry.announced
            let bundle: SourceBundle
            try {
              bundle = await entry.manager.pull()
            } catch (error) {
              // `state.errorCode` is only the latest publish's code (the next enqueue or flush clears it):
              // the refusal is kept here until a pull succeeds.
              if (refusesCompleteCopy(entry.manager.get().errorCode)) {
                entry.standing = 'refused'
                entry.refusals += 1
              }
              throw error
            }
            // A change announced while this pull was under way may not be in it: the follow-up pull decides.
            entry.standing = entry.announced === announcedBefore ? 'current' : 'behind'
            await this.options.documentActivation.importCompleteMirror(
              entry.userId,
              entry.graphId,
              bundle.documents.map(document => ({
                documentId: document.documentId,
                incarnation: document.documentIncarnation,
                update: decodeBase64(document.updateBase64),
              })),
            )
            this.queryEngine.retire(entry.graphId)
            this.semanticIndexes.delete(entry.graphId)
          } finally {
            this.publish(entry)
          }
        } while (entry.syncAgain)
      })().finally(() => {
        entry.syncing = null
        entry.syncAgain = false
      })
    }
    await entry.syncing
    return entry.manager
  }

  /**
   * The authority announced a change this copy has not seen (another writer's, broadcast on the graph's
   * workspace room): pull a copy that begins after now, and resolve once it has landed. A pull already under
   * way may have begun before the change, so the pull waits it out; announcements while it waits share it.
   * Nothing for a graph this runtime has not opened, or a fenced one. A graph whose complete copy the
   * authority refused for good (too large) is still followed: its reads go to the cell meanwhile
   * (LocalCopyStanding), a refusal costs the authority one walk of the graph's file sizes, and only a pull can
   * learn that the refusal no longer holds. (Until 2026-12-09 such a graph was never pulled again, and its
   * frozen copy went on answering reads.) Never rejects: a failed pull leaves its error on the mirror's
   * state, as backgroundSync does.
   */
  followAuthority(graphId: string): Promise<void> {
    const entry = this.currentEntry(graphId)
    if (!entry) return Promise.resolve()
    const state = entry.manager.get()
    if (state.fenced) return Promise.resolve()
    this.noteAuthorityChange(entry)
    if (entry.followTimer) {
      // This pull is the one the waiting burst (authorityChanged) was going to ask for.
      clearTimeout(entry.followTimer)
      entry.followTimer = null
      entry.followFirstAt = null
    }
    if (!entry.followUp) {
      const underWay = entry.syncing
      entry.followUp = (async () => {
        // Always awaited (`await undefined` too), so `followUp` is assigned before it is cleared below.
        await underWay?.catch(() => {})
        // From here a new announcement waits for this pull, not beside it.
        entry.followUp = null
        try {
          await this.sync(entry.graphId)
        } catch {
          this.scheduleSyncRetry(entry.graphId)
        }
      })()
    }
    return entry.followUp
  }

  /**
   * The authority announced a change (the graph's workspace room said so) and nobody needs to wait for the
   * copy: from now reads ask the cell (the copy is `behind`), and the copy is pulled once the burst is quiet
   * (an agent filing forty notes is one pull or two, not a chain of whole-graph pulls). Nothing for a graph
   * this runtime has not opened.
   */
  authorityChanged(graphId: string): void {
    const entry = this.currentEntry(graphId)
    if (!entry || entry.manager.get().fenced) return
    this.noteAuthorityChange(entry)
    const now = Date.now()
    entry.followFirstAt ??= now
    if (entry.followTimer) clearTimeout(entry.followTimer)
    const delayMs = Math.min(AUTHORITY_FOLLOW_SETTLE_MS, Math.max(0, entry.followFirstAt + AUTHORITY_FOLLOW_MAX_WAIT_MS - now))
    const timer = setTimeout(() => {
      entry.followTimer = null
      entry.followFirstAt = null
      if (this.currentEntry(graphId) === entry) void this.followAuthority(graphId)
    }, delayMs)
    ;(timer as unknown as { unref?: () => void }).unref?.()
    entry.followTimer = timer
  }

  /** A historical view. Do not merge queued edits into the stored N-Quads,
   * mark the mirror current, or make a live query from this path. */
  async savedProjection(graphId: string) {
    const user = this.options.auth.userId()
    if (!user || !this.options.auth.isAuthenticated()) return
    const manager = await this.open(graphId)
    if (this.options.auth.userId() !== user || !this.options.auth.isAuthenticated()) return
    const bundle = this.usableBundle(graphId)
    const current = this.options.authority?.(graphId)
    const receipt = manager.authorityReceipt()
    if (!current || !receipt || receipt.owner !== current.owner || receipt.generation !== current.generation) return
    if (!bundle || bundle.provisional || manager.bundle() !== bundle) return
    // Look for local writing only on an explicit visit to this copy. Do
    // not delay access to the projection or put any document data into it.
    const stillCurrent = () => {
      const route = this.options.authority?.(graphId)
      const latest = manager.authorityReceipt()
      return this.options.auth.isAuthenticated() && this.options.auth.userId() === user &&
        route?.owner === receipt.owner && route.generation === receipt.generation &&
        latest?.owner === receipt.owner && latest.generation === receipt.generation &&
        latest.committedAt === receipt.committedAt && manager.bundle() === bundle &&
        this.usableBundle(graphId) === bundle
    }
    let labels: Map<string, string> | undefined
    const documentLabels = () => {
      if (labels) return labels
      const { documents } = offlineWorkspaceOverlay(bundle, [])
      labels = new Map()
      for (const [id, { title }] of documents) {
        labels.set(id, typeof title === 'string' && title.trim() ? title.trim() : id)
      }
      return labels
    }
    return {
      // Use the same historical workspace as the graph, including its
      // trash filter. Never layer a newer draft over a dated source.
      listDocuments: () => {
        if (!stillCurrent()) return
        const titles = documentLabels()
        return bundle.documents.flatMap(({ documentId, revision, updateBase64 }) => {
          const title = titles.get(documentId)
          if (!title) return []
          return [{
            documentId, revision, title,
            read: () => stillCurrent() ? decodeBase64(updateBase64) : undefined,
          }]
        })
      },
      checkWriting: async () => {
        if (!stillCurrent()) return
        if (!bundle.documents.length) return []
        const hints = await this.options.documentActivation.offlineDocuments(user, graphId)
        if (!hints?.length || !stillCurrent()) return
        const lifetimes = new Map(bundle.documents.map(d => [d.documentId, d.documentIncarnation]))
        const titles = documentLabels()
        return hints
          .filter(d => d.incarnation === lifetimes.get(d.documentId) && titles.has(d.documentId))
          .sort((a, b) => b.savedAt - a.savedAt)
          .map(({ documentId }) => ({ documentId, title: titles.get(documentId)! }))
      },
      committedAt: receipt.committedAt,
      projection: bundle.projectionSnapshot,
      pending: manager.get().pending,
      documents: bundle.documents.length,
      conflicts: bundle.conflicts.length,
    }
  }

  /** What this page knows about its local copy of the graph (LocalCopyStanding); null without a usable copy. */
  copyStanding(graphId: string): LocalCopyStanding | null {
    return this.usableBundle(graphId) ? this.currentEntry(graphId)?.standing ?? null : null
  }

  private noteAuthorityChange(entry: MirrorEntry): void {
    entry.announced += 1
    if (entry.standing !== 'current') return
    entry.standing = 'behind'
    // Readers that drew from the copy read again, from the cell.
    this.publish(entry)
  }

  /**
   * Does the cell answer this graph's reads now, rather than the local copy? Yes when the copy is not current
   * (LocalCopyStanding), unless:
   *
   * - the browser says it is offline, or the cell has just failed to answer (the copy is for exactly that);
   * - this page has intents the cell has not applied yet: only the copy shows them (replayed on top), and a
   *   sync is delivering them;
   * - this page's intents were applied in the last moments and a pull that will witness them is on its way
   *   (a copy that is being refreshed; not a refused one, which no pull will reach).
   *
   * The last two keep a person's own change on screen through its delivery; each ends by itself.
   */
  private cellAnswers(entry: MirrorEntry, bundle: SourceBundle, preferLive = false): boolean {
    if (!preferLive && entry.standing === 'current') return false
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
    const now = Date.now()
    if (now < entry.cellUnreachableUntil) return false
    if (entry.manager.get().pending > 0) return false
    if (entry.standing === 'refused') return true
    const witnessed = new Set(bundle.receipts.map(receipt => receipt.operationId))
    return !entry.manager.outboxRecords().some(record => (
      record.status === 'applied'
      && now - record.updatedAt < OWN_INTENT_WITNESS_WAIT_MS
      && !witnessed.has(record.operation.operationId)
    ))
  }

  /**
   * Whether the local copy is what answers this graph's reads now (false: the cell does, or there is no usable
   * copy). A shell that drew from the copy reads again when this turns false.
   */
  copyAnswers(graphId: string): boolean {
    const bundle = this.usableBundle(graphId)
    const entry = this.currentEntry(graphId)
    return Boolean(bundle && entry && !this.cellAnswers(entry, bundle))
  }

  /** Tell Document Activation which creates of an earlier page life the cell has not received yet. */
  private rememberUndeliveredCreates(entry: MirrorEntry): void {
    for (const record of entry.manager.outboxRecords()) {
      const operation = record.operation
      if (operation.kind !== 'documentLifecycle'
        || (operation.action !== 'create' && operation.action !== 'recreate')
        || typeof operation.documentId !== 'string'
        || typeof operation.newDocumentIncarnation !== 'string') continue
      const key = { userId: entry.userId, graphId: entry.graphId, documentId: operation.documentId }
      if (record.status === 'pending') {
        this.options.documentActivation.rememberUnconfirmedCreate(key, operation.newDocumentIncarnation)
      } else if (record.status === 'accepted' || record.status === 'applied') {
        // The identity this client minted for its own create: if the cell adopts it later, that is a rebind.
        this.options.documentActivation.rememberOwnIncarnation(key, operation.newDocumentIncarnation)
      }
    }
  }

  /** Tell Document Activation which of this client's creates the cell has applied (by their push receipts). */
  private confirmAppliedCreates(entry: MirrorEntry): void {
    for (const record of entry.manager.outboxRecords()) {
      const operation = record.operation
      // Settled either way: applied, or lost for good (the authority says the create can never succeed as it
      // stands, another identity having won). Either way the note may now be read, and reading shows the truth:
      // its own identity, or another one, which Document Activation reports as "Document replaced".
      const lost = record.status === 'rejected-stale' && record.receipt?.effectRetryable === false
      if ((record.status !== 'applied' && !lost)
        || operation.kind !== 'documentLifecycle'
        || (operation.action !== 'create' && operation.action !== 'recreate')
        || typeof operation.documentId !== 'string'
        || typeof operation.newDocumentIncarnation !== 'string') continue
      this.options.documentActivation.confirmCreated(
        { userId: entry.userId, graphId: entry.graphId, documentId: operation.documentId },
        operation.newDocumentIncarnation,
      )
    }
  }

  /**
   * Visiting the account directory is a local outbox check. A full source_pull
   * can wake a graph, repair its ledger and transfer every document. Only
   * resume that work here for an edit which still needs a receipt. Selecting
   * a workspace and explicitly refreshing its copy both use the normal sync.
   */
  async resumePending(graphId: string): Promise<void> {
    const auth = this.options.auth
    const userId = auth.userId().trim()
    if (!userId || !auth.isAuthenticated()) return
    const current = () => auth.isAuthenticated() && auth.userId().trim() === userId
    const key = sourceMirrorKey({ userId, graphId, localKey: this.graphKey(graphId) })
    try {
      // listOutbox is scoped to (account, owner, id). Don't read every
      // complete mirror into memory to find the one with a queued edit.
      const records = await this.storage.listOutbox(key)
      if (!current() || !records.some(row => row.status === 'pending' || row.status === 'accepted')) return
      const manager = await this.open(graphId)
      const state = manager.get()
      // The manager knows which edits belong to an older incarnation.
      if (current() && state.pending > 0 && !state.fenced) this.backgroundSync(graphId)
    } catch {
      // Opening a broken mirror reports its failure on the manager. Keep a
      // known pending write on the existing repair/retry path. An unavailable
      // outbox alone is not evidence that a remote write is needed.
      if (current() && this.currentEntry(graphId)?.manager.outboxRecords().some(
        row => row.status === 'pending' || row.status === 'accepted',
      )) this.backgroundSync(graphId)
    }
  }

  /** Start sync without making the caller's visible activation wait for it. */
  backgroundSync(graphId: string): void {
    const scheduled = this.syncRetryTimers.get(graphId)
    if (scheduled) {
      clearTimeout(scheduled)
      this.syncRetryTimers.delete(graphId)
    }
    void this.sync(graphId)
      .then(() => {
        this.syncRetryAttempts.delete(graphId)
      })
      .catch(() => {
        // SourceMirrorState carries the exact failure. Pending intents require
        // delivery liveness as well as durable safety, so retry transient
        // failures with a bounded backoff until an authority receipt arrives.
        this.scheduleSyncRetry(graphId)
      })
  }

  private scheduleSyncRetry(graphId: string): void {
    if (this.syncRetryTimers.has(graphId)) return
    const entry = this.currentEntry(graphId)
    if (!entry) return
    const state = entry.manager.get()
    // A pending intent needs delivery liveness, and a first activation needs
    // hydration liveness. Previously only the former retried, so one transient
    // waking-cell failure could leave a brand-new proactive mirror empty until
    // some unrelated future activation. Once a complete idle mirror exists,
    // failed freshness pulls do not create an endless polling loop.
    if ((state.pending === 0 && state.complete) || state.fenced) return
    // A permanent complete-mirror refusal is not a wake-up failure. Preserve
    // the prior verified mirror/pending intents and visible error; do not
    // reactivate the cell every30s to repeat an identical oversized pull.
    if (!retryable(state.errorCode)) return
    const attempt = (this.syncRetryAttempts.get(graphId) ?? 0) + 1
    this.syncRetryAttempts.set(graphId, attempt)
    const delayMs = Math.min(30_000, 250 * (2 ** Math.min(attempt - 1, 7)))
    const timer = setTimeout(() => {
      this.syncRetryTimers.delete(graphId)
      if (this.options.auth.isAuthenticated() && this.currentEntry(graphId) === entry) this.backgroundSync(graphId)
    }, delayMs)
    // Browser timers do not expose unref(); Node test/runtime timers do. A
    // durable retry should not keep a command-line process alive by itself.
    ;(timer as unknown as { unref?: () => void }).unref?.()
    this.syncRetryTimers.set(graphId, timer)
  }

  documentSnapshot(graphId: string, documentId: string): DocumentRemoteSnapshot | undefined {
    const document = this.usableBundle(graphId)?.documents.find(
      candidate => candidate.documentId === documentId,
    )
    return document
      ? {
          update: decodeBase64(document.updateBase64),
          incarnation: document.documentIncarnation,
        }
      : undefined
  }

  /**
   * Query the epoch-bound, source-derived semantic corpus without touching the
   * network. Undefined means no verified complete mirror is available; an
   * empty array is a valid offline search result.
   */
  semanticSearch(
    graphId: string,
    query: string,
    limit = 20,
  ): readonly OfflineSemanticSearchHit[] | undefined {
    const bundle = this.usableBundle(graphId)
    if (!bundle) return undefined
    let resident = this.semanticIndexes.get(graphId)
    if (!resident || resident.epoch !== bundle.epoch) {
      resident = {
        epoch: bundle.epoch,
        index: new OfflineSemanticSearchIndex(bundle.semanticCorpus ?? []),
      }
      this.semanticIndexes.set(graphId, resident)
    }
    return resident.index.search(query, limit)
  }

  /**
   * Author the client's resolution as a durable local intent, then deliver
   * in the background (master §3 Slice 6, WS2 §6.3) — local durability IS
   * the acceptance boundary, the same rule `toolsCall`'s own offline
   * mutation path already applies.
   */
  async resolveCurrent(
    graphId: string,
    intent: ResolveCurrentIntent,
  ): Promise<SourceOutboxRecord> {
    const manager = await this.open(graphId)
    const state = manager.get()
    if (!state.complete || state.fenced) {
      throw new Error('SourceMirror: a complete, unfenced local copy is required before you can resolve')
    }
    // Resident candidate ids, joined FRESH at call time (not cached from
    // whenever the menu was opened) — so `buildResolveCurrentOperation` can
    // enforce "chosenOperationId names a real candidate" against the
    // CURRENT epoch, catching a candidate set that changed underneath a
    // slow-clicking user here too, not only at the server (which would
    // report it as the unrelated-sounding `stale_sync_conflict`).
    const knownCandidateOperationIds = knownCandidateOperationIdsFor(manager.bundle(), intent.conflictId)
    const operation = buildResolveCurrentOperation(
      intent,
      `resolve:${this.randomUuid()}`,
      knownCandidateOperationIds,
    )
    const record = await manager.enqueue(operation)
    this.backgroundSync(graphId)
    return record
  }

  /**
   * Adopt this graph's new life (master §3 Slice 7, WS3 §4.3). The manager
   * marks every parked outbox row `rejected-stale` on disk FIRST — that is
   * what closes WS3 C3 and what makes the durable-fence rule (§2.1, C-D18)
   * survive a cold restart — and only then hydrates the new incarnation.
   * This wrapper finishes the job exactly the way `sync()` does: retire the
   * query engine and semantic index for this graph, then re-import every
   * document into Document Activation, which quarantines any document
   * still resident from the SUPERSEDED life through the existing
   * replacement path (document-activation.ts:1599-1611).
   */
  async adoptNewLife(graphId: string): Promise<SourceMirrorManager> {
    const entry = this.entry(graphId)
    await this.open(graphId)
    const bundle = await entry.manager.adoptNewLife()
    this.queryEngine.retire(entry.graphId)
    this.semanticIndexes.delete(entry.graphId)
    await this.options.documentActivation.importCompleteMirror(
      entry.userId,
      entry.graphId,
      bundle.documents.map(document => ({
        documentId: document.documentId,
        incarnation: document.documentIncarnation,
        update: decodeBase64(document.updateBase64),
      })),
    )
    return entry.manager
  }

  /**
   * Every operation this mirror can no longer deliver: `rejected-stale`, or
   * `pending`/`accepted` stamped with a superseded graph incarnation (WS3
   * C3) — the SAME undeliverable-row rule `SourceMirrorManager.publish()`
   * uses internally to derive `parked`/`nonDocumentParked`, exposed here as
   * rows rather than a count. The parked-work face's own join source
   * (master §3 Slice 8).
   */
  parkedOperations(graphId: string): readonly SourceOutboxRecord[] {
    const entry = this.currentEntry(graphId)
    if (!entry) return []
    const held = entry.manager.get().graphIncarnation
    return entry.manager.outboxRecords().filter(record => (
      record.status === 'rejected-stale'
      || (
        (record.status === 'pending' || record.status === 'accepted')
        && held !== null
        && record.graphIncarnation !== held
      )
    ))
  }

  /**
   * Outbox operation ids that touch THIS document. Only `documentUpdate`,
   * `documentLifecycle`, and document-scoped `crdtCommand` carry a
   * `documentId` — everything else is graph-scoped and reported separately
   * by `parkedOperations()`. `documentIncarnation` narrows `documentUpdate`
   * when present; a null incarnation matches by `documentId` alone (WS3
   * §4.5 — the recovery record's incarnation is a DOCUMENT incarnation,
   * distinct from the outbox row's GRAPH incarnation; joining on
   * "incarnation" bare would be a category error, so only `documentUpdate`
   * is narrowed by it at all).
   */
  parkedOperationIdsFor(
    key: { readonly graphId: string; readonly documentId: string },
    documentIncarnation: string | null,
  ): readonly string[] {
    return this.parkedOperations(key.graphId)
      .filter(record => documentIdOf(record.operation) === key.documentId)
      .filter(record => (
        documentIncarnation === null
        || record.operation.kind !== 'documentUpdate'
        || record.operation.documentIncarnation === documentIncarnation
      ))
      .map(record => record.operation.operationId)
  }

  private async toolsCall(
    live: { toolsCall(name: string, args: Record<string, unknown>): Promise<unknown> },
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const graphId = typeof args.graphId === 'string'
      ? args.graphId.trim()
      : typeof args.graph_id === 'string'
        ? args.graph_id.trim()
        : ''
    if (name === 'semantic_search' && graphId) {
      const query = typeof args.query === 'string' ? args.query : ''
      const requestedLimit = typeof args.limit === 'number' ? args.limit : 20
      // The copy's own index answers when the copy is current; otherwise the cell's does, while it can.
      const entry = this.currentEntry(graphId)
      const resident = this.usableBundle(graphId)
      if (entry && resident && this.cellAnswers(entry, resident)) {
        try {
          return await live.toolsCall(name, args)
        } catch {
          entry.cellUnreachableUntil = Date.now() + CELL_UNREACHABLE_HOLD_MS
        }
      }
      const hits = this.semanticSearch(graphId, query, requestedLimit)
      if (hits) {
        return this.mcpEnvelope({
          graphId,
          query,
          source: 'offline-hybrid',
          hits,
          count: hits.length,
        })
      }
    }
    if (!graphId) return live.toolsCall(name, args)

    const manager = await this.open(graphId)
    if (name === 'source_pull'
      && manager.get().complete
      && !manager.get().fenced
      && manager.bundle()) {
      const outbox = manager.outboxRecords()
      this.backgroundSync(graphId)
      return this.mcpEnvelope({
        ...manager.bundle()!,
        mirrorEpoch: manager.get().epoch,
        localPendingOperations: outbox
          .filter(record => record.status === 'pending' || record.status === 'accepted')
          .map(record => record.operation),
        localOutbox: outbox.map(record => ({
          operationId: record.operation.operationId,
          status: record.status,
          attempts: record.attempts,
          error: record.error,
        })),
      })
    }
    if (!manager.get().complete || manager.get().fenced) {
      return live.toolsCall(name, args)
    }
    // A graph the authority no longer gives a complete copy of is an online graph, as one that never had a
    // copy is ("Larger graphs remain online": gardend `source_pull_budget.rs`). Its frozen copy is a read
    // fallback only: an intent queued against it would be shown replayed over a tree that is days old, and
    // every read of the cell would lack it until delivery.
    if (name !== 'source_push' && this.entry(graphId).standing === 'refused') {
      return live.toolsCall(name, args)
    }
    if (name === 'source_push') {
      const requestedIncarnation = typeof args.graphIncarnation === 'string'
        ? args.graphIncarnation.trim()
        : typeof args.graph_incarnation === 'string'
          ? args.graph_incarnation.trim()
          : ''
      if (requestedIncarnation !== manager.get().graphIncarnation) {
        throw new Error(
          `SourceMirror: stale graph incarnation ${requestedIncarnation || '(missing)'}; `
          + `local authority is ${manager.get().graphIncarnation}`,
        )
      }
      if (!Array.isArray(args.operations) || args.operations.length === 0) {
        throw new Error('SourceMirror: source_push operations must be a non-empty array')
      }
      const operations = args.operations.map((value, index) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          throw new Error(`SourceMirror: source_push operations[${index}] must be an object`)
        }
        const operation = value as SourceOperation
        if (typeof operation.operationId !== 'string' || !operation.operationId.trim()) {
          throw new Error(
            `SourceMirror: source_push operations[${index}].operationId is required`,
          )
        }
        return operation
      })
      const before = new Set(manager.outboxRecords().map(
        record => record.operation.operationId,
      ))
      for (const operation of operations) await manager.enqueue(operation)
      // Local durability is the acceptance boundary. A partitioned Surface
      // must never wait for an eager delivery attempt before it can continue.
      this.backgroundSync(graphId)
      const records = manager.outboxRecords()
      return this.mcpEnvelope({
        ok: true,
        graphId,
        graphIncarnation: manager.get().graphIncarnation,
        revision: manager.bundle()?.revision ?? 0,
        offline: true,
        localAccepted: true,
        deliveryPending: true,
        receipts: operations.map(operation => {
          const record = records.find(
            candidate => candidate.operation.operationId === operation.operationId,
          )
          return record?.receipt ?? {
            operationId: operation.operationId,
            digest: 'local-unacknowledged',
            acceptedRevision: manager.bundle()?.revision ?? 0,
            status: 'accepted',
            duplicate: before.has(operation.operationId),
            outcome: { outcome: 'locally-queued' },
          }
        }),
      })
    }
    const requestedOperationId = typeof args.operationId === 'string'
      ? args.operationId.trim()
      : typeof args.operation_id === 'string'
        ? args.operation_id.trim()
        : typeof args.sourceOperationId === 'string'
          ? args.sourceOperationId.trim()
          : typeof args.source_operation_id === 'string'
            ? args.source_operation_id.trim()
        : ''
    const baseOperationId = requestedOperationId || `tool:${name}:${this.randomId()}`
    const routedArgs: Record<string, unknown> = { ...args }
    const existing = manager.outboxRecords().find(
      record => record.operation.operationId === baseOperationId,
    )?.operation
    if (name === 'create_document'
      && typeof routedArgs.documentIncarnation !== 'string'
      && typeof routedArgs.document_incarnation !== 'string') {
      const priorIncarnation = existing?.kind === 'documentLifecycle'
        && typeof existing.newDocumentIncarnation === 'string'
        ? existing.newDocumentIncarnation
        : undefined
      routedArgs.documentIncarnation = priorIncarnation ?? this.randomUuid()
    }
    if ((name === 'delete_document'
        || (name === 'delete'
          && String(routedArgs.type ?? '').toLowerCase().startsWith('document')))
      && typeof routedArgs.expectedDocumentIncarnation !== 'string'
      && typeof routedArgs.expected_document_incarnation !== 'string') {
      const documentId = typeof routedArgs.documentId === 'string'
        ? routedArgs.documentId
        : typeof routedArgs.document_id === 'string'
          ? routedArgs.document_id
          : typeof routedArgs.entityId === 'string'
            ? routedArgs.entityId
            : ''
      const expected = manager.bundle()?.documents.find(
        document => document.documentId === documentId,
      )?.documentIncarnation
      if (expected) routedArgs.expectedDocumentIncarnation = expected
    }
    const operations = sourceOperationsForToolMutation(
      name,
      routedArgs,
      (_toolName, index) => index === 0 ? baseOperationId : `${baseOperationId}:${index}`,
      {
        bundle: manager.bundle(),
        existingOperations: manager.outboxRecords().map(record => record.operation),
        now: Date.now(),
      },
    )
    if (!operations) return live.toolsCall(name, args)

    for (const operation of operations) await manager.enqueue(operation)
    for (const operation of operations) {
      if (operation.kind !== 'documentLifecycle'
        || (operation.action !== 'create' && operation.action !== 'recreate')
        || typeof operation.documentId !== 'string'
        || typeof operation.newDocumentIncarnation !== 'string') continue
      const provisional = new Y.Doc()
      try {
        await this.options.documentActivation.importMirrorDocument(
          this.options.auth.userId(),
          graphId,
          {
            documentId: operation.documentId,
            incarnation: operation.newDocumentIncarnation,
            update: Y.encodeStateAsUpdate(provisional),
          },
        )
      } finally {
        provisional.destroy()
      }
    }
    this.backgroundSync(graphId)
    return this.mcpEnvelope({
      success: true,
      graphId,
      sourceQueued: true,
      offline: true,
      deliveryPending: true,
      operationIds: operations.map(operation => operation.operationId),
    })
  }

  private mcpEnvelope(value: Record<string, unknown>): Record<string, unknown> {
    return {
      structuredContent: value,
      content: [{ type: 'text', text: JSON.stringify(value) }],
    }
  }

  private randomId(): string {
    return randomUUID()
  }

  private randomUuid(): string {
    return randomUUID()
  }

  /**
   * Stable for the same authenticated readable snapshot, including its
   * optimistic overlay. Status-only pulling/complete/error notifications do
   * not change data identity. The Surface treats an identity change as a hard
   * resource boundary, so a transient retry must not manufacture one.
   */
  surfaceQueryService(graphId: string): QueryBlockService {
    const entry = this.entry(graphId)
    const state = entry.manager.get()
    const deleted = this.locallyDeleted(graphId, state.graphIncarnation)
    const bundle = state.complete && !state.fenced && !deleted ? entry.manager.bundle() : undefined
    const identity = JSON.stringify([
      entry.userId,
      this.options.auth.isAuthenticated(),
      this.graphKey(graphId),
      state.graphIncarnation,
      state.epoch,
      state.fenced ? 'fenced' : state.complete ? 'complete' : 'live',
      // A refused copy never gets a new epoch: its reads are the cell's, and what they return changes when the
      // cell says so. Each followed burst of changes ends in one more refusal, and is one new identity.
      bundle && entry.standing === 'refused' ? `cell:${entry.refusals}` : null,
      deleted,
      bundle?.manifest.sourceManifestHash ?? null,
      bundle ? offlineWorkspaceOverlayKey(bundle, entry.manager.outboxRecords()) : null,
    ])
    const existing = this.surfaceServices.get(graphId)
    if (existing?.identity === identity) return existing.service
    const service = makeQueryBlockService(this.rest)
    this.surfaceServices.set(graphId, { identity, service })
    return service
  }

  /**
   * The mirror's current bundle, iff it is USABLE (MO object-face
   * integration spec, WS1 §5.2): `state.complete ∧ ¬state.fenced ∧
   * ¬locallyDeleted` — exactly `usableBundle`'s private rule, exposed
   * publicly so `SourceObjectService`'s mirror path (§6.2.2) never guesses
   * at a fenced or locally-deleted graph. No behaviour change.
   */
  bundleFor(graphId: string): SourceBundle | undefined {
    return this.usableBundle(graphId)
  }

  private usableBundle(graphId: string): SourceBundle | undefined {
    const entry = this.currentEntry(graphId)
    if (!entry) return undefined
    const state = entry.manager.get()
    if (!state.complete
      || state.fenced
      || this.locallyDeleted(graphId, state.graphIncarnation)) return undefined
    return entry.manager.bundle()
  }

  private locallyDeleted(graphId: string, graphIncarnation: string | null): boolean {
    if (!graphIncarnation) return false
    return [...this.lifecycleManagers.values()]
      .flatMap(manager => manager.records())
      .some(intent => (
        intent.kind === 'delete'
        && intent.status !== 'conflict'
        && intent.graphId === graphId
        && intent.graphIncarnation === graphIncarnation
      ))
  }

  private currentEntry(graphId: string): MirrorEntry | undefined {
    return this.entries.get(this.entryKey(this.options.auth.userId(), graphId))
  }

  private entry(graphId: string): MirrorEntry {
    const userId = this.options.auth.userId().trim()
    const normalizedGraph = graphId.trim()
    if (!userId || !normalizedGraph) {
      throw new Error('SourceMirrorRuntime: userId and graphId are required')
    }
    const key = this.entryKey(userId, normalizedGraph)
    let entry = this.entries.get(key)
    if (!entry) {
      const localKey = this.graphKey(normalizedGraph)
      const manager = new SourceMirrorManager({
        identity: { userId, graphId: normalizedGraph, ...(localKey !== normalizedGraph ? { localKey } : {}) },
        storage: this.storage,
        transport: this.transport,
        authority: () => this.options.authority?.(normalizedGraph),
        stillSelected: (): boolean => this.options.auth.isAuthenticated() &&
          this.options.auth.userId().trim() === userId && this.graphKey(normalizedGraph) === localKey &&
          this.entries.get(key)?.manager === manager,
      })
      entry = {
        userId,
        graphId: normalizedGraph,
        manager,
        opened: null,
        syncing: null,
        syncAgain: false,
        followUp: null,
        standing: 'unverified',
        announced: 0,
        refusals: 0,
        cellUnreachableUntil: 0,
        followTimer: null,
        followFirstAt: null,
      }
      manager.subscribe(() => this.publish(entry!))
      this.entries.set(key, entry)
    }
    return entry
  }

  private graphKey(graphId: string): string {
    return this.options.graphKey?.(graphId) ?? graphId
  }

  private entryKey(userId: string, graphId: string): string {
    return JSON.stringify([userId, graphId])
  }

  private publish(entry: MirrorEntry): void {
    // surfaceQueryService compares the actual read identity. Clearing its
    // memo here used to remount notebook cells on every retry notification,
    // even with byte-identical results and no graph/auth/content change.
    const state = entry.manager.get()
    for (const observer of this.observers) observer(entry.graphId, state)
  }
}
