/**
 * vocabularies.ts: the list of vocabularies, one vocabulary, and both side by side, as elements over one store. They say
 * where a person wants to go with `emporium-go`; whoever holds them decides what that means for the address.
 */
import '@shrubbery/components'
import type { MnSearchInputDetail } from '@shrubbery/components'
import { LocaleController, t } from '@shrubbery/nucleus'
import type { VocabPack, VocabSummary } from '@shrubbery/render'
import { findVocab, vocabKey, type EmporiumStore } from '@shrubbery/source/emporium'
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { routeCrumbs, type Route } from './address.js'
import { vocabStyles } from './styles.js'
import { renderVocabCatalogue, renderVocabPack, type RelationshipsView } from './vocab-views.js'

export const EMPORIUM_GO = 'emporium-go'
export const EMPORIUM_SEARCH = 'emporium-search'

const words = (error: unknown): string => error instanceof Error ? error.message : String(error)

const stateStyles = css`
  :host { display: block; box-sizing: border-box; height: 100%; min-height: 0; overflow: auto; color: var(--mn-color-text-primary); background: var(--mn-color-surface-base); font-family: var(--mn-font-chrome, system-ui, sans-serif); }
  .state { max-width: 56ch; padding: var(--mn-space-6, 24px); font-size: var(--mn-text-sm, 13px); line-height: 1.5; }
  .way { padding: var(--mn-space-3, 12px) var(--mn-space-5, 20px) 0; }
  .way + .vocab-pack { padding-top: var(--mn-space-3, 12px); }
  .state p { margin: 0 0 var(--mn-space-3, 12px); }
  .state code { font-family: var(--mn-font-mono, ui-monospace, monospace); overflow-wrap: anywhere; }
  .content-filter { padding: var(--mn-space-4, 16px) var(--mn-space-6, 24px) 0; font-size: var(--mn-text-sm, 13px); color: var(--mn-color-text-secondary); }
`

abstract class OverStore extends LitElement {
  protected readonly _locale = new LocaleController(this)
  @property({ attribute: false }) store!: EmporiumStore
  private unsubscribe: (() => void) | null = null

  connectedCallback(): void {
    super.connectedCallback()
    this.follow()
  }

  disconnectedCallback(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    super.disconnectedCallback()
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('store')) this.follow()
  }

  private follow(): void {
    this.unsubscribe?.()
    this.unsubscribe = this.store?.subscribe(() => this.requestUpdate()) ?? null
    if (this.store?.get().status === 'idle') void this.store.refresh()
  }

  protected go(route: Route): void {
    this.dispatchEvent(new CustomEvent<Route>(EMPORIUM_GO, { detail: route, bubbles: true, composed: true }))
  }

  protected failure(what: string, error: string, again: () => void): TemplateResult {
    return html`
      <div class="state" data-state="error" role="alert">
        <p>${what}</p>
        <p><code>${error}</code></p>
        <mn-button size="xs" variant="secondary" icon="refresh" @click=${again}>${t('Try again')}</mn-button>
      </div>`
  }
}

@customElement('emporium-catalogue')
export class EmporiumCatalogue extends OverStore {
  @property({ type: String }) query = ''
  /** The vocabulary that is open beside the list, by `vocabKey`. */
  @property({ type: String }) active = ''
  @property({ type: Boolean }) compact = false

  static styles = [vocabStyles, stateStyles]

  private matching(vocabs: readonly VocabSummary[]): readonly VocabSummary[] {
    const sought = this.query.trim().toLowerCase()
    return sought
      ? vocabs.filter((vocab) => [vocab.name, vocab.title, vocab.namespace].some((text) => text.toLowerCase().includes(sought)))
      : vocabs
  }

