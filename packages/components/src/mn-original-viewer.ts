/**
 * mn-original-viewer - controlled original-file preview surface.
 *
 * Garden's original element reads native files, refreshes presigned URLs, builds
 * EPUB previews, runs pdfjs, and decorates source annotations. This Shrubbery
 * lift keeps the viewer contract only: callers provide a ready URL/srcdoc/text,
 * PDF page previews, EPUB chapters, and annotation rows; the component emits
 * intents for reload, download, external-open, chapter selection, and annotation
 * selection.
 */

import { LocaleController, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import './mn-empty-state.js'
import './mn-loading.js'
import { inkChosen, inkField, inkFocus, inkText } from './ink-rules.js'

export type MnOriginalViewerKind = 'auto' | 'pdf' | 'html' | 'text' | 'epub' | 'image' | 'file'
export type MnOriginalViewerStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'unavailable'

export interface MnOriginalViewerPage {
  readonly pageNumber: number
  readonly width?: number | null
  readonly height?: number | null
  readonly imageUrl?: string | null
  readonly label?: string | null
  readonly rectangles?: readonly { left: number; top: number; width: number; height: number }[]
}

export interface MnOriginalViewerSourceMapping {
  readonly status: 'mapped' | 'edited' | 'unmapped' | 'invalid' | 'unsupported' | 'source-mismatch'
  readonly message: string
  readonly pages: readonly number[]
}

export interface MnOriginalViewerChapter {
  readonly id: string
  readonly title: string
  readonly href?: string | null
  readonly src?: string | null
  readonly srcdoc?: string | null
  readonly text?: string | null
}

export interface MnOriginalViewerAnnotation {
  readonly id: string
  readonly label?: string | null
  readonly quote?: string | null
  readonly pageNumber?: number | null
  readonly sourceRef?: string | null
  /** A comment shows its words and author; a highlight only its passage. */
  readonly kind?: 'comment' | 'highlight' | null
  readonly body?: string | null
  readonly author?: string | null
  /** EPUB: the chapter whose text holds the quote, with `anchor: 'found'`; `'not-found'` when no chapter does. */
  readonly chapterId?: string | null
  readonly chapterTitle?: string | null
  readonly anchor?: 'found' | 'not-found' | null
}

export interface MnOriginalViewerIntentDetail {
  readonly graphId: string | null
  readonly documentId: string | null
}

export interface MnOriginalViewerChapterDetail extends MnOriginalViewerIntentDetail {
  readonly chapterId: string
  readonly chapter: MnOriginalViewerChapter
}

export interface MnOriginalViewerAnnotationDetail extends MnOriginalViewerIntentDetail {
  readonly annotationId: string
  readonly annotation: MnOriginalViewerAnnotation
}

/** A quote as a reader should see it: a JSON-escaped line break an agent copied (a backslash and an n) reads as a space. */
function shownQuote(quote: string | null | undefined): string {
  return (quote ?? '').replace(/\\[nrt]/g, ' ')
}

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function extensionFrom(filename: string): string {
  const clean = filename.split('?')[0]?.split('#')[0] ?? ''
  const idx = clean.lastIndexOf('.')
  return idx >= 0 ? clean.slice(idx + 1).toLowerCase() : ''
}

function inferKind(kind: MnOriginalViewerKind, mimeType: string, fileType: string, filename: string): MnOriginalViewerKind {
  if (kind !== 'auto') return kind
  const mime = mimeType.toLowerCase()
  const type = fileType.toLowerCase()
  const ext = extensionFrom(filename)
  if (mime.includes('pdf') || type === 'pdf' || ext === 'pdf') return 'pdf'
  if (mime.includes('html') || type === 'html' || ext === 'html' || ext === 'htm') return 'html'
  if (mime.includes('epub') || type === 'epub' || ext === 'epub') return 'epub'
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image'
  if (mime.startsWith('text/') || ['txt', 'md', 'csv', 'json', 'xml', 'log'].includes(ext)) return 'text'
  return 'file'
}

@customElement('mn-original-viewer')
export class MnOriginalViewer extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: flex;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      background: var(--mn-color-surface-base, #fff);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    .root {
      display: flex;
      width: 100%;
      min-width: 0;
      min-height: 0;
      flex-direction: column;
    }

    .toolbar {
      display: flex;
      min-height: 54px;
      flex: 0 0 auto;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-default, #d1d5db);
      background: var(--mn-color-panel-bg, rgba(255, 255, 255, 0.94));
      box-sizing: border-box;
    }

    .title-wrap {
      min-width: 0;
      flex: 1 1 auto;
    }

    .title {
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      font-weight: 700;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .meta {
      margin-top: 2px;
      overflow: hidden;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .actions {
      display: inline-flex;
      flex: 0 0 auto;
      align-items: center;
      gap: var(--mn-space-2, 8px);
    }

    button,
    .file-action {
      display: inline-flex;
      min-height: 30px;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 0 10px;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      text-decoration: none;
      box-sizing: border-box;
    }

    button:hover:not(:disabled),
    .file-action:hover {
      color: var(--mn-color-text-primary, #111827);
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    button:disabled,
    .file-action[aria-disabled='true'] {
      cursor: default;
      opacity: 0.48;
    }

    :host([bare]) .toolbar,
    :host([bare]) .pdf-navigation,
    :host([bare]) .source-mapping,
    :host([bare]) .annotation-rail { display: none; }

    .stage {
      container-type: inline-size;
      position: relative;
      display: flex;
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
    }

    .viewer {
      display: flex;
      min-width: 0;
      min-height: 0;
      flex: 1 1 auto;
      flex-direction: column;
      overflow: hidden;
      background: var(--mn-color-surface-base, #fff);
    }

    iframe {
      width: 100%;
      height: 100%;
      flex: 1 1 auto;
      border: 0;
      background: var(--mn-color-surface-base, #fff);
    }

    .text-view {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: var(--mn-space-6, 24px);
      background: var(--mn-color-surface-base, #fff);
      box-sizing: border-box;
    }

    .source-pre {
      max-width: 920px;
      margin: 0;
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.55;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }

    .image-wrap {
      display: grid;
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: var(--mn-space-5, 20px);
      place-items: center;
      background: var(--mn-color-surface-sunken, #f8fafc);
      box-sizing: border-box;
    }

    .image-wrap img {
      display: block;
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-surface-base, #fff);
    }

    .pdf-reader {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      background: var(--mn-color-surface-sunken, #f8fafc);
    }

    .pdf-pages {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 18px;
      padding: 24px 18px 36px;
      box-sizing: border-box;
    }

    .pdf-page {
      width: min(100%, 980px);
      margin: 0;
    }

    .pdf-canvas { position: relative; }
    .pdf-region {
      position: absolute;
      pointer-events: none;
      background: rgba(255, 196, 48, 0.28);
      outline: 1px solid rgba(166, 100, 0, 0.55);
      border-radius: 2px;
    }
    .pdf-navigation, .source-mapping {
      display: flex;
      flex: 0 0 auto;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 8px 16px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      font-size: var(--mn-text-xs, 12px);
      overflow-wrap: anywhere;
    }
    .pdf-navigation label { display: inline-flex; align-items: center; gap: 6px; }
    .pdf-navigation input { width: 5.5em; }
    .pdf-navigation input, .source-mapping select {
      box-sizing: border-box;
      max-width: 100%;
      min-height: 30px;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-base, #fff);
      color: inherit;
      font: inherit;
    }

    .pdf-image,
    .pdf-placeholder {
      display: block;
      width: 100%;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      background: var(--mn-color-surface-base, #fff);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-md, 0 12px 30px rgba(31, 41, 51, 0.16)));
      box-sizing: border-box;
    }

    .pdf-placeholder {
      display: grid;
      min-height: 360px;
      place-items: center;
      color: var(--mn-color-text-tertiary, #6b7280);
    }

    /* Intrinsic width/height reserve layout; responsive width must scale both
       axes, including the overlay's containing box, not retain pixel height. */
    .pdf-image { height: auto; }

    .pdf-page-label {
      margin: 8px 0 0;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      text-align: center;
    }

    .epub-reader {
      display: grid;
      flex: 1 1 auto;
      min-height: 0;
      grid-template-columns: minmax(190px, 248px) minmax(0, 1fr);
      background: var(--mn-color-surface-base, #fff);
    }

    .epub-nav {
      min-width: 0;
      min-height: 0;
      overflow: auto;
      padding: 16px 10px;
      border-right: 1px solid var(--mn-color-border-default, #d1d5db);
      background: var(--mn-color-surface-raised, #fff);
      box-sizing: border-box;
    }

    .epub-title {
      margin: 0 6px 4px;
      color: var(--mn-color-text-primary, #111827);
      font-weight: 700;
      line-height: 1.35;
    }

    .epub-meta {
      margin: 0 6px 14px;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
    }

    .chapter-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .chapter-button {
      justify-content: flex-start;
      width: 100%;
      min-height: 34px;
      border: 0;
      padding: 7px 8px;
      background: transparent;
      color: var(--mn-color-text-secondary, #374151);
      text-align: left;
    }

    .chapter-button:hover,
    .chapter-button:focus-visible {
      background: var(--mn-color-surface-hover, #f3f4f6);
      outline: none;
    }

    .chapter-button[aria-current='true'] {
      background: var(--mn-color-surface-accent, #eff6ff);
      color: var(--mn-color-text-accent, #1d4ed8);
      font-weight: 700;
    }

    .epub-stage {
      display: flex;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
    }

    .file-fallback {
      display: grid;
      flex: 1 1 auto;
      min-height: 0;
      align-content: center;
      justify-content: center;
      overflow: auto;
      padding: var(--mn-space-6, 24px);
      background: var(--mn-color-surface-sunken, #f8fafc);
      box-sizing: border-box;
    }

    .file-panel {
      max-width: 560px;
      padding: 18px;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-md, 8px));
      background: var(--mn-color-surface-raised, #fff);
      box-sizing: border-box;
    }

    .file-title {
      margin: 0 0 8px;
      color: var(--mn-color-text-primary, #111827);
      font-size: var(--mn-text-lg, 18px);
      font-weight: 700;
    }

    .file-meta {
      margin: 0 0 14px;
      color: var(--mn-color-text-tertiary, #6b7280);
      line-height: 1.45;
    }

    .annotation-rail {
      width: min(280px, 32vw);
      min-width: 220px;
      flex: 0 0 auto;
      overflow: auto;
      border-left: 1px solid var(--mn-color-border-default, #d1d5db);
      background: var(--mn-color-surface-raised, #fff);
      box-sizing: border-box;
    }

    .annotation-head {
      position: sticky;
      top: 0;
      padding: 10px 12px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-panel-bg, rgba(255, 255, 255, 0.94));
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 700;
    }

    .annotation-button {
      display: flex;
      width: 100%;
      min-height: 0;
      align-items: flex-start;
      justify-content: flex-start;
      padding: 10px 12px;
      border: 0;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-radius: 0;
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      text-align: left;
    }

    .annotation-button:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .annotation-label {
      display: block;
      font-weight: 700;
    }

    .annotation-quote {
      display: block;
      margin-top: 3px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
    }

    .annotation-section {
      padding: 8px 12px 4px;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 700;
    }

    .annotation-item {
      display: grid;
      gap: 4px;
      width: 100%;
    }

    .annotation-passage {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      margin: 0;
      padding-left: 8px;
      border-left: 3px solid var(--mn-color-border-accent);
      color: var(--mn-color-text-secondary, #4b5563);
      font-family: var(--mn-font-prose, Georgia, serif);
      font-size: var(--mn-text-xs, 12px);
      font-style: italic;
      line-height: 1.4;
    }

    .annotation-item[data-kind='highlight'] .annotation-passage {
      border-left-color: var(--mn-color-warning-border);
    }

    .annotation-body {
      color: var(--mn-color-text-primary, #111827);
      line-height: 1.4;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    .annotation-author {
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
    }

    .annotation-missing {
      padding: 10px 12px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .annotation-note {
      margin: 0;
      padding: 0 12px 8px;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
    }

    .annotation-note-first {
      padding-top: 8px;
    }

    .state {
      display: grid;
      flex: 1 1 auto;
      min-height: 220px;
      align-content: center;
      padding: var(--mn-space-6, 24px);
      box-sizing: border-box;
    }

    /* A narrow stage reads as one column: the page takes the whole width, with no frame around it. */
    @container (max-width: 520px) {
      .pdf-pages { padding: 8px 0 16px; gap: 8px; }
      .pdf-image, .pdf-placeholder { border-left: 0; border-right: 0; }
    }

    @media (max-width: 760px) {
      .toolbar {
        align-items: flex-start;
        flex-wrap: wrap;
      }

      .actions {
        width: 100%;
      }

      .stage {
        flex-direction: column;
      }

      .annotation-rail {
        width: 100%;
        min-width: 0;
        max-height: 180px;
        border-left: 0;
        border-top: 1px solid var(--mn-color-border-default, #d1d5db);
      }

      .epub-reader {
        grid-template-columns: 1fr;
        grid-template-rows: auto minmax(0, 1fr);
      }

      .epub-nav {
        max-height: 164px;
        border-right: 0;
        border-bottom: 1px solid var(--mn-color-border-default, #d1d5db);
      }
    }

    /* Sophia: rules, not boxes. */
    ${inkFocus('button, .file-action')}
    ${inkFocus('.chapter-button, .annotation-button', -2)}
    ${inkText('button, .file-action')}
    ${inkChosen(".chapter-button[aria-current='true']")}
    ${inkField('.pdf-navigation input, .source-mapping select')}
    @media not (prefers-contrast: more) {
      :host([data-skin='emporium']) .file-panel { border-color: transparent; }
    }
  `

  @property({ type: String }) graphId = ''
  @property({ type: String }) documentId = ''
  @property({ type: String }) status: MnOriginalViewerStatus = 'idle'
  @property({ type: String }) kind: MnOriginalViewerKind = 'auto'
  @property({ type: String }) title = ''
  @property({ type: String }) filename = ''
  @property({ type: String }) fileType = ''
  @property({ type: String }) mimeType = ''
  @property({ type: String }) src = ''
  @property({ type: String }) srcdoc = ''
  @property({ type: String }) text = ''
  @property({ type: String }) error = ''
  @property({ type: String }) selectedChapterId = ''
  /**
   * The viewer as a page inside a host that owns the chrome (the Files pane): no toolbar, page navigation, source
   * mapping or annotation rail of its own. The host draws one row of actions, and notes belong to its margin.
   */
  @property({ type: Boolean, reflect: true }) bare = false
  @property({ type: Boolean }) downloadable = false
  @property({ type: Boolean }) externalOpenable = false
  @property({ attribute: false }) pages: readonly MnOriginalViewerPage[] = []
  @property({ type: Number }) pageCount = 0
  @property({ type: Number }) selectedPageNumber = 1
  @property({ attribute: false }) sourceMapping: MnOriginalViewerSourceMapping | null = null
  @property({ attribute: false }) chapters: readonly MnOriginalViewerChapter[] = []
  @property({ attribute: false }) annotations: readonly MnOriginalViewerAnnotation[] = []

  private _detail(): MnOriginalViewerIntentDetail {
    return {
      graphId: trimmed(this.graphId) || null,
      documentId: trimmed(this.documentId) || null,
    }
  }

  private _emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }))
  }

  private _reload(): void {
    this._emit<MnOriginalViewerIntentDetail>('mn-original-viewer-reload', this._detail())
  }

  private _download(): void {
    this._emit<MnOriginalViewerIntentDetail>('mn-original-viewer-download', this._detail())
  }

  private _openExternal(): void {
    this._emit<MnOriginalViewerIntentDetail>('mn-original-viewer-open-external', this._detail())
  }

  private _selectChapter(chapter: MnOriginalViewerChapter): void {
    this._emit<MnOriginalViewerChapterDetail>('mn-original-viewer-chapter-select', {
      ...this._detail(),
      chapterId: chapter.id,
      chapter,
    })
  }

  private _selectAnnotation(annotation: MnOriginalViewerAnnotation): void {
    this._revealMark(annotation.id)
    this._emit<MnOriginalViewerAnnotationDetail>('mn-original-viewer-annotation-select', {
      ...this._detail(),
      annotationId: annotation.id,
      annotation,
    })
  }

  /**
   * Scroll the chapter to an annotation's mark and outline it. The chapter frame
   * runs no script; the viewer reaches into it only to find its own marks.
   */
  private _revealMark(annotationId: string): void {
    const frame = this.renderRoot.querySelector<HTMLIFrameElement>('.epub-stage iframe')
    let document: Document | null = null
    try {
      document = frame?.contentDocument ?? null
    } catch {
      return
    }
    if (!document) return
    const token = encodeURIComponent(annotationId)
    const marks = Array.from(document.querySelectorAll<HTMLElement>(`mark[data-annotation-ids~="${token}"]`))
    for (const active of Array.from(document.querySelectorAll('mark.mn-quote-mark-active'))) {
      active.classList.remove('mn-quote-mark-active')
    }
    for (const mark of marks) mark.classList.add('mn-quote-mark-active')
    marks[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  private _selectPage(pageNumber: number): void {
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > this.pageCount) return
    this._emit('mn-original-viewer-page-select', { ...this._detail(), pageNumber })
  }

  protected updated(changed: PropertyValues<this>): void {
    if (!changed.has('pages')) return
    const reader = this.renderRoot.querySelector<HTMLElement>('.pdf-reader')
    const region = reader?.querySelector<HTMLElement>('.pdf-region')
    if (reader && region) {
      const offset = region.getBoundingClientRect().top - reader.getBoundingClientRect().top
      reader.scrollTop += offset - Math.max(24, reader.clientHeight / 3)
    }
  }

  private _kind(): MnOriginalViewerKind {
    return inferKind(this.kind, this.mimeType, this.fileType, this.filename)
  }

  private _heading(): string {
    return trimmed(this.title) || trimmed(this.filename) || 'Original file'
  }

  private _meta(): string {
    return [this.filename, this.mimeType || this.fileType].map(trimmed).filter(Boolean).join(' - ')
  }

  private _state(iconName: string, title: string, description: string, mood: 'neutral' | 'danger' = 'neutral'): TemplateResult {
    return html`
      <div class="state">
        <mn-empty-state
          icon=${iconName}
          title=${title}
          description=${description}
          mood=${mood}
          variant="compact"
        ></mn-empty-state>
      </div>
    `
  }

  private _renderFrame(): TemplateResult | typeof nothing {
    if (this.srcdoc) {
      return html`<iframe title=${this._heading()} sandbox="allow-same-origin allow-popups" .srcdoc=${this.srcdoc}></iframe>`
    }
    if (this.src) {
      return html`<iframe title=${this._heading()} sandbox="allow-same-origin allow-popups" src=${this.src}></iframe>`
    }
    return nothing
  }

  private _renderText(): TemplateResult {
    return html`<div class="text-view"><pre class="source-pre">${this.text}</pre></div>`
  }

  private _renderImage(): TemplateResult {
    if (!this.src) return this._renderFileFallback()
    return html`<div class="image-wrap"><img src=${this.src} alt=${this._heading()} /></div>`
  }

  private _renderPdf(): TemplateResult {
    if (this.src && this.pages.length === 0) {
      return html`<div class="viewer">${this._renderFrame()}</div>`
    }
    if (this.pages.length === 0) return this._renderFileFallback()
    return html`
      <div class="pdf-reader">
        <div class="pdf-pages">
          ${repeat(this.pages, (page) => page.pageNumber, (page) => html`
            <figure class="pdf-page">
              ${page.imageUrl
                ? html`<div class="pdf-canvas">
                    <img class="pdf-image" src=${page.imageUrl} width=${page.width ?? nothing} height=${page.height ?? nothing} alt=${page.label || `Original PDF page ${page.pageNumber}. Switch to text view to read extracted text.`} />
                    ${(page.rectangles ?? []).filter(rect =>
                      [rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
                      && rect.left >= 0 && rect.top >= 0 && rect.width > 0 && rect.height > 0
                      && rect.left + rect.width <= 100.0001 && rect.top + rect.height <= 100.0001,
                    ).map(rect => html`<span class="pdf-region" aria-hidden="true"
                      style=${`left:${rect.left}%;top:${rect.top}%;width:${rect.width}%;height:${rect.height}%;`}></span>`)}
                  </div>`
                : html`
                    <div
                      class="pdf-placeholder"
                      style=${page.width && page.height ? `aspect-ratio:${page.width}/${page.height};` : ''}
                    >
                      ${icon('file-text', { size: 28 })} Page ${page.pageNumber}
                    </div>
                  `}
              <figcaption class="pdf-page-label">${page.label || `Page ${page.pageNumber}`}</figcaption>
            </figure>
          `)}
        </div>
      </div>
    `
  }

  private _activeChapter(): MnOriginalViewerChapter | null {
    if (this.chapters.length === 0) return null
    const selected = trimmed(this.selectedChapterId)
    return this.chapters.find((chapter) => chapter.id === selected) ?? this.chapters[0] ?? null
  }

  private _renderEpub(): TemplateResult {
    const chapter = this._activeChapter()
    if (!chapter) return this._renderFileFallback()
    return html`
      <div class="epub-reader">
        <aside class="epub-nav" aria-label=${t('EPUB chapters')}>
          <p class="epub-title">${this._heading()}</p>
          <p class="epub-meta">${this.chapters.length} chapter${this.chapters.length === 1 ? '' : 's'}</p>
          <div class="chapter-list">
            ${repeat(this.chapters, (item) => item.id, (item) => html`
              <button
                type="button"
                class="chapter-button"
                aria-current=${item.id === chapter.id ? 'true' : 'false'}
                @click=${() => this._selectChapter(item)}
              >${item.title}</button>
            `)}
          </div>
        </aside>
        <div class="epub-stage">
          ${chapter.srcdoc
            ? html`<iframe title=${chapter.title} sandbox="allow-same-origin allow-popups" .srcdoc=${chapter.srcdoc}></iframe>`
            : chapter.src
              ? html`<iframe title=${chapter.title} sandbox="allow-same-origin allow-popups" src=${chapter.src}></iframe>`
              : html`<div class="text-view"><pre class="source-pre">${chapter.text || ''}</pre></div>`}
        </div>
      </div>
    `
  }

  private _renderFileFallback(): TemplateResult {
    return html`
      <div class="file-fallback">
        <div class="file-panel">
          <h3 class="file-title">${this._heading()}</h3>
          <p class="file-meta">${this._meta() || t('This original file is available, but it cannot be previewed inline.')}</p>
          <span class="actions">
            <button type="button" ?disabled=${!this.downloadable} @click=${() => this._download()}>
              ${icon('download', { size: 13 })} Download
            </button>
            <button type="button" ?disabled=${!this.externalOpenable} @click=${() => this._openExternal()}>
              ${icon('external-link', { size: 13 })} Open
            </button>
          </span>
        </div>
      </div>
    `
  }

  private _renderBody(): TemplateResult | typeof nothing {
    if (this.status === 'loading' || this.status === 'idle') {
      return html`<div class="state"><mn-loading size="sm" text=${t('Loading original file')}></mn-loading></div>`
    }
    if (this.status === 'error') {
      return this._state('alert-circle', 'Original file failed', this.error || 'The original file could not be loaded.', 'danger')
    }
    if (this.status === 'empty' || this.status === 'unavailable') {
      return this._state('file-text', 'No original file', this.error || 'No original file is attached to this document.')
    }

    const kind = this._kind()
    if (kind === 'pdf') return this._renderPdf()
    if (kind === 'html') {
      const frame = this._renderFrame()
      return frame === nothing ? this._renderFileFallback() : html`<div class="viewer">${frame}</div>`
    }
    if (kind === 'text') return this._renderText()
    if (kind === 'epub') return this._renderEpub()
    if (kind === 'image') return this._renderImage()
    return this._renderFileFallback()
  }

  private _annotationItem(annotation: MnOriginalViewerAnnotation): TemplateResult {
    const kind = annotation.kind === 'highlight' ? 'highlight' : 'comment'
    const body = trimmed(annotation.body)
    const author = trimmed(annotation.author)
    return html`
      <span class="annotation-item" data-kind=${kind}>
        ${trimmed(annotation.quote)
          ? html`<span class="annotation-passage">${shownQuote(annotation.quote)}</span>`
          : html`<span class="annotation-quote">${t('No quoted passage')}</span>`}
        ${kind === 'comment' && body ? html`<span class="annotation-body">${body}</span>` : nothing}
        <span class="annotation-author">${kind === 'highlight' ? t('Highlight') : author || 'Comment'}</span>
      </span>
    `
  }

  /** EPUB: this chapter's comments and highlights, where the others are, and what could not be found. */
  private _renderEpubAnnotations(): TemplateResult | typeof nothing {
    const chapter = this._activeChapter()
    const here = this.annotations.filter((annotation) => annotation.anchor === 'found' && annotation.chapterId === chapter?.id)
    const elsewhere = new Map<string, { title: string; count: number }>()
    for (const annotation of this.annotations) {
      if (annotation.anchor !== 'found' || !annotation.chapterId || annotation.chapterId === chapter?.id) continue
      const entry = elsewhere.get(annotation.chapterId) ?? { title: trimmed(annotation.chapterTitle) || annotation.chapterId, count: 0 }
      entry.count += 1
      elsewhere.set(annotation.chapterId, entry)
    }
    const missing = this.annotations.filter((annotation) => annotation.anchor === 'not-found')
    return html`
      <aside class="annotation-rail" aria-label=${t('Comments on the original')} data-annotation-rail="epub">
        <div class="annotation-head">In this chapter (${here.length})</div>
        ${here.length === 0 ? html`<p class="annotation-note annotation-note-first">${t('None in this chapter.')}</p>` : nothing}
        ${repeat(here, (annotation) => annotation.id, (annotation) => html`
          <button
            type="button"
            class="annotation-button"
            data-annotation-id=${annotation.id}
            @click=${() => this._selectAnnotation(annotation)}
          >${this._annotationItem(annotation)}</button>
        `)}
        ${elsewhere.size > 0 ? html`<section class="annotation-group" aria-label=${t('Comments in other chapters')}>
          <div class="annotation-section">${t('In other chapters')}</div>
          ${[...elsewhere].map(([chapterId, entry]) => html`
            <button
              type="button"
              class="annotation-button"
              data-annotation-chapter=${chapterId}
              @click=${() => {
                const target = this.chapters.find((item) => item.id === chapterId)
                if (target) this._selectChapter(target)
              }}
            ><span>${entry.count} in ${entry.title}</span></button>
          `)}
        </section>` : nothing}
        ${missing.length > 0 ? html`<section class="annotation-group" aria-label=${t('Comments not found in the original')}>
          <div class="annotation-section" data-annotation-missing-head>Not found in the original (${missing.length})</div>
          <p class="annotation-note">${t('The quoted passage is not in the book\'s text, so it is not marked.')}</p>
          ${repeat(missing, (annotation) => annotation.id, (annotation) => html`
            <div class="annotation-missing" data-annotation-id=${annotation.id} data-annotation-missing>
              ${this._annotationItem(annotation)}
            </div>
          `)}
        </section>` : nothing}
      </aside>
    `
  }

  private _renderAnnotations(): TemplateResult | typeof nothing {
    if (this.annotations.length === 0) return nothing
    if (this._kind() === 'epub' && this.status === 'ready' && this.annotations.some((annotation) => annotation.anchor)) {
      return this._renderEpubAnnotations()
    }
    return html`
      <aside class="annotation-rail" aria-label=${t('Source annotations')}>
        <div class="annotation-head">${t('Source annotations')}</div>
        ${repeat(this.annotations, (annotation) => annotation.id, (annotation) => html`
          <button
            type="button"
            class="annotation-button"
            data-annotation-id=${annotation.id}
            @click=${() => this._selectAnnotation(annotation)}
          >
            <span>
              <span class="annotation-label">${annotation.label || annotation.sourceRef || annotation.id}</span>
              ${annotation.pageNumber ? html`<span class="annotation-quote">Page ${annotation.pageNumber}</span>` : nothing}
              ${trimmed(annotation.quote) ? html`<span class="annotation-quote">${shownQuote(annotation.quote)}</span>` : nothing}
            </span>
          </button>
        `)}
      </aside>
    `
  }

  render(): TemplateResult {
    return html`
      <section class="root" role="region" aria-label=${t('Original file viewer')}>
        <header class="toolbar" ?hidden=${this.bare}>
          ${icon('file-text', { size: 18 })}
          <span class="title-wrap">
            <span class="title">${this._heading()}</span>
            <span class="meta">${this._meta()}</span>
          </span>
          <span class="actions">
            <button type="button" @click=${() => this._reload()} aria-label=${t('Reload original file')}>
              ${icon('refresh', { size: 13 })} Reload
            </button>
            <button type="button" ?disabled=${!this.downloadable} @click=${() => this._download()} aria-label=${t('Download original file')}>
              ${icon('download', { size: 13 })} Download
            </button>
          </span>
        </header>
        ${this.pageCount > 0 ? html`
          <nav class="pdf-navigation" aria-label=${t('Original PDF pages')}>
            <button type="button" aria-label=${t('Previous PDF page')} ?disabled=${this.selectedPageNumber <= 1 || this.status === 'loading'} @click=${() => this._selectPage(this.selectedPageNumber - 1)}>${t('Previous')}</button>
            <label>${t('Page')} <input type="number" min="1" max=${this.pageCount} .value=${String(this.selectedPageNumber)} aria-label=${t('PDF page number')}
              @change=${(event: Event) => this._selectPage(Number((event.target as HTMLInputElement).value))} /> of ${this.pageCount}</label>
            <button type="button" aria-label=${t('Next PDF page')} ?disabled=${this.selectedPageNumber >= this.pageCount || this.status === 'loading'} @click=${() => this._selectPage(this.selectedPageNumber + 1)}>${t('Next')}</button>
          </nav>` : nothing}
        ${this.sourceMapping ? html`
          <div class="source-mapping" data-mapping-status=${this.sourceMapping.status} role="status">
            <span>${this.sourceMapping.message}</span>
            ${this.sourceMapping.pages.length > 0 ? html`
              <select aria-label=${t('Go to source region page')} .value=${this.sourceMapping.pages.includes(this.selectedPageNumber) ? String(this.selectedPageNumber) : ''}
                @change=${(event: Event) => this._selectPage(Number((event.target as HTMLSelectElement).value))}>
                <option value="" disabled>${t('Go to source region')}</option>
                ${this.sourceMapping.pages.map(page => html`<option value=${page}>Source page ${page}</option>`)}
              </select>` : nothing}
          </div>` : nothing}
        <div class="stage">
          <main class="viewer">${this._renderBody()}</main>
          ${this._renderAnnotations()}
        </div>
      </section>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-original-viewer': MnOriginalViewer
  }
}
