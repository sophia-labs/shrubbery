/**
 * The services behind chat, and what they keep:
 *   - gv-status-strip: chat server, Grapevine, Sophia Compute, and "this computer only".
 *   - gv-first-run: the first run's screens: the server name (fixed for ever at the first start),
 *     Grapevine's consent, the run-records consent, and what to do next (`gv-first-run`).
 *   - gv-what-is-kept: what is recorded, whether run records are kept, and who can read it.
 * Every line follows Grapevine's first-run document; nothing here claims a hosted service.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { baseStyles } from './styles.js'
import { statusItems, type GvServices } from './model/room.js'

@customElement('gv-status-strip')
export class GvStatusStrip extends SkinAware(LitElement) {
  @property({ attribute: false }) services: GvServices | null = null

  static styles = [baseStyles, css`
    :host { display: block; }
    .strip {
      display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; padding: 6px 12px;
      border-top: 1px solid var(--mn-color-border-subtle, #dfe5e1);
      background: var(--mn-color-surface-chrome, var(--mn-color-surface-panel, #f7f9f8));
      font-size: var(--mn-text-xs, 12px);
    }
    .item { display: inline-flex; align-items: center; gap: 6px; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mn-color-text-tertiary, #6b746e); flex: none; }
    .item[data-tone='ok'] .dot { background: var(--mn-color-success, var(--mn-color-accent, #3b7d5c)); }
    .item[data-tone='warn'] .dot { background: var(--mn-color-warning, #c28a1e); }
    .item[data-tone='bad'] .dot { background: var(--mn-color-danger, #b9382f); }
    .item[data-tone='off'] .dot { background: transparent; border: 1.5px solid var(--mn-color-text-tertiary, #6b746e); }
    .word { color: var(--mn-color-text-secondary, #56615a); }
    .local { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--mn-color-text-secondary, #56615a); }
    .local svg { width: 12px; height: 12px; }
  `]

  render(): TemplateResult {
    const s = this.services
    if (!s) return html``
    return html`<div class="strip" role="status" aria-label="Chat services">
      ${statusItems(s).map(item => html`<span class="item" data-tone=${item.tone} title=${item.detail}>
        <span class="dot" aria-hidden="true"></span><span>${item.label}</span><span class="word">${item.word}</span>
        <span class="visually-hidden">. ${item.detail}</span></span>`)}
      <span class="local" title="Every address is on 127.0.0.1 and the chat server's federation is off.">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>
        ${s.chatServer.federationOff ? 'This computer only' : 'Federation is on'}
      </span>
    </div>`
  }
}

export type GvFirstRunStep = 'server-name' | 'grapevine' | 'records' | 'done'

export interface GvFirstRunDetail {
  readonly step: GvFirstRunStep
  readonly answer: 'yes' | 'no' | 'name'
  /** The chosen server name, on the server-name step. */
  readonly value?: string
}

@customElement('gv-first-run')
export class GvFirstRun extends SkinAware(LitElement) {
  @property({ type: String }) step: GvFirstRunStep = 'server-name'
  @property({ attribute: false }) services: GvServices | null = null
  /** The chat server has started once: its name is shown, not asked. */
  @property({ type: Boolean, attribute: 'name-fixed' }) nameFixed = false
  @state() private name = ''

  static styles = [baseStyles, css`
    :host { display: block; container-type: inline-size; }
    .screen { max-width: 620px; margin: 0 auto; padding: 28px 20px; display: grid; gap: 16px; }
    .steps { display: flex; gap: 6px; }
    .steps span { flex: 1; height: 4px; border-radius: 999px; background: var(--mn-color-surface-sunken, #e9eeeb); }
    .steps span[data-on='true'] { background: var(--mn-color-accent, #3b7d5c); }
    h1 { font: 650 clamp(22px, 4vw, 30px) / 1.2 var(--mn-font-display, Georgia, serif); color: var(--mn-color-text-title, var(--mn-color-text-primary, #1c2420)); }
    .ask { font: 600 var(--mn-text-md, 15px) / 1.5 var(--mn-font-prose, var(--mn-font-chrome, system-ui)); padding: 14px 16px; border-radius: var(--mn-radius-lg, 10px); background: var(--mn-color-surface-raised, #fff); border: 1px solid var(--mn-color-border-default, #cfd6d1); }
    .warning { display: grid; gap: 4px; padding: 12px 14px; border-radius: var(--mn-radius-lg, 10px); border: 1px solid var(--mn-color-warning-border, #e8cf95); background: var(--mn-color-warning-surface, #fff7e3); color: var(--mn-color-text-warning, #7a5412); }
    .warning strong { font-size: var(--mn-text-md, 15px); }
    ul.points { display: grid; gap: 6px; }
    ul.points li { padding-left: 16px; position: relative; }
    ul.points li::before { content: ''; position: absolute; left: 2px; top: 0.6em; width: 6px; height: 6px; border-radius: 50%; background: var(--mn-color-text-tertiary, #6b746e); }
    label { display: grid; gap: 6px; font-weight: 600; }
    input { font: var(--mn-text-base, 14px) / 1.4 var(--mn-font-mono, ui-monospace, monospace); padding: 9px 11px; border-radius: var(--mn-radius-control, 6px); border: 1px solid var(--mn-color-border-default, #cfd6d1); background: var(--mn-color-surface-raised, #fff); color: inherit; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    .actions button { min-height: 40px; }
    dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 14px; }
    dt { color: var(--mn-color-text-tertiary, #6b746e); }
    @container (max-width: 480px) { dl { grid-template-columns: minmax(0, 1fr); } dd { margin-bottom: 6px; } }
  `]

