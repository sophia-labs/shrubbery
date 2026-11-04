/**
 * Settings: the model Nidra's engine talks to. Saved through the service into gardend's service
 * settings (`gardend service env set`, owner-only), never kept in the page. The key is write-only:
 * this page never receives it, so it can never show it back.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { NidraClient } from '../api.js'
import { endpointProblem, keyStatus, settingsPayload, type ModelSettings } from '../settings.js'
import { loading, problem } from '../ui.js'

export class NidraSettings extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  /** The service is restarting (the shell polls its health and says when it is back). */
  @property({ type: Boolean }) restarting = false

  @state() private saved: ModelSettings | null = null
  @state() private loadError: string | null = null
  @state() private endpoint = ''
  @state() private model = ''
  @state() private key = ''
  @state() private saving = false
  @state() private message: string | null = null
  @state() private saveError: string | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
  }

  updated(changed: Map<string, unknown>): void {
    // Back from a restart: read what the service now uses.
    if (changed.has('restarting') && changed.get('restarting') === true && !this.restarting) void this.load()
  }

  async load(): Promise<void> {
    try {
      const saved = await this.client.settings()
      this.saved = saved
      this.endpoint = saved.endpoint ?? ''
      this.model = saved.model ?? ''
      this.loadError = null
    } catch (error) {
      this.loadError = `The settings could not be read: ${(error as Error).message}`
    }
  }

  private async save(): Promise<void> {
    if (!this.saved || this.saving) return
    const payload = settingsPayload(this.saved, { endpoint: this.endpoint, model: this.model, key: this.key })
    if (!Object.keys(payload).length) return
    const wrong = payload.endpoint ? endpointProblem(payload.endpoint) : null
    if (wrong) {
      this.saveError = wrong
      return
    }
    this.saving = true
    this.saveError = null
    this.message = null
    try {
      await this.client.saveSettings(payload)
      this.key = ''
      this.message = 'Saved. Nidra is restarting to use it; this takes up to a minute.'
      this.dispatchEvent(new CustomEvent('nidra-restarting', { bubbles: true, composed: true }))
    } catch (error) {
      this.saveError = `Not saved: ${(error as Error).message}`
    } finally {
      this.saving = false
    }
  }

  render() {
    if (this.loadError && !this.saved) return html`<section class="nidra-card">${problem(this.loadError, () => void this.load())}</section>`
    if (!this.saved) return loading()
    const payload = settingsPayload(this.saved, { endpoint: this.endpoint, model: this.model, key: this.key })
    const changed = Object.keys(payload).length > 0
    return html`
      <section class="nidra-card nidra-settings">
        <h2>The model Nidra uses</h2>
        <p class="nidra-quiet">Any OpenAI-compatible chat endpoint. OpenRouter works; so does a model on this computer.</p>
        <form @submit=${(event: Event) => {
          event.preventDefault()
          void this.save()
        }}>
          <label class="nidra-field">
            <span>Endpoint</span>
            <input type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://openrouter.ai/api/v1" .value=${this.endpoint}
              @input=${(event: Event) => (this.endpoint = (event.target as HTMLInputElement).value)} />
          </label>
          <label class="nidra-field">
            <span>Model</span>
            <input type="text" autocomplete="off" spellcheck="false" placeholder="anthropic/claude-sonnet-5.5" .value=${this.model}
              @input=${(event: Event) => (this.model = (event.target as HTMLInputElement).value)} />
          </label>
          <label class="nidra-field">
            <span>Key</span>
            <input type="password" autocomplete="new-password" spellcheck="false" placeholder=${this.saved.keySet ? 'Leave empty to keep the key that is set' : 'Paste the key for this endpoint'} .value=${this.key}
              @input=${(event: Event) => (this.key = (event.target as HTMLInputElement).value)} />
            <small class="nidra-quiet">${keyStatus(this.saved)} Nidra keeps it in this Sophia’s service settings, readable only by you; it is never shown here.</small>
          </label>
          ${problem(this.saveError)}
          ${this.message ? html`<p class="nidra-note" role="status">${this.restarting ? html`<span class="nidra-spinner" aria-hidden="true"></span> ` : nothing}${this.restarting ? this.message : 'Saved. Nidra is using it now.'}</p>` : nothing}
          <div class="nidra-actions">
            <mn-button variant="primary" size="sm" type="button" ?loading=${this.saving} ?disabled=${!changed || this.saving || this.restarting} @click=${() => void this.save()}>Save</mn-button>
          </div>
        </form>
      </section>`
  }
}

if (!customElements.get('nidra-settings')) customElements.define('nidra-settings', NidraSettings)
