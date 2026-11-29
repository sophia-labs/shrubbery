/**
 * An agent's profile, as chat gives it a reason to exist: who it is in its own words, what the owner
 * set it up for, how it speaks, its modes, its own conduct rules, what it may and may not do, and
 * when it was last about. See docs/agent-profile.md for which of these the ontology has today.
 *
 * Every field says who wrote it: the owner, the agent itself, or a record (derived, never typed).
 */

import type { GvMode } from './types.js'

export type GvAuthor = 'owner' | 'agent' | 'record'

/** Words written by someone, with when. */
export interface GvWords {
  readonly text: string
  readonly by: GvAuthor
  readonly writtenAtMs: number
}

/** The conduct rules an agent's own `gv:Conduct` set gives (only those it gives). */
export interface GvConductSet {
  readonly agentsMayAddressAgents?: 'never' | 'in-person-threads' | 'always'
  readonly maxAgentTurnsWithoutPerson?: number
  readonly maxAgentTurnsPerThread?: number
  readonly maxHandoffDepth?: number
  readonly maxPairVolleys?: number
  readonly minSecondsBetweenTurns?: number
  readonly repeatLimit?: number
  readonly threadTokenBudget?: number
}

/** Grapevine's built-in defaults (docs/conduct.md). */
export const CONDUCT_DEFAULTS: Required<GvConductSet> = {
  agentsMayAddressAgents: 'in-person-threads',
  maxAgentTurnsWithoutPerson: 6,
  maxAgentTurnsPerThread: 40,
  maxHandoffDepth: 3,
  maxPairVolleys: 4,
  minSecondsBetweenTurns: 5,
  repeatLimit: 2,
  threadTokenBudget: 200_000,
}

export interface GvAgentProfile {
  readonly agentUri: string
  /** A short bio, in the agent's own voice. PROPOSED: written by the agent, like its self-image. */
  readonly bio?: GvWords
  /** What the agent is for: the owner's charter, in one or two sentences. */
  readonly purpose?: GvWords
  /** How it speaks (the owner's note on its voice). */
  readonly voice?: GvWords
  /** The agent's own conduct set (`gv:conduct` on its agent reference), as given. */
  readonly conduct?: GvConductSet
  /** Derived from the run records (with the owner's consent) and Grapevine's ledger. */
  readonly activity?: {
    readonly lastActiveMs: number | null
    readonly threads: number
    readonly turns: number
  }
}

export interface GvConductRow {
  readonly rule: keyof GvConductSet
  readonly label: string
  /** The agent's own value, or null when its set does not give one. */
  readonly own: string | null
  /** The home's default (built-in). */
  readonly home: string
  /** The agent's value is stricter than the home's: it narrows what happens in its threads. */
  readonly stricter: boolean
}

const RULE_WORDS: Readonly<Record<keyof GvConductSet, string>> = {
  agentsMayAddressAgents: 'Agents may address it',
  maxAgentTurnsWithoutPerson: 'Agent turns without a person',
  maxAgentTurnsPerThread: 'Agent turns in a thread',
  maxHandoffDepth: 'Hand-off depth',
  maxPairVolleys: 'Volleys between two agents',
  minSecondsBetweenTurns: 'Seconds between its turns',
  repeatLimit: 'Saying the same thing again',
  threadTokenBudget: 'Tokens in a thread',
}

const LEVEL_WORDS = { never: 'never', 'in-person-threads': 'only in a thread a person is in', always: 'always' } as const
const LEVEL_RANK = { never: 0, 'in-person-threads': 1, always: 2 } as const

function show(rule: keyof GvConductSet, value: GvConductSet[keyof GvConductSet]): string {
  if (rule === 'agentsMayAddressAgents') return LEVEL_WORDS[value as keyof typeof LEVEL_WORDS]
  if (rule === 'threadTokenBudget') return new Intl.NumberFormat('en-GB').format(value as number)
  return String(value)
}

/**
 * The rows the profile shows: every rule, the agent's own value beside the home's, and whether it is
 * stricter (the strictest of home, room and agent wins, so an agent can only narrow).
 */
export function conductRows(own: GvConductSet | undefined, home: Required<GvConductSet> = CONDUCT_DEFAULTS): GvConductRow[] {
  return (Object.keys(RULE_WORDS) as (keyof GvConductSet)[]).map(rule => {
    const mine = own?.[rule]
    let stricter = false
    if (mine !== undefined) {
      if (rule === 'agentsMayAddressAgents') stricter = LEVEL_RANK[mine as keyof typeof LEVEL_RANK] < LEVEL_RANK[home.agentsMayAddressAgents]
      else if (rule === 'minSecondsBetweenTurns') stricter = (mine as number) > home.minSecondsBetweenTurns
      else stricter = (mine as number) < (home[rule] as number)
    }
    return { rule, label: RULE_WORDS[rule], own: mine === undefined ? null : show(rule, mine), home: show(rule, home[rule]), stricter }
  })
}

export interface GvPermissions {
  /** Tools it may use without asking, across its modes. */
  readonly may: readonly string[]
  /** Tools it may use only after a person approves. */
  readonly asks: readonly string[]
  /** Whether any of its modes may change the graph. */
  readonly writes: boolean
}

/** What its modes allow, summed over them (a mode ∩ the runtime grant: the grant may narrow it further). */
export function permissionsOf(modes: readonly GvMode[]): GvPermissions {
  const asks = new Set<string>()
  const may = new Set<string>()
  for (const mode of modes) {
    for (const tool of mode.allowsTools) (mode.requiresApproval.includes(tool) ? asks : may).add(tool)
  }
  for (const tool of asks) may.delete(tool)
  return { may: [...may].sort(), asks: [...asks].sort(), writes: modes.some(m => m.access === 'write') }
}

/** A tool name in plain words: `create_document` → "create documents". */
export function toolWords(tool: string): string {
  const words: Readonly<Record<string, string>> = {
    read_document: 'read documents', search_documents: 'search documents', get_workspace: 'see the workspace’s folders',
    sparql_query: 'query the graph', create_document: 'create documents', write_document: 'change documents',
  }
  return words[tool] ?? tool.replace(/_/g, ' ')
}
