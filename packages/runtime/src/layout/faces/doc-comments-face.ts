/**
 * doc-comments-face.ts: the Comments leaf. It needs a document and nothing
 * beside it: no open editor and no other leaf.
 *
 * What it shows and what it writes go through document-comments.ts. Choosing a
 * comment is said on the selection channel, and going to its passage is asked of
 * the page. A page that shows the same document lights the passage of the
 * comment that is pointed at, which it hears from the same reading.
 */
import { sameContextValue, t, type Disposer, type SelectedObject } from '@shrubbery/nucleus'
import type { ViewDescriptor } from '@shrubbery/nucleus/layout'
import type { CommentDraft, DocumentComments, DocumentCommentsLease, DocumentCommentsService } from '../../editor-services/document-comments.js'
import type { GraphIndexLease, GraphIndexService } from '../../editor-services/graph-index.js'
import type {
  WorkspaceComment,
  WorkspaceCommentCrossDetail,
  WorkspaceCommentDetail,
  WorkspaceCommentEditDetail,
  WorkspaceCommentHoverDetail,
  WorkspaceCommentResolveDetail,
} from '../../render-workspace.js'
import type { LeafHost } from '../leaf-host.js'
import { resourceKeyTuple } from '../resource-key.js'
import { noFaceParams, type DurableResourceAdapter, type FaceRegistration } from '../types.js'

export const DOC_COMMENTS_FACE_ID = 'doc.comments'
export const DOC_COMMENTS_RESOURCE_ADAPTER_ID = 'doc.comments.document-comments'
const PANEL_TAG = 'mn-comments-panel'

/** The members of `<mn-comments-panel>` that are used here; its package is above this one. */
interface CommentsPanel extends HTMLElement {
  comments: readonly WorkspaceComment[]
  hoveredCommentId: string | null
  crossView: 'original' | 'text' | null
  readOnly: boolean
  loading: boolean
  problem: string
  alone: boolean
  draft: CommentDraft | null
}

/** What a page with the document itself on it adds: an imported document has an original, and the text made from it. */
export interface DocCommentsPage {
  /** Say where each comment sits in the original. The same list when there is nothing to say. */
  place(graphId: string, documentId: string, comments: readonly WorkspaceComment[]): readonly WorkspaceComment[]
  /** The view that is not showing, for a comment to offer. Null when there is only one. */
  otherView(graphId: string, documentId: string): 'original' | 'text' | null
  showInOtherView(detail: WorkspaceCommentCrossDetail): void
  /** The person has deleted a comment here. `marked`: its passage was marked in the text. */
  deleted(graphId: string, documentId: string, commentId: string, marked: boolean): void
  /** Called when an answer of `place`, `otherView` or `canChange` may have changed. */
  subscribe(listener: () => void): Disposer
}

export interface DocCommentsResourceOptions {
  readonly comments: DocumentCommentsService
  /**
   * May the person write comments on this document? Required, so that no page offers a viewer Delete by omission.
   * A document whose text is read-only is commented on like any other, so that alone is no reason to say no.
   * An answer known at once is given at once; until a promised one comes, nothing that writes is offered.
   */
  readonly canChange: (graphId: string, documentId: string) => boolean | Promise<boolean>
  /** Names the document, says when it is renamed, and when to ask `canChange` again, as `page` does. */
  readonly graphIndexes?: GraphIndexService
  readonly page?: DocCommentsPage
}

export interface DocCommentsResource {
  readonly lease: DocumentCommentsLease
  readonly graph?: GraphIndexLease
  readonly page?: DocCommentsPage
  canChange(): boolean | Promise<boolean>
}

