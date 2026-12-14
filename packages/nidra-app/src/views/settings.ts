/**
 * Settings: who Nidra is and what it runs on. Nidra is a being of Sophia Compute: its name, its face, its id, the graph
 * it lives in and its own memory there; its routing (provider, model, budget) and the key the routing needs. Nothing
 * here is a field to fill: the routing is Compute's, and the key is set with gardend's command (never through a page).
 */
import { agentsFromRows, agentsQuery, beingFaceMark, knownBeingFace, type ChoreoAgent } from '@shrubbery/components'
import { agentMark } from '@shrubbery/nucleus/kinds'
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { ComputeNidra, NidraClient, SettingsView } from '../api.js'
import type { NidraContract } from '../shell.js'
import { nidraMark } from '../mark.js'
import { engineWords, routingWords } from '../settings.js'
import { loading, problem, when } from '../ui.js'

export class NidraSettings extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ type: Boolean }) restarting = false
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) graphId = 'nidra'

  @state() private compute: ComputeNidra | null | undefined = undefined
  @state() private settings: SettingsView | null = null
  @state() private error: string | null = null
  /** The beings this graph knows (agt:Agent), as Compute's directory reads them. */
  @state() private cast: ChoreoAgent[] | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
  }

  private async load(): Promise<void> {
    this.error = null
    const [compute, settings] = await Promise.allSettled([this.client.computeNidra(), this.client.settings()])
    this.compute = compute.status === 'fulfilled' ? compute.value : null
    this.settings = settings.status === 'fulfilled' ? settings.value : null
    if (compute.status === 'rejected' && settings.status === 'rejected') this.error = `Neither Compute nor Nidra's service answered: ${(compute.reason as Error).message}`
    void this.loadCast()
  }

  private async loadCast(): Promise<void> {
    const rest = this.contract?.rest
    if (!rest) return
    try {
      const envelope = (await rest.query(this.graphId, agentsQuery(50, 0))) as { rows?: Record<string, string>[] }
      this.cast = agentsFromRows(envelope.rows ?? [], [])
    } catch {
      this.cast = []
    }
  }

  /**
   * The graph's cast: every being it names (agt:Agent), each with its own face when it has one (Nidra's crescent) or
   * its botanical mark. Compute's own directory (/choreograph) reads the same; a self-host's shell keeps that route
   * closed, so the cast is drawn here too.
   */
  private renderCast() {
    if (!this.cast?.length) return nothing
    const nidra = this.compute?.being?.agentId
    return html`
      <h3>The cast of <code>${this.graphId}</code></h3>
      <ul class="nidra-cast">
        ${this.cast.map(agent => {
          const mark = agentMark(agent.agentId)
          return html`<li class="nidra-cast-card" data-being=${agent.agentId} aria-current=${agent.agentId === nidra ? 'true' : 'false'}>
            <span class="nidra-cast-face" style=${`--being-color:${mark.color}`} aria-hidden="true">${knownBeingFace(agent.face) ? beingFaceMark(agent.face, 26) : (agent.label ?? agent.agentId).slice(0, 1).toUpperCase()}</span>
            <span class="nidra-cast-body"><strong>${agent.label ?? agent.agentId}</strong><small><code>${agent.agentId}</code></small>
              ${agent.agentId === nidra ? html`<small class="nidra-quiet">Sophia Compute’s being for this graph · ${this.compute?.routing.model}</small>` : nothing}</span>
          </li>`
        })}
      </ul>`
  }

  render() {
    if (this.compute === undefined) return loading('Asking Sophia Compute about Nidra…')
    const being = this.compute?.being ?? this.settings?.being ?? null
    const words = routingWords(this.compute, this.settings)
    return html`
      <section class="nidra-card nidra-settings">
        <h2>Nidra, a being of Sophia Compute</h2>
        ${problem(this.error)}
        <div class="nidra-being-card">
          <span class="nidra-being-face" aria-hidden="true">${nidraMark(40)}</span>
          <dl class="nidra-facts">
            <div><dt>Name</dt><dd>${being?.label ?? 'Nidra'}</dd></div>
            <div><dt>Agent id</dt><dd><code>${being?.agentId ?? 'not yet known'}</code></dd></div>
            <div><dt>Lives in</dt><dd>graph <code>${being?.home ?? 'nidra'}</code>${being ? html`, registered as <code>${being.registeredName}</code>` : nothing}</dd></div>
            <div><dt>Its memory</dt><dd>${being ? html`its own witness graphs in <code>${being.home}</code>: memory, Song and valuations (<code>…:agent:${being.agentId}</code>)` : '—'}</dd></div>
            <div><dt>Its tools</dt><dd>${being ? being.tools.map(tool => html`<code class="nidra-tool">${tool}</code> `) : '—'}</dd></div>
          </dl>
        </div>
        ${this.renderCast()}
        <h3>How Compute routes it</h3>
        <p>${words.line}</p>
        <p class=${words.fix ? 'nidra-problem' : 'nidra-quiet'}>${words.fix ? html`<span aria-hidden="true">✕</span> ` : nothing}${words.key}</p>
        ${words.fix
          ? html`<p class="nidra-quiet">Set it once for this Sophia (paste the key when asked; Compute and the engine both read it):</p>
              <mn-code-block .code=${words.fix} prompt language="sh"></mn-code-block>`
          : nothing}
        <h3>The engine</h3>
        <p class="nidra-quiet">${engineWords(this.settings)}${this.settings?.routing.checkedAt ? html` Asked ${when(this.settings.routing.checkedAt)}.` : nothing}</p>
        <p class="nidra-quiet nidra-small">The model settings Nidra had in round 1 are retired: Nidra’s model is the being’s, and Compute holds its routing.</p>
      </section>`
  }
}

if (!customElements.get('nidra-settings')) customElements.define('nidra-settings', NidraSettings)
