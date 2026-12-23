/**
 * doc-wires-face.ts: the Wires leaf. It needs a document, or a board, and
 * nothing beside it: no open editor and no other leaf.
 *
 * Its rows come from document-wires.ts, and so do its deletions and refreshes.
 * Choosing a wire is said on the selection channel, and going to its other end
 * is asked of the page. Three things the panel sends are left to travel as DOM
 * events, because what answers them is not a leaf yet: the paragraph to mark in
 * whatever editor is on the page, the "+" (the editor's own picker), and the
 * pinned cards. The last two are offered only where a page says it answers them.
 */
import { t, type Disposer } from '@shrubbery/nucleus'
import type { ViewDescriptor } from '@shrubbery/nucleus/layout'
import type { DocumentWires, DocumentWiresLease, DocumentWiresService } from '../../editor-services/document-wires.js'
import type { GraphIndexLease, GraphIndexService } from '../../editor-services/graph-index.js'
import { OPEN_DOCUMENT_EVENT, type OpenDocumentDetail } from '../../editor-services/navigation-service.js'
import {
  ShWiresPanel,
  WIRE_CHOSEN_EVENT,
  WIRE_CONTEXT_REQUEST_EVENT,
  WIRE_REFRESH_ALL_REQUEST_EVENT,
  WIRE_REFRESH_REQUEST_EVENT,
  type WireChosenDetail,
  type WireContextRequestDetail,
  type WireContextState,
  type WireDeleteRequestDetail,
  type WireRefreshRequestDetail,
} from '../../wires-panel/wires-panel.js'
import type { LeafHost } from '../leaf-host.js'
import { resourceKeyTuple } from '../resource-key.js'
import { noFaceParams, type DurableResourceAdapter, type FaceRegistration } from '../types.js'

export const DOC_WIRES_FACE_ID = 'doc.wires'
export const DOC_WIRES_RESOURCE_ADAPTER_ID = 'doc.wires.document-wires'

/** What a page with more on it than this leaf does for it. */
export interface DocWiresPage {
  /** The person is told by the page, in its own words. It is told of a failed reading by `DocumentWires` itself. */
  failed(what: 'delete' | 'refresh' | 'refresh-all', error: unknown): void
  /** Every wire of the document has been refreshed: what the page kept of their other ends is out of date. */
  refreshedAll(): void
  /** What the page calls the document, for the moment before the graph's index has been read. */
  title(graphId: string, documentId: string): string | null
}

export interface DocWiresResourceOptions {
  readonly wires: DocumentWiresService
  /**
   * May the person change the wires of this document? Required, so that no page offers a viewer Delete by omission.
   * A document whose text is read-only is wired like any other, so that alone is no reason to say no.
   * An answer known at once is given at once; until a promised one comes, nothing that writes is offered.
   */
  readonly canChange: (graphId: string, documentId: string) => boolean | Promise<boolean>
  /** Names the document, says when it is renamed, and when to ask `canChange` again. */
  readonly graphIndexes?: GraphIndexService
  /** Present: "+" and the pins are offered, because the page answers their events, and it reports what fails. */
  readonly page?: DocWiresPage
}

export interface DocWiresResource {
  readonly lease: DocumentWiresLease
  readonly context: DocumentWiresService['context']
  readonly graph?: GraphIndexLease
  readonly page?: DocWiresPage
  canChange(): boolean | Promise<boolean>
}

