import { describe, expect, it } from 'vitest'
import { Store, parse } from 'oxigraph'
import { claimStudy } from './claim-study.js'
import { assertionQuery, citations, indexClaims, rdf } from './claims.js'
import { asValue, bindingTerm, hasBlank, identity, nt, parts, scopedValue, workerValue } from './rdf-terms.js'
import { check } from './evidence.js'
import { combine } from './files.js'
import { serializeResult, parseRun } from './query-record.js'
import { loadLayers, results, type Dataset } from './source.js'

const input = '@prefix rdf: <' + rdf + '> . @prefix x: <urn:x:> .\n'
const description = 'x:r rdf:subject x:s ; rdf:predicate x:p ; rdf:object "value"@es .'
const asserted = 'x:s x:p "value"@es .'
function read(store: Store, q: string) {
  return results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string))
}
async function dataset(trig: string) {
  const store = new Store()
  store.load(input + trig, { format: 'application/trig' })
  return loadLayers(
    async (q) => read(store, q),
    ['urn:x:a', 'urn:x:b'],
    new AbortController().signal,
    () => {},
  )
}
const inspect = (data: Dataset) =>
  indexClaims(
    data,
    data.rows.map((_, i) => i),
  )

describe('Reports and assertions', () => {
  it('resolves the three dates against the stored graphs and keeps the evidence in context', () => {
    const data = claimStudy(),
      index = inspect(data)
    expect(index.counts).toEqual({ here: 1, elsewhere: 1, unseen: 1, unclear: 0 })
    const store = new Store()
    store.load(
      data.rows
        .map(
          ([s, p, o, g]) => [s, p, o].map((i) => nt(data.terms[i])).join(' ') + ' <' + data.graphs[g][1] + '> .',
        )
        .join('\n'),
      { format: 'application/n-quads' },
    )
    for (const claim of index.claims) {
      expect(store.query(assertionQuery(claim, data)!)).toBe(claim.status === 'here')
      expect(claim.sources).toHaveLength(1)
      expect(citations(claim)).toContain(claim.sources[0])
    }
    expect(index.claims[1].matches).toEqual(index.claims[2].matches)
    expect(index.byAssertion.get(index.claims[1].matches[0])).toEqual([1, 2])
    const selected = data.rows.flatMap((r, i) => (r[3] === 1 ? [i] : []))
    const scoped = indexClaims(data, selected)
    expect(scoped.claims).toHaveLength(1)
    expect(scoped.claims[0].status).toBe('unseen')
  })

  it('never completes a statement from other graphs or chooses between conflicting objects', async () => {
    const data = await dataset(
      'x:a { x:r rdf:subject x:s . } x:b { x:r rdf:predicate x:p ; rdf:object "value"@es . ' + asserted + ' }',
    )
    expect(inspect(data).counts.unclear).toBe(2)
    const amb = await dataset('x:a { ' + description + ' x:r rdf:object "second" . ' + asserted + ' }')
    const r = inspect(amb).claims[0]
    expect(r.issue).toContain('several values')
    expect(r.matches).toHaveLength(0)
    expect(assertionQuery(r, amb)).toBeUndefined()
  })

  it('can inspect a value another graph asserts, with exact term identity', async () => {
    const data = await dataset(
      'x:a { ' + description + ' x:s x:p "value", "value"@en . } x:b { ' + asserted + ' }',
    )
    const r = inspect(data).claims[0]
    expect(r.status).toBe('elsewhere')
    expect(data.rows[r.matches[0]][3]).toBe(1)
    expect(citations(r)).toHaveLength(4)
  })

  it('preserves distinct reports of the same statement without quadratic joins', async () => {
    const data = await dataset('x:a { ' + description + description.replace('x:r', 'x:second') + asserted + ' }')
    const r = inspect(data)
    expect(r.counts.here).toBe(2)
    expect(r.claims[0].matches).toBe(r.claims[1].matches)
    expect(r.byAssertion.get(r.claims[1].matches[0])).toHaveLength(2)
  })
})

