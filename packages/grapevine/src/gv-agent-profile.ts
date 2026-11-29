/**
 * gv-agent-profile: an agent's full profile page. It extends the technical dossier
 * (`choreo-agent-profile`, shown in full at the end) with what chat gives a reason for: the face the
 * agent made of itself and its mark, a bio in its own words beside the owner's charter (two voices,
 * shown as two), its modes with their image variants, its own conduct rules against the home's, what
 * it may and may not do, and when it was last about.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { agentMark } from '@shrubbery/nucleus/kinds'
import '@shrubbery/components/choreo-agent-profile'
import type { ChoreoAgent, ChoreoMode, ChoreoToolDescriptor } from '@shrubbery/components/choreo-modes-model'
import { baseStyles } from './styles.js'
import { formatAgo, formatWhen, type GvClock } from './model/format.js'
import { conductRows, permissionsOf, toolWords, type GvAgentProfile, type GvWords } from './model/profile.js'
import type { GvAgent, GvMode } from './model/types.js'
import './gv-agent-mark.js'
import './gv-agent-chip.js'

/** The dossier's shapes, from the chat surface's: the same agent, read the way Choreograph reads it. */
export function dossierAgent(agent: GvAgent, profile: GvAgentProfile | null): ChoreoAgent {
  return {
    iri: agent.agentUri, agentId: agent.agentId, label: agent.displayName,
    defaultMode: agent.defaultModeIri, mayUseModes: agent.modeIris,
    dossier: { sourceLabel: 'Grapevine fixture', role: profile?.purpose ? 'Chat agent' : undefined, summary: profile?.purpose?.text },
  }
}

export function dossierModes(modes: readonly GvMode[]): ChoreoMode[] {
  return modes.map(m => ({ iri: m.iri, slug: m.iri.split(':').at(-1) ?? m.iri, label: m.label, access: m.access, allowsTools: m.allowsTools, graphScopes: [], requiresApproval: m.requiresApproval, imageTransform: null }))
}

@customElement('gv-agent-profile')
export class GvAgentProfilePage extends SkinAware(LitElement) {
  @property({ attribute: false }) agent: GvAgent | null = null
  @property({ attribute: false }) profile: GvAgentProfile | null = null
  /** Every mode in the graph; the page shows those the agent may use. */
  @property({ attribute: false }) modes: readonly GvMode[] = []
  /** The live tool catalogue, for the dossier. */
  @property({ attribute: false }) catalogue: readonly ChoreoToolDescriptor[] = []
  @property({ type: String, attribute: 'graph-id' }) graphId = ''
  @property({ type: Number }) now = 0
  @property({ attribute: false }) clock: GvClock = {}

