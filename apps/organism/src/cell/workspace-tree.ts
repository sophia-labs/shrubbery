/**
 * workspace-tree.ts — the tree is the workspace.
 *
 * The cell keeps one document for a graph's tree: the workspace Y.Doc (its `documents`, `folders` and `artifacts`
 * maps). Every workspace write, a person's or an agent's (MCP tools, REST), is applied to it and broadcast on the
 * graph's workspace room (`/hocuspocus/workspace/{graph}`), which this shell already holds open through the shared
 * EditorRoomPool. The copy of that document in the page is a CRDT replica: updates merge, they never replace, so
 * it cannot go back to an older workspace, and a reconnect brings it up to date by itself.
 *
 * Until 2026-12-09 the tree was read somewhere else: a SPARQL projection (`sidebar-documents.ts`'s queries),
 * answered either by the cell or by the page's complete local copy of the graph (SourceMirrorRuntime), whichever
 * the copy's state selected at that instant; the room was only a hint to pull the copy again and ask it. Three
 * derivations sat between the workspace and the tree (the cell's RDF projection, written after the broadcast; the
 * pulled bundle; the local store), and a copy the cell had stopped refreshing went on answering: a graph past
 * `source_pull`'s capacity kept the tree of the day its last pull succeeded, and a reload showed the cell's tree
 * and then the copy's (Sophia.app, graph `drama`: `plans/2026-12-09-sidebar-truth`).
 *
 * Here the tree is read from the workspace itself, with the cell's own rules (gardend
 * `crdt_engine/workspace_ops.rs` `materialize_workspace_snapshot_json`, and the projection's row filter). What
 * this page has asked for and the cell has not applied yet (the durable outbox) is replayed on top, so a
 * person's own change shows at once. Nothing is pulled and nothing is asked twice.
 *
 * The tree keeps its own Y.Doc, fed by the room's updates and by the cell's workspace snapshot (one small
 * request, when the room is not in step or the page has just written past it). That document is connected to
 * nothing: whatever is merged into it is never sent anywhere, so reading the tree cannot write to the cell.
 */

import type { EditorRoomPool } from '@shrubbery/runtime'
import type { AuthProvider } from '@shrubbery/nucleus'
import type { SourceOutboxRecord } from '@shrubbery/source'
import * as Y from 'yjs'
import { replayWorkspaceIntents, workspaceEntitiesOf, type WorkspaceEntityState } from './offline-workspace-overlay.js'
import type { SidebarArtifact, SidebarDocument, SidebarDocumentSourceFile, SidebarFolder } from './sidebar-documents.js'

/** The workspace maps the tree is made of. */
export const WORKSPACE_TREE_MAPS: readonly string[] = Object.freeze(['documents', 'folders', 'artifacts'])

/** The origin LoopbackCrdtBackend and GatewayCrdtBackend give the snapshot applied before the room connects. */
export const SNAPSHOT_PREFLIGHT_ORIGIN = 'workspace-snapshot-preflight'

/** The tree's rows: what `loadSidebarRows` returns, without the tags (those are counted from document bodies). */
export interface WorkspaceTreeRows {
  readonly docs: readonly SidebarDocument[]
  readonly folders: readonly SidebarFolder[]
  readonly artifacts: readonly SidebarArtifact[]
}

