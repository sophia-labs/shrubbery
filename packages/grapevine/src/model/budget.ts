/**
 * The budget meter's arithmetic: how much of a thread's budget is used, and when to say so.
 *
 * A session's budget (agent session contract, section 6) has two dimensions: turns (every message
 * the agent took in the thread) and tokens (model tokens over the thread's life, reserved before a
 * call and settled after). The meter shows both; the level is the worse of the two.
 */

import type { GvBudget } from './types.js'

export type GvBudgetLevel = 'ok' | 'nearly' | 'spent'

/** From this share of a limit on, the meter says "nearly spent". */
export const NEARLY_SPENT_AT = 0.8

export interface GvBudgetDimension {
  readonly used: number
  readonly limit: number
  /** used / limit, clamped to 0..1; 1 when the limit is not positive. */
  readonly share: number
  readonly left: number
  readonly level: GvBudgetLevel
}

export interface GvBudgetReading {
  readonly turns: GvBudgetDimension
  readonly tokens: GvBudgetDimension
  readonly level: GvBudgetLevel
  /** The dimension that sets the level (turns when they tie). */
  readonly limiting: 'turns' | 'tokens'
}

/** The level of one dimension. A limit that is not positive is spent. */
export function budgetLevel(used: number, limit: number): GvBudgetLevel {
  if (!(limit > 0)) return 'spent'
  const u = Math.max(0, used)
  if (u >= limit) return 'spent'
  if (u / limit >= NEARLY_SPENT_AT) return 'nearly'
  return 'ok'
}

function dimension(used: number, limit: number): GvBudgetDimension {
  const u = Math.max(0, Number.isFinite(used) ? used : 0)
  const share = limit > 0 ? Math.min(1, u / limit) : 1
  return { used: u, limit, share, left: Math.max(0, limit - u), level: budgetLevel(u, limit) }
}

const RANK: Readonly<Record<GvBudgetLevel, number>> = { ok: 0, nearly: 1, spent: 2 }

/** Read a budget. Tokens count what is spent plus what is reserved for a call under way. */
export function readBudget(budget: GvBudget): GvBudgetReading {
  const turns = dimension(budget.turns.used, budget.turns.limit)
  const tokens = dimension(budget.tokens.spent + budget.tokens.reserved, budget.tokens.limit)
  const limiting = RANK[tokens.level] > RANK[turns.level] || (tokens.level === turns.level && tokens.share > turns.share)
    ? 'tokens'
    : 'turns'
  const level = RANK[tokens.level] > RANK[turns.level] ? tokens.level : turns.level
  return { turns, tokens, level, limiting }
}

/** 200000 → "200k", 1250000 → "1.25M", 950 → "950". */
export function formatTokens(n: number): string {
  const v = Math.max(0, Math.round(n))
  if (v >= 1_000_000) return `${trim(v / 1_000_000)}M`
  if (v >= 1000) return `${trim(v / 1000)}k`
  return String(v)
}

function trim(x: number): string {
  const s = x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

/** The one line the meter says beside the bars. */
export function budgetSentence(reading: GvBudgetReading): string {
  if (reading.level === 'spent') {
    return reading.limiting === 'tokens'
      ? 'This thread’s tokens are spent. Start a new thread to go on.'
      : 'This thread’s turns are spent. Start a new thread to go on.'
  }
  if (reading.level === 'nearly') {
    if (reading.limiting === 'tokens') return `Nearly spent: ${formatTokens(reading.tokens.left)} tokens left.`
    const n = reading.turns.left
    return `Nearly spent: ${n} ${n === 1 ? 'turn' : 'turns'} left.`
  }
  return `${reading.turns.left} turns and ${formatTokens(reading.tokens.left)} tokens left.`
}