/** `options` as a function is asked at each load, for a page whose engine can change under it. */
export function createDocWiresResourceAdapter(
  options: DocWiresResourceOptions | (() => DocWiresResourceOptions),
): DurableResourceAdapter<DocWiresResource> {
  return {
    adapterId: DOC_WIRES_RESOURCE_ADAPTER_ID,
    shape: 'durable',
    accepts: (locator) => locator.kind === 'document',
    resourceKey(locator) {
      if (locator.kind !== 'document') throw new Error(`doc.wires: not a document (kind '${locator.kind}')`)
      return resourceKeyTuple('document', locator.graphId, locator.documentId)
    },
    async load(locator) {
      if (locator.kind !== 'document') throw new Error(`doc.wires: not a document (kind '${locator.kind}')`)
      const { graphId, documentId } = locator
      const { wires, canChange, graphIndexes, page } = typeof options === 'function' ? options() : options
      const lease = wires.acquire(graphId, documentId)
      let graph: GraphIndexLease | undefined
      try {
        graph = graphIndexes?.acquire(graphId)
      } catch (error) {
        lease.release()
        throw error
      }
      return {
        lease,
        context: wires.context,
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

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function createDocWiresView(target: HTMLElement, first: DocWiresResource, host: LeafHost) {
  const panel = new ShWiresPanel()
  let resource = first
  let wires: DocumentWires = first.lease.wires
  let stops: Disposer[] = []
  let mayChange = false
  let asked = 0
  let contexts: ReadonlyMap<string, WireContextState> = new Map()
  const contextRequests = new Map<string, symbol>()
  let chosen: string | null = null
  let disposed = false

  const showBundle = (): void => {
    // A page that reports for itself has always shown a list not yet read, or not readable, as an empty one.
    const status = resource.page || wires.bundle ? 'ready' : wires.error ? 'error' : 'loading'
    panel.status = status
    panel.error = status === 'error' ? words(wires.error) : null
    panel.bundle = wires.bundle
    panel.setAttribute('aria-busy', String(!wires.bundle && !wires.error))
  }

  const showTitle = (): void => {
    const title = resource.graph?.index.entry(wires.documentId)?.title
      ?? resource.page?.title(wires.graphId, wires.documentId)
      ?? wires.documentId
    panel.localDocumentTitle = title
    host.setHeader({ title: t('Wires'), icon: 'link', status: title })
  }

  const showCapabilities = (): void => {
    const page = resource.page !== undefined
    panel.capabilities = { createDocumentWire: page && mayChange, pin: page, refresh: mayChange, delete: mayChange }
  }

  const askWhetherItMayChange = (): void => {
    const request = ++asked
    const settle = (answer: boolean): void => {
      if (disposed || request !== asked) return
      mayChange = answer
      showCapabilities()
    }
    const answer = resource.canChange()
    if (typeof answer === 'boolean') {
      settle(answer)
      return
    }
    answer.then(settle, (error: unknown) => {
      console.warn('[doc.wires] whether these wires may be changed is not known, so nothing that writes is offered', error)
      settle(false)
    })
  }

  const setContexts = (next: ReadonlyMap<string, WireContextState>): void => {
    contexts = next
    panel.wireContexts = next
  }
  const setContext = (wireId: string, state: WireContextState | null): void => {
    const next = new Map(contexts)
    if (state) next.set(wireId, state)
    else next.delete(wireId)
    setContexts(next)
  }

  const attach = (next: DocWiresResource): void => {
    for (const stop of stops) stop()
    resource = next
    wires = next.lease.wires
    mayChange = false
    chosen = null
    contextRequests.clear()
    setContexts(new Map([...wires.contexts].map(([wireId, data]) => [wireId, { status: 'ready', data }])))
    panel.localGraphId = wires.graphId
    panel.localDocumentId = wires.documentId
    const index = next.graph?.index
    stops = [
      wires.subscribe(showBundle),
      ...(index ? [index.subscribe(() => {
        showTitle()
        askWhetherItMayChange()
      })] : []),
    ]
    showCapabilities()
    askWhetherItMayChange()
    showTitle()
    showBundle()
  }

  const forgetContext = (wireId: string): void => {
    contextRequests.delete(wireId)
    setContext(wireId, null)
  }

  /** `about` is the reading the work was asked of: what became of it is not told over another document. */
  async function change(what: Parameters<DocWiresPage['failed']>[0], work: (about: DocumentWires) => Promise<void>, done?: () => void): Promise<void> {
    if (!mayChange) return
    const about = wires
    const { page } = resource
    try {
      await work(about)
      if (!disposed && about === wires) done?.()
    } catch (error) {
      if (page) page.failed(what, error)
      else if (!disposed && about === wires) {
        await host.confirm({ title: what === 'delete' ? t('Could not remove this wire.') : t('Could not refresh the wires.'), message: words(error), confirmLabel: t('OK') })
      }
    }
  }

  async function loadContext({ wireId, graphId, documentId, blockId, title }: WireContextRequestDetail): Promise<void> {
    const request = Symbol(wireId)
    const about = wires
    contextRequests.set(wireId, request)
    setContext(wireId, { status: 'loading' })
    let state: WireContextState
    try {
      const data = await resource.context({ graphId, documentId, ...(blockId ? { blockId } : {}) })
      const kept = title ? { ...data, wireTitle: title } : data
      // Also when the panel has gone meanwhile: it may come back. Not when the wire was refreshed meanwhile.
      if (disposed || contextRequests.get(wireId) === request) about.contexts.set(wireId, kept)
      state = { status: 'ready', data: kept }
    } catch (error) {
      state = { status: 'error', message: words(error) }
    }
    if (!disposed && contextRequests.get(wireId) === request) setContext(wireId, state)
  }

  async function open({ graphId, documentId, blockId }: OpenDocumentDetail): Promise<void> {
    const wireId = chosen
    if (wireId) host.publish({ selection: { kind: 'wire', graphId: wires.graphId, wireId } })
    await host.navigation.open({
      target: { kind: 'document', graphId, documentId },
      ...(blockId ? { at: { blockId } } : {}),
      origin: 'wires',
    })
    // The person is at its other end now, and what is selected is what is there. Or they have been refused, and are
    // where they were, where it is not selected either.
    if (chosen === wireId) host.publish({ selection: null })
  }

  /** Answered here, so it goes no further. */
  const answer = <T>(name: string, handle: (detail: T) => void): void => {
    panel.addEventListener(name, (event) => {
      event.stopPropagation()
      handle((event as CustomEvent<T>).detail)
    })
  }
  answer<WireChosenDetail>(WIRE_CHOSEN_EVENT, ({ wireId }) => { chosen = wireId })
  answer<OpenDocumentDetail>(OPEN_DOCUMENT_EVENT, (detail) => void open(detail))
  answer<WireContextRequestDetail>(WIRE_CONTEXT_REQUEST_EVENT, (detail) => void loadContext(detail))
  answer<WireDeleteRequestDetail>('mn-wire-delete-request', ({ wireId }) => void change(
    'delete',
    (about) => about.remove(wireId),
    () => forgetContext(wireId),
  ))
  answer<WireRefreshRequestDetail>(WIRE_REFRESH_REQUEST_EVENT, ({ wireId }) => void change(
    'refresh',
    (about) => about.refreshSnapshots([wireId]),
    () => forgetContext(wireId),
  ))
  answer(WIRE_REFRESH_ALL_REQUEST_EVENT, () => void change(
    'refresh-all',
    (about) => about.refreshSnapshots([...new Set(
      [...about.bundle?.outgoingWires ?? [], ...about.bundle?.incomingWires ?? []].map(({ id }) => id).filter(Boolean),
    )]),
    () => {
      contextRequests.clear()
      setContexts(new Map())
      resource.page?.refreshedAll()
    },
  ))

  attach(first)
  target.replaceChildren(panel)

  return {
    attach(next: DocWiresResource): void {
      host.publish({ selection: null })
      attach(next)
    },
    focus(): boolean {
      const control = panel.shadowRoot?.querySelector<HTMLElement>('button, a')
      control?.focus()
      return control != null
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      for (const stop of stops) stop()
      panel.remove()
    },
  }
}

/** `emptyElement`: for a pane that shows the empty panel itself when nothing is open. */
export function createDocWiresFace({ emptyElement }: Pick<FaceRegistration, 'emptyElement'> = {}): FaceRegistration {
  return {
    faceId: DOC_WIRES_FACE_ID,
    persistence: 'persistent-relocatable',
    resourceAdapterId: DOC_WIRES_RESOURCE_ADAPTER_ID,
    accepts: (locator) => locator.kind === 'document',
    follows: ['active-document'],
    emptyText: () => t('Open a document to see its wires.'),
    ...(emptyElement ? { emptyElement } : {}),
    paramsSchema: noFaceParams,
    // The panel scrolls its own list.
    constraints: () => ({ minWidth: 120, minHeight: 80, overflow: 'clip' }),
    mount({ target, descriptor, lease, host }) {
      let shown: ViewDescriptor = descriptor
      const view = createDocWiresView(target, lease.value as DocWiresResource, host)
      return {
        focus: view.focus,
        blur() {},
        resize() {},
        serialize: () => shown,
        rebind(next, moved) {
          shown = moved
          view.attach(next.value as DocWiresResource)
          return true
        },
        dispose: view.dispose,
      }
    },
  }
}
