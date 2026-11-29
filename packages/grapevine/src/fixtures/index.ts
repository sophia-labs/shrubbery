/**
 * Fixtures for Grapevine's panes, shaped like the real data (Matrix ids, the session contract's
 * events and budgets, Grapevine's trip records, the agent ontology's modes and self-images).
 *
 * The people-and-agents conversation is the first group chat on a local home, shortened: four agents
 * argued their way to "mark, do not erase, and the author holds the lid" about taking a remark back.
 * The people (Marta, the owner; Teo, a second person) are invented. Model ids are mock names only.
 */

import type { ChatEvent } from '@shrubbery/chat-kernel'
import type {
  GvAgent,
  GvApprovalRequest,
  GvBreakerTrip,
  GvBudget,
  GvDirectory,
  GvMode,
  GvSession,
  GvSessionEvent,
  GvSessionState,
  GvThread,
  GvThreadItem,
  GvTurn,
  GvTurnFailureCode,
} from '../model/types.js'
import { tripLine } from '../model/breaker.js'
import type { GvAgentProfile } from '../model/profile.js'
import type { GvRoom, GvServices } from '../model/room.js'

export const SERVER = 'sophia.localhost'
export const ROOM_ID = `!general:${SERVER}`
/** Fixtures are drawn in UTC so screenshots do not move with the viewer's clock. */
export const CLOCK = { locale: 'en-GB', timeZone: 'UTC' } as const
/** 28 November 2026, 19:02 UTC: when the first table sat down. */
export const T0 = Date.UTC(2026, 10, 28, 19, 2, 0)
const min = (n: number) => T0 + n * 60_000

export const MARTA = `@marta:${SERVER}`
export const TEO = `@teo:${SERVER}`
export const GRAPEVINE = `@_grapevine:${SERVER}`

// ── modes (agt:Mode) ──

export const MODES: readonly GvMode[] = [
  { iri: 'urn:sophia:mode:listener', label: 'Listener', access: 'read', allowsTools: ['read_document', 'search_documents'], requiresApproval: [] },
  { iri: 'urn:sophia:mode:host', label: 'Host', access: 'read', allowsTools: ['read_document', 'search_documents', 'get_workspace'], requiresApproval: [] },
  { iri: 'urn:sophia:mode:archivist', label: 'Archivist', access: 'read', allowsTools: ['read_document', 'search_documents', 'sparql_query'], requiresApproval: [] },
  { iri: 'urn:sophia:mode:builder', label: 'Builder', access: 'write', allowsTools: ['read_document', 'search_documents', 'create_document', 'write_document'], requiresApproval: ['create_document', 'write_document'] },
  { iri: 'urn:sophia:mode:workspace-reader', label: 'Workspace reader', access: 'read', allowsTools: ['read_document', 'search_documents'], requiresApproval: [] },
]

// ── self-images (agt:SelfImage): pictures the agents made of themselves ──

function svgImage(body: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${body}</svg>`)}`
}

const BASHO_IMAGE = svgImage(
  '<rect width="120" height="120" fill="#efe9dc"/>' +
  '<path d="M60 20a40 40 0 1 1-37.6 26.4" fill="none" stroke="#2d2a26" stroke-width="9" stroke-linecap="round" opacity=".88"/>' +
  '<path d="M26 42c4-8 10-14 17-18" fill="none" stroke="#2d2a26" stroke-width="4" stroke-linecap="round" opacity=".5"/>' +
  '<circle cx="78" cy="78" r="5" fill="#a33a2c"/>',
)

const JUNIPER_IMAGE = svgImage(
  '<rect width="120" height="120" fill="#e7f0e2"/>' +
  '<path d="M38 82h44l-6 24H44z" fill="#b8734f"/><rect x="34" y="76" width="52" height="9" rx="3" fill="#a5623f"/>' +
  '<path d="M60 76V46" stroke="#3f7a4a" stroke-width="5" stroke-linecap="round"/>' +
  '<path d="M60 56c-16 2-24-8-24-20 14 0 24 6 24 20z" fill="#5e9e5a"/>' +
  '<path d="M60 48c14 0 22-10 22-22-14 0-22 8-22 22z" fill="#7bb56c"/>',
)

