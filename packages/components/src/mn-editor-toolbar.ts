/**
 * mn-editor-toolbar — controlled Garden editor toolbar shell.
 *
 * This is UI only: it owns no editor state and runs no editor commands. The
 * runtime host passes state in, listens for `mn-editor-*` events, and remains the
 * sole owner of the live editor/search behavior.
 */

import { LocaleController, formatShortcutLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, type PropertyValues } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { ref } from 'lit/directives/ref.js'
import { repeat } from 'lit/directives/repeat.js'
import type { IconName } from './icons.js'
import { SkinAware } from './skin-aware.js'
import { BEVELLED } from './bevelled-skins.js'
import { PopoverController } from './popover.js'
import { overflowingItems, type ToolbarFitItem } from './editor-toolbar-overflow.js'
import type { MenuEntry } from '@shrubbery/nucleus'
import type { MnDropdownSelectDetail } from './mn-dropdown-button.js'
import './mn-button.js'
import './mn-icon-button.js'
import './mn-toolbar.js'
import './mn-dropdown-button.js'

export type MnEditorInlineCommand = 'bold' | 'italic' | 'strike' | 'code' | 'highlight'
export type MnEditorHistoryCommand = 'undo' | 'redo'
export type MnEditorTextAlign = 'left' | 'center' | 'right'
export type MnEditorBlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'

const BLOCK_TYPE_OPTIONS: ReadonlyArray<readonly [MnEditorBlockType, string]> = [
  ['paragraph', 'Paragraph'],
  ['heading1', 'Heading 1'],
  ['heading2', 'Heading 2'],
  ['heading3', 'Heading 3'],
  ['bulletList', 'Bullet list'],
  ['orderedList', 'Numbered list'],
  ['taskList', 'Checklist'],
  ['blockquote', 'Quote'],
  ['codeBlock', 'Code block'],
]

export interface MnEditorToolbarFormatState {
  readonly bold: boolean
  readonly italic: boolean
  readonly strike: boolean
  readonly code: boolean
  readonly highlight: boolean
}

export interface MnEditorFontFamily {
  readonly label: string
  readonly value: string
  readonly category: 'sans' | 'serif' | 'mono'
}

export interface MnEditorFontSize {
  readonly label: string
  readonly value: string
}

export interface MnEditorFormatDetail {
  readonly command: MnEditorInlineCommand
}

export interface MnEditorHistoryDetail {
  readonly command: MnEditorHistoryCommand
}

export interface MnEditorBlockTypeDetail {
  readonly blockType: MnEditorBlockType
}

export interface MnEditorAlignDetail {
  readonly alignment: MnEditorTextAlign
}

export interface MnEditorTextChangeDetail {
  readonly value: string
}

export interface MnEditorTextStyleDetail {
  readonly value: string
}

export interface MnEditorModifierDetail {
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
}

export interface MnEditorKeyboardDetail {
  readonly keyboardEvent: KeyboardEvent
}

export type MnEditorTtsStatus = 'idle' | 'loading' | 'playing' | 'paused'

const DEFAULT_FONT_FAMILIES: readonly MnEditorFontFamily[] = Object.freeze([
  { label: 'Source Sans', value: "'Source Sans 3 Variable', 'Source Sans 3', sans-serif", category: 'sans' },
  { label: 'DM Sans', value: "'DM Sans', sans-serif", category: 'sans' },
  { label: 'Jakarta', value: "'Plus Jakarta Sans', sans-serif", category: 'sans' },
  { label: 'Inter', value: "'Inter Variable', 'Inter', sans-serif", category: 'sans' },
  { label: 'Public Sans', value: "'Public Sans Variable', 'Public Sans', sans-serif", category: 'sans' },
  { label: 'Comic Neue', value: "'Comic Neue', sans-serif", category: 'sans' },
  { label: 'Literata', value: "'Literata Variable', 'Literata', serif", category: 'serif' },
  { label: 'Lora', value: "'Lora', serif", category: 'serif' },
  { label: 'Crimson', value: "'Crimson Pro', serif", category: 'serif' },
  { label: 'Source Serif', value: "'Source Serif 4', serif", category: 'serif' },
  { label: 'Domitian', value: "'Domitian', serif", category: 'serif' },
  { label: 'JetBrains Mono', value: "'JetBrains Mono Variable', 'JetBrains Mono', monospace", category: 'mono' },
])

const DEFAULT_FONT_SIZES: readonly MnEditorFontSize[] = Object.freeze([
  { label: 'XS', value: '12px' },
  { label: 'S', value: '14px' },
  { label: 'M', value: '16px' },
  { label: 'L', value: '20px' },
  { label: 'XL', value: '24px' },
])

/** Catalog shortcuts for the block types that have one. */
const BLOCK_TYPE_SHORTCUTS: Partial<Record<MnEditorBlockType, string>> = {
  paragraph: 'Mod+Alt+0',
  heading1: 'Mod+Alt+1',
  heading2: 'Mod+Alt+2',
  heading3: 'Mod+Alt+3',
  blockquote: 'Mod+Shift+B',
  codeBlock: 'Mod+Alt+C',
}

/** Row geometry the fit is computed with; the matching CSS is in `styles`. */
const ROW_PADDING = 16
const ROW_GAP = 3.2
const GROUP_OVERHEAD = 16
/** The More button where it has not been laid out yet, and the spacer before the trailing controls. */
const MORE_WIDTH = 54
const SPACER_WIDTH = 12

/** One command (or one inseparable cluster) of the editor row. */
interface ToolbarItem extends Omit<ToolbarFitItem, 'width'> {
  /** Used until the item has been laid out once. */
  readonly width: number
  readonly render: () => unknown
  /** The same command as menu rows, for when it has left the row. */
  readonly menu: () => MenuEntry[]
  readonly run: (id: string, modifiers: MnEditorModifierDetail) => void
}

let editorToolbarInstance = 0

