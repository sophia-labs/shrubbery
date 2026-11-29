/**
 * gv-mode-pill and gv-agent-chip: the small pieces that name an agent wherever it appears.
 *
 * gv-mode-pill: a mode's name and its ceiling (reads / writes), with the approval gates counted.
 * gv-agent-chip: the agent's face, name and mode, for messages, the mention picker and headers. When
 * `interactive`, it is a button that asks the host to open the agent's profile card
 * (`gv-agent-open`).
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import type { GvAgent, GvMode } from './model/types.js'
import type { GvMarkSize } from './gv-agent-mark.js'
import './gv-agent-mark.js'

export interface GvAgentOpenDetail {
  readonly agentUri: string
  /** The chip that asked, so a popover can anchor to it. */
  readonly anchor: HTMLElement
}

@customElement('gv-mode-pill')
export class GvModePill extends SkinAware(LitElement) {
  @property({ attribute: false }) mode: GvMode | null = null

  static styles = [baseStyles, css`
    :host { display: inline-flex; min-width: 0; }
    .pill {
      display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%;
      padding: 1px 8px 1px 6px;
      border-radius: var(--mn-radius-full, 999px);
      border: 1px solid var(--mn-color-border-subtle, #dfe5e1);
      background: var(--mn-color-surface-subtle, #f5f7f6);
      color: var(--mn-color-text-secondary, #56615a);
      font: 600 var(--mn-text-xs, 12px) / 1.5 var(--mn-font-chrome, system-ui, sans-serif);
      white-space: nowrap;
    }
    .pill[data-access='write'] {
      border-color: var(--mn-color-warning-border, #e8cf95);
      background: var(--mn-color-warning-surface, #fff7e3);
      color: var(--mn-color-text-warning, #7a5412);
    }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
    .name { overflow: hidden; text-overflow: ellipsis; }
    .ceiling { font-weight: 500; opacity: 0.85; }
  `]

  render(): TemplateResult | typeof nothing {
    const mode = this.mode
    if (!mode) return html`<span class="pill" title="This agent declares no mode">No mode</span>`
    const gates = mode.requiresApproval.length
    const title = `${mode.label}: ${mode.access === 'write' ? 'may read and change' : 'may only read'}; ${mode.allowsTools.length} tools${gates ? `, ${gates} ask a person first` : ''}`
    return html`<span class="pill" data-access=${mode.access} title=${title}>
      <span class="dot" aria-hidden="true"></span><span class="name">${mode.label}</span>
      <span class="ceiling">· ${mode.access === 'write' ? 'writes' : 'reads'}</span>
      <span class="visually-hidden">. ${title}</span>
    </span>`
  }
}

@customElement('gv-agent-chip')
export class GvAgentChip extends SkinAware(LitElement) {
  @property({ attribute: false }) agent: GvAgent | null = null
  @property({ attribute: false }) mode: GvMode | null = null
  @property({ type: String }) size: GvMarkSize = 'sm'
  @property({ type: Boolean }) interactive = false
  /** Hide the mode even when one is given (a mention picker row shows it apart). */
  @property({ type: Boolean, attribute: 'hide-mode' }) hideMode = false
  /** Name only, no face (beside a message that already shows the face). */
  @property({ type: Boolean, attribute: 'no-mark' }) noMark = false

  static styles = [baseStyles, css`
    :host { display: inline-flex; min-width: 0; max-width: 100%; vertical-align: middle; }
    .chip { display: inline-flex; align-items: center; gap: 7px; min-width: 0; max-width: 100%; }
    button.chip {
      min-height: 0; padding: 1px 4px; margin: 0;
      border: 1px solid transparent; border-radius: var(--mn-radius-md, 8px); background: none; text-align: left;
    }
    button.chip:hover { background: var(--mn-color-surface-hover, #f1f4f2); }
    .name { font-weight: 650; color: var(--mn-color-text-title, var(--mn-color-text-primary, #1c2420)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .house { margin-left: 2px; }
  `]

  private open(event: Event): void {
    if (!this.agent) return
    this.dispatchEvent(new CustomEvent<GvAgentOpenDetail>('gv-agent-open', {
      detail: { agentUri: this.agent.agentUri, anchor: event.currentTarget as HTMLElement },
      bubbles: true, composed: true,
    }))
  }

  render(): TemplateResult {
    const agent = this.agent
    const body = html`${this.noMark ? nothing : html`<gv-agent-mark .agent=${agent} mode-iri=${this.mode?.iri ?? ''} size=${this.size}></gv-agent-mark>`}
      <span class="name">${agent?.displayName ?? 'Unknown agent'}</span>
      ${agent?.house ? html`<span class="tag house" title="The agent the first run put in this room">house</span>` : nothing}
      ${this.mode && !this.hideMode ? html`<gv-mode-pill .mode=${this.mode}></gv-mode-pill>` : nothing}`
    return this.interactive
      ? html`<button class="chip" type="button" aria-haspopup="dialog" aria-label=${`${agent?.displayName ?? 'Agent'}: open profile`} @click=${this.open}>${body}</button>`
      : html`<span class="chip">${body}</span>`
  }
}

declare global {
  interface HTMLElementTagNameMap { 'gv-mode-pill': GvModePill; 'gv-agent-chip': GvAgentChip }
}