  private answer(answer: GvFirstRunDetail['answer'], value?: string): void {
    this.dispatchEvent(new CustomEvent<GvFirstRunDetail>('gv-first-run', { detail: { step: this.step, answer, ...(value ? { value } : {}) }, bubbles: true, composed: true }))
  }

  private progress(): TemplateResult {
    const order: GvFirstRunStep[] = ['server-name', 'grapevine', 'records', 'done']
    const at = order.indexOf(this.step)
    return html`<div class="steps" aria-label=${`Step ${at + 1} of ${order.length}`}>${order.map((_, i) => html`<span data-on=${String(i <= at)}></span>`)}</div>`
  }

  private body(): TemplateResult {
    const s = this.services
    const server = s?.chatServer.serverName || 'sophia.localhost'
    const graph = s?.graph ?? 'grapevine'
    switch (this.step) {
      case 'server-name': {
        if (this.nameFixed) {
          return html`<h1>Your chat server is called ${server}</h1>
            <p class="muted">It was named at its first start, and the name is part of every user id and room id, so it is shown here and not asked again.</p>
            <div class="actions"><button class="primary" type="button" @click=${() => this.answer('yes')}>Go on</button></div>`
        }
        const value = this.name || server
        return html`<h1>Name your chat server</h1>
          <p>Chat runs on a Matrix server on this computer. Its name becomes part of every user id and room id: your user will be <code>@owner:${value}</code>.</p>
          <div class="warning" role="note"><strong>The chat server’s name is fixed forever at the first start.</strong><span>It cannot be changed afterwards. If you want another name, choose it now.</span></div>
          <label for="name">Server name<input id="name" .value=${value} spellcheck="false" autocomplete="off" @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value.trim() }} /></label>
          <div class="actions">
            <button class="primary" type="button" @click=${() => this.answer('name', value)}>Start the chat server as ${value}</button>
          </div>
          <p class="quiet">The address a Matrix app uses (port 8008 by default) is not fixed; you can change it at any time.</p>`
      }
      case 'grapevine':
        return html`<h1>Let Grapevine answer in your rooms?</h1>
          <p class="ask">Grapevine will write the chat into the graph <code>${graph}</code> and ask its agents to answer. Allow?</p>
          <ul class="points">
            <li>Every message becomes testimony in that graph: who said it, and when.</li>
            <li>Grapevine gets a narrow grant on that one graph, and nothing else. This consent is its only credential; no token is made.</li>
            <li>Agents answer only when they are mentioned, under the conduct rules in the graph.</li>
            <li>Everything stays on this computer. The chat server does not federate.</li>
          </ul>
          <div class="actions"><button class="primary" type="button" @click=${() => this.answer('yes')}>Allow</button><button type="button" @click=${() => this.answer('no')}>Not now</button></div>
          <p class="quiet">If you say not now, the chat server still runs, but nothing answers in it and nothing is written into the graph.</p>`
      case 'records':
        return html`<h1>Keep a record of each turn?</h1>
          <p class="ask">Sophia Compute can file a record of each turn in the graph <code>${graph}</code>: who answered, when, with which model and how many turns. Never the words again. Allow?</p>
          <ul class="points">
            <li>The words are already kept, once, as the conversation. The records say only who did what.</li>
            <li>They let a profile say when an agent was last active, and let you audit a mode.</li>
            <li>Without them, chat works the same.</li>
          </ul>
          <div class="actions"><button class="primary" type="button" @click=${() => this.answer('yes')}>Keep records</button><button type="button" @click=${() => this.answer('no')}>No records</button></div>`
      case 'done':
        return html`<h1>Chat is on</h1>
          <dl>
            <dt>Your chat user</dt><dd><code>${s?.owner ?? `@owner:${server}`}</code>. Its first password is in a file only you can read; change it in your Matrix app.</dd>
            <dt>Matrix app address</dt><dd><code>${s?.chatServer.clientUrl ?? 'http://127.0.0.1:8008'}</code>, on this computer</dd>
            <dt>Where to talk</dt><dd>In the space Sophia, the room General: mention an agent to ask it. It answers in a thread.</dd>
            <dt>Server name</dt><dd><code>${server}</code>, fixed forever.</dd>
            <dt>Reach</dt><dd>Chat is reachable from this computer only.</dd>
            ${s && !s.modelKey ? html`<dt>Model key</dt><dd>None yet: a program answers and says so. Set yours with <code>gardend chat key set</code>.</dd>` : nothing}
          </dl>
          <div class="actions"><button class="primary" type="button" @click=${() => this.answer('yes')}>Open General</button></div>`
    }
  }

