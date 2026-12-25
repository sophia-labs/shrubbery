/**
 * doc-history-face.ts: the Version history leaf. It needs a document and
 * nothing beside it: no open editor, no other leaf.
 *
 * Both sides of a comparison are read from the engine through one function
 * (document-history-service.ts). The document's room is leased only to hear that
 * it changed. An editor is loaded only to restore a version so old that the
 * engine keeps no stored document for it.
 */
import { t, type Disposer } from '@shrubbery/nucleus'
import type { ViewDescriptor } from '@shrubbery/nucleus/layout'
import type { Doc as YDoc } from 'yjs'
import type { EditorRoomLease, EditorRoomPool } from '../../collab/editor-room-pool.js'
import { NoteChangedSinceHistoryOpened } from '../../editor-services/document-history-restore.js'
import {
  historyStandpoint,
  readVersionPair,
  versionTimeInWords,
  type DocumentHistoryService,
} from '../../editor-services/document-history-service.js'
import type { GraphIndexLease, GraphIndexService } from '../../editor-services/graph-index.js'
import type {
  DocHistoryCursorDetail,
  DocHistoryDiffStyle,
  DocHistoryDiffStyleDetail,
  DocHistoryFocusedSide,
  DocHistorySnapshot,
  DocHistorySnapshotDetail,
  DocHistoryStatus,
} from '../../render-workspace.js'
import type { LeafHost } from '../leaf-host.js'
import { resourceKeyTuple } from '../resource-key.js'
import { closedParamsSchema, type DurableResourceAdapter, type FaceRegistration } from '../types.js'

export const DOC_HISTORY_FACE_ID = 'doc.history'
export const DOC_HISTORY_RESOURCE_ADAPTER_ID = 'doc.history.snapshot-service'

export interface DocHistoryParams {
  /** How many versions to list. Default 200. */
  readonly snapshotLimit?: number
  /** Open at the newest version from before this moment (epoch milliseconds). */
  readonly before?: number
}

export interface DocHistoryResource {
  readonly graphId: string
  readonly documentId: string
  readonly history: DocumentHistoryService
  readonly room: EditorRoomLease
  /** Names the document, and says when it is renamed. */
  readonly graph?: GraphIndexLease
  /**
   * Asked at each load, where false hides everything that writes, and again by the handler at the moment of each act:
   * what was drawn when the document could be changed is refused once it cannot.
   */
  canChange(): Promise<boolean>
  /** The document changed, here or elsewhere. Called for every change, before the engine may have stored it. */
  onLiveChange(listener: () => void): Disposer
}

export interface DocHistoryResourceOptions {
  readonly pool: Pick<EditorRoomPool, 'acquire'>
  readonly history: DocumentHistoryService
  /** May the person change this document? Required, so that no page offers a viewer Restore by omission. */
  readonly canChange: (graphId: string, documentId: string) => Promise<boolean>
  /** Without one, the leaf knows the title only as it was when it last read the document. */
  readonly graphIndexes?: GraphIndexService
}

/** A fresh room attachment per load: a reacquired key must not meet the one being released. */
let nextAttachment = 0

/** `options` as a function is asked at each load, for a page whose engine can change under it. */
export function createDocHistoryResourceAdapter(
  options: DocHistoryResourceOptions | (() => DocHistoryResourceOptions),
): DurableResourceAdapter<DocHistoryResource> {
  const keyOf: DurableResourceAdapter<DocHistoryResource>['resourceKey'] = (locator) => {
    if (locator.kind !== 'document') throw new Error(`doc.history: not a document (kind '${locator.kind}')`)
    return resourceKeyTuple('document', locator.graphId, locator.documentId)
  }
  return {
    adapterId: DOC_HISTORY_RESOURCE_ADAPTER_ID,
    shape: 'durable',
    accepts: (locator) => locator.kind === 'document',
    resourceKey: keyOf,
    async load(locator) {
      const attachment = `${keyOf(locator)}#dh#${nextAttachment++}`
      if (locator.kind !== 'document') throw new Error('unreachable: keyOf refuses every other kind')
      const { graphId, documentId } = locator
      const { pool, history, canChange, graphIndexes } = typeof options === 'function' ? options() : options
      const room = await pool.acquire({ kind: 'doc', graphId, docId: documentId }, attachment)
      return {
        graphId,
        documentId,
        history,
        room,
        ...(graphIndexes ? { graph: graphIndexes.acquire(graphId) } : {}),
        canChange: () => canChange(graphId, documentId),
        onLiveChange(listener) {
          // The contract hands a room's document over opaque; in this package it is always Yjs's.
          const doc = room.provider.doc as YDoc
          doc.on('update', listener)
          return () => doc.off('update', listener)
        },
      }
    },
    dispose(value) {
      value.graph?.release()
      value.room.release()
    },
  }
}

