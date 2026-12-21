import { describe, expect, it, vi } from 'vitest'
import { pageAt, postFirst } from './local-pages.js'
import { bindingTerm } from './rdf-terms.js'

const head = { vars: ['id', 'label', 'claim'], link: ['urn:study'] }
const uri = (value: string) => ({ type: 'uri', value })
const triple = (object: unknown) => ({
  type: 'triple',
  value: { subject: uri('urn:s'), predicate: uri('urn:p'), object },
})
const claim = triple(triple(uri('urn:source')))
const term = bindingTerm(claim)
const row = (i: number) => ({
  id: uri('urn:uuid:' + i),
  ...(i % 2 ? { label: { type: 'literal', value: '章 📖 ' + i, 'xml:lang': 'ja' } } : {}),
  ...(i % 50 === 0 ? { claim } : {}),
})
const raw = (length: number) =>
  JSON.stringify({ head, results: { bindings: Array.from({ length }, (_, i) => row(i)) } })

describe('local answer paging', () => {
  it.each([0, 1, 99, 100, 101, 199, 200, 201, 719])('preserves all %i bindings in both directions', (total) => {
    const first = vi.fn()
    const retained = postFirst(raw(total), first)
    const expected = (start: number) => {
      const bindings = Array.from({ length: Math.min(100, total - start) }, (_, i) => {
        const value = row(start + i)
        return value.claim ? { ...value, claim: term } : value
      })
      return { answer: { head, results: { bindings } }, total, more: start + 100 < total }
    }
    expect(first).toHaveBeenCalledExactlyOnceWith(expected(0))
    if (total <= 100) return expect(retained).toBeUndefined()
    expect(retained!.header.results!.bindings).toEqual([])
    for (let i = 100; i < total; i += 100) expect(pageAt(retained!, i)).toEqual(expected(i))
    for (let i = Math.floor((total - 1) / 100) * 100; i >= 0; i -= 100)
      expect(pageAt(retained!, i)).toEqual(expected(i))
  })

  it('parses only the selected block and rejects offsets that do not start a page', () => {
    const pages = postFirst(raw(401), () => {})!
    const parse = vi.spyOn(JSON, 'parse')
    try {
      pageAt(pages, 300)
      expect(parse).toHaveBeenCalledExactlyOnceWith(pages.blocks[3])
    } finally {
      parse.mockRestore()
    }
    for (const offset of [-100, -1, 1, 1.5, 401, 500, NaN, Infinity])
      expect(() => pageAt(pages, offset)).toThrow('Outside')
  })

  it('keeps the same UTF-16 input limit and still returns the first page above it', () => {
    const input = raw(101).padEnd(4 * 1024 * 1024)
    const first = vi.fn()
    expect(postFirst(input, first)).toBeDefined()
    expect(postFirst(input + ' ', first)).toBeUndefined()
    expect(first.mock.calls.map(([page]) => [page.total, page.answer.results.bindings.length, page.more]))
      .toEqual([[101, 100, true], [101, 100, false]])
  })

  it.each([true, false])('passes ASK %s through without retaining anything', (boolean) => {
    const answer = { head: {}, boolean }
    const first = vi.fn()
    expect(postFirst(JSON.stringify(answer), first)).toBeUndefined()
    expect(first).toHaveBeenCalledExactlyOnceWith({ answer, total: undefined, more: false })
  })
})
