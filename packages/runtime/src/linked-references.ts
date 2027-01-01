import { sign } from './sign.js'
import { t } from '@shrubbery/nucleus'
import { css, html, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import type { WireSummary } from './editor-services/wire-bundle-service.js'

/** Outside contenteditable and its collaborative document. Keep the sheet first
 * on screen even though the editor appends its DOM after the template. */
export const linkedReferenceStyles = css`
  .editor-mount > .reference-slot {
    display: contents;
  }
  /* Always, not only once there are references: they arrive after the page, and a scroller whose display
   * changes drops the smooth scroll that is taking the reader to a block. */
  .editor-mount {
    display: flex;
    flex-direction: column;
  }
  .editor-mount > .ProseMirror {
    flex: none;
  }
  :host(:not([editor-material])) .editor-mount:has(> .reference-slot > .linked-references) > .ProseMirror {
    /* Keep a usable blank click target below short notes in the daily pane. */
    min-height: min(50%, 184px);
    padding-bottom: 2.5rem;
  }
  .linked-references {
    order: 1;
    flex: none;
    width: min(calc(100% - 40px), 780px);
    margin: 16px auto 48px;
    border-top: 1px solid var(--mn-color-border-subtle, #d8ded9);
    color: var(--mn-color-text-secondary, #4b5563);
    font: 500 13px/1.5 var(--mn-font-chrome, system-ui, sans-serif);
  }
  .linked-references:has(+ .mentions) { margin-bottom: 0; }
  .mentions {
    order: 2;
    margin-top: 8px;
  }
  .mentions [role=status] { padding: 0 12px; }
  .mentions .reference-passage { -webkit-line-clamp: 4; }
  .mentions mark {
    background: color-mix(in srgb, #f6bb44 42%, transparent);
    color: inherit;
    border-radius: 2px;
  }
  .linked-references summary {
    list-style: none;
    padding: 14px 2px;
    cursor: pointer;
  }
  .linked-references summary::-webkit-details-marker { display: none; }
  .linked-references .reference-fold { margin-inline-end: 5px; }
  .linked-references[open] > summary .reference-fold { transform: rotate(90deg); }
  .linked-references summary span {
    margin-left: 6px;
    font-variant-numeric: tabular-nums;
  }
  .linked-references button {
    display: block;
    box-sizing: border-box;
    width: 100%;
    border: 0;
    background: transparent;
    color: inherit;
    padding: 8px 12px;
    font: inherit;
    text-align: start;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .linked-references .reference-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
  }
  .linked-references .reference-split {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    min-height: 36px;
    padding: 0;
    margin-top: 2px;
    color: var(--mn-color-text-muted, currentColor);
  }
  @media (hover: hover) and (pointer: fine) {
    .reference-row:not(:hover, :focus-within) .reference-split {
      opacity: 0;
    }
  }
  .linked-references button:hover, .linked-references button:focus-visible {
    background: var(--mn-color-surface-hover, #edf3ef);
  }
  .linked-references button:focus-visible, .linked-references summary:focus-visible {
    outline: 2px solid var(--mn-color-border-focus, #376d57);
    outline-offset: 1px;
  }
  .linked-references .reference-title {
    color: var(--mn-color-text-accent, currentColor);
    font-weight: 600;
  }
  .linked-references .reference-passage {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    margin-top: 3px;
    color: var(--mn-color-text-primary, inherit);
    font: 400 15px/1.5 var(--mn-font-prose, Georgia, serif);
  }
`

export interface MentionPassage {
  readonly documentId: string
  readonly blockId: string
  readonly title: string
  readonly before: string
  readonly match: string
  readonly after: string
}

interface MentionResult {
  readonly rows: readonly MentionPassage[]
  readonly limited: boolean
}

export interface MentionSource {
  readonly graphId: string
  readonly documentId: string
  readonly title: string
  readonly find: () => Promise<MentionResult>
}

/** One on-demand disclosure per editor. The request and its results expire when
 * the pane changes document, the source changes, or the disclosure closes. */
export class UnlinkedReferences {
  private source: MentionSource | null = null
  private request = 0
  private result: MentionResult | 'pending' | 'failed' | null = null

  constructor(private update: () => void) {}

  private async toggle(source: MentionSource, details: HTMLDetailsElement): Promise<void> {
    if (source !== this.source || !details.isConnected) return
    const id = ++this.request
    this.result = details.open ? 'pending' : null
    this.update()
    if (!details.open) return
    const current = () => this.request === id && source === this.source && details.isConnected && details.open
    try {
      const result = await source.find()
      if (!current()) return
      this.result = result
    } catch {
      if (!current()) return
      this.result = 'failed'
    }
    this.update()
  }

  render(source: MentionSource | null, visit: (row: MentionPassage, split: boolean) => void) {
    if (source !== this.source) {
      this.source = source
      this.result = null
      this.request++
    }
    if (!source) return nothing
    const result = this.result
    const matches = typeof result === 'object' && result ? result : null
    return keyed(source, html`<details class="linked-references mentions"
      @toggle=${(event: Event) => void this.toggle(source, event.currentTarget as HTMLDetailsElement)}>
      <summary>${sign('chevron-right', 'reference-fold', 12)}${t('Unlinked references')}${matches
        ? html`<span>${matches.rows.length}${matches.limited ? '+' : ''}</span>` : nothing}</summary>
      <div role="status">
        ${result === 'pending' ? t('Loading…') : result === 'failed' ? t('Close and reopen to retry the search.')
          : matches?.limited ? t('Search limit reached. Some mentions may be missing.')
          : matches?.rows.length === 0 ? t('No plain-text mentions found.') : nothing}
      </div>
      ${matches?.rows.map(row => html`<div class="reference-row">
        <button type="button" data-mention=${row.blockId} @click=${(event: MouseEvent) => visit(row, event.shiftKey)}>
          <span class="reference-title">${row.title}</span>
          <span class="reference-passage">${row.before}<mark>${row.match}</mark>${row.after}</span>
        </button>
        <button class="reference-split" type="button" title=${t('Open in split view')}
          aria-label=${`${t('Open in split view')} · ${row.title}`} @click=${() => visit(row, true)}>
          ${splitIcon()}
        </button>
      </div>`)}
    </details>`)
  }
}

function splitIcon() {
  return sign('split')
}

/** The concise list is a way back to the source block. All the connections,
 * including non-document ends, are available in the Wires panel. */
export function renderLinkedReferences(
  incoming: readonly WireSummary[],
  visit: (wire: WireSummary, split: boolean) => void,
) {
  const refs = incoming.filter(wire => wire.otherDocumentId && wire.otherGraphId)
  if (!refs.length) return nothing
  return html`<details class="linked-references" open>
    <summary>${sign('chevron-right', 'reference-fold', 12)}${t('Linked references')} <span>${refs.length}</span></summary>
    ${refs.slice(0, 5).map(wire => {
      const title = wire.otherTitle?.trim() || wire.otherDocumentId
      const text = wire.sourcePreview?.text || wire.otherSnippet?.trim()
      const checked = wire.sourcePreview?.checked
      return html`<div class="reference-row">
        <button type="button" data-reference=${wire.id}
          @click=${(event: MouseEvent) => visit(wire, event.shiftKey)}>
          <span class="reference-title">${title}</span>
          ${text ? html`<span class="reference-passage">
            ${checked === undefined ? nothing : html`<span aria-label=${checked ? t('Completed') : t('Open')} role="img">${sign(checked ? 'circle-check' : 'circle', 'reference-task', 15)}</span>`}
            ${text}
          </span>` : nothing}
        </button>
        <button class="reference-split" type="button" title=${t('Open in split view')}
          aria-label=${`${t('Open in split view')} · ${title}`}
          @click=${() => visit(wire, true)}>
          ${splitIcon()}
        </button>
      </div>`
    })}
    ${refs.length > 5 ? html`<button type="button" @click=${(event: MouseEvent) =>
      event.currentTarget?.dispatchEvent(new CustomEvent('mn-panel-toggle', {
        detail: { panel: 'wires', openOnly: true }, bubbles: true, composed: true,
      }))}>${t('Show all')} · ${t('Wires')}</button>` : nothing}
  </details>`
}
