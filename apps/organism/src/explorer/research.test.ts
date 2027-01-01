import { linkedTexts, excerpt } from './passages.js'
import { describe, expect, it } from 'vitest'
import { compareGraphs, grouped, relationship, sharedLinks, trace } from './research.js'
import type { Quad } from './source.js'

describe('research workspace', () => {
  const rows: Quad[] = [
    [0, 7, 1, 0],
    [0, 7, 1, 1],
    [1, 7, 2, 0],
    [2, 7, 0, 0],
    [3, 7, 1, 1],
    [3, 7, 9, 1],
    [3, 8, 2, 1],
  ]
  const literal = (id: number) => id === 9
  const edges = relationship(rows, [0, 1, 2, 3, 4, 5], literal)
  it('counts distinct sources across graphs and retains all evidence', () => {
    expect(edges.links).toBe(4)
    expect(grouped(rows, edges, true)[0]).toEqual({ id: 1, js: [0, 1, 4], members: new Set([0, 3]) })
    expect(grouped(rows, edges, false).map((x) => x.id)).not.toContain(9)
    expect(grouped(rows, relationship(rows, [1, 4, 5], literal), true)).toHaveLength(1)
  })
  it('traces the selected predicate in either direction and stops on cycles', () => {
    expect([...trace(rows, edges, 2, true, 1)]).toEqual([[1, [2]]])
    expect([...trace(rows, edges, 2, true, 5)]).toEqual([
      [1, [2]],
      [0, [0, 2]],
      [3, [4, 2]],
    ])
    expect([...trace(rows, edges, 3, false, 2)]).toEqual([
      [1, [4]],
      [2, [4, 2]],
    ])
    expect(trace(rows, relationship(rows, [1, 4, 5], literal), 2, true, 5).size).toBe(0)
  })
  it('identifies common objects by identity while retaining both predicates', () => {
    expect([...sharedLinks(rows, [0, 1, 2], [4, 5, 6], literal)]).toEqual([
      [1, [0, 1, 4]],
      [2, [2, 6]],
    ])
  })
})

describe('reading linked records', () => {
  it('keeps every source while making room for the second reading', () => {
    const rows: Quad[] = [
      [0, 1, 2, 0],
      [0, 1, 2, 1],
      [0, 1, 3, 0],
      [2, 4, 5, 0],
      [2, 4, 5, 1],
      [3, 4, 6, 1],
      [2, 4, 7, 1],
    ]
    const texts = linkedTexts(
      rows,
      [0, 1, 2],
      (id) => (id === 2 ? [3, 4, 6] : [5]),
      (p) => (p === 4 ? 'rdf:value' : 'dct:references'),
      (id) => id >= 5,
    )
    expect(texts).toEqual([
      { links: [0, 1], texts: [3, 4] },
      { links: [0, 1], texts: [6] },
      { links: [2], texts: [5] },
    ])
  })
  it('treats punctuation literally and keeps the spelling in the passage', () => {
    expect(excerpt('Aa [B]. C [b]', '[b].')).toEqual({ before: 'Aa ', match: '[B].', after: ' C [b]' })
    expect(excerpt('Aa [B]', '.*').match).toBe('')
  })
})
it('caches only the current ordered graph pair and distinguishes the direction of the change', () => {
  const compare = compareGraphs([
    [1, 2, 3, 0],
    [1, 2, 3, 1],
    [1, 2, 4, 1],
    [4, 2, 1, 2],
  ])
  expect(compare(0, 1)).toEqual({ added: [[2]], shared: [[0, 1]], removed: [] })
  expect(compare(0, 1)).toBe(compare(0, 1))
  expect(compare(1, 0)).toEqual({ added: [], shared: [[1, 0]], removed: [[2]] })
  expect(compare(1, 2)).toEqual({ added: [[3]], shared: [], removed: [[1], [2]] })
})
