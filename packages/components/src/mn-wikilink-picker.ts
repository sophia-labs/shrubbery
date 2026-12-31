/**
 * mn-wikilink-picker - Garden's wikilink quick-picker surface, shell-neutral.
 *
 * Garden's original component owned filesystem lookups and block fetches. This
 * lift keeps the popup, phases, keyboard behavior, and events, while receiving
 * documents/blocks/predicates as controlled data from a shell.
 */

import { LocaleController, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, query } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import { inkChosen, inkFocus } from './ink-rules.js'

export type MnWikiLinkPickerPhase = 'document' | 'block' | 'predicate'

/**
 * 'link' is the [[ picker: Enter on a document links it. 'wire' is the quick
 * wire flow (Mod-;): document, then block (row 0 wires to the whole
 * document), then the predicate drum, where the arrow keys left and right
 * set the direction. Every step takes an Enter, so the predicate is always
 * seen (2026-10-07).
 */
export type MnWikiLinkPickerFlow = 'link' | 'wire'

export type MnWikiLinkWireDirection = 'forward' | 'reverse' | 'bidirectional'

const WIRE_DIRECTIONS: readonly MnWikiLinkWireDirection[] = ['forward', 'reverse', 'bidirectional']

/** Rows the drum shows on each side of the selected predicate. */
const DRUM_REACH = 3

export interface MnWikiLinkDocumentItem {
  readonly id: string
  readonly label: string
  readonly type?: 'document' | 'artifact'
  readonly parentId?: string | null
}

export interface MnWikiLinkBlockItem {
  readonly id: string
  readonly type: 'heading' | 'paragraph' | 'listItem' | 'blockquote' | 'codeBlock'
  readonly level?: number
  readonly text: string
  readonly preview?: string
}

export interface MnWikiLinkPredicateItem {
  readonly uri: string
  readonly label: string
  readonly category?: string
  readonly icon?: string
}

export interface MnWikiLinkPickerSelectDetail {
  readonly document: MnWikiLinkDocumentItem
  readonly block?: MnWikiLinkBlockItem
  readonly predicate?: MnWikiLinkPredicateItem
  /** Set by the wire flow only. */
  readonly direction?: MnWikiLinkWireDirection
}

export interface MnWikiLinkPickerQueryDetail {
  readonly query: string
  readonly phase: MnWikiLinkPickerPhase
}

export interface MnWikiLinkPickerPhaseRequestDetail {
  readonly phase: MnWikiLinkPickerPhase
  readonly document?: MnWikiLinkDocumentItem
  readonly block?: MnWikiLinkBlockItem
}

const DIRECTION_LABELS: Record<MnWikiLinkWireDirection, string> = {
  forward: 'this to that',
  reverse: 'that to this',
  bidirectional: 'both',
}

/** A block's text cut to fit the sentence on one or two lines. */
function clip(text: string, max = 48): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function stop(event: Event): void {
  event.preventDefault()
  event.stopPropagation()
}

