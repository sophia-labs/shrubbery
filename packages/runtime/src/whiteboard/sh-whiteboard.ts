/**
 * `<sh-whiteboard .page=${page}>`: a whiteboard document as the whole main pane (Vera, 2026-10-21: "a simple
 * collaborative Excalidraw ... as a shared visual-semantic medium"). Excalidraw's own UI is on (tools, library, export
 * to PNG/SVG); its live-collaboration trigger and anything that talks to excalidraw.com are off, and its fonts are
 * served from this app (`/excalidraw-assets/`), so nothing leaves the machine.
 *
 * The board is the document's room: the shell leases the room exactly as the editor does and passes the provider
 * (`page.provider`, a Y.Doc and its awareness). `WhiteboardBinding` keeps the canvas and the `elements` map in step;
 * presence rides the same awareness. A viewer gets `viewModeEnabled`.
 *
 * Gotchas of the pinned build (0.18.0-4ce38fb): the API arrives through `onInitialize`; there is no `scrollToContent`
 * on the API; a throw inside `onInitialize` unmounts the tree but leaves a live API over an empty container, so the
 * first draw happens on the next frame.
 */
import { FLAT_MARKS } from '../flat-marks.js'
import { LocaleController, localeSource, t } from '@shrubbery/nucleus'
import { adoptStyleSheet, styleRootOf } from '@shrubbery/nucleus'
import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import type * as Y from 'yjs'
import {
  type AwarenessLike, collaboratorsOf, isLeader, publishPointer, toolDrewLine,
} from './whiteboard-presence.js'
import { applySophiaPalette, WHITEBOARD_DEFAULTS, WHITEBOARD_THEME_CSS } from './whiteboard-theme.js'
import { type WbElement, type WbScene, type WbToolWrite, WhiteboardBinding } from './whiteboard-binding.js'
import { boardLayoutApplies, createSelectionBar, layoutAppliesTo, linkActionApplies, linkElement, selectionOf, type WbSelectionBar, type WbSelectionBarDeps } from './selection-bar.js'
import { layOut, type WbLayoutCommand } from './layout-action.js'
import { addCard, attachSidebarDrop, createCardHost } from './card-embed.js'
import { promoteSelectedArrow } from './arrow-wire.js'
import type {
  WbBacklink,
  WbBacklinkTarget,
  WbDemoteRequest,
  WbPickLinkRequest,
  WbPredicateRequest,
  WbPromoteRequest,
  WbPromoteResult,
  WbSelection,
  WbSidebarNode,
  WbTarget,
  WbTypedObjects,
  WbTypedObjectsSource,
} from './semantic-types.js'

export interface WhiteboardPageOptions {
  readonly graphId: string
  readonly documentId: string
  readonly title: string
  readonly status: 'loading' | 'ready' | 'error'
  readonly error?: string | null
  /** The document's room, leased by the shell. */
  readonly provider: { readonly doc: unknown; readonly awareness: unknown } | null
  readonly readOnly?: boolean
  readonly theme?: 'light' | 'dark'
  /** Rename the board (the document's existing rename path). */
  readonly onRename?: (title: string) => void
  /** A shape's link was clicked: the shell opens the document or object. Return true when it handled the link. */
  readonly onOpenLink?: (link: string) => boolean

  // ---- the semantic surface (SPRINT U0; types in `semantic-types.ts`). All optional: a board without them is the
  // ---- plain board it was, and a read-only board offers none of the editing ones.

  /** The graph's typed objects: `read` draws cards live, `search` feeds the pickers. Owned by the shell (S1). */
  readonly typedObjects?: WbTypedObjectsSource | null
  /** Choose a document or a typed object (the shell's `chooseFrom`). Resolves to `null` when cancelled. */
  readonly pickLink?: (request: WbPickLinkRequest) => Promise<WbTarget | null>
  /** Choose a wire predicate (the shell's `<mn-advanced-wire-menu>` over `list_wire_predicates`). `null`: cancelled. */
  readonly pickPredicate?: (request: WbPredicateRequest) => Promise<string | null>
  /** Promote an arrow to a wire: the shell runs `whiteboard_apply {moves: [{op: 'wire', arrow, predicate}]}`. */
  readonly promoteArrow?: (request: WbPromoteRequest) => Promise<WbPromoteResult>
  /** Delete an arrow's wire (the board then clears the mark itself). */
  readonly demoteArrow?: (request: WbDemoteRequest) => Promise<void>
  /** Who links here (`get_backlinks`): the bar shows a count on a linked shape or card. */
  readonly loadBacklinks?: (target: WbBacklinkTarget) => Promise<readonly WbBacklink[]>
  /** A dragged sidebar node as a card target; `null` for a node a board cannot hold (a folder). */
  readonly targetOfSidebarNode?: (node: WbSidebarNode) => WbTarget | null
  /** The selection changed (the same detail as `WB_SELECTION_EVENT`). */
  readonly onSelection?: (selection: WbSelection) => void
}

