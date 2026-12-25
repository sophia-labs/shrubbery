import { LocaleController, getWirePredicateCategory, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, svg, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { OPEN_DOCUMENT_EVENT, type OpenDocumentDetail } from '../editor-services/navigation-service.js'
import { EMPTY_WIRE_BUNDLE, type WireBundle, type WireSummary } from '../editor-services/wire-bundle-service.js'
import {
  WIRE_DOCUMENT_REQUEST_EVENT,
  WIRE_HIGHLIGHT_BLOCK_EVENT,
  WIRE_PIN_BLOCK_REQUEST_EVENT,
  WIRE_PIN_DOCUMENT_REQUEST_EVENT,
  WIRE_PIN_WIRE_REQUEST_EVENT,
  type DocumentWireRequestDetail,
  type WirePinBlockRequestDetail,
  type WirePinDocumentRequestDetail,
  type WirePinWireRequestDetail,
  type WireHighlightBlockDetail,
} from '../wire-events.js'

export interface WireDeleteRequestDetail {
  readonly wireId: string
}

export const WIRE_CONTEXT_REQUEST_EVENT = 'mn-wire-context-request'
export const WIRE_REFRESH_REQUEST_EVENT = 'mn-wire-refresh-request'
export const WIRE_REFRESH_ALL_REQUEST_EVENT = 'mn-wire-refresh-all-request'
export const WIRE_PANEL_CLOSE_EVENT = 'mn-wire-panel-close'
/** A wire was chosen, just before its other end is asked for. For whoever mounts the panel, so it does not bubble. */
export const WIRE_CHOSEN_EVENT = 'mn-wire-chosen'

export interface WireChosenDetail {
  readonly wireId: string
}

export type WirePanelStatus = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Host-projected capabilities. The panel never infers write authority from the
 * presence of a wire bundle; omitted members retain the backwards-compatible
 * interactive surface, while an explicit `false` removes the affordance.
 */
export interface WirePanelCapabilities {
  readonly createDocumentWire?: boolean
  readonly open?: boolean
  readonly context?: boolean
  readonly refresh?: boolean
  readonly pin?: boolean
  readonly delete?: boolean
}

export interface WireContextBlock {
  readonly id: string
  readonly type: string
  readonly level: number | null
  readonly text: string
  readonly isTarget: boolean
}

export interface WireContextData {
  readonly mode: string
  readonly title: string | null
  readonly wireTitle?: string | null
  readonly blocks: readonly WireContextBlock[]
}

export type WireContextState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message?: string }
  | { readonly status: 'ready'; readonly data: WireContextData }

export type WireContextMap = ReadonlyMap<string, WireContextState> | Readonly<Record<string, WireContextState>>

export interface WireContextRequestDetail {
  readonly wireId: string
  readonly graphId: string
  readonly documentId: string
  readonly blockId?: string
  readonly title?: string
}

export interface WireRefreshRequestDetail {
  readonly wireId: string
}

export interface WirePinRequestDetail extends WirePinDocumentRequestDetail {}

type WirePanelIcon = 'add' | 'block' | 'close' | 'layers' | 'link' | 'pin' | 'refresh' | 'trash' | 'wire'

function panelIcon(name: WirePanelIcon): TemplateResult {
  const body = (() => {
    switch (name) {
      case 'add':
        return svg`<path d="M12 5v14M5 12h14" />`
      case 'block':
        return svg`<rect x="5" y="5" width="14" height="14" rx="2" /><path d="M9 9h6M9 12h6M9 15h4" />`
      case 'close':
        return svg`<path d="m6 6 12 12M18 6 6 18" />`
      case 'layers':
        return svg`<path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" />`
      case 'link':
        return svg`<path d="M10 13a5 5 0 0 0 7.1 0l2-2A5 5 0 0 0 12 3.9L10.9 5" /><path d="M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1" />`
      case 'pin':
        return svg`<path d="M5 5h14M8 5v7l-3 5h14l-3-5V5M12 17v5" />`
      case 'refresh':
        return svg`<path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" />`
      case 'trash':
        return svg`<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />`
      case 'wire':
        return svg`<circle cx="6" cy="6" r="2" /><circle cx="18" cy="18" r="2" /><path d="M8 6h3a7 7 0 0 1 7 7v3" />`
    }
  })()
  return html`
    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      ${body}
    </svg>
  `
}

