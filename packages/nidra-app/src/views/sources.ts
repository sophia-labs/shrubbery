/**
 * Sources: the databases Nidra catalogues and when each was last ingested, where the sources are set,
 * and the semantic layer (compiled terms): its state, last run, and a button for each.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { CompileStatus, NidraClient, SourcesView } from '../api.js'
import { loading, problem, when } from '../ui.js'

const PENDING_FOR_MS = 10 * 60 * 1000

export class NidraSources extends LitElement {
  @property({ attribute: false }) client!: NidraClient

  @state() private sources: SourcesView | null = null
  @state() private sourcesError: string | null = null
  @state() private connections: Array<Record<string, unknown>> | null = null
  @state() private fromEnvironment: boolean | null = null
  @state() private compile: CompileStatus | null = null
  @state() private compileError: string | null = null
  @state() private pending = new Map<string, { since: number; pulled: string | null }>()
  @state() private compileAsked = 0
  @state() private actionError: string | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    if (this.timer) clearTimeout(this.timer)
  }

  private busy(): boolean {
    return this.pending.size > 0 || this.compile?.running === true || (this.compileAsked > 0 && Date.now() - this.compileAsked < 60_000)
  }

  async load(): Promise<void> {
    const [sources, connections, env, compile] = await Promise.allSettled([
      this.client.sources(),
      this.client.connections(),
      this.client.connectionsFromEnvironment(),
      this.client.compileStatus(),
    ])
    if (sources.status === 'fulfilled') {
      this.sources = sources.value
      this.sourcesError = null
      // An ingest is done when its database's last-ingest time moves (or it waited too long).
      const pending = new Map(this.pending)
      for (const [name, entry] of pending) {
        const db = sources.value.databases.find(item => item.name === name)
        if ((db && db.pulled !== entry.pulled) || Date.now() - entry.since > PENDING_FOR_MS) pending.delete(name)
      }
      this.pending = pending
    } else this.sourcesError = `The sources could not be read: ${(sources.reason as Error).message}`
    this.connections = connections.status === 'fulfilled' ? connections.value.data ?? [] : null
    this.fromEnvironment = env.status === 'fulfilled' ? env.value === true : null
    if (compile.status === 'fulfilled') {
      this.compile = compile.value
      this.compileError = null
      if (compile.value.running) this.compileAsked = 0
    } else this.compileError = `The semantic layer's state could not be read: ${(compile.reason as Error).message}`
    if (this.timer) clearTimeout(this.timer)
    if (this.isConnected && this.busy()) this.timer = setTimeout(() => void this.load(), 5000)
  }

  private async ingest(name: string, pulled: string | null): Promise<void> {
    if (this.pending.has(name)) return
    this.actionError = null
    this.pending = new Map(this.pending).set(name, { since: Date.now(), pulled })
    try {
      await this.client.ingest(name)
    } catch (error) {
      const pending = new Map(this.pending)
      pending.delete(name)
      this.pending = pending
      this.actionError = `Ingest of ${name} could not start: ${(error as Error).message}`
    }
    void this.load()
  }

  private async compileNow(): Promise<void> {
    if (this.compile?.running || this.compileAsked) return
    this.actionError = null
    this.compileAsked = Date.now()
    try {
      await this.client.compile()
    } catch (error) {
      this.compileAsked = 0
      this.actionError = `Compiling could not start: ${(error as Error).message}`
    }
    void this.load()
  }

  private renderDatabases() {
    if (this.sourcesError) return problem(this.sourcesError, () => void this.load())
    if (!this.sources) return loading()
    const { databases } = this.sources
    if (!databases.length) return html`<p class="nidra-quiet">No database is catalogued yet. The first ingest runs when Nidra starts; set the sources below.</p>`
    return html`
      <div class="nidra-table-wrap"><table class="nidra-table">
        <thead><tr><th scope="col">Database</th><th scope="col">Kind</th><th scope="col" class="num">Tables</th><th scope="col" class="num">Columns</th><th scope="col">Last ingest</th><th scope="col"><span class="nidra-visually-hidden">Actions</span></th></tr></thead>
        <tbody>${databases.map(db => {
          const pending = this.pending.has(db.name)
          return html`
            <tr>
              <th scope="row">${db.name}</th>
              <td class="nidra-quiet">${db.dialect ?? ''}</td>
              <td class="num">${db.tables ?? ''}</td>
              <td class="num">${db.columns ?? ''}</td>
              <td>${pending ? html`<span class="nidra-spinner" aria-hidden="true"></span> ingesting…` : when(db.pulled)}</td>
              <td><mn-button variant="secondary" size="xs" icon="refresh-cw" ?loading=${pending} ?disabled=${pending} @click=${() => void this.ingest(db.name, db.pulled)}>Ingest now</mn-button></td>
            </tr>`
        })}</tbody>
      </table></div>`
  }

  private renderWhere() {
    const env = this.sources?.envSources ?? []
    return html`
      <h3>Where they come from</h3>
      ${env.length ? html`
        <p class="nidra-quiet">${this.fromEnvironment === false ? 'Set for the service:' : 'Set in Nidra’s service settings (CONNECTION_STRINGS):'}</p>
        <ul class="nidra-plain-list">${env.map(source => html`<li><strong>${source.label}</strong> <span class="nidra-quiet">${source.dialect}</span><div><code class="nidra-wrap">${source.redacted}</code></div></li>`)}</ul>` : html`<p class="nidra-quiet">No source is set for the service.</p>`}
      ${this.connections?.length ? html`
        <p class="nidra-quiet">Added in the engine:</p>
        <ul class="nidra-plain-list">${this.connections.map(connection => html`<li>${String(connection.database_name ?? connection.name ?? connection.database ?? 'a connection')}</li>`)}</ul>` : nothing}`
  }

  private renderCompile() {
    const status = this.compile
    const running = status?.running === true
    const asked = !running && this.compileAsked > 0
    return html`
      <section class="nidra-card">
        <header class="nidra-card-head">
          <h2>Semantic layer</h2>
          <mn-button variant="secondary" size="sm" icon="play" ?loading=${running || asked} ?disabled=${running || asked} @click=${() => void this.compileNow()}>Compile now</mn-button>
        </header>
        <p class="nidra-quiet">Compiling reads the catalog and writes the glossary: terms, what they mean, and their SQL.</p>
        ${problem(this.compileError, () => void this.load())}
        ${status ? html`
          <dl class="nidra-facts">
            <div><dt>State</dt><dd>${running ? html`<span class="nidra-spinner" aria-hidden="true"></span> compiling` : asked ? 'starting…' : status.calculated ? html`<span aria-hidden="true">✓</span> compiled` : html`<span aria-hidden="true">○</span> not compiled yet`}</dd></div>
            <div><dt>Last success</dt><dd>${when(status.last_success_at)}</dd></div>
            ${status.last_failure_at ? html`<div><dt>Last failure</dt><dd class="nidra-text-danger"><span aria-hidden="true">✕</span> ${when(status.last_failure_at)}</dd></div>` : nothing}
          </dl>` : this.compileError ? nothing : loading()}
      </section>`
  }

  render() {
    return html`
      <div class="nidra-sources">
        ${problem(this.actionError)}
        <section class="nidra-card">
          <header class="nidra-card-head">
            <h2>Databases</h2>
            <mn-button variant="ghost" size="sm" icon="refresh-cw" @click=${() => void this.load()}>Refresh</mn-button>
          </header>
          ${this.renderDatabases()}
          ${this.renderWhere()}
        </section>
        ${this.renderCompile()}
      </div>`
  }
}

if (!customElements.get('nidra-sources')) customElements.define('nidra-sources', NidraSources)
