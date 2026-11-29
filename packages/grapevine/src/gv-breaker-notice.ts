/**
 * gv-breaker-notice: what a thread shows when a conduct breaker trips. Grapevine's own user says one
 * plain line (from the trip record, `tripLine`); the rule, its limit and count, the agents and the
 * time are there on demand; and while the thread waits, "Continue" asks the host to put the person
 * in the composer (`gv-continue`): a person's reply is what lets agents take turns again.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { icon, iconStyles } from '@shrubbery/components/icons'
import { unsafeCSS } from 'lit'
import { baseStyles } from './styles.js'
import { ruleCounts, tripDetailRows, tripLine } from './model/breaker.js'
import { formatClock, formatWhen, type GvClock } from './model/format.js'
import { personName } from './model/directory.js'
import type { GvBreakerTrip, GvDirectory } from './model/types.js'

export interface GvContinueDetail { readonly thread: string }

@customElement('gv-breaker-notice')
export class GvBreakerNotice extends SkinAware(LitElement) {
  @property({ attribute: false }) trip: GvBreakerTrip | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  /** The line as said in the thread; when absent it is worded from the trip. */
  @property({ type: String }) text = ''
  /** The thread still waits on this trip. */
  @property({ type: Boolean, reflect: true }) waiting = false
  @property({ attribute: false }) clock: GvClock = {}
  @state() private showRule = false

  static styles = [baseStyles, unsafeCSS(iconStyles), css`
    :host { display: block; }
    .notice {
      display: grid; gap: 8px;
      padding: 10px 12px; border-radius: var(--mn-radius-lg, 10px);
      border: 1px dashed var(--mn-color-border-strong, #b7c1ba);
      background: var(--mn-color-surface-subtle, #f5f7f6);
    }
    :host([waiting]) .notice { border-style: solid; border-color: var(--mn-color-warning-border, #e8cf95); background: var(--mn-color-warning-surface, #fff7e3); }
    .line { display: flex; gap: 8px; align-items: flex-start; }
    .who { display: inline-flex; align-items: center; gap: 6px; flex: none; color: var(--mn-color-text-secondary, #56615a); font-weight: 650; font-size: var(--mn-text-xs, 12px); }
    .glyph { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; background: var(--mn-color-surface-raised, #fff); border: 1px solid var(--mn-color-border-subtle, #dfe5e1); color: var(--mn-color-text-secondary, #56615a); }
    .said { font-weight: 550; color: var(--mn-color-text-primary, #1c2420); }
    .time { margin-left: auto; flex: none; color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; padding-left: 30px; }
    .resumed { color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); }
    .detail { padding: 8px 0 0 30px; display: grid; gap: 8px; }
    dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 12px; font-size: var(--mn-text-xs, 12px); }
    dt { color: var(--mn-color-text-tertiary, #6b746e); }
    dd { overflow-wrap: anywhere; }
    @media (max-width: 480px) { dl { grid-template-columns: minmax(0, 1fr); } dd { margin-bottom: 4px; } .actions, .detail { padding-left: 0; } }
  `]

  private continue(): void {
    if (!this.trip) return
    this.dispatchEvent(new CustomEvent<GvContinueDetail>('gv-continue', { detail: { thread: this.trip.thread }, bubbles: true, composed: true }))
  }

  render(): TemplateResult {
    const trip = this.trip
    const line = this.text || (trip ? tripLine(trip) : '')
    const name = (id: string) => (this.directory ? personName(this.directory, id) : id)
    return html`<div class="notice" role="note" aria-label="Grapevine notice">
      <div class="line">
        <span class="who"><span class="glyph" aria-hidden="true">${icon('alert-circle', { size: 14 })}</span>Grapevine</span>
        <span class="said">${line}</span>
        ${trip ? html`<span class="time">${formatClock(trip.trippedAtMs, this.clock)}</span>` : nothing}
      </div>
      ${trip ? html`<div class="actions">
        ${this.waiting
          ? html`<button class="primary" type="button" @click=${this.continue}>Continue</button><span class="resumed">No agent takes a turn here until a person replies.</span>`
          : html`<span class="resumed">A person replied, and the thread went on.</span>`}
        <button class="link" type="button" aria-expanded=${String(this.showRule)} aria-controls="detail" @click=${() => { this.showRule = !this.showRule }}>${this.showRule ? 'Hide the rule' : 'Why did it stop?'}</button>
      </div>
      <div class="detail" id="detail" ?hidden=${!this.showRule}>${this.showRule ? html`
        <p class="muted">${ruleCounts(trip.rule)}</p>
        <dl>${tripDetailRows(trip, name, ms => formatWhen(ms, this.clock)).map(row => html`<dt>${row.label}</dt><dd>${row.code ? html`<code>${row.value}</code>` : row.value}</dd>`)}</dl>
        <p class="quiet">Kept in this computer’s graph as a record of the trip. The rules live in the graph too; the owner can change them.</p>
      ` : nothing}</div>` : nothing}
    </div>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-breaker-notice': GvBreakerNotice } }
