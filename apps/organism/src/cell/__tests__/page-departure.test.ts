import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthProvider } from '@shrubbery/nucleus/contract'
import { GatewayTransport } from '../gateway-transport.js'
import { deferDepartingReads } from '../page-departure.js'

function reader() {
  let actor = 'person'
  const sent: string[] = []
  const auth: AuthProvider = {
    token: () => 'token',
    userId: () => actor,
    isAuthenticated: () => true,
    whenReady: async () => {},
    onChange: () => () => {},
  }
  const transport = new GatewayTransport({
    gatewayBaseUrl: 'https://api.example.invalid',
    auth,
    routeOwner: 'user:person',
    fetch: async (_, init) => {
      const call = JSON.parse(String(init?.body))
      sent.push(call.params.name)
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: {} }))
    },
  })
  const request = (name: string) => transport.toolsCall('editions', name, { graphId: 'editions' })
  return { sent, request, switchUser() { actor = 'someoneElse' } }
}

describe('reads started while leaving a document', () => {
  let page: EventTarget
  afterEach(() => {
    page.dispatchEvent(new Event('pageshow'))
    vi.useRealTimers()
  })

  it('sends edits immediately, abandons queued reads on pagehide, and admits fresh reads on return', async () => {
    page = new EventTarget()
    const { request, sent } = reader()
    deferDepartingReads(page)
    deferDepartingReads(page)
    const reads = Promise.allSettled(['sparql_query', 'rdf_dump', 'get_backlinks', 'source_pull'].map(request))
    await request('source_push')
    await request('document_update')
    expect(sent).toEqual(['source_push', 'document_update'])
    page.dispatchEvent(new Event('pagehide'))
    page.dispatchEvent(new Event('pageshow'))
    for (const result of await reads) expect(result).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } })
    await request('sparql_query')
    expect(sent).toEqual(['source_push', 'document_update', 'sparql_query'])
  })

  it('resumes a cancelled navigation, then handles a later departure independently', async () => {
    vi.useFakeTimers()
    page = new EventTarget()
    const { request, sent } = reader()
    deferDepartingReads(page)
    const pending = request('source_pull')
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).toEqual([])
    await vi.advanceTimersByTimeAsync(1_500)
    await pending
    deferDepartingReads(page)
    page.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(request('rdf_dump')).rejects.toMatchObject({ name: 'AbortError' })
    expect(sent).toEqual(['source_pull'])
  })

  it('never sends an old read as the next account', async () => {
    vi.useFakeTimers()
    page = new EventTarget()
    const { request, sent, switchUser } = reader()
    deferDepartingReads(page)
    const outcome = Promise.allSettled([request('sparql_query')])
    await vi.advanceTimersByTimeAsync(10)
    switchUser()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await outcome).toMatchObject([{ status: 'rejected' }])
    expect(sent).toEqual([])
  })
})