/** What the leaf sets on `<mn-doc-history-panel>`. This package cannot import the class. */
interface PanelProperties {
  status: DocHistoryStatus
  error: string
  snapshots: readonly DocHistorySnapshot[]
  totalCount: number | null
  olderId: string
  newerId: string
  focusedSide: DocHistoryFocusedSide
  olderText: string
  newerText: string
  diffStatus: DocHistoryStatus
  diffError: string
  diffStyle: DocHistoryDiffStyle
  beforeMissing: boolean
  readOnly: boolean
  /** A save, bookmark, delete or restore is under way. */
  busy: boolean
  actionError: string
}
const PANEL_TAG = 'mn-doc-history-panel'
type PanelElement = HTMLElement & PanelProperties

/** How long a document must be still before it is read again. */
const QUIET_MS = 1_000

/** A sentence a person can use, then the engine's own words. */
function explain(error: unknown, changeShown = false): string {
  const exact = (error instanceof Error ? error.message : String(error)).trim()
  const sentence = /graph not found/i.test(exact) ? t('There is no such graph here, or you may not open it.')
    : /document not found/i.test(exact) ? t('This graph has no such document.')
    : /snapshot not found/i.test(exact) ? t('This version is no longer kept.')
    : error instanceof NoteChangedSinceHistoryOpened
      ? changeShown
        ? t('The document changed after you opened its history. The comparison now shows it as it is. Look again before you restore.')
        : t('The document changed after you opened its history, and it could not be read again. Refresh before you restore.')
      : null
  return sentence ? `${sentence} (${exact})` : exact
}

interface KeptView {
  readonly olderId: string
  readonly newerId: string
  readonly diffStyle: DocHistoryDiffStyle
  /** The moment the leaf was opened at, when it was opened at one: the versions chosen belong to that opening. */
  readonly before?: number
}

/** Kept state can come from an address someone typed. */
function keptView(state: unknown): Partial<KeptView> {
  if (!state || typeof state !== 'object') return {}
  const { olderId, newerId, diffStyle, before } = state as Record<string, unknown>
  return {
    ...(typeof olderId === 'string' && olderId !== 'live' ? { olderId } : {}),
    ...(typeof newerId === 'string' && newerId ? { newerId } : {}),
    ...(diffStyle === 'split' || diffStyle === 'unified' ? { diffStyle } : {}),
    ...(typeof before === 'number' ? { before } : {}),
  }
}

