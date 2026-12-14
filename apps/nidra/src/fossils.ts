/**
 * fossils.ts — the two files the site reads its graph from: `user:rdf` and
 * `:ux:config` of `nidra-site`, each an N-Triples fossil (the shrubbery fossil
 * v1 header: which graph, captured when, from where). The static-nt adapter of
 * @shrubbery/source reads them and testifies with the capture time, never the
 * load time. The same files load into a gardend graph with `rdf_load`.
 */

import { serializeFossil } from '@shrubbery/source'
import { CHECKSUMS_FILE, CONTENT_REVISION, DOWNLOADS, PAGES, PRODUCT, SECTIONS } from './content.js'
import { ntLines, siteTriples } from './graph.js'
import { defaultNidraLayouts, layoutTriples } from './layout.js'
import { NIDRA_DATA_GRAPH, NIDRA_UX_GRAPH } from './vocab.js'

export { DATA_FOSSIL, UX_FOSSIL } from './fossil-paths.js'

const capturedAt = Date.parse(CONTENT_REVISION)

export function dataFossil(): string {
  const body = ntLines(siteTriples({ product: PRODUCT, pages: PAGES, sections: SECTIONS, downloads: DOWNLOADS, checksumsFile: CHECKSUMS_FILE }))
  return serializeFossil({ graphIri: NIDRA_DATA_GRAPH, capturedAt, source: 'apps/nidra/src/content.ts' }, body)
}

export function uxFossil(): string {
  const body = ntLines(layoutTriples(defaultNidraLayouts(CONTENT_REVISION)))
  return serializeFossil({ graphIri: NIDRA_UX_GRAPH, capturedAt, source: 'apps/nidra/src/layout.ts' }, body)
}
