import { rdf, sourceLinks, type Index } from './claims.js'
import { identity, nt, type Parts, type Value } from './rdf-terms.js'
import type { Dataset } from './source.js'

/** A description can repeat a statement, cite it, or give a value missing
 * from every assertion. Keep one list per role. Never form a product of
 * the two lists, infer truth from votes or merge by display label. */
export interface Reading {
  value: Value
  reports: number[]
  assertions: number[]
}

export interface Comparison {
  subject: Value
  predicate: Value
  readings: Reading[]
  evidence: number[]
  graphCount: number
  query?: string
  reportQuery?: string
}

// Keep the evidence questions independent. An assertion join here would
// lose every report of a value that nobody asserts. Source links belong to
// the same graph and report. A missing citation must not hide the report.
function reportQuery(subject: string, predicate: string) {
  return 'PREFIX rdf: <' + rdf + '>\n' +
    '# All named graphs. Ambiguous records can yield several matches.\n' +
    'SELECT ?value ?record ?reportedIn ?source ?via ?sourceLink WHERE {\n' +
    '  GRAPH ?reportedIn {\n' +
    '    { ?record rdf:subject ' + subject + ' ;\n' +
    '              rdf:predicate ' + predicate + ' ; rdf:object ?value .\n' +
    '      BIND(rdf:object AS ?via) }\n' +
    '    UNION\n' +
    '    { ?record ?via <<( ' + subject + ' ' + predicate + ' ?value )>> .\n' +
    '      FILTER (?via NOT IN (rdf:subject, rdf:predicate, rdf:object)) }\n' +
    '    OPTIONAL {\n' +
    '      VALUES ?sourceLink {\n' +
    Array.from(sourceLinks, (p) => '        <' + p + '>\n').join('') +
    '      }\n' +
    '      ?record ?sourceLink ?source\n' +
    '    }\n' +
    '  }\n' +
    '}'
}

export type Origin = ['report' | 'statement', number]

/** Construct only the open comparison. The caller supplies the report
 * index and visible rows from exactly the same scope. Numeric identifiers
 * are local to this view and never appear in a saved finding. */
export function compareSources(
  data: Dataset,
  visible: number[],
  index: Index | undefined,
  [kind, id]: Origin,
): Comparison | undefined {
  const { terms, rows } = data
  const seed = kind === 'report'
    ? index?.claims[id]?.statement
    : visible.includes(id) && (rows[id].slice(0, 3).map((i) => terms[i]) as Parts)
  if (!seed) return
  const [subject, predicate] = seed
  // Subjects and predicates in these patterns are IRIs or blank nodes.
  const same = (a: Value, b: Value) => a[0] === b[0] && a[1] === b[1]
  const readings = new Map<string, Reading>()
  const seen = new Set<number>()
  const included = new Set<number[]>()
  const graphs = new Set<number>()
  function reading(value: Value) {
    const key = identity(value)
    let r = readings.get(key)
    if (!r) {
      r = { value, reports: [], assertions: [] }
      readings.set(key, r)
    }
    return r
  }
  for (const [i, report] of (index?.claims ?? []).entries()) {
    const described = report.statement
    if (!described || !same(described[1], predicate) || !same(described[0], subject)) continue
    reading(described[2]).reports.push(i)
    graphs.add(report.graph)
    // A record with many rdf:reifies objects can also have many sources.
    // The shared source list needs to be visited only once per record.
    for (const j of report.description) seen.add(j)
    if (report.sources.length && !included.has(report.sources)) {
      included.add(report.sources)
      for (const j of report.sources) seen.add(j)
    }
  }
  // Include assertion-only alternatives. Looking only at report.matches
  // would miss a different value recorded by a previously unseen graph.
  for (const j of visible) {
    const [a, b, c, g] = rows[j]
    if (!same(terms[b], predicate) || !same(terms[a], subject)) continue
    reading(terms[c]).assertions.push(j)
    graphs.add(g)
    seen.add(j)
  }
  return {
    subject,
    predicate,
    readings: [...readings.values()],
    graphCount: graphs.size,
    evidence: [...seen],
    // Workspace SELECT is always explicit about its graph domain.
    // A blank label from one query is unusable as a key in another.
    query: subject[0] === 'i' && predicate[0] === 'i'
      ? 'SELECT ?value ?assertedIn WHERE {\n  GRAPH ?assertedIn { ' + nt(subject) + ' ' + nt(predicate) + ' ?value }\n}'
      : undefined,
    reportQuery: subject[0] === 'i' && predicate[0] === 'i'
      ? reportQuery(nt(subject), nt(predicate))
      : undefined,
  }
}