/** `options` as a function is asked at each load, for a page whose engine can change under it. */
export function createDocCommentsResourceAdapter(
  options: DocCommentsResourceOptions | (() => DocCommentsResourceOptions),
): DurableResourceAdapter<DocCommentsResource> {
  return {
    adapterId: DOC_COMMENTS_RESOURCE_ADAPTER_ID,
    shape: 'durable',
    accepts: (locator) => locator.kind === 'document',
    resourceKey(locator) {
      if (locator.kind !== 'document') throw new Error(`doc.comments: not a document (kind '${locator.kind}')`)
      return resourceKeyTuple('document', locator.graphId, locator.documentId)
    },
    async load(locator) {
      if (locator.kind !== 'document') throw new Error(`doc.comments: not a document (kind '${locator.kind}')`)
      const { graphId, documentId } = locator
      const { comments, canChange, graphIndexes, page } = typeof options === 'function' ? options() : options
      const lease = comments.acquire(graphId, documentId)
      let graph: GraphIndexLease | undefined
      try {
        graph = graphIndexes?.acquire(graphId)
      } catch (error) {
        lease.release()
        throw error
      }
      return {
        lease,
        ...(graph ? { graph } : {}),
        ...(page ? { page } : {}),
        canChange: () => canChange(graphId, documentId),
      }
    },
    dispose(value) {
      value.graph?.release()
      value.lease.release()
    },
  }
}

function createDocCommentsView(target: HTMLElement, first: DocCommentsResource, host: LeafHost) {
  const panel = document.createElement(PANEL_TAG) as CommentsPanel
  let resource = first
  let comments: DocumentComments = first.lease.comments
  let stops: Disposer[] = []
  let mayChange = false
  let asked = 0
  let choices = 0
  /** The comment chosen here, as the selection channel has it from this leaf. */
  let chosen: Extract<SelectedObject, { kind: 'comment' }> | null = null
  let disposed = false

  const choice = (next: typeof chosen): void => {
    if (chosen === next) return
    chosen = next
    host.publish({ selection: next })
  }
  /** Once something else is selected, the choice made here is over. Kept, it would come back at the next press in this leaf. */
  const heedSelection = (): void => {
    if (chosen && !sameContextValue(host.context.get('selection'), chosen)) choice(null)
  }

  const show = (): void => {
    const { graphId, documentId, list, ready, pointed, problem } = comments
    // A page with the document on it says itself what has become of it, and has always shown a list not yet read as an empty one.
    panel.loading = !ready && !resource.page
    panel.problem = problem === null || resource.page ? ''
      : problem === 'missing' ? t('This graph has no such document.')
      : t('This document cannot be reached now.')
    panel.setAttribute('aria-busy', String(!ready && problem === null))
    panel.comments = resource.page?.place(graphId, documentId, list) ?? list
    panel.crossView = resource.page?.otherView(graphId, documentId) ?? null
    panel.hoveredCommentId = pointed
    if (chosen && ready && !list.some(({ id }) => id === chosen?.commentId)) choice(null)
  }

  const showTitle = (): void => {
    host.setHeader({
      title: t('Comments'),
      icon: 'message-square',
      status: resource.graph?.index.entry(comments.documentId)?.title ?? comments.documentId,
    })
  }

  const askWhetherItMayChange = (): void => {
    const request = ++asked
    const settle = (answer: boolean): void => {
      if (disposed || request !== asked) return
      mayChange = answer
      panel.readOnly = !answer
    }
    const answer = resource.canChange()
    if (typeof answer === 'boolean') {
      settle(answer)
      return
    }
    answer.then(settle, (error: unknown) => {
      console.warn('[doc.comments] whether this document may be commented on is not known, so nothing that writes is offered', error)
      settle(false)
    })
  }

  const attach = (next: DocCommentsResource): void => {
    for (const stop of stops) stop()
    resource = next
    comments = next.lease.comments
    mayChange = false
    panel.readOnly = true
    panel.alone = !next.page
    const index = next.graph?.index
    stops = [
      comments.subscribe(show),
      ...(next.page ? [next.page.subscribe(() => {
        show()
        // Whose graph this is, and as whom it is read, can be learnt after the document has been drawn.
        askWhetherItMayChange()
      })] : []),
      ...(index ? [index.subscribe(() => {
        showTitle()
        askWhetherItMayChange()
      })] : []),
    ]
    askWhetherItMayChange()
    showTitle()
    show()
    panel.draft = comments.draft
  }

  function choose({ id, comment }: WorkspaceCommentDetail): void {
    const { graphId, documentId } = comments
    const at = { commentId: id, ...(comment.blockId ? { blockId: comment.blockId } : {}) }
    const from = comments
    const request = ++choices
    comments.point(id)
    // The page shows the passage, and arriving there can select the document: what is chosen is said after that. It may
    // take a turn of the page that puts this leaf away, and then it is the page that says it.
    void host.navigation.open({ target: { kind: 'document', graphId, documentId }, at, origin: 'comments' }).then(() => {
      if (disposed || request !== choices || comments !== from) return
      // While the original shows, the comment is found on it, and the text that it could be selected in is not there.
      if (resource.page?.otherView(graphId, documentId) === 'text') return
      choice({ kind: 'comment', graphId, documentId, ...at })
      heedSelection()
    })
  }

  /** Answered here, so it goes no further. */
  const answer = <T>(name: string, handle: (detail: T) => void): void => {
    panel.addEventListener(name, (event) => {
      event.stopPropagation()
      handle((event as CustomEvent<T>).detail)
    })
  }
  answer<WorkspaceCommentDetail>('mn-comment-select', choose)
  answer<WorkspaceCommentHoverDetail>('mn-comment-hover', ({ id }) => comments.point(id))
  answer<WorkspaceCommentCrossDetail>('mn-comment-cross', (detail) => resource.page?.showInOtherView(detail))
  answer<WorkspaceCommentEditDetail>('mn-comment-edit', ({ id, text }) => {
    if (mayChange) comments.edit(id, text)
  })
  answer<WorkspaceCommentResolveDetail>('mn-comment-resolve', ({ id, resolved }) => {
    if (mayChange) comments.resolve(id, resolved)
  })
  answer<WorkspaceCommentDetail>('mn-comment-delete', ({ id }) => {
    if (!mayChange) return
    const { graphId, documentId } = comments
    const { marked } = comments.remove(id)
    resource.page?.deleted(graphId, documentId, id, marked)
  })

  host.context.subscribe('selection', heedSelection)
  attach(first)
  target.replaceChildren(panel)

  return {
    attach(next: DocCommentsResource): void {
      comments.draft = panel.draft
      choice(null)
      attach(next)
    },
    focus(): boolean {
      const control = panel.shadowRoot?.querySelector<HTMLElement>('textarea, button')
      control?.focus()
      return control != null
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      for (const stop of stops) stop()
      // Taking a field that has the keyboard off the page makes some browsers leave it, which saves its words.
      panel.remove()
      comments.draft = panel.draft
    },
  }
}

