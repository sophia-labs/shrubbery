/** Settings, Model keys: one row for each provider. A key is typed here and sent; it is never shown or read back. */
import { LocaleController, t } from '@shrubbery/nucleus'
import { SkinAware } from '@shrubbery/components'
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { providerName, type ModelKeyRow, type SelfHostModelKeys } from './self-host-model-keys.js'
import { ruledRows } from './ruled-rows-styles.js'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function sourceWords(row: ModelKeyRow): string {
  switch (row.source) {
    case 'settings': return t('Kept on this computer. Sophia does not show it again.')
    case 'environment': return t('It was given to Sophia when it started, and cannot be changed here.')
    case 'keychain': return t('It is in this Mac’s Keychain. Pictures use it, and chat does not. Save it here, and both do.')
    case 'old-file': return t('An earlier version of Sophia kept it on this computer.')
    default: return ''
  }
}

@customElement('shrubbery-model-keys')
export class ModelKeysView extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  @property({ attribute: false }) keys: SelfHostModelKeys | null = null
  @state() private rows: readonly ModelKeyRow[] | null = null
  @state() private failure = ''
  @state() private busy: string | null = null
  /** The row whose field is open, or whose removal is asked about. */
  @state() private open: { provider: string; kind: 'field' | 'remove' } | null = null
  @state() private refused: { provider: string; words: string } | null = null
  @state() private said: { provider: string; words: string } | null = null

  static styles = [ruledRows, css`
    form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px 20px; margin-top: 12px; }
    label { display: block; flex: 1 1 260px; max-width: 46ch; }
    input {
      box-sizing: border-box; width: 100%; margin-top: 4px; padding: 6px 0; color: inherit; background: transparent;
      border: 0; border-bottom: 1px solid var(--mn-color-text-primary, #111827); border-radius: 0; font: var(--mn-text-sm, 13px)/1.5 var(--mn-font-mono, ui-monospace, monospace);
    }
  `]

  protected override updated(changed: PropertyValues): void {
    if (changed.has('keys') && this.keys) void this.read()
    if (changed.has('open') && this.open) this.renderRoot.querySelector<HTMLElement>(this.open.kind === 'field' ? 'input' : '.question')?.focus()
  }

  private async read(): Promise<void> {
    try { this.rows = await this.keys!.load(); this.failure = '' } catch (error) { this.failure = words(error) }
  }

  private async act(provider: string, done: string, change: (keys: SelfHostModelKeys) => Promise<readonly ModelKeyRow[]>): Promise<void> {
    if (!this.keys || this.busy) return
    this.busy = provider
    this.refused = this.said = null
    try {
      this.rows = await change(this.keys)
      this.open = null
      this.said = { provider, words: done }
    } catch (error) {
      this.refused = { provider, words: words(error) }
    } finally {
      this.busy = null
    }
    if (!this.open) await this.back(provider)
  }

  private async back(provider: string): Promise<void> {
    await this.updateComplete
    this.renderRoot.querySelector<HTMLElement>(`[data-provider="${provider}"] .more button`)?.focus()
  }

  private show(provider: string, kind: 'field' | 'remove'): void {
    this.refused = this.said = null
    this.open = { provider, kind }
  }

  private close = (provider: string): void => {
    this.open = null
    this.refused = null
    void this.back(provider)
  }

  private escape(event: KeyboardEvent, provider: string): void {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    this.close(provider)
  }

  private renderField(row: ModelKeyRow): TemplateResult {
    const name = providerName(row.provider)
    return html`<form @keydown=${(event: KeyboardEvent) => this.escape(event, row.provider)} @submit=${(event: SubmitEvent) => {
      event.preventDefault()
      const key = (event.currentTarget as HTMLFormElement).querySelector('input')!.value.trim()
      if (key) void this.act(row.provider, t('Saved.'), keys => keys.save(row.provider, key))
    }}>
      <label>${t('Key from {name}', { name })}
        <input type="password" autocomplete="off" spellcheck="false" autocapitalize="off" required ?disabled=${this.busy !== null}></label>
      <button type="submit" class="text" ?disabled=${this.busy !== null}>${t('Save')}</button>
      <button type="button" class="text" ?disabled=${this.busy !== null} @click=${() => this.close(row.provider)}>${t('Cancel')}</button>
    </form>`
  }

  private renderRow(row: ModelKeyRow): TemplateResult {
    const { provider } = row
    const name = providerName(provider)
    const open = this.open?.provider === provider ? this.open.kind : null
    const waiting = this.busy !== null
    const offered = row.inOldApp && row.source !== 'environment' && row.source !== 'settings'
    return html`<li data-provider=${provider} data-source=${row.source ?? 'none'}>
      <h3 id="name-${provider}">${name}</h3><span class="state quiet">${row.source ? t('modelKeys.set') : t('modelKeys.notSet')}</span>
      <p class="quiet">${provider === 'openrouter' ? t('Chat answers with it, and Generate draws pictures with it.') : t('Sophia hands it to the services it runs.')}</p>
      ${row.source ? html`<p class="detail">${sourceWords(row)}</p>` : nothing}
      ${offered ? html`<p class="detail">${t('The old Garden app has a key for {name}.', { name })}</p>` : nothing}
      ${row.source === 'environment' || open ? nothing : html`<div class="more">
        <button type="button" class="text" ?disabled=${waiting} aria-describedby="name-${provider}" @click=${() => this.show(provider, 'field')}>${row.source ? t('Replace') : t('Add a key')}</button>
        ${offered ? html`<button type="button" class="text" ?disabled=${waiting} aria-describedby="name-${provider}"
          @click=${() => this.act(provider, t('Copied from the old Garden app, which keeps its own.'), keys => keys.copyFromOldApp(provider))}>${t('Use the key from the old app')}</button>` : nothing}
        ${row.source === 'settings' || row.source === 'old-file' ? html`<button type="button" class="text" ?disabled=${waiting} aria-describedby="name-${provider}" @click=${() => this.show(provider, 'remove')}>${t('Remove')}</button>` : nothing}
      </div>`}
      ${open === 'field' ? this.renderField(row) : nothing}
      ${open === 'remove' ? html`<div class="question" role="group" tabindex="-1" aria-labelledby="ask" @keydown=${(event: KeyboardEvent) => this.escape(event, provider)}>
        <p id="ask" class="strong">${t('Remove the key for {name}?', { name })}</p>
        ${provider === 'openrouter' ? html`<p>${t('Chat and Generate stop working until there is a key again.')}</p>` : nothing}
        <div class="more">
          <button type="button" class="text" ?disabled=${waiting} @click=${() => this.act(provider, t('Removed.'), keys => keys.remove(provider))}>${t('Remove it')}</button>
          <button type="button" class="text" ?disabled=${waiting} @click=${() => this.close(provider)}>${t('Keep it')}</button>
        </div>
      </div>` : nothing}
      <div role="status">${this.busy === provider ? html`<p class="detail quiet">${t('Sophia is changing it…')}</p>`
        : this.said?.provider === provider ? html`<p class="detail quiet">${this.said.words}</p>` : nothing}</div>
      ${this.refused?.provider === provider ? html`<p class="refused" role="alert">${this.refused.words}</p>` : nothing}
    </li>`
  }

  protected override render(): TemplateResult {
    return html`
      <p class="lead quiet">${t('A key stays on this computer.')}</p>
      ${this.failure ? html`<p class="refused" role="alert">${this.failure}</p>` : nothing}
      ${this.rows ? html`<ul aria-label=${t('Model keys')}>${this.rows.map(row => this.renderRow(row))}</ul>`
        : this.failure ? nothing : html`<p class="quiet" role="status">${t('Asking Sophia which keys it has…')}</p>`}
    `
  }
}

declare global {
  interface HTMLElementTagNameMap { 'shrubbery-model-keys': ModelKeysView }
}
