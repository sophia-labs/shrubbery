/**
 * gv-composer: where a person writes in a room or a thread. Typing `@` offers the room's agents
 * (filtered as you type; arrows, Enter or Tab to pick, Escape to close). Above the box it says
 * plainly what the message will do: start a thread you drive, continue a session you drive, or reach
 * an agent as a chime because someone else drives it. Sending emits `gv-send`; the host posts it.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property, query, state } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import { modeByIri, personName } from './model/directory.js'
import {
  composerStance,
  filterMentionCandidates,
  insertMention,
  mentionAt,
  mentionedAgents,
  type GvAddressing,
  type GvComposerStance,
  type GvMentionQuery,
} from './model/mentions.js'
import type { GvAgent, GvDirectory, GvThread, GvUserId } from './model/types.js'
import './gv-agent-chip.js'

export interface GvSendDetail {
  readonly text: string
  /** The agents' Matrix users the message mentions (its `m.mentions.user_ids`). */
  readonly mentions: readonly GvUserId[]
  readonly addressing: readonly GvAddressing[]
  /** The thread it continues; null when it starts one. */
  readonly threadKey: string | null
}

function names(list: readonly string[]): string {
  if (list.length <= 1) return list.join('')
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

@customElement('gv-composer')
export class GvComposer extends SkinAware(LitElement) {
  @property({ attribute: false }) directory: GvDirectory | null = null
  /** The open thread, or null in the room (a message there starts a thread). */
  @property({ attribute: false }) thread: GvThread | null = null
  @property({ type: String }) me: GvUserId = ''
  @property({ type: String }) draft = ''
  /** The host refuses sending (the budget is spent); the reason is said in place of the stance. */
  @property({ type: String, attribute: 'disabled-reason' }) disabledReason = ''

  @state() private query: GvMentionQuery | null = null
  @state() private active = 0
  @query('textarea') private box!: HTMLTextAreaElement

  static styles = [baseStyles, css`
    :host { display: block; container-type: inline-size; }
    .composer {
      position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px;
      padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px);
      border-top: 1px solid var(--mn-color-border-subtle, #dfe5e1);
      background: var(--mn-color-surface-chrome, var(--mn-color-surface-panel, #f7f9f8));
    }
    .stance { display: flex; align-items: flex-start; gap: 8px; font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary, #56615a); }
    .stance .tag { flex: none; }
    .stance[data-stance='chime'] { color: var(--mn-color-info-strong, #24548c); }
    .stance[data-stance='waiting'] { color: var(--mn-color-text-warning, #7a5412); }
    .stance[data-stance='disabled'] { color: var(--mn-color-text-danger, #a3302a); }
    .row { display: flex; gap: 8px; align-items: flex-end; }
    textarea {
      flex: 1; min-width: 0; min-height: 44px; max-height: 180px; resize: vertical;
      padding: 10px 12px;
      font: var(--mn-text-base, 14px) / 1.45 var(--mn-font-chrome, system-ui, sans-serif);
      color: var(--mn-color-text-primary, #1c2420);
      background: var(--mn-color-surface-raised, #fff);
      border: 1px solid var(--mn-color-border-default, #cfd6d1);
      border-radius: var(--mn-radius-lg, 10px);
      box-shadow: var(--mn-shadow-composer, none);
    }
    textarea:focus-visible { box-shadow: var(--mn-shadow-composer-focus, none); }
    textarea::placeholder { color: var(--mn-color-text-tertiary, #6b746e); }
    .send { min-height: 44px; }
    [role='listbox'] {
      position: absolute; left: var(--mn-space-4, 16px); right: var(--mn-space-4, 16px); bottom: calc(100% - 6px);
      max-width: 420px; max-height: 260px; overflow: auto; padding: 4px;
      background: var(--mn-color-surface-overlay, var(--mn-color-surface-raised, #fff));
      border: 1px solid var(--mn-color-border-default, #cfd6d1);
      border-radius: var(--mn-radius-lg, 10px);
      box-shadow: var(--mn-shadow-popover, 0 8px 24px rgb(0 0 0 / 0.12));
      z-index: 2;
    }
    [role='option'] { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: var(--mn-radius-md, 8px); cursor: pointer; }
    [role='option'][aria-selected='true'] { background: var(--mn-color-interactive-selected, var(--mn-color-surface-selected, #e4efe8)); outline: 1px solid var(--mn-color-border-accent, #9cc4ae); }
    .opt-note { color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); white-space: nowrap; }
    .empty { padding: 8px; color: var(--mn-color-text-tertiary, #6b746e); }
    .hint { font-size: var(--mn-text-2xs, 10px); color: var(--mn-color-text-tertiary, #6b746e); }
    @container (max-width: 420px) { .hint, .opt-note { display: none; } }
  `]

  /** Put the caret in the box (the breaker notice's Continue lands here). */
  focusComposer(): void {
    this.updateComplete.then(() => this.box?.focus())
  }

  private agents(): readonly GvAgent[] {
    return this.directory?.agents ?? []
  }

  private candidates(): GvAgent[] {
    if (!this.query) return []
    return filterMentionCandidates(this.agents(), this.query.query, mentionedAgents(this.draft, this.agents()).map(a => a.userId))
  }

  private stance(): GvComposerStance {
    const addressed = mentionedAgents(this.draft, this.agents())
    const sessions = this.thread ? this.thread.sessions : null
    const threadAgents = this.thread ? this.agents().filter(a => this.thread!.sessions.some(s => s.agentUri === a.agentUri)) : []
    return composerStance(this.me, addressed, sessions, threadAgents)
  }

  private onInput(event: Event): void {
    const box = event.target as HTMLTextAreaElement
    this.draft = box.value
    this.query = mentionAt(box.value, box.selectionStart ?? box.value.length)
    this.active = 0
  }

  private pick(agent: GvAgent): void {
    if (!this.query) return
    const caret = this.box.selectionStart ?? this.draft.length
    const next = insertMention(this.draft, this.query, caret, agent.displayName)
    this.draft = next.text
    this.query = null
    this.updateComplete.then(() => {
      this.box.value = next.text
      this.box.setSelectionRange(next.caret, next.caret)
      this.box.focus()
    })
  }

  private onKeyDown(event: KeyboardEvent): void {
    const list = this.candidates()
    if (this.query && list.length) {
      if (event.key === 'ArrowDown') { event.preventDefault(); this.active = (this.active + 1) % list.length; return }
      if (event.key === 'ArrowUp') { event.preventDefault(); this.active = (this.active - 1 + list.length) % list.length; return }
      if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); this.pick(list[this.active]!); return }
    }
    if (this.query && event.key === 'Escape') { event.preventDefault(); this.query = null; return }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.send() }
  }

  private send(): void {
    const text = this.draft.trim()
    if (!text || this.disabledReason) return
    const s = this.stance()
    this.dispatchEvent(new CustomEvent<GvSendDetail>('gv-send', {
      detail: { text, mentions: mentionedAgents(text, this.agents()).map(a => a.userId), addressing: s.addressing, threadKey: this.thread?.threadKey ?? null },
      bubbles: true, composed: true,
    }))
    this.draft = ''
    if (this.box) this.box.value = ''
  }

  private stanceLine(): TemplateResult {
    const dir = this.directory
    if (this.disabledReason) return html`<p class="stance" data-stance="disabled" role="status">${this.disabledReason}</p>`
    if (this.thread?.waitingOn) {
      return html`<p class="stance" data-stance="waiting"><span class="tag warning">waiting</span>The thread is waiting for a person. Reply here to continue.</p>`
    }
    const s = this.stance()
    const who = (a: GvAddressing) => a.agent.displayName
    if (s.stance === 'none') {
      return html`<p class="stance">${this.thread ? 'Mention an agent with @ to ask it.' : 'Mention an agent with @ to start a thread with it.'}</p>`
    }
    if (s.stance === 'room') {
      return html`<p class="stance" data-stance="drive"><span class="tag accent">you drive</span>Starts a thread. ${names(s.addressing.map(who))} ${s.addressing.length === 1 ? 'answers' : 'answer'} you; anyone else’s messages to ${s.addressing.length === 1 ? 'it' : 'them'} are chimes.</p>`
    }
    if (s.stance === 'drive') {
      const created = s.addressing.filter(a => a.creates)
      return html`<p class="stance" data-stance="drive"><span class="tag accent">you drive</span>${names(s.addressing.map(who))} ${s.addressing.length === 1 ? 'continues' : 'continue'} your session${created.length ? `; ${names(created.map(who))} ${created.length === 1 ? 'joins' : 'join'} the thread` : ''}.</p>`
    }
    const chimes = s.addressing.filter(a => a.kind === 'chime')
    const drivers = [...new Set(chimes.map(a => a.driver))].map(id => (dir ? personName(dir, id) : id))
    return html`<p class="stance" data-stance="chime"><span class="tag info">chime</span>${names(drivers)} ${drivers.length === 1 ? 'drives' : 'drive'} this thread. Your message reaches ${names(chimes.map(who))} as a chime; ${chimes.length === 1 ? 'it' : 'they'} may answer or let it be.</p>`
  }

  render(): TemplateResult {
    const list = this.candidates()
    const listOpen = !!this.query
    const activeId = listOpen && list.length ? `opt-${this.active}` : ''
    const dir = this.directory
    return html`<div class="composer">
      ${this.stanceLine()}
      ${listOpen ? html`<div role="listbox" id="mentions" aria-label="Agents to mention">
        ${list.length ? list.map((agent, i) => html`<div role="option" id=${`opt-${i}`} aria-selected=${String(i === this.active)}
            @mousedown=${(e: Event) => { e.preventDefault(); this.pick(agent) }}>
            <gv-agent-chip .agent=${agent} .mode=${dir ? modeByIri(dir, agent.defaultModeIri) : null} size="sm"></gv-agent-chip>
            <span class="opt-note">${this.thread?.sessions.some(s => s.agentUri === agent.agentUri) ? 'in this thread' : 'joins the thread'}</span>
          </div>`) : html`<p class="empty">No agent in this room is called “${this.query!.query}”.</p>`}
      </div>` : nothing}
      <div class="row">
        <label class="visually-hidden" for="box">${this.thread ? 'Reply in this thread' : 'Message the room'}</label>
        <textarea id="box" rows="1" .value=${this.draft}
          placeholder=${this.thread?.waitingOn ? 'Reply here to continue' : this.thread ? 'Reply in the thread' : 'Start a thread: @ an agent'}
          role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded=${String(listOpen)} aria-controls="mentions"
          aria-activedescendant=${activeId || nothing} aria-describedby="hint"
          ?disabled=${!!this.disabledReason}
          @input=${this.onInput} @keydown=${this.onKeyDown} @blur=${() => { this.query = null }}></textarea>
        <button class="primary send" type="button" ?disabled=${!this.draft.trim() || !!this.disabledReason} @click=${() => this.send()}>Send</button>
      </div>
      <p class="hint" id="hint">Enter sends · Shift+Enter for a new line · @ to mention an agent</p>
    </div>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-composer': GvComposer } }
