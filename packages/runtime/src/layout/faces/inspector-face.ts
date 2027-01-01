/**
 * inspector-face.ts: the Inspector leaf. It says what a thing is and what it is
 * connected to, and needs nothing beside it: no open editor and no other leaf.
 *
 * Its subject is what is selected, and with nothing selected the open document:
 * one following, of `selection`, that falls back to `active-document`, as the
 * registration below declares. Titles and kinds come from the graph index. The
 * wires, comments and backlinks shown are those of one document, read through
 * the services the Wires and Comments leaves read through. A row that is chosen
 * is given to the page to keep where there is one, and said on the selection
 * channel where the leaf is alone.
 */
import { resourceForChannel, sameContextValue, t, type Disposer, type SelectedObject } from '@shrubbery/nucleus'
import type { ConcreteResourceLocator, ResourceLocator, ViewDescriptor } from '@shrubbery/nucleus/layout'
import type { DocumentComments, DocumentCommentsService } from '../../editor-services/document-comments.js'
import { openingOfBacklink } from '../../editor-services/document-links.js'
import type { DocumentWires, DocumentWiresService } from '../../editor-services/document-wires.js'
import type { GraphIndexLease, GraphIndexService } from '../../editor-services/graph-index.js'
import type { WireBundle, WireSummary } from '../../editor-services/wire-bundle-service.js'
import type {
  WorkspaceInspectorAction,
  WorkspaceInspectorActionDetail,
  WorkspaceInspectorModel,
  WorkspaceInspectorRelationOpenDetail,
} from '../../render-workspace.js'
import type { WbBacklink } from '../../whiteboard/semantic-types.js'
import type { LeafHost } from '../leaf-host.js'
import { locatorKey } from '../resource-key.js'
import { noFaceParams, type DurableResourceAdapter, type FaceRegistration } from '../types.js'
import { backlinkRowId, projectInspectorActions, projectInspectorModel, type InspectorProjectionInput } from './inspector-projection.js'

export const INSPECTOR_FACE_ID = 'inspector'
export const INSPECTOR_RESOURCE_ADAPTER_ID = 'inspector.facts'
const PANEL_TAG = 'mn-inspector'
/** The face a board is opened with, for a backlink that knows its source is one before the sidebar does. */
const WHITEBOARD_FACE_ID = 'garden.whiteboard'

/** What the Inspector can be about. A graph is the workspace itself, not an object in it. */
export type InspectorSubject = Extract<ConcreteResourceLocator, { kind: 'document' | 'comment' | 'block' | 'wire' | 'graph' | 'folder' | 'artifact' }>

const SUBJECT_KINDS: ReadonlySet<string> = new Set(['document', 'comment', 'block', 'wire', 'folder', 'artifact'])
const isSubject = (locator: ResourceLocator): locator is InspectorSubject =>
  locator.kind === 'graph' ? locator.subjectIri === undefined : SUBJECT_KINDS.has(locator.kind)

/** The members of `<mn-inspector>` that are used here; its package is above this one. */
interface InspectorPanel extends HTMLElement {
  model: WorkspaceInspectorModel | null
  actions: readonly WorkspaceInspectorAction[]
  showClose: boolean
  problem: string
}

/** Who links to a document, as `get_backlinks` says. `forget` drops what is remembered, so that the next reading asks again. */
export interface InspectorBacklinks {
  read(target: { readonly graphId: string; readonly documentId: string }): Promise<readonly WbBacklink[]>
  forget(graphId?: string): void
}

/** What a page with documents on it adds. */
export interface InspectorPage {
  /** The way back from an object that is opened from here. */
  back(): { readonly label: string; onBack(): void } | null
  /** This leaf is about to ask for a document: what the page has drawn over its documents is put away. */
  leaving(): void
  /** The person has deleted a comment here. `marked`: its passage was marked in the text. */
  deleted(graphId: string, documentId: string, commentId: string, marked: boolean): void
  /**
   * A row has been chosen here. The page keeps what is selected in it: the choice is then still made after this leaf
   * has been put away and shown again, which a leaf's own word on the channel is not.
   */
  select(selection: SelectedObject): void
}

