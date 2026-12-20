import { bindingTerm } from './rdf-terms.ts'
import { indexForms } from './index-forms.ts'
import { combine } from './files.ts'
import { importCollection } from './collection.ts'
let sourceStore, retained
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
    const ready = (input, Index) => {
      input.localKey = localKey
      const dataset = data.alongside ? combine(data.alongside, { dataset: input, name: data.name }) : input
      // Comparison remaps term IDs. Check only the final dictionary.
      if (Index && dataset.rows.length <= 120000) {
        try {
          const changes = indexForms(dataset.terms, Index, true)
          if (!changes || changes.size) dataset.indexForms = changes
        } catch {
          // An optional index check cannot make a valid source unreadable.
          dataset.indexForms = null
        }
      }
      self.postMessage({ dataset })
    }
    if (['json', 'csv', 'tsv'].includes(data.format)) {
      // Even two byte-identical copies must retain separate records in a pair.
      const copy = localKey === data.alongside?.dataset.localKey ? ':copy' : ''
      ready(importCollection(data.file, data.format, localKey + copy))
      return
    }
    const { init, probes, parseDataset, openIndex } = await import('./worker-oxigraph.js')
    if (!sourceStore) {
      await init()
      if (data.checkForms) {
        self.postMessage({ forms: indexForms(data.checkForms, probes) })
        return
      }
      if (data.format) {
        ready(parseDataset(data.file, data.format), probes)
        return
      }
      sourceStore = openIndex(data.nquads)
      if (sourceStore.size !== data.size) {
        throw Error('Query stopped. The local index has ' + sourceStore.size.toLocaleString() +
          ' statements, the files have ' + data.size.toLocaleString() +
          '. Two spellings can become one value. Inspect the original statements before querying.')
      }
    }
    // A local query can contain RAND(), UUID() or NOW(). Page the same
    // result in the same worker. Never re-evaluate it behind the reader.
    const paging = data.page != null
    if (paging && !retained) throw Error('The previous result has expired. Run the query again.')
    if (!paging) retained = undefined
    const result = paging ? retained : sourceStore.query(data.text, { results_format: 'application/sparql-results+json' })
    const answer = JSON.parse(result)
    const total = answer.results?.bindings.length
    const start = data.page ?? 0
    if (total) {
      if (total > 100 && result.length <= 4 * 1024 * 1024) retained = result
      answer.results.bindings = answer.results.bindings.slice(start, start + 100)
      for (const row of answer.results.bindings)
        for (const key of Object.keys(row)) if (row[key].type === 'triple') row[key] = bindingTerm(row[key])
    }
    self.postMessage({ answer, total, more: !!retained && start + 100 < total })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
