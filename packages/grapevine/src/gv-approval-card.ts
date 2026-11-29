/**
 * gv-approval-card: a tool call that waits for a person. The agent's mode names the tool in
 * `agt:requiresApproval`; the call pauses until the thread's driver approves or declines it
 * (`gv-approval`). Anyone else sees who it waits for.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import { agentByUri, personName } from './model/directory.js'
import { formatClock, type GvClock } from './model/format.js'
import type { GvApprovalRequest, GvDirectory, GvMode, GvUserId } from './model/types.js'
import './gv-agent-chip.js'

export interface GvApprovalDetail {
  readonly requestId: string
  readonly sessionId: string
  readonly decision: 'approve' | 'deny'
}

@customElement('gv-approval-card')
export class GvApprovalCard extends SkinAware(LitElement) {
  @property({ attribute: false }) request: GvApprovalRequest | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  @property({ attribute: false }) mode: GvMode | null = null
  @property({ type: String }) me: GvUserId = ''
  @property({ attribute: false }) clock: GvClock = {}

  static styles = [baseStyles, css`
    :host { display: block; }
    .card {
      display: grid; gap: 8px; padding: 12px;
      border-radius: var(--mn-radius-lg, 10px);
      border: 1px solid var(--mn-color-info-border, #a9c4e6);
      background: var(--mn-color-info-surface, #eef4fc);
    }
    .card[data-state='approved'] { border-color: var(--mn-color-success-border, #a5d3b6); background: var(--mn-color-success-surface, #eef8f1); }
    .card[data-state='denied'] { border-color: var(--mn-color-border-subtle, #dfe5e1); background: var(--mn-color-surface-subtle, #f5f7f6); }
    .head { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
    .ask { font-weight: 600; }
    .what { padding: 8px 10px; border-radius: var(--mn-radius-sm, 6px); background: var(--mn-color-surface-raised, #fff); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .time { margin-left: auto; color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); }
  `]

  private answer(decision: 'approve' | 'deny'): void {
    const r = this.request
    if (!r) return
    this.dispatchEvent(new CustomEvent<GvApprovalDetail>('gv-approval', { detail: { requestId: r.requestId, sessionId: r.sessionId, decision }, bubbles: true, composed: true }))
  }

  render(): TemplateResult {
    const r = this.request
    const dir = this.directory
    if (!r || !dir) return html``
    const agent = agentByUri(dir, r.agentUri)
    const mayAnswer = r.answerableBy === this.me
    const waitsFor = personName(dir, r.answerableBy)
    return html`<section class="card" data-state=${r.state} aria-label=${`Approval: ${agent?.displayName ?? 'an agent'} asks to use ${r.tool}`}>
      <div class="head">
        <gv-agent-chip .agent=${agent} .mode=${this.mode} size="xs"></gv-agent-chip>
        <span class="ask">asks before it uses <code>${r.tool}</code></span>
        <span class="time">${formatClock(r.requestedAtMs, this.clock)}</span>
      </div>
      <p class="what">${r.summary}${r.target ? html` <strong>${r.target}</strong>` : nothing}</p>
      ${r.state === 'pending'
        ? mayAnswer
          ? html`<div class="actions">
              <button class="primary" type="button" @click=${() => this.answer('approve')}>Approve</button>
              <button type="button" @click=${() => this.answer('deny')}>Decline</button>
              <span class="quiet">The turn waits until you answer. ${this.mode ? `${this.mode.label} asks a person before this tool.` : ''}</span>
            </div>`
          : html`<p class="quiet">Waiting for ${waitsFor}, who drives this thread, to approve or decline.</p>`
        : html`<p class="quiet">${r.state === 'approved' ? `${waitsFor} approved it; the turn went on.` : `${waitsFor} declined it; the call changed nothing.`}</p>`}
    </section>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-approval-card': GvApprovalCard } }
