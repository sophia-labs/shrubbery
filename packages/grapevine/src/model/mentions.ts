/**
 * The composer's logic: which agents the mention picker offers for what was typed, where the
 * mention being typed is, and whether the person is driving or chiming.
 */

import type { GvAgent, GvSession, GvUserId } from './types.js'

/** Lower-case, accents set aside: "Ångström" and "angstrom" match. */
export function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('en')
}

/** The localpart of a Matrix user id: `@_grapevine_basho:server` → `_grapevine_basho`. */
export function localpart(userId: string): string {
  const at = userId.startsWith('@') ? 1 : 0
  const colon = userId.indexOf(':')
  return userId.slice(at, colon === -1 ? undefined : colon)
}

/**
 * The agents to offer for a query, best first:
 *   1. the display name starts with the query;
 *   2. a later word of the display name starts with it;
 *   3. the user id's localpart contains it;
 * then by display name. An empty query offers every agent; agents already mentioned go last.
 */
export function filterMentionCandidates(
  agents: readonly GvAgent[],
  query: string,
  alreadyMentioned: readonly GvUserId[] = [],
): GvAgent[] {
  const q = fold(query.trim().replace(/^@/, ''))
  const scored: { agent: GvAgent; score: number }[] = []
  for (const agent of agents) {
    const name = fold(agent.displayName)
    let score: number
    if (!q) score = 0
    else if (name.startsWith(q)) score = 0
    else if (name.split(/[\s\-_.]+/).some(word => word.startsWith(q))) score = 1
    else if (fold(localpart(agent.userId)).includes(q)) score = 2
    else continue
    if (alreadyMentioned.includes(agent.userId)) score += 10
    scored.push({ agent, score })
  }
  return scored
    .sort((a, b) => a.score - b.score || a.agent.displayName.localeCompare(b.agent.displayName))
    .map(entry => entry.agent)
}

export interface GvMentionQuery {
  /** Index of the `@` in the text. */
  readonly start: number
  /** What follows the `@` up to the caret. */
  readonly query: string
}

/**
 * The mention being typed at the caret, if any: an `@` at the start or after a space or an opening
 * bracket, followed by at most 32 characters without a space, up to the caret.
 */
export function mentionAt(text: string, caret: number): GvMentionQuery | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)))
  const match = /(^|[\s([{"'])@([^\s@]{0,32})$/u.exec(before)
  if (!match) return null
  return { start: before.length - match[2]!.length - 1, query: match[2]! }
}

/** Put `@Name ` in place of the mention being typed; returns the new text and caret. */
export function insertMention(text: string, at: GvMentionQuery, caret: number, displayName: string): { text: string; caret: number } {
  const inserted = `@${displayName} `
  const next = text.slice(0, at.start) + inserted + text.slice(caret).replace(/^ /, '')
  return { text: next, caret: at.start + inserted.length }
}

/** The agents a draft mentions by display name (`@Basho`), in the order they appear. */
export function mentionedAgents(text: string, agents: readonly GvAgent[]): GvAgent[] {
  const found: { agent: GvAgent; index: number }[] = []
  const folded = fold(text)
  for (const agent of agents) {
    const needle = `@${fold(agent.displayName)}`
    let index = folded.indexOf(needle)
    while (index !== -1) {
      const after = folded.charAt(index + needle.length)
      if (!after || !/[\p{L}\p{N}_]/u.test(after)) { found.push({ agent, index }); break }
      index = folded.indexOf(needle, index + 1)
    }
  }
  return found.sort((a, b) => a.index - b.index).map(entry => entry.agent)
}

/** How a message reaches one agent. */
export interface GvAddressing {
  readonly agent: GvAgent
  /** `prompt`: the sender drives (or the message creates the session); `chime`: someone else drives. */
  readonly kind: 'prompt' | 'chime'
  /** Who drives that agent's session after this message. */
  readonly driver: GvUserId
  /** The message starts a new session for this agent. */
  readonly creates: boolean
}

export interface GvComposerStance {
  /** `room`: a new thread; `drive`: every addressed agent is driven by the sender; `chime`: at least one is not; `none`: nobody addressed. */
  readonly stance: 'room' | 'drive' | 'chime' | 'none'
  readonly addressing: readonly GvAddressing[]
}

/**
 * Whether the sender drives or chimes, for the agents a draft addresses.
 *
 * In the room (no thread), a message that mentions agents starts a thread, and its sender drives
 * every session it creates. In a thread, the person who started the session drives it; anyone
 * else's message to that agent is a chime. A mention of an agent with no session in the thread yet
 * creates one, driven by the sender (contract section 5: the creating call's `clientId` holds the
 * lease). With no agent mentioned, a reply in a thread continues the thread's sessions (a thread is
 * continued by each reply): pass the thread's agents as `threadAgents`.
 *
 * Grapevine today answers only a mention (docs/conduct.md, "not yet"); the stance follows the
 * thread-as-session design the session contract defines.
 */
export function composerStance(
  me: GvUserId,
  addressed: readonly GvAgent[],
  sessions: readonly GvSession[] | null,
  threadAgents: readonly GvAgent[] = [],
): GvComposerStance {
  if (sessions === null) {
    return {
      stance: addressed.length ? 'room' : 'none',
      addressing: addressed.map(agent => ({ agent, kind: 'prompt', driver: me, creates: true })),
    }
  }
  const targets = addressed.length ? addressed : threadAgents
  const addressing: GvAddressing[] = targets.map(agent => {
    const session = sessions.find(s => s.agentUri === agent.agentUri)
    if (!session) return { agent, kind: 'prompt', driver: me, creates: true }
    return { agent, kind: session.driver === me ? 'prompt' : 'chime', driver: session.driver, creates: false }
  })
  if (!addressing.length) return { stance: 'none', addressing }
  return { stance: addressing.some(a => a.kind === 'chime') ? 'chime' : 'drive', addressing }
}