export interface InspectorResourceOptions {
  readonly graphIndexes: GraphIndexService
  readonly wires: DocumentWiresService
  readonly comments: DocumentCommentsService
  /** Null where nothing reads them: "Linked from" is then not shown. */
  readonly backlinks: InspectorBacklinks | null
  /**
   * May the person change this document's comments? Required, so that no page offers a viewer Delete by omission.
   * An answer known at once is given at once; until a promised one comes, nothing that writes is offered.
   *
   * It is asked for what is offered when a document is taken and when the graph's index changes, and asked again by
   * the handler at the moment of each act. It is not asked at each drawing of the page: an answer that changes while
   * one comment stays shown can leave an action offered, or not offered, until the subject changes, and the handler
   * refuses it all the same.
   */
  readonly canChange: (graphId: string, documentId: string) => boolean | Promise<boolean>
  readonly page?: InspectorPage
}

/** The wires and comments of one document, held until released. */
export interface InspectorDocument {
  readonly documentId: string
  readonly wires: DocumentWires
  readonly comments: DocumentComments
  release(): void
}

export interface InspectorResource {
  readonly subject: InspectorSubject
  readonly graph: GraphIndexLease
  readonly backlinks: InspectorBacklinks | null
  readonly page?: InspectorPage
  /** Whoever opens a document releases it. */
  open(documentId: string): InspectorDocument
  canChange(documentId: string): boolean | Promise<boolean>
}

/** `options` as a function is asked at each load, for a page whose engine can change under it. */
export function createInspectorResourceAdapter(
  options: InspectorResourceOptions | (() => InspectorResourceOptions),
): DurableResourceAdapter<InspectorResource> {
  return {
    adapterId: INSPECTOR_RESOURCE_ADAPTER_ID,
    shape: 'durable',
    accepts: isSubject,
    resourceKey(locator) {
      if (!isSubject(locator)) throw new Error(`inspector: nothing it can be about (kind '${locator.kind}')`)
      return locatorKey(locator)
    },
    async load(locator) {
      if (!isSubject(locator)) throw new Error(`inspector: nothing it can be about (kind '${locator.kind}')`)
      const { graphId } = locator
      const { graphIndexes, wires, comments, backlinks, canChange, page } = typeof options === 'function' ? options() : options
      return {
        subject: locator,
        graph: graphIndexes.acquire(graphId),
        backlinks,
        ...(page ? { page } : {}),
        open(documentId) {
          const held = wires.acquire(graphId, documentId)
          try {
            const read = comments.acquire(graphId, documentId)
            return {
              documentId,
              wires: held.wires,
              comments: read.comments,
              release() {
                read.release()
                held.release()
              },
            }
          } catch (error) {
            held.release()
            throw error
          }
        },
        canChange: (documentId) => canChange(graphId, documentId),
      }
    },
    dispose(value) {
      value.graph.release()
    },
  }
}