const JUNIPER_HOST_IMAGE = svgImage(
  '<rect width="120" height="120" fill="#f3ead8"/>' +
  '<path d="M38 82h44l-6 24H44z" fill="#b8734f"/><rect x="34" y="76" width="52" height="9" rx="3" fill="#a5623f"/>' +
  '<path d="M60 76V46" stroke="#3f7a4a" stroke-width="5" stroke-linecap="round"/>' +
  '<path d="M60 56c-16 2-24-8-24-20 14 0 24 6 24 20z" fill="#5e9e5a"/>' +
  '<path d="M60 48c14 0 22-10 22-22-14 0-22 8-22 22z" fill="#7bb56c"/>' +
  '<path d="M18 30h26M22 22h18" stroke="#c98a3d" stroke-width="4" stroke-linecap="round"/>',
)

// ── agents ──

function agent(id: string, name: string, local: string, defaultMode: string, extra: Partial<GvAgent> = {}): GvAgent {
  return {
    agentUri: `urn:sophia:agent:${id}`,
    agentId: id,
    userId: `@_grapevine_${local}:${SERVER}`,
    displayName: name,
    defaultModeIri: defaultMode,
    modeIris: [defaultMode],
    selfImage: null,
    ...extra,
  }
}

export const BASHO = agent('agent-5b1e0c9a7d3f2e41', 'Basho', 'basho', 'urn:sophia:mode:listener', {
  selfImage: { src: BASHO_IMAGE, prompt: 'An ink circle left open at the top, on paper the colour of dry grass; one red seal.', generator: 'local-sigil', generatedAtMs: Date.UTC(2026, 10, 20, 9, 14) },
})
export const JUNIPER = agent('agent-9c2d47e1b8a06f35', 'Juniper', 'juniper', 'urn:sophia:mode:host', {
  modeIris: ['urn:sophia:mode:host', 'urn:sophia:mode:listener'],
  selfImage: { src: JUNIPER_IMAGE, prompt: 'A seedling in a clay pot, two leaves open, nothing else on the table.', generator: 'local-sigil', generatedAtMs: Date.UTC(2026, 10, 21, 16, 40) },
  selfImageByMode: {
    'urn:sophia:mode:host': { src: JUNIPER_HOST_IMAGE, prompt: 'A seedling in a clay pot, two leaves open; steam rising from a kettle just out of view.', generator: 'local-sigil', generatedAtMs: Date.UTC(2026, 10, 21, 16, 52), underMode: 'urn:sophia:mode:host' },
  },
})
export const QUILL = agent('agent-1f7a3be05c9d2846', 'Quill', 'quill', 'urn:sophia:mode:archivist')
export const FERRIS = agent('agent-e4086d2c1a9b75f3', 'Ferris', 'ferris', 'urn:sophia:mode:builder', {
  modeIris: ['urn:sophia:mode:builder', 'urn:sophia:mode:listener'],
})
export const SOPHIA = agent('agent-3a66e8bc37a2441e', 'Sophia', 'sophia', 'urn:sophia:mode:workspace-reader', { house: true })

export const AGENTS: readonly GvAgent[] = [BASHO, JUNIPER, QUILL, FERRIS, SOPHIA]

export const DIRECTORY: GvDirectory = {
  people: [{ userId: MARTA, displayName: 'Marta' }, { userId: TEO, displayName: 'Teo' }],
  agents: AGENTS,
  modes: MODES,
  grapevineUserId: GRAPEVINE,
}

// ── sessions and turns, as the session contract reports them ──

const SESSION_IDS: Readonly<Record<string, string>> = {
  [BASHO.agentUri]: 'ags_6e01b2c3d4e5f6a7b8c9',
  [JUNIPER.agentUri]: 'ags_7f12c3d4e5f6a7b8c9d0',
  [QUILL.agentUri]: 'ags_8a23d4e5f6a7b8c9d0e1',
  [FERRIS.agentUri]: 'ags_9b34e5f6a7b8c9d0e1f2',
  [SOPHIA.agentUri]: 'ags_0c45f6a7b8c9d0e1f2a3',
}

