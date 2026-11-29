/**
 * gv-thread-view: the messages of one thread, from people and agents. An agent's message opens into
 * the turn behind it (gv-turn-detail: tools, what changed, usage). Grapevine's notices, failed turns,
 * replies an agent chose not to give, and calls waiting for approval sit in the thread where they
 * happened.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { agentMark } from '@shrubbery/nucleus/kinds'
import '@shrubbery/components/avatar'
import { baseStyles } from './styles.js'
import { agentByUser, modeByIri, personName } from './model/directory.js'
import { formatClock, formatCount, type GvClock } from './model/format.js'
import { projectTurn } from './model/turn.js'
import type { GvAgent, GvDirectory, GvThread, GvThreadItem, GvTurn, GvUserId } from './model/types.js'
import './gv-agent-mark.js'
import './gv-agent-chip.js'
import './gv-turn-detail.js'
import './gv-breaker-notice.js'
import './gv-approval-card.js'

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

@customElement('gv-thread-view')
export class GvThreadView extends SkinAware(LitElement) {
  @property({ attribute: false }) thread: GvThread | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  @property({ type: String }) me: GvUserId = ''
  @property({ attribute: false }) clock: GvClock = {}
  /** Item keys whose turn is open (for stories and for a host that restores them). */
  @property({ attribute: false }) expanded: readonly string[] = []
  @state() private open = new Set<string>()
  /** Agent messages that show their mode: the first of each agent in a run of agent messages. */
  private pillShown = new Set<string>()

  static styles = [baseStyles, css`
    :host { display: block; min-width: 0; }
    ol { display: grid; gap: 14px; padding: var(--mn-space-4, 16px); max-width: 880px; margin: 0 auto; }
    article { display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 4px 10px; min-width: 0; }
    .face { grid-row: span 2; padding-top: 2px; display: flex; justify-content: center; }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
    .meta gv-agent-chip { flex: none; }
    .name { font-weight: 650; color: var(--mn-color-text-title, var(--mn-color-text-primary, #1c2420)); }
    .time { color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); }
    .text { white-space: pre-line; overflow-wrap: anywhere; font: var(--mn-text-base, 14px) / var(--mn-leading-relaxed, 1.6) var(--mn-font-prose, var(--mn-font-chrome, system-ui)); }
    article.agent .bubble { padding: 8px 12px; border-radius: 4px var(--mn-radius-lg, 10px) var(--mn-radius-lg, 10px) var(--mn-radius-lg, 10px); background: color-mix(in srgb, var(--agent-color) 9%, var(--mn-color-surface-raised, #fff)); border: 1px solid color-mix(in srgb, var(--agent-color) 22%, transparent); }
    article.mine .text { color: var(--mn-color-text-primary, #1c2420); }
    .mention { color: var(--mn-color-text-accent-strong, #24543d); font-weight: 600; }
    .turn-toggle { margin-top: 6px; display: inline-flex; align-items: center; gap: 6px; min-height: 28px; font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary, #56615a); background: transparent; border-color: transparent; padding: 0 6px; margin-left: -6px; }
    .turn-toggle:hover { color: var(--mn-color-text-primary, #1c2420); }
    .chev { display: inline-block; transition: transform var(--mn-transition-fast, 120ms ease); }
    .turn-toggle[aria-expanded='true'] .chev { transform: rotate(90deg); }
    gv-turn-detail { margin-top: 8px; }
    .event { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; padding-left: 46px; color: var(--mn-color-text-secondary, #56615a); font-size: var(--mn-text-xs, 12px); }
    .event.failed { color: var(--mn-color-text-danger, #a3302a); }
    .event .detail { flex-basis: 100%; }
    .block { padding-left: 46px; }
    @media (max-width: 480px) {
      ol { padding: var(--mn-space-3, 12px); gap: 12px; }
      article { grid-template-columns: 28px minmax(0, 1fr); gap: 3px 8px; }
      .event, .block { padding-left: 0; }
    }
  `]

  protected willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('expanded')) this.open = new Set(this.expanded)
  }

  private toggle(key: string): void {
    const next = new Set(this.open)
    if (next.has(key)) next.delete(key); else next.add(key)
    this.open = next
  }

  private withMentions(text: string): TemplateResult | string {
    const dir = this.directory
    if (!dir || !text.includes('@')) return text
    const names = [...dir.agents.map(a => a.displayName), ...dir.people.map(p => p.displayName)].sort((a, b) => b.length - a.length)
    if (!names.length) return text
    const re = new RegExp(`(@(?:${names.map(escapeRe).join('|')}))(?![\\p{L}\\p{N}_])`, 'gu')
    const parts = text.split(re)
    return html`${parts.map((part, i) => (i % 2 === 1 ? html`<span class="mention">${part}</span>` : part))}`
  }

  private modeOf(agent: GvAgent | null) {
    const dir = this.directory
    if (!dir || !agent) return null
    const session = this.thread?.sessions.find(s => s.agentUri === agent.agentUri)
    return modeByIri(dir, session?.modeIri ?? agent.defaultModeIri)
  }

  private turnSummary(turn: GvTurn): string {
    const view = projectTurn(turn)
    const parts: string[] = []
    parts.push(view.tools.length ? `${view.tools.length} ${view.tools.length === 1 ? 'tool' : 'tools'}` : 'no tools')
    if (view.changes.changes.length) parts.push(`${view.changes.changes.length} ${view.changes.changes.length === 1 ? 'change' : 'changes'}`)
    const tokens = (view.usage?.inputTokens ?? 0) + (view.usage?.outputTokens ?? 0)
    if (tokens) parts.push(`${formatCount(tokens, this.clock)} tokens`)
    return parts.join(' · ')
  }

  private turnToggle(key: string, turn: GvTurn, label: string, agent: GvAgent | null): TemplateResult {
    const isOpen = this.open.has(key)
    return html`<button class="turn-toggle" type="button" aria-expanded=${String(isOpen)} aria-controls=${`turn-${key}`} @click=${() => this.toggle(key)}>
        <span class="chev" aria-hidden="true">›</span>${label}
      </button>
      <div class="turn-slot" id=${`turn-${key}`}>${isOpen ? html`<gv-turn-detail .turn=${turn} .mode=${this.modeOf(agent)}></gv-turn-detail>` : nothing}</div>`
  }

  private item(item: GvThreadItem): TemplateResult {
    const dir = this.directory!
    switch (item.type) {
      case 'person': {
        const name = personName(dir, item.sender)
        const mine = item.sender === this.me
        const drivers = [...new Set((this.thread?.sessions ?? []).map(s => s.driver))]
        return html`<li><article class=${mine ? 'person mine' : 'person'} aria-label=${`${name}, ${formatClock(item.ts, this.clock)}`}>
          <span class="face"><mn-avatar size="sm" initials=${name.slice(0, 2)} alt=""></mn-avatar></span>
          <span class="meta"><span class="name">${name}${mine ? ' (you)' : ''}</span><span class="time">${formatClock(item.ts, this.clock)}</span>
            ${item.kind === 'chime' ? html`<span class="tag info" title=${`${drivers.map(d => personName(dir, d)).join(', ')} drives this thread; this reached the agent as a chime`}>chime</span>` : nothing}</span>
          <p class="text">${this.withMentions(item.text)}</p>
        </article></li>`
      }
      case 'agent': {
        const agent = agentByUser(dir, item.sender)
        const mode = this.modeOf(agent)
        const view = item.turn ? projectTurn(item.turn) : null
        return html`<li><article class="agent" aria-label=${`${agent?.displayName ?? 'Agent'}, ${formatClock(item.ts, this.clock)}`}>
          <span class="face"><gv-agent-mark .agent=${agent} mode-iri=${mode?.iri ?? ''} size="md"></gv-agent-mark></span>
          <span class="meta"><gv-agent-chip .agent=${agent} interactive size="xs" hide-mode no-mark></gv-agent-chip>
            ${mode && this.pillShown.has(item.eventId) ? html`<gv-mode-pill .mode=${mode}></gv-mode-pill>` : nothing}
            <span class="time">${formatClock(item.ts, this.clock)}</span>
            ${view?.outcome === 'needs_person' ? html`<span class="tag warning">asks for a person</span>` : nothing}</span>
          <div>
            <div class="bubble" style=${this.agentTint(agent)}><p class="text">${this.withMentions(item.text)}</p></div>
            ${item.turn ? this.turnToggle(item.eventId, item.turn, `Turn: ${this.turnSummary(item.turn)}`, agent) : nothing}
          </div>
        </article></li>`
      }
      case 'notice':
        return html`<li class="block"><gv-breaker-notice .trip=${item.trip ?? null} .directory=${dir} text=${item.text} .clock=${this.clock}
          ?waiting=${!!item.trip && this.thread?.waitingOn?.iri === item.trip.iri}></gv-breaker-notice></li>`
      case 'turn-failed': {
        const agent = agentByUser(dir, item.agent)
        const view = projectTurn(item.turn)
        return html`<li><div class="event failed" role="status">
          <gv-agent-mark .agent=${agent} size="xs"></gv-agent-mark>
          <span><strong>${agent?.displayName ?? 'The agent'}</strong> could not answer: ${view.failure?.words ?? 'the turn failed'}.</span>
          <span class="time">${formatClock(item.ts, this.clock)}</span>
          <span class="detail">${this.turnToggle(item.key, item.turn, 'What happened', agent)}</span>
        </div></li>`
      }
      case 'no-reply': {
        const agent = agentByUser(dir, item.agent)
        return html`<li><div class="event">
          <gv-agent-mark .agent=${agent} size="xs"></gv-agent-mark>
          <span><strong>${agent?.displayName ?? 'The agent'}</strong> read this and chose not to reply.</span>
          <span class="time">${formatClock(item.ts, this.clock)}</span>
          <span class="detail">${this.turnToggle(item.key, item.turn, 'Turn', agent)}</span>
        </div></li>`
      }
      case 'approval': {
        const agent = dir.agents.find(a => a.agentUri === item.request.agentUri) ?? null
        return html`<li class="block"><gv-approval-card .request=${item.request} .directory=${dir} .mode=${this.modeOf(agent)} me=${this.me} .clock=${this.clock}></gv-approval-card></li>`
      }
    }
  }

  private agentTint(agent: GvAgent | null): string {
    if (!agent) return ''
    // The tint is the agent's own mark colour: identity, not status.
    return `--agent-color:${agentColor(agent)}`
  }

  render(): TemplateResult {
    if (!this.thread || !this.directory) return html`<p class="muted" style="padding:16px">Choose a thread to read it.</p>`
    this.pillShown = new Set()
    let seen = new Set<string>()
    for (const item of this.thread.items) {
      if (item.type === 'person') seen = new Set()
      else if (item.type === 'agent' && !seen.has(item.sender)) { seen.add(item.sender); this.pillShown.add(item.eventId) }
    }
    return html`<ol aria-label="Messages in this thread">${repeat(this.thread.items, itemKey, item => this.item(item))}</ol>`
  }
}

function agentColor(agent: GvAgent): string {
  return agentMark(agent.agentId).color
}

export function itemKey(item: GvThreadItem): string {
  return 'eventId' in item ? item.eventId : item.key
}

declare global { interface HTMLElementTagNameMap { 'gv-thread-view': GvThreadView } }
