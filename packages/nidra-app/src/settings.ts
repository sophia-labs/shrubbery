/**
 * What Settings says about Nidra since round 2: who the being is and how Sophia Compute routes it. Nothing here is
 * edited: the routing is Compute's (its being's provider and model), the key is the profile's (DEEPSEEK_API_KEY for
 * the deepseek egress), set with gardend's own command, never through a page.
 */
import type { ComputeNidra, SettingsView } from './api.js'

export interface RoutingWords {
  readonly line: string
  readonly key: string
  /** The command that sets the missing key (or turns Compute on), or null when nothing is missing. */
  readonly fix: string | null
}

export function routingWords(compute: ComputeNidra | null, settings: SettingsView | null): RoutingWords {
  if (!compute) {
    return {
      line: 'Sophia Compute has no Nidra being here (its workflow nidra-chat-v1 is not registered): turn Compute on, or update it.',
      key: settings?.engine.keySet ? `The engine has a key (${settings.engine.keyFrom ?? 'set'}).` : 'No key.',
      fix: 'gardend service enable choreograph --profile ~/sophia',
    }
  }
  const routing = compute.routing
  const line = `${routing.model} through ${routing.provider}${routing.baseUrl ? ` (${routing.baseUrl})` : ''}, at most $${routing.maxCostUsd.toFixed(2)} and ${routing.maxTurns} turns a conversation.`
  if (!routing.knownProvider) return { line, key: `Compute has no egress for ${routing.provider}.`, fix: null }
  if (!routing.keyConfigured) {
    return {
      line,
      key: `No key: Compute reads ${routing.keyEnv} from the profile, and it is not set.`,
      fix: `gardend service env set ${routing.keyEnv} --profile ~/sophia`,
    }
  }
  return { line, key: `The key is set (${routing.keyEnv}, in the profile: Compute and the engine read the same one).`, fix: null }
}

/** Whether the engine runs on the being's routing, in words. */
export function engineWords(settings: SettingsView | null): string {
  if (!settings) return 'The engine has not said what it runs on.'
  const { engine, routing } = settings
  if (routing.from === 'compute') return `The engine answers with ${engine.model} too (${engine.endpoint}), as Compute routes the being.`
  return `The engine could not ask Compute (${routing.reason ?? 'no answer'}) and runs on ${engine.model} (${engine.endpoint}).`
}
