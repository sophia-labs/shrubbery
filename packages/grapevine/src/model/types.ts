/**
 * The render data of Grapevine's chat surface. Pure types, no imports beyond the chat kernel's.
 *
 * Each shape follows what the wire already carries, so wiring later is a matter of feeding them:
 *   - people, agents, rooms and threads: Matrix (user ids, room ids, `m.thread` roots, event ids);
 *   - sessions, commands, events and budgets: the agent session contract (Sophia Compute's
 *     `/api/agent-sessions`), field for field where it names one;
 *   - breaker trips: the `gv:BreakerTrip` record Grapevine writes (docs/conduct.md in Grapevine);
 *   - agents and modes: the agent ontology (`agt:Agent`, `agt:Mode`, `agt:SelfImage`).
 * A field the wire does not carry yet is marked ASSUMED where it is declared.
 */

import type { ChatEvent } from '@shrubbery/chat-kernel'

/** A Matrix user id (`@marta:sophia.localhost`). */
export type GvUserId = string

/** A person in the room: neither an agent's user nor Grapevine's own. */
export interface GvPerson {
  readonly userId: GvUserId
  readonly displayName: string
}

export type GvModeAccess = 'read' | 'write'

/** An `agt:Mode`, as the thread surface shows it. */
export interface GvMode {
  /** `urn:sophia:mode:{slug}` */
  readonly iri: string
  /** `rdfs:label` */
  readonly label: string
  /** `agt:access`: the effect ceiling of every tool the mode allows. */
  readonly access: GvModeAccess
  /** `agt:allowsTool` */
  readonly allowsTools: readonly string[]
  /** `agt:requiresApproval`: tools whose calls pause for a person. */
  readonly requiresApproval: readonly string[]
}

/**
 * An `agt:SelfImage`: an image of the agent made by the agent for itself. The bytes live in a
 * Garden artifact; the surface needs a URL a host resolved for it, and what the record says.
 */
export interface GvSelfImage {
  /** A URL the host resolved from `agt:artifactId` + `agt:artifactRevision`. */
  readonly src: string
  /** The prompt the agent gave its generator (`agt:imagePrompt`), shown as the image's description. */
  readonly prompt: string
  /** `agt:generator` */
  readonly generator: string
  /** `prov:generatedAtTime`, ms */
  readonly generatedAtMs: number
  /** Present on a mode variant: the mode whose `agt:imageTransform` derived it (`agt:underMode`). */
  readonly underMode?: string
}

/** An agent, as a chat participant. */
export interface GvAgent {
  /** `urn:sophia:agent:{agentId}`: the session contract's `agent.agentUri`. */
  readonly agentUri: string
  /** `agt:agentId`: the witness key; the generated mark is derived from it. */
  readonly agentId: string
  /** The agent's Matrix user (`@_grapevine_basho:sophia.localhost`). */
  readonly userId: GvUserId
  /** The Matrix display name; Grapevine sets it from `rdfs:label`. */
  readonly displayName: string
  /** `agt:defaultMode` */
  readonly defaultModeIri: string | null
  /** `agt:mayUseMode` */
  readonly modeIris: readonly string[]
  /** The base self-image (`agt:selfImage`), or null: the generated mark stands in. */
  readonly selfImage: GvSelfImage | null
  /** Mode variants of the self-image, by mode IRI (`agt:derivedFromImage` + `agt:underMode`). */
  readonly selfImageByMode?: Readonly<Record<string, GvSelfImage>>
  /** The house agent: the one the first run puts in the room. */
  readonly house?: boolean
}

/** `budget` as the session contract reports it (section 6). */
export interface GvBudget {
  readonly turns: { readonly limit: number; readonly used: number }
  readonly tokens: { readonly limit: number; readonly spent: number; readonly reserved: number }
}

/**
 * What the session header says about a session:
 *   - `running`: a turn is under way (a command is `delivered`);
 *   - `idle`: live, nothing running;
 *   - `dormant`: passivated (its body stopped after 60 s idle; the next message revives it);
 *   - `stopped`: the thread waits for a person (a breaker tripped, "stop", or the budget is spent),
 *     or the session ended for good.
 * Derived from the lookup's `state` plus the commands' states: see `sessionStateOf`.
 */
export type GvSessionState = 'running' | 'idle' | 'dormant' | 'stopped'

/** One agent's session in a thread (the contract's create-or-continue answer and lookup). */
export interface GvSession {
  /** `ags_` + 20 hex, opaque. */
  readonly sessionId: string
  readonly agentUri: string
  /** The person whose message created the session holds the driver lease. */
  readonly driver: GvUserId
  /** `mode.iri`, or null when the agent declares none. */
  readonly modeIri: string | null
  readonly state: GvSessionState
  readonly budget: GvBudget
  /** The newest event sequence. */
  readonly lastSeq: number
}

/** A session event, as `GET /api/agent-sessions/:id/events` gives it (section 7). */
export interface GvSessionEvent {
  readonly seq: number
  readonly ts: number
  readonly type: string
  readonly commandId: string | null
  readonly payload: Readonly<Record<string, unknown>>
}

/** `usage` on `message.completed` and `turn.failed`. */
export interface GvUsage {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly costUsdMicros: number
  readonly calls: number
}

/** The closed list of `turn.failed` codes (contract section 7). */
export type GvTurnFailureCode =
  | 'model_key_missing'
  | 'model_refused'
  | 'budget_exhausted'
  | 'tool_not_served'
  | 'session_ended'
  | 'cancelled'
  | 'internal'

export type GvOutcome = 'reply' | 'no_reply' | 'needs_person'

