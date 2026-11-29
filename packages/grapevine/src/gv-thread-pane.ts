/**
 * gv-thread-pane: one open thread as a pane another app can host on its own: the session header,
 * the messages (scrolling) and the composer. It routes the breaker notice's Continue to the
 * composer; every other intent (`gv-send`, `gv-stop`, `gv-approval`, `gv-agent-open`) bubbles to
 * the host.
 */

import { LitElement, css, html, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, query } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { readBudget } from './model/budget.js'
import type { GvClock } from './model/format.js'
import type { GvDirectory, GvThread, GvUserId } from './model/types.js'
import type { GvComposer } from './gv-composer.js'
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
  @query('gv-composer') private composer!: GvComposer

  static styles = css`
    :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; background: var(--mn-color-surface-base, #fbfcfb); }
    .scroll { flex: 1; min-height: 0; overflow: auto; }
    gv-session-header, gv-composer { flex: none; }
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

  private onContinue(): void {
    this.composer?.focusComposer()
  }

  render(): TemplateResult {
    const thread = this.thread
    const spent = thread?.sessions.length && thread.sessions.every(s => readBudget(s.budget).level === 'spent')
    return html`
      <gv-session-header .thread=${thread} .directory=${this.directory} me=${this.me} .clock=${this.clock} thread-title=${thread ? threadTitle(thread) : ''}></gv-session-header>
      <div class="scroll" @gv-continue=${this.onContinue}>
        <gv-thread-view .thread=${thread} .directory=${this.directory} me=${this.me} .clock=${this.clock} .expanded=${this.expanded}></gv-thread-view>
      </div>
      <gv-composer .directory=${this.directory} .thread=${thread} me=${this.me} draft=${this.draft}
        disabled-reason=${spent ? 'This thread’s budget is spent. Start a new thread in the room to go on.' : ''}></gv-composer>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-thread-pane': GvThreadPane } }