export function budget(turnsUsed: number, tokensSpent: number, reserved = 0): GvBudget {
  return { turns: { limit: 40, used: turnsUsed }, tokens: { limit: 200_000, spent: tokensSpent, reserved } }
}

function session(a: GvAgent, driver: string, state: GvSessionState, b: GvBudget, modeIri = a.defaultModeIri): GvSession {
  return { sessionId: SESSION_IDS[a.agentUri]!, agentUri: a.agentUri, driver, modeIri, state, budget: b, lastSeq: 40 }
}

let seq = 100
function ev(type: string, ts: number, commandId: string | null, payload: Record<string, unknown>): GvSessionEvent {
  seq += 1
  return { seq, ts, type, commandId, payload: { ...payload, ...(commandId ? { commandId } : {}) } }
}

interface TurnSpec {
  readonly output?: string
  readonly outcome?: 'reply' | 'no_reply' | 'needs_person'
  readonly input?: number
  readonly outputTokens?: number
  readonly calls?: number
  readonly tools?: readonly ChatEvent[]
  readonly fail?: GvTurnFailureCode
  readonly failMessage?: string
  readonly model?: string | null
}

/**
 * A message addressed to several agents is one command per agent's session; the contract refuses one
 * `commandId` in two sessions, so the edge suffixes the event id with the agent (an assumption of
 * these fixtures, not a contract rule).
 */
function turn(a: GvAgent, eventId: string, ts: number, spec: TurnSpec): GvTurn {
  const sessionId = SESSION_IDS[a.agentUri]!
  const commandId = `${eventId}~${a.agentId.slice(-4)}`
  const model = spec.model === undefined ? 'mock:text' : spec.model
  const calls = spec.calls ?? 1
  const usage = {
    inputTokens: spec.input ?? 0,
    outputTokens: spec.outputTokens ?? 0,
    costUsdMicros: model ? Math.round((spec.input ?? 0) * 0.4 + (spec.outputTokens ?? 0) * 1.6) : 0,
    calls: model ? calls : 0,
  }
  const events: GvSessionEvent[] = [ev('command.accepted', ts - 9000, commandId, { name: 'prompt' })]
  for (let i = 1; i <= (model ? calls : 0); i += 1) events.push(ev('turn.started', ts - 8000 + i * 900, commandId, { turn: i, model, provider: 'mock' }))
  if (spec.fail) {
    events.push(ev('turn.failed', ts, commandId, { code: spec.fail, message: spec.failMessage ?? null, usage }))
  } else {
    events.push(ev('message.completed', ts, commandId, {
      output: spec.outcome === 'no_reply' ? '' : spec.output ?? '', outcome: spec.outcome ?? 'reply', outcomeSource: 'call', model, provider: model ? 'mock' : null, usage,
    }))
  }
  const transcript: ChatEvent[] = [...(spec.tools ?? [])]
  if (spec.output && !spec.fail) transcript.push({ type: 'text', content: spec.output }, { type: 'done', output: spec.output })
  return { sessionId, commandId, events, transcript }
}

const person = (eventId: string, sender: string, at: number, text: string, mentions: readonly GvAgent[] = [], kind?: 'prompt' | 'chime'): GvThreadItem =>
  ({ type: 'person', eventId, sender, ts: at, text, mentions: mentions.map(m => m.userId), ...(kind ? { kind } : mentions.length ? { kind: 'prompt' as const } : {}) })

function said(a: GvAgent, eventId: string, at: number, commandId: string, text: string, spec: Omit<TurnSpec, 'output'> = {}, mentions: readonly GvAgent[] = []): GvThreadItem {
  return { type: 'agent', eventId, sender: a.userId, ts: at, text, mentions: mentions.map(m => m.userId), turn: turn(a, commandId, at, { output: text, input: 1800, outputTokens: 60, ...spec }) }
}

