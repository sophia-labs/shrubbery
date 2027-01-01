import { describe, expect, it } from 'vitest'
import { Store } from 'oxigraph'
import { sourceQuery } from './answer-pages.js'
import { assertionQuery, citedGraphs, indexClaims } from './claims.js'
import { nt } from './rdf-terms.js'
import { results, type Dataset } from './source.js'
import { titleStudy } from './title-study.js'
import { compareSources } from './value-sources.js'

function table(data: Dataset) {
  const file = data.rows.map(([s, p, o, g]) =>
    [s, p, o].map(i => nt(data.terms[i])).join(' ') + ' <' + data.graphs[g][1] + '> .',
  ).join('\n')
  const db = new Store()
  db.load(file, { format: 'application/n-quads' })
  const read = (q: string) => results(JSON.parse(db.query(q, { results_format: 'application/sparql-results+json' }) as string))
    .results.bindings
  return { db, read }
}

describe('The title on each leaf', () => {
  it('distinguishes three locations in the Weimar copy from the Basel title page', () => {
    const data = titleStudy(), { db, read } = table(data)
    const visible = data.rows.map((_, i) => i)
    const index = indexClaims(data, visible)
    const groups = compareSources(data, visible, index, ['report', 0])!
    expect(data.graphs).toHaveLength(4)
    expect(data.graphs.map((g) => g[1])).toEqual(data.claimStudy?.references.map(r => r.url))
    expect(data.graphs.map((g) => g[2])).toEqual([10, 7, 7, 10])
    expect(db.size).toBe(data.rows.length)
    expect(index.claims).toHaveLength(4)
    expect(index.counts.here).toBe(4)
    expect(groups.readings.map(r => [r.value[2], r.reports.length, r.assertions.length])).toEqual([
      ['de', 3, 3], ['de', 1, 1],
    ])
    expect(groups.evidence).toHaveLength(18)
    for (const claim of index.claims) {
      expect(citedGraphs(data, claim)).toEqual([claim.graph])
      expect(db.query(assertionQuery(claim, data)!)).toBe(true)
    }
    const copies = read('SELECT ?copy (COUNT(?page) AS ?n) { GRAPH ?page { ?page <http://purl.org/dc/terms/isPartOf> ?copy } } GROUP BY ?copy')
    expect(copies.map(r => r.n.value).sort()).toEqual(['1', '3'])
    for (const kind of ['fields', 'triple'] as const) {
      const checked = read(sourceQuery(kind, 'verify'))
      expect(checked).toHaveLength(2)
      expect(checked.every(r => r.source.value === r.reportedIn.value)).toBe(true)
      expect(read(sourceQuery(kind, true))).toHaveLength(kind === 'fields' ? 6 : 4)
    }
  })

  it('identifies a miscitation even when a different leaf really does carry those words', () => {
    const data = titleStudy()
    const index = () => indexClaims(data, data.rows.map((_, i) => i))
    const leaf = index().claims.find(r => r.graph === 1)!
    const cover = index().claims.find(r => r.graph === 0)!
    // Move the link for the title page to the cover without changing the title.
    data.rows[leaf.sources[0]][2] = data.rows[cover.sources[0]][2]
    const changed = index().claims.find(r => r.graph === 1)!
    expect(changed.status).toBe('here')
    expect(citedGraphs(data, changed)).toEqual([])
    let { read } = table(data)
    expect(read(sourceQuery('triple', 'cited'))).toHaveLength(2)
    expect(read(sourceQuery('triple', 'verify'))).toHaveLength(1)
    // A URL-shaped string is not an RDF graph name.
    data.rows[leaf.sources[0]][2] = data.terms.push(['l', data.graphs[1][1]]) - 1
    expect(citedGraphs(data, index().claims.find(r => r.graph === 1)!)).toEqual([])
    read = table(data).read
    expect(read(sourceQuery('triple', 'verify'))).toHaveLength(1)
  })
})