/**
 * `loadPanel` registers `<mn-comments-panel>`: this package cannot depend on the one that holds it, and a leaf whose
 * element nobody loaded is a blank box. `emptyElement`: for a pane that shows the empty panel itself when nothing is open.
 */
export function createDocCommentsFace(
  { loadPanel, emptyElement }: { readonly loadPanel: () => Promise<unknown> } & Pick<FaceRegistration, 'emptyElement'>,
): FaceRegistration {
  return {
    faceId: DOC_COMMENTS_FACE_ID,
    persistence: 'persistent-relocatable',
    resourceAdapterId: DOC_COMMENTS_RESOURCE_ADAPTER_ID,
    accepts: (locator) => locator.kind === 'document',
    follows: ['active-document'],
    emptyText: () => t('Open a document to see its comments.'),
    ...(emptyElement ? { emptyElement } : {}),
    paramsSchema: noFaceParams,
    // The panel scrolls its own list.
    constraints: () => ({ minWidth: 120, minHeight: 80, overflow: 'clip' }),
    async mount({ target, descriptor, lease, host }) {
      await loadPanel()
      if (!customElements.get(PANEL_TAG)) throw new Error(`doc.comments: loadPanel did not define <${PANEL_TAG}>`)
      let shown: ViewDescriptor = descriptor
      const view = createDocCommentsView(target, lease.value as DocCommentsResource, host)
      return {
        focus: view.focus,
        blur() {},
        resize() {},
        serialize: () => shown,
        rebind(next, moved) {
          shown = moved
          view.attach(next.value as DocCommentsResource)
          return true
        },
        dispose: view.dispose,
      }
    },
  }
}