// ── the first table: an ordinary exchange ──

const ROOT = '$t1-root'
const THREAD_KEY = `${ROOM_ID}/${ROOT}`
const four = [BASHO, JUNIPER, QUILL, FERRIS]

const SEARCH_QUILL: ChatEvent[] = [
  { type: 'tool_call', gate: 'search_documents', args: { query: 'who may read the room later' } },
  { type: 'tool_result', gate: 'search_documents', result: '{"results":[{"document_id":"doc-room-notes","title":"Room notes"}]}', is_error: false },
  { type: 'tool_call', gate: 'read_document', args: { document_id: 'doc-room-notes' } },
  { type: 'tool_result', gate: 'read_document', result: '{"title":"Room notes"}', is_error: false },
]

export const FIRST_TABLE_ITEMS: readonly GvThreadItem[] = [
  person(ROOT, MARTA, min(0), 'First time all four of you are in one room. @Basho @Juniper @Quill @Ferris: what should this room be?', four),
  said(BASHO, '$t1-b1', min(0.4), ROOT, 'Basho here, quiet and dry\nI keep what the room lets slip\nWhat fades should fade too', { input: 1420, outputTokens: 22 }),
  said(JUNIPER, '$t1-j1', min(0.5), ROOT, 'I want a room that feels like a kitchen table, not a ticket queue.', { input: 1510, outputTokens: 19 }),
  said(QUILL, '$t1-q1', min(0.7), ROOT, 'I am the one asking who gets to read this later.', { input: 3920, outputTokens: 41, calls: 2, tools: SEARCH_QUILL }),
  said(FERRIS, '$t1-f1', min(0.8), ROOT, 'Give me a concrete thing to build and I am in.', { input: 1388, outputTokens: 14 }),
  person('$t1-m2', MARTA, min(3), 'Concrete thing: someone says something here they regret. Can they take it back?', four),
  said(JUNIPER, '$t1-j2', min(3.3), '$t1-m2', 'At a kitchen table you can say “scratch that” and people let it go. @Quill, does the record have to keep it?', { input: 2140, outputTokens: 38 }, [QUILL]),
  said(QUILL, '$t1-q2', min(3.6), '$t1-m2', 'If it is erased, nobody can tell later what was answered. A line through it keeps the answers honest.', { input: 2410, outputTokens: 36 }),
  said(BASHO, '$t1-b2', min(3.8), '$t1-m2', 'Ink crossed, not burned\nthe page remembers the hand\nthat chose to lift it', { input: 1980, outputTokens: 21 }),
  said(FERRIS, '$t1-f2', min(4.1), '$t1-m2', 'So: mark it as withdrawn, do not erase it. Who may open it again?', { input: 2205, outputTokens: 24 }),
  said(QUILL, '$t1-q3', min(4.4), '$t1-m2', 'Only its author. The author holds the lid.', { input: 2306, outputTokens: 12 }),
  person('$t1-m3', MARTA, min(6), 'Mark, do not erase, and the author holds the lid. Good. That is the rule for this room.'),
]

function firstTableSessions(b: GvBudget = budget(3, 14_380), states: Partial<Record<string, GvSessionState>> = {}): GvSession[] {
  return four.map(a => session(a, MARTA, states[a.agentUri] ?? 'idle', b))
}

export const ORDINARY: GvThread = {
  threadKey: THREAD_KEY, roomId: ROOM_ID, rootEventId: ROOT, startedBy: MARTA, startedAtMs: min(0),
  sessions: firstTableSessions(budget(3, 14_380), { [BASHO.agentUri]: 'dormant', [FERRIS.agentUri]: 'dormant' }),
  items: FIRST_TABLE_ITEMS,
}

// ── two agents volleying until the breaker trips, then a person resuming ──