interface ExcalidrawModule {
  readonly Excalidraw: unknown
  readonly MainMenu: any
  readonly restoreElements: (elements: readonly unknown[], existing: unknown, opts?: { refreshDimensions?: boolean }) => readonly unknown[]
  readonly CaptureUpdateAction: { readonly NEVER: unknown }
  /** The command palette is a child of `<Excalidraw>`; absent in a build that does not export it. */
  readonly CommandPalette?: unknown
  readonly cssText: string
  createElement(type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): unknown
  createRoot(container: Element): { render(node: unknown): void; unmount(): void }
}

interface ExcalidrawApiLike {
  getSceneElementsIncludingDeleted(): readonly unknown[]
  // Excalidraw's AppState is passed through untyped; this is the Excalidraw boundary
  getAppState(): Record<string, any>
  updateScene(data: Record<string, unknown>): void
  registerAction?(action: Record<string, unknown>): void
  setActiveTool?(tool: Record<string, unknown>): void
  scrollToContent?: unknown
}

export const WHITEBOARD_ASSET_PATH = '/excalidraw-assets/'
const RING_MS = 2600
const POINTER_THROTTLE_MS = 50

let modulePromise: Promise<ExcalidrawModule> | null = null

/** Load Excalidraw and React once. Fonts come from this app, never a CDN. */
export function loadExcalidraw(): Promise<ExcalidrawModule> {
  if (!modulePromise) {
    const w = window as unknown as { EXCALIDRAW_ASSET_PATH?: string }
    w.EXCALIDRAW_ASSET_PATH = new URL(WHITEBOARD_ASSET_PATH, window.location.origin).toString()
    // @ts-ignore -- resolved by Vite's CSS inline plugin, as the Files canvas runtime does.
    const cssModulePromise: Promise<{ default: string }> = import('@excalidraw/excalidraw/index.css?inline')
    modulePromise = Promise.all([import('@excalidraw/excalidraw'), import('react'), import('react-dom/client'), cssModulePromise, import('@excalidraw/common')]).then(
      ([excalidraw, react, reactDom, cssModule, common]) => {
        try {
          const style = getComputedStyle(document.documentElement)
          applySophiaPalette(common, (token) => style.getPropertyValue(token).trim())
        } catch { /* the picker keeps Excalidraw's own colours */ }
        const ex = excalidraw as unknown as {
          Excalidraw: unknown
          MainMenu: unknown
          restoreElements: ExcalidrawModule['restoreElements']
          CaptureUpdateAction: ExcalidrawModule['CaptureUpdateAction']
          CommandPalette?: unknown
        }
        return {
          Excalidraw: ex.Excalidraw,
          MainMenu: ex.MainMenu,
          restoreElements: ex.restoreElements,
          CaptureUpdateAction: ex.CaptureUpdateAction,
          CommandPalette: ex.CommandPalette,
          cssText: cssModule.default,
          createElement: react.createElement as unknown as ExcalidrawModule['createElement'],
          createRoot: reactDom.createRoot as unknown as ExcalidrawModule['createRoot'],
        }
      },
    )
    modulePromise.catch(() => { modulePromise = null })
  }
  return modulePromise
}


// ---- offline hardening and the semantic props (pure, so a test can hold each one) -----------------------------------

/**
 * Excalidraw's `UIOptions`. `tools.embeddable: false` is a hint only: the pinned build rebuilds `UIOptions` as
 * `{ tools: { image } }` and drops every other key, so it does not switch the "Web Embed" tool off. The tool is
 * kept out by {@link WHITEBOARD_HIDE_TOOLS_CSS} (menu entry) and {@link guardEmbeddableTool} (palette / shortcut),
 * and `validateEmbeddable` refuses any non-mnemosyne link. Cards come only from our own Add card… flow.
 */
export const WHITEBOARD_UI_OPTIONS = {
  canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false, changeViewBackgroundColor: false },
  tools: { embeddable: false },
} as const

