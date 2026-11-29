/**
 * gv-turn-detail: the turn behind an agent's message, opened from the message. The tools it used and
 * what they changed (folded by the chat kernel: `projectEvents`, `turnChangesOf`), how it ended, and
 * its usage: input and output tokens, cost and model calls, with the model the session reported.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import type { TurnChange } from '@shrubbery/chat-kernel'
import { baseStyles } from './styles.js'
import { formatCost, projectTurn, type GvTurnView } from './model/turn.js'
import { formatCount } from './model/format.js'
import type { GvMode, GvTurn } from './model/types.js'

const VERB_WORDS: Readonly<Record<string, string>> = {
  created: 'created', edited: 'edited', 'text-removed': 'text removed (kept in History)', commented: 'commented',
  'comment-removed': 'comment removed (kept in History)', moved: 'moved', renamed: 'renamed', linked: 'linked',
  valued: 'valued', restored: 'restored', deleted: 'deleted',
}

function outcomeWords(view: GvTurnView): { text: string; tone: string } {
  if (view.failure) return { text: `Failed: ${view.failure.words}`, tone: 'danger' }
  if (view.budgetExhausted) return { text: `Budget spent (${view.budgetExhausted.dimension.replace('_', ' ')})`, tone: 'danger' }
  switch (view.outcome) {
    case 'no_reply': return { text: 'Chose not to reply', tone: '' }
    case 'needs_person': return { text: 'Asked for a person', tone: 'warning' }
    case 'reply': return { text: 'Replied', tone: 'accent' }
    default: return { text: 'Under way', tone: 'info' }
  }
}

@customElement('gv-turn-detail')
export class GvTurnDetail extends SkinAware(LitElement) {
  @property({ attribute: false }) turn: GvTurn | null = null
  @property({ attribute: false }) mode: GvMode | null = null

  static styles = [baseStyles, css`
    :host { display: block; }
    .turn {
      display: grid; gap: 12px; padding: 12px;
      border-radius: var(--mn-radius-md, 8px);
      border: 1px solid var(--mn-color-border-subtle, #dfe5e1);
      background: var(--mn-color-surface-sunken, #eef2ef);
    }
    .head { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
    .usage { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .usage div { min-width: 0; padding: 6px 8px; border-radius: var(--mn-radius-sm, 6px); background: var(--mn-color-surface-raised, #fff); }
    .usage strong { display: block; font: 650 var(--mn-text-sm, 13px) / 1.2 var(--mn-font-chrome, system-ui); font-variant-numeric: tabular-nums; }
    .usage small { color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-2xs, 10px); }
    h4 { font: 650 var(--mn-text-xs, 12px) / 1.3 var(--mn-font-chrome, system-ui); color: var(--mn-color-text-secondary, #56615a); margin-bottom: 4px; }
    li { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; padding: 3px 0; }
    li + li { border-top: 1px solid var(--mn-color-border-subtle, #dfe5e1); }
    .status { font-size: var(--mn-text-2xs, 10px); }
    .ids { font-size: var(--mn-text-2xs, 10px); color: var(--mn-color-text-tertiary, #6b746e); }
    @media (max-width: 480px) { .usage { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `]

  private change(change: TurnChange): TemplateResult {
    const name = change.title ?? change.id ?? `a ${change.subject}`
    return html`<li><span>${change.subject === 'document' ? 'Document' : change.subject === 'wire' ? 'Wire' : change.subject === 'folder' ? 'Folder' : 'Artifact'}
      <strong>${name}</strong></span><span class="muted">${change.verbs.map(v => VERB_WORDS[v] ?? v).join(', ')}</span>
      ${change.pending ? html`<span class="tag info">running</span>` : nothing}</li>`
  }

  render(): TemplateResult {
    if (!this.turn) return html``
    const view = projectTurn(this.turn)
    const outcome = outcomeWords(view)
    const gates = new Set(this.mode?.requiresApproval ?? [])
    const u = view.usage
    return html`<section class="turn" aria-label="The turn behind this message">
      <div class="head">
        <span class="tag ${outcome.tone}">${outcome.text}</span>
        ${view.outcomeSource ? html`<span class="quiet">ended by ${view.outcomeSource === 'call' ? 'its done call' : 'a text marker'}</span>` : nothing}
        ${view.model ? html`<span class="quiet">model <code>${view.model}</code></span>` : view.modelCalls === 0 && !view.failure ? html`<span class="tag">no model: a program answered</span>` : nothing}
      </div>
      ${view.failure?.message ? html`<p class="muted">${view.failure.message}</p>` : nothing}
      <div class="usage" aria-label="Usage">
        <div><strong>${formatCount(u?.inputTokens ?? 0)}</strong><small>input tokens</small></div>
        <div><strong>${formatCount(u?.outputTokens ?? 0)}</strong><small>output tokens</small></div>
        <div><strong>${formatCost(u?.costUsdMicros ?? 0)}</strong><small>cost</small></div>
        <div><strong>${view.modelCalls}</strong><small>${view.modelCalls === 1 ? 'model call' : 'model calls'}</small></div>
      </div>
      <div>
        <h4>Tools used</h4>
        ${view.tools.length ? html`<ul>${view.tools.map(tool => html`<li>
          <code>${tool.tool}</code>
          <span class="tag status ${tool.status === 'error' ? 'danger' : tool.status === 'completed' ? '' : 'info'}">${tool.status === 'error' ? 'refused' : tool.status}</span>
          ${gates.has(tool.tool) ? html`<span class="tag warning status">asks first</span>` : nothing}
        </li>`)}</ul>` : html`<p class="quiet">${view.failure ? 'None.' : 'No tools: it only spoke.'}</p>`}
      </div>
      <div>
        <h4>What changed</h4>
        ${view.changes.changes.length ? html`<ul>${view.changes.changes.map(c => this.change(c))}</ul>` : html`<p class="quiet">Nothing in the graph changed.</p>`}
        ${view.changes.refused ? html`<p class="muted">${view.changes.refused} ${view.changes.refused === 1 ? 'write was' : 'writes were'} refused and changed nothing.</p>` : nothing}
      </div>
      <p class="ids">Session <code>${view.sessionId}</code> · message <code>${view.commandId}</code></p>
    </section>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-turn-detail': GvTurnDetail } }