  render() {
    const { status, read, error } = this.store.get()
    if (!read) {
      return status === 'error'
        ? this.failure(t('The vocabularies could not be read.'), error ?? '', () => void this.store.refresh())
        : html`<div class="state" data-state="loading"><mn-loading .text=${t('Reading the vocabularies…')}></mn-loading></div>`
    }
    const shown = this.matching(read.vocabs)
    return html`<div class="content">
      ${this.query.trim()
        ? html`<div class="content-filter" role="status">${t('{n} of {total} match “{query}”.', { n: shown.length, total: read.vocabs.length, query: this.query.trim() })}</div>`
        : nothing}
      ${shown.length > 0 || !this.query.trim()
        ? renderVocabCatalogue(shown, {
            classCounts: read.classCounts,
            active: this.active,
            compact: this.compact,
            onOpen: (pack, version) => this.go({ kind: 'pack', pack, ...(version ? { version } : {}) }),
          })
        : nothing}
    </div>`
  }
}

@customElement('emporium-vocabulary')
export class EmporiumVocabulary extends OverStore {
  @property({ type: String }) name = ''
  @property({ type: String }) version = ''
  /** The class to bring into view. */
  @property({ type: String }) cls = ''
  /** The list is not in sight, so there is a way back to it. */
  @property({ type: Boolean }) back = false
  @state() private relationshipsView: RelationshipsView = 'list'
  @state() private failed = ''
  @state() private absent = false
  private brought = ''

  static styles = [vocabStyles, stateStyles]

  protected willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    if (changed.has('store') || changed.has('name') || changed.has('version')) void this.read()
  }

  protected updated(): void {
    const wanted = this.cls && this.pack() ? `${this.name}/${this.cls}` : ''
    if (wanted === this.brought) return
    this.brought = wanted
    if (wanted) void this.bring(wanted)
  }

  /** The cards, chips and badges above it take their size only once they have drawn themselves. */
  private async bring(wanted: string): Promise<void> {
    const parts = [...this.renderRoot.querySelectorAll('mn-card, mn-chip, mn-badge, mn-relations, mn-sparkline')]
    await Promise.all(parts.map((part) => (part as LitElement).updateComplete))
    if (this.isConnected && this.brought === wanted) {
      this.renderRoot.querySelector(`[data-class="${CSS.escape(this.cls)}"]`)?.scrollIntoView({ block: 'start' })
    }
  }

  private pack(): VocabPack | null {
    const read = this.store.get().read
    const vocab = read && findVocab(read.vocabs, this.name, this.version || undefined)
    return (vocab && read.packs[vocabKey(vocab)]) ?? null
  }

  private async read(): Promise<void> {
    const { store, name, version } = this
    this.failed = ''
    this.absent = false
    try {
      const pack = await store.load(name, version || undefined)
      if (store === this.store && name === this.name && version === this.version) this.absent = pack === null
    } catch (error) {
      if (store === this.store && name === this.name && version === this.version) this.failed = words(error)
    }
  }

  render() {
    const pack = this.pack()
    const way = this.back
      ? html`<div class="way"><mn-button size="xs" variant="secondary" icon="chevron-left" @click=${() => this.go({ kind: 'catalogue' })}>${t('Vocabularies')}</mn-button></div>`
      : nothing
    if (!pack) {
      if (this.failed) return html`${way}${this.failure(t('This vocabulary could not be read.'), this.failed, () => void this.read())}`
      if (this.absent) return html`${way}<div class="state" data-state="not-found" role="status"><p>${t('There is no vocabulary “{name}” here.', { name: this.version ? `${this.name} ${this.version}` : this.name })}</p></div>`
      return html`${way}<div class="state" data-state="loading"><mn-loading .text=${t('Reading the vocabulary…')}></mn-loading></div>`
    }
    const older = this.version ? { version: this.version } : {}
    return html`<div class="content">
      ${way}
      ${this.cls && !pack.classes.some((cls) => cls.name === this.cls)
        ? html`<div class="state" role="status"><p>${t('“{cls}” is not a class of this vocabulary.', { cls: this.cls })}</p></div>`
        : nothing}
      ${renderVocabPack(pack, {
        relationshipsView: this.relationshipsView,
        onRelationshipsView: (view) => { this.relationshipsView = view },
        activeClass: this.cls,
        onClassSelect: (cls) => this.go({ kind: 'class', pack: this.name, cls, ...older }),
      })}
    </div>`
  }
}

