// @vitest-environment node
// (happy-dom drops an explicit `authorization` header from a request whose credentials are 'omit', or 'same-origin' and
// cross-origin; a browser sends it. The hosted client sends its bearer exactly that way, so this file runs on Node's fetch.)
/**
 * The cloud-4 hosted chat on the ride client (NO MOCKS: three real HTTP servers; a door-shaped front that
 * authenticates a bearer and serves the owner-scoped `/o/{owner}/g/{graph}/sessions...` routes, `/chat/models` and
 * `/billing/balance`; and the ride sim behind it that speaks the protocol as vehicle-host does).
 *
 * What it holds (cloud-4 choreograph-port.md section 2.2, P6):
 *   - every ride request goes to the owner-scoped base, with the bearer, and carries no graph in a body;
 *   - the picker's voices come from `/chat/models` (the Choreograph catalogue, and the same catalogue as the cloud-4 door
 *     serves it, `sophia.chat-model-catalogue.v1`), with the price footnote; the balance line reads `/billing/balance`
 *     (the door's own fields) for the signed-in person only;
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
/**
 * The headers the door's CORS lets a browser send cross-origin (`cloudflare/door/src/hygiene.mjs` CORS_ALLOW_HEADERS), plus the
 * CORS-safelisted `accept`. The SPA is on the web host and the door's API on `api.`, so a header outside this list never arrives.
 * Node's fetch does no CORS, so the list is checked against what the client sends.
 */
const DOOR_CORS_ALLOWS = new Set(['accept', 'authorization', 'content-type', 'idempotency-key', 'mcp-protocol-version', 'mcp-session-id', 'prefer',
  'x-public-token', 'x-public-alias', 'x-sophia-graph-generation', 'x-vehicle-client-id', 'last-event-id'])
/** What the user agent adds by itself: not the client's to choose. */
const USER_AGENT_HEADERS = new Set(['accept-encoding', 'connection', 'user-agent', 'referer', 'content-length', 'origin', 'host', 'accept-language', 'cache-control', 'pragma'])

class MemoryStorage {
  private readonly values = new Map<string, string>()
  get length(): number { return this.values.size }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null }
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
  removeItem(key: string): void { this.values.delete(key) }
}

/**
 * A door-shaped front: owner-scoped graph routes to the ride sim, the account's two reads, and a switch for credit. The
 * bodies it answers are the cloud-4 door's own (platform `cloudflare/door`): the balance as `src/money/http.mjs` balanceRoute
 * writes it, the 402 as `src/chat/ride.mjs` moneyRefusal and `failure` write it.
 */
