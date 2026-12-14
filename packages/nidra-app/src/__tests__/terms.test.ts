import { describe, expect, it } from 'vitest'
import { agentsFromRows } from '@shrubbery/components/choreo-modes-model'
import { envelopeRows, envelopeTermRows, parseTerm, safeIri, termValue } from '../terms.js'

const XSD = 'http://www.w3.org/2001/XMLSchema#'

describe('N-Triples terms', () => {
  it('reads IRIs, blank nodes and literals', () => {
    expect(parseTerm('<urn:ao:catalog_table/id=abc>')).toEqual({ kind: 'iri', value: 'urn:ao:catalog_table/id=abc' })
    expect(parseTerm('_:b0')).toEqual({ kind: 'bnode', value: 'b0' })
    expect(parseTerm('"chinook"')).toEqual({ kind: 'literal', value: 'chinook', datatype: null, lang: null })
    expect(parseTerm('"Rock"@en')).toEqual({ kind: 'literal', value: 'Rock', datatype: null, lang: 'en' })
    expect(parseTerm(`"227"^^<${XSD}integer>`)).toEqual({ kind: 'literal', value: '227', datatype: `${XSD}integer`, lang: null })
  })

  it('unescapes, including quotes inside the literal', () => {
    expect(termValue('"say \\"hi\\"\\nthen \\u00F1 \\U0001F319"')).toBe('say "hi"\nthen ñ 🌙')
    expect(termValue('"a \\\\ b"')).toBe('a \\ b')
  })

  it('types numbers and booleans, leaves dates as text', () => {
    expect(termValue(`"227"^^<${XSD}integer>`)).toBe(227)
    expect(termValue(`"2.5"^^<${XSD}double>`)).toBe(2.5)
    expect(termValue(`"true"^^<${XSD}boolean>`)).toBe(true)
    expect(termValue(`"false"^^<${XSD}boolean>`)).toBe(false)
    expect(termValue(`"2026-11-04T00:41:54+00:00"^^<${XSD}dateTime>`)).toBe('2026-11-04T00:41:54+00:00')
  })

  it('keeps text that is not a term instead of losing it', () => {
    expect(termValue('plain words')).toBe('plain words')
    expect(termValue(null)).toBeNull()
  })

  it('reads a sparql_query envelope', () => {
    expect(envelopeRows({ rows: [{ n: `"3"^^<${XSD}integer>`, name: '"x"' }, { name: '"y"' }] })).toEqual([{ n: 3, name: 'x' }, { name: 'y' }])
    expect(envelopeRows({})).toEqual([])
    expect(envelopeRows(null)).toEqual([])
  })

  it('refuses IRIs that could break out of <…>', () => {
    expect(safeIri('urn:ao:catalog_table/id=1')).toBe(true)
    expect(safeIri('urn:x> } DROP ALL ; <urn:y')).toBe(false)
    expect(safeIri('')).toBe(false)
  })
})

describe('envelope rows as W3C terms (what the components read since the 12-11 result envelope)', () => {
  it('types each N-Triples term, leaves unbound out, and gives the cast to agentsFromRows', () => {
    const envelope = {
      rows: [
        { agent: '<urn:sophia:agent:agent-1bf361d63710b699>', label: '"Nidra"', face: '<urn:sophia:face:nidra-crescent>' },
        { agent: '<urn:sophia:agent:agent-0123456789abcdef>', label: '"Clerk"@en', note: '_:b0', count: 3 },
      ],
    }
    const rows = envelopeTermRows(envelope)
    expect(rows[0]).toEqual({
      agent: { type: 'uri', value: 'urn:sophia:agent:agent-1bf361d63710b699' },
      label: { type: 'literal', value: 'Nidra' },
      face: { type: 'uri', value: 'urn:sophia:face:nidra-crescent' },
    })
    expect(rows[1]).toEqual({
      agent: { type: 'uri', value: 'urn:sophia:agent:agent-0123456789abcdef' },
      label: { type: 'literal', value: 'Clerk' },
      note: { type: 'bnode', value: 'b0' },
    })
    const cast = agentsFromRows(rows, [])
    expect(cast.map(a => [a.agentId, a.label, a.face ?? null])).toEqual([
      ['agent-0123456789abcdef', 'Clerk', null],
      ['agent-1bf361d63710b699', 'Nidra', 'urn:sophia:face:nidra-crescent'],
    ])
    expect(envelopeTermRows(null)).toEqual([])
    expect(envelopeTermRows({ rows: 'no' })).toEqual([])
  })
})