/** Both: the list alone until a vocabulary is open, then beside it where there is room. */
@customElement('emporium-vocabularies')
export class EmporiumVocabularies extends OverStore {
  @property({ attribute: false }) route: Route = { kind: 'catalogue' }
  @property({ type: String }) query = ''
  /** Typing in the search field brings the list back where there is room for one of the two. */
  @property({ type: Boolean }) searching = false
  @state() private narrow = false
  private observer: ResizeObserver | null = null

  static styles = css`
    :host { display: block; height: 100%; min-height: 0; background: var(--mn-color-surface-base); }
    .both { display: grid; grid-template-rows: minmax(0, 1fr); height: 100%; }
    .both[data-show='both'] { grid-template-columns: minmax(240px, 320px) minmax(0, 1fr); }
    .both[data-show='both'] emporium-vocabulary { border-inline-start: 1px solid var(--mn-color-border-default); }
  `

  connectedCallback(): void {
    super.connectedCallback()
    this.observer = new ResizeObserver(() => { this.narrow = this.clientWidth > 0 && this.clientWidth < 760 })
    this.observer.observe(this)
  }

  disconnectedCallback(): void {
    this.observer?.disconnect()
    super.disconnectedCallback()
  }

  render() {
    const { route } = this
    const open = route.kind !== 'catalogue'
    const show = !open || (this.narrow && this.searching) ? 'catalogue' : this.narrow ? 'vocabulary' : 'both'
    const vocab = open ? findVocab(this.store.get().read?.vocabs ?? [], route.pack, route.version) : undefined
    return html`
      <div class="both" data-show=${show}>
        ${show === 'vocabulary' ? nothing : html`<emporium-catalogue .store=${this.store} .query=${this.query} .active=${vocab ? vocabKey(vocab) : ''} ?compact=${show === 'both'}></emporium-catalogue>`}
        ${open && show !== 'catalogue'
          ? html`<emporium-vocabulary
              .store=${this.store}
              .name=${route.pack}
              .version=${route.version ?? ''}
              .cls=${route.kind === 'class' ? route.cls : ''}
              ?back=${show === 'vocabulary'}
            ></emporium-vocabulary>`
          : nothing}
      </div>`
  }
}

/** The row above them in Sophia: where one is, and the search. */
@customElement('emporium-head')
export class EmporiumHead extends LitElement {
  protected readonly _locale = new LocaleController(this)
  @property({ attribute: false }) route: Route = { kind: 'catalogue' }
  @property({ type: String }) query = ''

  static styles = css`
    :host { display: flex; flex: 1 1 auto; align-items: center; gap: var(--mn-space-4, 16px); min-width: 0; font-size: var(--mn-text-sm, 13px); }
    nav { display: flex; flex: 1 1 auto; gap: var(--mn-space-2, 8px); min-width: 0; overflow: hidden; white-space: nowrap; }
    nav button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
    nav [aria-current] { overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
    mn-search-input { flex: 0 1 240px; min-width: 110px; }
  `

  render() {
    const crumbs = routeCrumbs(this.route, t('Vocabularies'))
    return html`
      <nav aria-label=${t('Where you are')}>
        ${crumbs.map(({ label, route }, index) => index === crumbs.length - 1
          ? html`<span aria-current="page">${label}</span>`
          : html`<button type="button" @click=${() => this.dispatchEvent(new CustomEvent<Route>(EMPORIUM_GO, { detail: route }))}>${label}</button><span aria-hidden="true">/</span>`)}
      </nav>
      <mn-search-input
        .value=${this.query}
        .placeholder=${t('Search vocabularies')}
        .label=${t('Search vocabularies')}
        @mn-input=${(event: CustomEvent<MnSearchInputDetail>) => this.dispatchEvent(new CustomEvent<string>(EMPORIUM_SEARCH, { detail: event.detail.value }))}
      ></mn-search-input>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'emporium-catalogue': EmporiumCatalogue
    'emporium-vocabulary': EmporiumVocabulary
    'emporium-vocabularies': EmporiumVocabularies
    'emporium-head': EmporiumHead
  }
}