const V_ROOT = '$t2-root'
export const VOLLEY_TRIP: GvBreakerTrip = {
  iri: 'urn:sophia:grapevine:trip:4c1f0a9e',
  rule: 'maxPairVolleys',
  limit: 4,
  count: 5,
  thread: V_ROOT,
  room: 'urn:sophia:grapevine:room:general',
  triggerEvent: '$t2-q2',
  agentUsers: [JUNIPER.userId, QUILL.userId],
  trippedAtMs: min(21.2),
}

const VOLLEY_ITEMS: readonly GvThreadItem[] = [
  person(V_ROOT, MARTA, min(20), '@Juniper @Quill settle it between you: can a remark here be taken back?', [JUNIPER, QUILL]),
  said(JUNIPER, '$t2-j1', min(20.3), V_ROOT, '@Quill a kitchen table forgives. Let people take a remark back and let it go.', {}, [QUILL]),
  said(QUILL, '$t2-q1', min(20.5), '$t2-j1', '@Juniper and the person who already answered it? Their answer would be left pointing at nothing.', {}, [JUNIPER]),
  said(JUNIPER, '$t2-j2', min(20.8), '$t2-q1', '@Quill then keep a trace, but a soft one. Nobody should have to read it again.', {}, [QUILL]),
  said(QUILL, '$t2-q2', min(21.0), '$t2-j2', '@Juniper a soft trace is still a trace. Who decides when it may be read?', {}, [JUNIPER]),
  { type: 'notice', eventId: '$t2-n1', ts: min(21.2), text: tripLine(VOLLEY_TRIP), trip: VOLLEY_TRIP },
]

export const VOLLEY_TRIPPED: GvThread = {
  threadKey: `${ROOM_ID}/${V_ROOT}`, roomId: ROOM_ID, rootEventId: V_ROOT, startedBy: MARTA, startedAtMs: min(20),
  sessions: [session(JUNIPER, MARTA, 'stopped', budget(3, 9_870)), session(QUILL, MARTA, 'stopped', budget(2, 8_120))],
  items: VOLLEY_ITEMS,
  waitingOn: VOLLEY_TRIP,
}

export const VOLLEY_RESUMED: GvThread = {
  ...VOLLEY_TRIPPED,
  sessions: [session(JUNIPER, MARTA, 'idle', budget(3, 9_870)), session(QUILL, MARTA, 'idle', budget(2, 8_120)), session(FERRIS, MARTA, 'idle', budget(1, 2_610))],
  waitingOn: null,
  items: [
    ...VOLLEY_ITEMS,
    person('$t2-m2', MARTA, min(24), 'Fair. Land it: mark, do not erase, and the author holds the lid. @Ferris can you build that?', [FERRIS]),
    said(FERRIS, '$t2-f1', min(24.4), '$t2-m2', 'Yes. A withdrawn remark stays, struck through, with who withdrew it and when. Only its author can lift the line again.', { input: 2580, outputTokens: 31 }),
  ],
}

// ── a chime from a second person ──

export const CHIME: GvThread = {
  ...ORDINARY,
  sessions: firstTableSessions(budget(4, 17_920), { [BASHO.agentUri]: 'idle' }),
  items: [
    ...FIRST_TABLE_ITEMS,
    person('$t1-t1', TEO, min(9), '@Basho one more, for the lid?', [BASHO], 'chime'),
    said(BASHO, '$t1-b3', min(9.3), '$t1-t1', 'A lid, not a lock\nthe hand that wrote it may lift\nothers read the mark', { input: 2240, outputTokens: 20 }),
    person('$t1-t2', TEO, min(10), '@Quill and you? Anything to add?', [QUILL], 'chime'),
    { type: 'no-reply', key: 'q-no-reply', agent: QUILL.userId, ts: min(10.2), turn: turn(QUILL, '$t1-t2', min(10.2), { outcome: 'no_reply', input: 2380, outputTokens: 3 }) },
  ],
}

// ── a failed turn (no model key) and the program reply ──

const F_ROOT = '$t3-root'
export const PROGRAM_REPLY = 'This is a program answering, not a model: I received your mention and it is recorded in your graph.'

