/**
 * gv-agent-card: the profile card an agent's chip opens (hover or tap). Its face, name and mode, its
 * bio in its own words, what it is for in the owner's, and when it was last about. "Open profile"
 * asks the host for the full page (`gv-profile-open`); Escape or "Close" asks to close it
 * (`gv-card-close`).
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import { formatAgo } from './model/format.js'
import type { GvAgentProfile } from './model/profile.js'
import type { GvAgent, GvMode } from './model/types.js'
import './gv-agent-mark.js'
import './gv-agent-chip.js'

export interface GvProfileOpenDetail { readonly agentUri: string }

@customElement('gv-agent-card')
export class GvAgentCard extends SkinAware(LitElement) {
  @property({ attribute: false }) agent: GvAgent | null = null
  @property({ attribute: false }) profile: GvAgentProfile | null = null
  @property({ attribute: false }) mode: GvMode | null = null
  /** "Now", for "last active 4 min ago". */
  @property({ type: Number }) now = 0

  static styles = [baseStyles, css`
    :host { display: block; width: min(340px, calc(100vw - 24px)); }
    .card {
      display: grid; gap: 10px; padding: 14px;
      border-radius: var(--mn-radius-xl, 14px);
      border: 1px solid var(--mn-color-border-default, #cfd6d1);
      background: var(--mn-color-surface-overlay, var(--mn-color-surface-raised, #fff));
      box-shadow: var(--mn-shadow-popover, 0 8px 24px rgb(0 0 0 / 0.12));
    }
    .head { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; align-items: center; }
    h3 { font: 650 var(--mn-text-lg, 18px) / 1.2 var(--mn-font-display, Georgia, serif); }
    .sub { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 4px; }
    blockquote { margin: 0; padding: 8px 10px; border-left: 3px solid var(--mn-color-border-accent, #9cc4ae); background: var(--mn-color-surface-subtle, #f5f7f6); border-radius: 0 var(--mn-radius-sm, 6px) var(--mn-radius-sm, 6px) 0; font: italic var(--mn-text-sm, 13px) / 1.5 var(--mn-font-prose, var(--mn-font-chrome, system-ui)); white-space: pre-line; }
    .who { display: block; margin-top: 4px; font: normal var(--mn-text-2xs, 10px) / 1.3 var(--mn-font-utility, system-ui); letter-spacing: 0.04em; text-transform: uppercase; color: var(--mn-color-text-tertiary, #6b746e); }
    .purpose { font-size: var(--mn-text-sm, 13px); }
    .foot { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
  `]

  private emit(name: string): void {
    if (!this.agent) return
    this.dispatchEvent(new CustomEvent(name, { detail: { agentUri: this.agent.agentUri }, bubbles: true, composed: true }))
  }

  render(): TemplateResult {
    const agent = this.agent
    if (!agent) return html``
    const p = this.profile
    const a = p?.activity
    return html`<section class="card" role="dialog" aria-label=${`${agent.displayName}: profile card`} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Escape') this.emit('gv-card-close') }}>
      <div class="head">
        <gv-agent-mark .agent=${agent} mode-iri=${this.mode?.iri ?? ''} size="lg"></gv-agent-mark>
        <div><h3>${agent.displayName}</h3>
          <div class="sub">${this.mode ? html`<gv-mode-pill .mode=${this.mode}></gv-mode-pill>` : nothing}${agent.house ? html`<span class="tag">house</span>` : nothing}</div></div>
      </div>
      ${p?.bio ? html`<blockquote>${p.bio.text}<span class="who">in its own words</span></blockquote>` : html`<p class="quiet">It has not written about itself yet.</p>`}
      ${p?.purpose ? html`<p class="purpose"><span class="eyebrow">For</span><br />${p.purpose.text}</p>` : nothing}
      <div class="foot">
        <span class="quiet">${a ? `${a.lastActiveMs ? `Last active ${formatAgo(a.lastActiveMs, this.now || Date.now())}` : 'Not active yet'} · ${a.threads} ${a.threads === 1 ? 'thread' : 'threads'}` : ''}</span>
        <span><button type="button" @click=${() => this.emit('gv-card-close')}>Close</button>
        <button class="primary" type="button" @click=${() => this.emit('gv-profile-open')}>Open profile</button></span>
      </div>
    </section>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-agent-card': GvAgentCard } }
