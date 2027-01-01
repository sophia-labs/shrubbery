import { sign as uiSign } from './sign.js'
/**
 * sh-pane-tabs — the switch at the head of a pane, and the pane it switches.
 *
 * A WAI-ARIA tabs widget: exactly one view shows at a time. The tablist is one
 * Tab stop; Left/Right/Home/End move between tabs; Enter, Space or a click
 * selects (manual activation: a view such as the graph is not loaded just by
 * arrowing past it). Selecting the selected tab does nothing, so a tab never
 * closes its pane; closing is the separate button.
 *
 * The content is slotted into the tabpanel, which lives in the same shadow tree
 * as the tabs so `aria-controls` / `aria-labelledby` resolve.
 *
 * Controlled: `selected` is the host's. Emits `sh-pane-tab-select` ({ id }) and
 * `sh-pane-close`.
 */
import { LocaleController, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'

export interface PaneTab {
  readonly id: string
  readonly label: string
  /** Shown beside the label when above zero. */
  readonly count?: number
}

export interface PaneTabSelectDetail {
  readonly id: string
}

/**
 * A host may replace the whole head when the view changes (the Surface renderer
 * mounts one face per panel). The tab a person was on then hands its focus to
 * its successor, briefly and only if nothing else has taken it.
 */
let handover: { readonly pane: string; readonly id: string; readonly until: number } | null = null

@customElement('sh-pane-tabs')
export class ShPaneTabs extends LitElement {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
    }
    .head {
      display: flex;
      flex: 0 0 auto;
      align-items: stretch;
      gap: var(--mn-space-2, 8px);
      padding: 0 var(--mn-space-2, 8px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-panel-bg, var(--mn-color-surface-panel, #fff));
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-xs, 12px);
      container-type: inline-size;
    }
    [role='tablist'] {
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      min-width: 0;
    }
    button {
      border: 0;
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      font: inherit;
      cursor: pointer;
    }
    [role='tab'] {
      display: inline-flex;
      align-items: center;
      gap: var(--mn-space-1, 4px);
      min-height: var(--mn-control-height, 28px);
      padding: var(--mn-space-1, 4px) var(--mn-space-2, 8px);
      border-bottom: 2px solid transparent;
    }
    [role='tab'][aria-selected='true'] {
      border-bottom-color: var(--mn-color-border-accent, #2563eb);
      color: var(--mn-color-text-primary, #111827);
      font-weight: 650;
    }
    button:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }
    button:focus-visible {
      outline: 2px solid var(--mn-color-focus, var(--mn-focus-ring-color, #2563eb));
      outline-offset: -2px;
    }
    .count {
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-2xs, 11px);
      font-variant-numeric: tabular-nums;
    }
    .close {
      flex: 0 0 auto;
      align-self: center;
      width: var(--mn-control-height, 28px);
      height: var(--mn-control-height, 28px);
      padding: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
    }
    /* A pane at its narrowest still shows its tabs in one row: less air, not fewer tabs. */
    @container (max-width: 260px) {
      [role='tab'] {
        padding-inline: calc(var(--mn-space-1, 4px) - 1px);
      }
      .close {
        width: 24px;
      }
    }
    [role='tabpanel'] {
      display: flex;
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
    }
    /* The tab names the view, so the view does not print its own panel name (inherited into its shadow roots). */
    ::slotted(*) {
      --sh-pane-title-display: none;
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
    }
  `

  @property({ attribute: false }) tabs: readonly PaneTab[] = []
  @property({ type: String }) selected = ''
  /** The tablist's accessible name. */
  @property({ type: String }) label = ''
  @property({ type: Boolean }) closable = false

  private emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
  }

  private select(id: string): void {
    if (id === this.selected) return
    if (this.shadowRoot?.activeElement) handover = { pane: this.dataset.pane ?? '', id, until: Date.now() + 2000 }
    this.emit('sh-pane-tab-select', { id } satisfies PaneTabSelectDetail)
  }

  protected override updated(): void {
    if (!handover || handover.pane !== (this.dataset.pane ?? '') || handover.id !== this.selected) return
    setTimeout(() => {
      const wanted = handover
      if (!wanted || wanted.id !== this.selected || !this.isConnected) return
      handover = null
      const active = this.ownerDocument.activeElement
      if (Date.now() < wanted.until && (!active || active === this.ownerDocument.body)) {
        this.renderRoot.querySelector<HTMLButtonElement>(`[data-tab="${wanted.id}"]`)?.focus({ preventScroll: true })
      }
    }, 0)
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const buttons = [...this.renderRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const at = buttons.indexOf(event.target as HTMLButtonElement)
    if (at < 0) return
    const next = event.key === 'ArrowRight' ? (at + 1) % buttons.length
      : event.key === 'ArrowLeft' ? (at - 1 + buttons.length) % buttons.length
        : event.key === 'Home' ? 0
          : event.key === 'End' ? buttons.length - 1
            : -1
    if (next < 0) return
    event.preventDefault()
    buttons.forEach((button, index) => { button.tabIndex = index === next ? 0 : -1 })
    buttons[next]!.focus()
  }

  /** Leaving the tablist puts its one Tab stop back on the selected tab. */
  private onFocusOut(event: FocusEvent): void {
    const list = event.currentTarget as HTMLElement
    if (event.relatedTarget instanceof Node && list.contains(event.relatedTarget)) return
    const stop = this.stopId()
    for (const button of list.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
      button.tabIndex = button.dataset.tab === stop ? 0 : -1
    }
  }

  private stopId(): string | undefined {
    return (this.tabs.find(tab => tab.id === this.selected) ?? this.tabs[0])?.id
  }

  override render(): TemplateResult {
    const stop = this.stopId()
    const hasSelected = this.tabs.some(tab => tab.id === this.selected)
    return html`
      <div class="head" part="head">
        <div role="tablist" aria-label=${this.label} @keydown=${this.onKeyDown} @focusout=${this.onFocusOut}>
          ${this.tabs.map(tab => html`<button
            type="button"
            role="tab"
            id=${`tab-${tab.id}`}
            data-tab=${tab.id}
            aria-controls="view"
            aria-selected=${tab.id === this.selected ? 'true' : 'false'}
            tabindex=${tab.id === stop ? '0' : '-1'}
            @click=${() => this.select(tab.id)}
          ><span>${tab.label}</span>${tab.count ? html`<span class="count">${tab.count}</span>` : nothing}</button>`)}
        </div>
        ${this.closable
          ? html`<button type="button" class="close" data-pane-close aria-label=${t('Close panel')} title=${t('Close panel')}
              @click=${() => this.emit('sh-pane-close')}><span aria-hidden="true">${uiSign('x', 'mn-sign', 14)}</span></button>`
          : nothing}
      </div>
      <div role="tabpanel" id="view" aria-labelledby=${hasSelected ? `tab-${this.selected}` : nothing}><slot></slot></div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'sh-pane-tabs': ShPaneTabs
  }
}