/** If the Web Embed tool became active (command palette, shortcut), put the selection tool back. */
export function guardEmbeddableTool(api: {
  getAppState(): Record<string, any> // Excalidraw's AppState is passed through untyped; this is the Excalidraw boundary
  setActiveTool?(tool: Record<string, unknown>): void
}): void {
  if (api.getAppState().activeTool?.type === 'embeddable') api.setActiveTool?.({ type: 'selection' })
}

/** Takes the "Web Embed" entry off the toolbar's extra-tools menu. Adopted next to the board's theme. */
export const WHITEBOARD_HIDE_TOOLS_CSS = `.excalidraw [data-testid="toolbar-embeddable"] { display: none !important; }`

/**
 * `validateEmbeddable` must be an explicit boolean function: Excalidraw caches the first answer per element id, and a
 * function that answers `undefined` is read as "ask the default (any web address)". Whatever `inner` returns or throws,
 * the answer is `true` or `false`.
 */
export function explicitBooleanValidator(inner: (link: unknown) => unknown): (link: string) => boolean {
  return (link) => {
    try { return inner(link) === true } catch { return false }
  }
}

/**
 * `onPaste` guard: an HTML paste that carries a remote `<img>` would make Excalidraw fetch that address
 * (`addElementsFromMixedContentPaste`). Returning `false` stops the paste before it does; the person is told.
 */
export function pasteGuard(notify: (message: string) => void): (data: { readonly mixedContent?: ReadonlyArray<{ readonly type: string }> }) => boolean {
  return (data) => {
    if (data?.mixedContent?.some((node) => node.type === 'imageUrl')) {
      notify('Pasting a web image is off: the board never fetches from the network. Drop the image file instead.')
      return false
    }
    return true
  }
}

function resolveTypedObjects(source: WbTypedObjectsSource | null | undefined): WbTypedObjects | null {
  if (!source) return null
  return typeof source === 'function' ? source() : source
}

function busyIdsOf(state: Record<string, any>): Set<string> {
  const busy = new Set<string>()
  const add = (e: { id?: string } | null | undefined) => { if (e?.id) busy.add(e.id) }
  add(state.editingTextElement)
  add(state.newElement)
  add(state.resizingElement)
  add(state.multiElement)
  if (state.selectedElementsAreBeingDragged || state.isResizing || state.isRotating) {
    for (const [id, on] of Object.entries(state.selectedElementIds ?? {})) if (on) busy.add(id)
  }
  return busy
}

/**
 * What Alt+Shift+L lays out: the selection when it holds several shapes, the whole board when nothing is selected,
 * else nothing (one shape, or a read-only board).
 */
export function layoutShortcutCommand(elements: readonly WbElement[], appState: Record<string, any>, readOnly: boolean): WbLayoutCommand | null {
  if (readOnly) return null
  const selection = selectionOf(elements, appState)
  if (layoutAppliesTo(selection, elements)) return { ids: selection.ids }
  if (selection.kind === 'none' && boardLayoutApplies(elements)) return { ids: null }
  return null
}

/** The command palette's layout entries: the selection four ways, and the whole board. */
export function layoutPaletteItems(
  editable: () => boolean,
  elements: () => readonly WbElement[],
  selected: () => WbSelection | null,
  run: (command: WbLayoutCommand) => void,
): Array<Record<string, unknown>> {
  const onSelection = (label: () => string, extra: Omit<WbLayoutCommand, 'ids'>, keywords: string[]) => ({
    get label() { return label() },
    category: 'Elements',
    keywords: ['layout', 'arrange', 'tidy', ...keywords],
    viewMode: false,
    predicate: () => {
      const sel = selected()
      return editable() && !!sel && layoutAppliesTo(sel, elements())
    },
    perform: () => {
      const sel = selected()
      if (sel) run({ ...extra, ids: sel.ids })
    },
  })
  return [
    onSelection(() => t('Lay out selection'), {}, ['flow', 'right']),
    onSelection(() => t('Lay out selection downward'), { direction: 'down' }, ['flow', 'down', 'vertical']),
    onSelection(() => t('Lay out as tree'), { style: 'tree' }, ['tree', 'hierarchy']),
    onSelection(() => t('Lay out as grid'), { style: 'grid' }, ['grid', 'pack']),
    {
      get label() { return t('Lay out board') },
      category: 'Elements',
      keywords: ['layout', 'arrange', 'tidy', 'board', 'all'],
      viewMode: false,
      predicate: () => editable() && boardLayoutApplies(elements()),
      perform: () => run({ ids: null }),
    },
  ]
}

/**
 * Boards with a live binding. The shell releases a board's room lease BEFORE it re-renders, and the last release
 * destroys the room's provider, so the binding's own flush on unmount would write into a dead doc. The shell calls
 * `flushOpenWhiteboards()` first.
 */
