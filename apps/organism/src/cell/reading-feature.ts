/**
 * The other view of the document in a pane: the Reader.
 *
 * Every document with words can be read in it: an imported one as its original (a PDF, a book, a Word file, Markdown), one
 * written here as its text. Each pane keeps its own, so that a book can be read beside the page that is being written. An
 * original of a kind the Reader does not know is shown by the original viewer, as it always was.
 */
import { t, type ShrubberyContract } from '@shrubbery/nucleus'
import type { EditorOriginalFileView, EditorPdfSourceLocation, RenderWorkspaceOptions } from '@shrubbery/runtime'
import type { GraphDocumentEntry } from '@shrubbery/runtime/editor-services/graph-index'
import './reader/reader-bar.js'
import './reader/reader-contents.js'
import { NOT_TEXT } from '../read/has-words.js'
import { OrganismOriginalFileController } from './original-file-controller.js'
import { readable, ReadingPane, saveOriginal, type ReadingPlace } from './reading-pane.js'
import type { ShellContext } from './shell-context.js'
import type { ShellFeature } from './shell-feature-host.js'
import { makeSidebarDocumentEditable, type SidebarMutationMcp } from './sidebar-mutations.js'

type OriginalFileContract = Pick<ShrubberyContract, 'auth' | 'runtime'>
type EditorHost = HTMLElement & { originalFileView?: EditorOriginalFileView | null; getPdfSourceLocation?(): EditorPdfSourceLocation | null }

function originalFileContract(value: unknown): OriginalFileContract | null {
  if (!value || typeof value !== 'object') return null
  const { auth, runtime } = value as Partial<OriginalFileContract>
  return auth && typeof auth.token === 'function' && typeof auth.userId === 'function' && typeof auth.whenReady === 'function'
    && runtime && typeof runtime.graphBaseUrl === 'function' ? value as OriginalFileContract : null
}

/** One pane of the center: the element, and the document the shell means it to show (the element may still be catching up). */
interface Pane { readonly id: string; readonly host: EditorHost; readonly documentId: string; readonly active: boolean }

function panesOf(context: ShellContext<unknown>, snapshot: Readonly<RenderWorkspaceOptions>): Pane[] {
  const projection = snapshot.centerPanes?.projection
  if (!projection) {
    const host = context.host.querySelector<EditorHost>('#mn-editor-host')
    return host && context.documentId ? [{ id: 'only', host, documentId: context.documentId, active: true }] : []
  }
  return projection.panes.flatMap(({ id, current }): Pane[] => {
    if (current.kind !== 'document' || current.graphId !== context.graphId) return []
    const selector = `sh-editor-host[data-center-pane-host="${id.replace(/[^a-zA-Z0-9_-]/g, '-')}"]`
    const host = context.host.querySelector<EditorHost>(selector)
      ?? context.host.querySelector('sh-center-panes')?.shadowRoot?.querySelector<EditorHost>(selector)
    return host ? [{ id, host, documentId: current.documentId, active: id === projection.activePaneId }] : []
  })
}

/** Which view a person last chose for each imported document: it opens on the original unless they chose Text. */
const viewKey = (scope: string): string => `mn-reader:v1:view:${scope}`
const prefersText = (scope: string): boolean => {
  try { return globalThis.localStorage?.getItem(viewKey(scope)) === 'text' } catch { return false }
}
const rememberView = (scope: string, view: 'text' | 'original'): void => {
  try { globalThis.localStorage?.setItem(viewKey(scope), view) } catch { /* the default is the original */ }
}