function createDocHistoryView(
  target: HTMLElement,
  { graphId, documentId, history, room, graph, canChange, onLiveChange }: DocHistoryResource,
  { snapshotLimit = 200, before }: DocHistoryParams,
  host: LeafHost,
) {
  const panel = document.createElement(PANEL_TAG) as PanelElement
  panel.style.cssText = 'display:flex;width:100%;height:100%;min-height:0;'
  panel.setAttribute('aria-busy', 'true')

  let state: PanelProperties = {
    status: 'loading',
    error: '',
    snapshots: [],
    totalCount: null,
    olderId: '',
    newerId: 'live',
    focusedSide: 'older',
    olderText: '',
    newerText: '',
    diffStatus: 'idle',
    diffError: '',
    diffStyle: 'split',
    beforeMissing: false,
    readOnly: true,
    busy: false,
    actionError: '',
  }
  let titleRead = documentId
  const title = (): string => graph?.index.entry(documentId)?.title ?? titleRead
  /**
   * The revision of the document when its text was last on the screen: null before that, and again once it is known to
   * be another. A restore names it, and is refused if the document has moved since.
   */
  let seenRevision: number | null = null
  let disposed = false
  let listRequest = 0
  let diffRequest = 0
  let quiet: ReturnType<typeof setTimeout> | undefined

  const patch = (change: Partial<PanelProperties>): void => {
    state = { ...state, ...change }
    if (!disposed) Object.assign(panel, change)
  }
  Object.assign(panel, state)

  const showTitle = (): void => host.setHeader({
    title: t('Version history'),
    icon: 'history',
    status: title(),
    controls: [{ commandId: 'history.refresh', icon: 'refresh' }],
  })

  /** `opened`: read the document's title too, when neither side is the document as it is. */
  async function readDiff({ opened = false, silently = false } = {}): Promise<void> {
    const request = ++diffRequest
    const { olderId, newerId } = state
    if (!silently) patch({ diffStatus: olderId ? 'loading' : 'idle', diffError: '' })
    try {
      const pair = olderId ? await readVersionPair(history, graphId, documentId, olderId, newerId) : null
      const shown = pair && newerId === 'live' ? pair.newer : null
      const live = shown ?? (opened ? await history.text(graphId, documentId, 'live') : null)
      if (disposed || request !== diffRequest) return
      if (live?.title) titleRead = live.title
      showTitle()
      if (shown) seenRevision = shown.revision
      patch({
        olderText: pair?.older.text ?? '',
        newerText: pair?.newer.text ?? '',
        diffStatus: pair ? 'ready' : 'idle',
        diffError: '',
      })
    } catch (error) {
      if (!disposed && request === diffRequest) patch({ diffStatus: 'error', diffError: explain(error) })
    }
  }

  async function load({ opened = true, silently = false } = {}): Promise<void> {
    const request = ++listRequest
    if (!silently) patch({ status: 'loading', error: '' })
    try {
      const [{ snapshots, totalCount }, mayChange] = await Promise.all([
        history.list(graphId, documentId, Math.max(1, Math.min(500, Math.trunc(snapshotLimit)))),
        canChange(),
      ])
      if (disposed || request !== listRequest) return
      const kept = (id: string): boolean => snapshots.some((snapshot) => snapshot.id === id)
      const standpoint = historyStandpoint(snapshots, before)
      const olderId = kept(state.olderId) ? state.olderId : standpoint.olderId
      patch({
        status: 'ready',
        error: '',
        snapshots,
        totalCount,
        olderId,
        newerId: kept(state.newerId) ? state.newerId : 'live',
        beforeMissing: !olderId && standpoint.beforeMissing,
        readOnly: !mayChange,
      })
      await readDiff({ opened, silently })
    } catch (error) {
      if (!disposed && request === listRequest) patch({ status: 'error', error: explain(error), snapshots: [], totalCount: null })
    } finally {
      if (request === listRequest) panel.setAttribute('aria-busy', 'false')
    }
  }

  /** What was seen is out of date: the next comparison is with the document as it is. */
  function turnToLive(): void {
    seenRevision = null
    if (state.newerId === 'live') return
    patch({ newerId: 'live', diffStatus: 'loading' })
    host.viewStateChanged()
  }

  /**
   * May the document be changed now? Asked of whoever knows, at the moment of the act: the answer drawn at the last
   * load can be an old one. A refusal takes away what writes, and says so.
   */
  async function mayChangeNow(): Promise<boolean> {
    try {
      const may = await canChange()
      if (disposed) return false
      if (!may) patch({ readOnly: true, actionError: t('This document may no longer be changed.') })
      return may
    } catch (error) {
      // Not known is not a yes. What writes stays offered: the next act asks again.
      if (!disposed) patch({ actionError: explain(error) })
      return false
    }
  }

  async function act(work: () => Promise<unknown>): Promise<void> {
    if (disposed || state.readOnly || state.busy) return
    patch({ busy: true, actionError: '' })
    try {
      if (!await mayChangeNow()) return
      await work()
      await load({ silently: true })
    } catch (error) {
      if (error instanceof NoteChangedSinceHistoryOpened) {
        turnToLive()
        await load({ silently: true })
      }
      patch({ actionError: explain(error, seenRevision !== null) })
    } finally {
      patch({ busy: false })
    }
  }

  const versionInWords = (snapshotId: string): string => {
    const version = state.snapshots.find(({ id }) => id === snapshotId)
    const time = version ? versionTimeInWords(version.createdAt) : null
    return [version?.label, time].filter(Boolean).join(', ') || t('Unknown date')
  }

  const save = (): Promise<void> => act(() => history.save(graphId, documentId))

  const bookmark = (snapshotId: string): Promise<void> => act(() => history.bookmark(
    graphId,
    documentId,
    snapshotId,
    state.snapshots.find(({ id }) => id === snapshotId)?.label || t('Saved version'),
  ))

  async function remove(snapshotId: string): Promise<void> {
    // Asked before the question is put, so that nobody is asked about what will be refused, and again when it is done.
    if (state.readOnly || !await mayChangeNow()) return
    const sure = await host.confirm({
      title: t('Delete Saved Version'),
      message: t('Delete the version from {version}? This cannot be undone.', { version: versionInWords(snapshotId) }),
      confirmLabel: t('Delete'),
      cancelLabel: t('Cancel'),
      variant: 'danger',
    })
    if (sure) await act(() => history.remove(graphId, documentId, snapshotId))
  }

  const canRestore = (): boolean => !state.readOnly && !state.busy && state.status === 'ready' && state.olderId !== ''

  async function restore(): Promise<void> {
    if (!canRestore() || !await mayChangeNow()) return
    const snapshotId = state.olderId
    if (seenRevision === null) {
      patch({ busy: true, actionError: '' })
      turnToLive()
      await readDiff()
      patch({ busy: false })
    }
    const expectedRevision = seenRevision
    // Still unread: the comparison says why.
    if (expectedRevision === null || !canRestore() || state.olderId !== snapshotId) return
    const sure = await host.confirm({
      title: t('Restore Version'),
      message: t('confirm.restoreDocument', { name: title(), version: versionInWords(snapshotId) }),
      confirmLabel: t('Restore'),
      cancelLabel: t('Cancel'),
      variant: 'danger',
    })
    if (!sure) return
    await act(async () => {
      if (await history.restore({ graphId, documentId, snapshotId, expectedRevision }) === 'unavailable') {
        const { restoreHtmlThroughEditor } = await import('./doc-history-html-restore.js')
        const html = await history.html(graphId, documentId, snapshotId)
        if (disposed) return
        await restoreHtmlThroughEditor(target, room, {
          graphId,
          documentId,
          html,
          async mayWrite() {
            const { revision } = await history.text(graphId, documentId, 'live')
            if (revision !== expectedRevision) throw new NoteChangedSinceHistoryOpened(expectedRevision, revision)
            return !disposed
          },
        })
      }
      // The document is now another than the one seen.
      seenRevision = null
    })
  }

  const detailOf = <T>(event: Event): T => (event as CustomEvent<T>).detail
  panel.addEventListener('mn-doc-history-cursor-change', (event) => {
    const { olderId, newerId, focusedSide } = detailOf<DocHistoryCursorDetail>(event)
    const moved = olderId !== state.olderId || newerId !== state.newerId
    patch({ olderId: olderId === 'live' ? '' : olderId, newerId, focusedSide })
    if (!moved) return
    host.viewStateChanged()
    void readDiff()
  })
  panel.addEventListener('mn-doc-history-diff-style-change', (event) => {
    patch({ diffStyle: detailOf<DocHistoryDiffStyleDetail>(event).diffStyle })
    host.viewStateChanged()
  })
  panel.addEventListener('mn-doc-history-save-current', () => void save())
  panel.addEventListener('mn-doc-history-bookmark', (event) => void bookmark(detailOf<DocHistorySnapshotDetail>(event).snapshotId))
  panel.addEventListener('mn-doc-history-delete', (event) => void remove(detailOf<DocHistorySnapshotDetail>(event).snapshotId))
  panel.addEventListener('mn-doc-history-restore', () => void restore())

  const stopListening = onLiveChange(() => {
    clearTimeout(quiet)
    quiet = setTimeout(() => {
      if (state.status !== 'loading' && !state.busy) void load({ opened: false, silently: true })
    }, QUIET_MS)
  })

  let titleShown = title()
  const stopNaming = graph?.index.subscribe(() => {
    if (title() === titleShown) return
    titleShown = title()
    showTitle()
  })

  target.replaceChildren(panel)
  showTitle()
  void load()

  return {
    save,
    restore,
    canRestore,
    canChange: () => !state.readOnly,
    refresh: () => load(),
    focus: () => panel.focus(),
    kept: (): KeptView => ({
      olderId: state.olderId,
      newerId: state.newerId,
      diffStyle: state.diffStyle,
      ...(before === undefined ? {} : { before }),
    }),
    hydrate(value: unknown, sameSubject: boolean): void {
      const { olderId, newerId, diffStyle, before: keptBefore } = keptView(value)
      if (diffStyle) patch({ diffStyle })
      // Opened at another moment than the one these versions were chosen under, it stands where it was asked to.
      if (!sameSubject || keptBefore !== before) return
      patch({ ...(olderId ? { olderId } : {}), ...(newerId ? { newerId } : {}) })
      // The first load is usually still under way, and takes these up when it ends.
      if (state.status === 'ready') void load({ silently: true })
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      clearTimeout(quiet)
      stopListening()
      stopNaming?.()
      panel.remove()
    },
  }
}

