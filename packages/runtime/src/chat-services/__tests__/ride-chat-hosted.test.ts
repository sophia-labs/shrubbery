/**
 * The cloud-4 hosted chat on the ride client (NO MOCKS: three real HTTP servers; a door-shaped front that
 * authenticates a bearer and serves the owner-scoped `/o/{owner}/g/{graph}/sessions...` routes, `/chat/models` and
 * `/billing/balance`; and the ride sim behind it that speaks the protocol as vehicle-host does).
 *
 * What it holds (cloud-4 choreograph-port.md section 2.2, P6):
 *   - every ride request goes to the owner-scoped base, with the bearer, and carries no graph in a body;
 *   - the picker's voices come from `/chat/models` (both the Choreograph catalogue and the door's own list), with the
 *     price footnote; the balance line reads `/billing/balance` for the signed-in person only;
 *   - a voice chosen before the first message travels with it as `openrouter/<id>`;
 *   - a 402 `out_of_credit` is a billing refusal (the banner's words and the balance), not a raw error;
 *   - without `account`, none of this exists (the self-host's chat is untouched);
 *   - sign-out forgets the slots and keeps the browser's id.
 */
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChatBillingFailure } from '../chat-service.js'
import { makeRideChatService, parseVoices, purgeRideChatState } from '../ride-chat-service.js'
import { RideSim, SECRET } from './fixtures/ride-sim.js'

const GRAPH = 'notes'
const OWNER = 'user:11111111-1111-4111-8111-111111111111'
const SUB = '22222222-2222-4222-8222-222222222222'
const BEARER = 'door-bearer-1'

class MemoryStorage {
  private readonly values = new Map<string, string>()
  get length(): number { return this.values.size }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null }
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
  removeItem(key: string): void { this.values.delete(key) }
}

/** A door-shaped front: owner-scoped graph routes to the ride sim, the account's two reads, and a switch for credit. */
class DoorFront {
  server!: Server
  base = ''
  outOfCredit = false
  balanceFor = SUB
  models: unknown = { schema: 'choreograph.chat-models.v1', pricing: { markupPercent: 20 }, models: [] }
  readonly requests: { method: string; path: string; authorization?: string }[] = []

  constructor(private readonly sim: RideSim) {}

  async start(): Promise<void> {
    this.server = createServer((req, res) => this.handle(req, res))
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve))
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise<void>(resolve => this.server.close(() => resolve()))
  }

  private json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', this.base)
    this.requests.push({ method: req.method ?? 'GET', path: `${url.pathname}${url.search}`, authorization: req.headers.authorization })
    if (req.headers.authorization !== `Bearer ${BEARER}`) return this.json(res, 401, { error: 'unauthorized: not signed in', code: 'unauthorized' })
    if (url.pathname === '/chat/models') return this.json(res, 200, this.models)
    if (url.pathname === '/billing/balance') {
      return this.json(res, 200, { userId: this.balanceFor, initialized: true, balanceMicroUsd: 1_234_567, can_make_requests: true })
    }
    const scoped = /^\/o\/([^/]+)\/g\/([^/]+)(\/sessions(?:\/.*)?)$/.exec(url.pathname)
    if (!scoped || decodeURIComponent(scoped[1] as string) !== OWNER) return this.json(res, 404, { error: 'not found: route', code: 'not_found' })
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(chunk as Buffer))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      if (this.outOfCredit && req.method === 'POST' && url.pathname.endsWith('/commands')) {
        return this.json(res, 402, {
          protocol: 'sophia.vehicle-ride.v2',
          type: 'error',
          code: 'out_of_credit',
          message: 'out of credit',
          details: { balanceMicroUsd: 0, requiredMicroUsd: 15_000 },
        })
      }
      const upstream = httpRequest(`${this.sim.base}${scoped[3]}${url.search}`, {
        method: req.method,
        headers: {
          ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}),
          ...(req.headers.accept ? { accept: req.headers.accept } : {}),
          ...(req.headers['x-vehicle-client-id'] ? { 'x-vehicle-client-id': req.headers['x-vehicle-client-id'] } : {}),
          'x-internal-service': SECRET,
          'x-user-id': SUB,
          'x-sophia-caller-role': 'owner',
          'x-graph-id': scoped[2] as string,
          'x-graph-owner': OWNER,
          'x-sophia-graph-role': 'owner',
        },
      }, incoming => {
        res.writeHead(incoming.statusCode ?? 502, { 'content-type': String(incoming.headers['content-type'] ?? 'application/json') })
        incoming.pipe(res)
      })
      upstream.on('error', () => { if (!res.headersSent) this.json(res, 502, { error: 'upstream failed' }) })
      upstream.end(body)
    })
  }
}