export function createReadingFeature<TContract>(place: ReadingPlace | null): ShellFeature<TContract> {
  let controller: OrganismOriginalFileController | null = null
  let latest: ShellContext<TContract> | null = null
  let root: HTMLElement | null = null
  let panes: readonly Pane[] = []
  let queued = false
  let editing: { readonly scope: string; readonly status: 'idle' | 'saving' | 'error'; readonly error: string } = { scope: '', status: 'idle', error: '' }
  const madeEditable = new Set<string>()
  /** What each pane is at: the document it was last seen with, and the Reader when it is being read. */
  const views = new Map<string, { readonly scope: string; reading: ReadingPane | null }>()
  /** A document that the older viewer shows has been opened on its original, once. */
  let openedOriginalFor = ''

  const rerender = (): void => {
    if (queued) return
    queued = true
    queueMicrotask(() => { queued = false; latest?.rerender() })
  }
  const scopeOf = (documentId: string): string => `${latest?.graphId ?? ''}\u0000${documentId}`
  const entryOf = (documentId: string | null): GraphDocumentEntry | null => {
    const entry = documentId ? latest?.graphIndex?.entry(documentId) : null
    return entry?.kind === 'document' ? entry : null
  }
  const ensure = (): OrganismOriginalFileController => controller ??= new OrganismOriginalFileController({
    requestRender: rerender,
    fetch: (input, init) => {
      const harnessFetch = (latest?.contract as { fetch?: typeof fetch } | null)?.fetch
      return harnessFetch ? harnessFetch(input, init) : globalThis.fetch(input, init)
    },
  })
  /** The Reader shows it: `original` from its file, `text` from the document itself. */
  const readAs = (entry: GraphDocumentEntry | null): 'original' | 'text' | null => {
    if (!place || latest?.source !== 'CELL_LIVE' || !entry || NOT_TEXT.has(entry.documentKind ?? '')) return null
    if (!entry.sourceFile) return 'text'
    return readable(entry.sourceFile) ? 'original' : null
  }

  const begin = (pane: string, entry: GraphDocumentEntry): void => {
    const view = views.get(pane)
    if (!view || view.reading || !place || !latest) return
    const original = readAs(entry) === 'original'
    view.reading = new ReadingPane(place, {
      graphId: latest.graphId, documentId: entry.id, artifactId: null,
      back: { label: original || entry.textReadOnly ? t('Text') : t('Edit'), run: () => end(pane, true) },
      showText: (_documentId, mark) => {
        if (mark) latest?.host.dispatchEvent(new CustomEvent('reader-show-in-text', { detail: { id: mark } }))
        else end(pane, true)
      },
    })
    if (original) rememberView(view.scope, 'original')
  }
  const end = (pane: string, chosen: boolean): void => {
    const view = views.get(pane)
    if (!view?.reading) return
    view.reading.close()
    view.reading = null
    if (chosen) { rememberView(view.scope, 'text'); rerender() }
  }

  /** The pane an event comes from, or the one in hand. */
  const paneOf = (event: Event): Pane | undefined => {
    const path = event.composedPath()
    return panes.find(({ host }) => path.includes(host)) ?? panes.find(({ active }) => active)
  }
  const onToggle = (event: Event): void => {
    const pane = paneOf(event)
    if (!pane) return
    const entry = entryOf(pane.documentId)
    if (readAs(entry)) {
      if (views.get(pane.id)?.reading) end(pane.id, true)
      else { begin(pane.id, entry!); rerender() }
      return
    }
    rememberView(scopeOf(pane.documentId), controller?.snapshot().active ? 'text' : 'original')
    void controller?.toggle(pane.host.getPdfSourceLocation?.() ?? null)
  }
  const onDownload = (event: Event): void => {
    const pane = paneOf(event)
    if (pane && place && latest && readAs(entryOf(pane.documentId)) === 'original') void saveOriginal(place, latest.graphId, pane.documentId)
    else controller?.download()
  }
  const onChapterSelect = (event: Event): void => {
    const chapterId = (event as CustomEvent<{ chapterId?: string }>).detail?.chapterId?.trim()
    if (chapterId) controller?.selectChapter(chapterId)
  }
  const onPageSelect = (event: Event): void => {
    const detail = (event as CustomEvent<{ graphId?: string; documentId?: string; pageNumber?: number }>).detail
    if (detail?.graphId === latest?.graphId && detail?.documentId === latest?.documentId && typeof detail?.pageNumber === 'number') void controller?.selectPage(detail.pageNumber)
  }
  const onMakeEditable = (event: Event): void => {
    const documentId = paneOf(event)?.documentId ?? latest?.documentId
    if (!latest || !documentId || !entryOf(documentId)?.textReadOnly || editing.status === 'saving') return
    const scope = scopeOf(documentId)
    const say = (status: 'idle' | 'saving' | 'error', error = ''): void => { editing = { scope, status, error }; rerender() }
    const mcp = (latest.contract as { readonly mcp?: SidebarMutationMcp } | null)?.mcp
    if (!mcp || typeof mcp.toolsCall !== 'function') { say('error', 'This backend does not expose the authoritative Make Editable operation.'); return }
    say('saving')
    void makeSidebarDocumentEditable(mcp, { graphId: latest.graphId, documentId }).then(() => {
      madeEditable.add(scope)
      if (editing.scope === scope) say('idle')
      else rerender()
    }).catch((error: unknown) => {
      if (editing.scope === scope) say('error', error instanceof Error ? error.message : String(error))
    })
  }
  const heard: readonly (readonly [string, (event: Event) => void])[] = [
    ['mn-editor-original-view-toggle', onToggle],
    ['mn-original-viewer-reload', () => { void controller?.reload() }],
    ['mn-original-viewer-download', onDownload],
    ['mn-original-viewer-open-external', () => controller?.openExternal()],
    ['mn-original-viewer-chapter-select', onChapterSelect],
    ['mn-original-viewer-page-select', onPageSelect],
    ['mn-editor-make-editable', onMakeEditable],
  ]
  const listen = (next: HTMLElement | null): void => {
    if (root === next) return
    for (const [type, act] of heard) { root?.removeEventListener(type, act); next?.addEventListener(type, act) }
    root = next
  }

  return {
    id: 'reading',
    bindProvider(_provider, context) {
      latest = context
      return () => controller?.releaseScope(context.graphId, context.documentId)
    },
    workspaceSnapshot(context) {
      latest = context
      const entry = entryOf(context.documentId)
      const scope = context.documentId ? scopeOf(context.documentId) : ''
      if (scope !== editing.scope) editing = { scope, status: 'idle', error: '' }
      if (entry && !entry.textReadOnly) madeEditable.delete(scope)
      const old = ensure()
      const theirs = entry !== null && readAs(entry) === null
      old.setScope(originalFileContract(context.contract), context.graphId, theirs ? context.documentId : null, theirs ? entry.sourceFile : null)
      if (!scope) openedOriginalFor = ''
      else if (theirs && scope !== openedOriginalFor && entry.textReadOnly && !madeEditable.has(scope) && old.snapshot().available) {
        openedOriginalFor = scope
        if (!old.snapshot().active && !prefersText(scope)) void old.toggle(null)
      }
      return {
        editorDocumentAccess: context.documentId
          ? { readOnly: Boolean(entry?.textReadOnly) && !madeEditable.has(scope), makeEditableStatus: editing.status, makeEditableError: editing.error }
          : null,
      }
    },
    afterWorkspaceRender(context, snapshot) {
      latest = context
      listen(context.host)
      const before = panes
      panes = panesOf(context, snapshot)
      for (const { host } of before) if (!panes.some((pane) => pane.host === host)) host.originalFileView = null
      for (const [id, view] of views) {
        // Another document is in the pane, or it has none: what was being read there is put away.
        if (panes.some((pane) => pane.id === id && scopeOf(pane.documentId) === view.scope)) continue
        end(id, false)
        views.delete(id)
      }
      for (const { id, host, documentId, active } of panes) {
        const entry = entryOf(documentId)
        const as = readAs(entry)
        if (!entry || !as) { host.originalFileView = active ? { ...ensure().snapshot(), readerBar: Boolean(entry?.sourceFile) } : null; continue }
        const scope = scopeOf(documentId)
        if (!views.has(id)) {
          views.set(id, { scope, reading: null })
          // An import opens on its original, unless it was last read as text.
          if (as === 'original' && entry.textReadOnly && !madeEditable.has(scope) && !prefersText(scope)) begin(id, entry)
        }
        const reading = views.get(id)!.reading
        const { sourceFile } = entry
        host.originalFileView = {
          ...NOTHING,
          available: true, active: reading !== null, status: 'ready', graphId: context.graphId, documentId,
          title: entry.title, filename: sourceFile?.originalFilename ?? '', fileType: sourceFile?.fileType ?? '', mimeType: sourceFile?.mimeType ?? '',
          downloadable: as === 'original', readerBar: as === 'original',
          reading: reading?.element ?? null,
          ...(as === 'original' ? {} : { label: t('Read') }),
        }
      }
    },
    destroy() {
      listen(null)
      for (const id of views.keys()) end(id, false)
      views.clear()
      for (const { host } of panes) host.originalFileView = null
      panes = []
      controller?.destroy()
      controller = null
      latest = null
      madeEditable.clear()
    },
  }
}

const NOTHING: EditorOriginalFileView = Object.freeze({
  available: false, active: false, status: 'idle', graphId: '', documentId: '', title: '', filename: '', fileType: '', mimeType: '',
  src: '', srcdoc: '', text: '', error: '', selectedChapterId: '', downloadable: false, externalOpenable: false,
  chapters: [], annotations: [], annotationSupport: 'display',
})