@customElement('sh-wires-panel')
export class ShWiresPanel extends LitElement {
  protected readonly _locale = new LocaleController(this)

  private static readonly WIRE_PREVIEW_LIMIT = 8

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      min-height: 0;
      flex: 1 1 auto;
      font-family: var(--mn-font-sans, system-ui, sans-serif);
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-primary, #17202a);
      box-sizing: border-box;
      overflow: hidden;
    }

    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: var(--mn-y-slice-1-height, 44px);
      padding: 0 14px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e6e8eb);
      box-sizing: border-box;
      flex: 0 0 auto;
    }

    /* Under a pane tab the title is not printed, so a head with no action has nothing to show. */
    .header:not(:has(button)) {
      display: var(--sh-pane-title-display, flex);
    }

    /* The open document, named once: every wire below starts or ends here. */
    .subject {
      flex: 0 0 auto;
      margin: 0;
      padding: 8px 14px 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mn-color-text-secondary, #394150);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-sm, 0.875rem);
    }

    .header-actions {
      display: inline-flex;
      margin-inline-start: auto;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
    }

    .title {
      display: var(--sh-pane-title-display, inline-flex);
      align-items: center;
      gap: 8px;
      min-width: 0;
      font-size: var(--mn-text-sm, 0.875rem);
      font-weight: 600;
      color: var(--mn-color-text-secondary, #394150);
      text-transform: var(--mn-flat-label-case, uppercase);
      letter-spacing: var(--mn-flat-label-tracking, 0.05em);
    }

    .count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 22px;
      height: 20px;
      padding: 0 7px;
      border-radius: var(--mn-flat-control-radius, 999px);
      background: var(--mn-color-surface-accent, #e8f0fe);
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-xs, 0.75rem);
      font-weight: 550;
      box-sizing: border-box;
    }

    .icon {
      display: block;
      width: 15px;
      height: 15px;
      pointer-events: none;
    }

    .icon-button,
    .action-button,
    .show-more {
      border: 0;
      color: var(--mn-color-text-muted, #697386);
      background: transparent;
      font: inherit;
      cursor: pointer;
    }

    .icon-button,
    .action-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-default, 6px));
      flex: 0 0 auto;
    }

    .icon-button:hover,
    .action-button:hover {
      color: var(--mn-color-text-primary, #17202a);
      background: var(--mn-color-surface-active, #e9eef3);
    }

    .icon-button:focus-visible,
    .action-button:focus-visible,
    .show-more:focus-visible {
      outline: 2px solid var(--mn-color-border-accent, #6aa4ff);
      outline-offset: 2px;
    }

    .body {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: 14px;
      box-sizing: border-box;
    }

    .state {
      display: grid;
      align-content: center;
      justify-items: center;
      gap: 8px;
      min-height: 210px;
      padding: 24px;
      text-align: center;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-xs, 0.75rem);
      line-height: 1.45;
      box-sizing: border-box;
    }

    .state-icon {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      margin-bottom: 2px;
      opacity: 0.48;
    }

    .state-icon .icon {
      width: 42px;
      height: 42px;
    }

    .state-title {
      font-size: var(--mn-text-sm, 0.875rem);
      font-weight: 650;
      color: var(--mn-color-text-secondary, #394150);
    }

    .state-copy {
      max-width: 230px;
    }

    .state.error .state-title,
    .state.error .state-icon {
      color: var(--mn-color-text-danger, #b42318);
    }

    .spinner {
      width: 20px;
      height: 20px;
      border: 2px solid var(--mn-color-border-subtle, #e6e8eb);
      border-top-color: var(--mn-color-text-muted, #697386);
      border-radius: 50%;
      animation: spin 800ms linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .section + .section {
      margin-top: 16px;
    }

    .section-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 8px;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e6e8eb);
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-xs, 0.75rem);
      font-weight: 650;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .list {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    /* A wire is a line or two of a list, not a card. */
    .wire-card {
      position: relative;
      min-width: 0;
      padding: 7px 6px;
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-default, 6px));
    }

    .wire-card + .wire-card {
      border-top: 1px solid var(--mn-color-border-subtle, #e6e8eb);
    }

    .wire-card:hover,
    .wire-card:focus-within {
      background: var(--mn-color-surface-hover, #f1f5f9);
    }

    .wire-card.is-openable {
      cursor: pointer;
    }

    .relation-line {
      display: flex;
      align-items: baseline;
      gap: 6px;
      min-width: 0;
      font-size: var(--mn-text-xs, 0.75rem);
    }

    .predicate {
      flex: 0 0 auto;
      color: var(--mn-color-text-primary, #17202a);
      font-weight: 650;
    }

    .relation-object {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mn-color-text-muted, #697386);
    }

    .bi {
      flex: 0 0 auto;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-2xs, 0.625rem);
    }

    /* The relation's family, as the wire picker names it: a word, always at the right of the relation. */
    .category {
      flex: 0 0 auto;
      margin-left: auto;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-2xs, 0.625rem);
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .endpoint-title {
      display: block;
      max-width: 100%;
      width: fit-content;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mn-color-text-primary, #17202a);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-sm, 0.875rem);
    }

    a.endpoint-title {
      text-decoration: underline;
      text-decoration-color: var(--mn-color-border-default, #d0d7de);
      text-underline-offset: 2px;
    }

    a.endpoint-title:hover {
      text-decoration-color: currentColor;
    }

    a.endpoint-title:focus-visible {
      outline: 2px solid var(--mn-color-border-accent, #6aa4ff);
      outline-offset: 2px;
    }

    .snippet,
    .from {
      margin: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-xs, 0.75rem);
      line-height: 1.5;
    }

    /* Over the entry's lower right corner, so showing them moves nothing. Hidden by opacity: still in the tab order. */
    .actions {
      position: absolute;
      right: 4px;
      bottom: 4px;
      display: flex;
      align-items: center;
      gap: 2px;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-default, 6px));
      background: var(--mn-color-surface-base, #fff);
      opacity: 0;
      pointer-events: none;
      transition: opacity 120ms ease;
    }

    .wire-card:hover .actions,
    .wire-card:focus-within .actions,
    .wire-card[data-expanded] .actions {
      opacity: 1;
      pointer-events: auto;
    }

    .action-button.delete:hover {
      background: var(--mn-color-danger-surface, #fff1f1);
      color: var(--mn-color-text-danger, #b42318);
    }

    .action-button.context.active {
      background: var(--mn-color-surface-accent, #e8f0fe);
      color: var(--mn-color-text-accent, #2557a7);
    }

    .context-inline {
      border-top: 1px solid var(--mn-color-border-subtle, #e6e8eb);
      margin: 6px 0 36px;
      padding: 10px;
      background: var(--mn-color-surface-base, #fff);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-default, 6px));
      cursor: default;
    }

    .context-loading,
    .context-empty,
    .context-error {
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-xs, 0.75rem);
      line-height: 1.4;
    }

    .context-error {
      color: var(--mn-color-text-danger, #b42318);
    }

    .context-title {
      margin-bottom: 8px;
      color: var(--mn-color-text-primary, #17202a);
      font-size: var(--mn-text-sm, 0.875rem);
      font-weight: 650;
      line-height: 1.35;
    }

    .context-mode {
      margin-bottom: 4px;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-2xs, 0.625rem);
      font-weight: 650;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .context-block {
      padding: 5px 8px;
      border-radius: var(--mn-flat-region-radius, 5px);
    }

    .context-block.is-target {
      border-left: 2px solid var(--mn-color-border-accent, #6aa4ff);
      background: var(--mn-color-surface-accent, #e8f0fe);
    }

    .context-block-type {
      margin-bottom: 2px;
      color: var(--mn-color-text-muted, #697386);
      font-size: var(--mn-text-2xs, 0.625rem);
      font-weight: 650;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .context-block-text {
      color: var(--mn-color-text-secondary, #394150);
      font-size: var(--mn-text-xs, 0.75rem);
      line-height: 1.45;
    }

    .show-more {
      width: 100%;
      margin-top: 8px;
      min-height: 32px;
      border: var(--mn-flat-region-border, 1px dashed var(--mn-color-border-default, #d0d7de));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-default, 6px));
      color: var(--mn-color-text-muted, #697386);
      background: transparent;
      font-size: var(--mn-text-xs, 0.75rem);
    }

    .show-more:hover {
      border-color: var(--mn-color-border-accent, #6aa4ff);
      color: var(--mn-color-text-accent, #2557a7);
      background: var(--mn-color-surface-accent, #e8f0fe);
    }

    @media (max-width: 768px), (hover: none) {
      .actions {
        position: static;
        justify-content: flex-end;
        background: transparent;
        opacity: 1;
        pointer-events: auto;
      }

      .context-inline {
        margin-bottom: 0;
      }

      .icon-button,
      .action-button {
        width: 44px;
        height: 44px;
      }

      .header {
        padding-inline: 10px;
      }

      .body {
        padding: 10px;
      }
    }
  `

  @property({ attribute: false })
  bundle: WireBundle | null = null

  @property({ attribute: false })
  wireContexts: WireContextMap | null = null

  @property({ attribute: false })
  localGraphId: string | null = null

  @property({ attribute: false })
  localDocumentId: string | null = null

  @property({ attribute: false })
  localDocumentTitle: string | null = null

  @property({ attribute: false })
  status: WirePanelStatus = 'ready'

  @property({ attribute: false })
  error: string | null = null

  @property({ attribute: false })
  capabilities: WirePanelCapabilities | null = null

  @property({ type: Boolean, attribute: 'show-close' })
  showClose = false

  @state()
  private showAllOutgoing = false

  @state()
  private showAllIncoming = false

  @state()
  private expandedWireId: string | null = null

  protected override willUpdate(changed: Map<string, unknown>): void {
    // The list of the same document read again leaves what is open in it open. Unnamed, any list may be another one's.
    if (changed.has('localDocumentId') || changed.has('localGraphId') || (changed.has('bundle') && !this.localDocumentId)) {
      this.showAllOutgoing = false
      this.showAllIncoming = false
      this.expandedWireId = null
    }
    const open = this.expandedWireId
    if (open === null) return
    const gone = ![...this.outgoingWires, ...this.incomingWires].some(({ id }) => id === open)
    const before = changed.get('wireContexts') as WireContextMap | null | undefined
    // Its passage was taken away, to be read again when it is next opened.
    if (gone || (before && this.contextFor(open, before) && !this.contextFor(open))) this.expandedWireId = null
  }

  private get safeBundle(): WireBundle {
    return this.bundle ?? EMPTY_WIRE_BUNDLE
  }

  private get outgoingWires(): readonly WireSummary[] {
    return this.safeBundle.outgoingWires
  }

  private get incomingWires(): readonly WireSummary[] {
    return this.safeBundle.incomingWires
  }

  private hasCapability(capability: keyof WirePanelCapabilities): boolean {
    return this.capabilities?.[capability] ?? true
  }

  private closePanel(): void {
    this.dispatchEvent(new CustomEvent(WIRE_PANEL_CLOSE_EVENT, { bubbles: true, composed: true }))
  }

  private openWire(wire: WireSummary): void {
    const detail: OpenDocumentDetail = {
      graphId: wire.otherGraphId,
      documentId: wire.otherDocumentId,
      ...(wire.otherBlockId ? { blockId: wire.otherBlockId } : {}),
    }
    this.dispatchEvent(new CustomEvent<WireChosenDetail>(WIRE_CHOSEN_EVENT, { detail: { wireId: wire.id } }))
    this.dispatchEvent(
      new CustomEvent<OpenDocumentDetail>(OPEN_DOCUMENT_EVENT, {
        bubbles: true,
        composed: true,
        detail,
      }),
    )
  }

  private openWireFromCard(event: Event, wire: WireSummary): void {
    if (!this.hasCapability('open') || event.defaultPrevented) return
    const target = event.target
    if (target instanceof Element && target.closest('button, a, input, select, textarea, [role="button"]')) return
    this.openWire(wire)
  }

  /** The other document's name is a link: a click and Enter both arrive here. */
  private openWireFromLink(event: Event, wire: WireSummary): void {
    event.preventDefault()
    event.stopPropagation()
    this.openWire(wire)
  }

  private runCardAction(event: Event, action: () => void): void {
    event.stopPropagation()
    action()
  }

  private deleteWire(wire: WireSummary): void {
    this.dispatchEvent(
      new CustomEvent<WireDeleteRequestDetail>('mn-wire-delete-request', {
        bubbles: true,
        composed: true,
        detail: { wireId: wire.id },
      }),
    )
  }

  private refreshWire(wire: WireSummary): void {
    this.dispatchEvent(
      new CustomEvent<WireRefreshRequestDetail>(WIRE_REFRESH_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail: { wireId: wire.id },
      }),
    )
  }

  private refreshAllWires(): void {
    this.dispatchEvent(
      new CustomEvent(WIRE_REFRESH_ALL_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
      }),
    )
  }

  private pinWireDocument(wire: WireSummary): void {
    this.dispatchEvent(
      new CustomEvent<WirePinDocumentRequestDetail>(WIRE_PIN_DOCUMENT_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail: {
          graphId: wire.otherGraphId,
          documentId: wire.otherDocumentId,
          title: wire.otherTitle ?? wire.otherDocumentId,
        },
      }),
    )
  }

  private pinWireBlock(wire: WireSummary): void {
    const blockId = wire.localBlockId?.trim()
    const graphId = this.localGraphId?.trim()
    const documentId = this.localDocumentId?.trim()
    if (!blockId || !graphId || !documentId) return
    this.dispatchEvent(
      new CustomEvent<WirePinBlockRequestDetail>(WIRE_PIN_BLOCK_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail: {
          graphId,
          documentId,
          blockId,
          text: wire.localSnippet?.trim() || blockId,
          documentTitle: this.localDocumentTitle?.trim() || documentId,
        },
      }),
    )
  }

  private pinWire(wire: WireSummary, direction: 'outgoing' | 'incoming'): void {
    const localGraphId = this.localGraphId?.trim()
    const localDocumentId = this.localDocumentId?.trim()
    if (!localGraphId || !localDocumentId) return
    const localTitle = this.localDocumentTitle?.trim() || localDocumentId
    const localBlockId = wire.localBlockId ?? null
    const otherBlockId = wire.otherBlockId ?? null
    const localEndpoint = {
      graphId: localGraphId,
      documentId: localDocumentId,
      blockId: localBlockId,
      title: localTitle,
      text: wire.localSnippet?.trim() || '',
    }
    const otherEndpoint = {
      graphId: wire.otherGraphId,
      documentId: wire.otherDocumentId,
      blockId: otherBlockId,
      title: wire.otherTitle ?? wire.otherDocumentId,
      text: wire.otherSnippet?.trim() || '',
    }
    const source = direction === 'outgoing' ? localEndpoint : otherEndpoint
    const target = direction === 'outgoing' ? otherEndpoint : localEndpoint
    this.dispatchEvent(
      new CustomEvent<WirePinWireRequestDetail>(WIRE_PIN_WIRE_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail: {
          wireId: wire.id,
          graphId: localGraphId,
          predicate: wire.predicate,
          predicateLabel: wire.predicateLabel,
          bidirectional: wire.bidirectional,
          sourceGraphId: source.graphId,
          sourceDocumentId: source.documentId,
          sourceBlockId: source.blockId,
          sourceTitle: source.title,
          sourceText: source.text,
          targetGraphId: target.graphId,
          targetDocumentId: target.documentId,
          targetBlockId: target.blockId,
          targetTitle: target.title,
          targetText: target.text,
        },
      }),
    )
  }

  private requestDocumentWire(event: MouseEvent): void {
    this.dispatchEvent(
      new CustomEvent<DocumentWireRequestDetail>(WIRE_DOCUMENT_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail: {
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
        },
      }),
    )
  }

  private highlightWire(wire: WireSummary): void {
    this.dispatchHighlight(wire.localBlockId ?? null)
  }

  private clearHighlight(): void {
    this.dispatchHighlight(null)
  }

  private dispatchHighlight(blockId: string | null): void {
    this.dispatchEvent(
      new CustomEvent<WireHighlightBlockDetail>(WIRE_HIGHLIGHT_BLOCK_EVENT, {
        bubbles: true,
        composed: true,
        detail: { blockId },
      }),
    )
  }

  private toggleContext(wire: WireSummary): void {
    if (this.expandedWireId === wire.id) {
      this.expandedWireId = null
      return
    }
    this.expandedWireId = wire.id
    if (this.contextFor(wire.id)?.status === 'ready' || this.contextFor(wire.id)?.status === 'loading') return
    this.dispatchEvent(
      new CustomEvent<WireContextRequestDetail>(WIRE_CONTEXT_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail: {
          wireId: wire.id,
          graphId: wire.otherGraphId,
          documentId: wire.otherDocumentId,
          ...(wire.otherBlockId ? { blockId: wire.otherBlockId } : {}),
          ...(wire.otherTitle ? { title: wire.otherTitle } : {}),
        },
      }),
    )
  }

  private contextFor(wireId: string, contexts = this.wireContexts): WireContextState | null {
    if (!contexts) return null
    const maybeMap = contexts as ReadonlyMap<string, WireContextState>
    if (typeof maybeMap.get === 'function') return maybeMap.get(wireId) ?? null
    return (contexts as Readonly<Record<string, WireContextState>>)[wireId] ?? null
  }

  private renderSection(label: string, wires: readonly WireSummary[], direction: 'outgoing' | 'incoming'): TemplateResult | typeof nothing {
    if (wires.length === 0) return nothing
    const showAll = direction === 'outgoing' ? this.showAllOutgoing : this.showAllIncoming
    const visible = showAll ? wires : wires.slice(0, ShWiresPanel.WIRE_PREVIEW_LIMIT)
    const hiddenCount = wires.length - visible.length
    return html`
      <section class="section" data-wire-section=${direction}>
        <div class="section-header">
          <span>${label}</span>
          <span>(${wires.length})</span>
        </div>
        <ul class="list">
          ${visible.map((wire) => this.renderWire(wire, direction))}
        </ul>
        ${hiddenCount > 0
          ? html`<button
              type="button"
              class="show-more"
              data-wire-panel-show-more=${direction}
              @click=${() => {
                if (direction === 'outgoing') this.showAllOutgoing = true
                else this.showAllIncoming = true
              }}
            >Show ${hiddenCount} more...</button>`
          : nothing}
      </section>
    `
  }

  /** The end of a wire that is not the open document: its name, and one line of the passage it points at. */
  private renderOtherEnd(wire: WireSummary): TemplateResult {
    const self = Boolean(this.localDocumentId) && wire.otherDocumentId === this.localDocumentId
    const title = self
      ? t('This document')
      : wire.otherTitle?.trim() || wire.otherDocumentId || wire.otherIri || ''
    const passage = wire.otherSnippet?.trim() || ''
    return html`
      <div class="wire-endpoint" data-wire-endpoint="there">
        ${this.hasCapability('open')
          ? html`<a class="endpoint-title" href="#" title=${title}
              @click=${(event: Event) => this.openWireFromLink(event, wire)}>${title}</a>`
          : html`<span class="endpoint-title" title=${title}>${title}</span>`}
        ${passage ? [html`<p class="snippet" title=${passage}>${passage}</p>`] : []}
      </div>
    `
  }

  private renderWireActions(
    wire: WireSummary,
    direction: 'outgoing' | 'incoming',
    expanded: boolean,
  ): TemplateResult | typeof nothing {
    const buttons: TemplateResult[] = []
    const canPinBlock = Boolean(wire.localBlockId && this.localGraphId && this.localDocumentId)
    const canPinWire = Boolean(this.localGraphId && this.localDocumentId)

    if (this.hasCapability('context')) {
      const label = expanded ? 'Collapse context' : 'Expand context'
      buttons.push(html`<button
        type="button"
        class="action-button context ${expanded ? 'active' : ''}"
        data-wire-panel-context
        title=${label}
        aria-label=${label}
        aria-expanded=${String(expanded)}
        @click=${(event: Event) => this.runCardAction(event, () => this.toggleContext(wire))}
      >${panelIcon('layers')}</button>`)
    }
    if (this.hasCapability('pin') && canPinWire) {
      buttons.push(html`<button
        type="button"
        class="action-button"
        data-wire-panel-pin-wire
        title=${t('Pin full wire')}
        aria-label=${t('Pin full wire')}
        @click=${(event: Event) => this.runCardAction(event, () => this.pinWire(wire, direction))}
      >${panelIcon('link')}</button>`)
    }
    if (this.hasCapability('pin') && canPinBlock) {
      buttons.push(html`<button
        type="button"
        class="action-button"
        data-wire-panel-pin-block
        title=${t('Pin local block')}
        aria-label=${t('Pin local block')}
        @click=${(event: Event) => this.runCardAction(event, () => this.pinWireBlock(wire))}
      >${panelIcon('block')}</button>`)
    }
    if (this.hasCapability('pin')) {
      buttons.push(html`<button
        type="button"
        class="action-button"
        data-wire-panel-pin
        title=${t('Pin connected document')}
        aria-label=${t('Pin connected document')}
        @click=${(event: Event) => this.runCardAction(event, () => this.pinWireDocument(wire))}
      >${panelIcon('pin')}</button>`)
    }
    if (this.hasCapability('refresh')) {
      buttons.push(html`<button
        type="button"
        class="action-button"
        data-wire-panel-refresh
        title=${t('Refresh snapshot')}
        aria-label=${t('Refresh snapshot')}
        @click=${(event: Event) => this.runCardAction(event, () => this.refreshWire(wire))}
      >${panelIcon('refresh')}</button>`)
    }
    if (this.hasCapability('delete')) {
      buttons.push(html`<button
        type="button"
        class="action-button delete"
        data-wire-panel-delete
        title=${t('Delete wire')}
        aria-label=${t('Delete wire')}
        @click=${(event: Event) => this.runCardAction(event, () => this.deleteWire(wire))}
      >${panelIcon('trash')}</button>`)
    }

    return buttons.length > 0 ? html`<div class="actions">${buttons}</div>` : nothing
  }

  private renderWire(wire: WireSummary, direction: 'outgoing' | 'incoming'): TemplateResult {
    const incoming = direction === 'incoming'
    const expanded = this.expandedWireId === wire.id
    const category = getWirePredicateCategory(wire.predicate)
    // The open document is named at the head of the panel. Here it is named again only by a passage, and only when
    // the wire starts or ends at a particular block of it.
    const atBlock = Boolean(wire.localBlockId?.trim())
    const passage = atBlock ? wire.localSnippet?.trim() || '' : ''
    const local = atBlock
      ? passage ? `“${passage}”` : t('a block in this document')
      : t('this document')
    // Each optional part is left out of a list, not bound as `nothing` between the others.
    const relationParts = [html`<span class="predicate" title=${wire.predicate}>${wire.predicateLabel}</span>`]
    if (incoming) relationParts.push(html`<span class="relation-object" data-wire-endpoint="here" title=${local}>${local}</span>`)
    if (wire.bidirectional) relationParts.push(html`<span class="bi">↔ bidirectional</span>`)
    if (category) relationParts.push(html`<span class="category">${localizeLabel(category)}</span>`)
    const relation = html`<div class="relation-line">${relationParts}</div>`
    const lines = incoming ? [this.renderOtherEnd(wire), relation] : [relation, this.renderOtherEnd(wire)]
    if (!incoming && atBlock) {
      lines.unshift(html`<p class="from" data-wire-endpoint="here" title=${local}>${t('from')} ${local}</p>`)
    }
    return html`
      <li
        class="wire-card ${this.hasCapability('open') ? 'is-openable' : ''}"
        data-wire-panel-item
        data-wire-id=${wire.id}
        data-wire-direction=${direction}
        ?data-wire-panel-open=${this.hasCapability('open')}
        ?data-expanded=${expanded}
        @click=${(event: MouseEvent) => this.openWireFromCard(event, wire)}
        @mouseenter=${() => this.highlightWire(wire)}
        @mouseleave=${() => this.clearHighlight()}
        @focusin=${() => this.highlightWire(wire)}
        @focusout=${() => this.clearHighlight()}
      >
        ${lines}
        ${expanded ? this.renderContext(wire) : nothing}
        ${this.renderWireActions(wire, direction, expanded)}
      </li>
    `
  }

  private renderContext(wire: WireSummary): TemplateResult {
    const state = this.contextFor(wire.id)
    if (!state || state.status === 'loading') {
      return html`<div class="context-inline" @click=${(event: Event) => event.stopPropagation()}><div class="context-loading">${t('Loading…')}</div></div>`
    }
    if (state.status === 'error') {
      return html`<div class="context-inline" @click=${(event: Event) => event.stopPropagation()}><div class="context-error">${state.message ?? t('Could not load context')}</div></div>`
    }

    const data = state.data
    const title = data.title ?? data.wireTitle ?? null
    return html`
      <div class="context-inline" @click=${(event: Event) => event.stopPropagation()}>
        ${title ? html`<div class="context-title">${title}</div>` : nothing}
        ${data.mode === 'toc' ? html`<div class="context-mode">${t('Table of contents')}</div>` : nothing}
        ${data.blocks.length === 0
          ? html`<div class="context-empty">${t('No preview available')}</div>`
          : data.blocks.map((block) => html`
              <div class="context-block ${block.isTarget ? 'is-target' : ''}">
                ${block.type === 'heading' && block.level
                  ? html`<div class="context-block-type">H${block.level}</div>`
                  : nothing}
                <div class="context-block-text">${block.text}</div>
              </div>
            `)}
      </div>
    `
  }

  override render(): TemplateResult {
    const total = this.outgoingWires.length + this.incomingWires.length
    const ready = this.status === 'ready'
    const subject = this.localDocumentTitle?.trim() || this.localDocumentId?.trim() || ''
    return html`
      <div class="header">
        <div class="title">
          <span>${t('Wires')}</span>
          ${ready && total > 0 ? html`<span class="count">${total}</span>` : nothing}
        </div>
        <div class="header-actions">
          ${this.hasCapability('createDocumentWire')
            ? html`<button
                type="button"
                class="icon-button"
                data-wire-panel-wire-document
                title=${t('Create document wire')}
                aria-label=${t('Create document wire')}
                @click=${(event: MouseEvent) => this.requestDocumentWire(event)}
              >${panelIcon('add')}</button>`
            : nothing}
          ${this.hasCapability('refresh')
            ? html`<button
                type="button"
                class="icon-button"
                data-wire-panel-refresh-all
                title=${t('Refresh all snapshots')}
                aria-label=${t('Refresh all snapshots')}
                @click=${() => this.refreshAllWires()}
              >${panelIcon('refresh')}</button>`
            : nothing}
          ${this.showClose
            ? html`<button
                type="button"
                class="icon-button"
                data-wire-panel-close
                title=${t('Close wires panel')}
                aria-label=${t('Close wires panel')}
                @click=${() => this.closePanel()}
              >${panelIcon('close')}</button>`
            : nothing}
        </div>
      </div>
      <p class="subject" ?hidden=${!(ready && total > 0 && subject)} title=${subject}>${subject}</p>
      <div class="body" aria-live="polite">
        ${this.status === 'loading'
          ? html`<div class="state loading" data-wire-panel-state="loading" role="status">
              <div class="spinner" aria-hidden="true"></div>
              <div class="state-copy">${t('Loading wires…')}</div>
            </div>`
          : this.status === 'error'
            ? html`<div class="state error" data-wire-panel-state="error" role="alert">
                <div class="state-icon">${panelIcon('wire')}</div>
                <div class="state-title">${t('Could not load wires')}</div>
                <div class="state-copy">${this.error?.trim() || t('The wire projection is currently unavailable.')}</div>
              </div>`
            : this.status === 'idle'
              ? html`<div class="state idle" data-wire-panel-state="idle">
                  <div class="state-icon">${panelIcon('wire')}</div>
                  <div class="state-title">${t('Wires not loaded')}</div>
                  <div class="state-copy">${t('Open a document to inspect its semantic connections.')}</div>
                </div>`
              : total === 0
                ? html`<div class="state empty" data-wire-panel-state="empty">
                    <div class="state-icon">${panelIcon('wire')}</div>
                    <div class="state-title">${t('No wires yet')}</div>
                    <div class="state-copy">${t('Click the wire button in the toolbar to create semantic connections between documents.')}</div>
                  </div>`
                : [
                    this.renderSection(t('Outgoing'), this.outgoingWires, 'outgoing'),
                    this.renderSection(t('Incoming'), this.incomingWires, 'incoming'),
                  ]}
      </div>
    `
  }
}

export interface WiresPanelMountOptions {
  readonly wireContexts?: WireContextMap | null
  readonly localGraphId?: string | null
  readonly localDocumentId?: string | null
  readonly localDocumentTitle?: string | null
  readonly status?: WirePanelStatus
  readonly error?: string | null
  readonly capabilities?: WirePanelCapabilities | null
  readonly showClose?: boolean
  readonly onClose?: () => void
}

export function mountWiresPanel(
  bundle: WireBundle | null | undefined,
  options: WiresPanelMountOptions = {},
): TemplateResult {
  return html`<sh-wires-panel
    .bundle=${bundle ?? EMPTY_WIRE_BUNDLE}
    .wireContexts=${options.wireContexts ?? null}
    .localGraphId=${options.localGraphId ?? null}
    .localDocumentId=${options.localDocumentId ?? null}
    .localDocumentTitle=${options.localDocumentTitle ?? null}
    .status=${options.status ?? 'ready'}
    .error=${options.error ?? null}
    .capabilities=${options.capabilities ?? null}
    .showClose=${options.showClose ?? Boolean(options.onClose)}
    @mn-wire-panel-close=${options.onClose ?? null}
  ></sh-wires-panel>`
}

declare global {
  interface HTMLElementTagNameMap {
    'sh-wires-panel': ShWiresPanel
  }
}
