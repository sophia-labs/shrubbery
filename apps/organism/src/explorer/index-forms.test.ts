import { describe, expect, it } from 'vitest'
import { Store } from 'oxigraph'
import { indexForms } from './index-forms.js'
import { nt, type Value } from './rdf-terms.js'

const xsd = 'http://www.w3.org/2001/XMLSchema#'
const int = (s: string): Value => ['l', s, '', xsd + 'integer']

describe('Checking local query forms against the installed RDF index', () => {
  it('retains the original spelling and detects converging inputs in any batch', () => {
    const terms: Value[] = [int('001'), int('1'), int('+1'), ['i', 'urn:s']]
    const before = JSON.stringify(terms)
    const changes = indexForms(terms, Store)
    expect(Array.from(changes.keys()).sort()).toEqual([0, 2])
    expect(changes.get(0)).toEqual([nt(int('001')), nt(int('1'))])
    expect(changes.get(2)).toEqual([nt(int('+1')), nt(int('1'))])
    expect(JSON.stringify(terms)).toBe(before)
    const batch = Array.from({ length: 2051 }, (_, i) => int('0' + i))
    expect(indexForms(batch, Store, true)).toBeNull()
    expect(indexForms(batch, Store).get(2050)).toEqual([nt(int('02050')), nt(int('2050'))])
  })
  it('reaches literals inside nested reified triples without asserting them', () => {
    const t: Value = ['t', '<<( _:q <urn:mentions> <<( <urn:s> <urn:n> ' + nt(int('01')) + ' )>> )>>']
    expect(indexForms([t], Store).get(0)).toEqual([nt(int('01')), nt(int('1'))])
  })
  it('defers the whole dictionary before doing expensive work on a file', () => {
    class Deferred extends Store {
      constructor() {
        super()
        throw Error('this path must not build a store')
      }
    }
    expect(indexForms([int('01'), int('1'.repeat(65_537))], Deferred, true)).toBeNull()
    expect(indexForms(Array(512).fill(int('01')), Deferred, true)).toBeNull()
  })
  it('respects strings, languages, escaped input and unknown datatypes', () => {
    expect(indexForms([
      ['l', '001'],
      ['l', '001', 'ar--rtl'],
      ['l', '001', '', 'urn:my-datatype'],
      ['l', '" .\n<urn:s> <urn:p> "xx', '', xsd + 'integer'],
    ], Store).size).toBe(0)
  })
})

it('uses emptiness to filter strings on either side of the 15 byte boundary', () => {
  const values = ['', ' ', 'a'.repeat(15), 'a'.repeat(16), 'Die Geburt der Tragödie', '東京にある図書館']
  const store = new Store()
  store.load(values.map((v, i) => '<urn:s' + i + '> <urn:title> ' + JSON.stringify(v) + ' <urn:g> .\n').join(''),
    { format: 'application/n-quads' })
  for (const expr of ['?title', 'STRLEN(?title)>0', '?title && true', 'false || ?title']) {
    const result = store.query(
      'SELECT ?s WHERE { GRAPH ?g { ?s <urn:title> ?title } FILTER(' + expr + ') } ORDER BY ?s',
      { results_format: 'application/sparql-results+json' },
    )
    const rows = JSON.parse(String(result)).results.bindings
    expect(rows.map((row: { s: { value: string } }) => row.s.value)).toEqual(
      values.slice(1).map((_, i) => 'urn:s' + (i + 1)),
    )
  }
})
