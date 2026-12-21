import { describe, expect, it } from 'vitest'
import { pageAt, postFirst, postIndex, readPage, type IndexPages } from './local-pages.js'
import { bindingTerm } from './rdf-terms.js'

type Page = Parameters<Parameters<typeof postFirst>[1]>[0]
const collect = (out: Page[]) => (page: Page) => { out.push(page) }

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
    const first: Page[] = []
    const retained = postFirst(raw(total), collect(first))
    const expected = (start: number) => {
      const bindings = Array.from({ length: Math.min(100, total - start) }, (_, i) => {
        const value = row(start + i)
        return value.claim ? { ...value, claim: term } : value
      })
      return { answer: { head, results: { bindings } }, total, more: start + 100 < total }
    }
    expect(first).toEqual([expected(0)])
    if (total <= 100) return expect(retained).toBeUndefined()
    expect(retained!.header.results!.bindings).toEqual([])
    for (let i = 100; i < total; i += 100) expect(pageAt(retained!, i)).toEqual(expected(i))
    for (let i = Math.floor((total - 1) / 100) * 100; i >= 0; i -= 100)
      expect(pageAt(retained!, i)).toEqual(expected(i))
  })

  it('parses only the selected block and rejects offsets that do not start a page', () => {
    const pages = postFirst(raw(401), () => {})!
    const blocks = pages.blocks.map((block, i) => i === 3 ? block : 'corrupt')
    expect(pageAt({ ...pages, blocks }, 300)).toEqual(pageAt(pages, 300))
    expect(() => pageAt({ ...pages, blocks }, 200)).toThrow(SyntaxError)
    for (const offset of [-100, -1, 1, 1.5, 401, 500, NaN, Infinity])
      expect(() => pageAt(pages, offset)).toThrow('Outside')
  })

  it('keeps the same UTF-16 input limit and still returns the first page above it', () => {
    const input = raw(101).padEnd(4 * 1024 * 1024)
    const first: Page[] = []
    expect(postFirst(input, collect(first))).toBeDefined()
    expect(postFirst(input + ' ', collect(first))).toBeUndefined()
    expect(first.map(page => [page.total, page.answer.results?.bindings.length, page.more]))
      .toEqual([[101, 100, true], [101, 100, false]])
  })

  it.each([true, false])('passes ASK %s through without retaining anything', (boolean) => {
    const answer = { head: {}, boolean }
    const first: Page[] = []
    expect(postFirst(JSON.stringify(answer), collect(first))).toBeUndefined()
    expect(first).toEqual([{ answer, total: undefined, more: false }])
  })
})

describe('Gardend result handles', () => {
  // A bounded set of encoded pages. A released handle no longer owns
  // storage. Reads of a freed or out-of-range block fail in the fixture.
  class Blocks implements IndexPages {
    readonly reads: number[] = []
    readonly length: number
    constructor(private blocks: string[], readonly total?: number) {
      this.length = blocks.length
    }
    get released() { return this.blocks.length === 0 }
    free() {
      if (this.released) throw Error('already released')
      this.blocks.length = 0
    }
    page(n: number) {
      const block = this.blocks[n]
      if (block === undefined) throw RangeError('no block at this index')
      this.reads.push(n)
      return block
    }
  }

  function pages(total: number, length = Math.max(1, Math.ceil(total / 100))) {
    return new Blocks(Array.from({ length }, (_, n) => JSON.stringify({
      head, results: { bindings: Array.from({ length: Math.min(100, total - n * 100) }, (_, i) => row(n * 100 + i)) },
    })), total)
  }
  it('visits one page, including quoted terms, with the same output as the portable fallback', () => {
    const saved = pages(411)
    const send: Page[] = []
    const expected = postFirst(raw(411), collect(send))!
    const next: Page[] = []
    expect(postIndex(saved, collect(next))).toBe(saved)
    expect(next).toEqual(send)
    expect(next).toHaveLength(1)
    for (const start of [400, 200, 100, 0]) expect(readPage(saved, start)).toEqual(pageAt(expected, start))
    for (const start of [NaN, -1, 1, 499, 500, 400.1, 2 ** 40]) expect(() => readPage(saved, start)).toThrow()
    expect(saved.reads).toEqual([0, 4, 2, 1, 0])
    expect(saved.released).toBe(false)
  })
  it('keeps the true count when only the first hundred fit and releases single pages', () => {
    for (const count of [0, 1, 100, 752370]) {
      const saved = pages(count, 1)
      const send: Page[] = []
      expect(postIndex(saved, collect(send))).toBeUndefined()
      expect(send[0]).toMatchObject({ more: false, total: count })
      expect(saved.released).toBe(true)
    }
    const ask = new Blocks(['{"head":{},"boolean":false}'])
    const send: Page[] = []
    expect(postIndex(ask, collect(send))).toBeUndefined()
    expect(send[0].answer.boolean).toBe(false)
    expect(ask.released).toBe(true)
  })
  it('releases a broken handle without publishing a partial result', () => {
    for (const saved of [pages(212, 2), new Blocks([raw(30)], 250), new Blocks(['{'], 123)]) {
      const send: Page[] = []
      expect(() => postIndex(saved, collect(send))).toThrow()
      expect(send).toEqual([])
      expect(saved.released).toBe(true)
    }
    const valid = pages(142)
    expect(() => postIndex(valid, () => { throw Error('failed to post') })).toThrow('failed to post')
    expect(valid.released).toBe(true)
  })
})
