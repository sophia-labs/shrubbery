/**
 * Controlled Garden home surface.
 *
 * The component owns presentation and emits intents only. Document truth,
 * activity history, daily-note creation, and persistence remain shell concerns.
 */

import { formatShortcutLabel, LocaleController, localeSource, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import { folio } from '@shrubbery/nucleus/folio'
import { inkFocus } from './ink-rules.js'
import './mn-daily-note-row.js'
import { sentenceForm } from './display-value.js'

export interface MnHomeDocument {
  readonly graphId: string
  readonly documentId: string
  readonly title: string
  readonly timestamp?: number | null
  readonly readOnly?: boolean
}

export interface MnHomeOpenDocumentDetail {
  readonly document: MnHomeDocument
}

export interface MnHomePinDetail extends MnHomeOpenDocumentDetail {
  readonly pinned: boolean
}

export type MnHomeStatus = 'loading' | 'ready' | 'error'

function relativeTime(timestamp: number | null | undefined): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return new Intl.DateTimeFormat(localeSource.get(), { month: 'short', day: 'numeric' })
    .format(new Date(timestamp))
}

@customElement('mn-home-view')
export class MnHomeView extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: block;
      height: 100%;
      min-width: 0;
      overflow: hidden;
      font-family: var(--mn-font-sans, system-ui, sans-serif);
      color: var(--mn-color-text-primary);
      background: var(--mn-color-surface-canvas);
    }
    * { box-sizing: border-box; }
    .home {
      width: 100%;
      height: 100%;
      padding: clamp(16px, 4vh, 42px) clamp(16px, 5%, 56px) 40px;
      overflow-y: auto;
      scrollbar-gutter: stable both-edges;
      user-select: none;
      container: garden / inline-size;
      --home-paper: var(--mn-color-surface-canvas);
      --home-ink: var(--mn-color-text-primary);
      --home-quiet: var(--mn-color-text-secondary);
      --home-rule: var(--mn-color-border-subtle);
      --home-hover: var(--mn-color-surface-hover);
    }
    :host([data-skin="emporium"]) .home {
      --home-ink: var(--mn-ref-parchment-950);
      --home-quiet: var(--mn-ref-parchment-600);
      --home-paper: var(--mn-ref-parchment-0);
      --home-rule: var(--mn-ref-parchment-200);
      --home-hover: var(--mn-ref-parchment-100);
      color: var(--home-ink);
      background: var(--home-paper);
    }
    :host([data-skin="emporium"][data-theme="dark"]) .home {
      --home-ink: var(--mn-ref-parchment-0);
      --home-quiet: var(--mn-ref-parchment-300);
      --home-paper: var(--mn-ref-parchment-950);
      --home-rule: var(--mn-ref-parchment-700);
      --home-hover: var(--mn-ref-parchment-800);
    }
    .home-inner {
      max-width: 800px;
      margin-inline: auto;
      border-top: 5px solid currentColor;
      --columns: minmax(150px, 26%) minmax(0, 1fr);
    }
    .heading {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 26%;
      align-items: center;
      column-gap: 16px;
      row-gap: 19px;
      padding-block: clamp(18px, 3.3cqi, 30px);
    }
    .bookplate { width: 100%; height: auto; max-height: 166px; grid-area: 1 / 2 / 3; }
    .workspace {
      display: flex;
      gap: 6px;
      align-items: center;
      margin: 0 0 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--home-quiet);
      overflow-wrap: anywhere;
    }
    .heading > div { min-width: 0; }
    ::slotted([slot="workspace"]) { display: flex; width: fit-content; max-width: 100%; margin-bottom: 8px; }
    h1 {
      margin: 0 0 0 -.052em;
      font-size: clamp(42px, 10.6cqi, 86px);
      font-weight: 760;
      line-height: .98;
      letter-spacing: -.049em;
    }
    button {
      padding: 0;
      color: inherit;
      background: transparent;
      border: 0;
      cursor: pointer;
      text-align: left;
      font: inherit;
      min-width: 0;
    }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
    ${inkFocus('button', -2)}
    .quick { display: flex; align-items: stretch; gap: 10px; flex-wrap: wrap; }
    .quick button {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      min-height: 41px;
      padding: 8px 15px;
      border: 1px solid var(--home-ink);
      font-size: 14px;
      font-weight: 620;
      letter-spacing: -.023em;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .quick button:focus-visible { outline-offset: 3px; outline-color: var(--home-ink); }
    .new-document { background: var(--home-ink); color: var(--home-paper); }
    .new-document:hover { outline: 1px solid var(--home-ink); outline-offset: 2px; }
    .search-graph:hover { background: var(--home-hover); }
    kbd { margin-left: 10px; color: var(--home-quiet); font: 500 12px var(--mn-font-mono, monospace); }
    .resume, section {
      display: grid;
      grid-template-columns: var(--columns);
      align-items: start;
      width: 100%;
      padding-block: 9px;
      border-top: 1px solid var(--home-ink);
    }
    .resume { align-items: center; padding-block: 18px; }
    .resume-kicker, h2 {
      margin: 0;
      padding-right: 14px;
      font-size: 16px;
      line-height: 1.25;
      letter-spacing: -.034em;
      font-weight: 680;
      overflow-wrap: anywhere;
    }
    h2 { padding-top: 11px; }
    .resume-copy {
      display: flex;
      gap: 18px;
      min-width: 0;
      align-items: center;
      justify-content: space-between;
      font-size: clamp(19px, 3.5cqi, 28px);
      font-weight: 660;
      line-height: 1.19;
      letter-spacing: -.041em;
    }
    .resume-glyph { display: flex; padding-right: 7px; }
    .resume:hover .resume-title { text-decoration: underline; text-underline-offset: .15em; }
    .row, .daily, .dream, .open, .pin {
      display: flex;
      align-items: center;
      min-width: 0;
      gap: 10px;
    }
    .rows, .daily, .dream { grid-column: 2; }
    .dream span:not(.time) { overflow-wrap: anywhere; }
    .row + .row, .daily + .dream { border-top: 1px solid var(--home-rule); }
    .open, .dream {
      flex: 1;
      min-height: 42px;
      padding: 7px 4px;
      font-size: 15px;
      font-weight: 500;
      line-height: 1.35;
      letter-spacing: -.018em;
    }
    .row:hover, .dream:hover, .pin:focus-visible { background: var(--home-hover); }
    .title, .resume-title {
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .time {
      margin-left: auto;
      color: var(--home-quiet);
      white-space: nowrap;
      font-size: 12px;
      font-weight: 450;
      font-variant-numeric: tabular-nums;
    }
    .pin { justify-content: center; flex: 0 0 34px; height: 36px; color: var(--home-quiet); }
    .pin:hover { background: var(--home-ink); color: var(--home-paper); }
    mn-daily-note-row { flex: 1; min-width: 0; max-width: none; }
    .empty, .state {
      margin: 0;
      padding-block: 24px;
      border-top: 1px solid var(--home-ink);
      font-size: 16px;
      color: var(--home-quiet);
      overflow-wrap: anywhere;
      user-select: text;
    }
    .example { max-width: 62ch; font-size: 14px; line-height: 1.5; color: var(--home-quiet); user-select: text; }
    .example p { margin: 0 0 8px; }
    .example button {
      padding: 4px 0; border: 0; background: none; color: var(--home-ink); font: inherit; cursor: pointer;
      text-decoration: underline; text-underline-offset: 3px;
    }
    .example button:disabled { cursor: default; opacity: 0.55; text-decoration: none; }
    .example .error { margin-top: 8px; }
    .error { color: var(--mn-color-text-danger, var(--home-ink)); }

    @container garden (max-width: 556px) {
      .home-inner { --columns: minmax(0, 1fr); border-top-width: 4px; }
      .heading { grid-template-columns: minmax(0, 1fr) 23%; row-gap: 15px; }
      .quick { grid-column: 1 / -1; }
      .quick button { flex: 1 1 auto; min-height: 44px; }
      .bookplate { grid-row: 1; max-height: 88px; }
      .rows, .daily, .dream { grid-column: 1; }
      .resume { gap: 7px; }
      h2, .resume-kicker { padding: 6px 0; font-size: 15px; }
      .resume-kicker { padding: 0; }
      .open, .dream { min-height: 46px; }
      .pin { flex-basis: 40px; height: 42px; }
    }
    @container garden (max-width: 490px) {
      kbd { display: none; }
      .quick button { gap: 6px; font-size: 13px; padding-inline: 8px; }
      .row, .daily { gap: 4px; }
      h1 { font-size: clamp(30px, 14cqi, 55px); }
    }
    @container garden (max-width: 278px) {
      .time { display: none; }
      .quick button { width: 100%; }
      .heading { column-gap: 6px; }
      h1 { overflow-wrap: anywhere; }
    }
    @media (forced-colors: active) {
      .quick button, .pin { border: 1px solid ButtonText; }
    }
  `

  @property({ type: String }) status: MnHomeStatus = 'ready'
  @property({ type: String }) error = ''
  @property({ type: String }) graphId = ''
  @property({ type: String }) graphTitle = ''
  @property({ attribute: false }) searchEnabled = false
  /** Present where the example graph is offered: in a new, empty Sophia. */
  @property({ attribute: false }) example: { readonly making: boolean; readonly error: string } | null = null
  @property({ type: String }) todayKey = ''
  @property({ attribute: false }) todayDoc: { readonly id: string; readonly updatedAt?: number } | null = null
  @property({ attribute: false }) resume: MnHomeDocument | null = null
  @property({ attribute: false }) dreamJournal: MnHomeDocument | null = null
  @property({ attribute: false }) pinned: readonly MnHomeDocument[] = []
  @property({ attribute: false }) newlyCreated: readonly MnHomeDocument[] = []
  @property({ attribute: false }) recent: readonly MnHomeDocument[] = []

  private emit(name: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
  }

  private open(document: MnHomeDocument): void {
    this.emit('mn-home-open-document', { document } satisfies MnHomeOpenDocumentDetail)
  }

  private pin(document: MnHomeDocument, pinned: boolean): void {
    this.emit('mn-home-pin-document', { document, pinned } satisfies MnHomePinDetail)
  }

  private renderPin(document: MnHomeDocument, pinned: boolean) {
    return html`<button
      class="pin"
      type="button"
      aria-label=${pinned ? `Unpin ${document.title}` : `Pin ${document.title}`}
      aria-pressed=${pinned ? 'true' : 'false'}
      @click=${() => this.pin(document, !pinned)}
    >${icon(pinned ? 'x' : 'pin', { size: 14 })}</button>`
  }

  private renderSection(label: string, documents: readonly MnHomeDocument[], pinned: boolean) {
    if (documents.length === 0) return nothing
    return html`<section aria-label=${label}>
      <h2>${label}</h2>
      <div class="rows">
        ${documents.map(document => html`<div class="row" data-document-id=${document.documentId}>
          <button class="open" type="button" @click=${() => this.open(document)}>
            ${icon(document.readOnly ? 'book-open' : pinned ? 'pin' : 'file-text', { size: 16 })}
            <span class="title" title=${document.title || 'Untitled'}>${document.title || 'Untitled'}</span>
          </button>
          ${document.timestamp ? html`<span class="time">${relativeTime(document.timestamp)}</span>` : nothing}
          ${this.renderPin(document, pinned)}
        </div>`)}
      </div>
    </section>`
  }

  render() {
    const workspace = this.graphTitle.trim() || sentenceForm(this.graphId)
    const today = this.todayKey ? this.todayDoc?.id : undefined
    const isToday = (doc: MnHomeDocument) => doc.documentId === today
    const dailyPin = today && !this.pinned.some(isToday)
      ? this.newlyCreated.find(isToday) ?? this.recent.find(isToday) : null
    const hasDocuments = !!today || this.pinned.length + this.newlyCreated.length + this.recent.length > 0
    return html`<main class="home" aria-label=${t('Garden home')}>
      <div class="home-inner">
        <header class="heading">
          <div>
            <slot name="workspace">${workspace && workspace.toLowerCase() !== 'garden'
              ? html`<p class="workspace">${icon('layers', { size: 15 })}${workspace}</p>`
              : nothing}</slot>
            <h1>Garden</h1>
          </div>
          <svg class="bookplate" aria-hidden="true" viewBox="0 0 1200 960" width="1200" height="960">
            <path fill="currentColor" fill-rule="evenodd" d=${folio}></path>
          </svg>
          ${this.status === 'ready' ? html`
            <div class="actions quick">
              <button class="home-action-btn new-document" type="button" @click=${() => this.emit('mn-home-new-document')}>
                ${icon('file-plus-corner', { size: 15 })}<span class="action-label">${t('New document')}</span>
              </button>
              ${this.searchEnabled ? html`<button
                class="home-action-btn search-graph" type="button"
                aria-label=${t('Search graph')} aria-keyshortcuts="Control+O Meta+O"
                @click=${() => this.emit('mn-home-search')}
              >
                ${icon('search', { size: 15 })}<span>${t('Search graph')}</span>
                <kbd aria-hidden="true">${formatShortcutLabel('Mod+O')}</kbd>
              </button>` : nothing}
            </div>` : nothing}
        </header>

        ${this.status === 'loading'
          ? html`<div class="state" role="status" aria-busy="true">${t('Gathering this garden…')}</div>`
          : this.status === 'error'
            ? html`<div class="state error" role="alert">${this.error || t('Workspace documents are unavailable.')}</div>`
            : html`<div class="ready">
              ${this.resume && !isToday(this.resume) ? html`<div class="actions resume-actions">
                <button
                  class="home-action-btn resume"
                  type="button"
                  aria-label=${`Resume ${this.resume.title || 'Untitled'}`}
                  @click=${() => this.open(this.resume!)}
                >
                  <span class="resume-kicker">${t('Continue writing')}</span>
                  <span class="resume-copy">
                    <span class="resume-title" title=${this.resume.title || 'Untitled'}>${this.resume.title || 'Untitled'}</span>
                    <span class="resume-glyph">${icon('arrow-right', { size: 23 })}</span>
                  </span>
                </button>
              </div>` : nothing}
              ${this.todayKey || this.dreamJournal ? html`<section class="practice" aria-label=${t('Daily practice')}>
                <h2>${t('Daily practice')}</h2>
                ${this.todayKey ? html`<div class="daily">
                  <mn-daily-note-row data-home
                    displayed-date=${this.todayKey}
                    today-key=${this.todayKey}
                    .doc=${this.todayDoc}
                  ></mn-daily-note-row>
                  ${dailyPin ? this.renderPin(dailyPin, false) : nothing}
                </div>` : nothing}
                ${this.dreamJournal ? html`<button class="dream" type="button" @click=${() => this.open(this.dreamJournal!)}>
                  ${icon('moon', { size: 16 })}<span>${t('Dream Journal')}</span>
                  ${this.dreamJournal.timestamp ? html`<span class="time">${relativeTime(this.dreamJournal.timestamp)}</span>` : nothing}
                </button>` : nothing}
              </section>` : nothing}
              ${this.renderSection(t('Pinned'), this.pinned, true)}
              ${this.renderSection(t('Newly Created'), this.newlyCreated.filter(doc => !isToday(doc)), false)}
              ${this.renderSection(t('Recently Opened'), this.recent.filter(doc => !isToday(doc)), false)}
              ${!hasDocuments ? html`<p class="empty">${t('Your first pages will gather here.')}</p>` : nothing}
              ${this.example ? html`<div class="example">
                <p>${t('To see how pages connect, you can ask for an example graph. It is a graph of its own, and you can delete it.')}</p>
                <button type="button" ?disabled=${this.example.making} @click=${() => this.emit('mn-home-example')}>${this.example.making ? t('Making the example…') : t('Make the example graph')}</button>
                ${this.example.error ? html`<p class="error" role="alert">${this.example.error}</p>` : nothing}
              </div>` : nothing}
            </div>`}
      </div>
    </main>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-home-view': MnHomeView
  }
}
