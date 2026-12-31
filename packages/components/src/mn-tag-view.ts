/**
 * mn-tag-view — controlled, read-only tag lens.
 *
 * Garden's original tag page mixes rendering with document/API lookups. This
 * component keeps only the visual shell and user intents: callers provide the
 * tag status + blocks and receive refresh/open events. It never fetches,
 * subscribes, persists, or interprets a workspace contract.
 */

import { LocaleController, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import './mn-empty-state.js'
import './mn-loading.js'
import { inkFocus, inkRegion } from './ink-rules.js'

export type MnTagViewStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface MnTagViewBlock {
  readonly id: string
  readonly checked?: boolean
  readonly documentId: string
  readonly documentTitle?: string | null
  readonly blockId?: string | null
  readonly text: string
  readonly type?: string | null
  readonly updatedAt?: string | null
}

export interface MnTagViewRefreshDetail {
  readonly tagName: string
}

export interface MnTagViewOpenBlockDetail {
  readonly taskView?: {
    readonly filter: 'open' | 'done' | 'all'
    readonly query: string
    readonly limit: number
    readonly scrollTop: number
  }
  readonly tagName: string
  readonly documentId: string
  readonly blockId?: string | null
  readonly block: MnTagViewBlock
}

interface BlockGroup {
  readonly id: string
  readonly title: string
  readonly blocks: readonly MnTagViewBlock[]
}

function displayTagName(value: string): string {
  const name = value.trim().replace(/^#/, '')
  return name || 'tag'
}

function groupBlocks(blocks: readonly MnTagViewBlock[]): BlockGroup[] {
  const groups = new Map<string, { title: string; blocks: MnTagViewBlock[] }>()
  for (const block of blocks) {
    const key = block.documentId || 'unknown'
    const existing = groups.get(key)
    if (existing) {
      existing.blocks.push(block)
      continue
    }
    groups.set(key, {
      title: block.documentTitle?.trim() || block.documentId || 'Untitled',
      blocks: [block],
    })
  }
  return Array.from(groups, ([id, group]) => ({ id, title: group.title, blocks: group.blocks }))
}

@customElement('mn-tag-view')
export class MnTagView extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: block;
      height: 100%;
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      background:
        var(--mn-flat-region-image, linear-gradient(180deg, rgba(37, 99, 235, 0.05), transparent 220px)),
        var(--mn-color-surface-base, #fff);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    .tag-view {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-width: 0;
      overflow: hidden;
    }

    .header {
      display: flex;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      min-height: 56px;
      padding: var(--mn-space-3, 12px) var(--mn-space-5, 20px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-panel-bg, rgba(255, 255, 255, 0.92));
      box-sizing: border-box;
      flex: 0 0 auto;
    }

    .title-wrap {
      flex: 1 1 auto;
      min-width: 0;
    }

    .title {
      margin: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-2xl, 24px);
      font-weight: var(--mn-font-weight-semibold, 600);
      line-height: 1.15;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .meta {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      margin-top: 4px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
    }

    .scope {
      display: inline-flex;
      align-items: center;
      min-height: 20px;
      padding: 0 7px;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: var(--mn-color-surface-sunken, #f3f4f6);
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-2xs, 10px);
      font-weight: var(--mn-font-weight-semibold, 600);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .icon-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--mn-control-height, 32px);
      height: var(--mn-control-height, 32px);
      padding: 0;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      cursor: pointer;
      flex: 0 0 auto;
    }

    .icon-button:hover {
      color: var(--mn-color-text-primary, #111827);
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .content {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: var(--mn-space-5, 20px);
      box-sizing: border-box;
    }

    .task-tools, .task-filters {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .task-tools {
      justify-content: space-between;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      padding: 10px 18px;
    }
    .task-tools input, .task-tools button, .more-tasks {
      font: inherit;
      color: inherit;
      background: transparent;
      min-height: 30px;
      border-radius: var(--mn-radius-control, 5px);
      padding: 5px 9px;
      border: 1px solid transparent;
    }
    .task-tools input, .more-tasks {
      border-color: var(--mn-color-border-default, #849087);
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
    }
    .task-tools input { flex: 1 1 160px; max-width: min(320px, 100%); }
    .task-tools button, .more-tasks { cursor: pointer; }
    .task-tools button:hover, .more-tasks:hover { background: var(--mn-color-surface-hover, #eee); }
    .task-tools button[aria-pressed=true] {
      border-color: var(--mn-color-border-strong, #aaa);
      font-weight: 600;
      background: var(--mn-color-surface-accent, #eef2ff);
    }
    .task-filters span {
      display: inline-block;
      min-width: var(--task-count-width);
      margin-inline-start: 4px;
      font-variant-numeric: tabular-nums;
      text-align: right;
      opacity: .86;
    }
    .task-tools input {
      background: var(--mn-color-surface-raised, #fff);
      border-color: color-mix(in srgb, currentColor 26%, transparent);
    }
    .task-tools input:focus, .task-tools button:focus-visible, .more-tasks:focus-visible {
      outline: 2px solid var(--mn-color-text-accent, currentColor);
      outline-offset: 1px;
    }
    .block-meta[hidden] { display: none; }
    .more-tasks { margin: 14px 0; }
    .task-state { font-family: var(--mn-font-chrome, system-ui); margin-inline-end: 7px; }
    .task-state[data-complete] { color: var(--mn-color-text-accent, #295644); }
    .task-state[data-complete] + span { opacity: .78; }
    .state {
      display: grid;
      min-height: 240px;
      place-items: center;
    }

    .groups {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-4, 16px);
      max-width: 880px;
    }

    .group {
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-lg, 8px));
      background: var(--mn-color-panel-bg, #fff);
      overflow: hidden;
    }

    .group-header {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      min-height: 34px;
      padding: 0 var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      color: var(--mn-color-text-secondary, #4b5563);
      background: var(--mn-color-surface-sunken, #f9fafb);
      font-size: var(--mn-text-xs, 12px);
      font-weight: var(--mn-font-weight-semibold, 600);
      box-sizing: border-box;
    }

    .group-title {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .group-count {
      color: var(--mn-color-text-tertiary, #6b7280);
      font-weight: var(--mn-font-weight-medium, 500);
    }

    .block-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--mn-space-3, 12px);
      width: 100%;
      min-height: 48px;
      padding: var(--mn-space-3, 12px);
      border: 0;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: transparent;
      color: inherit;
      cursor: pointer;
      font: inherit;
      text-align: left;
      box-sizing: border-box;
    }

    .block-row:last-child {
      border-bottom: 0;
    }

    .block-row:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .block-text {
      min-width: 0;
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-base, 15px);
      line-height: 1.45;
      overflow-wrap: anywhere;
    }

    .block-meta {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      margin-top: 6px;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
    }

    .type {
      text-transform: capitalize;
    }

    .open-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--mn-color-text-tertiary, #6b7280);
    }

    :host([data-skin='emporium']) .icon-button,
    :host([data-skin='emporium']) .group {
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-control, 4px));
    }

    /* Sophia: rules, not boxes. */
    ${inkFocus('.icon-button')}
    ${inkFocus('.block-row', -2)}
    ${inkRegion('.group', 'border-width: 0;')}
    :host([data-skin='emporium']) .scope { background: transparent; }
  `

  @property({ type: String }) tag = ''
  @property({ type: Boolean }) tasks = false
  @state() private taskFilter: 'open' | 'done' | 'all' = 'open'
  @state() private taskQuery = ''
  @state() private taskLimit = 80
  @property({ attribute: false }) taskRestore?: MnTagViewOpenBlockDetail['taskView']
  private appliedRestore?: MnTagViewOpenBlockDetail['taskView']
  @property({ attribute: false }) onBack?: () => void
  @property({ type: String }) status: MnTagViewStatus = 'idle'
  @property({ attribute: false }) blocks: readonly MnTagViewBlock[] = []
  @property({ type: String }) error = ''

  private _emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }))
  }

  protected override willUpdate(): void {
    const view = this.taskRestore
    if (!view) { this.appliedRestore = undefined; return }
    if (!this.tasks || this.status !== 'ready' || this.appliedRestore === view) return
    this.appliedRestore = view
    this.taskFilter = view.filter
    this.taskQuery = view.query
    this.taskLimit = view.limit
    void this.updateComplete.then(() => {
      if (this.isConnected && this.taskRestore === view) {
        this.renderRoot.querySelector('.content')?.scrollTo?.(0, view.scrollTop)
      }
    })
  }

  private _refresh(): void {
    this._emit<MnTagViewRefreshDetail>('mn-tag-view-refresh', { tagName: displayTagName(this.tag) })
  }

  private _openBlock(block: MnTagViewBlock): void {
    this._emit<MnTagViewOpenBlockDetail>('mn-tag-view-open-block', {
      tagName: displayTagName(this.tag),
      documentId: block.documentId,
      blockId: block.blockId ?? block.id,
      block,
      ...(this.tasks ? { taskView: {
        filter: this.taskFilter, query: this.taskQuery, limit: this.taskLimit,
        scrollTop: this.renderRoot.querySelector('.content')?.scrollTop ?? 0,
      } } : {}),
    })
  }

  private _resetTaskRows(): void {
    this.taskLimit = 80
    this.renderRoot.querySelector('.content')?.scrollTo?.(0, 0)
  }

  private _taskTools(matched: readonly MnTagViewBlock[]) {
    const done = matched.filter(block => block.checked === true).length
    const tabs = [['open', t('Open'), matched.length - done], ['done', t('Completed'), done], ['all', t('All'), matched.length]] as const
    return html`<div class="task-tools">
      <div class="task-filters" role="group" aria-label=${t('Tasks')}
        style=${`--task-count-width:${String(this.blocks.length).length}ch`}>
        ${tabs.map(([id, label, count]) => html`<button type="button" data-filter=${id}
          aria-label=${`${label} ${count}`} aria-pressed=${String(this.taskFilter === id)} @click=${() => {
            this.taskFilter = id
            this._resetTaskRows()
          }}>${label}<span>${count}</span></button>`)}
      </div>
      <input type="search" aria-label=${t('Filter tasks')} placeholder=${t('Filter tasks')} .value=${this.taskQuery}
        @keydown=${(event: KeyboardEvent) => {
          if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          if (event.key !== 'Enter' && event.key !== 'ArrowDown') return
          const rows = this.renderRoot.querySelectorAll<HTMLButtonElement>('.block-row')
          if (!rows[0]) return
          event.preventDefault()
          if (event.key === 'Enter' && rows.length === 1) rows[0].click()
          else rows[0].focus()
        }}
        @input=${(event: Event) => {
          this.taskQuery = (event.target as HTMLInputElement).value
          this._resetTaskRows()
        }} />
    </div>`
  }

  private _renderContent(tagName: string, rows: readonly MnTagViewBlock[]): TemplateResult {
    if (this.status === 'loading' || this.status === 'idle') {
      return html`<div class="state"><mn-loading size="sm" text=${this.tasks ? t('Loading tasks…') : `Loading #${tagName}`}></mn-loading></div>`
    }
    if (this.status === 'error') {
      return html`
        <div class="state">
          <mn-empty-state
            icon="alert-circle"
            title=${this.tasks ? t('Could not load tasks') : `Could not load #${tagName}`}
            description=${this.tasks ? t('Refresh tasks') : t('tagView.loadFailed')}
            mood="danger"
          ><pre slot="description" style="white-space:pre-wrap;overflow-wrap:anywhere;user-select:text">${this.error || t('The tag lens read failed.')}</pre></mn-empty-state>
        </div>
      `
    }
    const groups = groupBlocks(this.tasks ? rows.slice(0, this.taskLimit) : rows)
    if (groups.length === 0 && this.tasks) {
      return html`<div class="state" role="status">${this.blocks.length ? t('No matching tasks') : t('No checklist items yet')}</div>`
    }
    if (groups.length === 0) {
      return html`
        <div class="state">
          <mn-empty-state
            icon="hash"
            title=${`No blocks tagged #${tagName}`}
            description=${t('tagView.addOne', { tag: tagName })}
          ></mn-empty-state>
        </div>
      `
    }
    return html`
      <div class="groups">
        ${repeat(
          groups,
          (group) => group.id,
          (group) => html`
            <section class="group" data-document-id=${group.id}>
              <header class="group-header">
                ${icon('file-text', { size: 14 })}
                <span class="group-title">${group.title}</span>
                <span class="group-count">${group.blocks.length}</span>
              </header>
              ${repeat(
                group.blocks,
                (block) => block.id,
                (block) => html`
                  <button
                    type="button"
                    class="block-row"
                    data-block-id=${block.blockId ?? block.id}
                    @click=${() => this._openBlock(block)}
                  >
                    <span>
                      <span class="block-text">${this.tasks ? html`<span class="task-state" role="img"
                        aria-label=${block.checked ? t('Completed') : t('Open')} ?data-complete=${block.checked}>
                        ${icon(block.checked ? 'circle-check' : 'circle', { size: 15 })}</span><span>${block.text || t('Untitled task')}</span>` : block.text || '(empty block)'}</span>
                      <span class="block-meta" ?hidden=${this.tasks}>
                        ${block.type ? html`<span class="type">${block.type}</span>` : nothing}
                        ${block.updatedAt ? html`<span>${block.updatedAt}</span>` : nothing}
                      </span>
                    </span>
                    <span class="open-icon" aria-hidden="true">${icon('external-link', { size: 15 })}</span>
                  </button>
                `,
              )}
            </section>
          `,
        )}
      </div>
    `
  }

  render(): TemplateResult {
    const tagName = displayTagName(this.tag)
    const count = this.status === 'ready' ? this.blocks.length : 0
    const needle = this.tasks ? this.taskQuery.trim().toLocaleLowerCase() : ''
    const matched = needle ? this.blocks.filter(block =>
      block.text.toLocaleLowerCase().includes(needle) || block.documentTitle?.toLocaleLowerCase().includes(needle)) : this.blocks
    const rows = !this.tasks || this.taskFilter === 'all'
      ? matched : matched.filter(block => block.checked === (this.taskFilter === 'done'))
    return html`
      <section class="tag-view" aria-label=${this.tasks ? t('Tasks') : `Tag lens for #${tagName}`}>
        <header class="header">
          ${this.onBack ? html`
            <button type="button" class="icon-button" title=${t('Go back')} aria-label=${t('Go back')} @click=${this.onBack}>
              ${icon('arrow-left', { size: 16 })}
            </button>
          ` : nothing}
          <span class="title-wrap">
            <h2 class="title">${this.tasks ? t('Tasks') : '#' + tagName}</h2>
            <span class="meta">${this.tasks ? t('Open the source to edit a task.') : html`
              <span class="scope">${t('Global')}</span>
              ${this.status === 'ready' ? html`<span>${count} block${count === 1 ? '' : 's'}</span>` : nothing}
            `}</span>
          </span>
          <button
            type="button"
            class="icon-button"
            title=${this.tasks ? t('Refresh tasks') : t('Refresh tag')}
            aria-label=${this.tasks ? t('Refresh tasks') : t('Refresh tag')}
            @click=${this._refresh}
          >
            ${icon('refresh', { size: 16 })}
          </button>
        </header>
        ${this.tasks && this.status === 'ready' ? this._taskTools(matched) : nothing}
        <div class="content">
          ${this._renderContent(tagName, rows)}
          ${this.tasks && this.status === 'ready' && rows.length > this.taskLimit ? html`
            <button type="button" class="more-tasks" @click=${() => { this.taskLimit += 80 }}>
              ${t('Show more tasks')} · ${this.taskLimit} / ${rows.length}
            </button>` : nothing}
        </div>
      </section>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-tag-view': MnTagView
  }
}
