/**
 * Questions: Nidra's runs, newest first, each with the questions it asked its engine, and the questions asked before
 * Nidra was a being (round 1, on the old Ask page): kept, linked, never lost.
 *
 * A run is Compute's (`nidra-chat-v1`, its status, its time, its tokens); which questions it asked is what its session's
 * record names (each `nidra_ask` call's receipt carries `urn:nidra:question/<id>`); the question itself (its steps,
 * SQL and rows) is the service's record in the graph. When a question's record does not yet say which run and session
 * asked it, this page writes that link (the service adds `runId` and `sessionId` to the question), so the graph holds it.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { BeingFacts, ComputeRun, HistoryItem, NidraClient } from '../api.js'
import '../answer.js'
import type { NidraContract } from '../shell.js'
import { duration } from '../time.js'
import { loading, problem, when } from '../ui.js'

interface RunRow {
  readonly run: ComputeRun
  readonly sessionId: string | null
  readonly model: string | null
  readonly questionIds: string[]
  readonly title: string | null
}

export class NidraQuestions extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) graphId = 'nidra'
  @property({ attribute: false }) being: BeingFacts | null = null
  @property({ type: String }) userId: string | null = null
  /** A question to open (from a link in an answer). */
  @property({ type: String }) lookFor = ''

  @state() private runs: RunRow[] | null = null
  @state() private records = new Map<string, HistoryItem>()
  @state() private error: string | null = null
  @state() private selected: string | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
  }

  protected willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('lookFor') && this.lookFor) this.selected = this.lookFor
  }

  async load(): Promise<void> {
    this.error = null
    try {
      const [runs, history] = await Promise.all([this.client.runs(this.graphId), this.client.history(200)])
      const records = new Map(history.items.map(item => [item.id, item]))
      this.records = records
      const rows: RunRow[] = []
      for (const run of runs.sort((a, b) => b.startedAt - a.startedAt).slice(0, 40)) {
        let sessionId: string | null = null
        let model: string | null = null
        let questionIds: string[] = []
        let title: string | null = null
        try {
          const session = await this.client.runSession(run.runId)
          sessionId = session?.sessionId ?? null
          model = session?.model ?? null
          if (sessionId) {
            const record = await this.client.agentSession(sessionId)
            questionIds = questionIdsOfEvents(record.events)
            const source = record.session ?? {}
            title = typeof source.title === 'string' ? source.title : null
          }
        } catch {
          // the run is listed with what is known
        }
        rows.push({ run, sessionId, model, questionIds, title })
        // The graph says which run asked each question: write the link where it is missing.
        for (const id of questionIds) {
          const item = records.get(id)
          if (item && sessionId && (!item.runId || !item.sessionId)) void this.client.linkQuestion(id, { runId: run.runId, sessionId }).catch(() => {})
        }
      }
      this.runs = rows
      if (!this.selected) this.selected = rows.find(row => row.questionIds.length)?.questionIds[0] ?? history.items[0]?.id ?? null
    } catch (error) {
      this.error = `Nidra's runs could not be read: ${(error as Error).message}`
    }
  }

  private renderQuestion(id: string) {
    const item = this.records.get(id)
    return html`<li><button type="button" class="nidra-history-item" aria-current=${id === this.selected ? 'true' : 'false'} @click=${() => (this.selected = id)}>
      <span class="nidra-history-q">${item?.question ?? `question ${id.slice(0, 8)}`}</span>
      <span class="nidra-quiet nidra-history-meta">
        <span aria-label=${item?.ok ? 'answered' : 'not answered'}>${item ? (item.ok ? '✓' : '✕') : '…'}</span>
        ${item?.seconds !== null && item?.seconds !== undefined ? duration(item.seconds * 1000) : nothing}
        ${item?.rowCount !== null && item?.rowCount !== undefined ? html` · ${item.rowCount} ${item.rowCount === 1 ? 'row' : 'rows'}` : nothing}
      </span>
    </button></li>`
  }

  render() {
    if (this.error) return problem(this.error, () => void this.load())
    if (!this.runs) return loading('Reading Nidra’s runs…')
    const inRuns = new Set(this.runs.flatMap(row => row.questionIds))
    const earlier = [...this.records.values()].filter(item => !inRuns.has(item.id) && !item.via)
    const elsewhere = [...this.records.values()].filter(item => !inRuns.has(item.id) && item.via)
    return html`
      <div class="nidra-questions">
        <section class="nidra-question-list" aria-label="Runs and questions">
          <h3>Nidra’s runs</h3>
          ${this.runs.length ? nothing : html`<p class="nidra-quiet">No run yet. Ask Nidra something.</p>`}
          <ol class="nidra-runs">
            ${this.runs.map(row => html`
              <li class="nidra-run">
                <div class="nidra-run-head">
                  <span class="nidra-badge" data-tone=${row.run.status === 'completed' ? 'good' : row.run.status === 'failed' ? 'bad' : 'pending'}>${row.run.status}</span>
                  <strong>${row.title ?? row.run.runId}</strong>
                </div>
                <p class="nidra-quiet nidra-small">${when(new Date(row.run.startedAt).toISOString())}${row.run.durationMs ? html` · ${duration(row.run.durationMs)}` : nothing}${row.run.totalTokens ? html` · ${row.run.totalTokens.toLocaleString()} tokens` : nothing}${row.model ? html` · ${row.model}` : nothing}
                  · <code title="Compute's run id">${row.run.runId}</code></p>
                ${row.questionIds.length
                  ? html`<ul class="nidra-run-questions">${row.questionIds.map(id => this.renderQuestion(id))}</ul>`
                  : html`<p class="nidra-quiet nidra-small">No question to the engine in this run.</p>`}
              </li>`)}
          </ol>
          ${elsewhere.length ? html`<h3>Asked by a being, run not found</h3><ul>${elsewhere.map(item => this.renderQuestion(item.id))}</ul>` : nothing}
          ${earlier.length ? html`
            <h3>Asked before Nidra was a being</h3>
            <p class="nidra-quiet nidra-small">On the first Ask page (round 1), each a question with no conversation. Kept in the <code>${this.graphId}</code> graph as they were.</p>
            <ul>${earlier.map(item => this.renderQuestion(item.id))}</ul>` : nothing}
        </section>
        <section class="nidra-question-detail">
          ${this.selected
            ? html`<nidra-answer .client=${this.client} .contract=${this.contract} .graphId=${this.graphId} .questionId=${this.selected}
                .being=${this.being} .userId=${this.userId} stepsOpen></nidra-answer>`
            : html`<p class="nidra-quiet">Choose a question.</p>`}
        </section>
      </div>`
  }
}

/** The questions a session's tool calls named, in order, once each (Compute's receipts: `targets[].iri`). */
export function questionIdsOfEvents(events: unknown): string[] {
  const ids: string[] = []
  if (!Array.isArray(events)) return ids
  for (const event of events) {
    const value = event && typeof event === 'object' ? ((event as { payload?: { value?: { targets?: unknown } } }).payload?.value ?? null) : null
    const targets = value && Array.isArray(value.targets) ? value.targets : []
    for (const target of targets) {
      const iri = target && typeof target === 'object' ? (target as { iri?: unknown }).iri : null
      const match = typeof iri === 'string' ? /^urn:nidra:question\/([0-9a-f-]{36})$/.exec(iri) : null
      if (match && !ids.includes(match[1])) ids.push(match[1])
    }
  }
  return ids
}

if (!customElements.get('nidra-questions')) customElements.define('nidra-questions', NidraQuestions)
