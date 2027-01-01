import type { Dataset } from './source.js'
import { hasBlank, identity, nt, parts, type Parts } from './rdf-terms.js'

export const rdf = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
export const sourceLinks: ReadonlySet<string> = new Set([
  'http://www.w3.org/ns/prov#wasDerivedFrom',
  'http://www.w3.org/ns/prov#hadPrimarySource',
  'http://purl.org/dc/terms/source',
  'http://purl.org/dc/elements/1.1/source',
])
const roles = new Map([
  [rdf + 'subject', 0],
  [rdf + 'predicate', 1],
  [rdf + 'object', 2],
])

export type Status = 'here' | 'elsewhere' | 'unseen' | 'unclear'
export interface Claim {
  subject: number
  graph: number
  kind: 'record' | 'triple' | 'mention'
  description: number[]
  sources: number[]
  statement?: Parts
  issue?: string
  matches: number[]
  status: Status
}
export interface Index {
  claims: Claim[]
  bySubject: Map<number, number[]>
  byRow: Map<number, number[]>
  byAssertion: Map<number, number[]>
  counts: Record<Status, number>
}

type RecordGroup = {
  subject: number
  graph: number
  links: number[]
  sources: number[]
  fields: Map<string, number>[]
  terms: number[]
}

function add(map: Map<number, number[]>, k: number, n: number) {
  const found = map.get(k)
  if (found) found.push(n)
  else map.set(k, [n])
}

/** Index only visible rows, by (reporting resource, named graph).
 * Components in separate graphs never complete a record. The general
 * SPARQL BGP can return a Cartesian product for ambiguous descriptions.
 * For reading we show the supplied alternatives and make no choice. */