type Entity = Record<string, unknown>

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function finite(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/** gardend's `js_truthy`. */
function truthy(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return value.length > 0
  return true
}

/** gardend's `ids::validate_local_id`: a row whose id is not one names no document, and the cell projects none. */
function localId(id: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(id)
}

/** gardend's `entity_id_value` for a parent: the bare id of a folder, however it was written (`…:folder:<id>`). */
function parentIdOf(value: unknown): string | null {
  const raw = text(value)
  if (!raw) return null
  const typed = /:(?:folder|artifact|doc|wire):([^:]+)$/.exec(raw)
  return typed ? typed[1]! : raw
}

/** An epoch (a number, or a string of one) or an ISO date, in milliseconds. */
function timestamp(value: unknown): number | undefined {
  const numeric = finite(value)
  if (numeric !== undefined) return numeric >= 0 ? numeric : undefined
  if (typeof value !== 'string') return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

function sourceFileOf(entity: Entity): SidebarDocumentSourceFile | null {
  const storageKey = text(entity.sf_storageKey)
  const originalFilename = text(entity.sf_originalFilename)
  const mimeType = text(entity.sf_mimeType)
  const sizeBytes = finite(entity.sf_sizeBytes)
  const fileType = text(entity.sf_fileType)
  const sourceFile: SidebarDocumentSourceFile = {
    ...(storageKey ? { storageKey } : {}),
    ...(originalFilename ? { originalFilename } : {}),
    ...(mimeType ? { mimeType } : {}),
    ...(sizeBytes === undefined ? {} : { sizeBytes }),
    ...(fileType ? { fileType } : {}),
  }
  return Object.keys(sourceFile).length > 0 ? sourceFile : null
}

/**
 * The tree's rows from the workspace's entities, by the cell's own rules: a trashed document is in no listing
 * (`workspaceEntitiesOf` leaves it out), a row whose id is not a local id is none, a missing name falls back as
 * the cell's does. `order` is the workspace's own number: the RDF projection keeps it as an `xsd:float`, which
 * rounds an epoch-millisecond order to the nearest ~100 s and so ties documents made within the same minutes.
 */
export function treeRowsFromEntities(state: Pick<WorkspaceEntityState, 'documents' | 'folders' | 'artifacts'>): WorkspaceTreeRows {
  const docs: SidebarDocument[] = []
  for (const [id, entity] of state.documents) {
    if (!localId(id) || entity.trashed === true) continue
    const order = finite(entity.order) ?? 0
    const createdAt = timestamp(entity.createdAt) ?? (order >= 1_000_000_000_000 ? order : undefined)
    const documentKind = text(entity.documentKind)
    docs.push({
      id,
      label: text(entity.title) ?? 'Untitled',
      parentId: parentIdOf(entity.parentId),
      order,
      ...(createdAt === undefined ? {} : { createdAt }),
      readOnly: truthy(entity.readOnly),
      sourceFile: sourceFileOf(entity),
      ...(documentKind ? { documentKind } : {}),
    })
  }
  const folders: SidebarFolder[] = []
  for (const [id, entity] of state.folders) {
    if (!id) continue
    folders.push({
      id,
      label: text(entity.name) ?? id,
      parentId: parentIdOf(entity.parentId),
      order: finite(entity.order) ?? 0,
      section: entity.section === 'artifacts' ? 'artifacts' : 'documents',
    })
  }
  const artifacts: SidebarArtifact[] = []
  for (const [id, entity] of state.artifacts) {
    if (!id) continue
    artifacts.push({
      id,
      label: text(entity.name) ?? text(entity.label) ?? id,
      parentId: parentIdOf(entity.parentId),
      order: finite(entity.order) ?? 0,
      mimeType: text(entity.mimeType) ?? 'application/octet-stream',
      status: text(entity.status) ?? 'ready',
      fileType: text(entity.fileType) ?? text(entity.sf_fileType) ?? null,
      ingestedDocumentId: text(entity.ingestedDocId) ?? null,
    })
  }
  const byOrder = <T extends { readonly order: number; readonly label: string; readonly id: string }>(left: T, right: T): number =>
    left.order - right.order || left.label.toLowerCase().localeCompare(right.label.toLowerCase()) || left.id.localeCompare(right.id)
  return { docs: docs.sort(byOrder), folders: folders.sort(byOrder), artifacts: artifacts.sort(byOrder) }
}

/** How long an intent the cell says it applied is still replayed while the room has not said anything since. */
export const APPLIED_INTENT_GRACE_MS = 2000

export interface IntentReplayClock {
  /** When the room last took an update from the cell (0: never). */
  readonly lastAuthorityUpdateAt: number
  /** The room is in step with the cell now. */
  readonly synchronized: boolean
  readonly now: number
}

/**
 * The page's own intents the room does not show yet, oldest first. `pending` and `accepted` ones the cell has
 * not applied. An `applied` one is in the cell's workspace, and the room's update carrying it travels beside the
 * answer that said so (two connections, either may arrive first): it is replayed until the room next speaks,
 * for a short grace while the room is in step (the update had come first), without limit while it is not.
 */
export function intentsNotInRoom(outbox: readonly SourceOutboxRecord[], clock: IntentReplayClock): SourceOutboxRecord[] {
  return outbox
    .filter(record => {
      if (record.status === 'pending' || record.status === 'accepted') return true
      if (record.status !== 'applied') return false
      if (clock.lastAuthorityUpdateAt > record.updatedAt) return false
      return !clock.synchronized || clock.now - record.updatedAt < APPLIED_INTENT_GRACE_MS
    })
    .sort((left, right) => left.createdAt - right.createdAt || left.key.localeCompare(right.key))
}

/** The tree's rows from the room's workspace, with the page's own not-yet-shown intents replayed on top. */
export function treeRowsFromWorkspace(
  doc: Y.Doc,
  outbox: readonly SourceOutboxRecord[] = [],
  clock: IntentReplayClock = { lastAuthorityUpdateAt: 0, synchronized: true, now: Date.now() },
): WorkspaceTreeRows {
  const state = workspaceEntitiesOf(doc)
  const replay = intentsNotInRoom(outbox, clock)
  if (replay.length > 0) replayWorkspaceIntents(state, replay)
  return treeRowsFromEntities(state)
}

/** A string that is equal for two row sets exactly when the tree drawn from them is the same. */
export function treeRowsSignature(rows: WorkspaceTreeRows): string {
  return JSON.stringify([rows.docs, rows.folders, rows.artifacts])
}

/** The cell's workspace as one update, with the graph's incarnation (the contract's `workspaceSnapshot`). */
export type WorkspaceSnapshotFetch = (graphId: string) => Promise<{ readonly update: Uint8Array; readonly incarnation: string }>

/** The page's visibility, as `document` gives it (absent in Node: always visible). */
export interface TreeVisibility {
  readonly visibilityState: DocumentVisibilityState
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}

export interface WorkspaceTreeOptions {
  readonly pool: Pick<EditorRoomPool, 'acquire'>
  readonly auth: Pick<AuthProvider, 'whenReady'>
  readonly graphId: string
  /**
   * The tree changed: it first has the cell's workspace, or a change there (anyone's) changed a row. One call
   * per burst. Not called for a change that leaves every row as it was (a body write moves `updatedAt`), and
   * held while the page is hidden: one call when it is shown again, if the rows differ then. (`rows()` is
   * always the newest; only the call to draw waits.) `first`: this is the tree arriving, not a change to it.
   */
  readonly onChange: (change: { readonly first: boolean }) => void
  /**
   * Ask the cell for its workspace directly. Used while the room is not in step (its connection is down, or
   * never came up), and by `catchUp()`. Without it the tree has the room only.
   */
  readonly fetchSnapshot?: WorkspaceSnapshotFetch
  /** The room is in step with the cell again after having lost it: changes may have been missed by others. */
  readonly onResync?: () => void
  /** Quiet time a burst is given to finish (default 30 ms). */
  readonly settleMs?: number
  /** The longest a steady stream of changes waits (default 250 ms). */
  readonly maxWaitMs?: number
  /** First wait before the cell is asked directly while the room is not in step (default 1 s; doubles to 30 s). */
  readonly outOfStepMs?: number
  /** Default: `document` when there is one. */
  readonly visibility?: TreeVisibility | null
  /** Told when the room cannot be opened, or the graph under this id is no longer the one that was opened. */
  readonly unavailable?: (error: unknown) => void
}

/** The tree's source for one graph in one session. */
export interface WorkspaceTree {
  /**
   * The tree has the cell's workspace (the room's snapshot or first sync, or a direct answer). It stays true:
   * a dropped connection leaves the newest workspace this page has seen, and a reconnect merges what it missed.
   */
  authoritative(): boolean
  /** The room is in step with the cell now. */
  synchronized(): boolean
  /** The rows now, with `outbox`'s not-yet-shown intents on top; null until `authoritative()`. */
  rows(outbox?: readonly SourceOutboxRecord[]): WorkspaceTreeRows | null
  /**
   * Resolves true once `authoritative()`; false if that has not happened within `timeoutMs`, or sooner when
   * neither the room nor the cell answers (a cold network loss), or the tree stopped.
   */
  ready(timeoutMs: number): Promise<boolean>
  /**
   * Bring the tree up to the cell's workspace as it is now (one request): after it resolves true, `rows()` has
   * everything the cell had applied when the request was answered. For a page that has just written through
   * another connection than the room's and reads the tree next. False when the cell did not answer.
   */
  catchUp(): Promise<boolean>
  /** Idempotent: releases the room lease and clears any pending call. */
  stop(): void
}

let nextTreeLease = 0

/**
 * Hold the graph's workspace room and read the tree from it. `onChange` says when to draw again; `rows()` is a
 * plain read (no request), so every reader in the page sees the same tree at the same moment.
 */
export function openWorkspaceTree(opts: WorkspaceTreeOptions): WorkspaceTree {
  const settleMs = Math.max(0, opts.settleMs ?? 30)
  const maxWaitMs = Math.max(settleMs, opts.maxWaitMs ?? 250)
  const outOfStepMs = Math.max(1, opts.outOfStepMs ?? 1000)
  const visibility = opts.visibility === undefined
    ? (typeof document === 'undefined' ? null : document)
    : opts.visibility
  const hidden = (): boolean => visibility?.visibilityState === 'hidden'
  let heldWhileHidden = false
  /** The tree's own copy of the workspace: merged into, read from, connected to nothing. */
  const workspace = new Y.Doc()
  let closed = false
  let release: (() => void) | null = null
  let authoritative = false
  let synchronized = false
  let everSynchronized = false
  let incarnation: string | null = null
  let lastAuthorityUpdateAt = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let firstHintAt: number | null = null
  let outOfStepTimer: ReturnType<typeof setTimeout> | null = null
  let outOfStepDelay = outOfStepMs
  const waiting = new Set<(ready: boolean) => void>()
  /** The rows last announced (without the page's intents: those are the shell's to notice). */
  let announced: string | null = null

  const read = (outbox: readonly SourceOutboxRecord[] = []): WorkspaceTreeRows | null => {
    if (closed || !authoritative) return null
    return treeRowsFromWorkspace(workspace, outbox, { lastAuthorityUpdateAt, synchronized, now: Date.now() })
  }

  const announce = (): void => {
    timer = null
    firstHintAt = null
    if (closed) return
    if (hidden()) {
      heldWhileHidden = true
      return
    }
    const rows = read()
    if (!rows) return
    const signature = treeRowsSignature(rows)
    if (signature === announced) return
    const first = announced === null
    announced = signature
    opts.onChange({ first })
  }

  const hint = (): void => {
    if (closed) return
    const now = Date.now()
    firstHintAt ??= now
    if (timer) clearTimeout(timer)
    timer = setTimeout(announce, Math.min(settleMs, Math.max(0, firstHintAt + maxWaitMs - now)))
  }

  const onVisibility = (): void => {
    if (closed || hidden() || !heldWhileHidden) return
    heldWhileHidden = false
    announce()
  }
  visibility?.addEventListener('visibilitychange', onVisibility)

  /** The tree holds the cell's workspace as it was at `at` (when the cell was asked, or when it spoke). */
  const becomeAuthoritative = (at: number = Date.now()): void => {
    if (closed) return
    lastAuthorityUpdateAt = Math.max(lastAuthorityUpdateAt, at)
    if (!authoritative) {
      authoritative = true
      for (const resolve of [...waiting]) resolve(true)
    }
    hint()
  }

  const catchUp = async (): Promise<boolean> => {
    if (closed || !opts.fetchSnapshot) return false
    // The answer holds at least what the cell had applied when it was asked; what it applied later it may not.
    const asked = Date.now()
    let snapshot: Awaited<ReturnType<WorkspaceSnapshotFetch>>
    try {
      snapshot = await opts.fetchSnapshot(opts.graphId)
    } catch {
      return false
    }
    if (closed) return false
    if (incarnation !== null && snapshot.incarnation !== incarnation) {
      // Another graph now answers to this id (deleted and made again). Its workspace is not merged into this one's.
      opts.unavailable?.(new Error(`workspace tree: graph ${opts.graphId} was replaced while it was open`))
      return false
    }
    try {
      // A never-written workspace arrives as zero bytes (an empty workspace), which Yjs does not decode.
      if (snapshot.update.byteLength > 0) Y.applyUpdate(workspace, snapshot.update, SNAPSHOT_PREFLIGHT_ORIGIN)
    } catch (error) {
      opts.unavailable?.(error)
      return false
    }
    incarnation = snapshot.incarnation
    becomeAuthoritative(asked)
    return true
  }

  const watchOutOfStep = (): void => {
    if (closed || outOfStepTimer || synchronized || !opts.fetchSnapshot) return
    outOfStepTimer = setTimeout(() => {
      outOfStepTimer = null
      if (closed || synchronized) return
      if (hidden()) {
        watchOutOfStep()
        return
      }
      outOfStepDelay = Math.min(outOfStepDelay * 2, 30_000)
      void catchUp().then(answered => {
        // The cell does not answer either: whoever waits for the first tree reads the local copy meanwhile.
        if (!answered && !authoritative) for (const resolve of [...waiting]) resolve(false)
      }).finally(watchOutOfStep)
    }, outOfStepDelay)
    ;(outOfStepTimer as unknown as { unref?: () => void }).unref?.()
  }

  for (const name of WORKSPACE_TREE_MAPS) workspace.getMap(name).observeDeep(hint)

  void opts.auth.whenReady().then(() => {
    if (closed) return
    const lease = opts.pool.acquire({ kind: 'workspace', graphId: opts.graphId }, `workspace-tree-${++nextTreeLease}`)
    const room = lease.provider.doc as Y.Doc
    // What the room already holds (another holder opened it first), then everything it takes from now on.
    Y.applyUpdate(workspace, Y.encodeStateAsUpdate(room), 'room')
    const onUpdate = (update: Uint8Array, origin: unknown, _doc: Y.Doc, transaction: Y.Transaction): void => {
      Y.applyUpdate(workspace, update, 'room')
      // A local transaction is this page's own write into the room (its `ui` map), not the cell speaking.
      if (transaction.local) return
      lastAuthorityUpdateAt = Date.now()
      // The snapshot the backend fetches from the cell before it connects the room is the cell's workspace.
      if (origin === SNAPSHOT_PREFLIGHT_ORIGIN) becomeAuthoritative()
    }
    room.on('update', onUpdate)
    const onLifecycle = (lifecycle: { readonly synchronized: boolean }): void => {
      const was = synchronized
      synchronized = lifecycle.synchronized
      if (synchronized) {
        if (outOfStepTimer) clearTimeout(outOfStepTimer)
        outOfStepTimer = null
        outOfStepDelay = outOfStepMs
        if (was) return
        // Just in step with the cell (a handshake ended): the tree has what the cell has. An empty workspace's
        // first sync is no update at all, and this is how it is known.
        becomeAuthoritative()
        if (everSynchronized) opts.onResync?.()
        everSynchronized = true
      } else {
        watchOutOfStep()
      }
    }
    const stopLifecycle = lease.provider.lifecycle.subscribe(onLifecycle)
    onLifecycle(lease.provider.lifecycle.get())
    // Another holder opened the room first: the cell's snapshot may already be in it, and its arrival was not
    // seen here. Whether what the room holds is the cell's workspace is one request to find out.
    if (!authoritative && Y.encodeStateVector(room).byteLength > 1) void catchUp()
    release = () => {
      stopLifecycle()
      room.off('update', onUpdate)
      lease.release()
    }
    if (closed) {
      release()
      release = null
    }
  }).catch(error => {
    if (closed) return
    opts.unavailable?.(error)
    // Without the room the cell can still be asked.
    watchOutOfStep()
  })

  return {
    authoritative: () => authoritative && !closed,
    synchronized: () => synchronized && !closed,
    rows: outbox => read(outbox),
    ready: timeoutMs => {
      if (closed) return Promise.resolve(false)
      if (authoritative) return Promise.resolve(true)
      return new Promise<boolean>(resolve => {
        const settle = (ready: boolean): void => {
          clearTimeout(timeout)
          waiting.delete(settle)
          resolve(ready)
        }
        const timeout = setTimeout(() => settle(false), Math.max(0, timeoutMs))
        waiting.add(settle)
      })
    },
    catchUp,
    stop: () => {
      if (closed) return
      closed = true
      if (timer) clearTimeout(timer)
      if (outOfStepTimer) clearTimeout(outOfStepTimer)
      timer = null
      outOfStepTimer = null
      for (const resolve of [...waiting]) resolve(false)
      visibility?.removeEventListener('visibilitychange', onVisibility)
      release?.()
      release = null
      workspace.destroy()
    },
  }
}
