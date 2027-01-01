import { afterEach, describe, expect, it } from 'vitest'
import { localeSource, translate, type MessageKey } from '@shrubbery/nucleus'
import { STEP_FAMILIES, runState, stepClauses, stepSentence, type Step } from '../step-sentence.js'
import type { ToolCall } from '../types.js'

let n = 0
const call = (tool: string, input: Record<string, unknown> = {}, status: ToolCall['status'] = 'completed', output: string | null = 'ok'): Step =>
  ({ kind: 'tool', call: { id: `c${n += 1}`, tool, status, input, output } })
const thought: Step = { kind: 'thought' }
const titles = (id: string): string | null => ({ transect: 'Transect protocol', notes: 'Field notes, October' } as Record<string, string>)[id] ?? null

afterEach(() => localeSource.set('en'))

describe('a run of steps in words', () => {
  it('says what was read and how many blocks were edited, as Vera put it', () => {
    expect(stepSentence([
      call('read_document', { documentId: 'transect' }),
      call('update_blocks', { documentId: 'transect', edits: [{ blockId: 'b1', text: 'x' }, { blockId: 'b2', text: 'y' }] }),
    ], titles)).toBe('read Transect protocol, edited two blocks')
  })

  it('names the page again when the edit is to another page', () => {
    expect(stepSentence([
      call('read_document', { documentId: 'notes' }),
      call('update_blocks', { documentId: 'transect', blockId: 'b7' }),
    ], titles)).toBe('read Field notes, October, edited a block in Transect protocol')
  })

  it('counts the same block once across calls, and gives no count where the arguments give none', () => {
    expect(stepSentence([
      call('edit_block_text', { documentId: 'transect', blockId: 'b1' }),
      call('edit_block_text', { documentId: 'transect', blockId: 'b1' }),
    ], titles)).toBe('edited a block in Transect protocol')
    expect(stepSentence([call('write_document', { documentId: 'transect' })], titles)).toBe('edited Transect protocol')
    expect(stepSentence([call('update_blocks', { documentId: 'transect', edits: [{ text: 'no id' }] })], titles)).toBe('edited Transect protocol')
  })

  it('says "a page" when the title is not known, and never invents one', () => {
    expect(stepSentence([call('read_document', { documentId: 'unknown-id' })], titles)).toBe('read a page')
    expect(stepSentence([call('read_document', {})])).toBe('read a page')
    expect(stepSentence([call('read_document', { documentId: 'x', title: 'Tide tables' })])).toBe('read Tide tables')
  })

  it('groups consecutive reads and counts distinct pages only when every page is known', () => {
    expect(stepSentence([
      call('read_document', { documentId: 'a' }), call('read_blocks', { documentId: 'b' }), call('get_block', { documentId: 'c' }),
    ])).toBe('read three pages')
    expect(stepSentence([call('read_document', { documentId: 'a' }), call('read_blocks', { documentId: 'a' })])).toBe('read a page')
    expect(stepSentence([call('read_document', { documentId: 'transect' }), call('read_blocks', { documentId: 'transect' })], titles)).toBe('read Transect protocol')
    // One page is not known: the two calls may be the same page, so there is no number.
    expect(stepSentence([call('read_document', { documentId: 'a' }), call('read_document', {})])).toBe('read pages')
    expect(stepSentence(Array.from({ length: 14 }, (_, index) => call('read_document', { documentId: `p${index}` })))).toBe('read 14 pages')
  })

  it('keeps the name of a tool it does not know', () => {
    expect(stepSentence([call('bash', { command: 'ls' })])).toBe('used bash')
    expect(stepSentence([call('bash'), call('bash'), call('kubectl_get')])).toBe('used bash two times, used kubectl_get')
  })

  it('says only that she thought, once', () => {
    const clauses = stepClauses([thought, call('read_document', { documentId: 'transect' }), thought], titles)
    expect(clauses.map(clause => clause.text)).toEqual(['thought', 'read Transect protocol'])
    expect(stepSentence([{ kind: 'thought', running: true }])).toBe('thinking…')
  })

  it('keeps running, waiting, failed and refused apart from what is done, each in its own clause', () => {
    const clauses = stepClauses([
      call('read_document', { documentId: 'transect' }),
      call('read_document', { documentId: 'notes' }, 'error', 'not found'),
      call('update_blocks', { documentId: 'transect', blockId: 'b1' }, 'error', 'read only'),
      call('edit_comment', { documentId: 'transect' }, 'pending', null),
      call('search_documents', { query: 'salinity' }, 'running', null),
    ], titles)
    expect(clauses.map(clause => [clause.state, clause.text])).toEqual([
      ['done', 'read Transect protocol'],
      ['failed', 'could not read Field notes, October'],
      ['refused', 'was not allowed to edit Transect protocol'],
      ['waiting', 'waiting to comment on Transect protocol'],
      ['running', 'searching…'],
    ])
    expect(runState(clauses)).toBe('refused')
    expect(runState(clauses.slice(0, 1))).toBe('done')
    expect(runState([clauses[0]!, clauses[4]!])).toBe('running')
  })

  it('quotes a search, and counts repeats', () => {
    expect(stepSentence([call('search_documents', { query: 'salinity' })])).toBe('searched for “salinity”')
    expect(stepSentence([call('search_documents', { query: 'a' }), call('search_blocks', { query: 'b' })])).toBe('searched two times')
  })

  it('speaks Japanese through the catalog', () => {
    localeSource.set('ja')
    expect(stepSentence([
      thought,
      call('read_document', { documentId: 'transect' }),
      call('update_blocks', { documentId: 'transect', edits: [{ blockId: 'b1' }, { blockId: 'b2' }] }),
      call('read_document', { documentId: 'a' }), call('read_document', { documentId: 'b' }),
      call('bash', {}, 'error', 'x'),
    ], titles)).toBe('考えた、Transect protocolを読んだ、2ブロックを編集した、2ページを読んだ、bashの使用に失敗')
  })

  it('has the three forms of every family in both languages', () => {
    for (const family of STEP_FAMILIES) {
      for (const form of ['done', 'doing', 'do']) {
        const key = `chat.step.${family}.${form}` as MessageKey
        const english = translate('en', key, { page: 'P', name: 'N' })
        expect(english.length, key).toBeGreaterThan(0)
        expect(translate('ja', key, { page: 'P', name: 'N' }), `ja ${key}`).not.toBe(english)
      }
    }
  })
})
