import { nt, parts, workerValue, type Value } from './rdf-terms.js'
import type { Store } from 'oxigraph'

/** Keyed by the outer object in the exact parsed file, even for a
 * literal nested inside a triple term. Each object can contain at most
 * one literal. Both strings are N-Triples terms, including the datatype. */
export type IndexForms = Map<number, [string, string]>

type Probe = typeof Store | { forms(input: string): string }

const xsd = 'http://www.w3.org/2001/XMLSchema#'

/** Probe the installed query index itself. A synthetic subject per term
 * keeps e.g. "01" and "001" observable even if both index as "1".
 * Only the import worker sees these short-lived probes. Never include
 * the original graph, subject, report or predicate in this index. */
export function indexForms(terms: Value[], Index: Probe, quick?: false): IndexForms
export function indexForms(terms: Value[], Index: Probe, quick: true): IndexForms | null
export function indexForms(terms: Value[], Index: Probe, quick = false): IndexForms | null {
  const changes: IndexForms = new Map()
  const batch = new Map<number, string>()
  let bytes = 0
  function flush() {
    if (!batch.size) return
    const input: string[] = []
    for (const [i, term] of batch) input.push('<urn:t:' + i + '> <urn:form> ' + term + ' .\n')
    function check(id: number, value: Value) {
      const source = batch.get(id)
      if (source === undefined) throw Error('Unexpected term in the local index.')
      const indexed = nt(value)
      if (source !== indexed) changes.set(id, [source, indexed])
      batch.delete(id)
    }
    if ('forms' in Index) {
      const rows: Array<[number, Value]> = JSON.parse(Index.forms(input.join('')))
      for (const [id, value] of rows) check(id, value)
    } else {
      const index = new Index()
      try {
        index.load(input.join(''), { format: 'application/n-triples' })
        for (const row of index.match()) {
          check(Number(row.subject.value.slice('urn:t:'.length)), workerValue(row.object))
        }
      } finally {
        // wasm-bindgen exposes free at runtime, including in the Node tests.
        ;(index as Store & { free?(): void }).free?.()
      }
    }
    if (batch.size) throw Error('Could not check typed values in the local index.')
    bytes = 0
  }
  let inspected = 0
  for (let i = 0; i < terms.length; i++) {
    let value = terms[i]
    if (value[0] !== 'l' && value[0] !== 't') continue
    if (value[0] === 'l' && (!value[3]?.startsWith(xsd) || value[3] === xsd + 'string')) continue
    if (value[0] === 't' && !value[1].includes(xsd)) continue
    inspected += value[1].length
    if (quick && inspected > 64 * 1024) return null
    while (value[0] === 't') value = parts(value[1])[2]
    const datatype = value[3]
    if (value[0] !== 'l' || !datatype?.startsWith(xsd) || datatype === xsd + 'string') continue
    const term = nt(value)
    batch.set(i, term)
    bytes += 2 * term.length
    if (batch.size >= 512 || bytes >= 128 * 1024) {
      if (quick) return null
      flush()
    }
  }
  flush()
  return changes
}