const mountedBindings = new Set<WhiteboardBinding>()

/** Send every open board's queued changes to its room now (before a lease is released). */
export function flushOpenWhiteboards(): void {
  for (const binding of mountedBindings) {
    try { binding.flushScene() } catch { /* a board that cannot flush has nothing more to lose here */ }
  }
}

export class ShWhiteboard extends LitElement {
  protected readonly _locale = new LocaleController(this)

  static override properties = { page: { attribute: false }, presenceLine: { state: true }, notice: { state: true }, editingTitle: { state: true } }
  declare page: WhiteboardPageOptions | null
  declare presenceLine: string
  declare notice: string
  declare editingTitle: boolean

  private mountedKey = ''
  private generation = 0
  private root: { unmount(): void } | null = null
  private renderCanvas?: () => void
  private canvasLocale = localeSource.get()
  private binding: WhiteboardBinding | null = null
  private api: ExcalidrawApiLike | null = null
  private awareness: AwarenessLike | null = null
  private awarenessListener: (() => void) | null = null
  private canvasHost: HTMLDivElement | null = null
  private ringTimer: ReturnType<typeof setTimeout> | null = null
  private lastPointerAt = 0
  private rings: Array<{ ids: readonly string[]; until: number }> = []
  private ringLayer: HTMLDivElement | null = null
  private resizeObserver: ResizeObserver | null = null
  private bar: WbSelectionBar | null = null
  private detachDrop: (() => void) | null = null
  private cardHost: { dispose(): void } | null = null
  private noticeTimer: ReturnType<typeof setTimeout> | null = null
  private readonly onPointerUpCapture = () => {
    this.binding?.localChanged()
    this.binding?.flushNow()
  }

  constructor() {
    super()
    this.page = null
    this.presenceLine = ''
    this.notice = ''
    this.editingTitle = false
  }

  static override styles = css`
    ${FLAT_MARKS}
    :host { display: flex; flex-direction: column; height: 100%; min-height: 240px; box-sizing: border-box;
      background: var(--mn-color-surface-canvas); color: var(--mn-color-text-primary); font: var(--mn-text-sm, 13px)/1.4 var(--mn-font-chrome); }
    header { flex: none; display: flex; align-items: center; gap: 12px; min-width: 0; padding: 8px 16px;
      border-bottom: 1px solid var(--mn-color-border-subtle); background: var(--mn-color-surface-raised); }
    .title { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; cursor: text;
      border: 0; background: none; color: inherit; font-family: inherit; padding: 2px 4px; border-radius: var(--mn-flat-control-radius, 4px); }
    button.title:focus-visible { outline: var(--sh-focus-ring, revert); }
    .title:hover { background: var(--mn-color-surface-hover); }
    input.title { cursor: text; border: 1px solid var(--mn-color-border-accent); background: var(--mn-color-surface-canvas); min-width: 12em; }
    .presence { margin-left: auto; color: var(--mn-color-text-secondary); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .notice { color: var(--mn-color-text-secondary); font-size: 12px; }
    .stage { position: relative; flex: 1; min-height: 0; }
    .canvas { position: absolute; inset: 0; }
    .rings { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
    .ring { position: absolute; border: 2px solid var(--mn-color-border-accent, #326f4c); border-radius: var(--mn-flat-control-radius, 6px);
      box-shadow: var(--mn-flat-region-shadow, 0 0 0 4px color-mix(in srgb, var(--mn-color-border-accent, #326f4c) 25%, transparent));
      transition: opacity 600ms ease; }
    .selbar { position: absolute; z-index: 6; display: flex; align-items: center; gap: 2px; box-sizing: border-box; height: 40px;
      padding: 4px; border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-flat-control-radius, 8px); background: var(--mn-color-surface-raised);
      color: var(--mn-color-text-primary); box-shadow: var(--mn-flat-float-shadow, 0 4px 16px rgba(0, 0, 0, 0.18)); white-space: nowrap; }
    .selbar[hidden] { display: none; }
    .selbar button { border: 0; border-radius: var(--mn-flat-control-radius, 5px); padding: 4px 10px; height: 100%; background: none; color: inherit; font: inherit; cursor: pointer; }
    .selbar button:hover { background: var(--mn-color-surface-hover); }
    .selbar button:focus-visible { outline: 2px solid var(--mn-color-border-accent, #326f4c); outline-offset: -2px; }
    .selbar-note { padding: 0 8px; color: var(--mn-color-text-secondary); font-size: 12px; }
    .state { position: absolute; inset: 0; display: grid; place-items: center; color: var(--mn-color-text-secondary); padding: 24px; text-align: center; }
  `

