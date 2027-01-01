// Builds without a Gardend distribution use the published RDF/JS bindings.
import { Store, parse } from 'oxigraph'
import { nt, workerValue } from './rdf-terms.ts'
import { localGraphName } from './files.ts'
export { default as init, Store as probes } from 'oxigraph'

export function openIndex(nquads) {
  const store = new Store()
  store.load(nquads, { format: 'application/n-quads' })
  return store
}

export function parseDataset(file, format) {
  const triples = parse(file, { format })
  const terms = [],
    graphs = [],
    rows = [],
    ids = new Map(),
    scopes = new Map(),
    seen = new Set()
  function internTerm(t) {
    const value = workerValue(t)
    const k = nt(value)
    const prior = ids.get(k)
    if (prior !== undefined) return prior
    const id = terms.push(value) - 1
    ids.set(k, id)
    return id
  }
  for (const q of triples) {
    // Every access to a Quad getter allocates a new WASM wrapper.
    const graph = q.graph
    const kind = graph.termType
    const iri = kind === 'DefaultGraph' ? '' : (kind === 'BlankNode' ? '_:' : '') + graph.value
    if (!scopes.has(iri)) {
      scopes.set(iri, graphs.length)
      graphs.push([localGraphName(iri), iri, 0])
    }
    const g = scopes.get(iri),
      row = [internTerm(q.subject), internTerm(q.predicate), internTerm(q.object), g]
    const key = row.join()
    if (!seen.has(key)) {
      if (rows.length >= 120000) throw Error('Choose a file with at most 120,000 statements.')
      graphs[g][2]++
      rows.push(row)
      seen.add(key)
    }
  }
  if (!rows.length) throw Error('The file contains no statements.')
  return { terms, rows, graphs }
}
