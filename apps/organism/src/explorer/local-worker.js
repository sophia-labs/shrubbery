// A dynamic import can make the engine chunk import the worker entry
// back for shared helpers. WebKit then installs a second handler with an
// empty store. Keep the module graph acyclic and delay WASM until init().
import { init, probes, parseDataset, openIndex } from './worker-oxigraph.js'
import { pageAt, postFirst } from './local-pages.ts'
import { savedSample } from './loaded-selection.ts'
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
    if (!sourceStore) {
      await init()
      if (data.checkForms) {
        self.postMessage({ forms: indexForms(data.checkForms, probes) })
        return
      }
      if (data.format) {
        const input = parseDataset(data.file, data.format)
        if (data.format === 'application/n-quads' && savedSample(data.file))
          input.partial = 'This file was saved from a sample. Missing statements may be outside the sample.'
        ready(input, probes)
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
    if (data.page != null) {
      if (!retained) throw Error('The previous result has expired. Run the query again.')
      self.postMessage(pageAt(retained, data.page))
      return
    }
    retained = undefined
    const raw = sourceStore.query(data.text, { results_format: 'application/sparql-results+json' })
    retained = postFirst(raw, (page) => self.postMessage(page))
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
