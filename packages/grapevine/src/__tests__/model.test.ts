import { describe, expect, it } from 'vitest'
import {
  budgetLevel,
  budgetSentence,
  composerStance,
  filterMentionCandidates,
  formatCost,
  formatTokens,
  insertMention,
  markInitials,
  mentionAt,
  mentionedAgents,
  projectTurn,
  readBudget,
  ruleLabel,
  tripDetailRows,
  tripLine,
} from '../model/index.js'
import { AGENTS, BASHO, CHIME, FERRIS, FIRST_TABLE_ITEMS, JUNIPER, MARTA, ORDINARY, QUILL, SOPHIA, TEO, VOLLEY_TRIP, APPROVED, FAILED_TURN, budget } from '../fixtures/index.js'
import type { GvBreakerTrip, GvThreadItem } from '../model/types.js'

describe('budget thresholds', () => {
  it('is ok below 80 %, nearly spent from 80 %, spent at the limit', () => {
    expect(budgetLevel(31, 40)).toBe('ok')
    expect(budgetLevel(32, 40)).toBe('nearly')
    expect(budgetLevel(39, 40)).toBe('nearly')
    expect(budgetLevel(40, 40)).toBe('spent')
    expect(budgetLevel(41, 40)).toBe('spent')
  })

  it('treats a limit that is not positive as spent, and a negative use as none', () => {
    expect(budgetLevel(0, 0)).toBe('spent')
    expect(budgetLevel(-5, 40)).toBe('ok')
  })

  it('takes the worse dimension, and counts reserved tokens as used', () => {
    const r = readBudget({ turns: { limit: 40, used: 3 }, tokens: { limit: 200_000, spent: 150_000, reserved: 12_000 } })
    expect(r.turns.level).toBe('ok')
    expect(r.tokens.used).toBe(162_000)
    expect(r.tokens.level).toBe('nearly')
    expect(r.level).toBe('nearly')
    expect(r.limiting).toBe('tokens')
    expect(budgetSentence(r)).toBe('Nearly spent: 38k tokens left.')
  })

  it('says how many turns are left, and when they are spent', () => {
    expect(budgetSentence(readBudget(budget(39, 1000)))).toBe('Nearly spent: 1 turn left.')
    expect(budgetSentence(readBudget(budget(34, 1000)))).toBe('Nearly spent: 6 turns left.')
    expect(budgetSentence(readBudget(budget(40, 1000)))).toBe('This thread’s turns are spent. Start a new thread to go on.')
    expect(budgetSentence(readBudget(budget(3, 200_000)))).toBe('This thread’s tokens are spent. Start a new thread to go on.')
    expect(budgetSentence(readBudget(budget(3, 14_380)))).toBe('37 turns and 186k tokens left.')
  })

  it('formats tokens without losing the zeros of a round number', () => {
    expect(formatTokens(200_000)).toBe('200k')
    expect(formatTokens(14_380)).toBe('14.4k')
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(1_250_000)).toBe('1.25M')
    expect(formatTokens(1_000)).toBe('1k')
  })
})

describe('breaker notice wording from a trip record', () => {
  const trip = (rule: string, limit: number | null, level?: GvBreakerTrip['level']) => ({ rule, limit, level })

  it('says Grapevine’s lines exactly', () => {
    expect(tripLine(trip('maxPairVolleys', 4))).toBe('I have stopped: 4 turns of two agents answering each other. Reply here to continue.')
    expect(tripLine(trip('maxAgentTurnsWithoutPerson', 6))).toBe('I have stopped: 6 agent turns without a person. Reply here to continue.')
    expect(tripLine(trip('maxAgentTurnsPerThread', 40))).toBe('I have stopped: 40 agent turns in this thread. Reply here to continue.')
    expect(tripLine(trip('maxHandoffDepth', 3))).toBe('I have stopped: 3 agents handing off to each other. Reply here to continue.')
    expect(tripLine(trip('agentsMayAddressAgents', null, 'never'))).toBe('I have stopped: agents may not address each other here. Reply here to continue.')
    expect(tripLine(trip('agentsMayAddressAgents', null, 'in-person-threads'))).toBe('I have stopped: agents may address each other only in a thread a person is in.')
    expect(tripLine(trip('repeatLimit', 2))).toBe('I have stopped: the same agent was about to say the same thing again. Reply here to continue.')
    expect(tripLine(trip('stop', null))).toBe('Stopped, as asked. Reply here to continue.')
  })

  it('uses the limit, not the count, and a singular for one', () => {
    expect(tripLine({ rule: 'maxPairVolleys', limit: 4 })).toContain('4 turns')
    expect(tripLine({ rule: 'maxAgentTurnsWithoutPerson', limit: 1 })).toBe('I have stopped: 1 agent turn without a person. Reply here to continue.')
  })

  it('says something plain for a rule it does not know', () => {
    expect(tripLine({ rule: 'gv:somethingNew', limit: 2 })).toBe('I have stopped: a conduct rule was reached. Reply here to continue.')
    expect(ruleLabel('gv:somethingNew')).toBe('gv:somethingNew')
  })

  it('lays the record out for the detail, names resolved', () => {
    const rows = tripDetailRows(VOLLEY_TRIP, id => (id === JUNIPER.userId ? 'Juniper' : id === QUILL.userId ? 'Quill' : id), () => '28 Nov, 19:23')
    expect(rows.map(r => r.label)).toEqual(['Rule', 'Limit', 'Counted', 'Agents', 'When', 'Thread', 'Would have answered', 'Recorded as'])
    expect(rows.find(r => r.label === 'Agents')?.value).toBe('Juniper, Quill')
    expect(rows.find(r => r.label === 'Counted')?.value).toBe('5, the refused turn included')
  })
})