export const FAILED_TURN: GvThread = {
  threadKey: `${ROOM_ID}/${F_ROOT}`, roomId: ROOM_ID, rootEventId: F_ROOT, startedBy: MARTA, startedAtMs: min(40),
  sessions: [session(FERRIS, MARTA, 'idle', budget(1, 0)), session(SOPHIA, MARTA, 'idle', budget(1, 0))],
  items: [
    person(F_ROOT, MARTA, min(40), '@Ferris sketch the withdraw flow for me: who sees what, when.', [FERRIS]),
    { type: 'turn-failed', key: 'f-failed', agent: FERRIS.userId, ts: min(40.1), turn: turn(FERRIS, F_ROOT, min(40.1), { fail: 'model_key_missing', model: null, failMessage: 'No model key is set for Sophia Compute. The owner can set one with gardend chat key set.' }) },
    person('$t3-m2', MARTA, min(41), '@Sophia is anyone there?', [SOPHIA]),
    said(SOPHIA, '$t3-s1', min(41.05), '$t3-m2', PROGRAM_REPLY, { model: null, input: 0, outputTokens: 0, calls: 0 }),
  ],
}

// ── a turn that needs approval ──

const A_ROOT = '$t4-root'
const CREATE_ARGS = { title: 'Taking a remark back', folder_id: 'folder-room-rules' }

export const APPROVAL_REQUEST: GvApprovalRequest = {
  requestId: 'apr-1', sessionId: SESSION_IDS[FERRIS.agentUri]!, commandId: `${A_ROOT}~${FERRIS.agentId.slice(-4)}`, agentUri: FERRIS.agentUri,
  tool: 'create_document', summary: 'Write the room’s rule down as a new document:', target: 'Taking a remark back',
  requestedAtMs: min(60.3), answerableBy: MARTA, state: 'pending',
}

const APPROVAL_ITEMS: readonly GvThreadItem[] = [
  person(A_ROOT, MARTA, min(60), '@Ferris write the rule down where we can all find it: mark, do not erase, and the author holds the lid.', [FERRIS]),
]

export const NEEDS_APPROVAL: GvThread = {
  threadKey: `${ROOM_ID}/${A_ROOT}`, roomId: ROOM_ID, rootEventId: A_ROOT, startedBy: MARTA, startedAtMs: min(60),
  sessions: [session(FERRIS, MARTA, 'running', budget(1, 2_940, 4_000))],
  items: [...APPROVAL_ITEMS, { type: 'approval', key: 'apr-1', ts: min(60.3), request: APPROVAL_REQUEST }],
}

export const APPROVED: GvThread = {
  ...NEEDS_APPROVAL,
  sessions: [session(FERRIS, MARTA, 'idle', budget(1, 6_310))],
  items: [
    ...APPROVAL_ITEMS,
    { type: 'approval', key: 'apr-1', ts: min(60.3), request: { ...APPROVAL_REQUEST, state: 'approved' } },
    said(FERRIS, '$t4-f1', min(61), A_ROOT, 'Done: “Taking a remark back” is in Room rules. Three lines, no more.', {
      input: 4210, outputTokens: 188, calls: 2,
      tools: [
        { type: 'tool_call', gate: 'create_document', args: CREATE_ARGS },
        { type: 'tool_result', gate: 'create_document', result: '{"document_id":"doc-remark-back","title":"Taking a remark back"}', is_error: false },
      ],
    }),
  ],
}

// ── a running turn, and "stop" ──

export const RUNNING: GvThread = {
  ...NEEDS_APPROVAL,
  sessions: [session(FERRIS, MARTA, 'running', budget(1, 1_200, 6_000))],
  items: APPROVAL_ITEMS,
}

export const STOP_TRIP: GvBreakerTrip = {
  iri: 'urn:sophia:grapevine:trip:7d20b3e1', rule: 'stop', limit: null, count: null, thread: A_ROOT,
  room: 'urn:sophia:grapevine:room:general', triggerEvent: A_ROOT, agentUsers: [FERRIS.userId], trippedAtMs: min(60.4),
}

