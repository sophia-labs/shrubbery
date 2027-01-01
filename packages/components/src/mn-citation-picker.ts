/**
 * mn-citation-picker - the search dialog over a Zotero library: to cite a source, or to open its page.
 *
 * It owns the dialog, the list and the keyboard. The shell owns the search, what a pick does, and the notice that
 * stands in the list's place when Zotero cannot be read.
 */

import { LocaleController, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, query } from 'lit/decorators.js'
import { live } from 'lit/directives/live.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import { inkChosen, inkFocus, inkText } from './ink-rules.js'
import { displayValue } from './display-value.js'
import { containTab, deepestActiveElement } from './modal-focus.js'
import { renderZoteroNotice, type MnZoteroNotice } from './zotero-notice.js'

export interface MnCitationItem {
  readonly key: string
  readonly title: string
  readonly citation?: string
  readonly itemType?: string
  readonly creatorSummary?: string
  readonly year?: string
}

export interface MnCitationSearchDetail {
  readonly query: string
}

export interface MnCitationPickDetail {
  readonly item: MnCitationItem
}

function stop(event: Event): void {
  event.preventDefault()
  event.stopPropagation()
}

export interface MnCitationNoticeActionDetail {
  readonly id: string
}

/** The kind of a source as a reader sees it ("Journal article"), in the page's language. */
export function sourceKind(itemType: string | null | undefined): string {
  return displayValue(itemType?.trim() || 'reference')
}

function itemMeta(item: MnCitationItem): string {
  const who = item.citation?.trim() || [item.creatorSummary?.trim(), item.year?.trim()].filter(Boolean).join(' · ')
  return [who === item.title.trim() ? '' : who, sourceKind(item.itemType)].filter(Boolean).join(' · ')
}

