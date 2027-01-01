/**
 * mn-document-switcher - controlled global search / command palette.
 *
 * Garden's original switcher owns filesystem-store subscriptions, block search,
 * semantic index setup, command-registry execution, and wire completion. This
 * Shrubbery lift keeps the palette UI and keyboard behavior only: callers provide
 * document/block/action rows and receive composed intents for all host work.
 */

import { LocaleController, formatShortcutLabel, localeSource, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, query } from 'lit/decorators.js'
import { guard } from 'lit/directives/guard.js'
import { repeat } from 'lit/directives/repeat.js'
import type { MenuEntry, MenuSelectDetail } from '@shrubbery/nucleus'
import { SkinAware } from './skin-aware.js'
import { containTab, deepestActiveElement } from './modal-focus.js'
import { icon, iconStyles } from './icons.js'
import './mn-context-menu.js'
import type { MnContextMenu } from './mn-context-menu.js'
import { inkChosen, inkFocus, inkSegment, inkText } from './ink-rules.js'

export type MnDocumentSwitcherScope = 'all' | 'documents' | 'blocks' | 'actions'
export type MnDocumentSwitcherSort = 'smart' | 'exact' | 'alphabetical'
export type MnDocumentSwitcherStatus = 'idle' | 'loading' | 'indexing' | 'wiring' | 'error'
export type MnDocumentSwitcherMatchSource = 'lexical' | 'semantic' | 'both' | 'hybrid' | string

export interface MnDocumentSwitcherDocumentItem {
  readonly kind: 'document'
  readonly id: string
  readonly documentId?: string | null
  readonly graphId?: string | null
  readonly label: string
  readonly path?: string | null
  readonly readOnly?: boolean
  readonly score?: number
  readonly compositeScore?: number
}

export interface MnDocumentSwitcherBlockItem {
  readonly kind: 'block'
  readonly id: string
  readonly documentId: string
  readonly blockId: string
  readonly graphId?: string | null
  readonly label: string
  readonly snippet?: string | null
  readonly path?: string | null
  /** The note's containing folders. The existing path may describe its block type instead. */
  readonly folderPath?: string | null
  readonly matchSource?: MnDocumentSwitcherMatchSource | null
  readonly score?: number
  readonly compositeScore?: number
}

export type MnDocumentSwitcherItem = MnDocumentSwitcherDocumentItem | MnDocumentSwitcherBlockItem

export interface MnDocumentSwitcherAction {
  readonly id: string
  readonly label: string
  readonly category?: string | null
  readonly icon?: string | null
  readonly shortcut?: string | null
  readonly disabled?: boolean
}

export interface MnDocumentSwitcherQueryDetail {
  readonly query: string
  readonly scope: MnDocumentSwitcherScope
}

export interface MnDocumentSwitcherScopeDetail {
  readonly scope: MnDocumentSwitcherScope
}

export interface MnDocumentSwitcherSortDetail {
  readonly sort: MnDocumentSwitcherSort
}

export interface MnDocumentSwitcherOpenDocumentDetail {
  readonly graphId: string | null
  readonly documentId: string
  readonly item: MnDocumentSwitcherDocumentItem | MnDocumentSwitcherBlockItem
}

export interface MnDocumentSwitcherOpenBlockDetail extends MnDocumentSwitcherOpenDocumentDetail {
  readonly blockId: string
  readonly split?: boolean
}

export interface MnDocumentSwitcherIntentDetail {
  readonly graphId: string | null
  readonly documentId: string
  readonly item: MnDocumentSwitcherItem
}

export interface MnDocumentSwitcherActionDetail {
  readonly actionId: string
  readonly action: MnDocumentSwitcherAction
}

export interface MnDocumentSwitcherWireTargetDetail {
  readonly graphId: string | null
  readonly documentId: string
  readonly blockId?: string
  readonly item: MnDocumentSwitcherItem
}

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function itemKey(item: MnDocumentSwitcherItem, index: number): string {
  return item.id || `${item.kind}-${index}`
}

function documentIdOf(item: MnDocumentSwitcherItem | undefined): string {
  if (!item) return ''
  return item.kind === 'document' ? trimmed(item.documentId) || item.id : item.documentId
}

const PREVIEW_LENGTH = 180
// At most 17 rows fit in the 680px dialog. Prepare a generous margin for scrolling.
const DOCUMENT_RADIUS = 48

/** Titles are matched with runs of whitespace collapsed by the search service. */
function compactText(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

/** Escape punctuation and keep user input as plain text, including inside marks. */
function literalPattern(query: string): RegExp | null {
  const phrase = compactText(query)
  if (!phrase || phrase.length > PREVIEW_LENGTH) return null
  return new RegExp(phrase.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), 'giu')
}

/** Keep the first match in the visible part of a two-line passage. */
function passagePreview(value: string, pattern: RegExp | null): string {
  const text = compactText(value)
  const hit = pattern ? text.search(pattern) : -1
  let start = hit > 48 ? hit - 28 : 0
  if (start > 0) {
    const space = text.indexOf(' ', start)
    if (space >= 0 && space < hit - 10) start = space + 1
  }
  const end = start + PREVIEW_LENGTH
  // A slice boundary can fall between the two code units of a character.
  const preview = text.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')
  return (start ? '…' : '') + preview + (end < text.length ? '…' : '')
}