  override render() {
    const page = this.page
    if (!page) return nothing
    return html`
      <header>
        ${this.editingTitle && !page.readOnly
          ? html`<input class="title" .value=${page.title} aria-label=${t('Whiteboard title')} @keydown=${this.onTitleKey} @blur=${this.onTitleBlur} />`
          : html`<button class="title" title=${page.readOnly ? page.title : t('Rename')} @click=${() => { if (!page.readOnly && page.onRename) { this.editingTitle = true } }}>${page.title || t('Untitled whiteboard')}</button>`}
        ${this.notice ? html`<span class="notice" role="status">${this.notice}</span>` : nothing}
        <span class="presence" role="status" aria-live="polite" data-testid="whiteboard-presence">${this.presenceLine}</span>
      </header>
      <div class="stage" data-surface="whiteboard" data-status=${page.status}>
        <div class="canvas"></div>
        <div class="rings"></div>
        ${page.status === 'error' ? html`<div class="state" role="alert">Could not open this whiteboard. ${page.error ?? ''}</div>` : nothing}
        ${page.status === 'loading' ? html`<div class="state">${t('Opening the whiteboard...')}</div>` : nothing}
      </div>`
  }

  /** A short line in the header; it clears itself. */
  private say(message: string): void {
    this.notice = message
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.noticeTimer = setTimeout(() => { this.notice = ''; this.noticeTimer = null }, 6000)
  }

  private onTitleKey = (event: KeyboardEvent) => {
    const input = event.target as HTMLInputElement
    if (event.key === 'Enter') { event.preventDefault(); this.commitTitle(input.value) }
    else if (event.key === 'Escape') { this.editingTitle = false }
  }
  private onTitleBlur = (event: FocusEvent) => this.commitTitle((event.target as HTMLInputElement).value)
  private commitTitle(value: string): void {
    const next = value.trim()
    this.editingTitle = false
    if (next && next !== this.page?.title) this.page?.onRename?.(next)
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (this.canvasLocale !== localeSource.get()) {
      this.canvasLocale = localeSource.get()
      this.renderCanvas?.()
    }
    if (this.editingTitle) this.renderRoot.querySelector<HTMLInputElement>('input.title')?.focus()
    const page = this.page
    const key = page && page.status !== 'error' && page.provider ? `${page.graphId}/${page.documentId}/${page.readOnly ? 'ro' : 'rw'}` : ''
    if (changed.has('page') && key !== this.mountedKey) {
      void this.mount(key)
    } else if (changed.has('page') && this.api && page) {
      // Same board, new props (theme): tell Excalidraw.
      this.api.updateScene({ appState: { theme: page.theme ?? 'light' } })
    }
  }

  override disconnectedCallback(): void {
    this.unmount()
    super.disconnectedCallback()
  }

  private unmount(): void {
    this.renderCanvas = undefined
    this.generation += 1
    this.mountedKey = ''
    if (this.binding) mountedBindings.delete(this.binding)
    this.binding?.destroy()
    this.binding = null
    this.bar?.destroy()
    this.bar = null
    this.detachDrop?.()
    this.detachDrop = null
    this.cardHost?.dispose()
    this.cardHost = null
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.noticeTimer = null
    if (this.awareness && this.awarenessListener) this.awareness.off('change', this.awarenessListener)
    if (this.awareness) {
      try { publishPointer(this.awareness, null) } catch { /* the room may already be gone */ }
    }
    this.awareness = null
    this.awarenessListener = null
    this.canvasHost?.removeEventListener('pointerup', this.onPointerUpCapture, true)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    try { this.root?.unmount() } catch { /* already torn down */ }
    this.root = null
    this.api = null
    if (this.ringTimer) clearTimeout(this.ringTimer)
    this.ringTimer = null
    this.rings = []
  }

