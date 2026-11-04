import { describe, expect, it } from 'vitest'
import { interpretHealth } from '../api.js'
import { endpointProblem, keyStatus, settingsPayload } from '../settings.js'
import { tabFrom } from '../tabs.js'

const saved = { endpoint: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-5.5' }

describe('the settings payload', () => {
  it('sends nothing when nothing changed, and never an empty key', () => {
    expect(settingsPayload(saved, { ...saved, key: '' })).toEqual({})
    expect(settingsPayload(saved, { ...saved, key: '   ' })).toEqual({})
  })
  it('sends only what changed', () => {
    expect(settingsPayload(saved, { ...saved, model: ' openai/gpt-5 ', key: '' })).toEqual({ model: 'openai/gpt-5' })
    expect(settingsPayload(saved, { ...saved, key: ' sk-or-123 ' })).toEqual({ key: 'sk-or-123' })
  })
  it('never clears a setting by emptying its field', () => {
    expect(settingsPayload(saved, { endpoint: '', model: '', key: '' })).toEqual({})
  })
  it('checks the endpoint', () => {
    expect(endpointProblem('https://openrouter.ai/api/v1')).toBeNull()
    expect(endpointProblem('http://127.0.0.1:11434/v1')).toBeNull()
    expect(endpointProblem('ftp://x')).not.toBeNull()
    expect(endpointProblem('openrouter')).not.toBeNull()
  })
  it('says where the key comes from, never what it is', () => {
    expect(keyStatus({ keySet: false, keyFrom: null })).toBe('No key is set.')
    expect(keyStatus({ keySet: true, keyFrom: 'openrouter' })).toContain('OpenRouter')
    expect(keyStatus({ keySet: true, keyFrom: 'nidra' })).toContain("Nidra's settings")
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
    expect(tabFrom('nonsense')).toBe('ask')
  })
})