/**
 * `loadPanel` registers `<mn-doc-history-panel>`: this package cannot depend on
 * the one that holds it, and a leaf whose element nobody loaded is a blank box.
 */
export function createDocHistoryFace({ loadPanel }: { readonly loadPanel: () => Promise<unknown> }): FaceRegistration {
  return {
    faceId: DOC_HISTORY_FACE_ID,
    persistence: 'persistent-relocatable',
    resourceAdapterId: DOC_HISTORY_RESOURCE_ADAPTER_ID,
    accepts: (locator) => locator.kind === 'document',
    follows: ['active-document'],
    emptyText: () => t('Open a document to see its versions.'),
    paramsSchema: closedParamsSchema({
      snapshotLimit: { type: 'number', optional: true },
      before: { type: 'number', optional: true },
    }),
    // The panel scrolls its own list and comparison.
    constraints: () => ({ minWidth: 320, minHeight: 220, overflow: 'clip' }),
    async mount({ target, descriptor, lease, host }) {
      await loadPanel()
      if (!customElements.get(PANEL_TAG)) throw new Error(`doc.history: loadPanel did not define <${PANEL_TAG}>`)
      const view = createDocHistoryView(target, lease.value as DocHistoryResource, (descriptor.params ?? {}) as DocHistoryParams, host)
      const category = t('History')
      host.registerCommands([
        { id: 'history.save-version', label: t('Save this version'), icon: 'save', category, surfaces: ['palette', 'toolbar'], when: view.canChange, run: view.save },
        { id: 'history.restore', label: t('Restore the selected version'), icon: 'rotate-ccw', category, surfaces: ['palette'], when: view.canRestore, run: view.restore },
        { id: 'history.refresh', label: t('Refresh'), icon: 'refresh', category, surfaces: ['palette', 'toolbar'], run: view.refresh },
      ])
      return {
        focus() {
          view.focus()
          return true
        },
        blur() {},
        resize() {},
        serialize: (): ViewDescriptor => descriptor,
        serializeViewState: view.kept,
        hydrateViewState: (state, { sameSubject }) => view.hydrate(state, sameSubject),
        dispose: view.dispose,
      }
    },
  }
}
