/** Name and face lookups over who is in the room. Pure. */

import { localpart } from './mentions.js'
import type { GvAgent, GvDirectory, GvMode, GvUserId } from './types.js'

export function agentByUser(dir: GvDirectory, userId: GvUserId): GvAgent | null {
  return dir.agents.find(a => a.userId === userId) ?? null
}

export function agentByUri(dir: GvDirectory, agentUri: string): GvAgent | null {
  return dir.agents.find(a => a.agentUri === agentUri) ?? null
}

export function modeByIri(dir: GvDirectory, iri: string | null | undefined): GvMode | null {
  return iri ? dir.modes.find(m => m.iri === iri) ?? null : null
}

/** A sender's name: a person's or an agent's display name, "Grapevine" for its own user, else the localpart. */
export function personName(dir: GvDirectory, userId: GvUserId): string {
  if (userId === dir.grapevineUserId) return 'Grapevine'
  return dir.people.find(p => p.userId === userId)?.displayName
    ?? agentByUser(dir, userId)?.displayName
    ?? localpart(userId)
}

export type GvSenderKind = 'person' | 'agent' | 'grapevine'

export function senderKind(dir: GvDirectory, userId: GvUserId): GvSenderKind {
  if (userId === dir.grapevineUserId) return 'grapevine'
  return agentByUser(dir, userId) ? 'agent' : 'person'
}