  private async mount(key: string): Promise<void> {
    this.unmount()
    if (!key) return
    const page = this.page
    if (!page?.provider) return
    this.mountedKey = key
    const generation = this.generation
    const doc = page.provider.doc as Y.Doc
    const awareness = page.provider.awareness as AwarenessLike
    const runtime = await loadExcalidraw()
    if (generation !== this.generation) return
    const stage = this.renderRoot.querySelector<HTMLDivElement>('.canvas')
    this.ringLayer = this.renderRoot.querySelector<HTMLDivElement>('.rings')
    if (!stage) return
    stage.replaceChildren()
    const host = document.createElement('div')
    host.style.cssText = 'position:absolute;inset:0;'
    stage.appendChild(host)
    this.canvasHost = host
    const shadow = host.attachShadow({ mode: 'open' })
    const container = document.createElement('div')
    container.style.cssText = 'position:absolute;inset:0;'
    shadow.appendChild(container)
    const excalidrawCss = runtime.cssText.replace(/:root\b/g, '.excalidraw') + WHITEBOARD_THEME_CSS
    adoptStyleSheet(styleRootOf(shadow), 'excalidraw-whiteboard', excalidrawCss)
    // Excalidraw portals its dialogs (help, export image, clear canvas) to <body>, outside the shadow root; every rule
    // is scoped to `.excalidraw`, so the same sheet on the document dresses them in Sophia too.
    adoptStyleSheet(document, 'excalidraw-whiteboard-dialogs', excalidrawCss)
    adoptStyleSheet(styleRootOf(shadow), 'excalidraw-whiteboard-semantic', WHITEBOARD_HIDE_TOOLS_CSS)
    adoptStyleSheet(document, 'excalidraw-whiteboard-semantic-dialogs', WHITEBOARD_HIDE_TOOLS_CSS)
    host.addEventListener('pointerup', this.onPointerUpCapture, true)

    const refresh = (elements: readonly WbElement[]): readonly WbElement[] =>
      runtime.restoreElements(elements, null, { refreshDimensions: true }) as readonly WbElement[]
    const binding = new WhiteboardBinding(doc, {
      actor: 'person',
      refresh,
      isLeader: () => isLeader(awareness),
      onToolWrite: (write) => this.toolDrew(write),
      onImagesLeftOut: () => { this.notice = 'Images are not shared yet; they stay on this canvas only.' },
    })
    this.binding = binding
    mountedBindings.add(binding)
    this.awareness = awareness
    const initial = binding.initialElements()

    const port: WbScene = {
      getElements: () => (this.api?.getSceneElementsIncludingDeleted() ?? []) as readonly WbElement[],
      setElements: (elements) => this.api?.updateScene({ elements, captureUpdate: runtime.CaptureUpdateAction.NEVER }),
      busyIds: () => (this.api ? busyIdsOf(this.api.getAppState()) : new Set<string>()),
    }

    // The real `.stage` (the canvas's parent) carries the bar and the sidebar drop; both are ours, not Excalidraw's.
    const stageEl = stage.parentElement ?? stage
    const barDeps: WbSelectionBarDeps = {
      stage: stageEl,
      eventTarget: this,
      page: () => this.page,
      api: () => this.api,
      notify: (message) => this.say(message),
    }
    const cardHost = createCardHost({
      createElement: runtime.createElement,
      typedObjects: () => resolveTypedObjects(this.page?.typedObjects),
      graphId: page.graphId,
    })
    this.cardHost = cardHost
    const onInitialize = (api: ExcalidrawApiLike) => {
      if (generation !== this.generation) return
      this.api = api
      // First draw on the next frame: a throw inside onInitialize would leave a live API over an empty tree.
      requestAnimationFrame(() => {
        if (generation !== this.generation) return
        binding.attach(port)
        this.updateCollaborators()
        this.updateRings()
        try { this.mountSemantics(api, barDeps) } catch (error) {
          this.say(`The selection bar could not start: ${error instanceof Error ? error.message : String(error)}`)
        }
      })
    }
    const props: Record<string, unknown> = {
      key,
      langCode: localeSource.get() === 'ja' ? 'ja-JP' : 'en',
      initialData: {
        elements: initial,
        // Transparent, so the pane's Sophia surface shows through. Excalidraw's dark theme inverts the canvas
        // (invert(93%) hue-rotate(180deg)); a dark background colour came out as a light grey wash over the board.
        appState: { viewBackgroundColor: 'transparent', theme: page.theme ?? 'light', ...WHITEBOARD_DEFAULTS },
        scrollToContent: true,
      },
      theme: page.theme ?? 'light',
      viewModeEnabled: page.readOnly === true,
      isCollaborating: true,
      aiEnabled: false,
      libraryReturnUrl: window.location.origin,
      UIOptions: WHITEBOARD_UI_OPTIONS,
      renderEmbeddable: (element: WbElement, state: { readonly theme?: string }) => cardHost.renderEmbeddable(element, state),
      validateEmbeddable: explicitBooleanValidator((link) => cardHost.validateEmbeddable(link)),
      onPaste: pasteGuard((message) => this.say(message)),
      onInitialize,
      // Excalidraw's AppState is passed through untyped; this is the Excalidraw boundary
      onChange: (_elements: unknown, appState: Record<string, any>) => {
        if (this.api) guardEmbeddableTool(this.api)
        binding.localChanged()
        if (appState) this.updateRings(appState)
        this.bar?.update()
      },
      onPointerUpdate: (payload: { pointer: { x: number; y: number }; button: string; pointersMap: Map<number, unknown> }) => {
        const now = Date.now()
        if (now - this.lastPointerAt < POINTER_THROTTLE_MS) return
        this.lastPointerAt = now
        publishPointer(awareness, { x: payload.pointer.x, y: payload.pointer.y, tool: 'pointer' })
      },
      onLinkOpen: (element: { link?: string | null }, event: CustomEvent) => {
        const link = element.link
        if (link && this.page?.onOpenLink?.(link)) event.preventDefault()
      },
    }
    const reactRoot = runtime.createRoot(container)
    this.root = reactRoot
    this.renderCanvas = () => {
      props.langCode = localeSource.get() === 'ja' ? 'ja-JP' : 'en'
      reactRoot.render(runtime.createElement(runtime.Excalidraw, props, this.mainMenu(runtime), this.commandPalette(runtime, barDeps)))
    }
    this.renderCanvas()

    this.awarenessListener = () => this.updateCollaborators()
    awareness.on('change', this.awarenessListener)
    this.resizeObserver = new ResizeObserver(() => this.updateRings())
    this.resizeObserver.observe(stage)
  }