  render(): TemplateResult {
    return html`<section class="screen" aria-label="Turning chat on">${this.progress()}${this.body()}</section>`
  }
}

@customElement('gv-what-is-kept')
export class GvWhatIsKept extends SkinAware(LitElement) {
  @property({ attribute: false }) services: GvServices | null = null

  static styles = [baseStyles, css`
    :host { display: block; }
    .panel { display: grid; gap: 14px; max-width: 680px; padding: 18px 20px; }
    h2 { font: 650 var(--mn-text-lg, 18px) / 1.2 var(--mn-font-display, Georgia, serif); }
    h3 { font: 650 var(--mn-text-sm, 13px) / 1.3 var(--mn-font-chrome, system-ui); margin-bottom: 3px; }
    .qa { display: grid; gap: 12px; }
    .qa > div { padding-bottom: 12px; border-bottom: 1px solid var(--mn-color-border-subtle, #dfe5e1); }
    .answer { font-size: var(--mn-text-sm, 13px); }
    .yes { color: var(--mn-color-text-success, var(--mn-color-text-accent-strong, #24543d)); font-weight: 650; }
    .no { color: var(--mn-color-text-secondary, #56615a); font-weight: 650; }
  `]

  render(): TemplateResult {
    const s = this.services
    const graph = s?.graph ?? 'grapevine'
    return html`<section class="panel" aria-label="What is kept">
      <h2>What is kept</h2>
      <div class="qa">
        <div><h3>What is recorded?</h3><p class="answer">Every message, as testimony in the graph <code>${graph}</code>: who said it and when. The chat server and Grapevine keep their own copy of the conversation, on this computer. When a conduct rule stops a thread, the stop is recorded too: the rule, its limit and count, the thread, the agents and the time.</p></div>
        <div><h3>Are run records kept?</h3><p class="answer">${s?.recordsConsent
          ? html`<span class="yes">Yes</span>, you allowed it: for each turn, who answered, when, with which model and how many turns. Never the words again.`
          : html`<span class="no">No.</span> Sophia Compute files nothing about turns. You can allow it later; chat works the same either way.`}</p></div>
        <div><h3>Who can read it?</h3><p class="answer">You, on this computer. A Matrix app on this computer that signs in as someone in the room sees that room. Agents read the threads they answer in, through their mode. Nobody elsewhere: every address is on this computer and the chat server does not federate.</p></div>
        <div><h3>Where do the words go when a model answers?</h3><p class="answer">${s?.modelKey
          ? 'When an agent answers with a model, the messages it reads for that turn go to the model provider of your key, through Sophia Compute. The key stays with Sophia Compute: never in the graph, never with Grapevine.'
          : 'Nowhere: no model key is set, so a program answers and nothing leaves this computer. If you set a key, the messages an agent reads for a turn go to that key’s model provider.'}</p></div>
        <div><h3>If I turn chat off?</h3><p class="answer">The conversation stays: in the graph, in the chat server’s files and in Grapevine’s ledger. Removing chat entirely means deleting those, which deletes the history; you will be asked first.</p></div>
      </div>
    </section>`
  }
}

declare global {
  interface HTMLElementTagNameMap { 'gv-status-strip': GvStatusStrip; 'gv-first-run': GvFirstRun; 'gv-what-is-kept': GvWhatIsKept }
}
