/**
 * gv-thread-pane: one open thread as a pane another app can host on its own: the session header,
 * the messages (scrolling) and the composer. It routes the breaker notice's Continue to the
 * composer; every other intent (`gv-send`, `gv-stop`, `gv-approval`, `gv-agent-open`) bubbles to
 * the host.
 */

import { LitElement, css, html, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, query, state } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { readBudget } from './model/budget.js'
import type { GvClock } from './model/format.js'
import type { GvDirectory, GvThread, GvUserId } from './model/types.js'
import type { GvComposer } from './gv-composer.js'
import type { GvAgentOpenDetail } from './gv-agent-chip.js'
import type { GvAgentProfile } from './model/profile.js'
import { agentByUri, modeByIri } from './model/directory.js'
import './gv-agent-card.js'
import './gv-session-header.js'
import './gv-thread-view.js'
import './gv-composer.js'

/** The thread's title: its root message's first line, shortened. */
export function threadTitle(thread: GvThread): string {
  const root = thread.items.find(item => 'eventId' in item && item.eventId === thread.rootEventId) ?? thread.items[0]
  const text = root && 'text' in root ? root.text : ''
  const line = text.split('\n')[0]!.trim()
  return line.length > 90 ? `${line.slice(0, 88).trimEnd()}…` : line
}

@customElement('gv-thread-pane')
export class GvThreadPane extends SkinAware(LitElement) {
  @property({ attribute: false }) thread: GvThread | null = null
  @property({ attribute: false }) directory: GvDirectory | null = null
  @property({ type: String }) me: GvUserId = ''
  @property({ attribute: false }) clock: GvClock = {}
  @property({ type: String }) draft = ''
  @property({ attribute: false }) expanded: readonly string[] = []
  /** Profiles by agent URI: when given, an agent's chip opens its card over the pane. */
  @property({ attribute: false }) profiles: Readonly<Record<string, GvAgentProfile>> = {}
  @property({ type: Number }) now = 0
  @query('gv-composer') private composer!: GvComposer
  @state() private card: { agentUri: string; top: number; left: number; anchor: HTMLElement } | null = null

  static styles = css`
    :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--mn-color-surface-base, #fbfcfb); }
    .scroll { flex: 1; min-height: 0; overflow: auto; }
    :host { position: relative; }
    gv-session-header, gv-composer { flex: none; }
    .card-layer { position: absolute; z-index: 5; }
  `

  /** Open at the newest message, or at the first opened turn when a host restores one. */
  protected async updated(changed: PropertyValues<this>): Promise<void> {
    if (!changed.has('thread') && !changed.has('expanded')) return
    const view = this.renderRoot.querySelector('gv-thread-view')
    await view?.updateComplete
    const scroller = this.renderRoot.querySelector<HTMLElement>('.scroll')
    if (!scroller) return
    const first = this.expanded[0]
    const target = first ? view?.shadowRoot?.querySelector<HTMLElement>(`[id="turn-${CSS.escape(first)}"]`)?.closest('li') : null
    if (target) {
      await new Promise(requestAnimationFrame)
      scroller.scrollTop = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 8
    } else {
      scroller.scrollTop = scroller.scrollHeight
    }
  }

  private openCard(event: CustomEvent<GvAgentOpenDetail>): void {
    if (!this.profiles[event.detail.agentUri] && !this.directory) return
    const host = this.getBoundingClientRect()
    const at = event.detail.anchor.getBoundingClientRect()
    const width = Math.min(340, host.width - 24)
    const left = Math.max(12, Math.min(at.left - host.left, host.width - width - 12))
    const below = at.bottom - host.top + 6
    const top = below + 300 > host.height ? Math.max(12, at.top - host.top - 300) : below
    this.card = { agentUri: event.detail.agentUri, top, left, anchor: event.detail.anchor }
    this.updateComplete.then(() => this.renderRoot.querySelector('gv-agent-card')?.shadowRoot?.querySelector<HTMLElement>('button.primary')?.focus())
  }

  private closeCard(): void {
    const anchor = this.card?.anchor
    this.card = null
    anchor?.focus()
  }

  private onContinue(): void {
    this.composer?.focusComposer()
  }

  private cardLayer(): TemplateResult {
    const c = this.card
    const dir = this.directory
    if (!c || !dir) return html``
    const agent = agentByUri(dir, c.agentUri)
    const session = this.thread?.sessions.find(s => s.agentUri === c.agentUri)
    return html`<div class="card-layer" style=${`top:${c.top}px;left:${c.left}px`} @gv-card-close=${this.closeCard} @gv-profile-open=${() => { this.card = null }}>
      <gv-agent-card .agent=${agent} .profile=${this.profiles[c.agentUri] ?? null} .mode=${modeByIri(dir, session?.modeIri ?? agent?.defaultModeIri)} .now=${this.now}></gv-agent-card>
    </div>`
  }

  connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('pointerdown', this.outside)
  }

  disconnectedCallback(): void {
    this.removeEventListener('pointerdown', this.outside)
    super.disconnectedCallback()
  }

  private outside = (event: Event): void => {
    if (!this.card) return
    const path = event.composedPath()
    if (!path.some(n => n instanceof HTMLElement && n.classList?.contains('card-layer')) && !path.includes(this.card.anchor)) this.card = null
  }

  render(): TemplateResult {
    const thread = this.thread
    const spent = thread?.sessions.length && thread.sessions.every(s => readBudget(s.budget).level === 'spent')
    return html`
      <gv-session-header @gv-agent-open=${this.openCard} .thread=${thread} .directory=${this.directory} me=${this.me} .clock=${this.clock} thread-title=${thread ? threadTitle(thread) : ''}></gv-session-header>
      <div class="scroll" @gv-continue=${this.onContinue} @gv-agent-open=${this.openCard}>
        <gv-thread-view .thread=${thread} .directory=${this.directory} me=${this.me} .clock=${this.clock} .expanded=${this.expanded}></gv-thread-view>
      </div>
      <gv-composer .directory=${this.directory} .thread=${thread} me=${this.me} draft=${this.draft}
        disabled-reason=${spent ? 'This thread’s budget is spent. Start a new thread in the room to go on.' : ''}></gv-composer>
      ${this.cardLayer()}`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-thread-pane': GvThreadPane } }