function highlight(value: string, pattern: RegExp | null): string | (string | TemplateResult)[] {
  if (!pattern) return value
  const parts: (string | TemplateResult)[] = []
  let offset = 0
  for (const match of value.matchAll(pattern)) {
    const start = match.index!
    parts.push(value.slice(offset, start), html`<mark>${match[0]}</mark>`)
    offset = start + match[0].length
  }
  if (!offset) return value
  parts.push(value.slice(offset))
  return parts
}

/** In a single-line title, let the context shrink before the actual hit. */
function highlightLine(value: string, pattern: RegExp | null): string | TemplateResult {
  if (!pattern) return value
  const text = compactText(value)
  const match = text.matchAll(pattern).next().value
  if (!match) return value
  const start = match.index!
  const after = start + match[0].length
  return html`<span class="hit-line"><span>${text.slice(0, start)}</span><mark>${match[0]}</mark><span>${highlight(text.slice(after), pattern)}</span></span>`
}

function shortFolderPath(path: string): string {
  const folders = path.split(' / ')
  return folders.length > 2 ? `… / ${folders.slice(-2).join(' / ')}` : path
}

/** True when none of the typed words appears in the passage: it is here for resemblance alone. */
function resemblesOnly(item: MnDocumentSwitcherBlockItem, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return false
  const text = `${item.label} ${item.snippet ?? ''}`.toLowerCase()
  return !words.some(word => text.includes(word))
}