class DoorFront {
  server!: Server
  base = ''
  outOfCredit = false
  balanceFor = SUB
  balance = 1_234_567
  held = 0
  models: unknown = { schema: 'choreograph.chat-models.v1', pricing: { markupPercent: 20 }, models: [] }
  readonly requests: { method: string; path: string; authorization?: string }[] = []
  /** Every header name a client sent (less what the user agent adds). */
  readonly headerNames = new Set<string>()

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
    for (const name of Object.keys(req.headers)) if (!USER_AGENT_HEADERS.has(name) && !name.startsWith('sec-')) this.headerNames.add(name)
    this.requests.push({ method: req.method ?? 'GET', path: `${url.pathname}${url.search}`, authorization: req.headers.authorization })
    if (req.headers.authorization !== `Bearer ${BEARER}`) {
      this.json(res, 401, { error: 'unauthorized: not signed in', code: 'unauthorized' })
      return
    }
    if (url.pathname === '/chat/models') {
      this.json(res, 200, this.models)
      return
    }
    if (url.pathname === '/billing/balance') {
      const available = this.balance - this.held
      this.json(res, 200, {
        userId: this.balanceFor, balanceMicroUsd: this.balance, heldMicroUsd: this.held, availableMicroUsd: available, lifetimeUsageMicroUsd: 0,
        floorMicroUsd: 0, initialized: true, feeBps: 2000, gateMode: 'enforce', tier: 'free', modelTier: 'free', signupGrantMicroUsd: 1_000_000,
      })
      return
    }
    const scoped = /^\/o\/([^/]+)\/g\/([^/]+)(\/sessions(?:\/.*)?)$/.exec(url.pathname)
    if (!scoped || decodeURIComponent(scoped[1] as string) !== OWNER) {
      this.json(res, 404, { error: 'not found: route', code: 'not_found' })
      return
    }
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(chunk as Buffer))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      if (this.outOfCredit && req.method === 'POST' && url.pathname.endsWith('/commands')) {
        return this.json(res, 402, {
          protocol: 'sophia.vehicle-ride.v2',
          type: 'error',
          code: 'out_of_credit',
          message: "You're out of credits.",
          details: { money: 'insufficient_credit' },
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
        res.flushHeaders()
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

/** `GET /chat/models?view=chat` as the cloud-4 door answers it (`cloudflare/door/src/money/http.mjs` modelsRoute); made-up rows. */
const doorRow = (id: string, name: string, promptUsd: number | null, completionUsd: number | null, extra: Record<string, unknown> = {}) => ({
  id, name, provider: 'openrouter', vendor: id.split('/')[0], contextLength: 128_000, maxCompletionTokens: null,
  promptPerMillionUsd: promptUsd, completionPerMillionUsd: completionUsd, tools: true, reasoning: false, inputModalities: ['text'],
  houseDefault: false, tiered: false, tier: 'free', allowed: true,
  precisions: [{ precision: 'any', promptPerMillionUsd: promptUsd, completionPerMillionUsd: completionUsd, providers: null }],
  ...extra,
})
const DOOR_MODELS = {
  schema: 'sophia.chat-model-catalogue.v1', provider: 'openrouter', fetchedAt: '2026-11-30T00:00:00.000Z', stale: false, source: 'catalogue',
  houseDefault: { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', admissible: true },
  pricing: { currency: 'USD', unit: 'per-million-tokens', source: 'openrouter-live-catalogue', markupPercent: 20, markupBps: 2000, precision: { values: ['any'], default: 'any', fullQuantizations: [] } },
  count: 3,
  models: [
    doorRow('deepseek/deepseek-v4-flash', 'DeepSeek: DeepSeek V4 Flash', 0.12, 0.48, { houseDefault: true }),
    doorRow('anthropic/claude-sonnet-5', 'Anthropic: Claude Sonnet 5', 3.6, 18, { tier: 'paid', allowed: false, contextLength: 200_000 }),
    doorRow('vendor/unpriced', 'Unpriced', null, null, { tier: 'paid' }),
  ],
}

function service(options: { refused?: (operation: 'branch' | 'duplicate') => string | null; account?: boolean; userId?: string; token?: () => string | undefined } = {}) {
  return makeRideChatService({
    baseUrl: () => `${door.base}/o/${encodeURIComponent(OWNER)}`,
    graphId: () => GRAPH,
    token: options.token ?? (() => BEARER),
    role: () => 'owner',
    storage,
    longPollMs: 500,
    ...(options.refused ? { refusedOperation: options.refused } : {}),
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

  it('sends only headers the door\'s CORS lets through from the web host', async () => {
    door.models = DOOR_MODELS
    const svc = service()
    await svc.probeCapabilities?.()
    await svc.balance?.()
    const { id } = await svc.createSession({ title: null })
    svc.setSessionModel?.(id, 'deepseek/deepseek-v4-flash')
    sim.scripts.push([{ kind: 'say', text: 'Hello.' }])
    await (await svc.startTurn(id, 'Hi')).done
    await svc.listSessions()
    expect(door.headerNames.has('authorization')).toBe(true)
    expect(door.headerNames.has('x-vehicle-client-id')).toBe(true)
    expect([...door.headerNames].filter(name => !DOOR_CORS_ALLOWS.has(name))).toEqual([])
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

describe('branching and duplicating', () => {
  it('are available where nobody refuses them, and the answer is one object until it changes', () => {
    const svc = service()
    expect(svc.capabilities).toMatchObject({ branch: { available: true }, duplicate: { available: true } })
    expect(svc.capabilities).toBe(svc.capabilities)
  })

  it('carry the reason when the service will refuse them, and open when it stops', () => {
    let ready = false
    const svc = service({ refused: operation => (ready ? null : `no ${operation} yet`) })
    expect(svc.capabilities?.branch).toEqual({ available: false, reason: 'no branch yet' })
    expect(svc.capabilities?.duplicate).toEqual({ available: false, reason: 'no duplicate yet' })
    ready = true
    expect(svc.capabilities?.branch).toEqual({ available: true })
  })
})

describe('voices, footnote and balance', () => {
  it('offers no voices before the catalogue answers, and lists them from the door once it has', async () => {
    door.models = DOOR_MODELS
    const svc = service()
    expect(svc.models()).toEqual([])
    expect(svc.capabilities?.voice).toBe(false)
    let heard = 0
    svc.subscribe?.(() => { heard += 1 })
    const capabilities = await svc.probeCapabilities?.()
    expect(capabilities?.voice).toBe(true)
    expect(svc.capabilities?.voice).toBe(true)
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
    // a list of rows without the catalogue's schema is not a catalogue; nor is a stale one (the door's seed table before its
    // first refresh says stale: true)
    expect(parseVoices({ models: DOOR_MODELS.models })).toBeNull()
    expect(parseVoices({ ...DOOR_MODELS, stale: true })).toBeNull()
    expect(parseVoices(null)).toBeNull()
    const signedOut = service({ token: () => undefined })
    await signedOut.probeCapabilities?.()
    expect(signedOut.models()).toEqual([])
  })

  it('reads the balance for the signed-in person only, with the door\'s facts; nothing available means no request', async () => {
    const mine = await service().balance?.()
    expect(mine).toMatchObject({ initialized: true, balanceMicroUsd: 1_234_567, canMakeRequests: null, facts: { feeBps: 2000, gateMode: 'enforce' } })
    door.held = door.balance
    expect(await service().balance?.()).toMatchObject({ balanceMicroUsd: 1_234_567, canMakeRequests: false })
    door.held = 0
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

describe('the door on OpenCode Zen', () => {
  it('reads the voice of a conversation the door names `opencode/<id>`', async () => {
    door.models = { ...DOOR_MODELS, provider: 'opencode', models: [doorRow('deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 0.144, 0.576, { provider: 'opencode', houseDefault: true })] }
    sim.summaryModel = 'opencode/deepseek-v4.1-flash'
    const svc = service()
    await svc.probeCapabilities?.()
    const { id } = await svc.createSession({ title: null })
    expect(svc.sessionModelId?.(id)).toBe('deepseek-v4.1-flash')
    expect(svc.models().map(v => v.id)).toEqual(['deepseek-v4.1-flash'])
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
    expect(failure.billing).toEqual({ kind: 'insufficient_credit', balanceMicroUsd: null, requiredMicroUsd: null })
    expect(failure.message).toContain("You're out of credits.")
    expect(failure.recovery).toBe('none')
  })

  it('is the banner too when a run is refused part-way (the door names the code: out_of_credit)', async () => {
    const svc = service()
    const { id } = await svc.createSession({ title: null })
    sim.scripts.push([{ kind: 'refuse', code: 'out_of_credit', message: "You're out of credits." }])
    const turn = await svc.startTurn(id, 'Hi')
    const outcome = await turn.done
    expect(outcome.state).toBe('failed')
    const failure = (outcome as { failure: unknown }).failure
    expect(failure).toBeInstanceOf(ChatBillingFailure)
    expect((failure as ChatBillingFailure).billing.kind).toBe('insufficient_credit')
  })

  it('a run refused for the day\'s limit ends in the door\'s words as the reply\'s error, not the credit banner', async () => {
    const svc = service()
    const { id } = await svc.createSession({ title: null })
    sim.scripts.push([{ kind: 'refuse', code: 'credit_pool_exhausted', message: 'the free allowance for today is used up' }])
    const turn = await svc.startTurn(id, 'Hi')
    const seen: { type: string; message?: string }[] = []
    for await (const event of turn.events) seen.push(event as { type: string; message?: string })
    // a run that fails after its message was delivered is a completed turn with an error (the ride client's rule for any model error)
    expect((await turn.done).state).toBe('completed')
    expect(seen.find(event => event.type === 'error')?.message).toContain('free allowance')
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
