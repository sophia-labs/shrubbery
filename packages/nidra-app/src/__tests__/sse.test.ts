import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyStep, createSseParser, MODEL_FAILED, parseChatEvent, readChatStream, resultFailure, type ChatEvent, type StepView } from '../sse.js'
import { columnsOf, rowsFromDb } from '../rows.js'

/** A real answer from the engine (Chinook, "Which five genres have the most tracks?"), captured 2026-11-03. */
const SAMPLE = readFileSync(join(__dirname, 'fixtures', 'sse-sample.txt'), 'utf8')

function parseAll(text: string, sizes: readonly number[]): string[] {
  const out: string[] = []
  const parser = createSseParser(data => out.push(data))
  let at = 0
  let i = 0
  while (at < text.length) {
    const size = sizes[i++ % sizes.length]
    parser.push(text.slice(at, at + size))
    at += size
  }
  parser.end()
  return out
}

describe('the SSE parser', () => {
  it('reads the same events whatever the chunking', () => {
    const whole = parseAll(SAMPLE, [SAMPLE.length])
    expect(whole.length).toBeGreaterThan(10)
    expect(whole.at(-1)).toBe('[DONE]')
    for (const sizes of [[1], [2, 3], [7], [13, 1, 64], [4096]]) expect(parseAll(SAMPLE, sizes)).toEqual(whole)
  })

  it('drops comments and joins multi-line data', () => {
    expect(parseAll(': ping\n\ndata: a\ndata: b\n\n: ping\r\n\r\ndata:c\r\n\r\n', [5])).toEqual(['a\nb', 'c'])
  })

  it('flushes an event the stream did not close', () => {
    expect(parseAll('data: {"type":"step"}', [3])).toEqual(['{"type":"step"}'])
  })
})

describe('chat events', () => {
  const events = parseAll(SAMPLE, [17]).map(parseChatEvent).filter((event): event is ChatEvent => event !== null)

  it('carries steps, one result, then done', () => {
    const steps = events.filter(event => event.type === 'step')
    expect(steps.length).toBeGreaterThan(10)
    expect(steps[0]).toMatchObject({ type: 'step', phase: 'start', node: 'question_intent', label: 'Classifying the question', thought: null })
    expect(events.filter(event => event.type === 'result')).toHaveLength(1)
    expect(events.at(-1)).toEqual({ type: 'done' })
  })

  it('gives the answer, its SQL and its rows', () => {
    const result = events.find(event => event.type === 'result')
    if (result?.type !== 'result') throw new Error('no result')
    expect(result.answer.sql_code).toContain('FROM "Genre"')
    const rows = rowsFromDb(result.answer.sql_response_from_db)
    expect(rows).toEqual([{ Name: 'Rock' }, { Name: 'Latin' }, { Name: 'Metal' }, { Name: 'Alternative & Punk' }, { Name: 'Jazz' }])
    expect(columnsOf(rows!)).toEqual(['Name'])
  })

  it('reads an error in any of the shapes the engine might send', () => {
    expect(parseChatEvent('{"type":"error","message":"no model key"}')).toEqual({ type: 'error', message: 'no model key' })
    expect(parseChatEvent('{"type":"error","error":"timeout"}')).toEqual({ type: 'error', message: 'timeout' })
    expect(parseChatEvent('{"type":"error","detail":{"message":"bad sql"}}')).toEqual({ type: 'error', message: 'bad sql' })
    expect(parseChatEvent('{"type":"error"}')).toEqual({ type: 'error', message: 'The engine could not answer.' })
    expect(parseChatEvent('not json')).toBeNull()
  })

  it('folds steps into one row per run, with the thought that ends it', () => {
    let steps: StepView[] = []
    let t = 0
    for (const event of events) {
      if (event.type !== 'step') continue
      t += 10
      steps = applyStep(steps, event, t)
    }
    expect(steps.every(step => step.state === 'done')).toBe(true)
    expect(steps.map(step => step.node)).toContain('construct_sql_from_candidates')
    expect(steps.find(step => step.node === 'construct_sql_from_candidates')?.thought).toMatch(/^Join Track to Genre/)
    // a node that runs again is a second row, not a rewrite of the first
    const again = applyStep(applyStep(steps, { type: 'step', phase: 'start', node: 'validate_sql_query', label: 'Validating', thought: null }, 1), { type: 'step', phase: 'end', node: 'validate_sql_query', label: 'Validating', thought: 'ok' }, 2)
    expect(again.filter(step => step.node === 'validate_sql_query')).toHaveLength(2)
  })
})

describe('reading a response body', () => {
  it('stops at [DONE] and hands over every event, from bytes split mid-character', async () => {
    const bytes = new TextEncoder().encode(SAMPLE.replace('Rock', 'Rock ñandú ✓'))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 5) controller.enqueue(bytes.slice(i, i + 5))
        controller.close()
      },
    })
    const seen: ChatEvent[] = []
    await readChatStream(stream, event => seen.push(event))
    const result = seen.find(event => event.type === 'result')
    expect(result?.type === 'result' && rowsFromDb(result.answer.sql_response_from_db)?.[0]).toEqual({ Name: 'Rock ñandú ✓' })
    expect(seen.at(-1)).toEqual({ type: 'done' })
  })
})

describe('resultFailure', () => {
  it('reads the engine\'s "LLM failed" result as a failure, not an answer', () => {
    expect(resultFailure({ response: 'LLM failed to produce a response.', sql_code: '' })).toBe(MODEL_FAILED)
  })
  it('passes a real answer', () => {
    expect(resultFailure({ response: 'This finds the five genres…', sql_code: 'SELECT 1' })).toBeNull()
  })
})