@customElement('mn-document-switcher')
export class MnDocumentSwitcher extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: none;
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    :host([open]) {
      display: block;
    }

    .backdrop {
      position: fixed;
      inset: 0;
      z-index: var(--mn-z-modal-backdrop, 1300);
      background: var(--mn-color-backdrop, rgba(24, 29, 24, 0.26));
    }

    .container {
      position: fixed;
      top: 12%;
      left: 50%;
      z-index: var(--mn-z-modal, 1400);
      display: flex;
      width: min(92vw, 740px);
      max-height: min(72vh, 680px);
      min-height: 240px;
      overflow: hidden;
      flex-direction: column;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-lg, 8px));
      background: var(--mn-color-surface-base, #fff);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-xl, 0 24px 80px rgba(15, 23, 42, 0.24)));
      transform: translateX(-50%);
      box-sizing: border-box;
    }

    .input-row {
      display: flex;
      min-height: 58px;
      flex: 0 0 auto;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      padding: 0 var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-default, #d1d5db);
      box-sizing: border-box;
    }

    .leading-icon {
      display: inline-flex;
      width: 22px;
      flex: 0 0 auto;
      justify-content: center;
      color: var(--mn-color-text-muted, #6b7280);
    }

    .close-button {
      display: inline-grid;
      flex: 0 0 32px;
      height: 32px;
      place-items: center;
      padding: 0;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
    }

    .semantic-button,
    .scope-button,
    .sort-button {
      display: inline-flex;
      min-height: 28px;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      box-sizing: border-box;
    }

    .semantic-button,
    .scope-button,
    .sort-button {
      padding: 0 9px;
      white-space: nowrap;
    }

    .close-button:hover,
    .semantic-button:hover,
    .scope-button:hover,
    .sort-button:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }

    .semantic-button[aria-pressed='true'],
    .scope-button[data-active='true'],
    .sort-button[data-active='true'] {
      border-color: var(--mn-color-border-accent, #93c5fd);
      background: var(--mn-color-surface-accent, #eff6ff);
      color: var(--mn-color-text-accent, #1d4ed8);
      font-weight: 700;
    }

    .input {
      flex: 1 1 auto;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      font: inherit;
      font-size: var(--mn-text-md, 15px);
    }

    .input::placeholder {
      color: var(--mn-color-text-tertiary, #9ca3af);
    }

    .controls {
      display: flex;
      min-height: 48px;
      flex: 0 0 auto;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-2, 8px) var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-surface-sunken, #f8fafc);
      box-sizing: border-box;
    }

    .scope-group,
    .sort-group {
      display: inline-flex;
      flex-wrap: wrap;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-1, 4px);
    }

    .status {
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      text-align: right;
      overflow-wrap: anywhere;
    }

    .status[data-tone='error'],
    .empty[data-tone='error'] {
      color: var(--mn-color-danger, #dc2626);
    }

    .results {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
    }

    .empty {
      display: grid;
      min-height: 96px;
      box-sizing: border-box;
      overflow-wrap: anywhere;
      align-content: center;
      justify-content: center;
      padding: var(--mn-space-6, 24px);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-md, 15px);
      text-align: center;
    }

    .empty[data-offers-creation] {
      min-height: 0;
      padding: var(--mn-space-3, 12px);
      font-size: var(--mn-text-sm, 13px);
    }

    .row {
      display: flex;
      min-height: 56px;
      align-items: flex-start;
      gap: var(--mn-space-3, 12px);
      padding: 10px 14px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: transparent;
      cursor: pointer;
      box-sizing: border-box;
    }

    .row[data-selected='true'] {
      background: var(--mn-color-surface-accent, #eff6ff);
    }

    /* Keep the complete list available to keyboard and assistive technology.
       A document's minimum row height reserves its space off screen. Leave
       variable-height passage previews to ordinary layout. */
    .row[data-item-id]:not([data-passage]) {
      content-visibility: auto;
      contain-intrinsic-block-size: auto 0px;
      white-space: nowrap;
      overflow: hidden;
    }

    .row-icon {
      display: inline-flex;
      width: 20px;
      height: 20px;
      flex: 0 0 auto;
      align-items: center;
      justify-content: center;
      margin-top: 1px;
      color: var(--mn-color-text-muted, #6b7280);
    }

    .row-content {
      display: flex;
      min-width: 0;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 2px;
    }

    .row-top {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-2, 8px);
    }

    .row-label {
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      font-weight: 650;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .badge {
      display: inline-flex;
      min-height: 20px;
      flex: 0 0 auto;
      align-items: center;
      padding: 0 6px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-flat-control-radius, 999px);
      background: var(--mn-color-surface-sunken, #f8fafc);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-2xs, 11px);
      font-weight: 700;
      text-transform: var(--mn-flat-label-case, uppercase);
      white-space: nowrap;
    }

    .badge[data-tone='current'] {
      border-color: var(--mn-color-border-accent, #93c5fd);
      background: var(--mn-color-surface-accent, #eff6ff);
      color: var(--mn-color-text-accent, #1d4ed8);
    }

    .row-snippet,
    .row-path {
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .row-path {
      color: var(--mn-color-text-tertiary, #6b7280);
    }

    .hint {
      display: flex;
      flex: 0 0 auto;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--mn-space-4, 16px);
      padding: 9px 16px;
      border-top: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
    }

    kbd {
      display: inline-flex;
      min-height: 18px;
      align-items: center;
      padding: 0 5px;
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: var(--mn-color-surface-sunken, #f8fafc);
      color: var(--mn-color-text-secondary, #374151);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-2xs, 11px);
    }

    /* A key is printed as the keyboard has it, not in the chips' capitals. */
    .badge.shortcut {
      text-transform: none;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .result-summary {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      column-gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-1, 4px) var(--mn-space-4, 16px);
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
    }

    .result-count {
      font-variant-numeric: tabular-nums;
      font-weight: 600;
      text-wrap: balance;
    }

    .group-title {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-2, 8px) var(--mn-space-4, 16px) var(--mn-space-1, 4px);
      font-weight: var(--mn-font-weight-semibold, 600);
    }

    .group-title .row-path {
      max-width: 45%;
      font-weight: 400;
    }

    mark {
      border-radius: 2px;
      color: inherit;
      background: color-mix(in srgb, var(--mn-ref-ochre-400, #fbbf24) 38%, transparent);
      font-weight: 650;
    }

    .hit-line {
      display: inline-flex;
      vertical-align: bottom;
      max-width: 100%;
    }

    .hit-line > span,
    .hit-line > mark {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: pre;
    }

    .hit-line > mark {
      flex-shrink: 0;
      max-width: 100%;
    }

    .row[data-passage] {
      min-height: 40px;
      padding-block: 8px;
    }

    .row[data-passage] .row-snippet {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      white-space: normal;
      overflow-wrap: anywhere;
      color: var(--mn-color-text-primary, #111827);
      font-size: var(--mn-text-sm, 13px);
    }

    :host([data-skin='emporium']) .container {
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 4px));
    }

    :host([data-skin='emporium']) .semantic-button,
    :host([data-skin='emporium']) .scope-button,
    :host([data-skin='emporium']) .sort-button {
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 4px));
    }

    @media (max-width: 760px) {
      .container {
        top: 0;
        left: 0;
        width: 100vw;
        max-height: 70vh;
        min-height: 240px;
        border-radius: 0 0 var(--mn-flat-control-radius, var(--mn-radius-lg, 8px)) var(--mn-flat-control-radius, var(--mn-radius-lg, 8px));
        transform: none;
      }

    }

    @media (max-width: 620px) {
      .input-row,
      .controls {
        gap: var(--mn-space-2, 8px);
        padding-inline: var(--mn-space-3, 12px);
      }

      .hint {
        display: none;
      }
    }

    /* Sophia: rules, not boxes. */
    ${inkFocus('button')}
    ${inkText(".semantic-button:not([aria-pressed='true']), .scope-button:not([data-active='true']), .sort-button:not([data-active='true'])")}
    ${inkSegment(".semantic-button[aria-pressed='true'], .scope-button[data-active='true'], .sort-button[data-active='true']")}
    ${inkChosen(".row[data-selected='true']")}
  `

  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: String }) query = ''
  @property({ type: String }) scope: MnDocumentSwitcherScope = 'all'
  @property({ type: String }) sort: MnDocumentSwitcherSort = 'smart'
  @property({ type: Boolean, attribute: 'semantic-enabled' }) semanticEnabled = false
  @property({ type: Boolean, attribute: 'wire-mode' }) wireMode = false
  @property({ type: String }) status: MnDocumentSwitcherStatus = 'idle'
  @property({ type: String }) statusText = ''
  /** How the results were matched, stated once for the whole list. */
  @property({ type: String }) method = ''
  @property({ attribute: false }) blockLimitReached = false
  @property({ type: String }) graphId = ''
  @property({ attribute: false }) activeDocumentId: string | null = null
  @property({ attribute: false }) canCreateDocument = false
  @property({ attribute: false }) selectQueryOnOpen = false
  @property({ type: Number }) selectedIndex = 0

  /**
   * Set by keyboard navigation: the next render scrolls the selected row into the
   * list's view. Hover never sets it, so the list does not move under the
   * pointer.
   */
  private _revealSelection = false
  private _firstVisible = 0
  // Block search and ranking arrive later. An explicit keyboard choice must
  // follow its row through those updates, even if its position changes.
  private _keyboardItemId: string | null = null
  @property({ attribute: false }) items: readonly MnDocumentSwitcherItem[] = []
  @property({ attribute: false }) actions: readonly MnDocumentSwitcherAction[] = []

  private _contextItem: MnDocumentSwitcherItem | null = null

  @query('.input') private inputEl?: HTMLInputElement
  @query('mn-context-menu') private contextMenu?: MnContextMenu

  private _returnFocus: HTMLElement | null = null

  /** Drop the previous workspace without handing focus or wire mode back to its editor. */
  resetForGraphChange(): void {
    if (this.open && this.scope !== 'actions') this._endIntentItem(this.items[this.selectedIndex])
    this._returnFocus = null
    this._contextItem = null
    this.open = false
    this.graphId = ''
    this.activeDocumentId = null
    this.query = ''
    this.items = []
    this.actions = []
    this.status = 'idle'
    this.statusText = ''
    this.method = ''
    this.blockLimitReached = false
    this.canCreateDocument = false
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) this._returnFocus = deepestActiveElement(this.ownerDocument)
    if (changed.has('open') || changed.has('query') || changed.has('scope') || changed.has('sort')
      || changed.has('semanticEnabled') || changed.has('graphId')) {
      this._keyboardItemId = null
      this._revealSelection = false
      this._firstVisible = 0
    } else if (changed.has('items') && this._keyboardItemId) {
      const next = this.items.findIndex(item => item.id === this._keyboardItemId)
      if (next >= 0) {
        this.selectedIndex = next
        this._revealSelection = true
      } else {
        this._keyboardItemId = null
      }
    }
    if (changed.has('items') || changed.has('actions') || changed.has('scope') || changed.has('query')
      || changed.has('status') || changed.has('canCreateDocument') || changed.has('wireMode')) {
      this.selectedIndex = this._clampedIndex(this.selectedIndex)
    }
  }

  /** Give the keyboard back to where it was, unless something else has taken it since. */
  private _restoreFocus(): void {
    const target = this._returnFocus
    this._returnFocus = null
    const active = this.ownerDocument.activeElement
    if (active && active !== this && active !== this.ownerDocument.body) return
    if (target?.isConnected) target.focus()
  }

  protected updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && !this.open) this._restoreFocus()
    if (this._revealSelection) {
      this._revealSelection = false
      this._scrollSelectedRowIntoView()
    } else if (this.open && this.selectedIndex === 0 && (
      changed.has('query') || changed.has('scope') || changed.has('sort') || changed.has('semanticEnabled')
    )) {
      const list = this.renderRoot.querySelector<HTMLElement>('.results')
      if (list) list.scrollTop = 0
    }
    if (changed.has('items')) this._trackVisibleRows()
    if (changed.has('open') && this.open) {
      void this.updateComplete.then(() => {
        if (!this.open) return
        this.inputEl?.focus()
        if (this.selectQueryOnOpen) this.inputEl?.select()
      })
    }
    if (
      this.open
      && this.scope !== 'actions'
      && (
        changed.has('open')
        || changed.has('items')
        || changed.has('selectedIndex')
        || changed.has('scope')
      )
    ) {
      this._intentItem(this.items[this.selectedIndex])
    }
  }

  private _emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }))
  }

  private _graphIdFor(item?: MnDocumentSwitcherItem): string | null {
    return trimmed(item?.graphId) || trimmed(this.graphId) || null
  }

  private _visibleActions(): readonly MnDocumentSwitcherAction[] {
    return this.actions.filter((action) => !action.disabled)
  }

  private _newDocumentTitle(): string {
    if (!this.canCreateDocument || this.wireMode || this.status !== 'idle'
      || (this.scope !== 'all' && this.scope !== 'documents')) return ''
    const title = trimmed(this.query)
    const lower = compactText(title).toLowerCase()
    if (!title || this.items.some(item => item.kind === 'document' && compactText(item.label).toLowerCase() === lower)) return ''
    return title
  }

  private _listLength(): number {
    return this.scope === 'actions' ? this._visibleActions().length : this.items.length + (this._newDocumentTitle() ? 1 : 0)
  }

  private _clampedIndex(index: number, length = this._listLength()): number {
    if (length <= 0) return 0
    return Math.max(0, Math.min(index, length - 1))
  }

  private _statusText(): string {
    if (this.statusText) return this.statusText
    switch (this.status) {
      case 'loading':
        return t('Searching blocks...')
      case 'indexing':
        return t('Indexing local embeddings...')
      case 'wiring':
        return t('Creating wire...')
      case 'error':
        return t('Search failed')
      default:
        return ''
    }
  }

  /** Count listed hits after grouping, never a guessed total or the create action. */
  private _resultCountText(): string {
    if (!this.query.trim() || this.scope === 'actions' || this.items.length === 0) return ''
    const count = this.items.reduce((n, item) => n + Number(item.kind === 'block'), 0)
    const blocks = count ? t('{count} blocks', { count }) : ''
    const documents = count < this.items.length ? t('{count} documents', { count: this.items.length - count }) : ''
    const matches = documents && blocks ? t('{documents} and {blocks}', { documents, blocks }) : documents || blocks
    const shown = t('{matches} shown', { matches })
    return this._searchesBlocks && this.blockLimitReached
      ? `${shown} · ${t('Block limit reached')}`
      : shown
  }

  private _emptyText(): string {
    if (this.scope === 'actions') return t('No matching actions')
    if (trimmed(this.query).length < 2 && this.scope !== 'documents') return t('Type at least 2 characters to search blocks')
    if (this._searchesBlocks && this.blockLimitReached) return t('Block limit reached. Try a more specific search.')
    return t('No results found')
  }

  private _close(escaped = false): void {
    if (this.scope !== 'actions') this._endIntentItem(this.items[this.selectedIndex])
    this.open = false
    this._restoreFocus()
    this._emit('mn-document-switcher-close', { escaped })
  }

  private _queryChanged(event: Event): void {
    this.query = (event.target as HTMLInputElement).value
    this.selectedIndex = 0
    this._emit<MnDocumentSwitcherQueryDetail>('mn-document-switcher-query-change', {
      query: this.query,
      scope: this.scope,
    })
  }

  private _setScope(scope: MnDocumentSwitcherScope, event: MouseEvent): void {
    if (event.detail > 0) this.inputEl?.focus()
    if (this.scope === scope) return
    this.scope = scope
    this.selectedIndex = 0
    this._emit<MnDocumentSwitcherScopeDetail>('mn-document-switcher-scope-change', { scope })
  }

  private _setSort(sort: MnDocumentSwitcherSort, event: MouseEvent): void {
    if (event.detail > 0) this.inputEl?.focus()
    if (this.sort === sort) return
    this.sort = sort
    if (sort === 'exact') this.semanticEnabled = false
    this.selectedIndex = 0
    this._emit<MnDocumentSwitcherSortDetail>('mn-document-switcher-sort-change', { sort })
  }

  private get _searchesBlocks(): boolean {
    return this.scope === 'all' || this.scope === 'blocks'
  }

  private _toggleSemantic(event?: MouseEvent): void {
    if (event && event.detail > 0) this.inputEl?.focus()
    // A request for similar wording leaves exact-text results.
    if (this.sort === 'exact') this.sort = 'smart'
    this.semanticEnabled = !this.semanticEnabled
    this.selectedIndex = 0
    this._emit('mn-document-switcher-semantic-toggle', { enabled: this.semanticEnabled })
  }

  private _selectAction(action: MnDocumentSwitcherAction | undefined): void {
    if (!action || action.disabled) return
    // Close first: a command that opens a dialog must find focus back where it was, to return it there later.
    this._close()
    this._emit<MnDocumentSwitcherActionDetail>('mn-document-switcher-run-action', {
      actionId: action.id,
      action,
    })
  }

  private _requestNewDocument(): void {
    const title = this._newDocumentTitle()
    if (!this.open || !title) return
    // Return focus before the shell opens its confirmation dialog.
    this._close()
    this._emit('mn-document-switcher-new-document', { graphId: this._graphIdFor(), title })
  }

  private _intentItem(item: MnDocumentSwitcherItem | undefined): void {
    if (!item) return
    this._emit<MnDocumentSwitcherIntentDetail>('mn-document-switcher-document-intent', {
      graphId: this._graphIdFor(item),
      documentId: item.kind === 'document'
        ? trimmed(item.documentId) || item.id
        : item.documentId,
      item,
    })
  }

  private _endIntentItem(item: MnDocumentSwitcherItem | undefined): void {
    if (!item) return
    this._emit<MnDocumentSwitcherIntentDetail>('mn-document-switcher-document-intent-end', {
      graphId: this._graphIdFor(item),
      documentId: item.kind === 'document'
        ? trimmed(item.documentId) || item.id
        : item.documentId,
      item,
    })
  }

  private _openItem(item: MnDocumentSwitcherItem | undefined, split = false): void {
    if (!item) return
    if (item.kind === 'document') {
      const documentId = trimmed(item.documentId) || item.id
      const detail: MnDocumentSwitcherOpenDocumentDetail = {
        graphId: this._graphIdFor(item),
        documentId,
        item,
      }
      this._emit<MnDocumentSwitcherOpenDocumentDetail>(
        split ? 'mn-document-switcher-open-document-split' : 'mn-document-switcher-open-document',
        detail,
      )
      this._emit('document-open', detail)
      if (split) this._emit('document-open-split', { graphId: detail.graphId, docId: documentId, documentId })
    } else {
      const detail: MnDocumentSwitcherOpenBlockDetail = {
        graphId: this._graphIdFor(item),
        documentId: item.documentId,
        blockId: item.blockId,
        ...(split ? { split: true } : {}),
        item,
      }
      this._emit<MnDocumentSwitcherOpenBlockDetail>('mn-document-switcher-open-block', detail)
      this._emit('document-open', detail)
    }
    this._close()
  }

  private _wireItem(item: MnDocumentSwitcherItem | undefined): void {
    if (!item) return
    const detail: MnDocumentSwitcherWireTargetDetail = item.kind === 'document'
      ? {
          graphId: this._graphIdFor(item),
          documentId: trimmed(item.documentId) || item.id,
          item,
        }
      : {
          graphId: this._graphIdFor(item),
          documentId: item.documentId,
          blockId: item.blockId,
          item,
        }
    this._emit<MnDocumentSwitcherWireTargetDetail>('mn-document-switcher-wire-target', detail)
  }

  private _selectItem(item: MnDocumentSwitcherItem | undefined, options: { forceOpen?: boolean; split?: boolean }): void {
    if (!item) return
    if (this.wireMode && !options.forceOpen) {
      this._wireItem(item)
      return
    }
    this._openItem(item, !this.wireMode && options.split)
  }

  private _handleKeydown(event: KeyboardEvent): void {
    if (!this.open || event.defaultPrevented || event.isComposing) return

    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 's' && this._searchesBlocks) {
      event.preventDefault()
      this._toggleSemantic()
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      this._close(true)
      return
    }

    if (event.key === 'Tab') {
      containTab(event, event.currentTarget as HTMLElement, this.ownerDocument)
      return
    }

    // Enter on a focused button presses that button, not the highlighted row.
    if (event.key === 'Enter' && event.composedPath()[0] instanceof HTMLButtonElement) return

    const length = this._listLength()
    if (length <= 0) return

    // Home/End still edit a nonempty query. Ctrl+Home/End always traverse the list.
    const edge = (event.key === 'Home' || event.key === 'End') && !event.shiftKey && !event.altKey
      && (!this.query || event.ctrlKey || event.metaKey)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || edge) {
      event.preventDefault()
      // From a tabbed-to button, Enter should now open the chosen row.
      this.inputEl?.focus({ preventScroll: true })
      const next = edge ? (event.key === 'Home' ? 0 : length - 1)
        : this._clampedIndex(this.selectedIndex + (event.key === 'ArrowDown' ? 1 : -1), length)
      this._keyboardItemId = this.scope === 'actions' ? null : this.items[next]?.id ?? null
      this._revealSelection = next !== this.selectedIndex
      if (!this._revealSelection) this._scrollSelectedRowIntoView()
      this.selectedIndex = next
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (this.scope === 'actions') {
        this._selectAction(this._visibleActions()[this.selectedIndex])
      } else if (this.selectedIndex === this.items.length) {
        if (!event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) this._requestNewDocument()
      } else {
        this._selectItem(this.items[this.selectedIndex], {
          forceOpen: event.metaKey || event.ctrlKey,
          split: event.shiftKey,
        })
      }
    }
  }

  /**
   * Keep the selected row inside the results list's view: scroll the list
   * just enough, up or down. Sets scrollTop on the list itself, not
   * scrollIntoView, which would also scroll the page around the dialog.
   */
  private _scrollSelectedRowIntoView(): void {
    const list = this.renderRoot.querySelector<HTMLElement>('.results')
    const row = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
    if (!list || !row) return
    const rowBox = row.getBoundingClientRect()
    const listBox = list.getBoundingClientRect()
    if (rowBox.top < listBox.top) {
      list.scrollTop -= listBox.top - rowBox.top
    } else if (rowBox.bottom > listBox.bottom) {
      list.scrollTop += rowBox.bottom - listBox.bottom
    }
  }

  /** Keyboard scrolling moves rows beneath a stationary pointer and fires
   * mouseenter. Only actual mouse movement should take over the selection. */
  private _pointAt(index: number): void {
    this._keyboardItemId = null
    this.selectedIndex = index
  }

  /** Keep every option and accessible name. Only build detailed labels and
   * icons near the viewport. Passage heights vary, so locate the first option
   * by its actual bounds instead of assuming a fixed row height. */
  private _trackVisibleRows(): void {
    if (!this.open || this.items.length <= DOCUMENT_RADIUS * 2) return
    const list = this.renderRoot.querySelector<HTMLElement>('.results')
    if (!list || (!list.scrollTop && !this._firstVisible)) return
    const rows = list.querySelectorAll<HTMLElement>('[data-item-id]')
    const top = list.getBoundingClientRect().top
    let low = 0
    let high = rows.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (rows[mid].getBoundingClientRect().bottom <= top) low = mid + 1
      else high = mid
    }
    if (Math.abs(low - this._firstVisible) > DOCUMENT_RADIUS / 2) {
      this._firstVisible = low
      this.requestUpdate()
    }
  }

  private _renderItem(item: MnDocumentSwitcherItem, index: number, pattern: RegExp | null, detailed: boolean): TemplateResult | TemplateResult[] {
    const selected = index === this.selectedIndex
    const passage = item.kind === 'block'
    const folder = trimmed(passage ? item.folderPath : item.path)
    const title = folder ? `${folder} / ${item.label}` : item.label
    const preview = passage ? passagePreview(trimmed(item.snippet) || item.label, pattern) : ''
    const isCurrent = documentIdOf(item) === this.activeDocumentId
    const similar = passage && resemblesOnly(item, this.query)
    const context = passage
      ? [title, isCurrent && t('Current'), similar && t('Similar wording')].filter(Boolean).join(', ')
      : ''
    const current = isCurrent
      ? html`<span class="badge" data-tone="current">${t('Current')}</span>`
      : nothing
    const contents = !detailed ? item.label : html`
      <span class="row-icon" aria-hidden="true">${passage ? nothing : icon('file-text', { size: 16 })}</span>
      <span class="row-content">
        ${passage
          ? html`<span class="row-snippet">${highlight(preview, pattern)}</span>`
          : html`<span class="row-top"><span class="row-label">${highlightLine(item.label, pattern)}</span>${current}</span>`}
        ${!passage && folder ? html`<span class="row-path">${highlightLine(folder, pattern)}</span>` : nothing}
        ${similar ? html`<span class="row-path">${t('Similar wording')}</span>` : nothing}
      </span>
    `
    // A document is named once: by its own row, or by a heading over its passages.
    const heading = passage && documentIdOf(this.items[index - 1]) !== item.documentId
    const row = html`
      <div
        class="row"
        role="option"
        .id=${`switcher-option-${index}`}
        ?data-passage=${passage}
        title=${title}
        aria-label=${passage ? `${context}: ${preview}` : detailed ? nothing : `${item.label} ${folder}`.trim()}
        data-selected=${selected ? 'true' : 'false'}
        aria-selected=${selected ? 'true' : 'false'}
        data-item-id=${item.id}
        @click=${(event: MouseEvent) => this._selectItem(item, { split: event.shiftKey })}
        @mousemove=${() => this._pointAt(index)}
        @contextmenu=${(event: MouseEvent) => this._openContextMenu(event, item)}
      >${contents}</div>
    `
    if (!heading) return row
    const path = folder ? html`<span class="row-path">${highlightLine(shortFolderPath(folder), pattern)} /</span>` : nothing
    return [html`<div class="group-title" role="presentation" title=${title}>${path}<span class="row-label">${highlightLine(item.label, pattern)}</span>${current}</div>`, row]
  }

  private _renderNewDocument(title: string): TemplateResult {
    const index = this.items.length
    const selected = this.selectedIndex === index
    return html`
      <div
        class="row new-document"
        role="option"
        .id=${`switcher-option-${index}`}
        data-selected=${selected ? 'true' : 'false'}
        aria-selected=${selected ? 'true' : 'false'}
        title=${title}
        @click=${this._requestNewDocument}
        @mousemove=${() => this._pointAt(index)}
      >
        <span class="row-icon" aria-hidden="true">${icon('plus', { size: 16 })}</span>
        <span class="row-content">
          <span class="row-label">${t('New document')}…</span>
          <span class="row-path">${title}</span>
        </span>
      </div>
    `
  }

  private _renderAction(action: MnDocumentSwitcherAction, index: number): TemplateResult {
    const selected = index === this.selectedIndex
    return html`
      <div
        class="row"
        role="option"
        .id=${`switcher-option-${index}`}
        data-selected=${selected ? 'true' : 'false'}
        aria-selected=${selected ? 'true' : 'false'}
        data-action-id=${action.id}
        @click=${() => this._selectAction(action)}
        @mousemove=${() => this._pointAt(index)}
      >
        <span class="row-icon" aria-hidden="true">${icon(action.icon || 'zap', { size: 16 })}</span>
        <span class="row-content">
          <span class="row-top">
            <span class="row-label">${action.label}</span>
            ${trimmed(action.category) ? html`<span class="badge">${action.category}</span>` : nothing}
            ${trimmed(action.shortcut) ? html`<span class="badge shortcut">${formatShortcutLabel(action.shortcut!)}</span>` : nothing}
          </span>
        </span>
      </div>
    `
  }

  private _openContextMenu(event: MouseEvent, item: MnDocumentSwitcherItem): void {
    event.preventDefault()
    event.stopPropagation()
    this._contextItem = item
    const entries: MenuEntry[] = [
      { id: 'open', get label() { return t('Open') }, icon: 'file-text' },
      this.wireMode
        ? { id: 'wire-to', get label() { return t('Wire to this item') }, icon: 'wire' }
        : { id: 'open-split', get label() { return t('Open in split view') }, icon: 'panel-left' },
    ]
    if (!this.contextMenu) return
    // Right mouse down focuses the dialog. Return to typing when the menu closes.
    this.inputEl?.focus({ preventScroll: true })
    this.contextMenu.items = entries
    this.contextMenu.show({ x: event.clientX, y: event.clientY })
  }

  private _handleContextSelect(event: CustomEvent<MenuSelectDetail>): void {
    const item = this._contextItem
    if (!item) return
    switch (event.detail.id) {
      case 'open':
        this._openItem(item)
        break
      case 'open-split':
        this._openItem(item, true)
        break
      case 'wire-to':
        this._wireItem(item)
        break
    }
  }

  private _renderScopeButton(scope: MnDocumentSwitcherScope, label: string): TemplateResult {
    return html`
      <button
        type="button"
        class="scope-button"
        data-active=${this.scope === scope ? 'true' : 'false'}
        aria-pressed=${this.scope === scope ? 'true' : 'false'}
        @click=${(event: MouseEvent) => this._setScope(scope, event)}
      >${label}</button>
    `
  }

  private _renderSortButton(sort: MnDocumentSwitcherSort, label: string): TemplateResult {
    return html`
      <button
        type="button"
        class="sort-button"
        data-active=${this.sort === sort ? 'true' : 'false'}
        aria-pressed=${this.sort === sort ? 'true' : 'false'}
        @click=${(event: MouseEvent) => this._setSort(sort, event)}
      >${label}</button>
    `
  }

  render(): TemplateResult | typeof nothing {
    if (!this.open) return nothing
    const actionsMode = this.scope === 'actions'
    const statusText = this._statusText()
    const pending = this.status === 'loading' || this.status === 'indexing'
    const resultCount = actionsMode ? this._visibleActions().length : this.items.length
    const countText = this._resultCountText()
    const newTitle = this._newDocumentTitle()
    const optionCount = resultCount + (newTitle ? 1 : 0)
    const creating = Boolean(newTitle) && this.selectedIndex === resultCount
    const canSplit = !actionsMode && !this.wireMode && Boolean(this.items[this.selectedIndex])
    const pattern = actionsMode ? null : literalPattern(this.query)
    const locale = localeSource.get()
    // Arrow and pointer movement should not rescan every long passage. The
    // previous row determines whether this result needs its own heading.
    const renderRow = (item: MnDocumentSwitcherItem, index: number) => {
      const detailed = item.kind === 'block' || this.items.length <= DOCUMENT_RADIUS * 2
        || Math.abs(index - this._firstVisible) <= DOCUMENT_RADIUS || index === this.selectedIndex
        || documentIdOf(item) === this.activeDocumentId
      return guard(
        [item, index, this.items[index - 1], this.query, this.activeDocumentId, locale, this.selectedIndex === index, detailed],
        () => this._renderItem(item, index, pattern, detailed),
      )
    }
    return html`
      <div class="backdrop" @click=${() => this._close()}></div>
      <section
        class="container"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        aria-label=${actionsMode ? t('Run a command') : t('Search graph')}
        @keydown=${this._handleKeydown}
      >
        <div class="input-row">
          <span class="leading-icon" aria-hidden="true">${icon(actionsMode ? 'zap' : 'search', { size: 18 })}</span>
          <input
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            writingsuggestions="false"
            class="input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="switcher-results"
            aria-autocomplete="list"
            aria-activedescendant=${optionCount > 0 ? `switcher-option-${this.selectedIndex}` : nothing}
            placeholder=${actionsMode ? t('Run a command...') : t('Search graph...')}
            aria-label=${actionsMode ? t('Run a command') : t('Search graph')}
            .value=${this.query}
            @input=${this._queryChanged}
            autofocus
          />
          ${this._searchesBlocks
            ? html`
                <button
                  type="button"
                  class="semantic-button"
                  aria-keyshortcuts="Control+Shift+S Meta+Shift+S"
                  title=${`${t('Fuzzy search')} (${formatShortcutLabel('Mod+Shift+S')})`}
                  aria-pressed=${this.semanticEnabled ? 'true' : 'false'}
                  @click=${this._toggleSemantic}
                >${t('Fuzzy search')}</button>
              `
            : nothing}
          <button
            type="button"
            class="close-button"
            aria-label=${t('Close')}
            aria-keyshortcuts="Escape"
            title=${`${t('Close')} (Esc)`}
            @click=${() => this._close()}
          >${icon('x', { size: 16 })}</button>
        </div>

        <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">
          ${statusText || countText || (resultCount > 0 ? `${resultCount} result${resultCount === 1 ? '' : 's'}` : this._emptyText())}
        </div>

        <div class="controls">
          <div class="scope-group" role="group" aria-label=${t('Search scope')}>
            ${this._renderScopeButton('actions', t('Actions'))}
            ${this._renderScopeButton('all', t('All'))}
            ${this._renderScopeButton('documents', t('Documents'))}
            ${this._renderScopeButton('blocks', 'Blocks')}
          </div>
          ${actionsMode
            ? nothing
            : html`
                <div class="sort-group" role="group" aria-label=${t('Sort results')}>
                  ${this._renderSortButton('smart', 'Smart')}
                  ${this._renderSortButton('exact', 'Exact')}
                  ${this._renderSortButton('alphabetical', 'A-Z')}
                  ${statusText && resultCount > 0
                    ? html`<span class="status" data-tone=${this.status === 'error' ? 'error' : 'default'}>${statusText}</span>`
                    : nothing}
                </div>
              `}
        </div>

        ${countText
          ? html`<div class="result-summary">
              ${this.method ? html`<span class="method">${localizeLabel(this.method)}</span>` : nothing}
              <span class="result-count">${countText}</span>
            </div>`
          : nothing}

        <div class="results" id="switcher-results" role="listbox" @scroll=${this._trackVisibleRows} aria-busy=${pending ? 'true' : 'false'} aria-label=${actionsMode ? t('Actions') : t('Search results')}>
          ${resultCount === 0
            ? html`<div class="empty" ?data-offers-creation=${!!newTitle} data-tone=${this.status === 'error' ? 'error' : 'default'}>${statusText || this._emptyText()}</div>`
            : actionsMode
              ? this._visibleActions().map((action, index) => this._renderAction(action, index))
              : repeat(this.items, itemKey, renderRow)}
          ${newTitle ? this._renderNewDocument(newTitle) : nothing}
        </div>

        <div class="hint">
          ${optionCount > 1 ? html`<span><kbd>Up/Down</kbd> navigate</span>` : nothing}
          ${optionCount ? html`<span><kbd>Enter</kbd> ${creating ? t('New document') : actionsMode ? 'run' : (this.wireMode ? 'wire' : 'open')}</span>` : nothing}
          ${canSplit ? html`<span><kbd>${formatShortcutLabel('Shift+Enter')}</kbd> split</span>` : nothing}
          ${!actionsMode && this.wireMode && optionCount ? html`<span><kbd>${formatShortcutLabel('Mod+Enter')}</kbd> open</span>` : nothing}
          <span><kbd>Esc</kbd> close</span>
          ${this._searchesBlocks ? html`<span><kbd>${formatShortcutLabel('Mod+Shift+S')}</kbd> fuzzy</span>` : nothing}
        </div>
      </section>
      <mn-context-menu @mn-select=${this._handleContextSelect}></mn-context-menu>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-document-switcher': MnDocumentSwitcher
  }
}
