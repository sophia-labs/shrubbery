import { describe, it, expect } from 'vitest'
import { shortest, type Scope } from './routes.js'
import { correspondence } from './correspondence.js'
import type { Quad } from './source.js'

function scope(rows: Quad[]): Scope {
  const all = rows.map((_, i) => i)
  return {
    rows,
    out: (id) => all.filter((i) => rows[i][0] === id),
    inc: (id) => all.filter((i) => rows[i][2] === id),
    literal: (i) => i < 0,
    allowed: (p) => p !== 0,
  }
}
describe('Paths with checkable statements', () => {
  it('respects direction and excludes literal and type shortcuts', () => {
    const s = scope([
      [1, 1, 2, 0],
      [3, 1, 2, 0],
      [1, 0, 3, 0],
      [1, 1, -1, 0],
      [3, 1, -1, 0],
    ])
    expect(shortest(s, 1, 3)).toEqual({
      paths: [
        [
          [0, 2],
          [1, 3],
        ],
      ],
      more: false,
    })
    expect(shortest(s, 1, 3, true).paths).toHaveLength(0)
    expect(shortest(s, 3, 1).paths).toEqual([
      [
        [1, 2],
        [0, 1],
      ],
    ])
    expect(shortest(s, 1, 1).paths).toHaveLength(0)
  })
  it('retains each witness at the minimum distance and excludes longer walks', () => {
    const s = scope([
      [1, 1, 2, 0],
      [1, 1, 2, 1],
      [1, 1, 4, 0],
      [2, 1, 3, 0],
      [4, 1, 3, 1],
      [2, 2, 4, 1],
      [3, 2, 3, 1],
    ])
    const { paths, more } = shortest(s, 1, 3)
    expect(more).toBe(false)
    expect(paths.map((p) => p.map(([j]) => j))).toEqual([
      [0, 3],
      [1, 3],
      [2, 4],
    ])
    expect(shortest(s, 1, 3, false, 2)).toEqual({ paths: paths.slice(0, 2), more: true })
  })
  it('caps a combinatorial network and honors the five-hop boundary', () => {
    const rows: Quad[] = []
    for (let a = 1; a <= 6; a++) for (let g = 0; g < 100; g++) rows.push([a, 1, a + 1, g])
    const s = scope(rows)
    const subset = shortest(s, 1, 6)
    expect(subset.paths).toHaveLength(8)
    expect(subset.more).toBe(true)
    expect(subset.paths.every((p) => p.length === 5)).toBe(true)
    expect(shortest(s, 1, 7).paths).toHaveLength(0)
  })
  it('runs the five-letter question through the same search as an imported graph', () => {
    const { rows, terms, graphs, correspondence: preset } = correspondence()
    const { start, end, references } = preset!
    const s = scope(rows)
    s.literal = (i) => terms[i][0] === 'l'
    s.allowed = (p) => /\/(sender|recipient)$/.test(terms[p][1])
    const addresses = shortest(s, start, end).paths
    expect(addresses.map((path) => path.length)).toEqual([4, 4, 4])
    expect(addresses.map((path) => graphs[rows[path[0][0]][3]][0])).toEqual([
      'Letter 2285',
      'Letter 2294',
      'Letter 2297',
    ])
    s.allowed = (p) => /\/(sender|recipient|mentions)$/.test(terms[p][1])
    const mentions = shortest(s, start, end).paths
    expect(mentions).toHaveLength(1)
    expect(mentions[0]).toHaveLength(2)
    expect(mentions[0].every(([j]) => references[rows[j][3]].url.endsWith('2299'))).toBe(true)
    expect(shortest(s, start, end, true).paths).toHaveLength(0)
    expect(
      graphs.every(([, iri, n], i) => n === rows.filter((q) => q[3] === i).length && iri === references[i].url),
    ).toBe(true)
  })
})