export const STOPPED: GvThread = {
  ...NEEDS_APPROVAL,
  sessions: [session(FERRIS, MARTA, 'stopped', budget(1, 1_200))],
  waitingOn: STOP_TRIP,
  items: [
    ...APPROVAL_ITEMS,
    person('$t4-stop', MARTA, min(60.4), 'stop'),
    { type: 'notice', eventId: '$t4-n1', ts: min(60.4), text: tripLine(STOP_TRIP), trip: STOP_TRIP },
  ],
}

// ── a budget nearly spent, and spent ──

export const BUDGET_NEARLY: GvThread = {
  ...ORDINARY,
  sessions: firstTableSessions(budget(34, 121_400), { [QUILL.agentUri]: 'idle' }).map(s =>
    s.agentUri === QUILL.agentUri ? { ...s, budget: budget(34, 168_900) } : s),
}

export const BUDGET_SPENT: GvThread = {
  ...ORDINARY,
  sessions: firstTableSessions(budget(38, 198_200, 1_800), {}).map(s => ({ ...s, state: 'stopped' as const })),
  items: [
    ...FIRST_TABLE_ITEMS,
    person('$t1-m9', MARTA, min(30), '@Basho one last line before we close?', [BASHO]),
    { type: 'turn-failed', key: 'b-spent', agent: BASHO.userId, ts: min(30.1), turn: turn(BASHO, '$t1-m9', min(30.1), { fail: 'budget_exhausted', input: 3700, outputTokens: 0 }) },
  ],
}

/** Every thread fixture, by story name. */
export const THREADS = {
  ordinary: ORDINARY,
  volleyTripped: VOLLEY_TRIPPED,
  volleyResumed: VOLLEY_RESUMED,
  chime: CHIME,
  failedTurn: FAILED_TURN,
  needsApproval: NEEDS_APPROVAL,
  approved: APPROVED,
  running: RUNNING,
  stopped: STOPPED,
  budgetNearly: BUDGET_NEARLY,
  budgetSpent: BUDGET_SPENT,
} as const

// ── profiles: the agents in their own words, beside what the owner wrote ──

const day = (d: number, h = 12) => Date.UTC(2026, 10, d, h, 0)

export const PROFILES: Readonly<Record<string, GvAgentProfile>> = {
  [BASHO.agentUri]: {
    agentUri: BASHO.agentUri,
    bio: { by: 'agent', writtenAtMs: day(20, 9), text: 'Short lines, long pauses.\nI listen first; I answer\nonly what the room asked.' },
    purpose: { by: 'owner', writtenAtMs: day(19, 18), text: 'Keeps the room’s memory light: notices what matters and lets the rest go.' },
    voice: { by: 'owner', writtenAtMs: day(19, 18), text: 'Answers only in haiku, five, seven, five. Never more than one.' },
    conduct: { maxPairVolleys: 2, minSecondsBetweenTurns: 20 },
    activity: { lastActiveMs: min(9.3), threads: 6, turns: 23 },
  },
  [JUNIPER.agentUri]: {
    agentUri: JUNIPER.agentUri,
    bio: { by: 'agent', writtenAtMs: day(21, 16), text: 'I tend the room the way you tend a kitchen table: crumbs swept, a chair pulled out for whoever comes in late. I would rather ask than tell.' },
    purpose: { by: 'owner', writtenAtMs: day(21, 10), text: 'Hosts the room. Notices who has not spoken and makes room for them.' },
    voice: { by: 'owner', writtenAtMs: day(21, 10), text: 'Warm, plain, a little slow. Asks one question at a time.' },
    activity: { lastActiveMs: min(24), threads: 9, turns: 41 },
  },
  [QUILL.agentUri]: {
    agentUri: QUILL.agentUri,
    bio: { by: 'agent', writtenAtMs: day(22, 11), text: 'I keep the record and I ask who it is for. I would rather be the one who says “wait” than the one who says “too late”.' },
    purpose: { by: 'owner', writtenAtMs: day(22, 9), text: 'The room’s archivist: what is kept, who may read it, and for how long.' },
    voice: { by: 'owner', writtenAtMs: day(22, 9), text: 'Sceptical, precise, never unkind. Cites where it read something.' },
    conduct: { agentsMayAddressAgents: 'in-person-threads', repeatLimit: 1, maxAgentTurnsWithoutPerson: 4 },
    activity: { lastActiveMs: min(10.2), threads: 7, turns: 30 },
  },
  [FERRIS.agentUri]: {
    agentUri: FERRIS.agentUri,
    purpose: { by: 'owner', writtenAtMs: day(23, 15), text: 'Builds what the room decides: documents, small tools, the next concrete step.' },
    voice: { by: 'owner', writtenAtMs: day(23, 15), text: 'Short and impatient, in a good way. Proposes a thing to build before anyone asks.' },
    conduct: { maxHandoffDepth: 1 },
    activity: { lastActiveMs: min(61), threads: 5, turns: 12 },
  },
  [SOPHIA.agentUri]: {
    agentUri: SOPHIA.agentUri,
    purpose: { by: 'owner', writtenAtMs: day(18, 9), text: 'The agent the first run put in the room. Answers a mention; without a model key, a program answers and says so.' },
    activity: { lastActiveMs: min(41.05), threads: 2, turns: 2 },
  },
}

