/**
 * `<nidra-answer>`: one question, drawn with the house components. The steps the engine took as a run trace with their
 * times, the answer as Markdown (sanitized, its table, column and term names linked into the Catalog and the Glossary),
 * the SQL it ran in a code block with its copy button, the rows as a table with real headers and numbers to the right,
 * and where its columns come from. A wrong answer can be corrected from here: the correction is testimony, witnessed by
 * the person (Emporium, the person's own membrane), or handed to Nidra to remember with its own witness.
 *
 * It is the face of a `nidra_ask` call in a Nidra conversation (`renderToolFace`), and of a question on the Questions
 * page. Light DOM: the Nidra skin's styles reach it wherever it is drawn.
 */
import { sanitizeChatHtml } from '@shrubbery/chat-kernel'
import type { MnResearchRunStep } from '@shrubbery/components'
import { LitElement, html, nothing, type PropertyValues } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeHTML } from 'lit/directives/unsafe-html.js'
import { Marked } from 'marked'
import type { AskView, BeingFacts, NidraClient } from './api.js'
import { envelopeRows } from './terms.js'
import {
  engineLinksToMarkdown,
  fromAskView,
  fromRecord,
  linkNames,
  nameIndex,
  personWitness,
  provenanceQuery,
  shapeProvenance,
  type NameIndex,
  type Provenance,
  type ShownQuestion,
} from './question.js'
import type { NidraContract } from './shell.js'
import { NIDRA_CSS } from './styles.js'
import { duration } from './time.js'
import { problem, rowsTable } from './ui.js'

const marked = new Marked({ gfm: true, breaks: false })

/** The engine's Markdown as safe HTML, with the names this answer's catalog objects carry linked. */
export function answerHtml(text: string, index: NameIndex): string {
  const rendered = marked.parse(engineLinksToMarkdown(text), { async: false }) as string
  return linkNames(sanitizeChatHtml(rendered), index)
}

let sheet: CSSStyleSheet | null = null

/**
 * The Nidra skin's styles where this answer is drawn: the page's own document carries them, but a conversation's
 * panel lives in the chat host's shadow root, which the document's styles do not reach. Adopted once per root.
 */
export function adoptNidraStyles(element: HTMLElement): void {
  const root = element.getRootNode()
  if (!(root instanceof ShadowRoot)) return
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(NIDRA_CSS)
  }
  if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
}

export interface NidraOpenDetail {
  readonly tab: 'catalog' | 'glossary' | 'questions'
  readonly focus: string
}

/** Raised (bubbling, composed) when a link in an answer leads to another place on the Nidra page. */
export const NIDRA_OPEN_EVENT = 'nidra-open'

/** Raised when the person asks Nidra itself to take a correction (the page sends it as a message). */
export const NIDRA_TELL_EVENT = 'nidra-tell'

