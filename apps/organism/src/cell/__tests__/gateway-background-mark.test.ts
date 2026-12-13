/**
 * The background mark on the wire (cloud-4 runaway-hazards.md R1): a call made for a poll carries
 * `x-sophia-activity: background`, which the cloud-4 door reads to never wake a sleeping graph for it; a person's call
 * carries nothing. The real GatewayTransport and HostedGatewayMcpClient over real HTTP (happy-dom's own fetch, with the
 * same-origin policy off: the page and the door are different origins, and the door's CORS is not under test here) to a
 * loopback server that records what arrives (it stands where the door is).
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Window } from 'happy-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AuthProvider } from '@shrubbery/nucleus/contract'
import { GatewayTransport } from '../gateway-transport.js'
import { HostedGatewayMcpClient } from '../hosted-gateway-contract.js'
import { mcpRoomMirrorDumper } from '../room-mirror.js'

class Auth implements AuthProvider {
  token(): string { return 'made-up-session-token' }
  userId(): string { return 'person' }
  isAuthenticated(): boolean { return true }
  async whenReady(): Promise<void> {}
  onChange(): () => void { return () => undefined }
}

let server: Server
let base = ''
const seen: Array<{ path: string; headers: IncomingHttpHeaders }> = []
beforeEach(async () => {
  seen.length = 0
  server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', c => chunks.push(c))
    request.on('end', () => {
      seen.push({ path: request.url ?? '', headers: request.headers })
      const id = (JSON.parse(Buffer.concat(chunks).toString('utf8')) as { id?: number }).id ?? 1
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ jsonrpc: '2.0', id, result: { structuredContent: { data: '' } } }))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(async () => { await new Promise<void>(resolve => server.close(() => resolve())) })

describe('the background mark', () => {
  it('a poll\'s call carries x-sophia-activity: background; a person\'s call carries nothing', async () => {
    const page = new Window({ url: 'http://garden.example.invalid/', settings: { fetch: { disableSameOriginPolicy: true } } })
    const transport = new GatewayTransport({ gatewayBaseUrl: base, auth: new Auth(), routeOwner: 'user:abc', fetch: page.fetch.bind(page) as unknown as typeof fetch })
    const mcp = new HostedGatewayMcpClient(transport)
    await mcp.callTool('rdf_dump', { graphId: 'notes' })
    await mcp.callTool('rdf_dump', { graphId: 'notes' }, { background: true })
    // the room mirror's dumper over the same client: its periodic re-read is the background one
    const dumper = mcpRoomMirrorDumper(mcp)
    await dumper.dump('notes', 'urn:g', { background: true })
    await dumper.dump('notes', 'urn:g')
    expect(seen.map(s => s.path.endsWith('/mcp'))).toEqual([true, true, true, true])
    expect(seen.map(s => s.headers['x-sophia-activity'] ?? null)).toEqual([null, 'background', 'background', null])
    await page.happyDOM.close()
  })
})
