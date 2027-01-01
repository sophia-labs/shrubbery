/**
 * doc-outline-face.ts: the Outline leaf. It needs a document and nothing beside
 * it: no open editor and no other leaf.
 *
 * Its headings come from document-outline.ts. Going to one is asked of the page,
 * and which one the person is at is read from the `active-block` channel. The
 * commands above the list act on an editor, so they are there only where a page
 * says that it has one, and those that write only for a person who may write.
 *
 * It has no `rebind`: when the open document changes the panel is mounted again, and the frames are the same as with one.
 */
import { t, type Disposer } from '@shrubbery/nucleus'
import type { LiveOutlinerCommand } from '../../editor-host.js'
import type { DocumentOutlineLease, DocumentOutlineService, OutlineHeading } from '../../editor-services/document-outline.js'
import type { LeafHost } from '../leaf-host.js'
import { resourceKeyTuple } from '../resource-key.js'
import { noFaceParams, type DurableResourceAdapter, type FaceRegistration } from '../types.js'

export const DOC_OUTLINE_FACE_ID = 'doc.outline'
export const DOC_OUTLINE_RESOURCE_ADAPTER_ID = 'doc.outline.document-outline'
const PANEL_TAG = 'mn-document-outline'

/** The members of `<mn-document-outline>` that are used here; its package is above this one. */
interface OutlinePanel extends HTMLElement {
  headings: readonly OutlineHeading[]
  activeHeadingId: string | null
  documentOpen: boolean
  loading: boolean
  problem: string
  commands: readonly LiveOutlinerCommand[]
  commandsDisabled: boolean
}

/** A fold is kept in the document, so folding writes. Zooming and selecting do not. */
const WRITES = ['toggleCollapse', 'collapseAll', 'expandAll', 'moveUp', 'moveDown'] as const satisfies readonly LiveOutlinerCommand[]
const LOOKS = ['selectParent', 'selectAll', 'zoomIn', 'zoomOut'] as const satisfies readonly LiveOutlinerCommand[]
const ALL: readonly LiveOutlinerCommand[] = [...WRITES, ...LOOKS]

/** What a page with editors on it adds. */
export interface DocOutlinePage {
  /** May the person change this document's text? */
  canChange(graphId: string, documentId: string): boolean
  /** The editor that `run` reaches, if it shows this document, and the block that it is zoomed into. */
  editor(graphId: string, documentId: string): { readonly zoomedInto: string | null } | null
  run(command: LiveOutlinerCommand): void
  /** Called when an answer of `canChange` or `editor` may have changed. */
  subscribe(listener: () => void): Disposer
}

export interface DocOutlineResourceOptions {
  readonly outlines: DocumentOutlineService
  readonly page?: DocOutlinePage
}

export interface DocOutlineResource {
  readonly lease: DocumentOutlineLease
  readonly page?: DocOutlinePage
}

/** `options` as a function is asked at each load, for a page whose engine can change under it. */
export function createDocOutlineResourceAdapter(
  options: DocOutlineResourceOptions | (() => DocOutlineResourceOptions),
): DurableResourceAdapter<DocOutlineResource> {
  return {
    adapterId: DOC_OUTLINE_RESOURCE_ADAPTER_ID,
    shape: 'durable',
    accepts: (locator) => locator.kind === 'document',
    resourceKey(locator) {
      if (locator.kind !== 'document') throw new Error(`doc.outline: not a document (kind '${locator.kind}')`)
      return resourceKeyTuple('document', locator.graphId, locator.documentId)
    },
    async load(locator) {
      if (locator.kind !== 'document') throw new Error(`doc.outline: not a document (kind '${locator.kind}')`)
      const { outlines, page } = typeof options === 'function' ? options() : options
      return { lease: outlines.acquire(locator.graphId, locator.documentId), ...(page ? { page } : {}) }
    },
    dispose(value) {
      value.lease.release()
    },
  }
}

