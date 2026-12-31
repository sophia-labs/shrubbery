import { sign as uiSign } from '../sign.js'
/**
 * sh-leaf-head: the strip above a leaf docked in the shell. It is drawn from
 * what the leaf says in its `LeafHeader`; a control is a button for one of the
 * leaf's own commands. Emits `sh-leaf-close`.
 *
 * In the light DOM, with a document pane's head's classes, so that the two look
 * alike in every skin.
 */
import { LocaleController, t, type CommandContext, type CommandRegistry, type Disposer } from '@shrubbery/nucleus'
import { LitElement, html, nothing, type PropertyValues } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import type { LeafControl, LeafHosts } from './leaf-host.js'

@customElement('sh-leaf-head')
export class ShLeafHead extends LitElement {
  protected readonly _locale = new LocaleController(this)

  @property({ attribute: false }) leafId = ''
  @property({ attribute: false }) hosts: LeafHosts | null = null
  @property({ attribute: false }) commands: CommandRegistry | null = null
  @property({ attribute: false }) commandContext: (() => CommandContext) | null = null

  private listening: readonly Disposer[] = []

  protected override createRenderRoot(): HTMLElement {
    return this
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.listen()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.stopListening()
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('hosts') || changed.has('commands')) this.listen()
  }

  private stopListening(): void {
    for (const stop of this.listening) stop()
    this.listening = []
  }

  private listen(): void {
    this.stopListening()
    const redraw = (): void => this.requestUpdate()
    this.listening = [
      this.hosts?.subscribeHeaders((leafId) => { if (leafId === this.leafId) redraw() }),
      this.commands?.subscribe(redraw),
    ].filter((stop) => stop !== undefined)
  }

  /** The head is a leaf of its own, so the one below it is named here. */
  private context(): CommandContext | null {
    const context = this.commandContext?.()
    return context ? { ...context, leafId: this.leafId } : null
  }

  private renderControl({ commandId, icon, pressed }: LeafControl) {
    const command = this.commands?.get(commandId, this.leafId)
    if (!command) return nothing
    return html`<mn-icon-button
      data-command=${commandId}
      size="sm"
      .icon=${icon}
      .label=${command.label}
      .pressed=${pressed ?? false}
      @click=${() => {
        const context = this.context()
        if (context) void this.commands?.exec(commandId, context)
      }}
    ></mn-icon-button>`
  }

  protected override render() {
    const header = this.hosts?.header(this.leafId) ?? null
    const title = header?.title ?? ''
    return html`<div class="surface-pane-header" role="toolbar" aria-label=${title || nothing}>
      <span class="pane-title leaf-title">${title}</span>
      ${header?.status ? html`<span class="leaf-status" title=${header.status}>${header.status}</span>` : nothing}
      ${header?.controls?.map((control) => this.renderControl(control)) ?? nothing}
      <button
        type="button"
        class="pane-command"
        data-leaf-close=${this.leafId}
        aria-label=${title ? t('Close {name}', { name: title }) : t('Close')}
        title=${title ? t('Close {name}', { name: title }) : t('Close')}
        @click=${() => this.dispatchEvent(new CustomEvent('sh-leaf-close', { bubbles: true, composed: true }))}
      >${uiSign('x', 'mn-sign', 14)}</button>
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'sh-leaf-head': ShLeafHead
  }
}
