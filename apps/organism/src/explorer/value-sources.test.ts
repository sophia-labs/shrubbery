import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { Store } from 'oxigraph'
import { results } from './source.js'
import { claimStudy } from './claim-study.js'
import { indexClaims } from './claims.js'
import { pack, unpack, type Finding } from './notebook.js'
import type { Dataset } from './source.js'
import { showWorkspace } from './view.js'
import { compareSources } from './value-sources.js'

function read(data: Dataset, selected = data.rows.map((_, i) => i)) {
  const index = indexClaims(data, selected)
  return compareSources(data, selected, index, ['report', 0])!
}

describe('One subject and one property across sources', () => {
  it('shows the two reports of September independently of its one assertion', () => {
    const d = claimStudy()
    const c = read(d)
    expect(c.graphCount).toBe(3)
    expect(c.readings.map((r) => [r.value[1], r.reports.length, r.assertions.length])).toEqual([
      ['October 1857', 1, 0],
      ['5 September 1857', 2, 1],
    ])
    expect(c.evidence).toHaveLength(10)
    expect(c.evidence.filter((j) => d.terms[d.rows[j][1]][1].includes('wasDerivedFrom'))).toHaveLength(3)
    const subset = read(d, d.rows.flatMap(([, , , g], j) => g === 1 ? [j] : []))
    expect(subset.readings).toHaveLength(1)
    expect(subset.readings[0].assertions).toEqual([])
    expect(subset.graphCount).toBe(1)
    expect(subset.evidence).toHaveLength(2)
  })

  it('keeps a report without an assertion or citation and scopes citations to the record and graph', () => {
    const db = new Store()
    const c = read(claimStudy())
    db.load(readFileSync('src/explorer/examples/letter.nq', 'utf-8'), { format: 'application/n-quads' })
    const run = (q: string) => results(JSON.parse(db.query(q, {
      results_format: 'application/sparql-results+json',
    }) as string)).results.bindings
    const rows = run(c.reportQuery!)
    expect(rows.map((row) => row.value.value).sort()).toEqual(['5 September 1857', '5 September 1857', 'October 1857'])
    expect(rows.filter((row) => row.source?.type === 'uri')).toHaveLength(3)
    expect(run(c.query!)).toHaveLength(1)
    const link = 'http://purl.org/dc/terms/source'
    db.load('<urn:sophia:example:letter-date:cover> <' + link + '> <urn:elsewhere> <urn:another> .\n' +
      '<urn:r> <urn:quotes> <<( <https://www.darwinproject.ac.uk/view/letters/DCP-LETT-2136> ' +
      '<http://purl.org/dc/terms/date> "June" )>> <urn:another> .\n', { format: 'application/n-quads' })
    const extra = run(c.reportQuery!)
    expect(extra).toHaveLength(4)
    expect(extra.find((r) => r.value.value === 'June')?.via.value).toBe('urn:quotes')
    expect(extra.filter((r) => !r.source)).toHaveLength(1)
    expect(extra.some((r) => r.source?.value === 'urn:elsewhere')).toBe(false)
  })

  it('includes assertion-only alternatives and respects literal identity, even without a report index', () => {
    const data: Dataset = {
      terms: [
        ['b', 'person'], ['i', 'urn:date'], ['l', 'June', 'en'], ['l', 'June', 'fr'],
        ['l', 'June', 'EN'], ['i', 'person'], ['l', 'June'], ['l', 'June', '', 'urn:month'],
      ],
      rows: [[0, 1, 2, 0], [0, 1, 3, 0], [0, 1, 4, 1], [5, 1, 4, 1], [0, 1, 6, 1], [0, 1, 7, 1]],
      graphs: [['First', '', 2], ['Second', 'urn:source', 4]],
    }
    const visible = data.rows.map((_, j) => j)
    const c = compareSources(data, visible, undefined, ['statement', 1])!
    expect(c.readings.map((r) => r.assertions)).toEqual([[0, 2], [1], [4], [5]])
    expect(c.evidence).toEqual([0, 1, 2, 4, 5])
    expect(c.query).toBeUndefined()
    expect(c.reportQuery).toBeUndefined()
    expect(compareSources(data, [0], undefined, ['statement', 1])).toBeUndefined()
    const mixed = claimStudy()
    mixed.rows.push([0, 1, mixed.terms.push(['l', 'July']) - 1, 2])
    const last = read(mixed).readings.at(-1)!
    expect(last.reports).toEqual([])
    expect(last.assertions).toEqual([mixed.rows.length - 1])
  })

  it('preserves source references and exact scoped evidence on a round trip', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const app = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('section'))
    const book: Finding[] = []
    const reads: string[] = []
    const read = async (q: string): Promise<never> => {
      reads.push(q)
      throw Error('The comparison should use the loaded sample')
    }
    const close = showWorkspace(app, { ...claimStudy(), partial: 'Sample' }, {
      title: 'Study', read, book, choose: () => {},
    })
    const click = (act: string) => app.querySelector<HTMLButtonElement>('[data-act="' + act + '"]')!.click()
    try {
      click('compareReport')
      expect(app.querySelectorAll('.readingLine')).toHaveLength(2)
      expect(app.querySelectorAll('.described .readingSource')).toHaveLength(3)
      expect(app.querySelectorAll('.asserted .readingSource')).toHaveLength(1)
      expect(app.querySelector('.valueSources')?.textContent).toContain('Only the loaded sample')
      expect(reads).toEqual([])
      click('keepComparison')
      const [entry] = unpack(pack(book))
      expect(entry.quads).toHaveLength(10)
      expect(entry.references).toHaveLength(3)
      expect(entry.scope).toContain('2 values across 3 graphs')
      expect(entry.partial).toBeTruthy()
    } finally {
      close()
      host.remove()
    }
  })
})
