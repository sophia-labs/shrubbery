/**
 * The room and the room list, as panes:
 *   - gv-thread-card: one thread in the lobby: what it is about, who started it, which agents are in
 *     it, its state and its last line. A button: `gv-thread-open`.
 *   - gv-room-lobby: a room as a lobby of thread cards, threads that want a person first, and a
 *     composer that starts a new thread.
 *   - gv-room-list: the rooms of a space, with how many threads want a person (`gv-room-open`).
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import '@shrubbery/components/avatar'
import { baseStyles } from './styles.js'
import { formatClock, type GvClock } from './model/format.js'
import { personName } from './model/directory.js'
import { THREAD_STATE_WORDS, orderThreads, roomAttention, summarizeThread, type GvRoom, type GvThreadSummary } from './model/room.js'
import type { GvDirectory, GvUserId } from './model/types.js'
import './gv-agent-mark.js'
import './gv-composer.js'

export interface GvThreadOpenDetail { readonly threadKey: string }
export interface GvRoomOpenDetail { readonly roomId: string }

@customElement('gv-thread-card')
export class GvThreadCard extends SkinAware(LitElement) {
  @property({ attribute: false }) summary: GvThreadSummary | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  @property({ type: Boolean, reflect: true }) selected = false
  @property({ attribute: false }) clock: GvClock = {}

  static styles = [baseStyles, css`
    :host { display: block; }
    button.card {
      display: grid; gap: 6px; width: 100%; padding: 10px 12px; text-align: left; min-height: 0;
      border-radius: var(--mn-radius-lg, 10px); border: 1px solid var(--mn-color-border-subtle, #dfe5e1);
      background: var(--mn-color-surface-raised, #fff);
    }
    :host([selected]) button.card { border-color: var(--mn-color-border-accent, #9cc4ae); background: var(--mn-color-interactive-selected, var(--mn-color-surface-selected, #e4efe8)); }
    .top { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .title { flex: 1; min-width: 0; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .time { flex: none; color: var(--mn-color-text-tertiary, #6b746e); font-size: var(--mn-text-xs, 12px); }
    .who { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary, #56615a); }
    .marks { display: inline-flex; }
    .marks gv-agent-mark + gv-agent-mark { margin-left: -5px; }
    .last { font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary, #56615a); overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .last strong { color: var(--mn-color-text-primary, #1c2420); font-weight: 600; }
    .state[data-state='waiting'], .state[data-state='needs-approval'] { border-color: var(--mn-color-warning-border, #e8cf95); background: var(--mn-color-warning-surface, #fff7e3); color: var(--mn-color-text-warning, #7a5412); }
    .state[data-state='running'] { border-color: var(--mn-color-border-accent, #9cc4ae); background: var(--mn-color-surface-accent, #eaf4ee); color: var(--mn-color-text-accent-strong, #24543d); }
    .state[data-state='spent'] { border-color: var(--mn-color-danger-border, #e3a5a0); color: var(--mn-color-text-danger, #a3302a); }
  `]

  render(): TemplateResult {
    const s = this.summary
    const dir = this.directory
    if (!s || !dir) return html``
    return html`<button class="card" type="button" aria-current=${this.selected ? 'true' : 'false'}
        @click=${() => this.dispatchEvent(new CustomEvent<GvThreadOpenDetail>('gv-thread-open', { detail: { threadKey: s.threadKey }, bubbles: true, composed: true }))}>
      <span class="top"><span class="title">${s.title}</span>${s.lastLine ? html`<span class="time">${formatClock(s.lastLine.ts, this.clock)}</span>` : nothing}</span>
      <span class="who">
        <span class="marks" aria-hidden="true">${s.agents.map(a => html`<gv-agent-mark .agent=${a} size="xs"></gv-agent-mark>`)}</span>
        <span>${s.agents.map(a => a.displayName).join(', ')} · started by ${personName(dir, s.startedBy)}</span>
        <span class="tag state" data-state=${s.state}>${THREAD_STATE_WORDS[s.state]}</span>
      </span>
      ${s.lastLine ? html`<span class="last"><strong>${s.lastLine.who}:</strong> ${s.lastLine.text}</span>` : nothing}
    </button>`
  }
}

@customElement('gv-room-lobby')
export class GvRoomLobby extends SkinAware(LitElement) {
  @property({ attribute: false }) room: GvRoom | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  @property({ type: String }) me: GvUserId = ''
  @property({ type: String, attribute: 'selected-thread' }) selectedThread = ''
  @property({ attribute: false }) clock: GvClock = {}

  static styles = [baseStyles, css`
    :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--mn-color-surface-panel, var(--mn-color-surface-base, #fbfcfb)); }
    header { flex: none; padding: 12px 16px; border-bottom: 1px solid var(--mn-color-border-subtle, #dfe5e1); display: grid; gap: 2px; }
    h2 { font: 650 var(--mn-text-lg, 18px) / 1.2 var(--mn-font-display, Georgia, serif); }
    .list { flex: 1; min-height: 0; overflow: auto; padding: 10px; display: grid; align-content: start; gap: 8px; }
    .empty { padding: 20px; text-align: center; }
    gv-composer { flex: none; }
  `]

  render(): TemplateResult {
    const room = this.room
    const dir = this.directory
    if (!room || !dir) return html`<p class="muted empty">Choose a room.</p>`
    const summaries = orderThreads(room.threads.map(t => summarizeThread(t, dir)))
    return html`<header>
        <span class="eyebrow">${room.space}</span>
        <h2>${room.name}</h2>
        ${room.topic ? html`<p class="muted">${room.topic}</p>` : nothing}
      </header>
      <ul class="list" aria-label=${`Threads in ${room.name}`}>
        ${summaries.length ? repeat(summaries, s => s.threadKey, s => html`<li><gv-thread-card .summary=${s} .directory=${dir} .clock=${this.clock} ?selected=${s.threadKey === this.selectedThread}></gv-thread-card></li>`)
          : html`<li class="empty muted">No threads yet. Mention an agent below to start one.</li>`}
      </ul>
      <gv-composer .directory=${dir} .thread=${null} me=${this.me}></gv-composer>`
  }
}

@customElement('gv-room-list')
export class GvRoomList extends SkinAware(LitElement) {
  @property({ attribute: false }) rooms: readonly GvRoom[] = []
  @property({ type: String, attribute: 'selected-room' }) selectedRoom = ''

  static styles = [baseStyles, css`
    :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--mn-color-surface-chrome, var(--mn-color-surface-panel, #f7f9f8)); }
    .spaces { flex: 1; min-height: 0; overflow: auto; }
    header { flex: none; padding: 14px 14px 8px; }
    h2 { font: 650 var(--mn-text-md, 15px) / 1.2 var(--mn-font-display, Georgia, serif); }
    nav { flex: 1; overflow: auto; padding: 4px 8px 12px; }
    ul { display: grid; gap: 2px; }
    button.room {
      display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
      border-color: transparent; background: transparent; min-height: 36px;
    }
    button.room[aria-current='true'] { background: var(--mn-color-interactive-selected, var(--mn-color-surface-selected, #e4efe8)); font-weight: 650; }
    .hash { color: var(--mn-color-text-tertiary, #6b746e); }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .count { flex: none; min-width: 20px; padding: 0 6px; border-radius: 999px; text-align: center; font-size: var(--mn-text-2xs, 10px); font-weight: 700; line-height: 18px; background: var(--mn-color-warning-surface, #fff7e3); color: var(--mn-color-text-warning, #7a5412); border: 1px solid var(--mn-color-warning-border, #e8cf95); }
  `]

  render(): TemplateResult {
    const spaces = [...new Set(this.rooms.map(r => r.space))]
    return html`<div class="spaces">${spaces.map(space => html`<header><span class="eyebrow">Space</span><h2>${space}</h2></header>
      <nav aria-label=${`Rooms in ${space}`}><ul>${this.rooms.filter(r => r.space === space).map(room => {
        const n = roomAttention(room)
        return html`<li><button class="room" type="button" aria-current=${room.roomId === this.selectedRoom ? 'true' : 'false'}
            @click=${() => this.dispatchEvent(new CustomEvent<GvRoomOpenDetail>('gv-room-open', { detail: { roomId: room.roomId }, bubbles: true, composed: true }))}>
          <span class="hash" aria-hidden="true">#</span><span class="name">${room.name}</span>
          ${n ? html`<span class="count" title=${`${n} ${n === 1 ? 'thread wants' : 'threads want'} a person`}>${n}<span class="visually-hidden"> ${n === 1 ? 'thread wants' : 'threads want'} a person</span></span>` : nothing}
        </button></li>`
      })}</ul></nav>`)}</div>`
  }
}

declare global {
  interface HTMLElementTagNameMap { 'gv-thread-card': GvThreadCard; 'gv-room-lobby': GvRoomLobby; 'gv-room-list': GvRoomList }
}