let sim: RideSim
let door: DoorFront
let storage: MemoryStorage

const DOOR_MODELS = {
  models: [
    { id: 'deepseek/deepseek-v4-flash', label: 'DeepSeek V4 Flash', tier: 'free', inputMicrosPerMTok: 120_000, outputMicrosPerMTok: 480_000, contextTokens: 128_000, houseDefault: true },
    { id: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5', tier: 'paid', inputMicrosPerMTok: 3_600_000, outputMicrosPerMTok: 18_000_000, contextTokens: 200_000, allowed: false },
    { id: 'vendor/unpriced', label: 'Unpriced', tier: 'paid' },
  ],
}

function service(options: { account?: boolean; userId?: string; token?: () => string | undefined } = {}) {
  return makeRideChatService({
    baseUrl: () => `${door.base}/o/${encodeURIComponent(OWNER)}`,
    graphId: () => GRAPH,
    token: options.token ?? (() => BEARER),
    role: () => 'owner',
    storage,
    longPollMs: 500,
    ...(options.account === false ? {} : { account: { gatewayBaseUrl: door.base, userId: () => options.userId ?? SUB } }),
  })
}

beforeEach(async () => {
  sim = new RideSim()
  await sim.start()
  door = new DoorFront(sim)
  await door.start()
  storage = new MemoryStorage()
})

afterEach(async () => {
  await door.stop()
  await sim.stop()
})

describe('the hosted ride chat at the owner-scoped door', () => {
  it('creates a conversation under the owner path with the bearer, naming no graph in the body', async () => {
    const svc = service()
    const created = await svc.createSession({ title: null })
    const create = door.requests.find(item => item.method === 'POST' && item.path.endsWith('/sessions'))
    expect(create?.path).toBe(`/o/${encodeURIComponent(OWNER)}/g/${GRAPH}/sessions`)
    expect(create?.authorization).toBe(`Bearer ${BEARER}`)
    const simCreate = sim.received.find(item => item.method === 'POST' && item.path === '/sessions')
    expect(simCreate?.body.graphId).toBeUndefined()
    expect(sim.sessions.get(created.id)?.graphId).toBe(GRAPH)
  })

  it('reads the bearer afresh for every request (a renewed token is used at once)', async () => {
    let token = BEARER
    const svc = service({ token: () => token })
    await svc.createSession({ title: null })
    token = 'a-different-bearer'
    await expect(svc.listSessions()).rejects.toThrow()
    expect(door.requests.at(-1)?.authorization).toBe('Bearer a-different-bearer')
  })
})

describe('voices, footnote and balance', () => {
  it('offers no voices before the catalogue answers, and lists them from the door once it has', async () => {
    door.models = DOOR_MODELS
    const svc = service()
    expect(svc.models()).toEqual([])
    expect(svc.capabilities.voice).toBe(false)
    let heard = 0
    svc.subscribe?.(() => { heard += 1 })
    const capabilities = await svc.probeCapabilities?.()
    expect(capabilities?.voice).toBe(true)
    expect(svc.capabilities.voice).toBe(true)
    expect(heard).toBe(1)
    const voices = svc.models()
    expect(voices.map(v => v.id)).toEqual(['deepseek/deepseek-v4-flash', 'anthropic/claude-sonnet-5', 'vendor/unpriced'])
    expect(voices[0]).toMatchObject({ house: true, priceInPerMTok: 0.12, priceOutPerMTok: 0.48, contextLength: 128_000 })
    expect(voices[1]).toMatchObject({ disabled: true, disabledReason: expect.stringContaining('plan') })
    expect(voices[2]).toMatchObject({ disabled: true, disabledReason: expect.stringContaining('No price') })
    expect(door.requests.find(item => item.path.startsWith('/chat/models'))?.path).toBe('/chat/models?view=chat&limit=1000')
  })

  it('reads Choreograph\'s catalogue too, and says which fee its prices include', async () => {
    door.models = {
      schema: 'choreograph.chat-models.v1',
      pricing: { markupPercent: 20 },
      models: [{ id: 'moonshotai/kimi-k2.6', name: 'Kimi K2.6', promptPerMillionUsd: 0.7, completionPerMillionUsd: 2.8, tools: true, houseDefault: true }],
    }
    const svc = service()
    await svc.probeCapabilities?.()
    expect(svc.models()[0]).toMatchObject({ id: 'moonshotai/kimi-k2.6', house: true, priceInPerMTok: 0.7 })
    expect(svc.voiceFootnote?.()).toContain('20%')
  })

  it('leaves the picker empty when the answer is not a catalogue, or the door refuses', async () => {
    door.models = { hello: 'world' }
    const svc = service()
    await svc.probeCapabilities?.()
    expect(svc.models()).toEqual([])
    expect(parseVoices(null)).toBeNull()
    const signedOut = service({ token: () => undefined })
    await signedOut.probeCapabilities?.()
    expect(signedOut.models()).toEqual([])
  })

  it('reads the balance for the signed-in person only', async () => {
    const mine = await service().balance?.()
    expect(mine).toMatchObject({ initialized: true, balanceMicroUsd: 1_234_567, canMakeRequests: true })
    expect(await service({ userId: 'someone-else' }).balance?.()).toBeNull()
    expect(await service({ token: () => undefined }).balance?.()).toBeNull()
  })

  it('has no voices, no footnote and no balance without an account (the self-host)', async () => {
    door.models = DOOR_MODELS
    const svc = service({ account: false })
    await svc.probeCapabilities?.()
    expect(svc.models()).toEqual([])
    expect(svc.voiceFootnote?.()).toBeNull()
    expect(await svc.balance?.()).toBeNull()
    expect(door.requests.some(item => item.path.startsWith('/chat/models') || item.path === '/billing/balance')).toBe(false)
  })
})

describe('the first message', () => {
  it('carries the voice chosen before it, as the ride model, and only once', async () => {
    door.models = DOOR_MODELS
    const svc = service()
    await svc.probeCapabilities?.()
    const { id } = await svc.createSession({ title: null })
    expect(() => svc.setSessionModel?.(id, 'anthropic/claude-sonnet-5')).toThrow(/not on offer/)
    expect(() => svc.setSessionModel?.(id, 'no/such-voice')).toThrow(/not on offer/)
    svc.setSessionModel?.(id, 'deepseek/deepseek-v4-flash')
    expect(svc.sessionModelId?.(id)).toBe('deepseek/deepseek-v4-flash')
    sim.scripts.push([{ kind: 'say', text: 'Hello.' }])
    const turn = await svc.startTurn(id, 'Hi')
    await turn.done
    expect(sim.commandsOf('prompt')[0]?.body.model).toBe('openrouter/deepseek/deepseek-v4-flash')
    sim.scripts.push([{ kind: 'say', text: 'Again.' }])
    await (await svc.startTurn(id, 'Again')).done
    expect(sim.commandsOf('prompt')[1]?.body.model).toBeUndefined()
  })
})

describe('out of credit', () => {
  it('is a billing refusal with the balance and what the call needed, never a raw error', async () => {
    const svc = service()
    const { id } = await svc.createSession({ title: null })
    door.outOfCredit = true
    const error = await svc.startTurn(id, 'Hi').then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(ChatBillingFailure)
    const failure = error as ChatBillingFailure
    expect(failure.billing).toEqual({ kind: 'insufficient_credit', balanceMicroUsd: 0, requiredMicroUsd: 15_000 })
    expect(failure.message).toContain("You're out of credits.")
    expect(failure.recovery).toBe('none')
  })

  it('stays a plain ride failure on the self-host, whose 402 is about a model key', async () => {
    const svc = service({ account: false })
    const { id } = await svc.createSession({ title: null })
    door.outOfCredit = true
    const error = await svc.startTurn(id, 'Hi').then(() => null, (e: unknown) => e)
    expect(error).not.toBeInstanceOf(ChatBillingFailure)
    expect(error).toBeInstanceOf(Error)
  })
})

describe('sign-out', () => {
  it('forgets the slots and local titles, and keeps this browser\'s id', async () => {
    const svc = service()
    const { id } = await svc.createSession({ title: null })
    svc.bindSlotSession(0, id)
    storage.setItem(`sophia.ride.title.${id}`, 'a private title')
    expect(storage.getItem('sophia.ride.client-id')).toMatch(/^browser-/)
    const removed = purgeRideChatState(storage)
    expect(removed).toBeGreaterThanOrEqual(2)
    expect(storage.getItem(`sophia.ride.title.${id}`)).toBeNull()
    expect(storage.getItem(`sophia.ride.${GRAPH}.slots`)).toBeNull()
    expect(storage.getItem('sophia.ride.client-id')).toMatch(/^browser-/)
  })
})
