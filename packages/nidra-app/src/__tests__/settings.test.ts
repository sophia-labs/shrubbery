import { describe, expect, it } from 'vitest'
import { interpretHealth } from '../api.js'
import type { ComputeNidra, SettingsView } from '../api.js'
import { engineWords, routingWords } from '../settings.js'
import { tabFrom } from '../tabs.js'

const BEING = {
  label: 'Nidra', face: 'urn:sophia:face:nidra-crescent', agentId: 'agent-1bf361d63710b699', agentUri: 'urn:sophia:agent:agent-1bf361d63710b699',
  registeredName: 'nidra:user:owner/nidra', home: 'nidra', tools: ['nidra_ask'],
  witness: { memory: 'm', song: 's', salience: 'v' },
}
// What Compute's registry entry said on Vera's Sophia, 2026-11-03 (nidra-chat-v1 host facts).
const compute = (keyConfigured: boolean): ComputeNidra => ({
  being: BEING,
  routing: { provider: 'deepseek', model: 'deepseek-v4-pro', knownProvider: true, baseUrl: 'https://api.deepseek.com', keyEnv: 'DEEPSEEK_API_KEY', keyConfigured, maxCostUsd: 5, maxTurns: 24 },
})
const settings: SettingsView = {
  engine: { endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro', keySet: true, keyFrom: 'DEEPSEEK_API_KEY' },
  routing: { provider: 'deepseek', model: 'deepseek-v4-pro', from: 'compute', reason: null, checkedAt: '2026-11-04T07:09:08Z', keyEnv: 'DEEPSEEK_API_KEY' },
  being: BEING,
  editable: false,
}

describe('the being\'s routing, in words', () => {
  it('names the model, the egress and the budget, and that the key is set, never the key', () => {
    const words = routingWords(compute(true), settings)
    expect(words.line).toContain('deepseek-v4-pro through deepseek')
    expect(words.line).toContain('$5.00')
    expect(words.key).toContain('DEEPSEEK_API_KEY')
    expect(words.fix).toBeNull()
  })
  it('points at the one command that sets a missing key', () => {
    expect(routingWords(compute(false), settings).fix).toBe('gardend service env set DEEPSEEK_API_KEY --profile ~/sophia')
  })
  it('says when Compute has no Nidra, and how to turn it on', () => {
    expect(routingWords(null, settings).fix).toContain('gardend service enable choreograph')
  })
  it('says whether the engine runs on the being\'s routing', () => {
    expect(engineWords(settings)).toContain('as Compute routes the being')
    expect(engineWords({ ...settings, routing: { ...settings.routing, from: 'default', reason: 'Sophia Compute did not answer' } })).toContain('could not ask Compute')
  })
})

describe('the service health', () => {
  it('reads the states the service reports', () => {
    expect(interpretHealth(200, { ok: true, state: 'running', graphId: 'nidra' })).toEqual({ kind: 'running', graphId: 'nidra' })
    expect(interpretHealth(200, { ok: false, state: 'starting', graphId: 'cat' })).toEqual({ kind: 'starting', graphId: 'cat', reason: null })
    expect(interpretHealth(503, { ok: false, state: 'error', reason: 'Docker is not running' })).toEqual({ kind: 'error', graphId: 'nidra', reason: 'Docker is not running' })
  })
  it('reads what gardend says when the service is not there', () => {
    expect(interpretHealth(404, { error: 'no service nidra' }).kind).toBe('absent')
    expect(interpretHealth(503, { ok: false, code: 'service_unavailable', error: 'Nidra needs Docker' })).toEqual({ kind: 'off', reason: 'Nidra needs Docker', unavailable: true })
    expect(interpretHealth(502, { error: 'service nidra is not running' })).toEqual({ kind: 'off', reason: 'service nidra is not running', unavailable: false })
    expect(interpretHealth(403, null).kind).toBe('refused')
  })
})

describe('the address', () => {
  it('opens Ask unless the address names another view', () => {
    expect(tabFrom(null)).toBe('ask')
    expect(tabFrom('glossary')).toBe('glossary')
    expect(tabFrom('questions')).toBe('questions')
    expect(tabFrom('nonsense')).toBe('ask')
  })
})
