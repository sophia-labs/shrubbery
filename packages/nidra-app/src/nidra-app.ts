/**
 * The Nidra page: its mark and tabs, a calm card while the engine is not ready, and the five views.
 * A view is created the first time it is opened and kept, so a question asked keeps streaming while
 * the person looks at the catalog.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import { type ComputeNidra, type HealthView, type NidraClient, DEFAULT_GRAPH_ID } from './api.js'
import { NIDRA_OPEN_EVENT, type NidraOpenDetail } from './answer.js'
import { nidraMark } from './mark.js'
import type { NidraContract } from './shell.js'
import { TABS, type TabId } from './tabs.js'
import { problem } from './ui.js'
import './views/ask.js'
import './views/catalog.js'
import './views/glossary.js'
import './views/questions.js'
import './views/settings.js'
import './views/sources.js'

const ENABLE_COMMAND = 'gardend service enable nidra --profile ~/sophia'
/** Sophia's own Settings, at the services it runs; leaving them comes back here. */
const servicesSettings = (): string => `/settings?${new URLSearchParams({ settings: 'services', returnTo: `${location.pathname}${location.search}` })}`

export class NidraApp extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) tab: TabId = 'ask'
  @property({ attribute: false }) onTab?: (tab: TabId) => void

  @state() private health: HealthView | null = null
  @state() private starting = false
  @state() private startError: string | null = null
  /** After Settings saves: the service goes down, then comes back with the new settings. */
  @state() private restart: 'none' | 'waiting-down' | 'waiting-up' = 'none'
  private restartSince = 0
  @state() private visited = new Set<TabId>()
  /** Nidra's being as Compute states it (null: no Nidra in this Compute; undefined: not asked yet). */
  @state() private compute: ComputeNidra | null | undefined = undefined
  /** Who the person is, as gardend names them to the service: the witness of their testimony. */
  @state() private userId: string | null = null
  /** Where a link in an answer asked to go, per view. */
  @state() private lookFor: Partial<Record<TabId, string>> = {}
  private timer: ReturnType<typeof setTimeout> | null = null
  private alive = false
  private controller: AbortController | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    this.alive = true
    this.addEventListener('nidra-restarting', this.onRestarting)
    this.addEventListener(NIDRA_OPEN_EVENT, this.onOpen as EventListener)
    void this.check()
    void this.learnBeing()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    this.alive = false
    this.removeEventListener('nidra-restarting', this.onRestarting)
    this.removeEventListener(NIDRA_OPEN_EVENT, this.onOpen as EventListener)
    if (this.timer) clearTimeout(this.timer)
    this.controller?.abort()
  }

  /** Who Nidra is (Compute's registry entry) and who is looking (the service's view of the caller). */
  private async learnBeing(): Promise<void> {
    const [compute, me] = await Promise.allSettled([this.client.computeNidra(), this.client.whoami()])
    this.compute = compute.status === 'fulfilled' ? compute.value : null
    this.userId = me.status === 'fulfilled' ? me.value.userId : null
  }

  private readonly onOpen = (event: CustomEvent<NidraOpenDetail>) => {
    const detail = event.detail
    if (!detail) return
    this.lookFor = { ...this.lookFor, [detail.tab]: detail.focus }
    this.select(detail.tab)
  }

  private get restarting(): boolean {
    return this.restart !== 'none'
  }

  private readonly onRestarting = () => {
    this.restart = 'waiting-down'
    this.restartSince = Date.now()
    // The service stops before it starts again: look again soon, then every few seconds.
    this.schedule(4000)
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer)
    if (this.alive) this.timer = setTimeout(() => void this.check(), ms)
  }

  async check(): Promise<void> {
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    let health: HealthView
    try {
      health = await this.client.health(controller.signal)
    } catch {
      return
    }
    if (!this.alive) return
    // While restarting, "running" may still be the service on its way down: wait for a gap first (or, if
    // the restart was quicker than a poll, give up waiting after 20 s).
    if (this.restart === 'waiting-down' && (health.kind !== 'running' || Date.now() - this.restartSince > 20_000)) this.restart = health.kind === 'running' ? 'none' : 'waiting-up'
    else if (this.restart === 'waiting-up' && health.kind === 'running') this.restart = 'none'
    this.health = health
    this.schedule(health.kind === 'running' && !this.restarting ? 30_000 : 3000)
  }

  private get graphId(): string {
    const health = this.health
    return health && 'graphId' in health ? health.graphId : DEFAULT_GRAPH_ID
  }

  private select(tab: TabId): void {
    if (tab === this.tab) return
    this.tab = tab
    this.onTab?.(tab)
  }

  private async start(): Promise<void> {
    this.starting = true
    this.startError = null
    try {
      await this.client.startService()
    } catch (error) {
      this.startError = `Nidra could not be started: ${(error as Error).message}`
    } finally {
      this.starting = false
      void this.check()
    }
  }

  private renderStatus() {
    const health = this.health
    if (!health) return html`<section class="nidra-card nidra-status" role="status"><p><span class="nidra-spinner" aria-hidden="true"></span> Looking for Nidra’s engine…</p></section>`
    if (health.kind === 'running') {
      return this.restarting
        ? html`<section class="nidra-card nidra-status" role="status"><p><span class="nidra-spinner" aria-hidden="true"></span> Nidra is restarting to use the new settings…</p></section>`
        : nothing
    }
    if (health.kind === 'starting') {
      return html`<section class="nidra-card nidra-status" role="status">
        <h2><span class="nidra-spinner" aria-hidden="true"></span> ${this.restarting ? 'Nidra is restarting…' : 'Nidra’s engine is starting…'}</h2>
        <p class="nidra-quiet">${health.reason ?? 'The first start can take a minute.'}</p>
      </section>`
    }
    if (health.kind === 'error') {
      return html`<section class="nidra-card nidra-status" role="alert">
        <h2><span aria-hidden="true">✕</span> Nidra’s engine stopped</h2>
        <p>${health.reason}</p>
        <p class="nidra-quiet">If the model or its key is wrong, fix it in <button type="button" class="nidra-link" @click=${() => this.select('settings')}>Settings</button>.</p>
        <div class="nidra-actions"><mn-button variant="secondary" size="sm" icon="refresh-cw" ?loading=${this.starting} @click=${() => void this.start()}>Start again</mn-button></div>
        ${problem(this.startError)}
      </section>`
    }
    if (health.kind === 'refused') {
      return html`<section class="nidra-card nidra-status" role="alert"><h2>Nidra is not open to this key</h2><p>${health.reason}</p></section>`
    }
    const absent = health.kind === 'absent'
    return html`<section class="nidra-card nidra-status">
      <h2>${absent ? 'Nidra is not installed in this Sophia' : 'Nidra is off'}</h2>
      <p class="nidra-quiet">${health.reason}</p>
      ${!absent && !health.unavailable ? html`<div class="nidra-actions"><mn-button variant="primary" size="sm" icon="play" ?loading=${this.starting} @click=${() => void this.start()}>Start Nidra</mn-button></div>` : nothing}
      ${problem(this.startError)}
      <p class="nidra-quiet">${absent ? 'Nidra runs as a Sophia service. Once it is installed, turn it on:'
        : html`To start it with Sophia every time, turn it on in <a href=${servicesSettings()}>Settings, Services</a>, or run:`}</p>
      <mn-code-block .code=${ENABLE_COMMAND} prompt language="sh"></mn-code-block>
    </section>`
  }

  render() {
    const health = this.health
    const running = health?.kind === 'running'
    // Settings is reachable whenever the service itself answers (a wrong key is fixed there).
    const serviceUp = running || health?.kind === 'starting' || health?.kind === 'error'
    const tab = this.tab
    const visible = running || (serviceUp && tab === 'settings')
    if (visible) this.visited.add(tab)
    return html`
      <div class="nidra">
        <header class="nidra-head">
          <div class="nidra-brand">${nidraMark(26)}<span class="nidra-wordmark">Nidra</span>
            <span class="nidra-quiet nidra-tagline">your databases, in plain words · graph <code>${this.graphId}</code>${this.compute ? html` · a being of Sophia Compute (${this.compute.routing.model})` : nothing}</span></div>
          <nav class="nidra-tabs" role="tablist" aria-label="Nidra">
            ${TABS.map(item => html`<button type="button" role="tab" class="nidra-tab" aria-selected=${item.id === tab ? 'true' : 'false'}
              ?disabled=${!(running || (serviceUp && item.id === 'settings'))} @click=${() => this.select(item.id)}>${item.label}</button>`)}
          </nav>
        </header>
        <main class="nidra-body">
          ${this.renderStatus()}
          ${this.visited.has('ask') && running && this.compute !== undefined ? html`<nidra-ask .client=${this.client} .contract=${this.contract} .graphId=${this.graphId}
            .compute=${this.compute} .userId=${this.userId} ?hidden=${tab !== 'ask'}></nidra-ask>` : nothing}
          ${this.visited.has('questions') && running ? html`<nidra-questions .client=${this.client} .contract=${this.contract} .graphId=${this.graphId}
            .being=${this.compute?.being ?? null} .userId=${this.userId} .lookFor=${this.lookFor.questions ?? ''} ?hidden=${tab !== 'questions'}></nidra-questions>` : nothing}
          ${this.visited.has('catalog') && running ? html`<nidra-catalog .client=${this.client} .contract=${this.contract} .graphId=${this.graphId} .lookFor=${this.lookFor.catalog ?? ''} ?hidden=${tab !== 'catalog'}></nidra-catalog>` : nothing}
          ${this.visited.has('glossary') && running ? html`<nidra-glossary .client=${this.client} .contract=${this.contract} .graphId=${this.graphId}
            .lookFor=${this.lookFor.glossary ?? ''} .being=${this.compute?.being ?? null} .userId=${this.userId} ?hidden=${tab !== 'glossary'}></nidra-glossary>` : nothing}
          ${this.visited.has('sources') && running ? html`<nidra-sources .client=${this.client} ?hidden=${tab !== 'sources'}></nidra-sources>` : nothing}
          ${this.visited.has('settings') && serviceUp ? html`<nidra-settings .client=${this.client} .contract=${this.contract} .graphId=${this.graphId} .restarting=${this.restarting} ?hidden=${tab !== 'settings' || !visible}></nidra-settings>` : nothing}
        </main>
      </div>`
  }
}

if (!customElements.get('nidra-app')) customElements.define('nidra-app', NidraApp)