describe('Triple terms across local files, the hosted query surface and notebooks', () => {
  const nested = String.raw`<<( _:note <urn:says> <<( <urn:x> <urn:p> "A )>> \"B\".\nΔ"@el )>> )>>`
  it('round-trips the JSON and engine lexical forms, preserving nested terms', () => {
    const store = new Store()
    store.load('<urn:r> <' + rdf + 'reifies> ' + nested + ' <urn:g> .', { format: 'application/n-quads' })
    const row = store.match(null, null, null, null)[0]
    const value = workerValue(row.object)
    expect(value[0]).toBe('t')
    expect(hasBlank(value)).toBe(true)
    const query = 'SELECT ?o WHERE { GRAPH ?g { ?s ?p ?o } }'
    const answer = read(store, query)
    expect(answer.results.bindings[0].o).toEqual(bindingTerm(nt(value)))
    const wire = JSON.parse(serializeResult(answer))
    expect(wire.results.bindings[0].o.value.object.type).toBe('triple')
    expect(parseRun({ text: query, result: JSON.stringify(wire) }).result).toBe(serializeResult(answer))
    expect(nt(scopedValue(value, 'first_'))).toContain('_:first_')
    expect(nt(scopedValue(value, 'first_'))).toContain('A )>>')
  })

  it('keeps a report distinct from the fact it describes, including on a file comparison', async () => {
    const data = await dataset('x:a { x:r rdf:reifies <<( x:s x:p "value"@es )>> . } x:b { ' + asserted + ' }')
    const r = inspect(data).claims[0]
    expect(r.kind).toBe('triple')
    expect(r.status).toBe('elsewhere')
    expect(data.rows).toHaveLength(2)
    const blank = await dataset('x:a { x:r rdf:reifies <<( _:id x:p "value" )>> . _:id x:p "value" . }')
    expect(inspect(blank).claims[0].status).toBe('here')
    expect(assertionQuery(inspect(blank).claims[0], blank)).toBeUndefined()
    expect(check(blank, blank).count.blank).toBe(2)
    const pair = combine(
      { dataset: { ...blank, localKey: 'a' }, name: 'One' },
      { dataset: { ...blank, localKey: 'b' }, name: 'Two' },
    )
    expect(inspect(pair).claims.map((c) => c.matches.length)).toEqual([1, 1])
  })

  it('preserves language direction and rejects invalid or trailing input', () => {
    const term = bindingTerm('"مرحبا"@ar--rtl')
    expect(term['its:dir']).toBe('rtl')
    expect(nt(asValue(term))).toBe('"مرحبا"@ar--rtl')
    expect(identity(['t', '<<( <urn:s> <urn:p> "case"@EN )>>'])).toBe(
      identity(['t', '<<( <urn:s> <urn:p> "case"@en )>>']),
    )
    expect(() => bindingTerm('<< <urn:s> <urn:p> <urn:o> >>')).toThrow()
    expect(() => parts(nested + ' extra')).toThrow()
    expect(() => parts('<<( <urn:a> "predicate" <urn:b> )>>')).toThrow()
    expect(() => bindingTerm({ type: 'triple', value: {} })).toThrow()
    expect(() => bindingTerm('<urn:x> <urn:y>')).toThrow()
    expect(() => bindingTerm({ type: 'uri', value: 'urn:x> <urn:y' })).toThrow()
    expect(() => bindingTerm({ type: 'literal', value: 'x', 'xml:lang': 'de--ltr--ltr' })).toThrow()
    expect(() => bindingTerm({ type: 'literal', value: 'x', datatype: 13 })).toThrow()
    expect(() => bindingTerm({ type: 'bnode', value: 'x . _:another' })).toThrow()
    expect(() => bindingTerm('<<( <urn:s> <urn:p> '.repeat(33) + '"x"' + ' )>>'.repeat(33))).toThrow()
    const actual = parse('<urn:r> <urn:p> <<( <urn:s> <urn:p> "a\\nb" )>> .', { format: 'application/n-triples' })
    expect(nt(workerValue(actual[0].object))).toBe('<<( <urn:s> <urn:p> "a\\nb" )>>')
  })
})