@customElement('mn-citation-picker')
export class MnCitationPicker extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      position: fixed;
      inset: 0;
      z-index: var(--mn-z-modal, 1400);
      display: none;
      align-items: flex-start;
      justify-content: center;
      padding: 18vh var(--mn-space-4, 16px) var(--mn-space-4, 16px);
      box-sizing: border-box;
      color: var(--mn-color-text-primary, #18181b);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
    }

    :host([open]) {
      display: flex;
    }

    .backdrop {
      position: absolute;
      inset: 0;
      background: transparent;
    }

    .panel {
      position: relative;
      display: flex;
      width: min(560px, 92vw);
      max-height: min(62vh, calc(100dvh - 96px));
      flex-direction: column;
      overflow: hidden;
      border: 1px solid var(--mn-color-border-default, rgba(0, 0, 0, 0.13));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-xl, 12px));
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-primary, #18181b);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-modal, 0 12px 40px rgba(0, 0, 0, 0.18)));
      font: inherit;
    }

    .search {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-3, 12px) var(--mn-space-3-5, 14px);
      border-bottom: 1px solid var(--mn-color-border-subtle, rgba(0, 0, 0, 0.08));
    }

    .search-icon {
      display: inline-flex;
      flex: 0 0 auto;
      color: var(--mn-color-text-muted, #71717a);
    }

    input {
      flex: 1 1 auto;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: var(--mn-text-md, 15px);
    }

    input::placeholder {
      color: var(--mn-color-text-muted, #71717a);
    }

    .hint {
      flex: 0 0 auto;
      color: var(--mn-color-text-muted, #71717a);
      font-size: var(--mn-text-2xs, 10px);
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      flex: 0 0 auto;
      padding: 0;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: inherit;
      cursor: pointer;
    }

    .close:hover,
    .close:focus-visible {
      background: var(--mn-color-surface-hover, rgba(0, 0, 0, 0.06));
      outline: none;
    }

    .results {
      min-height: 0;
      overflow-y: auto;
      padding: var(--mn-space-1, 4px);
    }

    .item {
      display: flex;
      width: 100%;
      flex-direction: column;
      gap: 2px;
      padding: var(--mn-space-2-5, 10px) var(--mn-space-3, 12px);
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-lg, 8px));
      background: transparent;
      color: inherit;
      cursor: pointer;
      font: inherit;
      text-align: left;
    }

    .item:hover,
    .item.selected {
      background: var(--mn-color-surface-sunken, rgba(0, 0, 0, 0.05));
    }

    .group {
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px) var(--mn-space-1, 4px);
      color: var(--mn-color-text-muted, #71717a);
      font-size: var(--mn-text-xs, 12px);
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .notice-action {
      min-height: 30px;
      padding: 0 12px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-base, #fff);
      color: inherit;
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
    }

    .notice-action:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, #2563eb);
      outline-offset: 2px;
    }

    .notice-action[aria-disabled='true'] {
      color: var(--mn-color-text-muted, #71717a);
      cursor: default;
    }

    .title {
      overflow: hidden;
      color: var(--mn-color-text-primary, #18181b);
      font-size: var(--mn-text-sm, 14px);
      font-weight: 550;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .meta {
      overflow: hidden;
      color: var(--mn-color-text-secondary, #71717a);
      font-size: var(--mn-text-xs, 12px);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .state {
      padding: var(--mn-space-5, 20px);
      color: var(--mn-color-text-secondary, #71717a);
      font-size: var(--mn-text-sm, 13px);
      text-align: center;
    }

    .state.error {
      color: var(--mn-color-danger-700, #b91c1c);
    }

    /* Sophia: rules, not boxes. */
    ${inkFocus('.close, .notice-action')}
    ${inkText('.notice-action')}
    :host([data-skin='emporium']) .item:hover { background: var(--mn-color-surface-hover); }
    ${inkChosen('.item.selected')}
  `

  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: String }) query = ''
  @property({ type: Boolean }) loading = false
  @property({ type: String }) error = ''
  @property({ type: Number }) selectedIndex = 0
  @property({ attribute: false }) results: readonly MnCitationItem[] = []
  /** What a pick is for: to put a citation in the document, or to open the source's page. */
  @property({ type: String }) mode: 'cite' | 'open' = 'cite'
  /** Why the library cannot be read. It stands in place of the list. */
  @property({ attribute: false }) notice: MnZoteroNotice | null = null
  /** The shell is doing what the notice's button says. */
  @property({ type: Boolean }) busy = false

  @query('[data-citation-search]') private searchInput?: HTMLInputElement

  private focusPending = false
  private returnFocus: HTMLElement | null = null

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('results') || changed.has('selectedIndex')) this.clampSelectedIndex()
    if (changed.has('open') && this.open) this.returnFocus = deepestActiveElement(this.ownerDocument)
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) this.focusPending = true
    if (this.focusPending) {
      this.focusPending = false
      window.setTimeout(() => this.searchInput?.focus(), 0)
    }
    if (changed.has('selectedIndex') && this.open) {
      this.renderRoot.querySelector('.item.selected')?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  show(): void {
    this.open = true
  }

  hide(): void {
    this.close()
  }

  private clampSelectedIndex(): void {
    const max = Math.max(0, this.results.length - 1)
    if (this.selectedIndex > max) this.selectedIndex = max
    if (this.selectedIndex < 0) this.selectedIndex = 0
  }

  private close(): void {
    if (!this.open) return
    this.open = false
    this.returnFocus?.focus()
    this.returnFocus = null
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }))
    this.dispatchEvent(new CustomEvent('mn-close', { bubbles: true, composed: true }))
  }

  private search(value: string): void {
    this.query = value
    this.selectedIndex = 0
    this.dispatchEvent(new CustomEvent<MnCitationSearchDetail>('mn-citation-search', {
      detail: { query: value },
      bubbles: true,
      composed: true,
    }))
  }

  private pick(item: MnCitationItem): void {
    this.dispatchEvent(new CustomEvent<MnCitationPickDetail>('mn-citation-pick', {
      detail: { item },
      bubbles: true,
      composed: true,
    }))
    this.close()
  }

  private handleKeydown(event: KeyboardEvent): void {
    // An input method is choosing characters: its Enter, Escape and arrows are not ours.
    if (event.isComposing) return
    if (event.key === 'Tab') {
      containTab(event, event.currentTarget as HTMLElement, this.ownerDocument)
      return
    }
    switch (event.key) {
      case 'Escape':
        stop(event)
        this.close()
        break
      case 'ArrowDown':
        stop(event)
        this.selectedIndex = Math.min(this.selectedIndex + 1, Math.max(0, this.listed().length - 1))
        break
      case 'ArrowUp':
        stop(event)
        this.selectedIndex = Math.max(this.selectedIndex - 1, 0)
        break
      case 'Enter': {
        // Enter on a focused button presses that button, not the highlighted row.
        if (event.composedPath()[0] instanceof HTMLButtonElement) return
        const item = this.listed()[this.selectedIndex]
        if (!item) return
        stop(event)
        this.pick(item)
        break
      }
      default:
        break
    }
  }

  /** The rows on screen: none while searching, or while a notice or an error is there instead. */
  private listed(): readonly MnCitationItem[] {
    return this.loading || this.error || this.notice ? [] : this.results
  }

  private renderItem(item: MnCitationItem, index: number): TemplateResult {
    const selected = index === this.selectedIndex
    return html`
      <button
        type="button"
        role="option"
        tabindex="-1"
        id=${`citation-option-${index}`}
        class=${selected ? 'item selected' : 'item'}
        data-citation-row
        data-citation-key=${item.key}
        aria-selected=${selected ? 'true' : 'false'}
        @mousemove=${() => {
          this.selectedIndex = index
        }}
        @click=${() => this.pick(item)}
      >
        <span class="title">${item.title || item.key}</span>
        <span class="meta">${itemMeta(item)}</span>
      </button>
    `
  }

  /** What is not a list: a notice, a wait, an error, or nothing found. */
  private renderState(): unknown {
    if (this.notice) {
      return renderZoteroNotice(this.notice, id => {
        this.dispatchEvent(new CustomEvent<MnCitationNoticeActionDetail>('mn-citation-notice-action', {
          detail: { id },
          bubbles: true,
          composed: true,
        }))
      }, this.busy)
    }
    if (this.loading) return html`<div class="state">${t('Searching...')}</div>`
    if (this.error) return html`<div class="state error">${this.error}</div>`
    if (this.results.length) return nothing
    return html`<div class="state">${this.query.trim() ? t('No matches.') : t('Type to search the library.')}</div>`
  }

  private announcement(): string {
    if (this.busy) return t('Checking Zotero…')
    if (this.notice) return `${localizeLabel(this.notice.title)}. ${localizeLabel(this.notice.description)}`
    if (this.loading) return t('Searching...')
    if (this.error) return this.error
    if (!this.query.trim() && !this.results.length) return ''
    return this.results.length ? t('zotero.found', { count: this.results.length }) : t('No matches.')
  }

  override render() {
    if (!this.open) return nothing
    const rows = this.listed()
    const label = this.mode === 'open' ? t('Open a Zotero source') : t('Cite from Zotero')
    return html`
      <div class="backdrop" @click=${() => this.close()}></div>
      <section
        class="panel"
        data-citation-picker
        data-mode=${this.mode}
        role="dialog"
        aria-modal="true"
        aria-label=${label}
        @keydown=${this.handleKeydown}
      >
        <header class="search">
          <span class="search-icon" aria-hidden="true">${icon('search', { size: 16 })}</span>
          <input
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            writingsuggestions="false"
            autocomplete="off"
            data-citation-search
            type="text"
            role="combobox"
            aria-label=${label}
            aria-autocomplete="list"
            aria-expanded=${rows.length ? 'true' : 'false'}
            aria-controls="citation-results"
            aria-activedescendant=${rows.length ? `citation-option-${this.selectedIndex}` : nothing}
            placeholder=${t('Search your Zotero library...')}
            .value=${live(this.query)}
            @input=${(event: Event) => this.search((event.target as HTMLInputElement).value)}
          />
          <span class="hint" aria-hidden="true">${t('Arrows / Enter')}</span>
          <button type="button" class="close" aria-label=${t('Close')} title=${t('Close')} data-citation-close @click=${() => this.close()}>
            ${icon('x', { size: 16 })}
          </button>
        </header>
        <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">${this.announcement()}</div>
        <div class="results">
          ${rows.length && !this.query.trim() ? html`<div class="group" aria-hidden="true">${t('Changed most recently')}</div>` : nothing}
          <div id="citation-results" role="listbox" aria-label=${t('Zotero sources')} aria-busy=${this.loading ? 'true' : 'false'}>
            ${rows.map((item, index) => this.renderItem(item, index))}
          </div>
          ${this.renderState()}
        </div>
      </section>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-citation-picker': MnCitationPicker
  }
}