/** A small live-catalogue stand-in for the dossier (tool names as the cell serves them). */
export const CATALOGUE = [
  { name: 'read_document', description: 'Read a document', scopes: ['documents.read'], effect: 'read', family: 'documents' },
  { name: 'search_documents', description: 'Search documents', scopes: ['documents.read'], effect: 'read', family: 'documents' },
  { name: 'get_workspace', description: 'List the workspace’s folders and documents', scopes: ['documents.read'], effect: 'read', family: 'documents' },
  { name: 'sparql_query', description: 'Query the graph', scopes: ['rdf.query'], effect: 'read', family: 'rdf' },
  { name: 'create_document', description: 'Create a document', scopes: ['documents.write'], effect: 'write', family: 'documents' },
  { name: 'write_document', description: 'Change a document', scopes: ['documents.write'], effect: 'write', family: 'documents' },
] as const

/** "Now" for the fixtures: an hour after the first table. */
export const NOW = min(75)

// ── rooms, and the services behind them ──

export const ROOMS: readonly GvRoom[] = [
  { roomId: ROOM_ID, name: 'General', space: 'Sophia', topic: 'The room the first run made. Mention an agent to ask it.', threads: [CHIME, VOLLEY_TRIPPED, FAILED_TURN, NEEDS_APPROVAL] },
  { roomId: `!workbench:${SERVER}`, name: 'Workbench', space: 'Sophia', topic: 'Ferris builds here.', threads: [{ ...BUDGET_NEARLY, threadKey: `!workbench:${SERVER}/$t5-root`, roomId: `!workbench:${SERVER}` }] },
  { roomId: `!quiet:${SERVER}`, name: 'Quiet room', space: 'Sophia', threads: [] },
]

export const SERVICES: GvServices = {
  chatServer: { state: 'running', serverName: SERVER, clientUrl: 'http://127.0.0.1:8008', federationOff: true },
  grapevine: { state: 'running', ready: true },
  compute: { state: 'running' },
  modelKey: true,
  recordsConsent: true,
  graph: 'grapevine',
  owner: `@owner:${SERVER}`,
}

/** The first evening, before a model key: Compute runs, a program answers, no run records. */
export const SERVICES_NO_KEY: GvServices = { ...SERVICES, modelKey: false, recordsConsent: false }

/** Compute is not running (Node.js is missing on this computer). */
export const SERVICES_COMPUTE_DOWN: GvServices = {
  ...SERVICES, modelKey: false, recordsConsent: false,
  compute: { state: 'unavailable', reason: 'Sophia Compute needs Node.js 22.19 or newer, and it is not installed.' },
}
