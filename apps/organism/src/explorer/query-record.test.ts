import { expect, describe, it } from 'vitest'
import { previewDocument } from './destination.js'
import { recordQuery, type Answer, serializeResult } from './query-record.js'
import { markdownNotes, mergeFindings, pack, plainNotes, unpack, type Finding } from './notebook.js'
import { results } from './source.js'

const when = '2026-12-19T12:00:00.000Z'
const text = 'SELECT ?key ?label ?annotation WHERE { GRAPH ?g { ?key ?p ?label } }'
const value = {
  head: { vars: ['key', 'label', 'annotation'] },
  results: {
    bindings: [
      { key: { type: 'uri', value: 'urn:a' }, label: { type: 'literal', value: 'Königin', 'xml:lang': 'de' } },
      {
        key: { type: 'bnode', value: 'abc' },
        label: { type: 'literal', value: '1857', datatype: 'http://www.w3.org/2001/XMLSchema#integer' },
      },
    ],
  },
}
const answer = results({ ...value, nextCursor: 'temporary-page-token' })
const kept = recordQuery(text, 'Archive', false, answer, 2, true, when)

describe('Recording the search behind a finding', () => {
  it('keeps the displayed bindings, types and unbound cells, never a page cursor', () => {
    expect(JSON.parse(kept.run!.result)).toEqual(value)
    expect(kept.partial).toMatch(/Partial/)
    expect(kept.scope).toContain('independent')
    expect(kept.scope).toContain(when)
    expect(kept.quads).toEqual([])
    const saved = pack([kept])
    expect(saved).not.toContain('temporary-page-token')
    expect(unpack(saved)).toEqual([kept])
    expect(JSON.parse(saved).format).toBe('sophia.notebook/2')
    for (const render of [plainNotes, markdownNotes, previewDocument]) {
      const exported = render([kept])
      expect(exported).toContain(text)
      expect(exported).toContain('Königin')
      expect(exported).not.toContain('N-Quads')
    }
  })
  it('keeps a negative ASK and a SELECT with no bindings', () => {
    const ask = recordQuery(
      'ASK {}',
      'Sample',
      true,
      results({ head: {}, boolean: false }),
      undefined,
      false,
      when,
    )
    expect(JSON.parse(ask.run!.result)).toEqual({ head: {}, boolean: false })
    const none = recordQuery(
      text,
      'Sample',
      true,
      { head: { vars: ['s'] }, results: { bindings: [] } },
      0,
      false,
      when,
    )
    expect(none.partial).toBe('')
    expect(unpack(pack([ask, none]))).toEqual([ask, none])
    expect(recordQuery(text, 'Sample', true, answer, 120, false, when).partial).toContain('Partial')
  })
  it('keeps statement-only notebooks interoperable and merges different searches independently', () => {
    const statement: Finding = {
      dataset: 'Sample',
      title: 'Item',
      note: '',
      partial: '',
      scope: 'All',
      quads: ['<urn:a> <urn:b> "c" .'],
    }
    const s = pack([statement])
    expect(JSON.parse(s).format).toBe('sophia.notebook/1')
    const existing = unpack(s)
    const second = { ...kept, run: { ...kept.run!, text: text + ' LIMIT 60' } }
    expect(mergeFindings(existing, unpack(pack([kept, statement, second])))).toBe(2)
    expect(mergeFindings(existing, [kept])).toBe(0)
    expect(unpack(pack(existing))).toEqual(existing)
  })
  it('rejects malformed records and keeps query text literal in Markdown', () => {
    expect(() =>
      serializeResult({ head: { vars: [] }, results: { bindings: [{ bad: { type: 'uri', value: 'urn:b' } }] } }),
    ).toThrow()
    expect(() => serializeResult({ head: { vars: [] }, results: { bindings: Array(101).fill({}) } })).toThrow()
    expect(() =>
      serializeResult({
        head: { vars: ['v'] },
        results: { bindings: [{ v: { type: 'command' } }] },
      } as unknown as Answer),
    ).toThrow()
    const sample = { ...kept, run: { ...kept.run!, text: '# text\r<script>bad()</script>\r' + text } }
    expect(markdownNotes([sample])).toContain('\n    <script>bad()</script>\n    SELECT')
    expect(() => unpack(pack([{ ...kept, run: { text, result: 'wrong' } }]))).toThrow()
    expect(() => unpack(pack([{ ...kept, quads: ['<urn:a> <urn:b> "c" .'] }]))).toThrow()
    expect(() => unpack(pack([{ ...kept, run: undefined }]))).toThrow()
  })
})
