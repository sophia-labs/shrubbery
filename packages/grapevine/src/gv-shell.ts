/**
 * gv-shell: Grapevine's three columns: the rooms, the open room's threads, and the open thread. On a
 * phone they collapse to one at a time, with a back button; at middle widths the rooms fold behind a
 * button. Each column is a pane another app can host on its own (gv-room-list, gv-room-lobby,
 * gv-thread-pane); the shell only arranges them and keeps which is open. The status strip runs along
 * the bottom.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import type { GvClock } from './model/format.js'
import type { GvAgentProfile } from './model/profile.js'
import type { GvRoom, GvServices } from './model/room.js'
import type { GvDirectory, GvUserId } from './model/types.js'
import { threadTitle } from './gv-thread-pane.js'
import type { GvRoomOpenDetail, GvThreadOpenDetail } from './gv-room.js'
import './gv-room.js'
import './gv-thread-pane.js'
import './gv-status.js'

export type GvShellView = 'rooms' | 'threads' | 'thread'

@customElement('gv-shell')
export class GvShell extends SkinAware(LitElement) {
  @property({ attribute: false }) rooms: readonly GvRoom[] = []
  @property({ attribute: false }) directory: GvDirectory | null = null
  @property({ attribute: false }) services: GvServices | null = null
  @property({ attribute: false }) profiles: Readonly<Record<string, GvAgentProfile>> = {}
  @property({ type: String }) me: GvUserId = ''
  @property({ type: String, attribute: 'room-id' }) roomId = ''
  @property({ type: String, attribute: 'thread-key' }) threadKey = ''
  /** Which column a phone shows. */
  @property({ type: String, reflect: true }) view: GvShellView = 'thread'
  @property({ attribute: false }) clock: GvClock = {}
  @property({ type: Number }) now = 0
  @state() private roomsOpen = false

  static styles = [baseStyles, css`
    :host { display: block; height: 100%; min-height: 0; container-type: size; background: var(--mn-color-surface-base, #fbfcfb); }
    .shell { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; height: 100%; }
    .columns { display: grid; grid-template-columns: 220px minmax(280px, 340px) minmax(0, 1fr); min-height: 0; }
    .col { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-right: 1px solid var(--mn-color-border-subtle, #dfe5e1); }
    .col > * { flex: 1; min-height: 0; }
    .col:last-child { border-right: 0; }
    .bar { display: none; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--mn-color-border-subtle, #dfe5e1); background: var(--mn-color-surface-chrome, var(--mn-color-surface-panel, #f7f9f8)); }
    .bar .where { flex: 1; min-width: 0; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar button { min-height: 36px; }
    .bar .narrow, .bar .back { display: none; }
    @container (max-width: 1100px) {
      .bar { display: flex; }
      .columns { grid-template-columns: minmax(260px, 320px) minmax(0, 1fr); }
      .col.rooms { display: none; }
      .shell[data-rooms-open] .col.rooms { display: flex; }
      .shell[data-rooms-open] .col.lobby { display: none; }
    }
    @container (max-width: 720px) {
      .bar .narrow, .bar .back { display: inline-flex; align-items: center; }
      .bar .narrow { display: block; }
      .bar .wide { display: none; }
      :host([view='rooms']) .rooms-toggle { display: none; }
      .columns { grid-template-columns: minmax(0, 1fr); }
      .col { border-right: 0; }
      .col.rooms, .col.lobby, .col.thread { display: none; }
      :host([view='rooms']) .col.rooms, :host([view='threads']) .col.lobby, :host([view='thread']) .col.thread { display: flex; }
      .shell[data-rooms-open] .col.lobby { display: none; }
    }
  `]

  private room(): GvRoom | null {
    return this.rooms.find(r => r.roomId === this.roomId) ?? this.rooms[0] ?? null
  }

  private onRoom(e: CustomEvent<GvRoomOpenDetail>): void {
    this.roomId = e.detail.roomId
    this.roomsOpen = false
    this.view = 'threads'
  }

  private onThread(e: CustomEvent<GvThreadOpenDetail>): void {
    this.threadKey = e.detail.threadKey
    this.view = 'thread'
  }

  private back(): void {
    if (this.roomsOpen) { this.roomsOpen = false; return }
    this.view = this.view === 'thread' ? 'threads' : 'rooms'
  }

  render(): TemplateResult {
    const room = this.room()
    const thread = room?.threads.find(t => t.threadKey === this.threadKey) ?? null
    const narrowTitle = this.roomsOpen || this.view === 'rooms' ? 'Rooms' : this.view === 'thread' && thread ? threadTitle(thread) : room ? `# ${room.name}` : ''
    return html`<div class="shell" ?data-rooms-open=${this.roomsOpen}>
      <nav class="bar" aria-label="Grapevine navigation">
        ${this.view !== 'rooms' || this.roomsOpen ? html`<button class="back" type="button" @click=${this.back} aria-label="Back">‹ Back</button>` : nothing}
        <span class="where narrow">${narrowTitle}</span>
        <span class="where wide">${this.roomsOpen ? 'Rooms' : room ? `# ${room.name}` : ''}</span>
        <button class="rooms-toggle" type="button" aria-expanded=${String(this.roomsOpen)} @click=${() => { this.roomsOpen = !this.roomsOpen }}>Rooms</button>
      </nav>
      <div class="columns" @gv-room-open=${this.onRoom} @gv-thread-open=${this.onThread}>
        <section class="col rooms" aria-label="Rooms"><gv-room-list .rooms=${this.rooms} selected-room=${room?.roomId ?? ''}></gv-room-list></section>
        <section class="col lobby" aria-label="Threads"><gv-room-lobby .room=${room} .directory=${this.directory} me=${this.me} selected-thread=${this.threadKey} .clock=${this.clock}></gv-room-lobby></section>
        <section class="col thread" aria-label="Thread">${thread
          ? html`<gv-thread-pane .thread=${thread} .directory=${this.directory} me=${this.me} .clock=${this.clock} .profiles=${this.profiles} .now=${this.now}></gv-thread-pane>`
          : html`<p class="muted" style="padding:24px">Choose a thread, or mention an agent in the room to start one.</p>`}</section>
      </div>
      <gv-status-strip .services=${this.services}></gv-status-strip>
    </div>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-shell': GvShell } }
