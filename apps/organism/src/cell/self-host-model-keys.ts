/**
 * The keys for the companies whose models Sophia uses, as Settings shows them: whether each is set, and where from.
 * The engine keeps them (`model_keys`, `model_key_set`, `model_key_remove`), and never says one again.
 */
import { record, SelfHostControl, text, type Json, type SelfHostAccess } from './self-host-control.js'

export const MODEL_KEYS_SECTION = 'model-keys'

export type KeySource = 'settings' | 'environment' | 'keychain' | 'old-file'
export interface ModelKeyRow {
  readonly provider: string
  /** Where the key in use is kept; null when there is none. */
  readonly source: KeySource | null
  /** The old Garden app on this computer has a key for it. */
  readonly inOldApp: boolean
}

const TIMEOUT_MS = 10_000
/** A change waits for the services that read the key to start again. */
const CHANGE_TIMEOUT_MS = 60_000
const SOURCES: readonly string[] = ['settings', 'environment', 'keychain', 'old-file']

const rowsOf = (said: Json): ModelKeyRow[] => (Array.isArray(said.providers) ? said.providers : []).map(record)
  .filter(row => text(row.provider))
  .map(row => ({
    provider: text(row.provider),
    source: row.set === true ? (SOURCES.includes(text(row.source)) ? text(row.source) as KeySource : 'settings') : null,
    inOldApp: row.inOldApp === true,
  }))
  // Sophia itself asks OpenRouter alone; another is shown only where there is one to speak of.
  .filter(row => row.provider === 'openrouter' || row.source || row.inOldApp)

export class SelfHostModelKeys {
  private readonly engine: SelfHostControl
  constructor(access: SelfHostAccess, fetchImpl?: typeof fetch) { this.engine = new SelfHostControl(access, fetchImpl) }

  async load(): Promise<readonly ModelKeyRow[]> { return rowsOf(await this.engine.tool('model_keys', {}, TIMEOUT_MS)) }
  async save(provider: string, key: string): Promise<readonly ModelKeyRow[]> {
    return rowsOf(await this.engine.tool('model_key_set', { provider, key }, CHANGE_TIMEOUT_MS))
  }
  async copyFromOldApp(provider: string): Promise<readonly ModelKeyRow[]> {
    return rowsOf(await this.engine.tool('model_key_set', { provider, from: 'old-app' }, CHANGE_TIMEOUT_MS))
  }
  async remove(provider: string): Promise<readonly ModelKeyRow[]> {
    return rowsOf(await this.engine.tool('model_key_remove', { provider }, CHANGE_TIMEOUT_MS))
  }
}

export const providerName = (provider: string): string =>
  ({ openrouter: 'OpenRouter', anthropic: 'Anthropic', openai: 'OpenAI' })[provider] ?? provider
