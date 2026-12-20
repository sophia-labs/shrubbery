import { combine } from './files.ts'
import { importCollection } from './collection.ts'
let sourceStore
self.onmessage = async ({ data }) => {
  try {
    // Generate repeatable IRIs for tabular records, default graphs and colliding
    // graph names. No file, fingerprint or credential leaves this worker over HTTP.
    let localKey
    if (data.format) {
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(data.format + '\n' + data.file),
      )
      localKey = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    }
    const ready = (dataset) => {
      dataset.localKey = localKey
      self.postMessage({
        dataset: data.alongside ? combine(data.alongside, { dataset, name: data.name }) : dataset,
      })
    }
    if (['json', 'csv', 'tsv'].includes(data.format)) {
      // Even two byte-identical copies must retain separate records in a pair.
      const copy = localKey === data.alongside?.dataset.localKey ? ':copy' : ''
      ready(importCollection(data.file, data.format, localKey + copy))
      return
    }
    const { default: init, Store, parse } = await import('oxigraph')
    if (!sourceStore) {
      await init()
      if (data.format) {
        const triples = parse(data.file, { format: data.format })
        const terms = [],
          graphs = [],
          rows = [],
          ids = new Map(),
          scopes = new Map(),
          seen = new Set()
        function internTerm(t) {
          if (!['NamedNode', 'BlankNode', 'Literal'].includes(t.termType))
            throw Error('Explorer supports RDF 1.1 terms.')
          const k = t.toString()
          if (!ids.has(k)) {
            ids.set(k, terms.length)
            terms.push(
              t.termType === 'Literal'
                ? ['l', t.value, t.language, t.datatype.value]
                : [t.termType === 'BlankNode' ? 'b' : 'i', t.value],
            )
          }
          return ids.get(k)
        }
        for (const q of triples) {
          const iri =
            q.graph.termType === 'DefaultGraph'
              ? ''
              : q.graph.termType === 'BlankNode'
                ? '_:' + q.graph.value
                : q.graph.value
          if (!scopes.has(iri)) {
            scopes.set(iri, graphs.length)
            graphs.push([iri ? iri.split(/[:/#]/).filter(Boolean).pop() || iri : 'Default graph', iri, 0])
          }
          const g = scopes.get(iri),
            row = [internTerm(q.subject), internTerm(q.predicate), internTerm(q.object), g]
          if (!seen.has(row.join())) {
            graphs[g][2]++
            rows.push(row)
            seen.add(row.join())
          }
        }
        if (!rows.length) throw Error('The file contains no statements.')
        ready({ terms, rows, graphs })
        return
      }
      sourceStore = new Store()
      sourceStore.load(data.nquads, { format: 'application/n-quads' })
      if (sourceStore.size !== data.size) throw Error('The query index has a different statement count.')
    }
    const result = sourceStore.query(data.text, { results_format: 'application/sparql-results+json' })
    const answer = JSON.parse(result)
    const total = answer.results?.bindings.length
    if (total) answer.results.bindings = answer.results.bindings.slice(0, 100)
    self.postMessage({ answer, total })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