  /** A short main menu: no socials, no Excalidraw+, no hosted-library browser. Search, export an image, preferences, help, clear. */
  private mainMenu(runtime: ExcalidrawModule): unknown {
    const M = runtime.MainMenu
    if (!M?.DefaultItems) return null
    const D = M.DefaultItems
    const h = runtime.createElement
    return h(M, null,
      h(D.SearchMenu, null),
      D.CommandPalette ? h(D.CommandPalette, null) : null,
      h(D.SaveAsImage, null),
      h(M.Separator, null),
      h(D.Preferences, null),
      h(D.Help, null),
      h(M.Separator, null),
      h(D.ClearCanvas, null),
    )
  }

  /** The bar, the sidebar drop and the Ctrl+K override: everything that needs the live API. */
  private mountSemantics(api: ExcalidrawApiLike, barDeps: WbSelectionBarDeps): void {
    const stage = barDeps.stage
    this.bar = createSelectionBar(barDeps)
    this.detachDrop = attachSidebarDrop(stage, barDeps)
    // Ctrl+K (and the properties panel's link button) open our picker instead of Excalidraw's web-address popup.
    api.registerAction?.({
      name: 'hyperlink',
      get label() { return t('Link…') },
      keywords: ['link', 'document', 'object'],
      trackEvent: false,
      perform: (elements: readonly WbElement[], appState: Record<string, any>) => {
        if (!linkActionApplies(elements, appState)) return false
        const id = selectionOf(elements, appState).elementId
        if (id) void linkElement(barDeps, id)
        return false
      },
      keyTest: (event: KeyboardEvent) => (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k',
      predicate: (elements: readonly WbElement[], appState: Record<string, any>) => {
        return linkActionApplies(elements, appState) && !!this.page?.pickLink
      },
    })
    // Alt+Shift+L lays out the selection (several shapes), or the whole board when nothing is selected. Excalidraw
    // leaves it free: its tool letters refuse Alt (App.tsx), and its only Alt+Shift action is Alt+Shift+C.
    api.registerAction?.({
      name: 'sophiaLayOut',
      get label() { return t('Lay out') },
      keywords: ['layout', 'arrange', 'tidy', 'elk'],
      trackEvent: false,
      perform: (elements: readonly WbElement[], appState: Record<string, any>) => {
        const command = layoutShortcutCommand(elements, appState, this.page?.readOnly === true)
        if (command) void layOut(barDeps, command)
        return false
      },
      keyTest: (event: KeyboardEvent) => event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyL',
    })
    this.bar.update()
  }

  /** Command-palette entries (Ctrl+/ or Ctrl+Shift+P): Add card…, Link shape…, Make wire…. */
  private commandPalette(runtime: ExcalidrawModule, deps: WbSelectionBarDeps): unknown {
    if (!runtime.CommandPalette) return null
    const editable = (): boolean => this.page?.readOnly !== true
    const selected = () => {
      const api = this.api
      return api ? selectionOf(api.getSceneElementsIncludingDeleted() as readonly WbElement[], api.getAppState()) : null
    }
    const items = [
      {
        get label() { return t('Add card…') },
        category: 'Links',
        keywords: ['card', 'object', 'document', 'embed'],
        viewMode: false,
        predicate: () => editable() && !!this.page?.pickLink,
        perform: () => { void addCard(deps) },
      },
      {
        get label() { return t('Link shape…') },
        category: 'Links',
        keywords: ['link', 'document', 'object'],
        viewMode: false,
        predicate: () => {
          const sel = selected()
          return editable() && !!this.page?.pickLink && !!sel && (sel.kind === 'shape' || sel.kind === 'card')
        },
        perform: () => {
          const id = selected()?.elementId
          if (id) void linkElement(deps, id)
        },
      },
      ...layoutPaletteItems(editable, () => {
        const api = this.api
        return api ? (api.getSceneElementsIncludingDeleted() as readonly WbElement[]) : []
      }, selected, (command) => { void layOut(deps, command) }),
      {
        get label() { return t('Make wire…') },
        category: 'Links',
        keywords: ['wire', 'predicate', 'arrow', 'connect'],
        viewMode: false,
        predicate: () => {
          const sel = selected()
          return editable() && !!this.page?.promoteArrow && sel?.kind === 'arrow' && !sel.wire
        },
        perform: () => {
          const id = selected()?.elementId
          if (id) void promoteSelectedArrow(deps, id)
        },
      },
    ]
    return runtime.createElement(runtime.CommandPalette, { customCommandPaletteItems: items })
  }

  private updateCollaborators(): void {
    if (!this.api || !this.awareness) return
    const collaborators = collaboratorsOf(this.awareness)
    this.api.updateScene({ collaborators })
    const names = [...collaborators.values()].map((c) => c.username)
    const here = names.length ? `With ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}` : ''
    if (!this.presenceLine.includes(' drew ')) this.presenceLine = here
  }

  private toolDrew(write: WbToolWrite): void {
    const shapes = this.countShapes(write.ids)
    this.presenceLine = toolDrewLine(write, shapes)
    this.rings.push({ ids: write.ids, until: Date.now() + RING_MS })
    this.updateRings()
    if (this.ringTimer) clearTimeout(this.ringTimer)
    this.ringTimer = setTimeout(() => {
      this.rings = this.rings.filter((r) => r.until > Date.now())
      this.updateRings()
      if (this.rings.length === 0) { this.presenceLine = ''; this.updateCollaborators() }
    }, RING_MS + 200)
  }

  /** Written elements are shapes; their bound text is not counted twice. */
  private countShapes(ids: readonly string[]): number {
    const byId = new Map((this.api?.getSceneElementsIncludingDeleted() ?? []).map((e) => [(e as WbElement).id, e as WbElement] as const))
    let n = 0
    for (const id of ids) {
      const e = byId.get(id)
      if (!e || e.isDeleted) continue
      if (e.type === 'text' && typeof e.containerId === 'string') continue
      n += 1
    }
    return Math.max(n, ids.length ? 1 : 0)
  }

  /** The "changed" ring: a box around each shape a tool just drew, in screen space, fading after a moment. */
  private updateRings(appState?: Record<string, any>): void {
    const layer = this.ringLayer
    if (!layer || !this.api) return
    const state = appState ?? this.api.getAppState()
    const now = Date.now()
    const live = this.rings.filter((r) => r.until > now)
    layer.replaceChildren()
    if (live.length === 0) return
    const zoom = (state.zoom?.value as number | undefined) ?? 1
    const scrollX = (state.scrollX as number | undefined) ?? 0
    const scrollY = (state.scrollY as number | undefined) ?? 0
    const byId = new Map(this.api.getSceneElementsIncludingDeleted().map((e) => [(e as WbElement).id, e as WbElement] as const))
    for (const ring of live) {
      for (const id of ring.ids) {
        const e = byId.get(id) as (WbElement & { x?: number; y?: number; width?: number; height?: number }) | undefined
        if (!e || e.isDeleted || (e.type === 'text' && typeof e.containerId === 'string')) continue
        const box = document.createElement('div')
        box.className = 'ring'
        const x = ((e.x ?? 0) + scrollX) * zoom
        const y = ((e.y ?? 0) + scrollY) * zoom
        box.style.cssText = `left:${x - 6}px;top:${y - 6}px;width:${Math.abs((e.width ?? 0) * zoom) + 12}px;height:${Math.abs((e.height ?? 0) * zoom) + 12}px;`
        layer.appendChild(box)
      }
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('sh-whiteboard')) {
  customElements.define('sh-whiteboard', ShWhiteboard)
}
