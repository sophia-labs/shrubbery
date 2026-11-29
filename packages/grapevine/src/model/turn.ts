/**
 * The turn behind an agent's message, read for the thread view's "turn" disclosure: the tools it
 * used and what they changed (folded by the chat kernel), its outcome or failure, and its usage.
 *
 * The chat kernel does the folding: `projectEvents` folds the turn's transcript (`tool_call`,
 * `tool_result`, `text`, …) onto one assistant message with its tool calls, and `turnChangesOf`
 * reads what those calls changed. The session events (`message.completed`, `turn.failed`,
 * `turn.started`, `budget.exhausted`) give the rest, as the session contract names them.
 */

import type { ToolCall } from '@shrubbery/chat-kernel'
import { projectEvents } from '@shrubbery/chat-kernel/sandbox-adapter'
import { turnChangesOf, type TurnChanges } from '@shrubbery/chat-kernel/turn-changes'
import type { GvOutcome, GvTurn, GvTurnFailureCode, GvUsage } from './types.js'

/** The plain words for each `turn.failed` code (contract section 7). */
export const FAILURE_WORDS: Readonly<Record<GvTurnFailureCode, string>> = {
  model_key_missing: 'no model key is set up on this computer',
  model_refused: 'the model would not answer',
  budget_exhausted: 'this thread’s budget is spent',
  tool_not_served: 'it needs a tool this graph does not offer',
  session_ended: 'this conversation has ended; a new message starts a new one',
  cancelled: 'stopped, as asked',
  internal: 'something went wrong in Sophia Compute',
}

export function failureWords(code: string): string {
  return (FAILURE_WORDS as Record<string, string>)[code] ?? 'the turn failed'
}

export interface GvTurnView {
  readonly sessionId: string
  readonly commandId: string
  readonly outcome: GvOutcome | null
  /** `call` (the agent ended through `done`) or `marker` (a text marker); null when not said. */
  readonly outcomeSource: 'call' | 'marker' | null
  readonly failure: { readonly code: string; readonly words: string; readonly message: string | null } | null
  readonly budgetExhausted: { readonly dimension: string } | null
  readonly usage: GvUsage | null
  readonly model: string | null
  readonly provider: string | null
  /** Model calls behind the message: `usage.calls`, else the `turn.started` events counted. */
  readonly modelCalls: number
  readonly tools: readonly ToolCall[]
  readonly changes: TurnChanges
  readonly startedAtMs: number | null
  readonly endedAtMs: number | null
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function usageOf(value: unknown): GvUsage | null {
  if (!value || typeof value !== 'object') return null
  const u = value as Record<string, unknown>
  return { inputTokens: num(u.inputTokens), outputTokens: num(u.outputTokens), costUsdMicros: num(u.costUsdMicros), calls: num(u.calls) }
}

/** Read one turn. Pure. */
export function projectTurn(turn: GvTurn): GvTurnView {
  const mine = turn.events.filter(event => event.commandId === turn.commandId || event.payload.commandId === turn.commandId)
  let outcome: GvOutcome | null = null
  let outcomeSource: 'call' | 'marker' | null = null
  let failure: GvTurnView['failure'] = null
  let budgetExhausted: GvTurnView['budgetExhausted'] = null
  let usage: GvUsage | null = null
  let model: string | null = null
  let provider: string | null = null
  let started = 0
  let startedAtMs: number | null = null
  let endedAtMs: number | null = null
  for (const event of mine) {
    const p = event.payload
    if (event.type === 'turn.started') {
      started += 1
      startedAtMs ??= event.ts
      model = str(p.model) ?? model
      provider = str(p.provider) ?? provider
    } else if (event.type === 'message.completed') {
      const o = str(p.outcome)
      outcome = o === 'reply' || o === 'no_reply' || o === 'needs_person' ? o : 'reply'
      const source = str(p.outcomeSource)
      outcomeSource = source === 'call' || source === 'marker' ? source : null
      usage = usageOf(p.usage) ?? usage
      model = str(p.model) ?? model
      provider = str(p.provider) ?? provider
      endedAtMs = event.ts
    } else if (event.type === 'turn.failed') {
      const code = str(p.code) ?? 'internal'
      failure = { code, words: failureWords(code), message: str(p.message) }
      usage = usageOf(p.usage) ?? usage
      endedAtMs = event.ts
    } else if (event.type === 'budget.exhausted') {
      budgetExhausted = { dimension: str(p.dimension) ?? 'turns' }
      usage = usageOf(p.usage) ?? usage
      endedAtMs ??= event.ts
    }
  }
  const folded = turn.transcript?.length ? projectEvents([...turn.transcript]).state.messages : []
  const tools = folded.flatMap(message => message.toolCalls)
  return {
    sessionId: turn.sessionId,
    commandId: turn.commandId,
    outcome,
    outcomeSource,
    failure,
    budgetExhausted,
    usage,
    model,
    provider,
    modelCalls: usage?.calls || started,
    tools,
    changes: turnChangesOf(tools),
    startedAtMs,
    endedAtMs,
  }
}

/** "$0.0042" from micro-USD; "$0" for nothing; never rounds a cost up to a cent it did not reach. */
export function formatCost(micros: number): string {
  const usd = Math.max(0, micros) / 1_000_000
  if (usd === 0) return '$0'
  if (usd < 0.01) return `$${usd.toFixed(4).replace(/0+$/, '')}`
  return `$${usd.toFixed(2)}`
}
