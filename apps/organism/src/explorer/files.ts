import { randomUUID } from '@shrubbery/nucleus/web-crypto'
import { identity, scopedValue } from './rdf-terms.js'
import { coreProjection, limit, type SourceRecord } from './collection.js'
import type { Dataset, Value } from './source.js'

// These labels only affect display. A copied statement, query or notebook
// always uses the complete graph name, including any :copy suffix.
export function localGraphName(iri: string) {
  if (!iri) return 'Default graph'
  const generated = /^urn:sophia:(collection|transcriptions):([0-9a-f]{64})(:copy)?$/.exec(iri)
  if (generated) {
    const [, kind, key, copy] = generated
    return (
      (kind === 'collection' ? 'Collection' : 'Passages') +
      ' · ' +
      key.slice(0, 7) +
      '…' +
      key.slice(-4) +
      (copy ? ' · copy' : '')
    )
  }
  return iri.split(/[:/#]/).filter(Boolean).pop() || iri
}

export type Origin = { file: string; graph: string }
export type FilePair = { origins: Origin[]; rightStart: number }
export type LocalInput = { dataset: Dataset; name: string }

/** Runs in the file worker. Preserve graph IRIs whenever possible. A default
 * graph or an IRI occurring in both inputs needs a new name in the combined
 * dataset, so the viewer can query each side and retain attribution. The
 * original files and their identities remain untouched. */
export function combine(left: LocalInput, right: LocalInput): Dataset {
  let first = left.dataset,
    second = right.dataset
  if (first.comparison || second.comparison || first.study || second.study || first.partial || second.partial)
    throw Error('Select two complete local files.')
  if (!!first.collection !== !!second.collection)
    throw Error('Choose two bibliographies or tables together, or two RDF files.')
  if (
    first.collection &&
    second.collection &&
    (first.rows.length + second.rows.length > limit ||
      first.collection.citationOnly ||
      second.collection.citationOnly)
  ) {
    first = coreProjection(first)
    second = coreProjection(second)
  }
  if (first.rows.length + second.rows.length > limit)
    throw Error('The two files together exceed 120,000 statements.')
  const terms: Value[] = [],
    ids = new Map<string, number>()
  const origins: Origin[] = []
  const result: Dataset = { terms, rows: [], graphs: [], comparison: { origins, rightStart: first.graphs.length } }
  const records: SourceRecord[] = []
  const graphs = new Map<string, number>()
  for (const [, iri] of [...first.graphs, ...second.graphs]) graphs.set(iri, (graphs.get(iri) ?? 0) + 1)
  const key = first.localKey && second.localKey ? first.localKey + ':' + second.localKey : randomUUID()
  const base = 'urn:sophia:comparison:' + key
  const generated = () => {
    let iri = base + ':' + (result.graphs.length + 1)
    while (graphs.has(iri)) iri += ':pair'
    graphs.set(iri, 1)
    return iri
  }
  for (const [index, dataset] of [first, second].entries()) {
    const name = index ? right.name : left.name
    const prefix = index ? 'b_' : 'a_'
    const file = (index ? 'B · ' : 'A · ') + name
    const termIds = dataset.terms.map((t) => {
      const scoped = scopedValue(t, prefix)
      const key = identity(scoped)
      const old = ids.get(key)
      if (old !== undefined) return old
      const k = terms.length
      ids.set(key, k)
      terms.push(scoped)
      return k
    })
    const offset = result.graphs.length,
      rowOffset = result.rows.length
    for (const [label, original, size] of dataset.graphs) {
      const iri = original.startsWith('_:')
        ? '_:' + prefix + original.slice(2)
        : original && graphs.get(original) === 1
          ? original
          : generated()
      origins.push({ file, graph: original })
      const name = dataset.graphs.length === 1 ? file : file + ' · ' + label
      result.graphs.push([name, iri, size])
    }
    for (const [s, p, o, g] of dataset.rows) result.rows.push([termIds[s], termIds[p], termIds[o], g + offset])
    if (dataset.collection) {
      for (const r of dataset.collection.records) {
        records.push({ ...r, origin: file, subject: termIds[r.subject], rows: r.rows.map((i) => rowOffset + i) })
      }
    }
  }
  if (records.length)
    result.collection = {
      format: 'Two collections',
      records,
      citationOnly: first.collection?.citationOnly || second.collection?.citationOnly,
    }
  return result
}

export function originsNote(data: Dataset, ids: number[]) {
  if (!data.comparison) return ''
  return [...new Set(ids.map((i) => data.rows[i][3]))]
    .map((g) => {
      const { file, graph } = data.comparison!.origins[g]
      if (data.collection) return file
      const original = graph || 'default graph'
      const working = data.graphs[g][1]
      return file + ' · ' + original + (graph === working ? '' : ' → ' + working)
    })
    .join('\n')
}
