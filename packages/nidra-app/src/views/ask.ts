/**
 * Ask: a question in plain words; the agent's steps as they happen; then the answer, the SQL it ran and
 * the rows. Every question asked is kept in the graph by the service (never in the browser), and the
 * history beside it is read back from there.
 */
import '@shrubbery/hoja'
import type { HojaComposerDetail } from '@shrubbery/hoja'
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { EngineDatabase, HistoryItem, NidraClient } from '../api.js'
import { rowsFromDb, type Row } from '../rows.js'
import { applyStep, type ChatAnswer, MODEL_FAILED, resultFailure, type StepView } from '../sse.js'
import { duration } from '../time.js'
import { loading, problem, prose, rowsTable, sqlBlock, when } from '../ui.js'

const EXAMPLES = [
  'Which five genres have the most tracks?',
  'Who are the ten customers who spent the most?',
  'How many tracks does each media type have?',
]

interface Shown {
  readonly question: string
  readonly targetDb: string | null
  readonly answer: string
  readonly sql: string
  readonly rows: Row[] | null
  readonly error: string | null
  readonly askedAt?: string
  readonly seconds: number | null
  readonly fromHistory: boolean
}

export class NidraAsk extends LitElement {
  @property({ attribute: false }) client!: NidraClient

  /** The composer's canonical value (what it is handed back) and its plain text (what is asked). */
  @state() private draftValue = ''
  @state() private draft = ''
  @state() private targetDb = ''
  @state() private databases: EngineDatabase[] = []
  @state() private running = false
  @state() private steps: StepView[] = []
  @state() private current: Shown | null = null
  @state() private startedAt = 0
  @state() private now = Date.now()
  @state() private history: HistoryItem[] | null = null
  @state() private historyError: string | null = null
  @state() private stopped = false
  private controller: AbortController | null = null
  private ticker: ReturnType<typeof setInterval> | null = null
  private draftKey = 0

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.loadDatabases()
    void this.loadHistory()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    this.controller?.abort()
    this.stopTicker()
  }

  private async loadDatabases(): Promise<void> {
    try {
      const result = await this.client.databases()
      this.databases = [...(result.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      this.databases = []
    }
  }

  private async loadHistory(): Promise<void> {
    try {
      const result = await this.client.history(50)
      this.history = result.items ?? []
      this.historyError = null
    } catch (error) {
      this.historyError = `The history could not be read: ${(error as Error).message}`
    }
  }

  private stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  private async ask(question: string): Promise<void> {
    const text = question.trim()
    if (!text || this.running) return
    const targetDb = this.targetDb || null
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.stopped = false
    this.steps = []
    this.startedAt = Date.now()
    this.now = this.startedAt
    this.current = { question: text, targetDb, answer: '', sql: '', rows: null, error: null, seconds: null, fromHistory: false }
    this.draft = ''
    this.draftValue = ''
    this.draftKey++
    this.stopTicker()
    this.ticker = setInterval(() => (this.now = Date.now()), 250)
    let answer: ChatAnswer | null = null
    let failure: string | null = null
    try {
      await this.client.ask(text, targetDb, event => {
        if (event.type === 'step') this.steps = applyStep(this.steps, event, Date.now())
        else if (event.type === 'result') {
          answer = event.answer
          const refused = resultFailure(event.answer)
          if (refused) failure = refused
          else this.current = { ...this.current!, answer: event.answer.response, sql: event.answer.sql_code, rows: rowsFromDb(event.answer.sql_response_from_db) }
        } else if (event.type === 'error') failure = event.message
      }, controller.signal)
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') this.stopped = true
      else failure = (error as Error).message || 'The engine could not answer.'
    } finally {
      this.stopTicker()
      this.running = false
      this.controller = null
      const seconds = (Date.now() - this.startedAt) / 1000
      if (!answer && !failure && !this.stopped) failure = 'The engine ended without an answer.'
      this.current = { ...this.current!, error: failure, seconds }
      // The service writes the question into the graph when the answer arrives; read the history back.
      void this.loadHistory()
      setTimeout(() => void this.loadHistory(), 1500)
    }
  }

  private stop(): void {
    this.controller?.abort()
  }

  private show(item: HistoryItem): void {
    if (this.running) return
    this.steps = []
    this.stopped = false
    this.current = {
      question: item.question,
      targetDb: item.targetDb,
      answer: item.ok || !item.answer || !/^LLM failed to produce a response/.test(item.answer) ? item.answer : '',
      sql: item.sql,
      rows: item.rows,
      error: item.ok ? null : item.error ?? (item.answer && /^LLM failed to produce a response/.test(item.answer) ? MODEL_FAILED : 'This question was not answered.'),
      askedAt: item.askedAt,
      seconds: item.seconds,
      fromHistory: true,
    }
  }

  private again(): void {
    if (!this.current) return
    this.targetDb = this.current.targetDb ?? ''
    void this.ask(this.current.question)
  }

  private renderComposer() {
    return html`
      <form class="nidra-ask-form" @submit=${(event: Event) => {
        event.preventDefault()
        void this.ask(this.draft)
      }}>
        <div class="nidra-composer">
          <hoja-editor posture="composer" label="Question" placeholder="Ask about your data in plain words…"
            .value=${this.draftValue} .valueKey=${`nidra-ask-${this.draftKey}`} ?disabled=${this.running}
            .onChange=${(detail: HojaComposerDetail) => {
              this.draftValue = detail.value
              this.draft = detail.plainText
            }}
            .onSubmit=${(detail: HojaComposerDetail) => void this.ask(detail.plainText)}></hoja-editor>
        </div>
        <div class="nidra-ask-bar">
          <label class="nidra-field-inline">
            <span>In</span>
            <select .value=${this.targetDb} ?disabled=${this.running} @change=${(event: Event) => (this.targetDb = (event.target as HTMLSelectElement).value)}>
              <option value="">all databases</option>
              ${this.databases.map(db => html`<option value=${db.name} ?selected=${db.name === this.targetDb}>${db.name}</option>`)}
            </select>
          </label>
          ${this.running
            ? html`<mn-button variant="secondary" size="sm" icon="square" @click=${() => this.stop()}>Stop</mn-button>`
            : html`<mn-button variant="primary" size="sm" type="button" ?disabled=${!this.draft.trim()} @click=${() => void this.ask(this.draft)}>Ask</mn-button>`}
        </div>
      </form>`
  }

  private renderSteps() {
    if (!this.steps.length && !this.running) return nothing
    const total = this.running ? this.now - this.startedAt : (this.current?.seconds ?? 0) * 1000
    return html`
      <details class="nidra-steps" ?open=${this.running}>
        <summary>${this.running ? html`<span class="nidra-spinner" aria-hidden="true"></span> Working` : 'How Nidra got there'}
          <span class="nidra-quiet">· ${this.steps.length} ${this.steps.length === 1 ? 'step' : 'steps'} · ${duration(total)}</span></summary>
        <ol>
          ${this.steps.map(step => html`
            <li data-state=${step.state}>
              <span class="nidra-step-glyph" aria-hidden="true">${step.state === 'done' ? '✓' : html`<span class="nidra-spinner"></span>`}</span>
              <span class="nidra-step-label">${step.label}</span>
              <span class="nidra-quiet nidra-step-time">${duration((step.endedAt ?? this.now) - step.startedAt)}</span>
              ${step.thought ? html`<p class="nidra-step-thought">${step.thought}</p>` : nothing}
            </li>`)}
          ${this.running && !this.steps.length ? html`<li data-state="running"><span class="nidra-step-glyph"><span class="nidra-spinner"></span></span><span class="nidra-step-label">Starting</span></li>` : nothing}
        </ol>
      </details>`
  }

  private renderCurrent() {
    const current = this.current
    if (!current) {
      return html`
        <section class="nidra-card nidra-welcome">
          <h2>Ask a question about your data</h2>
          <p class="nidra-quiet">Nidra reads the catalog in your garden, writes the SQL, runs it, and shows you what it did.</p>
          <div class="nidra-examples">
            ${EXAMPLES.map(example => html`<button type="button" class="nidra-chip" @click=${() => void this.ask(example)}>${example}</button>`)}
          </div>
        </section>`
    }
    return html`
      <section class="nidra-card nidra-answer" aria-live="polite" aria-busy=${this.running ? 'true' : 'false'}>
        <header class="nidra-answer-head">
          <h2>${current.question}</h2>
          <p class="nidra-quiet">
            ${current.targetDb ? html`in <strong>${current.targetDb}</strong> · ` : nothing}
            ${current.askedAt ? html`asked ${when(current.askedAt)}` : nothing}
            ${current.seconds !== null && !this.running ? html`${current.askedAt ? ' · ' : ''}${current.error ? 'ended after' : 'answered in'} ${duration(current.seconds * 1000)}` : nothing}
            ${this.running ? html`${duration(this.now - this.startedAt)}` : nothing}
          </p>
        </header>
        ${current.fromHistory ? nothing : this.renderSteps()}
        ${this.stopped ? html`<p class="nidra-quiet">Stopped.</p>` : nothing}
        ${problem(current.error)}
        ${current.answer ? html`<div class="nidra-prose">${prose(current.answer)}</div>` : nothing}
        ${sqlBlock(current.sql)}
        ${current.rows ? rowsTable(current.rows) : nothing}
        ${!this.running && current.fromHistory
          ? html`<div class="nidra-actions"><mn-button variant="secondary" size="sm" icon="refresh-cw" @click=${() => this.again()}>Ask again</mn-button></div>`
          : nothing}
      </section>`
  }

  private renderHistory() {
    return html`
      <aside class="nidra-history" aria-label="Asked before">
        <h3>Asked before</h3>
        ${problem(this.historyError, () => void this.loadHistory())}
        ${this.history === null && !this.historyError ? loading() : nothing}
        ${this.history && !this.history.length ? html`<p class="nidra-quiet">Nothing yet. What you ask is kept in the <code>nidra</code> graph.</p>` : nothing}
        <ul>
          ${(this.history ?? []).map(item => html`
            <li>
              <button type="button" class="nidra-history-item" ?disabled=${this.running} @click=${() => this.show(item)}>
                <span class="nidra-history-q">${item.question}</span>
                <span class="nidra-quiet nidra-history-meta">
                  <span aria-label=${item.ok ? 'answered' : 'not answered'}>${item.ok ? '✓' : '✕'}</span>
                  ${when(item.askedAt)}${item.rows ? html` · ${item.rows.length} ${item.rows.length === 1 ? 'row' : 'rows'}` : nothing}
                </span>
              </button>
            </li>`)}
        </ul>
      </aside>`
  }

  render() {
    return html`
      <div class="nidra-ask">
        <div class="nidra-ask-main">
          ${this.renderComposer()}
          ${this.renderCurrent()}
        </div>
        ${this.renderHistory()}
      </div>`
  }
}

if (!customElements.get('nidra-ask')) customElements.define('nidra-ask', NidraAsk)
