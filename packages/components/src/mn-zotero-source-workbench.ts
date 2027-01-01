/**
 * mn-zotero-source-workbench - the page of one Zotero source: what it is, what you marked in it, and who cites it here.
 *
 * The caller provides the source, its notes and highlights, and the incoming wires, and carries out what is asked:
 * open in Zotero, reload, open a tag or a document, copy a passage into today's note.
 */

import { LocaleController, formatNumber, getWirePredicateLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { styleMap } from 'lit/directives/style-map.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import { inkFocus, inkRows, inkText } from './ink-rules.js'
import { displayValue } from './display-value.js'
import { sourceKind } from './mn-citation-picker.js'
import { renderZoteroNotice, type MnZoteroNotice } from './zotero-notice.js'

export interface MnZoteroSourceItem {
  /** Its PDFs in Zotero; each can be opened there. */
  readonly localPdfs?: readonly { readonly key: string; readonly title: string }[]
  readonly key?: string | null
  readonly title?: string | null
  readonly label?: string | null
  readonly itemType?: string | null
  readonly creatorSummary?: string | null
  readonly year?: string | null
  readonly abstractNote?: string | null
  readonly tags?: readonly string[]
}

export interface MnZoteroSourceIncomingWire {
  readonly id: string
  readonly predicateLabel?: string | null
  readonly predicateUri?: string | null
  readonly otherDocumentId?: string | null
  readonly otherBlockId?: string | null
  readonly otherTitle?: string | null
  readonly otherSnippet?: string | null
}

export interface MnZoteroSourceAnnotation {
  readonly key: string
  readonly kind: string
  readonly text?: string | null
  readonly comment?: string | null
  readonly color?: string | null
  readonly page?: string | null
}

export interface MnZoteroSourceBaseDetail {
  readonly artifactId: string
  readonly zoteroKey: string
  readonly graphId: string | null
}

export interface MnZoteroSourceOpenZoteroDetail extends MnZoteroSourceBaseDetail {
  readonly url: string
}

export interface MnZoteroSourceOpenTagDetail extends MnZoteroSourceBaseDetail {
  readonly tag: string
  readonly normalizedTag: string
}

export interface MnZoteroSourceOpenDocumentDetail extends MnZoteroSourceBaseDetail {
  readonly documentId: string
  readonly wire: MnZoteroSourceIncomingWire
}

export interface MnZoteroSourcePromoteAnnotationDetail extends MnZoteroSourceBaseDetail {
  readonly annotation: MnZoteroSourceAnnotation
  readonly annotationKey: string
  readonly citation: string
}

export interface MnZoteroSourceNoticeActionDetail extends MnZoteroSourceBaseDetail {
  readonly id: string
}

function clean(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function asKeySet(value: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  return value instanceof Set ? value : new Set(value)
}

function yearOf(item: MnZoteroSourceItem | null): string {
  return clean(item?.year).slice(0, 4)
}

@customElement('mn-zotero-source-workbench')
export class MnZoteroSourceWorkbench extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: block;
      width: 100%;
      height: 100%;
      overflow: auto;
      padding: var(--mn-space-7, 28px) var(--mn-space-8, 32px);
      color: var(--mn-color-text-primary, #1f2937);
      background: var(--mn-color-surface-base, #fff);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
      box-sizing: border-box;
    }

    .wrap {
      display: grid;
      max-width: 860px;
      min-width: 0;
      margin: 0 auto;
      grid-template-columns: minmax(0, 1fr) 240px;
      gap: 28px;
    }

    header {
      min-width: 0;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--mn-color-border-default, #e5e7eb);
      grid-column: 1 / -1;
    }

    .kicker,
    section h2,
    .rail .label {
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-2xs, 11px);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.06em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    h1 {
      margin: 6px 0 8px;
      color: var(--mn-color-text-primary, #111827);
      font-size: var(--mn-text-2xl, 22px);
      font-weight: 650;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }

    .byline {
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-sm, 14px);
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 12px;
    }

    button,
    .btn {
      display: inline-flex;
      min-height: 30px;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 0 12px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-lg, 8px));
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      text-decoration: none;
      box-sizing: border-box;
    }

    button:hover:not(:disabled),
    .btn:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }

    button:focus-visible,
    .btn:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, #2563eb);
      outline-offset: 2px;
    }

    button:disabled {
      cursor: default;
      opacity: 0.56;
    }

    section {
      min-width: 0;
    }

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    section h2 {
      margin: 0 0 10px;
    }

    .incoming,
    .annotation {
      min-width: 0;
      margin-bottom: 8px;
      border: 1px solid var(--mn-color-border-subtle, #eef2f7);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-xl, 10px));
      background: var(--mn-color-surface-base, #fff);
      box-sizing: border-box;
    }

    .incoming {
      display: block;
      width: 100%;
      padding: 10px 12px;
      text-align: left;
    }

    .incoming .rel {
      color: var(--mn-color-accent-700, #5b3fd6);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 700;
    }

    .incoming .from {
      margin-inline-start: 8px;
      color: var(--mn-color-text-primary, #1f2937);
      font-size: var(--mn-text-sm, 13px);
    }

    .incoming .snip {
      display: block;
      margin-top: 3px;
      color: var(--mn-color-text-primary, #1f2937);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.45;
    }

    .annotation {
      padding: 10px 12px;
      border-left-width: 3px;
    }

    .quote {
      color: var(--mn-color-text-primary, #1f2937);
      font-size: var(--mn-text-sm, 14px);
      line-height: 1.5;
      overflow-wrap: anywhere;
      white-space: pre-line;
    }

    .note {
      margin-top: 5px;
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-sm, 13px);
      font-style: italic;
      line-height: 1.45;
      overflow-wrap: anywhere;
      white-space: pre-line;
    }

    .annotation-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 6px;
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-2xs, 11px);
    }

    .annotation-meta .kind {
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.05em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .promote,
    .promoted {
      margin-left: auto;
    }

    .promote {
      min-height: 24px;
      padding: 0 8px;
      border: 0;
      background: transparent;
      color: var(--mn-color-accent-700, #5b3fd6);
    }

    .promoted {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-xs, 12px);
    }

    [data-zotero-notice] {
      grid-column: 1 / -1;
      border-bottom: 1px solid var(--mn-color-border-subtle, #eef2f7);
    }

    .sections {
      display: grid;
      min-width: 0;
      align-content: start;
      gap: 28px;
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

    .empty,
    .state {
      color: var(--mn-color-text-muted, #6b7280);
      font-size: var(--mn-text-sm, 13px);
      font-style: italic;
      line-height: 1.45;
    }

    .state.error {
      grid-column: 1 / -1;
      color: var(--mn-color-danger-700, #b91c1c);
    }

    .rail {
      min-width: 0;
      color: var(--mn-color-text-primary, #1f2937);
      font-size: var(--mn-text-sm, 13px);
    }

    .rail .label {
      margin: 14px 0 4px;
    }

    .rail .label:first-child {
      margin-top: 0;
    }

    .abstract {
      color: var(--mn-color-text-primary, #1f2937);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .tag {
      min-height: 24px;
      padding: 0 8px;
      border-radius: var(--mn-flat-control-radius, 999px);
      background: var(--mn-color-surface-subtle, #f3f4f6);
      font-size: var(--mn-text-xs, 12px);
    }

    @media (max-width: 760px) {
      :host {
        padding: var(--mn-space-5, 20px);
      }

      .wrap {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    /* Sophia: rules, not boxes. */
    ${inkFocus('button, .btn')}
    ${inkText('button, .btn')}
    ${inkRows('.incoming')}
    :host([data-skin='emporium']) .promote { color: var(--mn-color-text-primary); }
    :host([data-skin='emporium']) .incoming .rel { color: var(--mn-color-text-secondary); }
    @media not (prefers-contrast: more) { :host([data-skin='emporium']) .actions { margin-inline-start: -13px; } }
    /* The left edge is the highlight's own colour: it stays. */
    :host([data-skin='emporium']) .annotation { border-width: 0 0 1px 2px; border-radius: 0; background: transparent; }
  `

  @property({ type: String }) artifactId = ''
  @property({ type: String }) zoteroKey = ''
  @property({ type: String }) graphId = ''
  @property({ type: Boolean }) loading = false
  @property({ type: String }) error = ''
  /** Why Zotero cannot be read just now. What the graph itself knows is still shown. */
  @property({ attribute: false }) notice: MnZoteroNotice | null = null
  /** The shell is doing what the notice's button says. */
  @property({ type: Boolean }) busy = false
  /**
   * How "Open in Zotero" works here. `shell`: the event asks the shell to open it on the computer Sophia runs on.
   * `link`: an ordinary zotero:// link, for the Zotero on the device the page is read on. `none`: nothing to open.
   */
  @property({ type: String }) opens: 'shell' | 'link' | 'none' = 'link'
  @property({ attribute: false }) item: MnZoteroSourceItem | null = null
  @property({ attribute: false }) annotations: readonly MnZoteroSourceAnnotation[] = []
  @property({ attribute: false }) incomingWires: readonly MnZoteroSourceIncomingWire[] = []
  @property({ attribute: false }) promotedAnnotationKeys: ReadonlySet<string> | readonly string[] = []

  private resolvedKey(): string {
    return clean(this.zoteroKey) || clean(this.item?.key) || clean(this.artifactId).replace(/^zot-/, '')
  }

  private resolvedArtifactId(): string {
    const artifactId = clean(this.artifactId)
    if (artifactId) return artifactId
    const key = this.resolvedKey()
    return key ? `zot-${key}` : ''
  }

  private zoteroUrl(): string {
    const key = this.resolvedKey()
    return key ? `zotero://select/library/items/${encodeURIComponent(key)}` : '#'
  }

  private citation(): string {
    const key = this.resolvedKey()
    const creator = clean(this.item?.creatorSummary)
    const year = yearOf(this.item)
    return [creator, year ? `(${year})` : ''].filter(Boolean).join(' ') ||
      clean(this.item?.title) ||
      clean(this.item?.label) ||
      key
  }

  private byline(): string {
    return [clean(this.item?.creatorSummary), yearOf(this.item), clean(this.item?.itemType) ? sourceKind(this.item?.itemType) : '']
      .filter(Boolean).join(' · ')
  }

  private tags(): readonly string[] {
    const seen = new Set<string>()
    const tags: string[] = []
    for (const tag of this.item?.tags ?? []) {
      const value = clean(tag)
      const normalized = value.toLowerCase()
      if (!value || seen.has(normalized)) continue
      seen.add(normalized)
      tags.push(value)
    }
    return tags
  }

  private baseDetail(): MnZoteroSourceBaseDetail {
    return {
      artifactId: this.resolvedArtifactId(),
      zoteroKey: this.resolvedKey(),
      graphId: clean(this.graphId) || null,
    }
  }

  private emit<T extends object>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, {
      detail,
      bubbles: true,
      composed: true,
    }))
  }

  private openZotero(event: Event, url: string): void {
    if (this.opens === 'shell') event.preventDefault()
    this.emit<MnZoteroSourceOpenZoteroDetail>('mn-zotero-source-open-zotero', { ...this.baseDetail(), url })
  }

  private reload(): void {
    this.emit<MnZoteroSourceBaseDetail>('mn-zotero-source-reload', this.baseDetail())
  }

  private openTag(tag: string): void {
    const normalizedTag = clean(tag).toLowerCase()
    if (!normalizedTag) return
    this.emit<MnZoteroSourceOpenTagDetail>('mn-zotero-source-open-tag', {
      ...this.baseDetail(),
      tag,
      normalizedTag,
    })
  }

  private openDocument(wire: MnZoteroSourceIncomingWire): void {
    const documentId = clean(wire.otherDocumentId)
    if (!documentId) return
    this.emit<MnZoteroSourceOpenDocumentDetail>('mn-zotero-source-open-document', {
      ...this.baseDetail(),
      documentId,
      wire,
    })
  }

  private promote(annotation: MnZoteroSourceAnnotation): void {
    if (asKeySet(this.promotedAnnotationKeys).has(annotation.key)) return
    this.emit<MnZoteroSourcePromoteAnnotationDetail>('mn-zotero-source-promote-annotation', {
      ...this.baseDetail(),
      annotation,
      annotationKey: annotation.key,
      citation: this.citation(),
    })
  }

  private renderAnnotation(annotation: MnZoteroSourceAnnotation): TemplateResult {
    const promoted = asKeySet(this.promotedAnnotationKeys).has(annotation.key)
    const quote = clean(annotation.text)
    const comment = clean(annotation.comment)
    const textId = `passage-${annotation.key}`
    return html`
      <li
        class="annotation"
        data-zotero-annotation
        data-zotero-annotation-key=${annotation.key}
        style=${styleMap({ borderLeftColor: clean(annotation.color) || null })}
      >
        <div id=${textId}>
          ${quote ? html`<div class="quote">${quote}</div>` : nothing}
          ${comment ? html`<div class="note">${comment}</div>` : nothing}
        </div>
        <div class="annotation-meta">
          <span class="kind">${displayValue(annotation.kind || 'annotation')}</span>
          ${clean(annotation.page) ? html`<span>${t('zotero.page', { page: clean(annotation.page) })}</span>` : nothing}
          ${!quote && !comment
            ? html`<span>${t('Nothing here to copy: see it in Zotero.')}</span>`
            : promoted
              ? html`<span class="promoted" role="status">${icon('check', { size: 13 })}${t("Copied to today's note")}</span>`
              : html`
                <button
                  type="button"
                  class="promote"
                  data-zotero-promote
                  aria-describedby=${textId}
                  @click=${() => this.promote(annotation)}
                >
                  ${icon('corner-up-right', { size: 13 })}${t("Copy to today's note")}
                </button>
              `}
        </div>
      </li>
    `
  }

  private renderIncoming(wire: MnZoteroSourceIncomingWire): TemplateResult {
    const documentId = clean(wire.otherDocumentId)
    const title = clean(wire.otherTitle) || t('Untitled document')
    const snippet = clean(wire.otherSnippet)
    return html`
      <li>
        <button
          type="button"
          class="incoming"
          data-zotero-incoming
          data-zotero-wire-id=${wire.id}
          ?disabled=${!documentId}
          @click=${() => this.openDocument(wire)}
        >
          <span class="rel">${clean(wire.predicateUri) ? getWirePredicateLabel(clean(wire.predicateUri)) : clean(wire.predicateLabel) || t('cites')}</span>
          <span class="from">${title}</span>
          ${snippet && snippet !== title ? html`<span class="snip">${snippet}</span>` : nothing}
        </button>
      </li>
    `
  }

  private renderRail(): TemplateResult | typeof nothing {
    const abstract = clean(this.item?.abstractNote)
    const tags = this.tags()
    if (!abstract && !tags.length) return nothing
    return html`
      <div class="rail">
        ${abstract ? html`<h2 class="label">${t('Abstract')}</h2><div class="abstract">${abstract}</div>` : nothing}
        ${tags.length
          ? html`
              <h2 class="label">${t('Tags')}</h2>
              <div class="tags">
                ${tags.map(tag => html`
                  <button
                    type="button"
                    class="tag"
                    data-zotero-tag
                    data-zotero-tag-name=${tag}
                    title=${t('zotero.openTag', { tag: tag.toLowerCase() })}
                    @click=${() => this.openTag(tag)}
                  >#${tag}</button>
                `)}
              </div>
            `
          : nothing}
      </div>
    `
  }

  private renderReading(): unknown {
    if (this.annotations.length) return html`<ul>${this.annotations.map(annotation => this.renderAnnotation(annotation))}</ul>`
    if (this.loading) return html`<div class="empty">${t('Resolving from Zotero...')}</div>`
    // Not "none": nobody has looked.
    if (this.notice || this.error) return html`<div class="empty">${t('Your notes and highlights show here when Zotero can be read.')}</div>`
    return html`<div class="empty">${t('No notes or highlights on this source in Zotero.')}</div>`
  }

  override render() {
    const key = this.resolvedKey()
    const title = clean(this.item?.title) || clean(this.item?.label) || (this.loading ? t('Resolving from Zotero...') : key || t('Untitled source'))
    const count = this.annotations.length
    return html`
      <article class="wrap" data-zotero-source-workbench aria-busy=${this.loading ? 'true' : 'false'}>
        <header>
          <div class="kicker">${t('Source - Zotero')}</div>
          <h1>${title}</h1>
          ${this.byline() ? html`<div class="byline" data-zotero-byline>${this.byline()}</div>` : nothing}
          <div class="actions">
            ${key && this.opens !== 'none' ? html`
              <a class="btn" data-zotero-open href=${this.zoteroUrl()} @click=${(event: Event) => this.openZotero(event, this.zoteroUrl())}>
                ${icon('external-link', { size: 14 })}${t('Open in Zotero')}
              </a>` : nothing}
            ${this.opens === 'none' ? nothing : this.item?.localPdfs?.map(pdf => {
              const url = `zotero://open-pdf/library/items/${encodeURIComponent(pdf.key)}`
              return html`
                <a class="btn" data-zotero-pdf href=${url} title=${pdf.title} @click=${(event: Event) => this.openZotero(event, url)}>
                  ${icon('external-link', { size: 14 })}${t('Open PDF in Zotero')}${(this.item?.localPdfs?.length ?? 0) > 1 ? `: ${pdf.title}` : ''}
                </a>`
            })}
            <button type="button" data-zotero-reload ?disabled=${this.loading} @click=${this.reload}>
              ${icon('refresh-cw', { size: 14 })}${t('Reload')}
            </button>
          </div>
        </header>

        <div class="sr-only" role="status" aria-live="polite" data-zotero-status>${this.loading ? t('Resolving from Zotero...') : ''}</div>
        ${this.notice
          ? renderZoteroNotice(this.notice, id => this.emit<MnZoteroSourceNoticeActionDetail>('mn-zotero-source-notice-action', { ...this.baseDetail(), id }), this.busy)
          : nothing}
        ${this.error ? html`<div class="state error" role="alert" data-zotero-error>${this.error}</div>` : nothing}

        <div class="sections">
          <section aria-labelledby="reading">
            <h2 id="reading">${t('From your reading')}${count ? ` · ${formatNumber(count)}` : ''}</h2>
            ${this.renderReading()}
          </section>

          <section aria-labelledby="graph">
            <h2 id="graph">${t('In your graph')}</h2>
            ${this.incomingWires.length
              ? html`<ul>${this.incomingWires.map(wire => this.renderIncoming(wire))}</ul>`
              : html`<div class="empty">${t('Nothing cites this source yet. In a document, type /cite to cite it.')}</div>`}
          </section>
        </div>

        ${this.renderRail()}
      </article>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-zotero-source-workbench': MnZoteroSourceWorkbench
  }
}
