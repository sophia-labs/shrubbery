/** Settings, Services: one row for each program Sophia runs on this computer. Read only while it is on the page. */
import { LocaleController, localeSource, t } from '@shrubbery/nucleus'
import { SkinAware } from '@shrubbery/components'
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { serviceLine, serviceName, type SelfHostServices, type ServiceLogLine, type ServiceQuestion, type ServiceRow } from './self-host-services.js'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function stateWords(row: ServiceRow): string {
  switch (row.state) {
    case 'running': return t('services.running')
    case 'starting': return t('services.starting')
    case 'silent': return t('services.silent')
    case 'restarting': return t('services.restarting')
    case 'error': return t('services.error')
    case 'unavailable': return t('services.unavailable')
    case 'needs_owner': return t('services.needsOwner')
    case 'not_installed': return t('services.notInstalled')
    default: return t('services.stopped')
  }
}

@customElement('shrubbery-services')
export class ServicesView extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  @property({ attribute: false }) services: SelfHostServices | null = null
  @state() private busy: string | null = null
  @state() private question: ServiceQuestion | null = null
  @state() private chosen: ReadonlySet<string> = new Set()
  @state() private refused: { id: string; words: string } | null = null
  @state() private log: { id: string; lines: readonly ServiceLogLine[] | null; error: string } | null = null
  private release: (() => void)[] = []

  static styles = css`
    :host { display: block; color: var(--mn-color-text-primary, #111827); font: var(--mn-text-sm, 13px)/1.5 var(--mn-font-utility, system-ui, sans-serif); }
    p { margin: 0; }
    .quiet { color: var(--mn-color-text-secondary, #4b5563); }
    .lead { max-width: 62ch; padding-bottom: 16px; }
    ul { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--mn-color-border-subtle, #d1d5db); }
    .service { padding: 16px 0; border-bottom: 1px solid var(--mn-color-border-subtle, #d1d5db); }
    .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
    .about { min-width: 0; flex: 1; }
    h3 { display: inline; margin: 0; font: inherit; font-size: var(--mn-text-md, 15px); font-weight: 600; overflow-wrap: anywhere; }
    .state { margin-left: 10px; }
    .detail { max-width: 62ch; margin-top: 4px; overflow-wrap: anywhere; }
    .control { display: flex; flex: none; align-items: center; gap: 8px; }
    .toggle {
      position: relative; flex: none; width: 42px; height: 24px; padding: 0; cursor: pointer;
      border: 1px solid var(--mn-control-edge, var(--mn-color-border-subtle, #d1d5db)); border-radius: 999px;
      background: var(--mn-color-surface-sunken, #f3f4f6);
    }
    .toggle::after {
      position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 999px; content: '';
      background: var(--mn-color-surface-raised, #fff); box-shadow: 0 0 0 1px var(--mn-control-edge, var(--mn-color-border-subtle, #d1d5db));
      transition: transform var(--mn-transition-fast, 120ms ease);
    }
    .toggle[aria-checked='true'] { border-color: var(--mn-color-accent, #2563eb); background: var(--mn-color-accent, #2563eb); }
    .toggle[aria-checked='true']::after { transform: translateX(18px); }
    .toggle:disabled { cursor: default; opacity: 0.45; }
    :host(:is([data-skin='win98'], [data-skin='win98-dark'])) :is(.toggle, .toggle::after) { border-radius: 0; }
    .text {
      padding: 4px 0; cursor: pointer; border: 0; background: none; color: inherit; font: inherit;
      text-decoration: underline; text-decoration-color: var(--mn-color-border-strong, currentColor); text-underline-offset: 3px;
    }
    .text:hover:not(:disabled) { text-decoration-color: currentColor; }
    .text:disabled { cursor: default; opacity: 0.55; text-decoration: none; }
    :is(.toggle, .text, .log, input, .question):focus-visible { outline: 2px solid var(--mn-focus-ring-color, currentColor); outline-offset: 2px; }
    .more { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 6px; }
    .question { margin-top: 12px; padding: 12px 0 4px; border-top: 1px solid var(--mn-color-text-primary, #111827); }
    .question p { max-width: 62ch; }
    .question p + p { margin-top: 6px; }
    .question .strong { font-weight: 600; }
    fieldset { max-height: 240px; margin: 10px 0 0; padding: 0; overflow: auto; border: 0; }
    legend { padding: 0; }
    label { display: flex; align-items: baseline; gap: 8px; padding: 4px 2px; overflow-wrap: anywhere; }
    .refused { margin-top: 8px; color: var(--mn-color-danger, #b91c1c); overflow-wrap: anywhere; }
    .log {
      max-height: 320px; margin: 12px 0 0; padding: 12px 0 0; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
      border-top: 1px solid var(--mn-color-border-subtle, #d1d5db); font: var(--mn-text-xs, 12px)/1.55 var(--mn-font-mono, ui-monospace, monospace);
    }
    @media (prefers-reduced-motion: reduce) { .toggle::after { transition: none; } }
    @media (forced-colors: active) { .toggle[aria-checked='true'] { background: Highlight; } }
  `

  override connectedCallback(): void { super.connectedCallback(); this.follow() }
  override disconnectedCallback(): void { super.disconnectedCallback(); this.leave() }

  protected override updated(changed: PropertyValues): void {
    if (changed.has('services')) { this.leave(); this.follow() }
    if (changed.has('question') && this.question) this.renderRoot.querySelector<HTMLElement>('.question')?.focus()
  }

  private follow(): void {
    if (!this.services || !this.isConnected || this.release.length) return
    this.release = [this.services.subscribe(() => this.requestUpdate()), this.services.watch()]
    this.requestUpdate()
  }
  private leave(): void {
    for (const release of this.release) release()
    this.release = []
  }

  private async act(id: string, change: (services: SelfHostServices) => Promise<ServiceQuestion | null>): Promise<void> {
    if (!this.services || this.busy) return
    const asked = this.question
    this.busy = id
    this.refused = null
    try {
      this.question = await change(this.services)
      this.chosen = new Set()
    } catch (error) {
      this.question = null
      this.refused = { id, words: words(error) }
    } finally {
      this.busy = null
    }
    if (asked && !this.question) await this.backToSwitch(id)
  }

  private async backToSwitch(id: string): Promise<void> {
    await this.updateComplete
    this.renderRoot.querySelector<HTMLElement>(`#switch-${id}`)?.focus()
  }

  private async cancel(id: string): Promise<void> {
    this.question = null
    this.chosen = new Set()
    await this.backToSwitch(id)
  }

  private async readLog(id: string): Promise<void> {
    if (!this.services) return
    this.log = { id, lines: this.log?.id === id ? this.log.lines : null, error: '' }
    const [lines, error] = await this.services.log(id).then(read => [read, ''] as const, reason => [null, words(reason)] as const)
    if (this.log?.id === id) this.log = { id, lines, error }
  }

  private renderQuestion(question: ServiceQuestion): TemplateResult {
    const name = serviceName(question.id)
    const waiting = this.busy !== null
    const keys = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      void this.cancel(question.id)
    }
    if (question.kind === 'withdraw') {
      return html`<div class="question" role="group" tabindex="-1" aria-labelledby="ask" @keydown=${keys}>
        <p id="ask" class="strong">${t('Turn {name} off?', { name })}</p>
        <p>${t('Turning this off also withdraws its permission to use: {graphs}.', { graphs: question.graphs.join(', ') })}</p>
        <p class="quiet">${t('If you turn it on again, Sophia asks you for the permission again.')}</p>
        <div class="more">
          <button type="button" class="text" ?disabled=${waiting} @click=${() => this.act(question.id, services => services.turnOff(question.id, question.graphs))}>${t('Turn off and withdraw')}</button>
          <button type="button" class="text" ?disabled=${waiting} @click=${() => this.cancel(question.id)}>${t('Leave it on')}</button>
        </div>
      </div>`
    }
    return html`<div class="question" role="group" tabindex="-1" aria-labelledby="ask" @keydown=${keys}>
      <p id="ask" class="strong">${t('Which graphs may {name} use?', { name })}</p>
      <p>${question.grant === 'compute'
        ? t('With this permission it files the records of its runs, and works only in the graphs you choose.')
        : t('It asks for the permission “{grant}”. With it, it works only in the graphs you choose.', { grant: question.grant })}</p>
      ${question.graphs.length ? html`<fieldset>
        <legend class="quiet">${t('Graphs')}</legend>
        ${question.graphs.map(graph => html`<label><input type="checkbox" .checked=${this.chosen.has(graph.id)} ?disabled=${waiting}
          @change=${(event: Event) => {
            const next = new Set(this.chosen)
            if ((event.target as HTMLInputElement).checked) next.add(graph.id)
            else next.delete(graph.id)
            this.chosen = next
          }}><span>${graph.title}${graph.title === graph.id ? nothing : html` <span class="quiet">${graph.id}</span>`}</span></label>`)}
      </fieldset>` : html`<p class="quiet">${t('There is no graph here yet.')}</p>`}
      <p class="quiet" id="without">${t('Without it, it reads and writes documents in every graph, as a member does.')}</p>
      <div class="more">
        <button type="button" class="text" ?disabled=${waiting || this.chosen.size === 0} aria-describedby=${this.chosen.size ? nothing : 'choose'}
          @click=${() => this.act(question.id, services => services.turnOn(question.id, [...this.chosen]))}>${t('Turn on with these graphs')}</button>
        <button type="button" class="text" ?disabled=${waiting} aria-describedby="without"
          @click=${() => this.act(question.id, services => services.turnOn(question.id, []))}>${t('Turn on without the permission')}</button>
        <button type="button" class="text" ?disabled=${waiting} @click=${() => this.cancel(question.id)}>${t('Leave it off')}</button>
      </div>
      ${this.chosen.size || !question.graphs.length ? nothing : html`<p class="quiet" id="choose">${t('Choose at least one graph to give the permission.')}</p>`}
    </div>`
  }

  private renderLog(row: ServiceRow): TemplateResult | typeof nothing {
    const log = this.log
    if (log?.id !== row.id) return nothing
    if (log.error) return html`<p class="refused" role="alert">${log.error}</p>`
    if (!log.lines) return html`<p class="detail quiet" role="status">${t('Reading the log…')}</p>`
    if (!log.lines.length) return html`<p class="detail quiet" id="log-${row.id}">${t('It has written nothing since it last started.')}</p>`
    const time = (at: number | null): string => (at === null ? '' : `${new Date(at).toLocaleTimeString(localeSource.get())}  `)
    return html`<pre class="log" id="log-${row.id}" tabindex="0" role="region" aria-label=${t('Log of {name}', { name: serviceName(row.id) })}>${log.lines.map(line => `${time(line.at)}${line.line}`).join('\n')}</pre>`
  }

  private renderRow(row: ServiceRow, owner: boolean, logs: boolean): TemplateResult {
    const installed = row.state !== 'not_installed'
    const busy = this.busy === row.id
    const open = this.log?.id === row.id
    const idle = row.state === 'stopped' || row.state === 'error' || row.state === 'unavailable' || row.state === 'needs_owner'
    return html`<li class="service" data-service=${row.id} data-state=${row.state}>
      <div class="head">
        <div class="about">
          <h3 id="name-${row.id}">${serviceName(row.id)}</h3><span class="state quiet" id="state-${row.id}">${stateWords(row)}</span>
          <p class="quiet">${serviceLine(row.id)}</p>
          ${row.detail && installed ? html`<p class="detail">${row.detail}</p>` : nothing}
          ${row.state === 'running' && row.on === false ? html`<p class="detail">${t('It runs now, but does not start with Sophia.')}</p>` : nothing}
        </div>
        ${installed ? html`<div class="control">
          <span class="quiet" aria-hidden="true">${row.on ? t('services.on') : t('services.off')}</span>
          <button type="button" class="toggle" role="switch" id="switch-${row.id}" aria-checked=${row.on ? 'true' : 'false'}
            aria-labelledby="name-${row.id}" aria-describedby=${owner ? `state-${row.id}` : 'why'} aria-busy=${busy ? 'true' : 'false'}
            ?disabled=${!owner || this.busy !== null}
            @click=${() => this.act(row.id, services => (row.on ? services.turnOff(row.id) : services.turnOn(row.id)))}></button>
        </div>` : nothing}
      </div>
      ${installed && (logs || (owner && row.on && idle)) ? html`<div class="more">
        ${owner && row.on && idle ? html`<button type="button" class="text" ?disabled=${this.busy !== null}
          aria-label=${t('Start {name} again', { name: serviceName(row.id) })} @click=${() => this.act(row.id, services => services.startAgain(row.id).then(() => null))}>${t('Start again')}</button>` : nothing}
        ${logs ? html`<button type="button" class="text" aria-expanded=${open ? 'true' : 'false'}
          aria-label=${open ? t('Hide the log of {name}', { name: serviceName(row.id) }) : t('Show the log of {name}', { name: serviceName(row.id) })}
          @click=${() => { if (open) this.log = null; else void this.readLog(row.id) }}>${open ? t('Hide log') : t('Show log')}</button>` : nothing}
        ${open ? html`<button type="button" class="text" @click=${() => this.readLog(row.id)}>${t('Read it again')}</button>` : nothing}
      </div>` : nothing}
      <div role="status">${busy ? html`<p class="detail quiet">${t('Sophia is changing it…')}</p>` : nothing}</div>
      ${this.refused?.id === row.id ? html`<p class="refused" role="alert">${this.refused.words}</p>` : nothing}
      ${this.question?.id === row.id ? this.renderQuestion(this.question) : nothing}
      ${this.renderLog(row)}
    </li>`
  }

  protected override render(): TemplateResult {
    const snapshot = this.services?.current()
    const error = this.services?.error()
    const owner = snapshot?.control === 'owner'
    return html`<div>
      <div class="lead">
        ${!snapshot || owner
          ? html`<p class="quiet">${t('On means now, and every time Sophia starts.')}</p>`
          : html`<p id="why">${snapshot.control === 'not_here'
              ? t('This Sophia does not let services be turned on or off from here.')
              : t('Only the owner of this Sophia can turn services on or off.')}</p>`}
      </div>
      ${error ? html`<p class="refused" role="alert">${error}</p>` : nothing}
      ${snapshot
        ? html`<ul aria-label=${t('Services')}>${snapshot.rows.map(row => this.renderRow(row, owner, snapshot.logs))}</ul>`
        : error ? nothing : html`<p class="quiet" role="status">${t('Asking Sophia what is running…')}</p>`}
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap { 'shrubbery-services': ServicesView }
}