export function indexClaims(data: Dataset, visible: number[]): Index {
  const { terms: t, rows } = data
  const groups = new Map<string, RecordGroup>()
  const claims: Claim[] = []
  const bySubject = new Map<number, number[]>(),
    byRow = new Map<number, number[]>(),
    byAssertion = new Map<number, number[]>()
  const counts = { here: 0, elsewhere: 0, unseen: 0, unclear: 0 }
  for (const i of visible) {
    const [s, p, o, g] = rows[i],
      predicate = t[p][1]
    const role = roles.get(predicate)
    const typed = predicate === rdf + 'type' && t[o][0] === 'i' && t[o][1] === rdf + 'Statement'
    const term = predicate === rdf + 'reifies' || t[o][0] === 't'
    if (role == null && !typed && !term) continue
    const slot = s + ':' + g
    let record = groups.get(slot)
    if (!record) {
      record = {
        subject: s,
        graph: g,
        links: [],
        terms: [],
        sources: [],
        fields: [new Map(), new Map(), new Map()],
      }
      groups.set(slot, record)
    }
    if (role != null || typed) {
      record.links.push(i)
      if (role != null) record.fields[role].set(identity(t[o]), o)
    }
    if (term && role == null) record.terms.push(i)
  }
  if (!groups.size) return { claims, bySubject, byRow, byAssertion, counts }
  for (const i of visible) {
    const [s, p, , g] = rows[i]
    if (sourceLinks.has(t[p][1])) groups.get(s + ':' + g)?.sources.push(i)
  }
  // Match only terms that a description actually names. Avoid rebuilding
  // a large literal or a nested term each time it is encountered in the graph.
  const names = new Map<string, number>()
  const term = (k: string) => {
    if (!names.has(k)) names.set(k, names.size)
    return names.get(k)!
  }
  const lookup = new Map<string, { reports: number[]; rows: number[]; graphs: Set<number> }>()
  for (const r of groups.values()) {
    function push(kind: Claim['kind'], description: number[], statement?: Parts, issue?: string) {
      const report: Claim = {
        subject: r.subject,
        graph: r.graph,
        kind,
        description,
        sources: r.sources,
        statement,
        issue,
        matches: [],
        status: 'unclear',
      }
      const id = claims.length
      claims.push(report)
      add(bySubject, r.subject, id)
      for (const row of description) add(byRow, row, id)
      if (statement) {
        const k = statement.map((t) => term(identity(t))).join(':')
        let slot = lookup.get(k)
        if (!slot) {
          slot = { reports: [], rows: [], graphs: new Set() }
          lookup.set(k, slot)
        }
        slot.reports.push(id)
        report.matches = slot.rows
      } else counts.unclear++
    }
    if (r.links.length && (r.fields.some((f) => f.size) || !r.terms.length)) {
      if (r.fields.some((f) => f.size > 1)) {
        push(
          'record',
          r.links,
          undefined,
          'This record gives several values for one part of the statement. Inspect the alternatives below.',
        )
      } else if (r.fields.some((f) => !f.size)) {
        push('record', r.links, undefined, 'The subject, predicate and object are not all present in this graph.')
      } else {
        const terms = r.fields.map((f) => t[Array.from(f.values())[0]]) as Parts
        if ((terms[0][0] !== 'i' && terms[0][0] !== 'b') || terms[1][0] !== 'i') {
          push(
            'record',
            r.links,
            undefined,
            'The supplied subject or predicate cannot occupy that position in an RDF statement.',
          )
        } else push('record', r.links, terms)
      }
    }
    for (const i of r.terms) {
      const [, p, o] = rows[i]
      const kind = t[p][1] === rdf + 'reifies' ? 'triple' : 'mention'
      if (t[o][0] === 't') push(kind, [i], parts(t[o][1]))
      else push(kind, [i], undefined, 'This rdf:reifies link has no triple term to inspect.')
    }
  }
  // A hundred thousand reports of one triple share one list of matches.
  // Never expand the report × assertion relation into a second dataset.
  const values = new Map<number, number>()
  function ref(i: number) {
    if (!values.has(i)) values.set(i, names.get(identity(t[i])) ?? -1)
    return values.get(i)!
  }
  if (lookup.size)
    for (const i of visible) {
      const [s, p, o, g] = rows[i]
      if (ref(p) < 0 || ref(s) < 0 || ref(o) < 0) continue
      const match = lookup.get([ref(s), ref(p), ref(o)].join(':'))
      if (!match) continue
      match.rows.push(i)
      match.graphs.add(g)
      byAssertion.set(i, match.reports)
    }
  for (const { reports, graphs } of lookup.values()) {
    for (const id of reports) {
      const report = claims[id]
      report.status = graphs.has(report.graph) ? 'here' : graphs.size ? 'elsewhere' : 'unseen'
      counts[report.status]++
    }
  }
  return { claims, bySubject, byRow, byAssertion, counts }
}

/** A concrete test a reader can inspect before running it. Blank node
 * labels cannot be used to identify those nodes in another query. */
export function assertionQuery(report: Claim, data: Dataset): string | undefined {
  const g = data.graphs[report.graph][1],
    triple = report.statement
  if (!triple || triple.some(hasBlank) || g.startsWith('_:')) return
  const body = triple.map(nt).join(' ') + ' .'
  return 'ASK WHERE {\n  ' + (g ? 'GRAPH <' + g + '> { ' + body + ' }' : body) + '\n}'
}

export function citations(report: Claim) {
  return Array.from(new Set([...report.description, ...report.sources, ...report.matches]))
}

/** Only a source term that is itself a matching graph name qualifies.
 * The statement index already enforces the reader's current selection.
 * Do this for one open report, never for every report in the dataset. */
export function citedGraphs(data: Dataset, report: Claim) {
  const names = new Set<string>()
  for (const j of report.sources) {
    const value = data.terms[data.rows[j][2]]
    if (value[0] === 'i') names.add(value[1])
    else if (value[0] === 'b') names.add('_:' + value[1])
  }
  const hits = new Set<number>()
  if (names.size) {
    for (const j of report.matches) {
      const g = data.rows[j][3]
      if (names.has(data.graphs[g][1])) hits.add(g)
    }
  }
  return Array.from(hits)
}