@customElement('mn-wikilink-picker')
export class MnWikiLinkPicker extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: none;
      color: var(--mn-color-text-primary, #111827);
      font: var(--mn-type-ui-size, 13px) / 1.35 var(--mn-font-chrome, system-ui, sans-serif);
    }

    :host([open]) {
      display: block;
    }

    .overlay {
      position: fixed;
      inset: 0;
      z-index: var(--mn-z-dropdown-backdrop, 900);
      background: transparent;
    }

    .container {
      position: fixed;
      z-index: var(--mn-z-dropdown, 1000);
      width: 360px;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      max-width: min(90vw, calc(100vw - var(--mn-space-4, 16px)));
      overflow: hidden;
      border: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.12));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-lg, 8px));
      background: var(--mn-color-surface-base, #fff);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-modal, 0 24px 64px rgba(15, 23, 42, 0.18)));
      animation: picker-slide-in var(--mn-transition-fast, 150ms) ease-out;
    }

    @keyframes picker-slide-in {
      from {
        opacity: 0;
        transform: translateY(-8px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .header {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.1));
    }

    .header-icon {
      display: inline-flex;
      flex: 0 0 auto;
      color: var(--mn-color-text-accent, #2563eb);
    }

    .phase-badge {
      flex: 0 0 auto;
      padding: 2px var(--mn-space-1-5, 6px);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: var(--mn-color-surface-accent, #e0ecff);
      color: var(--mn-color-text-accent-strong, #1d4ed8);
      font-size: var(--mn-text-2xs, 10px);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .phase-badge.block,
    .phase-badge.predicate {
      background: var(--mn-color-warning-surface, #fff7ed);
      color: var(--mn-color-warning-strong, #c2410c);
    }

    .selected-predicate {
      display: inline-flex;
      align-items: center;
      gap: var(--mn-space-1, 4px);
      flex: 0 1 auto;
      min-width: 0;
      max-width: 112px;
      overflow: hidden;
      color: var(--mn-color-text-accent, #2563eb);
      font-size: var(--mn-text-2xs, 10px);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .search {
      flex: 1 1 auto;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      font: inherit;
      font-size: var(--mn-type-ui-md-size, 14px);
    }

    .search::placeholder {
      color: var(--mn-color-text-muted, #6b7280);
    }

    .context {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.1));
      background: var(--mn-color-surface-accent, #e0ecff);
      color: var(--mn-color-text-accent-strong, #1d4ed8);
    }

    .context.predicate {
      background: var(--mn-color-warning-surface, #fff7ed);
      color: var(--mn-color-warning-strong, #c2410c);
    }

    .context-label {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .context-back {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      width: 24px;
      height: 24px;
      padding: 0;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: currentColor;
      cursor: pointer;
    }

    .context-back:hover,
    .context-back:focus-visible {
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.08));
      outline: none;
    }

    .results {
      max-height: 300px;
      overflow-y: auto;
    }

    /* The wire flow (Mod+;) reads whole blocks, so it is roomier than the
       link picker: compact still, just not by so much (2026-10-15). */
    .container.wire {
      width: 520px;
    }
    .container.wire .results {
      max-height: 440px;
    }

    /* A block row is its text, once, up to three lines. No type icon or level
       badge: headings read as headings by weight (2026-10-14). */
    .block-text {
      display: -webkit-box;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      line-height: 1.4;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
    }
    .block-text[data-heading] {
      font-weight: 600;
    }

    .empty,
    .loading {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 72px;
      padding: var(--mn-space-5, 20px);
      box-sizing: border-box;
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-type-ui-size, 13px);
      text-align: center;
    }

    .loading {
      gap: var(--mn-space-2, 8px);
    }

    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.12));
      border-top-color: var(--mn-color-border-accent, #2563eb);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .section-label,
    .predicate-group-label {
      display: flex;
      align-items: center;
      gap: var(--mn-space-1-5, 6px);
      padding: var(--mn-space-1-5, 6px) var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.08));
      background: var(--mn-color-surface-subtle, rgba(15, 23, 42, 0.035));
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-2xs, 10px);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .item {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2-5, 10px);
      width: 100%;
      min-height: 38px;
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font: inherit;
      text-align: left;
      box-sizing: border-box;
    }

    .item:hover,
    .item.selected {
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.06));
    }

    .item.selected {
      background: var(--mn-color-surface-accent, #e0ecff);
    }

    .item:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, #2563eb);
      outline-offset: -2px;
    }

    .item-icon,
    .chevron {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      width: 18px;
      color: var(--mn-color-text-muted, #6b7280);
    }

    .item-content {
      flex: 1 1 auto;
      min-width: 0;
    }

    .item-label {
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .item-preview {
      overflow: hidden;
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-type-ui-xs-size, 12px);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .badge {
      flex: 0 0 auto;
      padding: 2px var(--mn-space-1-5, 6px);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: var(--mn-color-surface-sunken, #f3f4f6);
      color: var(--mn-color-text-secondary, #374151);
      font-size: var(--mn-text-2xs, 10px);
      font-weight: 650;
    }

    .badge.h1 {
      background: var(--mn-color-surface-accent, #e0ecff);
      color: var(--mn-color-text-accent-strong, #1d4ed8);
    }

    .badge.h2 {
      background: var(--mn-color-surface-accent, #e0ecff);
      color: var(--mn-color-text-accent, #2563eb);
    }

    .hint {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-1-5, 6px) var(--mn-space-3, 12px);
      border-top: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.1));
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-xs, 12px);
    }

    kbd {
      display: inline-block;
      padding: 1px var(--mn-space-1, 4px);
      border-radius: var(--mn-flat-control-radius, 3px);
      background: var(--mn-color-surface-sunken, #f3f4f6);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-2xs, 10px);
    }

    .item.whole-document .item-label {
      color: var(--mn-color-text-accent-strong, #1d4ed8);
    }

    .sentence {
      padding: var(--mn-space-3, 12px) var(--mn-space-3, 12px) var(--mn-space-2, 8px);
      border-bottom: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.1));
      color: var(--mn-color-text-secondary, #374151);
      font-size: var(--mn-type-ui-size, 13px);
      line-height: 1.45;
    }

    .sentence-end {
      color: var(--mn-color-text-primary, #111827);
      font-weight: 600;
    }

    .sentence-predicate {
      color: var(--mn-color-text-accent-strong, #1d4ed8);
      font-weight: 700;
    }

    .directions {
      display: flex;
      gap: var(--mn-space-1, 4px);
      margin-top: var(--mn-space-2, 8px);
    }

    .direction {
      flex: 1 1 0;
      padding: 3px var(--mn-space-1-5, 6px);
      border: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.12));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: transparent;
      color: var(--mn-color-text-muted, #6b7280);
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-type-ui-xs-size, 12px);
    }

    .direction.active {
      border-color: var(--mn-color-border-accent, #2563eb);
      background: var(--mn-color-surface-accent, #e0ecff);
      color: var(--mn-color-text-accent-strong, #1d4ed8);
      font-weight: 650;
    }

    .drum {
      padding: var(--mn-space-1, 4px) 0;
    }

    .drum-row {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: var(--mn-space-2, 8px);
      width: 100%;
      min-height: 30px;
      padding: var(--mn-space-1, 4px) var(--mn-space-3, 12px);
      border: 0;
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      cursor: pointer;
      font: inherit;
      box-sizing: border-box;
    }

    .drum-row.selected {
      background: var(--mn-color-surface-accent, #e0ecff);
      color: var(--mn-color-text-accent-strong, #1d4ed8);
      font-weight: 700;
      font-size: var(--mn-type-ui-md-size, 14px);
    }

    .drum-row.reach-1 { opacity: 0.72; }
    .drum-row.reach-2 { opacity: 0.46; }
    .drum-row.reach-3 { opacity: 0.24; }

    .drum-category {
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-2xs, 10px);
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    /* Sophia: rules, not boxes. */
    ${inkFocus('.context-back, .direction')}
    ${inkChosen('.item.selected, .drum-row.selected')}
  `

  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: String }) flow: MnWikiLinkPickerFlow = 'link'
  /** The wire flow's source block text, for the sentence on the predicate step. */
  @property({ attribute: false }) sourceText = ''
  @property({ type: String }) direction: MnWikiLinkWireDirection = 'forward'
  @property({ type: String }) phase: MnWikiLinkPickerPhase = 'document'
  @property({ type: String }) query = ''
  @property({ type: Number }) selectedIndex = 0
  @property({ type: Number }) x = 0
  @property({ type: Number }) y = 0
  @property({ type: Boolean }) loading = false
  @property({ type: Boolean }) canCreate = false
  @property({ type: Boolean }) creating = false
  @property({ attribute: false }) failure: 'search' | 'create' | null = null
  @property({ type: Number }) heightLimit = 0
  @property({ type: Boolean }) above = false
  @property({ attribute: false }) documents: readonly MnWikiLinkDocumentItem[] = []
  @property({ attribute: false }) blocks: readonly MnWikiLinkBlockItem[] = []
  @property({ attribute: false }) predicates: readonly MnWikiLinkPredicateItem[] = []
  @property({ attribute: false }) selectedDocument: MnWikiLinkDocumentItem | null = null
  @property({ attribute: false }) selectedBlock: MnWikiLinkBlockItem | null = null
  @property({ attribute: false }) selectedPredicate: MnWikiLinkPredicateItem | null = null

  @query('[data-wikilink-search]') private searchInput?: HTMLInputElement

  private focusPending = false

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('keydown', this.handleDocumentKeydown, true)
  }

  override disconnectedCallback(): void {
    document.removeEventListener('keydown', this.handleDocumentKeydown, true)
    super.disconnectedCallback()
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // A new step starts at its first row. The shell sends selectedIndex 0 on
    // every step change, but Lit skips a binding whose value did not change,
    // so the index the arrow keys set here would carry into the next step.
    if (changed.has('phase') && changed.get('phase') !== undefined) this.selectedIndex = 0
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) this.focusPending = true
    if (
      changed.has('documents') ||
      changed.has('blocks') ||
      changed.has('predicates') ||
      changed.has('phase')
    ) {
      this.clampSelectedIndex()
    }
    if (this.focusPending) {
      this.focusPending = false
      window.setTimeout(() => this.searchInput?.focus(), 0)
    }
  }

  show(): void {
    this.open = true
  }

  hide(): void {
    this.close()
  }

  private get items(): readonly (MnWikiLinkDocumentItem | MnWikiLinkBlockItem | MnWikiLinkPredicateItem)[] {
    if (this.phase === 'block') return this.blocks
    if (this.phase === 'predicate') return this.predicates
    return this.documents
  }

  private get placeholder(): string {
    if (this.phase === 'block') return t('Search blocks...')
    if (this.phase === 'predicate') return t('Search predicates...')
    return t('Search documents...')
  }

  private get phaseLabel(): string {
    if (this.phase === 'block') return t('Block')
    if (this.phase === 'predicate') return 'Predicate'
    return this.flow === 'link' ? t('Link to…') : t('Wire to')
  }

  private get emptyLabel(): string {
    if (this.phase === 'block') return this.blocks.length === 0 ? 'No blocks in document. Press Enter to link to document.' : 'No matching blocks'
    if (this.phase === 'predicate') return t('No predicates found')
    return t('No documents found')
  }

  private get createTitle(): string {
    if (!this.canCreate || this.flow !== 'link' || this.phase !== 'document' ||
        this.loading || this.failure === 'search') return ''
    const title = this.query.trim()
    if (!title || this.documents.some(item => item.label.trim().toLowerCase() === title.toLowerCase())) return ''
    return title
  }

  /** Rows in the current list, including an optional action. */
  private get rowCount(): number {
    if (this.flow === 'wire' && this.phase === 'block') return this.blocks.length + 1
    return this.items.length + (this.createTitle ? 1 : 0)
  }

  private clampSelectedIndex(): void {
    const max = Math.max(0, this.rowCount - 1)
    if (this.selectedIndex > max) this.selectedIndex = max
    if (this.selectedIndex < 0) this.selectedIndex = 0
  }

  private handleDocumentKeydown = (event: KeyboardEvent): void => {
    if (!this.open || event.isComposing || event.keyCode === 229) return
    if (this.creating) {
      if (event.key === 'Escape') this.close(true)
      stop(event)
      return
    }
    this.handleKeyDown(event)
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (this.flow === 'wire') {
      this.handleWireKeyDown(event)
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        stop(event)
        this.selectedIndex = Math.min(this.selectedIndex + 1, Math.max(0, this.rowCount - 1))
        this.scrollToSelected()
        break
      case 'ArrowUp':
        stop(event)
        this.selectedIndex = Math.max(this.selectedIndex - 1, 0)
        this.scrollToSelected()
        break
      case 'ArrowRight':
        if (this.phase === 'document' && this.documents[this.selectedIndex] &&
            this.searchInput?.selectionStart === this.query.length) {
          stop(event)
          this.requestPhase('block')
        }
        break
      case 'ArrowLeft':
        if (this.phase !== 'document') {
          stop(event)
          this.requestPhase('document')
        }
        break
      case 'Tab':
        stop(event)
        this.requestPhase(event.shiftKey ? 'predicate' : 'block')
        break
      case 'Enter':
        stop(event)
        this.selectCurrent()
        break
      case 'Escape':
        stop(event)
        if (this.phase === 'document') this.close(true)
        else this.requestPhase('document')
        break
      default:
        break
    }
  }

  private handleWireKeyDown(event: KeyboardEvent): void {
    const count = Math.max(1, this.rowCount)
    const drum = this.phase === 'predicate'
    switch (event.key) {
      case 'ArrowDown':
        stop(event)
        this.selectedIndex = drum ? (this.selectedIndex + 1) % count : Math.min(this.selectedIndex + 1, count - 1)
        if (!drum) this.scrollToSelected()
        break
      case 'ArrowUp':
        stop(event)
        this.selectedIndex = drum ? (this.selectedIndex - 1 + count) % count : Math.max(this.selectedIndex - 1, 0)
        if (!drum) this.scrollToSelected()
        break
      case 'ArrowRight':
        stop(event)
        if (drum) this.stepDirection(1)
        else this.selectCurrent()
        break
      case 'ArrowLeft':
        stop(event)
        if (drum) this.stepDirection(-1)
        else if (this.phase === 'block') this.requestPhase('document')
        break
      case 'Tab':
        stop(event)
        if (drum) this.stepDirection(event.shiftKey ? -1 : 1)
        else if (!event.shiftKey) this.selectCurrent()
        else if (this.phase === 'block') this.requestPhase('document')
        break
      case 'Enter':
        stop(event)
        this.selectCurrent()
        break
      case 'Escape':
        stop(event)
        if (this.phase === 'document') this.close()
        else this.requestPhase(this.phase === 'predicate' ? 'block' : 'document')
        break
      default:
        break
    }
  }

  private stepDirection(step: 1 | -1): void {
    const index = WIRE_DIRECTIONS.indexOf(this.direction)
    this.direction = WIRE_DIRECTIONS[(index + step + WIRE_DIRECTIONS.length) % WIRE_DIRECTIONS.length]
  }

  /** The block the wire flow's block step has selected; undefined on the whole-document row. */
  private wireBlockAtSelection(): MnWikiLinkBlockItem | undefined {
    if (this.selectedIndex === 0) return undefined
    return this.blocks[this.selectedIndex - 1]
  }

  private scrollToSelected(): void {
    window.requestAnimationFrame(() => {
      this.shadowRoot
        ?.querySelector<HTMLElement>(`[data-picker-index="${this.selectedIndex}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    })
  }

  private close(restoreFocus = false): void {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new CustomEvent('mn-close', { detail: { restoreFocus }, bubbles: true, composed: true }))
  }

  private setQuery(value: string): void {
    this.query = value
    this.selectedIndex = 0
    this.dispatchEvent(
      new CustomEvent<MnWikiLinkPickerQueryDetail>('mn-wikilink-query', {
        detail: { query: value, phase: this.phase },
        bubbles: true,
        composed: true,
      }),
    )
  }

  private requestPhase(phase: MnWikiLinkPickerPhase): void {
    if (this.phase === 'document' && (this.loading || this.creating || this.createTitle && this.selectedIndex === this.documents.length)) return
    const document = this.phase === 'document'
      ? this.documents[this.selectedIndex]
      : this.selectedDocument ?? undefined
    const block = this.phase !== 'block'
      ? this.selectedBlock ?? undefined
      : this.flow === 'wire'
        ? this.wireBlockAtSelection()
        : this.blocks[this.selectedIndex]
    this.dispatchEvent(
      new CustomEvent<MnWikiLinkPickerPhaseRequestDetail>('mn-wikilink-phase-request', {
        detail: { phase, document, block },
        bubbles: true,
        composed: true,
      }),
    )
  }

  private selectCurrent(): void {
    // While a block search is loading, the rows on screen belong to the
    // previous query; Enter waits for the current ones.
    if (this.loading || this.creating) return
    if (this.flow === 'wire') {
      this.advanceWire()
      return
    }
    if (this.phase === 'document') {
      const document = this.documents[this.selectedIndex]
      if (!document) {
        if (this.createTitle && this.selectedIndex === this.documents.length) {
          this.dispatchEvent(new CustomEvent('mn-wikilink-create', { bubbles: true, composed: true }))
        }
        return
      }
      this.dispatchSelect({ document, predicate: this.selectedPredicate ?? undefined })
      return
    }
    if (this.phase === 'block') {
      const document = this.selectedDocument
      if (!document) return
      const block = this.blocks[this.selectedIndex]
      this.dispatchSelect({
        document,
        block: block ?? undefined,
        predicate: this.selectedPredicate ?? undefined,
      })
      return
    }
    const predicate = this.predicates[this.selectedIndex]
    if (!predicate) return
    if (this.selectedDocument) {
      this.dispatchSelect({
        document: this.selectedDocument,
        block: this.selectedBlock ?? undefined,
        predicate,
      })
      return
    }
    this.selectedPredicate = predicate
    this.requestPhase('document')
  }

  /** Enter in the wire flow: document, then block, then the wire itself. */
  private advanceWire(): void {
    if (this.phase === 'document') {
      if (!this.documents[this.selectedIndex]) return
      this.requestPhase('block')
      return
    }
    if (this.phase === 'block') {
      if (!this.selectedDocument) return
      this.requestPhase('predicate')
      return
    }
    const predicate = this.predicates[this.selectedIndex]
    if (!predicate || !this.selectedDocument) return
    this.dispatchSelect({
      document: this.selectedDocument,
      block: this.selectedBlock ?? undefined,
      predicate,
      direction: this.direction,
    })
  }

  private dispatchSelect(detail: MnWikiLinkPickerSelectDetail): void {
    this.dispatchEvent(
      new CustomEvent<MnWikiLinkPickerSelectDetail>('mn-wikilink-select', {
        detail,
        bubbles: true,
        composed: true,
      }),
    )
  }

  private renderContext(): TemplateResult | typeof nothing {
    if (this.flow === 'wire' && this.phase === 'predicate') return this.renderSentence()
    if (this.phase === 'block' && this.selectedDocument) {
      return html`
        <div class="context">
          ${icon('file-text', { size: 14 })}
          <span class="context-label">${this.selectedDocument.label}</span>
          <button type="button" class="context-back" title=${t('Back to documents')} @click=${() => this.requestPhase('document')}>
            ${icon('x', { size: 14 })}
          </button>
        </div>
      `
    }
    if (this.phase === 'predicate' && this.selectedDocument) {
      return html`
        <div class="context predicate">
          ${icon('file-text', { size: 14 })}
          <span class="context-label">${this.selectedDocument.label}</span>
          ${this.selectedBlock
            ? html`<span class="badge">${this.selectedBlock.preview?.slice(0, 20) || this.selectedBlock.text.slice(0, 20)}</span>`
            : nothing}
        </div>
      `
    }
    return nothing
  }

  private renderDocument(doc: MnWikiLinkDocumentItem, index: number): TemplateResult {
    return html`
      <button
        type="button"
        class=${index === this.selectedIndex ? 'item selected' : 'item'}
        role="option"
        aria-selected=${index === this.selectedIndex ? 'true' : 'false'}
        data-picker-index=${index}
        data-wikilink-candidate
        data-doc-id=${doc.id}
        @mouseenter=${() => {
          this.selectedIndex = index
        }}
        @mousedown=${(event: Event) => {
          stop(event)
          this.selectedIndex = index
          this.selectCurrent()
        }}
      >
        <span class="item-icon">${icon(doc.type === 'artifact' ? 'package' : 'file-text', { size: 14 })}</span>
        <span class="item-content">
          <span class="item-label">${doc.label}</span>
        </span>
        ${index === this.selectedIndex ? html`<span class="chevron">${icon('chevron-right', { size: 14 })}</span>` : nothing}
      </button>
    `
  }

  private renderBlock(block: MnWikiLinkBlockItem, index: number): TemplateResult {
    return html`
      <button
        type="button"
        class=${index === this.selectedIndex ? 'item selected' : 'item'}
        role="option"
        aria-selected=${index === this.selectedIndex ? 'true' : 'false'}
        data-picker-index=${index}
        data-wikilink-block
        data-block-id=${block.id}
        @mouseenter=${() => {
          this.selectedIndex = index
        }}
        @mousedown=${(event: Event) => {
          stop(event)
          this.selectedIndex = index
          this.selectCurrent()
        }}
      >
        <span class="item-content">
          <span class="block-text" ?data-heading=${block.type === 'heading'}>${block.text}</span>
        </span>
      </button>
    `
  }

  private renderPredicateGroups(): TemplateResult[] {
    const out: TemplateResult[] = []
    let current = ''
    this.predicates.forEach((predicate, index) => {
      const category = predicate.category || 'Default'
      if (category !== current) {
        current = category
        out.push(html`
          <div class="predicate-group-label">
            ${icon(predicate.icon || 'zap', { size: 12 })}
            ${localizeLabel(category)}
          </div>
        `)
      }
      out.push(html`
        <button
          type="button"
          class=${index === this.selectedIndex ? 'item selected' : 'item'}
          role="option"
          aria-selected=${index === this.selectedIndex ? 'true' : 'false'}
          data-picker-index=${index}
          data-wikilink-predicate
          data-predicate-uri=${predicate.uri}
          @mouseenter=${() => {
            this.selectedIndex = index
          }}
          @mousedown=${(event: Event) => {
            stop(event)
            this.selectedIndex = index
            this.selectCurrent()
          }}
        >
          <span class="item-content">
            <span class="item-label">${predicate.label}</span>
          </span>
        </button>
      `)
    })
    return out
  }

  /** The claim the wire will make, in reading order for the chosen direction. */
  private renderSentence(): TemplateResult {
    const source = clip(this.sourceText) || 'This block'
    const target = clip(this.selectedBlock?.text ?? '') || this.selectedDocument?.label || 'the document'
    const predicate = this.predicates[this.selectedIndex]?.label ?? '…'
    const [first, second] = this.direction === 'reverse' ? [target, source] : [source, target]
    return html`
      <div class="sentence" data-wire-sentence>
        <span class="sentence-end">${first}</span>
        <span class="sentence-predicate">${predicate}</span>
        <span class="sentence-end">${second}</span>${this.direction === 'bidirectional' ? html`, and back` : nothing}
        <div class="directions" role="radiogroup" aria-label=${t('Direction')}>
          ${WIRE_DIRECTIONS.map((direction) => html`
            <button
              type="button"
              class=${direction === this.direction ? 'direction active' : 'direction'}
              role="radio"
              aria-checked=${direction === this.direction ? 'true' : 'false'}
              data-wire-direction=${direction}
              @mousedown=${(event: Event) => {
                stop(event)
                this.direction = direction
              }}
            >${icon(direction === 'forward' ? 'arrow-right' : direction === 'reverse' ? 'arrow-left' : 'compare', { size: 14 })} ${DIRECTION_LABELS[direction]}</button>
          `)}
        </div>
      </div>
    `
  }

  /** The block step of the wire flow: the whole document first, then its blocks. */
  private renderWireBlocks(): TemplateResult[] {
    const wholeDocument = html`
      <button
        type="button"
        class=${this.selectedIndex === 0 ? 'item whole-document selected' : 'item whole-document'}
        role="option"
        aria-selected=${this.selectedIndex === 0 ? 'true' : 'false'}
        data-picker-index="0"
        data-wikilink-whole-document
        @mouseenter=${() => {
          this.selectedIndex = 0
        }}
        @mousedown=${(event: Event) => {
          stop(event)
          this.selectedIndex = 0
          this.selectCurrent()
        }}
      >
        <span class="item-icon">${icon('file-text', { size: 14 })}</span>
        <span class="item-content"><span class="item-label">${t('Wire to document')}</span></span>
      </button>
    `
    return [wholeDocument, ...this.blocks.map((block, index) => this.renderBlock(block, index + 1))]
  }

  /**
   * The predicate drum: the selected predicate in the middle, its neighbours
   * fading above and below, wrapping at both ends. Each predicate appears at
   * most once, so a short filtered list shows without repeats.
   */
  private renderDrum(): TemplateResult {
    const count = this.predicates.length
    const above = Math.min(DRUM_REACH, Math.floor((count - 1) / 2))
    const below = Math.min(DRUM_REACH, count - 1 - above)
    const rows: TemplateResult[] = []
    for (let offset = -above; offset <= below; offset++) {
      const index = (this.selectedIndex + offset + count) % count
      const predicate = this.predicates[index]
      const reach = Math.abs(offset)
      rows.push(html`
        <button
          type="button"
          class=${reach === 0 ? 'drum-row selected' : `drum-row reach-${reach}`}
          role="option"
          aria-selected=${reach === 0 ? 'true' : 'false'}
          data-picker-index=${index}
          data-wikilink-predicate
          data-predicate-uri=${predicate.uri}
          @mousedown=${(event: Event) => {
            stop(event)
            if (reach === 0) this.selectCurrent()
            else this.selectedIndex = index
          }}
        >
          <span>${predicate.label}</span>
          ${predicate.category && predicate.category !== 'Default'
            ? html`<span class="drum-category">${localizeLabel(predicate.category)}</span>`
            : nothing}
        </button>
      `)
    }
    return html`<div class="drum" data-wire-drum>${rows}</div>`
  }

  private renderCreate(title: string): TemplateResult {
    const index = this.documents.length
    const selected = this.selectedIndex === index
    return html`
      <button
        type="button"
        class=${selected ? 'item selected' : 'item'}
        role="option"
        aria-selected=${selected}
        data-picker-index=${index}
        data-wikilink-create
        title=${title}
        @mouseenter=${() => { this.selectedIndex = index }}
        @mousedown=${(event: MouseEvent) => {
          stop(event)
          if (event.button !== 0) return
          this.selectedIndex = index
          this.selectCurrent()
        }}
        @click=${(event: MouseEvent) => {
          if (event.detail !== 0) return
          this.selectedIndex = index
          this.selectCurrent()
        }}
      >
        <span class="item-icon">${icon('plus', { size: 14 })}</span>
        <span class="item-content"><span class="item-label">${t('New document')} “${title}”</span></span>
      </button>
    `
  }

  private renderResults(): TemplateResult | TemplateResult[] {
    if (this.failure === 'search') return html`<div class="empty" role="alert">${t('Search failed')}</div>`
    if (this.creating) return html`<div class="loading" role="status">${t('sharing.creating')}</div>`
    const title = this.createTitle
    if (title) {
      const rows = this.documents.map((doc, index) => this.renderDocument(doc, index))
      if (this.failure === 'create') {
        rows.push(html`<div class="empty" role="alert">${t('Could not create the document. Try again.')}</div>`)
      }
      rows.push(this.renderCreate(title))
      return rows
    }
    // A refresh keeps the rows already on screen; the spinner is only for an
    // empty list, so typing in a long document does not blank it each key.
    if (this.loading && this.items.length === 0) {
      return html`<div class="loading"><span class="spinner" aria-hidden="true"></span>${t('Loading...')}</div>`
    }
    if (this.flow === 'wire' && this.phase === 'block') return this.renderWireBlocks()
    if (this.items.length === 0) {
      return html`<div class="empty">${this.emptyLabel}</div>`
    }
    if (this.flow === 'wire' && this.phase === 'predicate') return this.renderDrum()
    if (this.phase === 'block') return this.blocks.map((block, index) => this.renderBlock(block, index))
    if (this.phase === 'predicate') return this.renderPredicateGroups()
    return this.documents.map((doc, index) => this.renderDocument(doc, index))
  }

  private renderHint(): TemplateResult {
    if (this.flow === 'wire') {
      return html`
        <div class="hint">
          ${this.phase === 'predicate'
            ? html`<span><kbd>↑↓</kbd> ${t('predicate')}</span><span><kbd>←→</kbd> direction</span><span><kbd>Enter</kbd> wire</span><span><kbd>Esc</kbd> back</span>`
            : html`<span><kbd>↑↓</kbd> navigate</span><span><kbd>Enter</kbd> next</span><span><kbd>Esc</kbd> ${this.phase === 'document' ? 'close' : 'back'}</span>`}
        </div>
      `
    }
    return html`
      <div class="hint">
        <span><kbd>↑↓</kbd> navigate</span>
        <span><kbd>Enter</kbd> ${this.createTitle && this.selectedIndex === this.documents.length ? t('Create') : 'select'}</span>
        ${this.phase === 'document' && this.documents.length === 0 ? html`<span><kbd>Esc</kbd> ${t('Cancel')}</span>` : this.phase === 'document'
          ? html`<span><kbd>→</kbd><kbd>Tab</kbd> block</span><span><kbd>⇧Tab</kbd> ${t('predicate')}</span>`
          : this.phase === 'block'
            ? html`<span><kbd>←</kbd><kbd>Esc</kbd> back</span><span><kbd>⇧Tab</kbd> ${t('predicate')}</span>`
            : html`<span><kbd>Esc</kbd> back</span>`}
      </div>
    `
  }

  override render() {
    if (!this.open) return nothing
    const bounds = this.heightLimit > 0 ? `max-height: ${this.heightLimit}px;` : ''
    const style = `left: ${this.x}px; top: ${this.y}px; ${bounds}${this.above ? 'translate: 0 -100%;' : ''}`
    return html`
      <div class="overlay" @mousedown=${() => this.close()}></div>
      <section
        class=${this.flow === 'wire' ? 'container wire' : 'container'}
        style=${style}
        role="dialog"
        aria-label=${t('Wikilink picker')}
        data-wikilink-picker
        @mousedown=${(event: Event) => event.stopPropagation()}
      >
        <header class="header">
          <span class="header-icon" aria-hidden="true">${icon('git-branch', { size: 16 })}</span>
          <span class=${`phase-badge ${this.phase}`}>${this.phaseLabel}</span>
          ${this.selectedPredicate && this.phase !== 'predicate'
            ? html`<span class="selected-predicate">${icon('zap', { size: 10 })}${this.selectedPredicate.label}</span>`
            : nothing}
          <input
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            writingsuggestions="false"
            class="search"
            type="text"
            data-wikilink-search
            ?readonly=${this.creating}
            placeholder=${this.placeholder}
            .value=${this.query}
            @input=${(event: Event) => this.setQuery((event.target as HTMLInputElement).value)}
          />
        </header>
        ${this.renderContext()}
        <div class="results" role="listbox" aria-label=${this.phaseLabel} aria-busy=${this.loading ? 'true' : 'false'} data-wikilink-results>
          ${this.renderResults()}
        </div>
        ${this.renderHint()}
      </section>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-wikilink-picker': MnWikiLinkPicker
  }
}