  static styles = [baseStyles, css`
    :host { display: block; container-type: inline-size; }
    .page { display: grid; gap: 28px; max-width: 980px; margin: 0 auto; padding: 24px 20px 40px; }
    .hero { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 20px; align-items: center; }
    h1 { font: 650 clamp(28px, 4vw, 40px) / 1.1 var(--mn-font-display, Georgia, serif); letter-spacing: -0.02em; color: var(--mn-color-text-title, var(--mn-color-text-primary, #1c2420)); }
    .sub { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
    .faces { display: flex; gap: 10px; align-items: center; margin-top: 12px; font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-tertiary, #6b746e); }
    figcaption { max-width: 52ch; }
    h2 { font: 650 var(--mn-text-lg, 18px) / 1.25 var(--mn-font-display, Georgia, serif); margin-bottom: 10px; }
    .voices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .voice { padding: 14px 16px; border-radius: var(--mn-radius-lg, 10px); border: 1px solid var(--mn-color-border-subtle, #dfe5e1); display: grid; gap: 8px; align-content: start; }
    .voice.agent { background: color-mix(in srgb, var(--agent-color) 8%, var(--mn-color-surface-raised, #fff)); border-color: color-mix(in srgb, var(--agent-color) 30%, transparent); }
    .voice.owner { background: var(--mn-color-surface-raised, #fff); }
    .voice .said { font: var(--mn-text-md, 15px) / 1.6 var(--mn-font-prose, var(--mn-font-chrome, system-ui)); white-space: pre-line; }
    .voice.agent .said { font-style: italic; }
    .by { display: flex; gap: 8px; align-items: center; }
    .modes { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; }
    .mode { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; align-items: start; padding: 12px; border-radius: var(--mn-radius-lg, 10px); border: 1px solid var(--mn-color-border-subtle, #dfe5e1); background: var(--mn-color-surface-raised, #fff); }
    .mode[data-default='true'] { border-color: var(--mn-color-border-accent, #9cc4ae); }
    .mode p { font-size: var(--mn-text-xs, 12px); }
    .rules { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .rules ul { display: grid; gap: 4px; }
    .rules li::before { content: '· '; color: var(--mn-color-text-tertiary, #6b746e); }
    table { width: 100%; border-collapse: collapse; font-size: var(--mn-text-sm, 13px); }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--mn-color-border-subtle, #dfe5e1); vertical-align: top; }
    th { font-weight: 600; color: var(--mn-color-text-secondary, #56615a); font-size: var(--mn-text-xs, 12px); }
    td.num { font-variant-numeric: tabular-nums; }
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .stat { padding: 10px 12px; border-radius: var(--mn-radius-md, 8px); background: var(--mn-color-surface-subtle, #f5f7f6); }
    .stat strong { display: block; font: 650 var(--mn-text-lg, 18px) / 1.2 var(--mn-font-display, Georgia, serif); }
    .dossier { padding: 16px; border-radius: var(--mn-radius-lg, 10px); border: 1px dashed var(--mn-color-border-strong, #b7c1ba); }
    .note { font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-tertiary, #6b746e); margin-top: 8px; }
    @container (max-width: 620px) {
      .page { padding: 16px 14px 32px; gap: 22px; }
      .hero { grid-template-columns: minmax(0, 1fr); }
      .voices, .rules, .stats { grid-template-columns: minmax(0, 1fr); }
      .table-wrap { overflow-x: auto; }
    }
  `]

  private voice(kind: 'agent' | 'owner', title: string, words: GvWords | undefined, empty: string, extra?: TemplateResult): TemplateResult {
    const agent = this.agent!
    return html`<section class="voice ${kind}" aria-label=${title}>
      <div class="by">${kind === 'agent'
        ? html`<gv-agent-mark .agent=${agent} size="xs"></gv-agent-mark><span class="eyebrow">${title}</span>`
        : html`<span class="eyebrow">${title}</span>`}</div>
      ${words ? html`<p class="said">${words.text}</p>` : html`<p class="quiet">${empty}</p>`}
      ${extra ?? nothing}
      ${words ? html`<p class="quiet">${kind === 'agent' ? `Written by ${agent.displayName}` : 'Written by the owner'}, ${formatWhen(words.writtenAtMs, this.clock)}</p>` : nothing}
    </section>`
  }

