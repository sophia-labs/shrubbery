/**
 * gv-session-header: the head of a thread. Who drives it, and for each agent in it, the session:
 * its mode, its state (running, idle, dormant, stopped) and its budget. One Stop button ends the
 * running turn at once, as a person's "stop" does (`gv-stop`; the host writes "stop" in the thread,
 * which Grapevine answers with "Stopped, as asked. Reply here to continue.").
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import '@shrubbery/components/avatar'
import { baseStyles } from './styles.js'
import { formatClock, type GvClock } from './model/format.js'
import { readBudget } from './model/budget.js'
import type { GvDirectory, GvSession, GvSessionState, GvThread, GvUserId } from './model/types.js'
import { agentByUri, modeByIri, personName } from './model/directory.js'
import './gv-agent-chip.js'
import './gv-budget-meter.js'

export interface GvStopDetail { readonly threadKey: string }

const STATE_WORDS: Readonly<Record<GvSessionState, { label: string; hint: string }>> = {
  running: { label: 'Running', hint: 'A turn is under way.' },
  idle: { label: 'Idle', hint: 'Waiting for the next message.' },
  dormant: { label: 'Dormant', hint: 'Resting; the next message wakes it.' },
  stopped: { label: 'Stopped', hint: 'Waits for a person to reply.' },
}

@customElement('gv-session-header')
export class GvSessionHeader extends SkinAware(LitElement) {
  @property({ attribute: false }) thread: GvThread | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  /** The viewer's own user id. */
  @property({ type: String }) me: GvUserId = ''
  @property({ attribute: false }) clock: GvClock = {}
  /** The thread's opening line, as its title. */
  @property({ type: String, attribute: 'thread-title' }) threadTitle = ''
  /** On a narrow pane the sessions fold into one line; this opens them. */
  @state() private sessionsOpen = false

  static styles = [baseStyles, css`
    :host { display: block; container-type: inline-size; }
    header {
      display: grid; gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #dfe5e1);
      background: var(--mn-color-surface-chrome, var(--mn-color-surface-panel, #f7f9f8));
    }
    .top { display: flex; align-items: flex-start; gap: var(--mn-space-3, 12px); min-width: 0; }
    .titles { flex: 1; min-width: 0; display: grid; gap: 2px; }
    h2 {
      font: 650 var(--mn-text-md, 15px) / 1.3 var(--mn-font-display, Georgia, serif);
      color: var(--mn-color-text-title, var(--mn-color-text-primary, #1c2420));
      overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere;
    }
    .driver { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--mn-color-text-secondary, #56615a); font-size: var(--mn-text-xs, 12px); }
    .driver strong { color: var(--mn-color-text-primary, #1c2420); font-weight: 600; }
    .stop { display: inline-flex; align-items: center; gap: 6px; flex: none; }
    .stop .square { width: 9px; height: 9px; border-radius: 2px; background: currentColor; }
    .sessions { display: grid; gap: 6px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 560px), 1fr)); }
    .session {
      display: grid; grid-template-columns: fit-content(60%) auto minmax(80px, 1fr); align-items: center; gap: 6px 12px;
      padding: 6px 8px; border-radius: var(--mn-radius-md, 8px);
      background: var(--mn-color-surface-raised, #fff); border: 1px solid var(--mn-color-border-subtle, #dfe5e1);
    }
    .session gv-agent-chip { min-width: 0; }
    .state { display: inline-flex; align-items: center; gap: 6px; font-size: var(--mn-text-xs, 12px); font-weight: 600; white-space: nowrap; }
    .state .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mn-color-text-tertiary, #6b746e); }
    .state[data-state='running'] { color: var(--mn-color-text-accent-strong, #24543d); }
    .state[data-state='running'] .dot { background: var(--mn-color-accent, #3b7d5c); box-shadow: 0 0 0 3px color-mix(in srgb, var(--mn-color-accent, #3b7d5c) 25%, transparent); animation: pulse 1.4s ease-in-out infinite; }
    .state[data-state='dormant'] { color: var(--mn-color-text-tertiary, #6b746e); }
    .state[data-state='dormant'] .dot { background: transparent; border: 1.5px solid currentColor; }
    .state[data-state='stopped'] { color: var(--mn-color-text-danger, #a3302a); }
    .state[data-state='stopped'] .dot { border-radius: 2px; background: currentColor; }
    @keyframes pulse { 50% { opacity: 0.45; } }
    .summary { display: none; align-items: center; gap: 8px; min-height: 36px; width: 100%; text-align: left; background: var(--mn-color-surface-raised, #fff); }
    .summary .chips { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; }
    .mini { display: inline-flex; align-items: center; gap: 5px; font-size: var(--mn-text-xs, 12px); white-space: nowrap; }
    .mini-name { font-weight: 600; }
    .turns { color: var(--mn-color-text-tertiary, #6b746e); font-variant-numeric: tabular-nums; }
    .turns[data-level='nearly'] { color: var(--mn-color-text-warning, #7a5412); font-weight: 600; }
    .turns[data-level='spent'] { color: var(--mn-color-text-danger, #a3302a); font-weight: 600; }
    header[data-many] .summary { display: flex; }
    header[data-many] .sessions:not([data-open]) { display: none; }
    .summary .chev { transition: transform var(--mn-transition-fast, 120ms ease); }
    .summary[aria-expanded='true'] .chev { transform: rotate(90deg); }
    @container (max-width: 560px) {
      header { gap: var(--mn-space-2, 8px); }
      .summary { display: flex; }
      .sessions:not([data-open]) { display: none; }
      .session { grid-template-columns: minmax(0, 1fr) auto; }
  
      .session gv-budget-meter { grid-column: 1 / -1; }
    }
  `]

  private stop(): void {
    if (!this.thread) return
    this.dispatchEvent(new CustomEvent<GvStopDetail>('gv-stop', { detail: { threadKey: this.thread.threadKey }, bubbles: true, composed: true }))
  }

  private row(session: GvSession): TemplateResult {
    const dir = this.directory
    const agent = dir ? agentByUri(dir, session.agentUri) : null
    const mode = dir ? modeByIri(dir, session.modeIri) : null
    const words = STATE_WORDS[session.state]
    return html`<li class="session">
      <gv-agent-chip .agent=${agent} .mode=${mode} size="sm" interactive></gv-agent-chip>
      <span class="state" data-state=${session.state} title=${words.hint}><span class="dot" aria-hidden="true"></span>${words.label}<span class="visually-hidden">: ${words.hint}</span></span>
      <gv-budget-meter compact .budget=${session.budget}></gv-budget-meter>
    </li>`
  }

  /** One line of chips (face, name, state, turns) shown in place of the strips when a thread has three or more agents, or on a narrow pane. */
  private summary(sessions: readonly GvSession[]): TemplateResult {
    const dir = this.directory!
    const order: GvSessionState[] = ['running', 'stopped', 'idle', 'dormant']
    const counts = order.map(st => [st, sessions.filter(s => s.state === st).length] as const).filter(([, n]) => n > 0)
    const states = counts.length === 1 ? `all ${STATE_WORDS[counts[0]![0]].label.toLowerCase()}` : counts.map(([st, n]) => `${n} ${STATE_WORDS[st].label.toLowerCase()}`).join(', ')
    const levels = sessions.map(s => readBudget(s.budget).level)
    const budgetWord = levels.includes('spent') ? ' · budget spent' : levels.includes('nearly') ? ' · budget nearly spent' : ''
    return html`<button class="summary" type="button" aria-expanded=${String(this.sessionsOpen)} aria-controls="sessions"
        aria-label=${`${sessions.length} ${sessions.length === 1 ? 'agent' : 'agents'}: ${states}${budgetWord}. ${this.sessionsOpen ? 'Hide' : 'Show'} their sessions`}
        @click=${() => { this.sessionsOpen = !this.sessionsOpen }}>
      <span class="chips" aria-hidden="true">${sessions.map(s => {
        const a = agentByUri(dir, s.agentUri)
        const r = readBudget(s.budget)
        return html`<span class="mini"><gv-agent-mark size="xs" .agent=${a}></gv-agent-mark><span class="mini-name">${a?.displayName ?? ''}</span>
          <span class="state" data-state=${s.state}><span class="dot"></span></span><span class="turns" data-level=${r.level}>${s.budget.turns.used}/${s.budget.turns.limit}</span></span>`
      })}</span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`
  }

  render(): TemplateResult {
    const thread = this.thread
    if (!thread || !this.directory) return html`<header><p class="muted">No thread open.</p></header>`
    const dir = this.directory
    const running = thread.sessions.some(s => s.state === 'running')
    const drivers = [...new Set(thread.sessions.map(s => s.driver))]
    const driverIds: GvUserId[] = drivers.length ? drivers : [thread.startedBy]
    return html`<header aria-label="Thread and its sessions" ?data-many=${thread.sessions.length >= 3}>
      <div class="top">
        <div class="titles">
          <span class="eyebrow">Thread · ${formatClock(thread.startedAtMs, this.clock)}</span>
          <h2 title=${this.threadTitle}>${this.threadTitle || 'Thread'}</h2>
          <span class="driver">${driverIds.map(id => html`<mn-avatar size="xs" initials=${personName(dir, id).slice(0, 2)} alt=""></mn-avatar>
            <span><strong>${personName(dir, id)}${id === this.me ? ' (you)' : ''}</strong> drives</span>`)}
            ${driverIds.length === 1 && driverIds[0] !== this.me && this.me ? html`<span>· your messages to its agents are chimes</span>` : nothing}
          </span>
        </div>
        <button class="stop danger" type="button" ?disabled=${!running} aria-describedby="stop-hint" @click=${this.stop}>
          <span class="square" aria-hidden="true"></span>Stop
        </button>
        <span id="stop-hint" class="visually-hidden">${running ? 'Ends the running turn at once. Anyone in the thread may stop it.' : 'Nothing is running.'}</span>
      </div>
      ${thread.sessions.length ? this.summary(thread.sessions) : nothing}
      <ul class="sessions" id="sessions" ?hidden=${!thread.sessions.length} ?data-open=${this.sessionsOpen} aria-label="Agents in this thread">${thread.sessions.map(s => this.row(s))}</ul>
    </header>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-session-header': GvSessionHeader } }
