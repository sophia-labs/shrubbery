/**
 * gv-budget-meter: a session's budget for the thread, turns and tokens, as two bars and one line.
 * The thresholds are `readBudget`'s (model/budget.ts): nearly spent from 80 %, spent at the limit.
 * `compact` draws one bar (the limiting dimension) for a header row.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import { budgetSentence, formatTokens, readBudget, type GvBudgetDimension } from './model/budget.js'
import type { GvBudget } from './model/types.js'

@customElement('gv-budget-meter')
export class GvBudgetMeter extends SkinAware(LitElement) {
  @property({ attribute: false }) budget: GvBudget | null = null
  @property({ type: Boolean, reflect: true }) compact = false

  static styles = [baseStyles, css`
    :host { display: block; min-width: 0; }
    .meter { display: grid; gap: 5px; min-width: 0; }
    .row { display: grid; grid-template-columns: 52px minmax(40px, 1fr) auto; align-items: center; gap: 8px; }
    .label { color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); }
    .value { font: 600 var(--mn-text-xs, 12px) / 1.3 var(--mn-font-chrome, system-ui); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .track { position: relative; height: 6px; border-radius: 999px; background: var(--mn-color-surface-sunken, #e9eeeb); overflow: hidden; }
    .fill { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--mn-color-accent, #3b7d5c); }
    .fill[data-level='nearly'] { background: var(--mn-color-warning, #c28a1e); }
    .fill[data-level='spent'] { background: var(--mn-color-danger, #b9382f); }
    .sentence { font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary, #56615a); }
    .sentence[data-level='nearly'] { color: var(--mn-color-text-warning, #7a5412); }
    .sentence[data-level='spent'] { color: var(--mn-color-text-danger, #a3302a); font-weight: 600; }
    :host([compact]) .row { grid-template-columns: minmax(36px, 1fr) auto; }
  `]

  private bar(label: string, d: GvBudgetDimension, value: string): TemplateResult {
    return html`<div class="row">
      ${this.compact ? nothing : html`<span class="label">${label}</span>`}
      <span class="track" role="meter" aria-label=${`${label} used`} aria-valuemin="0" aria-valuemax=${d.limit} aria-valuenow=${Math.min(d.used, d.limit)} aria-valuetext=${value}>
        <span class="fill" data-level=${d.level} style=${`width:${(d.share * 100).toFixed(1)}%`}></span>
      </span>
      <span class="value">${value}</span>
    </div>`
  }

  render(): TemplateResult {
    if (!this.budget) return html`<p class="sentence">No budget was set for this thread.</p>`
    const r = readBudget(this.budget)
    const turns = `${r.turns.used} of ${r.turns.limit} turns`
    const tokens = `${formatTokens(r.tokens.used)} of ${formatTokens(r.tokens.limit)} tokens`
    if (this.compact) {
      const d = r.limiting === 'tokens' ? r.tokens : r.turns
      return html`<div class="meter" data-level=${r.level} title=${`${turns}, ${tokens}. ${budgetSentence(r)}`}>${this.bar(r.limiting === 'tokens' ? 'Tokens' : 'Turns', d, r.limiting === 'tokens' ? tokens : turns)}<span class="visually-hidden">${budgetSentence(r)}</span></div>`
    }
    return html`<div class="meter" data-level=${r.level}>
      ${this.bar('Turns', r.turns, turns)}
      ${this.bar('Tokens', r.tokens, tokens)}
      <p class="sentence" data-level=${r.level} role=${r.level === 'ok' ? nothing : 'status'}>${budgetSentence(r)}</p>
    </div>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-budget-meter': GvBudgetMeter } }
