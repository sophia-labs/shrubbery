// Used when the build selects Gardend. The Web Worker owns the index.
// These bindings have no HTTP, filesystem, or credential transport.
import init, { forms, Index, parse } from 'gardend-browser'
import { localGraphName } from './files.ts'
export { init }
export const probes = { forms }
export const openIndex = nquads => new Index(nquads)

export function parseDataset(file, format) {
  const dataset = JSON.parse(parse(file, format))
  dataset.graphs = dataset.graphs.map(([iri, count]) => [localGraphName(iri), iri, count])
  return dataset
}