describe('mention picker filtering', () => {
  const names = (q: string, already: string[] = []) => filterMentionCandidates(AGENTS, q, already).map(a => a.displayName)

  it('offers every agent for a bare @, by name', () => {
    expect(names('')).toEqual(['Basho', 'Ferris', 'Juniper', 'Quill', 'Sophia'])
  })

  it('matches the start of the name first, case and accents aside', () => {
    expect(names('ju')).toEqual(['Juniper'])
    expect(names('QU')).toEqual(['Quill'])
    expect(names('@b')).toEqual(['Basho'])
    expect(names('Básho')).toEqual(['Basho'])
  })

  it('falls back to the Matrix localpart', () => {
    expect(names('grapevine_fer')).toEqual(['Ferris'])
  })

  it('drops what does not match, and puts agents already mentioned last', () => {
    expect(names('zz')).toEqual([])
    expect(names('', [BASHO.userId])).toEqual(['Ferris', 'Juniper', 'Quill', 'Sophia', 'Basho'])
  })

  it('finds the mention being typed at the caret', () => {
    expect(mentionAt('hello @Ju', 9)).toEqual({ start: 6, query: 'Ju' })
    expect(mentionAt('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionAt('mail me at a@b', 14)).toBeNull()
    expect(mentionAt('@Juniper and', 12)).toBeNull()
  })

  it('puts the picked name in place of what was typed', () => {
    const text = 'ask @ju about it'
    const at = mentionAt(text, 7)!
    expect(insertMention(text, at, 7, 'Juniper')).toEqual({ text: 'ask @Juniper about it', caret: 13 })
  })

  it('reads which agents a draft mentions, in order, whole names only', () => {
    expect(mentionedAgents('@Quill and @Basho, then @Quill', AGENTS).map(a => a.displayName)).toEqual(['Quill', 'Basho'])
    expect(mentionedAgents('@Bashofan is not Basho', AGENTS)).toEqual([])
  })
})

describe('driving or chiming', () => {
  it('starts a thread from the room, driven by the sender', () => {
    const s = composerStance(TEO, [BASHO], null)
    expect(s.stance).toBe('room')
    expect(s.addressing[0]).toMatchObject({ kind: 'prompt', driver: TEO, creates: true })
  })

  it('drives a session the sender started, chimes into one someone else started', () => {
    expect(composerStance(MARTA, [BASHO], ORDINARY.sessions).stance).toBe('drive')
    const chime = composerStance(TEO, [BASHO], CHIME.sessions)
    expect(chime.stance).toBe('chime')
    expect(chime.addressing[0]).toMatchObject({ kind: 'chime', driver: MARTA, creates: false })
  })

  it('creates a session, driven by the sender, for an agent new to the thread', () => {
    const s = composerStance(TEO, [SOPHIA], ORDINARY.sessions)
    expect(s.stance).toBe('drive')
    expect(s.addressing[0]).toMatchObject({ kind: 'prompt', driver: TEO, creates: true })
  })

  it('continues the thread’s sessions on a reply without a mention', () => {
    const s = composerStance(TEO, [], CHIME.sessions, [BASHO, JUNIPER, QUILL, FERRIS])
    expect(s.stance).toBe('chime')
    expect(s.addressing).toHaveLength(4)
    expect(composerStance(TEO, [], CHIME.sessions).stance).toBe('none')
  })
})

describe('reading a turn through the chat kernel', () => {
  const agentItem = (items: readonly GvThreadItem[], eventId: string) => {
    const item = items.find(i => i.type === 'agent' && i.eventId === eventId)
    if (item?.type !== 'agent' || !item.turn) throw new Error(`no turn for ${eventId}`)
    return item.turn
  }

  it('folds the tools a turn used and what they changed', () => {
    const view = projectTurn(agentItem(APPROVED.items, '$t4-f1'))
    expect(view.tools.map(t => [t.tool, t.status])).toEqual([['create_document', 'completed']])
    expect(view.changes.changes).toHaveLength(1)
    expect(view.changes.changes[0]).toMatchObject({ subject: 'document', id: 'doc-remark-back', title: 'Taking a remark back', verbs: ['created'] })
    expect(view.outcome).toBe('reply')
    expect(view.usage).toEqual({ inputTokens: 4210, outputTokens: 188, costUsdMicros: 1985, calls: 2 })
    expect(view.modelCalls).toBe(2)
    expect(view.model).toBe('mock:text')
  })

  it('reads a read-only turn as changing nothing', () => {
    const view = projectTurn(agentItem(FIRST_TABLE_ITEMS, '$t1-q1'))
    expect(view.tools.map(t => t.tool)).toEqual(['search_documents', 'read_document'])
    expect(view.changes.changes).toEqual([])
  })

  it('says a failed turn in plain words', () => {
    const failed = FAILED_TURN.items.find(i => i.type === 'turn-failed')
    if (failed?.type !== 'turn-failed') throw new Error('no failed turn')
    const view = projectTurn(failed.turn)
    expect(view.failure).toMatchObject({ code: 'model_key_missing', words: 'no model key is set up on this computer' })
    expect(view.modelCalls).toBe(0)
  })

  it('formats cost without rounding up', () => {
    expect(formatCost(0)).toBe('$0')
    expect(formatCost(1985)).toBe('$0.002')
    expect(formatCost(42_000)).toBe('$0.04')
  })

  it('gives every agent initials for its mark', () => {
    expect(markInitials('Basho')).toBe('B')
    expect(markInitials('Old Quill')).toBe('OQ')
    expect(markInitials('')).toBe('?')
    expect(FERRIS.selfImage).toBeNull()
  })
})