@customElement('mn-editor-toolbar')
export class MnEditorToolbar extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    :host {
      display: flex;
      flex: 0 0 auto;
      flex-direction: column;
      box-sizing: border-box;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e6e8eb);
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-secondary, #394150);
      font: 0.78rem/1.2 var(--mn-font-sans, system-ui, sans-serif);
      /* Toolbar group captions ("Type", "Block formatting", etc.) are redundant with
         each button's own tooltip/aria-label and just eat width — hide them
         here regardless of skin. Uses the narrower
         --mn-toolbar-group-label-display, NOT the shared --mn-label-display:
         the latter also drives mn-button's own .label (Document View, Make
         Editable, View Original, Table are all mn-button inside this
         toolbar) and other chrome elsewhere — overriding it here would
         silently make those controls icon-only and unlabeled too. */
      --mn-toolbar-group-label-display: none;
    }

    mn-toolbar {
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: 0.2rem;
      min-width: 0;
      min-height: 2.25rem;
      padding: 0.3rem 0.5rem;
      /* The row holds only what fits (see syncOverflow); this is the backstop. */
      overflow: hidden;
      --mn-toolbar-gap: 0.2rem;
    }

    .toolbar-shell {
      position: relative;
      min-width: 0;
      background: inherit;
    }

    /* The reading and original-file bars carry words and few buttons: they wrap. */
    mn-toolbar.wraps {
      flex-wrap: wrap;
      --mn-toolbar-group-wrap: wrap;
    }

    .tb-item {
      display: inline-flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 0.2rem;
    }

    /* The block type keeps the width of its longest name, so nothing after it moves with the caret. */
    [data-block-select] {
      min-width: 8.75rem;
    }

    [data-block-select]::part(trigger) {
      width: 100%;
      justify-content: space-between;
    }

    [data-toolbar-more]::part(panel) {
      max-height: min(70vh, 32rem);
      overflow-y: auto;
    }

    mn-toolbar-group {
      flex: 0 0 auto;
    }

    .toolbar-spacer {
      flex: 1 1 auto;
      min-width: 0.5rem;
    }

    .compact-primary-toolbar,
    .compact-sheet-backdrop,
    .compact-sheet-header {
      display: none;
    }

    .toolbar-disclosure {
      display: contents;
    }

    .toolbar-adaptive-root {
      display: contents;
    }

    .toolbar-adaptive-root[data-compact-capable='false'] .compact-primary-toolbar {
      display: none;
    }

    .original-view-note {
      flex: 1 1 12rem;
      min-width: 0;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-xs, 0.75rem);
    }

    [data-read-only-badge],
    [data-document-sync-badge] {
      display: inline-flex;
      align-items: center;
      min-height: 1.75rem;
      padding: 0 0.55rem;
      border-radius: var(--mn-flat-control-radius, 999px);
      background: var(--mn-color-surface-subtle, #eef2f0);
      color: var(--mn-color-text-secondary, #394150);
      font-weight: 650;
    }

    /* A second line here would push the page down when the connection drops. */
    [data-document-sync-badge] {
      flex: 0 0 auto;
      white-space: nowrap;
    }

    :host(${BEVELLED}) {
      border-bottom: 2px groove var(--mn-98-face);
      background: var(--mn-98-face);
      box-shadow: inset 0 1px 0 var(--mn-98-highlight);
    }
    :host(${BEVELLED}) [data-read-only-badge],
    :host(${BEVELLED}) [data-document-sync-badge] {
      border-radius: 0;
      box-shadow: var(--mn-98-sunken);
    }
    :host([data-skin='glass']) {
      border-bottom: 1px solid var(--mn-color-border-default);
      background: var(--mn-color-surface-chrome);
      box-shadow: var(--mn-shadow-chrome);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) [data-read-only-badge],
    :host([data-skin='glass']) [data-document-sync-badge] {
      border: var(--mn-control-border);
      background: var(--mn-control-background);
      box-shadow: var(--mn-control-shadow);
    }

    [data-make-editable-error] {
      margin: 0;
      padding: 0.35rem 0.65rem;
      border-top: 1px solid var(--mn-color-border-danger, #efb3b3);
      background: var(--mn-color-surface-danger-subtle, #fff1f1);
      color: var(--mn-color-text-danger, #9b1c1c);
      font-size: var(--mn-text-xs, 0.75rem);
    }

    input:focus-visible {
      outline: 2px solid var(--mn-color-border-accent, #3d7f5f);
      outline-offset: 1px;
    }

    .search-anchor {
      position: relative;
      display: inline-flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 0.2rem;
    }

    .find-bar {
      position: fixed;
      inset: unset;
      margin: 0;
      z-index: var(--mn-z-popover, 1100);
      box-sizing: border-box;
      display: flex;
      width: min(28rem, calc(100vw - 2rem));
      min-width: 18rem;
      flex-direction: column;
      gap: 0.5rem;
      padding: 0.55rem;
      border: 1px solid var(--mn-color-border-subtle, #e6e8eb);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-md, 8px));
      background: var(--mn-color-surface-base, #fff);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-raised, 0 8px 24px rgba(15, 23, 42, 0.16)));
    }

    [popover]:not([popover-open]):not(:popover-open) {
      display: none;
    }

    .find-row,
    .replace-row {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      min-width: 0;
    }

    input {
      min-width: 0;
      flex: 1 1 auto;
      box-sizing: border-box;
      height: 1.85rem;
      padding: 0.35rem 0.45rem;
      border: 1px solid var(--mn-color-border-default, #d0d7de);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-primary, #17202a);
      font: inherit;
    }

    /* On one paper the field's edge is all that shows where it is: 3:1 or more. */
    :host([data-skin='emporium']) input {
      border-color: var(--mn-control-edge, var(--mn-color-text-tertiary));
    }
    /* The browser's own grey is under 4.5:1 on several of the skins' grounds. */
    input::placeholder {
      color: var(--mn-color-text-tertiary, #6b7280);
      opacity: 1;
    }
    /* The browser's own clear mark is blue by day: the same cross in the ink of the words. */
    @media (forced-colors: none) {
      :host([data-skin='emporium']) input::-webkit-search-cancel-button {
        -webkit-appearance: none;
        appearance: none;
        width: 9px;
        height: 9px;
        margin: 0 3px;
        background: currentColor;
        clip-path: polygon(12% 0, 50% 38%, 88% 0, 100% 12%, 62% 50%, 100% 88%, 88% 100%, 50% 62%, 12% 100%, 0 88%, 38% 50%, 0 12%);
        cursor: pointer;
      }
    }

    .find-count {
      flex: 0 0 auto;
      min-width: 3.25rem;
      color: var(--mn-color-text-muted, #697386);
      text-align: center;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .find-nav,
    .replace-actions {
      display: inline-flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 0.2rem;
    }

    @media (max-width: 719px) {
      :host {
        border-bottom-color: var(--mn-color-border-subtle, #e6e8eb);
      }

      .compact-primary-toolbar {
        box-sizing: border-box;
        display: flex;
        min-height: 3.5rem;
        align-items: center;
        justify-content: space-evenly;
        gap: 0.15rem;
        padding: 0.25rem max(0.35rem, env(safe-area-inset-left)) 0.25rem max(0.35rem, env(safe-area-inset-right));
        background: var(--mn-color-surface-base, #fff);
      }

      mn-icon-button {
        --mn-icon-button-hit-size: var(--mn-touch-target-size, 48px);
      }

      mn-button {
        --mn-button-hit-size: var(--mn-touch-target-size, 48px);
      }

      .toolbar-disclosure[data-compact-capable='true'] {
        display: none;
      }

      .toolbar-disclosure[data-compact-capable='true'][data-compact-open='true'] {
        position: fixed;
        inset: auto max(0.5rem, env(safe-area-inset-right)) max(0.5rem, env(safe-area-inset-bottom)) max(0.5rem, env(safe-area-inset-left));
        z-index: var(--mn-z-modal, 1400);
        box-sizing: border-box;
        display: flex;
        max-height: min(72dvh, 38rem);
        flex-direction: column;
        overflow: hidden;
        border: 1px solid var(--mn-color-border-default, #d0d7de);
        border-radius: var(--mn-flat-control-radius, var(--mn-radius-lg, 14px));
        background: var(--mn-color-surface-base, #fff);
        box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-modal, 0 20px 50px rgba(15, 23, 42, 0.28)));
      }

      .compact-sheet-backdrop[data-open='true'] {
        position: fixed;
        inset: 0;
        z-index: var(--mn-z-modal-backdrop, 1300);
        display: block;
        background: color-mix(in srgb, var(--mn-color-text-primary, #17202a) 34%, transparent);
      }

      .compact-sheet-header {
        box-sizing: border-box;
        display: flex;
        min-height: 3.5rem;
        flex: 0 0 auto;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.35rem 0.45rem 0.35rem 1rem;
        border-bottom: 1px solid var(--mn-color-border-subtle, #e6e8eb);
      }

      .compact-sheet-title {
        color: var(--mn-color-text-primary, #17202a);
        font-size: var(--mn-text-base, 0.95rem);
        font-weight: 700;
      }

      .compact-sheet-done {
        min-width: 4.5rem;
        min-height: var(--mn-touch-target-size, 48px);
        padding: 0 0.85rem;
        border: 0;
        border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 8px));
        background: transparent;
        color: var(--mn-color-text-accent, #2563eb);
        font: inherit;
        font-size: var(--mn-text-sm, 0.85rem);
        font-weight: 700;
      }

      .compact-sheet-done:focus-visible {
        outline: 2px solid var(--mn-focus-ring-color, var(--mn-color-border-focus, #2563eb));
        outline-offset: -2px;
      }

      .toolbar-disclosure[data-compact-open='true'] .toolbar-shell {
        display: block;
        min-height: 0;
        overflow: auto;
      }

      .toolbar-disclosure[data-compact-open='true'] mn-toolbar {
        box-sizing: border-box;
        display: flex;
        min-height: 0;
        max-height: none;
        flex-wrap: wrap;
        align-content: flex-start;
        align-items: flex-start;
        gap: 0.55rem 0.35rem;
        overflow: visible;
        padding: 0.65rem;
      }

      .toolbar-disclosure[data-compact-open='true'] mn-toolbar-group {
        min-height: var(--mn-touch-target-size, 48px);
        width: 100%;
        margin-inline-end: 0;
        padding-inline-end: 0;
        border-inline-end: 0;
        --mn-toolbar-group-width: 100%;
        --mn-toolbar-group-wrap: wrap;
        --mn-toolbar-group-label-width: 6.25rem;
        --mn-toolbar-group-rule: none;
      }

      .toolbar-disclosure[data-compact-open='true'] .search-anchor {
        flex-wrap: wrap;
      }

      .toolbar-disclosure[data-compact-open='true'] .toolbar-spacer {
        display: none;
      }

      .find-bar {
        position: fixed;
        inset: auto max(0.75rem, env(safe-area-inset-right)) max(0.75rem, env(safe-area-inset-bottom)) max(0.75rem, env(safe-area-inset-left));
        left: unset;
        top: unset;
        width: auto;
        min-width: 0;
      }

      .find-row,
      .replace-row {
        min-height: var(--mn-touch-target-size, 48px);
        flex-wrap: wrap;
      }

      input {
        min-height: var(--mn-touch-target-size, 48px);
      }
    }
  `

  @property({ attribute: false }) formatState: MnEditorToolbarFormatState = {
    bold: false,
    italic: false,
    strike: false,
    code: false,
    highlight: false,
  }

  @property({ attribute: false }) fontFamilies: readonly MnEditorFontFamily[] = DEFAULT_FONT_FAMILIES
  @property({ attribute: false }) fontSizes: readonly MnEditorFontSize[] = DEFAULT_FONT_SIZES
  @property({ type: String }) fontFamily = ''
  @property({ type: String }) fontSize = ''
  @property({ type: String }) blockType: MnEditorBlockType = 'paragraph'
  @property({ type: String }) textAlign: MnEditorTextAlign = 'left'
  @property({ type: Boolean }) inTable = false
  /** On the element too: while the find box is open the bar is in use, wherever the pointer is (editor-host's quiet bar). */
  @property({ type: Boolean, reflect: true, attribute: 'search-open' }) searchOpen = false
  @property({ type: String }) searchQuery = ''
  @property({ type: String }) replaceQuery = ''
  @property({ type: Number }) searchResultCount = 0
  @property({ type: Number }) searchCurrentIndex = 0
  @property({ type: String }) ttsStatus: MnEditorTtsStatus = 'idle'
  @property({ type: Boolean }) ttsAvailable = false
  /** False where no Zotero can be reached from here (hosted, or a Sophia built without it): no button then. */
  @property({ attribute: false }) citationAvailable = true
  @property({ type: Boolean }) originalViewAvailable = false
  @property({ type: Boolean }) originalViewActive = false
  /** What the other view is called: the original of an imported document, or the Reader for one written here. */
  @property({ type: String }) originalViewLabel = ''
  /** The original shows the document's comments and highlights (they are still added in Document View). */
  @property({ type: Boolean }) originalAnnotationsShown = false
  @property({ type: Boolean }) readOnly = false
  /** Read-only because a trustworthy cached copy is still joining its live room. */
  @property({ type: Boolean }) activationPending = false
  @property({ type: String })
  activationState: 'loading' | 'offline-clean' | 'offline-dirty' | 'live' | 'conflict' = 'live'
  @property({ type: String }) activationDurability: 'none' | 'pending' | 'durable' | 'failed' = 'durable'
  @property({ type: String }) activationConflict: 'deleted' | 'replaced' | 'unfenced' | '' = ''
  @property({ type: String }) makeEditableStatus: 'idle' | 'saving' | 'error' = 'idle'
  /** False: no "Make Editable" (a public Sophia's visitor). */
  @property({ type: Boolean }) makeEditableAllowed = true
  /** The read-only badge's words when the shell gives better ones than "View Only". */
  @property({ type: String }) readOnlyLabel = ''
  @property({ type: String }) makeEditableError = ''

  /** Commands that have left the row for "More", by item id. */
  @state() private hiddenItems: ReadonlySet<string> = new Set()
  @state() private compactToolsOpen = false

  private toolbarResizeObserver?: ResizeObserver
  private toolbarMeasureFrame = 0
  private readonly itemWidths = new Map<string, number>()
  private measuredWidth = 0
  /** Extra room found wanting after layout (a skin with wider parts than the estimate). */
  private fitCorrection = 0
  private rovingControl?: Element
  private compactMedia?: MediaQueryList
  private readonly compactOverlayId = `editor-formatting-${++editorToolbarInstance}`

  private readonly onCompactMediaChange = (event: MediaQueryListEvent): void => {
    if (!event.matches) this.closeCompactTools(false)
    this.scheduleToolbarMeasure()
    this.syncRoving()
  }

  /**
   * Promotes `.find-bar` into the native top layer. The toolbar renders inside
   * a center pane whose `overflow: hidden` clipped the old absolutely
   * positioned panel; the top layer escapes that ancestor entirely. On the
   * compact breakpoint the bar is a bottom sheet placed by CSS `inset`, so
   * positioning is skipped there.
   */
  private readonly findPopover = new PopoverController(this, {
    anchor: () => this.renderRoot.querySelector('[data-search-open]')
      ?? this.renderRoot.querySelector('[data-toolbar-more]'),
    popover: () => this.renderRoot.querySelector<HTMLElement>('.find-bar'),
    placement: 'bottom-end',
    gap: 4,
    shouldPosition: () => this.compactMedia?.matches !== true,
  })

  protected override firstUpdated(changed: PropertyValues<this>): void {
    super.firstUpdated(changed)
    this.compactMedia = this.ownerDocument.defaultView?.matchMedia?.('(max-width: 719px)')
    this.compactMedia?.addEventListener('change', this.onCompactMediaChange)
    if (typeof ResizeObserver !== 'undefined') {
      this.toolbarResizeObserver = new ResizeObserver(() => this.scheduleToolbarMeasure())
      this.toolbarResizeObserver.observe(this)
    }
    this.scheduleToolbarMeasure()
    void this.ownerDocument.fonts?.ready.then(() => this.scheduleToolbarMeasure())
  }

  override disconnectedCallback(): void {
    // Hide before the controller's own hostDisconnected() runs, so a
    // disconnected-while-open toolbar cannot be reinserted still showing a
    // stale, unpositioned find bar.
    this.findPopover.hide()
    if (this.compactToolsOpen) this.announceModalState(false)
    this.compactMedia?.removeEventListener('change', this.onCompactMediaChange)
    this.compactMedia = undefined
    this.toolbarResizeObserver?.disconnect()
    this.toolbarResizeObserver = undefined
    if (this.toolbarMeasureFrame) cancelAnimationFrame(this.toolbarMeasureFrame)
    this.toolbarMeasureFrame = 0
    super.disconnectedCallback()
  }

  protected override updated(changed: PropertyValues<this>): void {
    const reactiveChanges = changed as Map<PropertyKey, unknown>
    if (reactiveChanges.has('compactToolsOpen') && this.compactToolsOpen) {
      queueMicrotask(() => this.focusCompactToolsDialog())
    }
    if (
      this.compactToolsOpen
      && ((changed.has('originalViewActive') && this.originalViewActive)
        || (changed.has('readOnly') && this.readOnly))
    ) {
      this.closeCompactTools(false)
    }
    if (changed.has('searchOpen')) {
      if (this.searchOpen) {
        this.findPopover.show()
        queueMicrotask(() => this.focusSearchInput())
      } else {
        this.findPopover.hide()
      }
    }
    // Anything but the fit itself may change how wide the parts are: fit again from scratch.
    if ([...reactiveChanges.keys()].some((key) => key !== 'hiddenItems')) this.fitCorrection = 0
    this.scheduleToolbarMeasure()
    this.syncRoving()
  }

  private scheduleToolbarMeasure(): void {
    if (this.toolbarMeasureFrame) cancelAnimationFrame(this.toolbarMeasureFrame)
    this.toolbarMeasureFrame = requestAnimationFrame(() => {
      this.toolbarMeasureFrame = 0
      this.syncOverflow()
    })
  }

  /** Decide, from the toolbar's own width, what stays in the row. */
  private syncOverflow(): void {
    const width = this.clientWidth
    if (width !== this.measuredWidth) {
      this.measuredWidth = width
      this.fitCorrection = 0
    }
    // The phone sheet wraps every command, so nothing leaves the row there.
    if (this.readOnly || this.originalViewActive || this.compactMedia?.matches === true) {
      this.setHiddenItems(new Set())
      return
    }
    for (const element of this.renderRoot.querySelectorAll<HTMLElement>('[data-tb-item]')) {
      if (element.offsetWidth > 0) this.itemWidths.set(element.dataset.tbItem!, element.offsetWidth)
    }
    const badge = this.renderRoot.querySelector<HTMLElement>('[data-document-sync-badge]')
    const hidden = overflowingItems(
      this.toolbarItems().map((item) => ({ ...item, width: this.itemWidths.get(item.id) ?? item.width })),
      {
        width,
        reserved: ROW_PADDING + SPACER_WIDTH + this.fitCorrection
          + (this.renderRoot.querySelector<HTMLElement>('[data-toolbar-more]')?.offsetWidth || MORE_WIDTH)
          + (badge ? (badge.offsetWidth || 160) + ROW_GAP : 0),
        gap: ROW_GAP,
        groupOverhead: GROUP_OVERHEAD,
      },
    )
    if (this.setHiddenItems(hidden)) return
    const row = this.renderRoot.querySelector<HTMLElement>('mn-toolbar.editor-row')
    const excess = row ? row.scrollWidth - row.clientWidth : 0
    if (excess > 1 && hidden.size < this.toolbarItems().length) {
      this.fitCorrection += excess
      this.scheduleToolbarMeasure()
    }
  }

  private setHiddenItems(next: ReadonlySet<string>): boolean {
    const same = next.size === this.hiddenItems.size && [...next].every((id) => this.hiddenItems.has(id))
    if (!same) this.hiddenItems = next
    return !same
  }

  // ── WAI-ARIA toolbar pattern: one tab stop, arrows within ──────────────────

  private toolbarControls(toolbar: Element): Element[] {
    // The find panel sits inside the row's markup but floats above it, with its own Tab order.
    return Array.from(toolbar.querySelectorAll('mn-icon-button, mn-button, mn-dropdown-button'))
      .filter((control) => !control.closest('.find-bar'))
  }

  private innerButton(control: Element): HTMLButtonElement | null {
    return control.shadowRoot?.querySelector('button') ?? null
  }

  private syncRoving(): void {
    for (const toolbar of this.renderRoot.querySelectorAll('mn-toolbar, .compact-primary-toolbar')) {
      const controls = this.toolbarControls(toolbar)
      void Promise.all(controls.map((control) => (control as LitElement).updateComplete)).then(() => {
        // In the phone sheet every control stays tabbable (the dialog cycles through them).
        const sheet = this.compactMedia?.matches === true && toolbar.localName === 'mn-toolbar'
        const usable = controls.filter((control) => this.innerButton(control)?.disabled === false)
        const current = this.rovingControl && usable.includes(this.rovingControl) ? this.rovingControl : usable[0]
        for (const control of controls) {
          const button = this.innerButton(control)
          if (button) button.tabIndex = sheet || control === current ? 0 : -1
        }
      })
    }
  }

  private onToolbarFocusIn(event: FocusEvent): void {
    const toolbar = event.currentTarget as Element
    const control = this.toolbarControls(toolbar).find((candidate) => event.composedPath().includes(candidate))
    if (!control || control === this.rovingControl) return
    this.rovingControl = control
    this.syncRoving()
  }

  private onToolbarKeyDown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const path = event.composedPath()
    // Keys inside an open menu belong to the menu (and, in find, to the field).
    if (path.some((node) => node instanceof Element && node.getAttribute('role')?.startsWith('menuitem'))) return
    const usable = this.toolbarControls(event.currentTarget as Element)
      .filter((control) => this.innerButton(control)?.disabled === false)
    const index = usable.findIndex((control) => path.includes(control))
    if (index < 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? usable.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + usable.length) % usable.length
    this.rovingControl = usable[next]
    this.syncRoving()
    this.innerButton(usable[next]!)?.focus()
  }

  focusSearchInput(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>('[data-search-input]')
    input?.focus()
    input?.select()
  }

  private fontFamilyEntries(): MenuEntry[] {
    const entries: MenuEntry[] = [{ id: '', get label() { return t('Default') }, checked: this.fontFamily === '' }]
    for (const category of ['sans', 'serif', 'mono'] as const) {
      const families = this.fontFamilies.filter((family) => family.category === category)
      if (families.length === 0) continue
      entries.push({ type: 'header', content: category === 'sans' ? 'Sans' : category === 'serif' ? 'Serif' : 'Mono' })
      for (const family of families) {
        entries.push({ id: family.value, label: family.label, checked: this.fontFamily === family.value })
      }
    }
    return entries
  }

  private fontFamilyLabel(): string {
    if (!this.fontFamily) return 'Font'
    return this.fontFamilies.find((family) => family.value === this.fontFamily)?.label ?? 'Font'
  }

  private fontSizeEntries(): MenuEntry[] {
    return [
      { id: '', get label() { return t('Default') }, checked: this.fontSize === '' },
      ...this.fontSizes.map((size) => ({ id: size.value, label: size.label, checked: this.fontSize === size.value })),
    ]
  }

  private fontSizeLabel(): string {
    if (!this.fontSize) return t('Size')
    return this.fontSizes.find((size) => size.value === this.fontSize)?.label ?? 'Size'
  }

  private blockTypeEntries(): MenuEntry[] {
    return BLOCK_TYPE_OPTIONS.map(([id, label]) => ({ id, label, checked: this.blockType === id }))
  }

  private blockTypeLabel(): string {
    return BLOCK_TYPE_OPTIONS.find(([id]) => id === this.blockType)?.[1] ?? 'Paragraph'
  }

  private emitDetail<T>(type: string, detail: T): void {
    if (['mn-editor-format', 'mn-editor-align', 'mn-editor-block-type', 'mn-editor-font-family', 'mn-editor-font-size'].includes(type)) {
      this.closeCompactTools(false)
    }
    this.dispatchEvent(new CustomEvent<T>(type, { bubbles: true, composed: true, detail }))
  }

  private emitEmpty(type: string): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }))
  }

  private focusCompactToolsTrigger(): void {
    const control = this.renderRoot.querySelector<HTMLElement>('[data-compact-tools-toggle]')
    const button = control?.shadowRoot?.querySelector<HTMLButtonElement>('button')
    ;(button ?? control)?.focus()
  }

  private announceModalState(open: boolean): void {
    const event = new CustomEvent('mn-overlay-state-change', {
      bubbles: true,
      composed: true,
      detail: { id: this.compactOverlayId, open, modality: 'modal' },
    })
    if (this.isConnected) this.dispatchEvent(event)
    else this.ownerDocument.dispatchEvent(event)
  }

  private focusCompactToolsDialog(): void {
    this.renderRoot.querySelector<HTMLButtonElement>('.compact-sheet-done')?.focus()
  }

  private compactToolsFocusTargets(): HTMLElement[] {
    const dialog = this.renderRoot.querySelector<HTMLElement>('#mn-editor-more-tools')
    if (!dialog) return []
    const elements = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button, input, select, textarea, a[href], mn-button, mn-icon-button',
    ))
    return elements.flatMap((element) => {
      if (element.classList.contains('toolbar-scroll-control')) return []
      if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') return []
      if ('disabled' in element && (element as HTMLButtonElement).disabled) return []
      if (element.localName === 'mn-button' || element.localName === 'mn-icon-button') {
        const button = element.shadowRoot?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        return button ? [button] : []
      }
      return [element]
    })
  }

  private openCompactTools(): void {
    if (this.compactToolsOpen) return
    this.compactToolsOpen = true
    this.announceModalState(true)
  }

  private closeCompactTools(restoreFocus = true): void {
    if (!this.compactToolsOpen) return
    this.compactToolsOpen = false
    this.announceModalState(false)
    if (restoreFocus) queueMicrotask(() => this.focusCompactToolsTrigger())
  }

  private onCompactToolsKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.closeCompactTools()
      return
    }
    if (event.key !== 'Tab') return

    const targets = this.compactToolsFocusTargets()
    if (targets.length === 0) {
      event.preventDefault()
      return
    }
    const path = event.composedPath()
    const activeIndex = targets.findIndex(target => path.includes(target))
    const nextIndex = event.shiftKey ? activeIndex - 1 : activeIndex + 1
    if (activeIndex >= 0 && nextIndex >= 0 && nextIndex < targets.length) return

    event.preventDefault()
    const target = event.shiftKey ? targets.at(-1) : targets[0]
    target?.focus()
  }

  private onToolbarMouseDown(event: MouseEvent): void {
    if (event.composedPath().some(node => node instanceof Element && node.localName === 'mn-dropdown-button')) return
    if (event.composedPath().some((node) => node instanceof HTMLButtonElement)) {
      event.preventDefault()
    }
  }

  private onBlockTypeSelect(event: CustomEvent<MnDropdownSelectDetail>): void {
    this.emitDetail<MnEditorBlockTypeDetail>('mn-editor-block-type', { blockType: event.detail.id as MnEditorBlockType })
  }

  private onFontFamilySelect(event: CustomEvent<MnDropdownSelectDetail>): void {
    this.emitDetail<MnEditorTextStyleDetail>('mn-editor-font-family', { value: event.detail.id })
  }

  private onFontSizeSelect(event: CustomEvent<MnDropdownSelectDetail>): void {
    this.emitDetail<MnEditorTextStyleDetail>('mn-editor-font-size', { value: event.detail.id })
  }

  private onSearchInput(event: Event): void {
    this.emitDetail<MnEditorTextChangeDetail>('mn-editor-search-input', {
      value: (event.target as HTMLInputElement).value,
    })
  }

  private onReplaceInput(event: Event): void {
    this.emitDetail<MnEditorTextChangeDetail>('mn-editor-replace-input', {
      value: (event.target as HTMLInputElement).value,
    })
  }

  private onSearchKeyDown(event: KeyboardEvent): void {
    this.emitDetail<MnEditorKeyboardDetail>('mn-editor-search-keydown', { keyboardEvent: event })
  }

  private onReplaceKeyDown(event: KeyboardEvent): void {
    this.emitDetail<MnEditorKeyboardDetail>('mn-editor-replace-keydown', { keyboardEvent: event })
  }

  private emitModifierIntent(type: string, event: MnEditorModifierDetail): void {
    this.emitDetail<MnEditorModifierDetail>(type, {
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
    })
  }

  private resultLabel(): string {
    if (!this.searchOpen) return ''
    const current = this.searchResultCount > 0 ? this.searchCurrentIndex + 1 : 0
    return `${current} / ${this.searchResultCount}`
  }

  private renderCompactPrimaryToolbar() {
    const fs = this.formatState
    return html`
      <div
        class="compact-primary-toolbar"
        role="toolbar"
        aria-label=${t('Common editor actions')}
        @keydown=${this.onToolbarKeyDown}
        @focusin=${this.onToolbarFocusIn}
      >
        <mn-icon-button
          data-compact-history-command="undo"
          .icon=${'undo-2'}
          .label=${t('Undo')}
          .size=${'lg'}
          .keepFocus=${true}
          @click=${() => this.emitDetail<MnEditorHistoryDetail>('mn-editor-history', { command: 'undo' })}
        ></mn-icon-button>
        <mn-icon-button
          data-compact-history-command="redo"
          .icon=${'redo-2'}
          .label=${t('Redo')}
          .size=${'lg'}
          .keepFocus=${true}
          @click=${() => this.emitDetail<MnEditorHistoryDetail>('mn-editor-history', { command: 'redo' })}
        ></mn-icon-button>
        <mn-icon-button
          data-compact-format-command="bold"
          .icon=${'bold'}
          .label=${t('Bold')}
          .size=${'lg'}
          .pressed=${fs.bold}
          .keepFocus=${true}
          @click=${() => this.emitDetail<MnEditorFormatDetail>('mn-editor-format', { command: 'bold' })}
        ></mn-icon-button>
        <mn-icon-button
          data-compact-format-command="italic"
          .icon=${'italic'}
          .label=${t('Italic')}
          .size=${'lg'}
          .pressed=${fs.italic}
          .keepFocus=${true}
          @click=${() => this.emitDetail<MnEditorFormatDetail>('mn-editor-format', { command: 'italic' })}
        ></mn-icon-button>
        <mn-icon-button
          data-compact-tools-toggle
          .icon=${'sliders-horizontal'}
          .label=${t('More formatting tools')}
          .size=${'lg'}
          .expanded=${this.compactToolsOpen}
          .controls=${'mn-editor-more-tools'}
          .keepFocus=${true}
          @click=${this.openCompactTools}
        ></mn-icon-button>
      </div>
    `
  }

  private renderAdaptiveToolbar(compactCapable: boolean, toolbar: unknown) {
    return html`
      <div class="toolbar-adaptive-root" data-compact-capable=${String(compactCapable)}>
        <div data-compact-capable=${String(compactCapable)}>${this.renderCompactPrimaryToolbar()}</div>
        <div
          class="compact-sheet-backdrop"
          data-open=${String(compactCapable && this.compactToolsOpen)}
          aria-hidden="true"
          @click=${this.closeCompactTools}
        ></div>
        <section
          id="mn-editor-more-tools"
          class="toolbar-disclosure"
          data-compact-capable=${String(compactCapable)}
          data-compact-open=${String(compactCapable && this.compactToolsOpen)}
          role=${compactCapable && this.compactToolsOpen ? 'dialog' : nothing}
          aria-modal=${compactCapable && this.compactToolsOpen ? 'true' : nothing}
          aria-label=${compactCapable && this.compactToolsOpen ? t('Formatting tools') : nothing}
          @keydown=${this.onCompactToolsKeyDown}
        >
          <div class="compact-sheet-header">
            <span class="compact-sheet-title">${t('Formatting tools')}</span>
            <button class="compact-sheet-done" type="button" @click=${this.closeCompactTools}>${t('Done')}</button>
          </div>
          <div class="toolbar-shell">${toolbar}</div>
        </section>
      </div>
    `
  }

  private renderOriginalViewToolbar() {
    return this.renderAdaptiveToolbar(false, html`
      <mn-toolbar
        class="toolbar wraps"
        label=${t('Original file tools')}
        variant="compact"
        @mousedown=${this.onToolbarMouseDown}
        @keydown=${this.onToolbarKeyDown}
        @focusin=${this.onToolbarFocusIn}
      >
        <mn-toolbar-group label=${t('Reader')}>
          <mn-button
            data-original-view-toggle
            variant="secondary"
            size="sm"
            .icon=${'file-text'}
            .label=${t('Document View')}
            .keepFocus=${true}
            @click=${() => this.emitEmpty('mn-editor-original-view-toggle')}
          ></mn-button>
        </mn-toolbar-group>
        ${this.originalAnnotationsShown
          ? html`<span
              class="original-view-note"
              data-original-annotation-shown
              role="status"
            >${t('Comments and highlights from Document View are shown here. To add one, return to Document View.')}</span>`
          : html`<span
              class="original-view-note"
              data-original-annotation-unavailable
              role="status"
            >${t('To add highlights or comments, return to Document View. Source-region highlights are read-only.')}</span>`}
        <span class="toolbar-spacer" aria-hidden="true"></span>
        <mn-toolbar-group label=${t('Annotations')}>
          <mn-icon-button
            data-original-highlight-unavailable
            .icon=${'highlighter'}
            .label=${t('Highlight unavailable in original-file view')}
            .size=${'sm'}
            .disabled=${true}
          ></mn-icon-button>
          <mn-icon-button
            data-original-comment-unavailable
            .icon=${'message-square'}
            .label=${t('Comment unavailable in original-file view')}
            .size=${'sm'}
            .disabled=${true}
          ></mn-icon-button>
        </mn-toolbar-group>
      </mn-toolbar>
    `)
  }

  private renderReadOnlyToolbar() {
    const saving = this.makeEditableStatus === 'saving'
    const activationConflict = this.activationState === 'conflict'
    const activationLabel = this.activationDurability === 'failed'
      ? 'Local save failed · Reconnect before closing'
      : activationConflict
      ? this.activationConflict === 'deleted'
        ? 'Deleted remotely · Local recovery saved'
        : this.activationConflict === 'replaced'
          ? 'Document replaced · Local recovery saved'
          : 'Offline cache cannot be safely fenced'
      : this.activationPending
        ? 'Waiting for document authority…'
        : this.readOnlyLabel || 'View Only'
    return html`
      <div class="toolbar-shell">
        <mn-toolbar
          class="toolbar wraps"
          label=${t('Read-only document tools')}
          variant="compact"
          data-make-editable-status=${this.makeEditableStatus}
          data-make-editable-error=${this.makeEditableError || nothing}
          @mousedown=${this.onToolbarMouseDown}
          @keydown=${this.onToolbarKeyDown}
          @focusin=${this.onToolbarFocusIn}
        >
          <mn-toolbar-group label=${activationConflict || this.activationPending ? t('Document synchronization') : t('Imported document')}>
            <span
              data-read-only-badge
              data-activation-pending=${String(this.activationPending)}
              role="status"
            >${activationLabel}</span>
            ${this.activationPending || activationConflict || !this.makeEditableAllowed
              ? nothing
              : html`<mn-button
                  data-make-editable
                  variant="secondary"
                  size="sm"
                  .icon=${'unlock'}
                  .label=${saving ? t('Making editable…') : t('Make Editable')}
                  .disabled=${saving}
                  .keepFocus=${true}
                  @click=${() => this.emitEmpty('mn-editor-make-editable')}
                ></mn-button>`}
            ${!this.activationPending && this.originalViewAvailable
              ? html`<mn-button
                  data-original-view-toggle
                  variant="secondary"
                  size="sm"
                  .icon=${'eye'}
                  .label=${this.originalViewLabel || t('View Original')}
                  .keepFocus=${true}
                  @click=${() => this.emitEmpty('mn-editor-original-view-toggle')}
                ></mn-button>`
              : nothing}
          </mn-toolbar-group>
          <span class="toolbar-spacer" aria-hidden="true"></span>
          <mn-toolbar-group label=${t('Playback')}>
            <mn-icon-button
              data-tts-command
              .icon=${this.ttsStatus === 'idle' ? 'volume-2' : 'stop'}
              .label=${!this.ttsAvailable
                ? t('Read aloud unavailable in this browser')
                : this.ttsStatus === 'idle'
                  ? t('Read aloud from cursor · Shift+click for beginning')
                  : t('Stop reading')}
              .size=${'sm'}
              .pressed=${this.ttsStatus !== 'idle'}
              .disabled=${!this.ttsAvailable}
              .keepFocus=${true}
              @click=${(event: MouseEvent) => this.emitModifierIntent('mn-editor-tts-toggle', event)}
            ></mn-icon-button>
          </mn-toolbar-group>
        </mn-toolbar>
      </div>
      <p
        data-make-editable-error
        role="alert"
        ?hidden=${this.makeEditableStatus !== 'error' || !this.makeEditableError}
      >${this.makeEditableError}</p>
    `
  }

  /** A plain button command: the icon button in the row, a labelled row in "More". */
  private buttonItem(spec: {
    readonly id: string
    readonly attr: string
    readonly attrValue?: string
    readonly group?: string
    readonly priority: number
    readonly icon: IconName
    readonly label: string
    /** Shorter words for the menu, when the button's name carries its own hint. */
    readonly menuLabel?: string
    readonly shortcut?: string
    readonly pressed?: boolean
    readonly disabled?: boolean
    readonly run: (modifiers: MnEditorModifierDetail) => void
  }): ToolbarItem {
    return {
      id: spec.id,
      group: spec.group,
      priority: spec.priority,
      width: 28,
      render: () => {
        const control = html`<mn-icon-button
          ${ref((element) => element?.setAttribute(spec.attr, spec.attrValue ?? ''))}
          .icon=${spec.icon}
          .label=${spec.label}
          .size=${'sm'}
          .shortcut=${spec.shortcut ?? null}
          .pressed=${spec.pressed ?? false}
          .disabled=${spec.disabled ?? false}
          .keepFocus=${true}
          @click=${(event: MouseEvent) => spec.run(event)}
        ></mn-icon-button>`
        return html`<span class="tb-item" data-tb-item=${spec.id}>${control}</span>`
      },
      menu: () => [{
        id: spec.id,
        label: spec.menuLabel ?? spec.label,
        icon: spec.icon,
        ...(spec.shortcut ? { shortcut: formatShortcutLabel(spec.shortcut) } : {}),
        ...(spec.pressed === undefined ? {} : { checked: spec.pressed }),
        ...(spec.disabled ? { disabled: true } : {}),
      }],
      run: (_id, modifiers) => spec.run(modifiers),
    }
  }

  private formatItem(
    command: MnEditorInlineCommand,
    priority: number,
    icon: IconName,
    label: string,
    shortcut: string,
  ): ToolbarItem {
    return this.buttonItem({
      id: command,
      attr: 'data-format-command',
      attrValue: command,
      group: 'inline',
      priority,
      icon,
      label,
      shortcut,
      pressed: this.formatState[command],
      run: () => this.emitDetail<MnEditorFormatDetail>('mn-editor-format', { command }),
    })
  }

  private historyItem(command: MnEditorHistoryCommand, priority: number): ToolbarItem {
    return this.buttonItem({
      id: command,
      attr: 'data-history-command',
      attrValue: command,
      group: 'history',
      priority,
      icon: command === 'undo' ? 'undo-2' : 'redo-2',
      label: command === 'undo' ? t('Undo') : t('Redo'),
      shortcut: command === 'undo' ? 'Mod+Z' : 'Mod+Shift+Z',
      run: () => this.emitDetail<MnEditorHistoryDetail>('mn-editor-history', { command }),
    })
  }

  private dropdownItem(spec: {
    readonly id: 'font' | 'size' | 'block'
    readonly group: string
    readonly priority: number
    readonly width: number
    readonly heading: string
    readonly control: () => unknown
    readonly entries: () => MenuEntry[]
    readonly shortcut?: (value: string) => string | undefined
    readonly run: (value: string) => void
  }): ToolbarItem {
    return {
      id: spec.id,
      group: spec.group,
      priority: spec.priority,
      width: spec.width,
      render: () => html`<span class="tb-item" data-tb-item=${spec.id}>${spec.control()}</span>`,
      menu: () => [
        { type: 'header', content: spec.heading },
        ...spec.entries().map((entry) => {
          if ('type' in entry) return entry
          const shortcut = spec.shortcut?.(entry.id)
          return {
            ...entry,
            id: `${spec.id}:${entry.id}`,
            ...(shortcut ? { shortcut: formatShortcutLabel(shortcut) } : {}),
          }
        }),
      ],
      run: (id) => spec.run(id.slice(spec.id.length + 1)),
    }
  }

  /** Every command of the editor row, in the order the row shows them. */
  private toolbarItems(): ToolbarItem[] {
    const align = (['left', 'center', 'right'] as const).map((alignment) => ({
      alignment,
      icon: `align-${alignment}` as IconName,
      label: alignment === 'left' ? t('Align left') : alignment === 'center' ? t('Align center') : t('Align right'),
      shortcut: alignment === 'center' ? 'Mod+Shift+E' : alignment === 'right' ? 'Mod+Shift+R' : undefined,
    }))
    const emitAlign = (alignment: MnEditorTextAlign) =>
      this.emitDetail<MnEditorAlignDetail>('mn-editor-align', { alignment })

    return [
      this.dropdownItem({
        id: 'font',
        group: 'type',
        priority: 24,
        width: 72,
        heading: t('Font'),
        entries: () => this.fontFamilyEntries().filter((entry) => !('type' in entry)),
        run: (value) => this.emitDetail<MnEditorTextStyleDetail>('mn-editor-font-family', { value }),
        control: () => html`<mn-dropdown-button
          data-font-family-select
          .label=${this.fontFamilyLabel()}
          .entries=${this.fontFamilyEntries()}
          .selectedId=${this.fontFamily}
          size="sm"
          variant="toolbar"
          @mn-select=${(event: CustomEvent<MnDropdownSelectDetail>) => this.onFontFamilySelect(event)}
        ></mn-dropdown-button>`,
      }),
      this.dropdownItem({
        id: 'size',
        group: 'type',
        priority: 23,
        width: 64,
        heading: t('Size'),
        entries: () => this.fontSizeEntries(),
        run: (value) => this.emitDetail<MnEditorTextStyleDetail>('mn-editor-font-size', { value }),
        control: () => html`<mn-dropdown-button
          data-font-size-select
          .label=${this.fontSizeLabel()}
          .entries=${this.fontSizeEntries()}
          .selectedId=${this.fontSize}
          size="sm"
          variant="toolbar"
          @mn-select=${(event: CustomEvent<MnDropdownSelectDetail>) => this.onFontSizeSelect(event)}
        ></mn-dropdown-button>`,
      }),

      this.formatItem('bold', 6, 'bold', t('Bold'), 'Mod+B'),
      this.formatItem('italic', 7, 'italic', t('Italic'), 'Mod+I'),
      this.formatItem('strike', 11, 'strikethrough', t('Strikethrough'), 'Mod+Shift+S'),
      this.formatItem('code', 12, 'code', t('Inline code'), 'Mod+E'),
      this.formatItem('highlight', 10, 'highlight', t('Highlight'), 'Mod+Shift+H'),
      this.buttonItem({
        id: 'footnote', attr: 'data-footnote-command', group: 'inline', priority: 13,
        icon: 'footnote', label: t('Footnote'), shortcut: 'Mod+Shift+F',
        run: () => this.emitEmpty('mn-editor-footnote-insert'),
      }),
      ...(this.citationAvailable ? [this.buttonItem({
        id: 'citation', attr: 'data-citation-command', group: 'inline', priority: 14,
        icon: 'quote', label: t('Cite from Zotero'), shortcut: 'Mod+Shift+C',
        run: () => this.emitEmpty('mn-editor-citation-open'),
      })] : []),
      this.buttonItem({
        id: 'comment', attr: 'data-comment-command', group: 'inline', priority: 5,
        icon: 'message-square', label: t('Add comment'), shortcut: 'Mod+Shift+.',
        run: () => this.emitEmpty('mn-editor-comment-insert'),
      }),
      this.buttonItem({
        id: 'link', attr: 'data-wikilink-command', group: 'inline', priority: 4,
        icon: 'link', label: t('Wiki link'), shortcut: 'Mod+Shift+K',
        run: () => this.emitEmpty('mn-editor-wikilink-open'),
      }),
      this.buttonItem({
        id: 'wire', attr: 'data-document-wire-command', group: 'inline', priority: 3,
        icon: 'wire', label: t('Wire document'),
        run: (modifiers) => this.emitModifierIntent('mn-editor-document-wire-request', modifiers),
      }),

      this.buttonItem({
        id: 'clear', attr: 'data-clear-formatting-command', group: 'block', priority: 18,
        icon: 'plain-text', label: t('Clear formatting'),
        run: () => this.emitEmpty('mn-editor-clear-formatting'),
      }),
      this.dropdownItem({
        id: 'block',
        group: 'block',
        priority: 8,
        width: 140,
        heading: t('Block type'),
        entries: () => this.blockTypeEntries(),
        shortcut: (value) => BLOCK_TYPE_SHORTCUTS[value as MnEditorBlockType],
        run: (value) => this.emitDetail<MnEditorBlockTypeDetail>('mn-editor-block-type', {
          blockType: value as MnEditorBlockType,
        }),
        control: () => html`<mn-dropdown-button
          data-block-select
          title=${t('Block type')}
          .label=${this.blockTypeLabel()}
          .entries=${this.blockTypeEntries()}
          .selectedId=${this.blockType}
          size="sm"
          variant="toolbar"
          @mn-select=${(event: CustomEvent<MnDropdownSelectDetail>) => this.onBlockTypeSelect(event)}
        ></mn-dropdown-button>`,
      }),
      {
        id: 'table',
        group: 'block',
        priority: 15,
        width: 72,
        render: () => html`<span class="tb-item" data-tb-item="table"><mn-button
          data-table-command
          aria-label=${t('Insert or remove table')}
          variant="toolbar"
          size="xs"
          .icon=${'table'}
          .label=${t('Table')}
          .pressed=${this.inTable}
          .keepFocus=${true}
          @click=${() => this.emitEmpty('mn-editor-table-toggle')}
        ></mn-button></span>`,
        menu: () => [{ id: 'table', label: t('Insert or remove table'), icon: 'table', checked: this.inTable }],
        run: () => this.emitEmpty('mn-editor-table-toggle'),
      },
      this.buttonItem({
        id: 'image', attr: 'data-image-command', group: 'block', priority: 16,
        icon: 'image-plus', label: t('Insert image'),
        run: () => this.emitEmpty('mn-editor-image-insert'),
      }),

      // The three alignments leave the row together.
      {
        id: 'align',
        group: 'align',
        priority: 17,
        width: 91,
        render: () => html`<span class="tb-item" data-tb-item="align">${align.map((entry) => html`<mn-icon-button
          data-align-command=${entry.alignment}
          .icon=${entry.icon}
          .label=${entry.label}
          .size=${'sm'}
          .shortcut=${entry.shortcut ?? null}
          .pressed=${this.textAlign === entry.alignment}
          .keepFocus=${true}
          @click=${() => emitAlign(entry.alignment)}
        ></mn-icon-button>`)}</span>`,
        menu: () => align.map((entry) => ({
          id: `align:${entry.alignment}`,
          label: entry.label,
          icon: entry.icon,
          checked: this.textAlign === entry.alignment,
          ...(entry.shortcut ? { shortcut: formatShortcutLabel(entry.shortcut) } : {}),
        })),
        run: (id) => emitAlign(id.slice('align:'.length) as MnEditorTextAlign),
      },

      this.buttonItem({
        id: 'history', attr: 'data-version-history-open', group: 'history', priority: 19,
        icon: 'clock', label: t('Version history'), shortcut: 'Mod+Shift+H',
        run: () => {
          // On a phone these tools are a sheet over the page, and Version history takes the page.
          this.closeCompactTools(false)
          this.emitEmpty('mn-editor-history-open')
        },
      }),
      this.historyItem('undo', 1),
      this.historyItem('redo', 2),

      ...(this.originalViewAvailable
        ? [this.buttonItem({
            id: 'original', attr: 'data-original-view-toggle', priority: 10,
            icon: 'book-open', label: this.originalViewLabel || t('View Original'),
            run: () => this.emitEmpty('mn-editor-original-view-toggle'),
          })]
        : []),
      this.buttonItem({
        id: 'tts', attr: 'data-tts-command', priority: 20,
        icon: this.ttsStatus === 'idle' ? 'volume-2' : 'stop',
        label: !this.ttsAvailable
          ? t('Read aloud unavailable in this browser')
          : this.ttsStatus === 'idle'
            ? t('Read aloud from cursor · Shift+click for beginning')
            : t('Stop reading'),
        shortcut: this.ttsStatus === 'idle' ? 'Mod+L' : 'Mod+Alt+L',
        pressed: this.ttsStatus !== 'idle',
        disabled: !this.ttsAvailable,
        run: (modifiers) => this.emitModifierIntent('mn-editor-tts-toggle', modifiers),
      }),
      this.buttonItem({
        id: 'find', attr: 'data-search-open', priority: 9,
        icon: 'search', label: this.searchOpen ? t('Close find') : t('Find in document'),
        shortcut: 'Mod+F',
        pressed: this.searchOpen,
        run: () => this.emitEmpty(this.searchOpen ? 'mn-editor-search-close' : 'mn-editor-search-open'),
      }),
    ]
  }

  /** "More": whatever left the row, under its own name, then the shortcut list (which lives only here). */
  private moreEntries(items: readonly ToolbarItem[]): MenuEntry[] {
    const entries: MenuEntry[] = []
    let group: string | undefined | null = null
    for (const item of items) {
      if (!this.hiddenItems.has(item.id)) continue
      if (group !== null && item.group !== group) entries.push({ type: 'divider' })
      group = item.group
      entries.push(...item.menu())
    }
    if (entries.length > 0) entries.push({ type: 'divider' })
    entries.push({
      id: 'shortcuts',
      label: t('Keyboard shortcuts'),
      icon: 'help-circle',
      shortcut: formatShortcutLabel('Mod+/'),
    })
    return entries
  }

  private onMoreSelect(event: CustomEvent<MnDropdownSelectDetail>): void {
    // The menu's own event stops here; what leaves the toolbar is the command's intent.
    event.stopPropagation()
    const { id, modifiers } = event.detail
    if (id === 'shortcuts') {
      this.emitEmpty('mn-editor-shortcuts-open')
      return
    }
    const owner = id.split(':')[0]
    this.toolbarItems().find((item) => item.id === owner)?.run(id, {
      shiftKey: modifiers?.shiftKey === true,
      altKey: modifiers?.altKey === true,
      metaKey: modifiers?.metaKey === true,
      ctrlKey: modifiers?.ctrlKey === true,
    })
  }

  override render() {
    if (this.originalViewActive) return this.renderOriginalViewToolbar()
    if (this.readOnly) return this.renderReadOnlyToolbar()
    const hasResults = this.searchResultCount > 0
    const items = this.toolbarItems()
    const shown = items.filter((item) => !this.hiddenItems.has(item.id))
    const groups = [
      ['type', t('Type')],
      ['inline', t('Inline formatting')],
      ['block', t('Block formatting')],
      ['align', t('Text alignment')],
      ['history', t('Edit history')],
    ] as const

    return this.renderAdaptiveToolbar(true, html`
      <mn-toolbar
        class="toolbar editor-row"
        label=${t('Editor formatting')}
        variant="compact"
        @mousedown=${this.onToolbarMouseDown}
        @keydown=${this.onToolbarKeyDown}
        @focusin=${this.onToolbarFocusIn}
      >
        ${repeat(
          groups.filter(([id]) => shown.some((item) => item.group === id)),
          ([id]) => id,
          ([id, label]) => html`<mn-toolbar-group label=${label} divider>
            ${repeat(shown.filter((item) => item.group === id), (item) => item.id, (item) => item.render())}
          </mn-toolbar-group>`,
        )}

        <span class="toolbar-spacer" aria-hidden="true"></span>

        ${this.activationState === 'offline-clean' || this.activationState === 'offline-dirty'
          ? html`<span
              data-document-sync-badge
              data-activation-state=${this.activationState}
              data-activation-durability=${this.activationDurability}
              role="status"
            >${this.activationDurability === 'failed'
              ? t('Offline · Local save failed')
              : this.activationDurability === 'pending'
              ? t('Saving locally…')
              : this.activationState === 'offline-dirty'
                ? t('Offline · Saved locally')
                : t('Offline · Ready')}</span>`
          : nothing}

        <div class="search-anchor">
          ${repeat(shown.filter((item) => item.group === undefined), (item) => item.id, (item) => item.render())}
          <mn-dropdown-button
            data-toolbar-more
            icon-name="more-horizontal"
            trigger-label=${t('More formatting')}
            menu-label=${t('More formatting')}
            .entries=${this.moreEntries(items)}
            placement="bottom-end"
            size="sm"
            variant="toolbar"
            @mn-select=${this.onMoreSelect}
          ></mn-dropdown-button>
          ${this.searchOpen
            ? html`
                <div class="find-bar" popover="manual" data-open="true">
                  <div class="find-row">
                    <input
                      autocapitalize="off"
                      autocorrect="off"
                      writingsuggestions="false"
                      data-search-input
                      type="search"
                      autocomplete="off"
                      spellcheck="false"
                      placeholder=${t('Find')}
                      .value=${this.searchQuery}
                      @input=${this.onSearchInput}
                      @keydown=${this.onSearchKeyDown}
                    />
                    <span class="find-count" data-search-count>${this.resultLabel()}</span>
                    <span class="find-nav">
                      <mn-icon-button
                        data-search-prev
                        .icon=${'chevron-left'}
                        .label=${t('Previous match')}
                        .size=${'sm'}
                        .disabled=${!hasResults}
                        @click=${() => this.emitEmpty('mn-editor-search-prev')}
                      ></mn-icon-button>
                      <mn-icon-button
                        data-search-next
                        .icon=${'chevron-right'}
                        .label=${t('Next match')}
                        .size=${'sm'}
                        .disabled=${!hasResults}
                        @click=${() => this.emitEmpty('mn-editor-search-next')}
                      ></mn-icon-button>
                      <mn-icon-button
                        data-search-close
                        .icon=${'close'}
                        .label=${t('Close find')}
                        .size=${'sm'}
                        @click=${() => this.emitEmpty('mn-editor-search-close')}
                      ></mn-icon-button>
                    </span>
                  </div>
                  <div class="replace-row">
                    <input
                      autocapitalize="off"
                      autocorrect="off"
                      writingsuggestions="false"
                      data-replace-input
                      type="text"
                      autocomplete="off"
                      spellcheck="false"
                      placeholder=${t('Replace')}
                      .value=${this.replaceQuery}
                      @input=${this.onReplaceInput}
                      @keydown=${this.onReplaceKeyDown}
                    />
                    <span class="replace-actions">
                      <mn-button
                        data-replace-current
                        variant="secondary"
                        size="xs"
                        .label=${t('Replace')}
                        .disabled=${!hasResults}
                        @click=${() => this.emitEmpty('mn-editor-replace-current')}
                      ></mn-button>
                      <mn-button
                        data-replace-all
                        variant="secondary"
                        size="xs"
                        .label=${t('All')}
                        .disabled=${!hasResults}
                        @click=${() => this.emitEmpty('mn-editor-replace-all')}
                      ></mn-button>
                    </span>
                  </div>
                </div>
              `
            : nothing}
        </div>
      </mn-toolbar>
    `)
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-editor-toolbar': MnEditorToolbar
  }
}