function createInspectorView(target: HTMLElement, first: InspectorResource, host: LeafHost) {
  const panel = document.createElement(PANEL_TAG) as InspectorPanel
  let resource = first
  /** The document whose wires, comments and backlinks are read now. */
  let held: InspectorDocument | null = null
  let heldStops: Disposer[] = []
  /** Who links to it. Null until read. */
  let linkedFrom: readonly WbBacklink[] | null = null
  let reading = false
  let reads = 0
  let wiresRead = false
  let lastBundle: WireBundle | null = null
  let hadProblem = false
  let stops: Disposer[] = []
  let mayChange = false
  let asked = 0
  let choices = 0
  /** What was chosen here, as the selection channel has it from this leaf. A leaf in a page says nothing there. */
  let chosen: SelectedObject | null = null
  let disposed = false

  const choice = (next: SelectedObject | null): void => {
    if (chosen === next) return
    chosen = next
    host.publish({ selection: next })
  }
  /**
   * Once something else is selected, the choice said here is over. Beside another leaf that shares these hosts it
   * would otherwise be said again when this one is next pressed; the Comments leaf withdraws its own in the same way.
   */
  const heedSelection = (): void => {
    if (chosen && !sameContextValue(host.context.get('selection'), chosen)) choice(null)
  }
  /** A row is chosen: the page keeps the choice, and alone the leaf says it. */
  const choose = (selection: SelectedObject): void => {
    const { page } = resource
    if (page) page.select(selection)
    else choice(selection)
  }

  /** The subject as a selection: the selection itself while it is the subject, which may say more than a locator can. */
  const selected = (): SelectedObject => {
    const { subject, graph: { index } } = resource
    const selection = host.context.get('selection')
    const named = selection && resourceForChannel('selection', selection)
    if (selection && named && locatorKey(named) === locatorKey(subject)) return selection
    if (subject.kind === 'folder') {
      const title = index.entry(subject.folderId)?.title
      return { ...subject, ...(title ? { label: title } : {}) }
    }
    if (subject.kind === 'artifact') {
      const entry = index.entry(subject.artifactId)
      return entry?.kind === 'artifact'
        ? { ...subject, label: entry.title, mimeType: entry.mimeType, status: entry.status }
        : { ...subject, ...(entry?.title ? { label: entry.title } : {}) }
    }
    return subject
  }

  /**
   * The document to read. A page with documents on it has always shown the connections of the open one, and of no
   * other: a thing of another document is named, and no more. Alone, the subject's own document is read. A wire
   * does not say which document it is of, so it is looked for among the open document's.
   */
  const documentToRead = (): string | null => {
    const { subject } = resource
    if (subject.kind === 'graph' || subject.kind === 'folder' || subject.kind === 'artifact') return null
    const open = host.context.get('active-document')
    const openId = open && open.graphId === subject.graphId ? open.documentId : null
    if (subject.kind === 'wire') return openId
    if (resource.page) return openId === subject.documentId ? openId : null
    return subject.documentId
  }

  const input = (): InspectorProjectionInput => {
    const { subject, graph: { index } } = resource
    const documentId = held?.documentId ?? null
    const entry = documentId === null ? null : index.entry(documentId)
    const documentKind = entry?.kind === 'document' ? entry.documentKind : null
    return {
      selection: selected(),
      graphId: subject.graphId,
      graphTitle: subject.graphId,
      activeDocumentId: documentId,
      // A text document is named by its id here, as it always has been. A board has no id worth reading: its title names it.
      activeDocumentTitle: documentKind === 'whiteboard' ? entry?.title || documentId : documentId,
      activeDocumentKind: documentKind,
      titleOf: (id) => index.entry(id)?.title,
      wireBundle: held?.wires.bundle ?? null,
      comments: held?.comments.list ?? [],
      commentsClosed: !mayChange,
      ...(linkedFrom ? { backlinks: linkedFrom } : {}),
    }
  }

  const show = (): void => {
    if (disposed) return
    const { subject } = resource
    // The document that is read may not be there, or not be reached. It is said of a subject that is of that document.
    const trouble = held?.comments.problem ?? null
    const problem = subject.kind === 'wire' ? null : trouble
    // A page with the document on it says itself what has become of it.
    panel.problem = problem === null || resource.page ? ''
      : problem === 'missing' ? t('This graph has no such document.')
      : t('This document cannot be reached now.')
    const settled = held === null || trouble !== null || (held.comments.ready && wiresRead && !reading)
    panel.setAttribute('aria-busy', String(!settled))
    const facts = input()
    const model = projectInspectorModel(facts)
    panel.model = model
    panel.actions = projectInspectorActions(facts)
    host.setHeader({ title: t('Inspector'), icon: 'info', ...(model ? { status: model.identity.title } : {}) })
    // A document that was not there has appeared: its wires and who links to it were asked for too early.
    if (hadProblem && problem === null && held) {
      void held.wires.refresh()
      readLinkedFrom(true)
    }
    hadProblem = problem !== null
  }

  function readLinkedFrom(again: boolean): void {
    const { backlinks, subject: { graphId } } = resource
    const about = held
    if (!backlinks || !about) return
    const request = ++reads
    if (again) backlinks.forget(graphId)
    reading = true
    const current = (): boolean => !disposed && request === reads && held === about
    backlinks.read({ graphId, documentId: about.documentId }).then((rows) => {
      if (current()) linkedFrom = rows
    }, (error: unknown) => {
      console.warn('[inspector] who links here is unread', error)
    }).finally(() => {
      if (!current()) return
      reading = false
      show()
    })
  }

  const askWhetherItMayChange = (): void => {
    const request = ++asked
    const settle = (answer: boolean): void => {
      if (disposed || request !== asked || mayChange === answer) return
      mayChange = answer
      show()
    }
    if (!held) {
      settle(false)
      return
    }
    const answer = resource.canChange(held.documentId)
    if (typeof answer === 'boolean') {
      settle(answer)
      return
    }
    answer.then(settle, (error: unknown) => {
      console.warn('[inspector] whether this document may be changed is not known, so nothing that writes is offered', error)
      settle(false)
    })
  }

  /** Take the document to read now and let go of the one that was read. In that order: the same document is then not read twice. */
  const take = (documentId: string | null): void => {
    const before = held
    for (const stop of heldStops) stop()
    held = null
    heldStops = []
    linkedFrom = null
    reading = false
    reads += 1
    wiresRead = false
    lastBundle = null
    hadProblem = false
    mayChange = false
    try {
      if (documentId === null) return
      const next = resource.open(documentId)
      held = next
      lastBundle = next.wires.bundle
      heldStops = [
        next.comments.subscribe(show),
        next.wires.subscribe(() => {
          const { bundle } = next.wires
          // Wires that change can change who links here.
          if (lastBundle && bundle && bundle !== lastBundle) readLinkedFrom(true)
          lastBundle = bundle
          show()
        }),
      ]
      void next.wires.ready.then(() => {
        if (held !== next) return
        wiresRead = true
        lastBundle = next.wires.bundle
        show()
      })
      readLinkedFrom(false)
    } finally {
      before?.release()
    }
  }

  const refresh = (): void => {
    const documentId = documentToRead()
    if ((held?.documentId ?? null) !== documentId) take(documentId)
    askWhetherItMayChange()
    show()
  }

  const attach = (next: InspectorResource): void => {
    for (const stop of stops) stop()
    resource = next
    panel.showClose = next.page !== undefined
    stops = [next.graph.index.subscribe(refresh)]
    take(documentToRead())
    askWhetherItMayChange()
    show()
  }

  function chooseComment(commentId: string): void {
    const about = held
    const comment = about?.comments.list.find(({ id }) => id === commentId)
    if (!about || !comment) return
    const { graphId } = resource.subject
    const { documentId } = about
    const at = { commentId, ...(comment.blockId ? { blockId: comment.blockId } : {}) }
    const request = ++choices
    about.comments.point(commentId)
    // The page shows the passage, and arriving there can select the document: what is chosen is said after that.
    void host.navigation.open({ target: { kind: 'document', graphId, documentId }, at, origin: 'inspector' }).then(() => {
      if (disposed || request !== choices || held !== about) return
      choose({ kind: 'comment', graphId, documentId, ...at })
      heedSelection()
    })
  }

  function openRelation({ groupKey, id }: WorkspaceInspectorRelationOpenDetail): void {
    const about = held
    if (!about) return
    const { subject: { graphId }, graph: { index }, page } = resource
    if (groupKey === 'comments') {
      chooseComment(id)
    } else if (groupKey === 'linked-from') {
      const row = linkedFrom?.find((candidate) => backlinkRowId(candidate) === id)
      if (!row) return
      const opening = openingOfBacklink(row, (documentId) => {
        const entry = index.entry(documentId)
        return entry?.kind === 'document' ? entry.documentKind : null
      })
      page?.leaving()
      void host.navigation.open({
        target: { kind: 'document', graphId, documentId: opening.documentId },
        ...(opening.surface === 'board' ? { view: { faceId: WHITEBOARD_FACE_ID } } : opening.blockId ? { at: { blockId: opening.blockId } } : {}),
        origin: 'inspector',
      })
    } else if (groupKey === 'drawn-on') {
      const boardId = id.startsWith('board:') ? id.slice('board:'.length) : ''
      if (boardId) void host.navigation.open({ target: { kind: 'document', graphId, documentId: boardId }, origin: 'inspector' })
    } else if (groupKey === 'wires' || groupKey === 'backlinks') {
      const bundle = about.wires.bundle
      const wire = [...(bundle?.outgoingWires ?? []), ...(bundle?.incomingWires ?? [])]
        .find((candidate) => candidate.id === id) as (WireSummary & { readonly otherIri?: string | null }) | undefined
      // A wire that reaches an object opens the object's page.
      if (wire?.otherIri && !wire.otherDocumentId) {
        void host.navigation.open({
          target: { kind: 'graph', graphId: wire.otherGraphId || graphId, subjectIri: wire.otherIri },
          ...(page ? { back: page.back() } : {}),
          origin: 'inspector',
        })
        return
      }
      choose({ kind: 'wire', graphId, wireId: id })
    }
  }

  /**
   * An action is refused where the person may not change the document. That is asked now, of whoever knows, and not
   * taken from what the panel was told when it was drawn.
   */
  function act({ id }: WorkspaceInspectorActionDetail): void {
    const { subject, page } = resource
    const about = held
    if (subject.kind !== 'comment' || !about || about.documentId !== subject.documentId) return
    const perform = (): void => {
      const comment = about.comments.list.find((candidate) => candidate.id === subject.commentId)
      if (!comment) return
      if (id === 'comment.resolve') {
        about.comments.resolve(comment.id, !comment.resolved)
      } else if (id === 'comment.delete') {
        const { marked } = about.comments.remove(comment.id)
        page?.deleted(subject.graphId, about.documentId, comment.id, marked)
      }
    }
    const allowed = resource.canChange(about.documentId)
    if (typeof allowed === 'boolean') {
      if (allowed) perform()
      return
    }
    allowed.then((yes) => {
      // An answer that comes later is acted on only while the same comment is still shown.
      if (yes && !disposed && held === about && resource.subject === subject) perform()
    }, (error: unknown) => {
      console.warn('[inspector] whether this document may be changed is not known, so nothing was done', error)
    })
  }

  /** Answered here, so it goes no further. Closing is not: the page that put the Inspector there takes it away. */
  const answer = <T>(name: string, handle: (detail: T) => void): void => {
    panel.addEventListener(name, (event) => {
      event.stopPropagation()
      handle((event as CustomEvent<T>).detail)
    })
  }
  answer<WorkspaceInspectorRelationOpenDetail>('mn-inspector-relation-open', openRelation)
  answer<WorkspaceInspectorActionDetail>('mn-inspector-action', act)

  const unsubscribe = [
    host.context.subscribe('selection', () => {
      heedSelection()
      show()
    }),
    host.context.subscribe('active-document', refresh),
  ]
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    for (const stop of [...unsubscribe, ...stops, ...heldStops]) stop()
    held?.release()
    held = null
    panel.remove()
  }
  // A first read that throws leaves nothing subscribed and nothing held: no view is returned to dispose of later.
  try {
    attach(first)
  } catch (error) {
    dispose()
    throw error
  }
  target.replaceChildren(panel)

  return {
    attach(next: InspectorResource): void {
      attach(next)
      heedSelection()
    },
    focus(): boolean {
      const control = panel.shadowRoot?.querySelector<HTMLElement>('button')
      control?.focus()
      return control != null
    },
    dispose,
  }
}