export class NidraAnswer extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) graphId = 'nidra'
  /** The question to draw, by id (read from the service), or null while the call that asks it has not said. */
  @property({ type: String }) questionId: string | null = null
  /** A question in flight the page already holds (from `/nidra/asks`), drawn until its record is read. */
  @property({ attribute: false }) live: AskView | null = null
  @property({ attribute: false }) being: BeingFacts | null = null
  /** The person, as gardend names them to the service (`/nidra/whoami`): the witness of their testimony. */
  @property({ type: String }) userId: string | null = null
  /** Open the steps (a question being asked), or keep them folded (a question in a list). */
  @property({ type: Boolean }) stepsOpen = false
  /** Leave out the question line (a conversation already shows what was asked). */
  @property({ type: Boolean }) compact = false
  /**
   * The call that asks is still running and has not named its question yet: follow the question the engine is
   * working on now (the service asks it one at a time), from `/nidra/asks`, until the call names its own.
   */
  @property({ type: Boolean }) follow = false

  @state() private shown: ShownQuestion | null = null
  @state() private error: string | null = null
  @state() private provenance: Provenance | null = null
  @state() private correcting = false
  @state() private correctionTerm = ''
  @state() private correctionText = ''
  @state() private correctionState: 'idle' | 'saving' | 'saved' | 'error' = 'idle'
  @state() private correctionError: string | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private loadedFor: string | null = null
  private provenanceFor: string | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    adoptNidraStyles(this)
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('live') && this.live && (!this.shown || this.shown.status === 'running')) this.shown = fromAskView(this.live)
    if (changed.has('questionId') && this.questionId && this.questionId !== this.loadedFor) void this.load(this.questionId)
    if ((changed.has('follow') || changed.has('questionId')) && this.follow && !this.questionId && !this.timer) void this.followLive()
  }

  private async followLive(): Promise<void> {
    this.timer = null
    if (!this.follow || this.questionId || !this.isConnected) return
    try {
      const { asks } = await this.client.asks()
      const now = asks.find(ask => ask.status === 'running') ?? null
      if (now && !this.questionId) this.shown = fromAskView(now)
    } catch {
      // keep what is drawn; try again
    }
    if (this.follow && !this.questionId && this.isConnected) this.timer = setTimeout(() => void this.followLive(), 1500)
  }

  private async load(id: string): Promise<void> {
    this.loadedFor = id
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    try {
      const { question, live } = await this.client.question(id)
      if (this.questionId !== id) return
      this.shown = fromRecord(question, live)
      this.error = null
      if (live) this.timer = setTimeout(() => void this.load(id), 1500)
      else void this.loadProvenance()
    } catch (error) {
      if (this.questionId !== id) return
      this.error = `This question could not be read: ${(error as Error).message}`
      this.timer = setTimeout(() => void this.load(id), 4000)
    }
  }

  private async loadProvenance(): Promise<void> {
    const shown = this.shown
    if (!shown || this.provenanceFor === shown.id || !this.contract?.rest) return
    this.provenanceFor = shown.id
    const query = provenanceQuery(shown.sqlColumns)
    if (!query) return
    try {
      this.provenance = shapeProvenance(envelopeRows(await this.contract.rest.query(this.graphId, query)))
      if (!this.correctionTerm && this.provenance.terms[0]) this.correctionTerm = this.provenance.terms[0].iri
    } catch {
      this.provenance = null
    }
  }

  private open(event: Event): void {
    const link = (event.target as HTMLElement | null)?.closest?.('a[data-nidra-tab]') as HTMLAnchorElement | null
    if (!link) return
    event.preventDefault()
    const tab = link.dataset.nidraTab as NidraOpenDetail['tab']
    this.dispatchEvent(new CustomEvent<NidraOpenDetail>(NIDRA_OPEN_EVENT, { detail: { tab, focus: link.dataset.nidraFocus ?? '' }, bubbles: true, composed: true }))
  }

  private openTo(tab: NidraOpenDetail['tab'], focus: string): void {
    this.dispatchEvent(new CustomEvent<NidraOpenDetail>(NIDRA_OPEN_EVENT, { detail: { tab, focus }, bubbles: true, composed: true }))
  }

  private steps(shown: ShownQuestion): MnResearchRunStep[] {
    return shown.steps.map((step, index) => ({
      id: `${shown.id}:${index}`,
      label: step.label,
      status: step.state === 'running' ? 'running' : 'completed',
      description: step.thought,
      meta: step.seconds === null ? null : duration(step.seconds * 1000),
    }))
  }

  private async saveCorrection(): Promise<void> {
    const shown = this.shown
    const text = this.correctionText.trim()
    if (!shown || !text) return
    const term = this.provenance?.terms.find(candidate => candidate.iri === this.correctionTerm) ?? null
    this.correctionState = 'saving'
    this.correctionError = null
    try {
      const result = await this.client.testify({
        graphId: this.graphId,
        witness: personWitness(this.userId ?? 'owner'),
        content: term ? `Correction to the glossary term "${term.name}": ${text}` : `Correction to Nidra's answer to "${shown.question}": ${text}`,
        tags: ['correction', ...(term ? [`term:${term.id}`] : [])],
        about: [
          ...(term ? [{ uri: term.iri, label: term.name, kind: 'ArtifactReference' as const }] : []),
          { uri: shown.iri, label: shown.question.slice(0, 200), kind: 'ToolResult' as const },
        ],
      })
      if (!result.ok) throw new Error(JSON.stringify(result.violations ?? 'refused').slice(0, 300))
      this.correctionState = 'saved'
    } catch (error) {
      this.correctionState = 'error'
      this.correctionError = (error as Error).message
    }
  }

  private tellNidra(): void {
    const shown = this.shown
    const text = this.correctionText.trim()
    if (!shown || !text) return
    const term = this.provenance?.terms.find(candidate => candidate.iri === this.correctionTerm) ?? null
    const message = term
      ? `A correction for the glossary term "${term.name}" (${term.iri}), about your answer to "${shown.question}" (${shown.iri}): ${text}`
      : `A correction about your answer to "${shown.question}" (${shown.iri}): ${text}`
    this.dispatchEvent(new CustomEvent<{ text: string }>(NIDRA_TELL_EVENT, { detail: { text: message }, bubbles: true, composed: true }))
    this.correctionState = 'saved'
  }

  private renderCorrection(shown: ShownQuestion) {
    if (!this.correcting) {
      return html`<button type="button" class="nidra-link nidra-correct-open" @click=${() => (this.correcting = true)}>Correct the glossary…</button>`
    }
    const terms = this.provenance?.terms ?? []
    return html`
      <form class="nidra-correction" @submit=${(event: Event) => { event.preventDefault(); void this.saveCorrection() }}>
        <p class="nidra-quiet">A correction is testimony: it names who said it and when, and what it is about. ${this.being ? html`Hand it to ${this.being.label} and it remembers it as its own witness; save it yourself and you are the witness.` : nothing}</p>
        <label class="nidra-field">
          <span>About</span>
          <select .value=${this.correctionTerm} @change=${(event: Event) => (this.correctionTerm = (event.target as HTMLSelectElement).value)}>
            ${terms.map(term => html`<option value=${term.iri} ?selected=${term.iri === this.correctionTerm}>the term ${term.name}</option>`)}
            <option value="" ?selected=${!this.correctionTerm}>this answer</option>
          </select>
        </label>
        <label class="nidra-field">
          <span>What is wrong, and what is right</span>
          <textarea rows="3" .value=${this.correctionText} @input=${(event: Event) => (this.correctionText = (event.target as HTMLTextAreaElement).value)}
            placeholder="e.g. Genre here means the music genre of a track (Genre.Name), not the media type."></textarea>
        </label>
        <div class="nidra-actions">
          <mn-button variant="primary" size="sm" type="submit" ?loading=${this.correctionState === 'saving'} ?disabled=${!this.correctionText.trim()}
            @click=${() => void this.saveCorrection()}>Save as my testimony</mn-button>
          ${this.being ? html`<mn-button variant="secondary" size="sm" ?disabled=${!this.correctionText.trim()} @click=${() => this.tellNidra()}>Tell ${this.being.label}</mn-button>` : nothing}
          <button type="button" class="nidra-link" @click=${() => { this.correcting = false; this.correctionState = 'idle' }}>Close</button>
        </div>
        ${this.correctionState === 'saved' ? html`<p class="nidra-ok" role="status">✓ Kept, with you as its witness, ${shown ? html`about <code>${this.correctionTerm || shown.iri}</code>` : nothing}. It shows in the Glossary.</p>` : nothing}
        ${problem(this.correctionError)}
      </form>`
  }

  render() {
    const shown = this.shown
    if (this.error && !shown) return problem(this.error)
    if (!shown) {
      return html`<div class="nidra-answer-card" data-status="running"><p class="nidra-quiet"><span class="nidra-spinner" aria-hidden="true"></span> Nidra is asking its engine…</p></div>`
    }
    const index = nameIndex(this.provenance ?? { columns: [], terms: [] })
    const running = shown.status === 'running'
    const total = shown.seconds ?? shown.steps.reduce((sum, step) => sum + (step.seconds ?? 0), 0)
    return html`
      <div class="nidra-answer-card" data-status=${shown.status} @click=${(event: Event) => this.open(event)}>
        <header class="nidra-answer-meta">
          <span class="nidra-badge" data-tone=${shown.status === 'answered' ? 'good' : shown.status === 'failed' ? 'bad' : 'pending'}>
            <span aria-hidden="true">${shown.status === 'answered' ? '✓' : shown.status === 'failed' ? '✕' : '…'}</span>
            ${shown.status === 'answered' ? 'Answered' : shown.status === 'failed' ? 'Not answered' : 'Asking the engine'}
          </span>
          ${this.compact ? nothing : html`<strong class="nidra-answer-q">${shown.question}</strong>`}
          <span class="nidra-quiet">${shown.steps.length} ${shown.steps.length === 1 ? 'step' : 'steps'}${total ? html` · ${duration(total * 1000)}` : nothing}</span>
          <button type="button" class="nidra-link nidra-answer-link" title="Open this question on the Questions page" @click=${() => this.openTo('questions', shown.id)}>question ${shown.id.slice(0, 8)}</button>
        </header>
        <details class="nidra-trace" ?open=${running || this.stepsOpen}>
          <summary>How Nidra got there</summary>
          <mn-research-run-trace .title=${'Steps'} .steps=${this.steps(shown)} .activeId=${running ? `${shown.id}:${shown.steps.length - 1}` : ''}></mn-research-run-trace>
        </details>
        ${shown.error ? problem(shown.error) : nothing}
        ${shown.answer ? html`<div class="nidra-prose nidra-markdown">${unsafeHTML(answerHtml(shown.answer, index))}</div>` : nothing}
        ${!shown.answer && shown.partialAnswer ? html`<div class="nidra-prose nidra-markdown"><p class="nidra-quiet">What the engine had when it stopped:</p>${unsafeHTML(answerHtml(shown.partialAnswer, index))}</div>` : nothing}
        ${shown.sql ? html`<mn-code-block class="nidra-sql" .code=${shown.sql} .label=${'SQL it ran'} language="sql"></mn-code-block>` : nothing}
        ${shown.rows ? html`<div class="nidra-rows">${rowsTable(shown.rows as Record<string, unknown>[])}${shown.rowCount !== null && shown.rowCount > shown.rows.length
          ? html`<p class="nidra-quiet">The record keeps the first ${shown.rows.length.toLocaleString()} of ${shown.rowCount.toLocaleString()} rows.</p>` : nothing}</div>` : nothing}
        ${this.provenance && (this.provenance.columns.length || this.provenance.terms.length) ? html`
          <div class="nidra-provenance">
            <span class="nidra-quiet">From</span>
            ${this.provenance.columns.map(column => html`<a class="nidra-chip nidra-ref" href="#" data-nidra-tab="catalog" data-nidra-focus=${column.table}><code>${column.table}.${column.name}</code></a>`)}
            ${this.provenance.terms.length ? html`<span class="nidra-quiet">· terms</span>` : nothing}
            ${this.provenance.terms.map(term => html`<a class="nidra-chip nidra-ref" href="#" data-nidra-tab="glossary" data-nidra-focus=${term.name}>${term.name}</a>`)}
          </div>` : nothing}
        ${running ? nothing : html`<div class="nidra-answer-actions">${this.renderCorrection(shown)}</div>`}
      </div>`
  }
}

if (!customElements.get('nidra-answer')) customElements.define('nidra-answer', NidraAnswer)
