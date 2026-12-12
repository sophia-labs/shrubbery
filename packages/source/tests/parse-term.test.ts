/**
 * parseTerm on the term strings gardend's sparql_query returns (N-Triples terms), escapes included. The strings are
 * the grammar's own (N-Triples 1.1 ECHAR and UCHAR); the tab case is the one a note list in TSV (the Ovillo trombone's
 * score) brought back as the two characters `\t` before the one-pass unescape.
 */
import { describe, expect, it } from 'vitest'
import { parseTerm, rowsFromSelectResult, termFromBinding, unescapeLexical } from '../src/transport/parse-term.js'

describe('parseTerm unescapes a literal as N-Triples writes it', () => {
  it('every ECHAR', () => {
    expect(parseTerm('"start_s\\tend_s\\n0.5\\t0.9\\n"')).toEqual({ type: 'literal', value: 'start_s\tend_s\n0.5\t0.9\n' })
    expect(unescapeLexical('\\t\\b\\n\\r\\f\\"\\\'\\\\')).toBe('\t\b\n\r\f"\'\\')
  })

  it('one pass: an escaped backslash before n is a backslash and an n, not a newline', () => {
    expect(parseTerm('"a\\\\nb"')).toEqual({ type: 'literal', value: 'a\\nb' })
    expect(parseTerm('"C:\\\\tmp"')).toEqual({ type: 'literal', value: 'C:\\tmp' })
  })

  it('UCHAR, including a surrogate pair and an 8-digit escape', () => {
    expect(parseTerm('"B\\u266D3"')).toEqual({ type: 'literal', value: 'B♭3' })
    expect(parseTerm('"\\uD83C\\uDFBA"').value).toBe('🎺')
    expect(parseTerm('"\\U0001F3BA"').value).toBe('🎺')
  })

  it('keeps the datatype, and an escape outside the grammar as written', () => {
    expect(parseTerm('"a\\tb"^^<http://www.w3.org/2001/XMLSchema#string>')).toEqual({
      type: 'literal',
      value: 'a\tb',
      datatype: 'http://www.w3.org/2001/XMLSchema#string',
    })
    expect(unescapeLexical('\\q')).toBe('\\q')
    expect(parseTerm('"-0.000000000005345057729755354"^^<http://www.w3.org/2001/XMLSchema#double>').value).toBe('-0.000000000005345057729755354')
  })
})

describe('MCP SELECT answers are W3C SPARQL JSON (typed terms)', () => {
  const dt = 'http://www.w3.org/2001/XMLSchema#integer'
  it('termFromBinding maps uri/literal/bnode and drops a language tag', () => {
    expect(termFromBinding({ type: 'uri', value: 'urn:a' })).toEqual({ type: 'iri', value: 'urn:a' })
    expect(termFromBinding({ type: 'literal', value: '2', datatype: dt })).toEqual({ type: 'literal', value: '2', datatype: dt })
    expect(termFromBinding({ type: 'literal', value: 'hola', 'xml:lang': 'es' })).toEqual({ type: 'literal', value: 'hola' })
    expect(termFromBinding({ type: 'bnode', value: 'b0' })).toEqual({ type: 'bnode', value: 'b0' })
  })
  it('refuses a triple term and a non-term', () => {
    expect(() => termFromBinding({ type: 'triple', value: 'x' })).toThrow(/unsupported/)
    expect(() => termFromBinding('"x"')).toThrow(/not a SPARQL JSON term/)
  })
  it('rowsFromSelectResult reads results.bindings; undefined for a non-SELECT answer', () => {
    const payload = {
      resultType: 'solutions',
      head: { vars: ['s', 'n'] },
      results: { bindings: [{ s: { type: 'uri', value: 'urn:s' }, n: { type: 'literal', value: '3', datatype: dt } }] },
    }
    expect(rowsFromSelectResult(payload)).toEqual([{ s: { type: 'iri', value: 'urn:s' }, n: { type: 'literal', value: '3', datatype: dt } }])
    expect(rowsFromSelectResult({ resultType: 'boolean', head: {}, boolean: true })).toBeUndefined()
    expect(() => rowsFromSelectResult({ results: { bindings: [{ x: 'bad' }] } })).toThrow(/row 0: var 'x'/)
  })
})
