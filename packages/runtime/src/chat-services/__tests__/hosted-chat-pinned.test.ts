/**
 * A chat bound to one being: the hosted ChatService pinned to a headed workflow of its own (Nidra's `nidra-chat-v1`),
 * over a self-host's gardend proxy to its Choreograph (NO MOCKS: the real HTTP fixtures the self-host tests use).
 *
 * What it holds:
 *   - every conversation launches the pinned workflow, with the workspace chat's inputs and never a voice; no Domain
 *     Agent and no workspace assistant is tried;
 *   - the list asks for the pinned workflow's conversations only;
 *   - a fork ("Branch from here") is a new conversation of the same being, seeded with exactly the messages before the
 *     chosen one and naming the session it goes on from; the chosen message comes back to be sent again.
 */
import type { ChatEvent } from '@shrubbery/chat-kernel'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatService } from '../chat-service.js'
import { makeHostedChatService } from '../hosted-chat-service.js'
import { ChoreographSim, plainTurn, workspaceWorkflow } from './fixtures/choreograph-sim.js'
import { GARDEND_PROFILE_ID, GardendProxy } from './fixtures/gardend-proxy.js'
import { SobremesaRoutes } from './fixtures/sobremesa-routes.js'

class MemoryStorage {
  readonly values = new Map<string, string>()
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
  removeItem(key: string): void { this.values.delete(key) }
}

interface HappyDomControl {
  readonly happyDOM?: { setURL(url: string): void }
  readonly location: { href: string }
}
const page = (): HappyDomControl => globalThis.window as unknown as HappyDomControl

const GRAPH = 'nidra'
const PINNED = 'nidra-chat-v1'

/** Nidra's registry entry: the workspace chat's inputs (trigger, contextRefs, title, seed), no inference. */
function nidraWorkflow() {
  const entry = workspaceWorkflow({ seed: true, definitionDigest: 'c'.repeat(64) }) as Record<string, unknown>
  return { ...entry, name: PINNED, workflowUri: `urn:sophia:wf:${PINNED}` }
}

async function collect(handle: Awaited<ReturnType<ChatService['startTurn']>>) {
  const events: ChatEvent[] = []
  for await (const item of handle.events) events.push(item)
  return { events, outcome: await handle.done }
}

describe('a chat pinned to one being', () => {
  let sim: ChoreographSim
  let proxy: GardendProxy
  let routes: SobremesaRoutes
  let original: string
  let chat: ChatService
  beforeEach(async () => {
    sim = new ChoreographSim()
    await sim.start()
    proxy = new GardendProxy(sim)
    await proxy.start()
    routes = new SobremesaRoutes(sim)
    routes.sessions = []
    sim.workflows = [nidraWorkflow(), ...sim.workflows]
    original = page().location.href
    page().happyDOM?.setURL(`${proxy.base}/`)
    chat = makeHostedChatService({
      graphBaseUrl: () => proxy.chatBase,
      graphId: () => GRAPH,
      userId: () => GARDEND_PROFILE_ID,
      token: () => proxy.key,
      viaLocalService: true,
      storage: new MemoryStorage(),
      graphOwnerPrincipal: () => `user:${GARDEND_PROFILE_ID}`,
      resolveAttempts: 3,
      resolveDelayMs: 0,
      sleep: async () => undefined,
      pinnedWorkflow: { name: PINNED, label: 'Nidra' },
    })
  })
  afterEach(async () => {
    page().happyDOM?.setURL(original)
    await proxy.stop()
    await sim.stop()
  })

  it('launches the pinned workflow with the workspace chat\'s inputs, never a voice, and follows up in its session', async () => {
    sim.queueTurn(plainTurn('Rock, Latin, Metal, Alternative & Punk and Jazz.'))
    sim.queueTurn(plainTurn('Rock has 1,297 tracks.', { echo: true }))
    const created = await chat.createSession({ graphId: GRAPH })
    const first = await collect(await chat.startTurn(created.id, 'Which five genres have the most tracks?'))
    expect(first.outcome).toEqual({ state: 'completed' })
    const second = await collect(await chat.startTurn(created.id, 'And how many tracks does Rock have?'))
    expect(second.outcome).toEqual({ state: 'completed' })

    const invocations = sim.invocations()
    expect(invocations).toHaveLength(1)
    expect(invocations[0].body.target.workflowName).toBe(PINNED)
    expect(invocations[0].body.target.workflowUri).toBe(`urn:sophia:wf:${PINNED}`)
    expect(invocations[0].body.input.trigger.text).toBe('Which five genres have the most tracks?')
    expect(invocations[0].body.input.interactionMode).toBe('headed')
    expect(invocations[0].body.input).not.toHaveProperty('inference')
    expect(invocations[0].body.input).not.toHaveProperty('definitionDocumentId')
    expect(sim.calls('/commands', 'POST')).toHaveLength(1)
  })

  it('lists only the pinned workflow\'s conversations', async () => {
    await chat.listConversations!()
    const [asked] = sim.received.filter(item => item.query.get('view') === 'chat-sessions')
    expect(asked.query.get('workflow')).toBe(PINNED)
    expect(asked.query.get('graph_id')).toBe(GRAPH)
  })

  it('forks: a new conversation of the same being, seeded with the messages before the chosen one', async () => {
    sim.queueTurn(plainTurn('Rock, Latin, Metal, Alternative & Punk and Jazz.'))
    sim.queueTurn(plainTurn('Rock has 1,297 tracks.', { echo: true }))
    sim.queueTurn(plainTurn('Jazz has 130 tracks.'))
    const created = await chat.createSession({ graphId: GRAPH })
    await collect(await chat.startTurn(created.id, 'Which five genres have the most tracks?'))
    await collect(await chat.startTurn(created.id, 'And how many tracks does Rock have?'))
    const { messages } = await chat.hydrateSession(created.id)
    const second = messages.filter(message => message.role === 'user')[1]
    expect(second.content).toBe('And how many tracks does Rock have?')

    expect(chat.branchSession).toBeTypeOf('function')
    const branch = await chat.branchSession!(created.id, { id: second.id, content: second.content, userIndex: 1 })
    expect(branch.text).toBe('And how many tracks does Rock have?')
    expect(branch.session.id).not.toBe(created.id)
    expect(branch.session.title).toMatch(/fork$/)

    const forked = await collect(await chat.startTurn(branch.session.id, 'And how many tracks does Jazz have?'))
    expect(forked.outcome).toEqual({ state: 'completed' })
    // The seed holds exactly what came before the chosen message: the first question and its answer.
    expect(routes.seeds).toHaveLength(1)
    const seeded = routes.seeds[0].body as { messages: Array<{ role: string; text: string }> }
    expect(seeded.messages.map(message => [message.role, message.text])).toEqual([
      ['user', 'Which five genres have the most tracks?'],
      ['assistant', 'Rock, Latin, Metal, Alternative & Punk and Jazz.'],
    ])
    const launch = sim.invocations().at(-1)!
    expect(launch.body.target.workflowName).toBe(PINNED)
    expect(launch.body.input.seed.seedDigest).toBe(routes.seeds[0].digest)
    expect(launch.body.input.seed.window).toEqual({ kept: 2, omitted: 0, total: 2 })
    expect(launch.body.input.seed.continuesConversation.archiveConversationUrn).toMatch(/^urn:choreograph:agent-session:ags_/)
    expect(launch.body.input.seed.continuesConversation.revisionId).toBe(second.id)
  })
})
