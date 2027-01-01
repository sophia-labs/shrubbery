// @vitest-environment node
/**
 * A refused run, from the page to a real HTTP server that answers in gardend's two shapes: its own
 * (`{ ok: false, error, code }`) and the one it passes on from Sophia Compute (`{ error: { message } }`).
 * The same path against a real gardend is `self-host-routes` in scripts/test-real.mjs.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readGraphPlanRun, startGraphPlanRun, stopGraphPlanRun } from '../graph-plan.js'
import { refusalWords } from '../compute-refusal.js'

let server: Server
let origin = ''
let answer: { status: number; body: string } = { status: 200, body: '{}' }
let service: { status: number; body: unknown } = { status: 404, body: {} }
const seen: { path: string; authorization?: string }[] = []

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = request.url ?? ''
    seen.push({ path, authorization: request.headers.authorization })
    const said = path === '/api/services/choreograph/status' ? { status: service.status, body: JSON.stringify(service.body) } : answer
    response.writeHead(said.status, { 'content-type': 'application/json' })
    response.end(said.body)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
})
beforeEach(() => { seen.length = 0; service = { status: 404, body: {} } })

const at = () => ({ origin, token: 'key', mount: '/services/choreograph' })
const run = () => startGraphPlanRun(at(), { graphId: 'notes', graphOwner: 'user:default', definition: 'urn:wf', digest: 'sha256:0', inputs: {} })
const gardend = (code: string, error: string) => { answer = { status: 503, body: JSON.stringify({ ok: false, error, code }) } }

async function said(act: () => Promise<unknown>, why: 'start' | 'other' = 'start'): Promise<string> {
  const error = await act().then(() => { throw new Error('it was not refused') }, (reason: unknown) => reason)
  return refusalWords(error, at(), why)
}

describe('why Sophia Compute did not do it', () => {
  it('turned off: says so, and how to turn it on', async () => {
    gardend('service_not_enabled', 'the service choreograph is turned off here')
    const words = await said(run)
    expect(words).toBe('Sophia Compute is turned off on this computer, so the workflow did not start. To turn it on, run: gardend service enable choreograph')
    expect(seen.map(s => s.path)).toEqual(['/services/choreograph/api/workflows/run'])
  })

  it('a gardend with no code for that answers "not ready": its status tells the two apart', async () => {
    gardend('service_not_ready', 'the service choreograph is not ready')
    service = { status: 200, body: { state: 'stopped', enabled: false, configured: true } }
    expect(await said(run)).toMatch(/^Sophia Compute is turned off on this computer, so the workflow did not start\./)
    expect(seen.at(-1)).toEqual({ path: '/api/services/choreograph/status', authorization: 'Bearer key' })
    service = { status: 200, body: { state: 'stopped', enabled: true, configured: true } }
    expect(await said(run)).toBe('Sophia Compute is starting. Try again in a moment.')
    service = { status: 200, body: { state: 'needs_owner', enabled: true, reason: 'It needs a model key.' } }
    expect(await said(run)).toBe('It needs a model key.')
    service = { status: 403, body: {} }
    expect(await said(run)).toBe('Sophia Compute is starting. Try again in a moment.')
  })

  it('not installed, and not runnable on this computer', async () => {
    gardend('service_not_installed', 'the service choreograph is not installed here')
    expect(await said(run)).toBe('Sophia Compute is not installed here.')
    gardend('service_unavailable', 'Sophia Compute needs Node.js 22.19 or newer.')
    expect(await said(run)).toBe('Sophia Compute needs Node.js 22.19 or newer.')
  })

  it('keeps the words of Sophia Compute itself, in either of its shapes', async () => {
    answer = { status: 409, body: JSON.stringify({ error: { code: 'digest_mismatch', message: 'the plan changed since it was approved' } }) }
    expect(await said(run)).toBe('the run did not start: the plan changed since it was approved')
    answer = { status: 404, body: JSON.stringify({ error: 'Run not found' }) }
    expect(await said(() => stopGraphPlanRun(at(), 'r1'), 'other')).toBe('the run did not stop: Run not found')
    expect(await said(() => readGraphPlanRun(at(), 'r1'), 'other')).toBe('the run could not be read: Run not found')
  })

  it('stopping and reading say "turned off" without speaking of a start', async () => {
    gardend('service_not_enabled', 'off')
    for (const act of [() => stopGraphPlanRun(at(), 'r1'), () => readGraphPlanRun(at(), 'r1')]) {
      expect(await said(act, 'other')).toBe('Sophia Compute is turned off on this computer. To turn it on, run: gardend service enable choreograph')
    }
  })

  it('an answer with no words still names its status', async () => {
    answer = { status: 502, body: '<html>' }
    expect(await said(run)).toBe('the run did not start: HTTP 502')
  })
})