function createDocOutlineView(target: HTMLElement, { lease: { outline }, page }: DocOutlineResource, host: LeafHost) {
  const panel = document.createElement(PANEL_TAG) as OutlinePanel
  const { graphId, documentId } = outline
  let disposed = false

  const showPlace = (): void => {
    const at = host.context.get('active-block')
    const here = at?.graphId === graphId && at.documentId === documentId
    panel.activeHeadingId = here ? outline.headingOf(at.blockId, panel.headings) : null
  }

  const show = (): void => {
    const { ready, hasText, problem } = outline
    const editor = page?.editor(graphId, documentId) ?? null
    panel.documentOpen = hasText
    panel.loading = !ready
    panel.problem = problem === 'missing' ? t('This graph has no such document.')
      : problem === 'unreachable' ? t('This document cannot be reached now.')
      : ''
    panel.setAttribute('aria-busy', String(!ready && problem === null))
    panel.headings = ready ? outline.headings(editor?.zoomedInto) : []
    panel.commands = !page ? [] : !hasText || page.canChange(graphId, documentId) ? ALL : LOOKS
    panel.commandsDisabled = !editor
    host.setHeader({
      title: t('Outline'),
      icon: 'list',
      status: ready && hasText ? t('{count} headings', { count: panel.headings.length }) : '',
    })
    showPlace()
  }

  /** Answered here, so it goes no further. */
  const answer = <T>(name: string, handle: (detail: T) => void): void => {
    panel.addEventListener(name, (event) => {
      event.stopPropagation()
      handle((event as CustomEvent<T>).detail)
    })
  }
  answer<{ blockId: string }>('mn-outline-navigate', ({ blockId }) => {
    void host.navigation.open({ target: { kind: 'document', graphId, documentId }, at: { blockId, caret: true }, origin: 'outline' })
  })
  answer<{ command: LiveOutlinerCommand }>('mn-outline-command', ({ command }) => {
    // Asked again: the answer may have changed since the buttons were drawn.
    show()
    if (!panel.commandsDisabled && panel.commands.includes(command)) page?.run(command)
  })

  const stops: Disposer[] = [
    outline.subscribe(show),
    host.context.subscribe('active-block', showPlace),
    ...(page ? [page.subscribe(show)] : []),
  ]
  show()
  target.replaceChildren(panel)

  return {
    focus(): boolean {
      const root = panel.shadowRoot
      const heading = root?.querySelector<HTMLElement>('[aria-current="true"]') ?? root?.querySelector<HTMLElement>('[data-heading-id]')
      heading?.focus()
      return heading != null
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      for (const stop of stops) stop()
      panel.remove()
    },
  }
}

/**
 * `loadPanel` registers `<mn-document-outline>`: this package cannot depend on the one that holds it, and a leaf whose
 * element nobody loaded is a blank box. `emptyElement`: for a pane that shows the empty panel itself when nothing is open.
 */
export function createDocOutlineFace(
  { loadPanel, emptyElement }: { readonly loadPanel: () => Promise<unknown> } & Pick<FaceRegistration, 'emptyElement'>,
): FaceRegistration {
  return {
    faceId: DOC_OUTLINE_FACE_ID,
    persistence: 'persistent-relocatable',
    resourceAdapterId: DOC_OUTLINE_RESOURCE_ADAPTER_ID,
    accepts: (locator) => locator.kind === 'document',
    follows: ['active-document'],
    emptyText: () => t('Open a document to see its outline.'),
    ...(emptyElement ? { emptyElement } : {}),
    paramsSchema: noFaceParams,
    // The panel scrolls its own list.
    constraints: () => ({ minWidth: 120, minHeight: 80, overflow: 'clip' }),
    async mount({ target, descriptor, lease, host }) {
      await loadPanel()
      if (!customElements.get(PANEL_TAG)) throw new Error(`doc.outline: loadPanel did not define <${PANEL_TAG}>`)
      const view = createDocOutlineView(target, lease.value as DocOutlineResource, host)
      return {
        focus: view.focus,
        blur() {},
        resize() {},
        serialize: () => descriptor,
        dispose: view.dispose,
      }
    },
  }
}
