import { limit, type SourceRecord } from './collection.js'
import type { Dataset, Value } from './source.js'

export type Origin = { file: string; graph: string }
export type FilePair = { origins: Origin[]; rightStart: number }
export type LocalInput = { dataset: Dataset; name: string }

// Blank nodes are scoped to a parsed document, even if two exports reuse the
// same labels. RDF terms compare by kind, lexical form, datatype and language.
function identity([kind, text, language, datatype]: Value) {
  return kind === 'l'
    ? JSON.stringify([
        kind,
        text,
        language?.toLowerCase() || '',
        datatype || 'http://www.w3.org/2001/XMLSchema#string',
      ])
    : kind + text
}

/** Runs in the file worker. Preserve graph IRIs whenever possible. A default
 * graph or an IRI occurring in both inputs needs a new name in the combined
 * dataset, so the viewer can query each side and retain attribution. The
 * original files and their identities remain untouched. */
export function combine(left: LocalInput, right: LocalInput): Dataset {
  const first = left.dataset,
    second = right.dataset
  if (first.comparison || second.comparison || first.study || second.study || first.partial || second.partial)
    throw Error('Select two complete local files.')
  if (!!first.collection !== !!second.collection)
    throw Error('Choose two bibliographies or tables together, or two RDF files.')
  if (first.rows.length + second.rows.length > limit)
    throw Error('The two files together exceed 120,000 statements.')
  const terms: Value[] = [],
    ids = new Map<string, number>()
  const origins: Origin[] = []
  const result: Dataset = { terms, rows: [], graphs: [], comparison: { origins, rightStart: first.graphs.length } }
  const records: SourceRecord[] = []
  const graphs = new Map<string, number>()
  for (const [, iri] of [...first.graphs, ...second.graphs]) graphs.set(iri, (graphs.get(iri) ?? 0) + 1)
  const base = 'urn:sophia:comparison:' + crypto.randomUUID()
  for (const [index, { name, dataset }] of [left, right].entries()) {
    const prefix = index ? 'b_' : 'a_'
    const file = (index ? 'B · ' : 'A · ') + name
    const termIds = dataset.terms.map((t) => {
      const scoped: Value = t[0] === 'b' ? ['b', prefix + t[1]] : t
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
          : base + ':' + (result.graphs.length + 1)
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
  if (records.length) result.collection = { format: 'Two collections', records }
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