  render(): TemplateResult {
    const agent = this.agent
    if (!agent) return html`<p class="muted" style="padding:20px">Choose an agent to see its profile.</p>`
    const p = this.profile
    const myModes = agent.modeIris.map(iri => this.modes.find(m => m.iri === iri)).filter((m): m is GvMode => !!m)
    const defaultMode = myModes.find(m => m.iri === agent.defaultModeIri) ?? null
    const perms = permissionsOf(myModes)
    const rows = conductRows(p?.conduct)
    const image = agent.selfImage
    const now = this.now || Date.now()
    return html`<article class="page" aria-label=${`Profile: ${agent.displayName}`} style=${`--agent-color:${agentMark(agent.agentId).color}`}>
      <header class="hero">
        <gv-agent-mark .agent=${agent} mode-iri=${defaultMode?.iri ?? ''} size="xl"></gv-agent-mark>
        <div>
          <span class="eyebrow">Agent${agent.house ? ' · the house agent' : ''}</span>
          <h1>${agent.displayName}</h1>
          <div class="sub">${defaultMode ? html`<gv-mode-pill .mode=${defaultMode}></gv-mode-pill>` : nothing}<code>${agent.userId}</code></div>
          <figure class="faces">
            ${image ? html`<gv-agent-mark .agent=${agent} size="sm" generated-only></gv-agent-mark>
              <figcaption>Drawn by ${agent.displayName} itself (${image.generator}, ${formatWhen(image.generatedAtMs, this.clock)}): “${image.prompt}” Beside it, the mark every agent is given.</figcaption>`
              : html`<figcaption>${agent.displayName} has not drawn itself yet; this is the mark every agent is given, from its identity.</figcaption>`}
          </figure>
        </div>
      </header>

      <section aria-label="Two voices">
        <h2>Who it is</h2>
        <div class="voices">
          ${this.voice('agent', 'In its own words', p?.bio, 'It has not written about itself yet.')}
          ${this.voice('owner', 'What the owner set it up for', p?.purpose, 'The owner has not written a charter yet.',
            p?.voice ? html`<p><span class="eyebrow">How it speaks</span><br />${p.voice.text}</p>` : undefined)}
        </div>
        <p class="note">Two voices, kept apart: the agent writes about itself, as it draws itself; the owner writes what it is for. Neither edits the other’s words.</p>
      </section>

      <section aria-label="Modes">
        <h2>Modes</h2>
        <div class="modes">${myModes.map(mode => html`<div class="mode" data-default=${String(mode.iri === agent.defaultModeIri)}>
          <gv-agent-mark .agent=${agent} mode-iri=${mode.iri} size="md"></gv-agent-mark>
          <div><gv-mode-pill .mode=${mode}></gv-mode-pill>
            <p class="muted">${mode.allowsTools.length} tools${mode.requiresApproval.length ? `, ${mode.requiresApproval.length} ask a person first` : ''}${mode.iri === agent.defaultModeIri ? ' · its default' : ''}</p>
            <p class="quiet">${agent.selfImageByMode?.[mode.iri] ? 'Its own picture for this mode.' : 'Same face in this mode.'}</p></div>
        </div>`)}</div>
      </section>

      <section aria-label="What it may do" class="rules">
        <div><h2>It may</h2><ul>
          ${perms.may.map(t => html`<li>${toolWords(t)}</li>`)}
          ${perms.asks.map(t => html`<li>${toolWords(t)}, <strong>after a person approves</strong></li>`)}
        </ul></div>
        <div><h2>It may not</h2><ul>
          ${perms.writes ? nothing : html`<li>change anything in the graph</li>`}
          <li>use a tool its mode does not name</li>
          <li>answer itself, or a notice from Grapevine</li>
          <li>get another agent to do more than Grapevine itself may</li>
          <li>mention the whole room</li>
        </ul>
        <p class="note">A mode limits what a session may see; this computer’s grant to Grapevine may narrow it further.</p></div>
      </section>

      <section aria-label="Its conduct">
        <h2>Its own conduct</h2>
        <div class="table-wrap"><table>
          <thead><tr><th scope="col">Rule</th><th scope="col">Its own</th><th scope="col">This home</th></tr></thead>
          <tbody>${rows.map(r => html`<tr><td>${r.label}</td><td class="num">${r.own ?? html`<span class="quiet">not set</span>`} ${r.stricter ? html`<span class="tag accent">stricter</span>` : nothing}</td><td class="num">${r.home}</td></tr>`)}</tbody>
        </table></div>
        <p class="note">In a thread the strictest of the home’s, the room’s and the agent’s rules wins, so an agent’s own rules can only narrow.</p>
      </section>

      <section aria-label="Activity">
        <h2>Lately</h2>
        <div class="stats">
          <div class="stat"><strong>${p?.activity?.lastActiveMs ? formatAgo(p.activity.lastActiveMs, now) : 'never'}</strong><span class="quiet">last active</span></div>
          <div class="stat"><strong>${p?.activity?.threads ?? 0}</strong><span class="quiet">threads</span></div>
          <div class="stat"><strong>${p?.activity?.turns ?? 0}</strong><span class="quiet">turns</span></div>
        </div>
        <p class="note">Counted from the run records, which are kept only with your consent: who answered, when, with which model, how many turns; never the words again.</p>
      </section>

      <section aria-label="Technical dossier">
        <h2>Technical dossier</h2>
        <div class="dossier"><choreo-agent-profile .agent=${dossierAgent(agent, p)} .modes=${dossierModes(this.modes)} .catalogue=${this.catalogue} .graphId=${this.graphId}></choreo-agent-profile></div>
      </section>
    </article>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-agent-profile': GvAgentProfilePage } }
