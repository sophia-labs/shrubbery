import { describe, expect, it } from 'vitest'
import { combine, localGraphName, originsNote } from './files.js'
import { importCollection } from './collection.js'
import { changedValues, compareGraphs } from './research.js'
import type { Dataset } from './source.js'

function rdf(name: string, value: string, graph = '') {
  const dataset: Dataset = {
    graphs: [['Records', graph, 4]],
    terms: [
      ['i', 'urn:person'],
      ['i', 'urn:born'],
      ['l', value],
      ['b', 'author'],
      ['i', 'urn:seen'],
      ['l', 'test', 'de', 'http://www.w3.org/1999/02/22-rdf-syntax-ns#langString'],
    ],
    rows: [
      [0, 1, 2, 0],
      [0, 4, 3, 0],
      [3, 4, 0, 0],
      [0, 4, 5, 0],
    ],
  }
  return { name, dataset }
}

describe('A pair of local files', () => {
  it('makes generated graph names readable while distinguishing a copy', () => {
    const key = 'f'.repeat(60) + '2acd'
    const iri = 'urn:sophia:collection:' + key
    expect(localGraphName(iri)).toBe('Collection · fffffff…2acd')
    expect(localGraphName(iri + ':copy')).toBe('Collection · fffffff…2acd · copy')
    expect(localGraphName('urn:source:' + key)).toBe(key)
    expect(localGraphName('')).toBe('Default graph')
  })
  it.each(['', 'urn:edition', '_:local'])(
    'keeps independent blank nodes and graph identities with a repeated "%s" and filename',
    (graph) => {
      const a = rdf('same.trig', '1873', graph)
      const b = rdf('same.trig', '1874', graph)
      const joined = combine(a, b)
      const result = compareGraphs(joined.rows)(0, 1)
      expect(result.shared).toEqual([[3, 7]])
      expect(changedValues(joined.rows, result)).toEqual([
        { left: [0], right: [4] },
        { left: [1, 3], right: [5, 7] },
      ])
      expect(joined.graphs[0][1]).not.toBe(joined.graphs[1][1])
      expect(joined.terms.filter((t) => t[0] === 'b')).toEqual([
        ['b', 'a_author'],
        ['b', 'b_author'],
      ])
      expect(originsNote(joined, [0, 4])).toContain('A · same.trig')
      expect(originsNote(joined, [0, 4])).toContain('B · same.trig')
      expect(originsNote(joined, [0])).toContain(graph || 'default graph')
      expect(a.dataset.graphs[0][1]).toBe(graph)
    },
  )
  it('retains unique graph IRIs and distinguishes datatype and language', () => {
    const a = rdf('same.trig', '1873', 'urn:edition:a')
    const b = rdf('same.trig', '1873', 'urn:edition:b')
    b.dataset.terms[2].push('', 'http://www.w3.org/2001/XMLSchema#integer')
    b.dataset.terms[5][2] = 'it'
    const joined = combine(a, b)
    expect(joined.graphs.map((g) => g[1])).toEqual(['urn:edition:a', 'urn:edition:b'])
    expect(compareGraphs(joined.rows)(0, 1).shared).toHaveLength(0)
  })
  it('reindexes all evidence and preserves individual records across formats', () => {
    const a = { name: 'A.csv', dataset: importCollection('Title,Author\nTown,Sal\nCity,Les', 'csv') }
    const b = {
      name: 'B.json',
      dataset: importCollection('[{"title":"Town","author":[{"literal":"Sal"}]}]', 'json'),
    }
    const joined = combine(a, b)
    const records = joined.collection!.records
    expect(records[0].subject).not.toBe(records[2].subject)
    expect(records[2].rows.every((j) => joined.rows[j][3] === 1)).toBe(true)
    expect(originsNote(joined, records[2].rows)).toBe('B · B.json')
    expect(() => combine(a, rdf('B.ttl', '1890'))).toThrow(/bibliographies/)
    expect(() => combine({ name: 'two', dataset: joined }, b)).toThrow(/complete/)
  })
})
