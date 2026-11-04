/** The model settings form: only what the person changed is sent, and the key only when typed. */

export interface ModelSettings {
  readonly endpoint: string
  readonly model: string
  readonly keySet: boolean
  readonly keyFrom: 'nidra' | 'openrouter' | null
}

export interface SettingsForm {
  readonly endpoint: string
  readonly model: string
  /** What the person typed into the key field; never filled from the server. */
  readonly key: string
}

export interface SettingsPayload {
  endpoint?: string
  model?: string
  key?: string
}

export function settingsPayload(saved: Pick<ModelSettings, 'endpoint' | 'model'>, form: SettingsForm): SettingsPayload {
  const payload: SettingsPayload = {}
  const endpoint = form.endpoint.trim()
  const model = form.model.trim()
  const key = form.key.trim()
  if (endpoint && endpoint !== saved.endpoint.trim()) payload.endpoint = endpoint
  if (model && model !== saved.model.trim()) payload.model = model
  if (key) payload.key = key
  return payload
}

/** A plain check before saving: an endpoint is an http(s) URL. Returns what is wrong, or null. */
export function endpointProblem(endpoint: string): string | null {
  const text = endpoint.trim()
  if (!text) return null
  try {
    const url = new URL(text)
    return url.protocol === 'https:' || url.protocol === 'http:' ? null : 'The endpoint must start with https:// (or http://).'
  } catch {
    return 'The endpoint is not a web address.'
  }
}

export function keyStatus(settings: Pick<ModelSettings, 'keySet' | 'keyFrom'>): string {
  if (!settings.keySet) return 'No key is set.'
  if (settings.keyFrom === 'openrouter') return 'A key is set (your OpenRouter key).'
  return "A key is set (in Nidra's settings)."
}
