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
