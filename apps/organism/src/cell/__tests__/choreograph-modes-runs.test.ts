/** The modes screen's runs: offered where the service keeps them, and never asked for where it has said it does not. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '@shrubbery/components'
import type { ChoreoModesSurface } from '@shrubbery/components'
import { bindChoreographModesSurface } from '../choreograph-modes-feature.js'
import { OxigraphMcpCell } from './choreograph-modes-cell.js'

let server: Server
let base = ''
let can: Record<string, unknown> | null = null
const seen: string[] = []

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://loopback.invalid')
    response.setHeader('access-control-allow-origin', '*')
    response.setHeader('access-control-allow-headers', '*, authorization')
    if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return }
    seen.push(url.pathname)
    if (url.pathname === '/me/capabilities' && can) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ schema: 'sophia.me.capabilities.v1', subject: 'alice', capabilities: { phanesControl: false, ...can } }))
    } else if (url.pathname.endsWith('/workflows/runs')) {
      // The hosted door's answer for a route that moved with Compute.
      response.writeHead(410, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { code: 'compute_moved' } }))
    } else {
      response.writeHead(503); response.end()
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
})
beforeEach(() => { seen.length = 0 })
afterEach(() => { document.body.replaceChildren() })

async function hosted(answer: Record<string, unknown> | null): Promise<ChoreoModesSurface> {
  can = answer
  const surface = document.createElement('choreo-modes-surface')
  document.body.append(surface)
  bindChoreographModesSurface(surface, {
    rawMcp: new OxigraphMcpCell(),
    auth: { userId: () => 'alice', token: () => 'bearer', whenReady: async () => {}, onChange: () => () => {} },
    runtime: { mode: () => 'hosted', graphBaseUrl: (id: string) => `${base}/g/${id}` },
    gateway: { gatewayBaseUrl: base, graphs: async () => [] },
    rest: {},
  }, 'graph-a')
  await vi.waitFor(() => expect(seen).toContain('/me/capabilities'))
  await new Promise(resolve => setTimeout(resolve, 100))
  await surface.updateComplete
  return surface
}
const screens = (surface: ChoreoModesSurface) => [...surface.shadowRoot!.querySelectorAll<HTMLElement>('[data-screen]')].map(item => item.dataset.screen)
const asked = () => seen.filter(path => path.endsWith('/workflows/runs'))

describe('the modes screen on the hosted service', () => {
  it.each([
    ['says it keeps no runs', { workflowRuns: false }],
    ['is older than the question', {}],
    ['cannot be reached', null],
  ])('a service that %s: no Runs, no run panel, and no request for them', async (_name, answer) => {
    const surface = await hosted(answer)
    expect(screens(surface)).toEqual(['overview', 'agents', 'modes'])
    expect(surface.shadowRoot!.querySelector('[aria-label="Recent workflow runs"]')).toBeNull()
    expect(surface.shadowRoot!.querySelector('[aria-label="Mode inventory"]')).not.toBeNull()
    expect(asked()).toEqual([])
  })

  it('a service that keeps them: Runs is there, and the list is read', async () => {
    const surface = await hosted({ workflowRuns: true })
    expect(screens(surface)).toEqual(['overview', 'agents', 'modes', 'runs'])
    await vi.waitFor(() => expect(asked()).toHaveLength(1))
    await vi.waitFor(() => expect(surface.shadowRoot!.querySelector('[aria-label="Recent workflow runs"]')?.textContent).toContain('Run history is not available in this workspace.'))
    expect(surface.shadowRoot!.textContent).not.toContain('410')
  })
})