/**
 * `loadPanel` registers `<mn-inspector>`: this package cannot depend on the one that holds it, and a leaf whose
 * element nobody loaded is a blank box. `emptyElement`: for a pane that shows the empty panel itself when there is
 * nothing to inspect.
 */
export function createInspectorFace(
  { loadPanel, emptyElement }: { readonly loadPanel: () => Promise<unknown> } & Pick<FaceRegistration, 'emptyElement'>,
): FaceRegistration {
  return {
    faceId: INSPECTOR_FACE_ID,
    persistence: 'persistent-relocatable',
    resourceAdapterId: INSPECTOR_RESOURCE_ADAPTER_ID,
    accepts: isSubject,
    follows: ['selection', 'active-document'],
    // One following with a fallback: what is selected, and with nothing selected the open document.
    followsElse: { channel: 'selection', fallback: 'active-document' },
    emptyText: () => t('Nothing to inspect.'),
    ...(emptyElement ? { emptyElement } : {}),
    paramsSchema: noFaceParams,
    // The panel scrolls its own body.
    constraints: () => ({ minWidth: 120, minHeight: 80, overflow: 'clip' }),
    async mount({ target, descriptor, lease, host }) {
      await loadPanel()
      if (!customElements.get(PANEL_TAG)) throw new Error(`inspector: loadPanel did not define <${PANEL_TAG}>`)
      let shown: ViewDescriptor = descriptor
      const view = createInspectorView(target, lease.value as InspectorResource, host)
      return {
        focus: view.focus,
        blur() {},
        resize() {},
        serialize: () => shown,
        rebind(next, moved) {
          shown = moved
          view.attach(next.value as InspectorResource)
          return true
        },
        dispose: view.dispose,
      }
    },
  }
}