/**
 * The turn behind an agent's message: the session's events for its command, and the turn's
 * transcript as the chat kernel folds it.
 *
 * ASSUMED: `transcript`. The contract's event table carries no tool calls; a turn's tool calls
 * are in the session's transcript (`GET /api/agent-sessions/:id`, its `document`). Here they are
 * given as the kernel's `ChatEvent[]` (`tool_call` / `tool_result`), which the kernel folds.
 */
export interface GvTurn {
  readonly sessionId: string
  readonly commandId: string
  readonly events: readonly GvSessionEvent[]
  readonly transcript?: readonly ChatEvent[]
}

/** The rules a trip can name (`gv:rule`). */
export type GvConductRule =
  | 'agentsMayAddressAgents'
  | 'maxAgentTurnsWithoutPerson'
  | 'maxAgentTurnsPerThread'
  | 'maxHandoffDepth'
  | 'maxPairVolleys'
  | 'repeatLimit'
  | 'stop'

/** A `gv:BreakerTrip`, as Grapevine records it. */
export interface GvBreakerTrip {
  /** `urn:sophia:grapevine:trip:…` */
  readonly iri: string
  /** `gv:rule`; an unknown rule is shown in general words. */
  readonly rule: GvConductRule | string
  /** `gv:limit`, when the rule has one. */
  readonly limit: number | null
  /** `gv:count`: what was counted, the refused turn included. */
  readonly count: number | null
  /** `gv:thread`: the thread's root event id. */
  readonly thread: string
  /** `gv:room` */
  readonly room: string
  /** `gv:triggerEvent`: the message the turn would have answered. */
  readonly triggerEvent: string | null
  /** `gv:agentUser` */
  readonly agentUsers: readonly GvUserId[]
  /** `gv:trippedAtMs` */
  readonly trippedAtMs: number
  /**
   * ASSUMED: the level of `agentsMayAddressAgents` in force (`never` | `in-person-threads`). The
   * recorded trip names only the rule; the two levels say different lines, so the surface needs it.
   */
  readonly level?: 'never' | 'in-person-threads'
}

/**
 * ASSUMED: an approval request. The ontology has `agt:requiresApproval` on a mode; the session
 * contract does not yet name the event a paused call raises. Shaped like the other body events:
 * `approval.requested` with `{commandId, tool, summary}`, and an answer by a command.
 */
export interface GvApprovalRequest {
  readonly requestId: string
  readonly sessionId: string
  readonly commandId: string
  readonly agentUri: string
  readonly tool: string
  /** What the call would do, in the agent's words. */
  readonly summary: string
  /** The call's target, when it names one (a document title). */
  readonly target?: string
  readonly requestedAtMs: number
  /** Who may answer: the thread's driver. */
  readonly answerableBy: GvUserId
  readonly state: 'pending' | 'approved' | 'denied'
}

/**
 * What a message is, for the thread view:
 *   - `person`: a person's message (`kind` says whether it reached an agent as a prompt or a chime);
 *   - `agent`: an agent's message, with the turn behind it when known;
 *   - `notice`: a message from Grapevine's own user (`org.sophia.grapevine.notice`); a trip notice
 *     carries its trip record;
 *   - `turn-failed`: no message was said; the agent's turn failed (shown from `turn.failed`);
 *   - `no-reply`: no message was said; the agent chose not to (`outcome: "no_reply"`);
 *   - `approval`: a call is waiting for a person.
 */
export type GvThreadItem =
  | {
      readonly type: 'person'
      readonly eventId: string
      readonly sender: GvUserId
      readonly ts: number
      readonly text: string
      /** The agents this message mentions (`m.mentions.user_ids` that are agents). */
      readonly mentions: readonly GvUserId[]
      /** How the message reached each agent it addressed; absent when it addressed none. */
      readonly kind?: 'prompt' | 'chime'
    }
  | {
      readonly type: 'agent'
      readonly eventId: string
      readonly sender: GvUserId
      readonly ts: number
      readonly text: string
      readonly mentions: readonly GvUserId[]
      readonly turn?: GvTurn
    }
  | {
      readonly type: 'notice'
      readonly eventId: string
      readonly ts: number
      readonly text: string
      readonly trip?: GvBreakerTrip
    }
  | { readonly type: 'turn-failed'; readonly key: string; readonly agent: GvUserId; readonly ts: number; readonly turn: GvTurn }
  | { readonly type: 'no-reply'; readonly key: string; readonly agent: GvUserId; readonly ts: number; readonly turn: GvTurn }
  | { readonly type: 'approval'; readonly key: string; readonly ts: number; readonly request: GvApprovalRequest }

/** A thread: one root message in a room and everything in `m.thread` under it. */
export interface GvThread {
  /** The contract's `threadKey`: `{roomId}/{rootEventId}`. */
  readonly threadKey: string
  readonly roomId: string
  readonly rootEventId: string
  /** Who wrote the root: the driver of every session it created. */
  readonly startedBy: GvUserId
  readonly startedAtMs: number
  readonly sessions: readonly GvSession[]
  readonly items: readonly GvThreadItem[]
  /** The trip the thread is waiting on, when it waits for a person. */
  readonly waitingOn?: GvBreakerTrip | null
}

/** Who is in the room, for names and marks. */
export interface GvDirectory {
  readonly people: readonly GvPerson[]
  readonly agents: readonly GvAgent[]
  readonly modes: readonly GvMode[]
  /** Grapevine's own user (`@_grapevine:<server>`). */
  readonly grapevineUserId: GvUserId
}
