/**
 * The breaker notice's words, from a trip record. The lines are Grapevine's own (docs/conduct.md,
 * "What a trip looks like"); this module says them from a `gv:BreakerTrip` exactly, and explains
 * the rule and its counts when a person asks.
 */

import type { GvBreakerTrip } from './types.js'

const CONTINUE = 'Reply here to continue.'

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The one plain line Grapevine's user says in the thread when this trip happens. */
export function tripLine(trip: Pick<GvBreakerTrip, 'rule' | 'limit' | 'level'>): string {
  const limit = trip.limit ?? 0
  switch (trip.rule) {
    case 'maxPairVolleys':
      return `I have stopped: ${plural(limit, 'turn', 'turns')} of two agents answering each other. ${CONTINUE}`
    case 'maxAgentTurnsWithoutPerson':
      return `I have stopped: ${plural(limit, 'agent turn', 'agent turns')} without a person. ${CONTINUE}`
    case 'maxAgentTurnsPerThread':
      return `I have stopped: ${plural(limit, 'agent turn', 'agent turns')} in this thread. ${CONTINUE}`
    case 'maxHandoffDepth':
      return `I have stopped: ${plural(limit, 'agent', 'agents')} handing off to each other. ${CONTINUE}`
    case 'agentsMayAddressAgents':
      // The two levels say different lines; the second has no "Reply here" in Grapevine's table.
      return trip.level === 'in-person-threads'
        ? 'I have stopped: agents may address each other only in a thread a person is in.'
        : `I have stopped: agents may not address each other here. ${CONTINUE}`
    case 'repeatLimit':
      return `I have stopped: the same agent was about to say the same thing again. ${CONTINUE}`
    case 'stop':
      return `Stopped, as asked. ${CONTINUE}`
    default:
      return `I have stopped: a conduct rule was reached. ${CONTINUE}`
  }
}

/** The rule's name in plain words, for the detail. */
export function ruleLabel(rule: string): string {
  switch (rule) {
    case 'maxPairVolleys': return 'Two agents answering each other'
    case 'maxAgentTurnsWithoutPerson': return 'Agent turns without a person'
    case 'maxAgentTurnsPerThread': return 'Agent turns in this thread'
    case 'maxHandoffDepth': return 'Agents handing off to each other'
    case 'agentsMayAddressAgents': return 'Agents addressing agents'
    case 'repeatLimit': return 'The same thing said again'
    case 'stop': return 'A person said “stop”'
    default: return rule
  }
}

/** What the rule counts, in one sentence (from Grapevine's table "What each breaker counts"). */
export function ruleCounts(rule: string): string {
  switch (rule) {
    case 'maxPairVolleys': return 'The run of agent messages since a person that alternates between exactly two agents, with the refused turn.'
    case 'maxAgentTurnsWithoutPerson': return 'Agent messages since a person, with the refused turn.'
    case 'maxAgentTurnsPerThread': return 'Every agent message in the thread, with the refused turn.'
    case 'maxHandoffDepth': return 'Distinct agents since a person, with the one that would answer, less one.'
    case 'agentsMayAddressAgents': return 'Whether the message the agent would answer came from an agent.'
    case 'repeatLimit': return 'The agent’s messages since a person that are nearly its new reply.'
    case 'stop': return 'A person wrote just “stop”; it ends a running turn at once.'
    default: return 'A rule kept in the graph.'
  }
}

export interface GvTripDetailRow {
  readonly label: string
  readonly value: string
  /** Values that are identifiers are shown in the mono face. */
  readonly code?: boolean
}

/** The record, row by row, as the notice's detail shows it. Names are resolved by the caller. */
export function tripDetailRows(
  trip: GvBreakerTrip,
  nameOf: (userId: string) => string,
  formatTime: (ms: number) => string,
): GvTripDetailRow[] {
  const rows: GvTripDetailRow[] = [{ label: 'Rule', value: `${ruleLabel(trip.rule)} (${trip.rule})` }]
  if (trip.limit != null) rows.push({ label: 'Limit', value: String(trip.limit) })
  if (trip.count != null) rows.push({ label: 'Counted', value: `${trip.count}, the refused turn included` })
  if (trip.agentUsers.length) rows.push({ label: 'Agents', value: trip.agentUsers.map(nameOf).join(', ') })
  rows.push({ label: 'When', value: formatTime(trip.trippedAtMs) })
  rows.push({ label: 'Thread', value: trip.thread, code: true })
  if (trip.triggerEvent) rows.push({ label: 'Would have answered', value: trip.triggerEvent, code: true })
  rows.push({ label: 'Recorded as', value: trip.iri, code: true })
  return rows
}
