import { asValue, bindingTerm, scopedValue, type Term, type Value } from './rdf-terms.js'
export { bindingTerm, type Term, type Value } from './rdf-terms.js'

/** Read-only, workspace-bound SPARQL. Never select the owner from an RDF term or from a saved view. */
export interface Caller {
  callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown>
}
type Binding = Record<string, Term>
export interface Results {
  head: { vars: string[] }
  results: { bindings: Binding[] }
  boolean?: boolean
  cursor?: string
  warnings: string[]
}
export type Quad = [subject: number, predicate: number, object: number, graph: number]
export type Layer = [title: string, iri: string, size: number]
export interface Dataset {
  terms: Value[]
  rows: Quad[]
  graphs: Layer[]
  partial?: string
  /** Stable file identity for generated IRIs. Computed in the local worker. */
  localKey?: string
  /** null defers the check to an explicit action. A partial check is never presented as complete. */
  indexForms?: import('./index-forms.js').IndexForms | null
  comparison?: import('./files.js').FilePair
  claimStudy?: { title: string; text: string; compare: string; references: import('./notebook.js').Reference[] }
  study?: { title: string; references: import('./notebook.js').Reference[] }
  correspondence?: { start: number; end: number; references: import('./notebook.js').Reference[] }
  collection?: import('./collection.js').Collection
}

export function results(raw: unknown): Results {
  if (!raw || typeof raw !== 'object') throw Error('No query response from the graph.')
  const data = raw as {
    results?: { bindings?: unknown[] }
    head?: { vars?: string[] }
    variables?: string[]
    rows?: unknown[]
    boolean?: boolean
    next?: string
    nextCursor?: string
    warnings?: unknown[]
    resultType?: string
  }
  if (data.resultType === 'graph') throw Error('Use SELECT or ASK to inspect results here.')
  const bindings = data.results?.bindings ?? data.rows
  if (!Array.isArray(bindings) && typeof data.boolean !== 'boolean')
    throw Error('Expected a SELECT or ASK response.')
  const rows = (bindings ?? []).map((b) =>
    Object.fromEntries(Object.entries(b as Record<string, unknown>).map(([key, val]) => [key, bindingTerm(val)])),
  )
  return {
    head: { vars: data.head?.vars ?? data.variables ?? Object.keys(rows[0] ?? {}) },
    results: { bindings: rows },
    ...(typeof data.boolean === 'boolean' ? { boolean: data.boolean } : {}),
    cursor: data.nextCursor ?? data.next,
    warnings: (data.warnings ?? []).map(String),
  }
}
export const catalogQuery = 'SELECT DISTINCT ?g WHERE { GRAPH ?g {} }'
export function readSource(caller: Caller, graphId: string) {
  if (!graphId) throw Error('Choose a workspace in Garden first.')
  return async (query: string, maxRows = 100, cursor?: string): Promise<Results> => {
    const raw = await caller.callTool('sparql_query', {
      graphId,
      query,
      maxRows,
      timeoutMs: 15000,
      ...(cursor ? { cursor } : {}),
    })
    return results(raw)
  }
}
export type Read = ReturnType<typeof readSource>
export function iriSet(iris: string[]): string {
  if (
    !iris.length ||
    iris.some((iri) => !iri || !/^([a-z][a-z\d+.-]*):/i.test(iri) || /[\s<>"{}|^\\\x60\x00-\x1f]/.test(iri))
  )
    throw Error('Select valid named graph IRIs.')
  return iris.map((g) => '<' + g + '>').join(' ')
}
export function layerQuery(iris: string[]): string {
  return 'SELECT ?g ?s ?p ?o WHERE { VALUES ?g { ' + iriSet(iris) + ' } GRAPH ?g { ?s ?p ?o } }'
}
export async function catalog(read: Read, signal: AbortSignal) {
  const seen = new Set<string>()
  let blank = 0
  let cursor: string | undefined
  do {
    signal.throwIfAborted()
    const page = await read(catalogQuery, 1000, cursor)
    for (const { g } of page.results.bindings) {
      if (g?.type === 'bnode') {
        // The response's label is not an address for another query.
        blank++
        continue
      }
      if (g?.type !== 'uri') throw Error('Invalid graph name in the catalogue.')
      seen.add(g.value)
    }
    if (page.cursor && page.cursor === cursor) throw Error('The graph catalogue stopped advancing.')
    if (!page.cursor && page.warnings.some((w) => /truncat/i.test(w)))
      throw Error('The server truncated the catalogue.')
    cursor = page.cursor
  } while (cursor)
  return { names: [...seen].sort(), blank }
}
export function isProjection(iri: string) {
  return /:projection:|:ledger:|:ux:|^urn:mnemosyne:local:profile:/.test(iri)
}
export function layerName(iri: string) {
  const name = iri.split(/[:/#]/).filter(Boolean).slice(-2).join(' · ')
  return name || iri
}
/** One explicit read for the selected names. A missed row is zero
 * matches only after the final successful page. Use neither a sampling
 * LIMIT nor a union default graph. An empty name can disappear between
 * the catalogue and this read, so zero never proves graph existence. */
export async function countGraphs(read: Read, names: string[], signal: AbortSignal) {
  const selected = new Set(names)
  if (!selected.size) return []
  const query = 'SELECT ?g (COUNT(*) AS ?n) WHERE { VALUES ?g { ' +
    iriSet([...selected]) + ' } GRAPH ?g { ?s ?p ?o } } GROUP BY ?g ORDER BY DESC(?n) ?g'
  const counts = new Map<string, number>()
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    signal.throwIfAborted()
    const page = await read(query, 1000, cursor)
    signal.throwIfAborted()
    if (page.boolean != null || !page.head.vars.includes('g') || !page.head.vars.includes('n'))
      throw Error('Expected statement counts by graph.')
    for (const { g, n } of page.results.bindings) {
      if (g?.type !== 'uri' || !selected.has(g.value) || counts.has(g.value) ||
          n?.type !== 'literal' || !/^\d+$/.test(n.value) || !Number.isSafeInteger(Number(n.value)))
        throw Error('The counts do not match this selection. Refresh the graph list.')
      counts.set(g.value, Number(n.value))
    }
    cursor = page.cursor
    if (cursor) {
      if (seen.has(cursor) || !page.results.bindings.length)
        throw Error('The graph counts stopped advancing. Try a smaller selection.')
      seen.add(cursor)
    } else if (page.warnings.some((v) => /truncat/i.test(v))) {
      throw Error('The server returned incomplete counts. Try a smaller selection.')
    }
  } while (cursor)
  return [...selected]
    .map((iri) => ({ iri, count: counts.get(iri) ?? 0 }))
    .sort((a, b) => b.count - a.count || (a.iri < b.iri ? -1 : a.iri > b.iri ? 1 : 0))
}

// GRAPH ?g never enumerates the default graph. Ask for it separately.
// Keep the unnamed graph unnamed, including through a notebook export.
export const defaultTriples = 'SELECT ?s ?p ?o WHERE { ?s ?p ?o }'
export const blankGraphs = 'SELECT ?g ?s ?p ?o WHERE { GRAPH ?g { ?s ?p ?o } FILTER(isBlank(?g)) }'
export async function loadLayers(
  read: Read,
  iris: string[] | 'blank' | 'default',
  signal: AbortSignal,
  progress: (n: number) => void,
  limit = 100000,
): Promise<Dataset> {
  const query = iris === 'default' ? defaultTriples : iris === 'blank' ? blankGraphs : layerQuery(iris)
  const { append, data, size } = collector(Array.isArray(iris) ? iris : [], iris === 'blank', iris === 'default')
  const { terms, rows, graphs } = data
  let pageSize = 10000
  let cursor: string | undefined
  do {
    signal.throwIfAborted()
    // Every cursor page replays a prefix in some cells. Larger pages save that work
    // and reduce round trips. Fall back to smaller pages on transports with tighter size limits.
    let page: Results
    try {
      page = await read(query, Math.min(pageSize, limit - rows.length), cursor)
    } catch (error) {
      signal.throwIfAborted()
      if (
        pageSize <= 2500 ||
        !/too (large|big)|exceeds?.*(bytes|size)|413|payload|row limit|maxRows/i.test(String(error))
      )
        throw error
      pageSize = 2500
      page = await read(query, Math.min(pageSize, limit - rows.length), cursor)
    }
    signal.throwIfAborted()
    append(page.results.bindings)
    progress(rows.length)
    if (page.cursor && (page.cursor === cursor || !page.results.bindings.length))
      throw Error('The result stopped advancing. Try a smaller selection.')
    cursor = page.cursor
    if (
      (cursor && (rows.length >= limit || size() > 24000000)) ||
      (!cursor && page.warnings.some((w) => /truncat/i.test(w)))
    ) {
      return {
        terms,
        rows,
        graphs,
        partial: iris === 'default' ? 'Partial default graph. Query the live workspace to narrow the result.'
          : 'Partial snapshot. Select fewer graphs for complete results or query the live workspace.',
      }
    }
  } while (cursor)
  return { terms, rows, graphs }
}
function collector(iris: string[], blank = false, unnamed = false) {
  const terms: Value[] = [],
    rows: Quad[] = [],
    graphs: Layer[] = iris.map((g) => [layerName(g), g, 0])
  if (unnamed) graphs.push(['Default graph', '', 0])
  const ids = new Map<string, number>()
  const graphIndex = new Map(iris.map((g, i) => [g, i]))
  let characters = 0
  function intern(term: Term) {
    const value = asValue(term)
    const k = JSON.stringify(value)
    let id = ids.get(k)
    if (id === undefined) {
      id = terms.length
      terms.push(value)
      ids.set(k, id)
      characters += k.length
    }
    return id
  }

  function append(bindings: Binding[]) {
    for (const { g, s, p, o } of bindings) {
      if (blank && g?.type === 'bnode' && !graphIndex.has(g.value)) {
        // One paged query. Its opaque node labels stay in this dataset.
        graphIndex.set(g.value, graphs.length)
        graphs.push(['Blank graph name · ' + (graphs.length + 1), '_:' + g.value, 0])
      }
      const gi = unnamed && !g ? 0 : g?.type === (blank ? 'bnode' : 'uri') ? graphIndex.get(g.value) : undefined
      if (gi === undefined || !s || !p || !o || p.type !== 'uri' || (s.type !== 'uri' && s.type !== 'bnode'))
        throw Error('The graph returned an invalid statement.')
      rows.push([intern(s), intern(p), intern(o), gi])
      graphs[gi][2]++
    }
  }
  return { append, data: { terms, rows, graphs }, size: () => characters }
}

function searchValue(phrase: string) {
  const needle = phrase
    .trim()
    .replace(/^<(.+)>$/, '$1')
    .toLowerCase()
  if (!needle || needle.length > 320) throw Error('Enter up to 320 characters to search.')
  return JSON.stringify(needle)
}
export function searchQuery(iris: string[], phrase: string) {
  const value = searchValue(phrase)
  return (
    'SELECT ?g ?s ?p ?o WHERE { VALUES ?g { ' +
    iriSet(iris) +
    ' } GRAPH ?g { ?s ?p ?o . ' +
    'FILTER(isIRI(?s) && ((isLiteral(?o) && CONTAINS(LCASE(STR(?o)), ' +
    value +
    ')) || CONTAINS(LCASE(STR(?s)), ' +
    value +
    '))) } } LIMIT 40'
  )
}

// The preview is intentionally bounded. Never derive whole-dataset counts from the preview.
export async function neighborhood(
  read: Read,
  iris: string[],
  focus: string,
  signal: AbortSignal,
): Promise<Dataset> {
  const scope = iriSet(iris)
  const { append, data } = collector(iris)
  const seen = new Set<string>()
  const expanded = new Set<string>()
  let request = 0
  const skip = new Set([
    'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
    'http://www.w3.org/ns/oa#motivatedBy',
    'http://www.w3.org/ns/prov#wasAttributedTo',
    'http://www.w3.org/ns/oa#hasSource',
  ])
  async function fetchTerms(nodes: string[], both: boolean, limit: number) {
    signal.throwIfAborted()
    for (const id of nodes) expanded.add(id)
    const query = neighborQuery(scope, nodes, both, limit)
    const page = await read(query, limit)
    signal.throwIfAborted()
    const next = new Set<string>()
    // Separate SPARQL queries can reuse a blank-node label for unrelated subjects.
    const prefix = 'q' + ++request + '_'
    function scoped(term: Term) {
      if (term.type === 'triple') return { ...term, value: scopedValue(asValue(term), prefix)[1] }
      return term.type === 'bnode' ? { ...term, value: prefix + term.value } : term
    }
    const fresh = page.results.bindings
      .map((b) => ({ ...b, s: scoped(b.s), o: scoped(b.o) }) as Binding)
      .filter((binding) => {
        const { s, p, o, g } = binding
        const k = JSON.stringify([
          g.value,
          s.type,
          s.value,
          p.value,
          o.type,
          o.value,
          o.datatype,
          o['xml:lang'],
          o['its:dir'],
        ])
        if (seen.has(k)) return false
        seen.add(k)
        if (!skip.has(p.value)) {
          for (const term of [s, o]) if (term.type === 'uri' && !expanded.has(term.value)) next.add(term.value)
        }
        return true
      })
    append(fresh)
    return [...next]
  }
  const near = await fetchTerms([focus], true, 350)
  if (!data.rows.length) throw Error('This resource is no longer in the selection. Try a fresh search.')
  if (near.length) {
    const around = await fetchTerms(near.slice(0, 32), true, 800)
    if (around.length) {
      const further = await fetchTerms(around.slice(0, 64), false, 800)
      // Resolve bodies of nearby Web Annotations without recursively crawling the graph.
      const bodies = new Set(
        data.rows
          .filter((r) => data.terms[r[1]][1] === 'http://www.w3.org/ns/oa#hasBody')
          .map((r) => data.terms[r[2]][1]),
      )
      const wanted = further.filter((id) => bodies.has(id))
      if (wanted.length) await fetchTerms(wanted.slice(0, 24), false, 128)
    }
  }
  return { ...data, partial: 'Local neighborhood only. Counts, routes and comparisons cover this sample.' }
}

// Constants here are important. The store can start at the predicate, subject
// or object index. Joining VALUES against a fully variable triple scans all rows.
export const labelFields = [
  'http://purl.org/dc/terms/title',
  'http://www.w3.org/2000/01/rdf-schema#label',
  'http://www.w3.org/2004/02/skos/core#prefLabel',
  'http://xmlns.com/foaf/0.1/name',
  'https://schema.org/name',
  'http://schema.org/name',
  'http://purl.org/dc/elements/1.1/title',
  'http://www.w3.org/2004/02/skos/core#altLabel',
  'https://schema.org/headline',
  'http://purl.org/dc/terms/identifier',
  'http://purl.org/dc/terms/bibliographicCitation',
]
const titleBranches = labelFields.map((p) => '{ ?s <' + p + '> ?o }').join(' UNION ')

export function titleQuery(graphs: string[], phrase: string) {
  return (
    'SELECT DISTINCT ?s ?o WHERE { VALUES ?g { ' +
    iriSet(graphs) +
    ' } GRAPH ?g { ' +
    titleBranches +
    ' FILTER(isIRI(?s) && isLiteral(?o) && CONTAINS(LCASE(STR(?o)), ' +
    searchValue(phrase) +
    ')) } } LIMIT 40'
  )
}

function neighborQuery(scope: string, nodes: string[], both: boolean, limit: number) {
  const ids = iriSet(nodes)
  const parts = nodes.map((n) => '{ <' + n + '> ?p ?o BIND(<' + n + '> AS ?s) }')
  if (both) parts.push(...nodes.map((n) => '{ ?s ?p <' + n + '> BIND(<' + n + '> AS ?o) }'))
  const fast = parts.join(' UNION ')
  const branches =
    fast.length < 24000
      ? fast
      : '{ VALUES ?s { ' + ids + ' } ?s ?p ?o }' + (both ? ' UNION { VALUES ?o { ' + ids + ' } ?s ?p ?o }' : '')
  return 'SELECT ?g ?s ?p ?o WHERE { VALUES ?g { ' + scope + ' } GRAPH ?g { ' + branches + ' } } LIMIT ' + limit
}

export type Facet = 'types' | 'links'
export function overviewQuery(graphs: string[], kind: Facet) {
  // A hard cap keeps the catalogue useful even on very large workspaces.
  // Restrict graphs inside the subquery so excluded graphs never consume the budget.
  const pattern =
    kind === 'types'
      ? '?s a ?item . FILTER(isIRI(?item))'
      : '?s ?item ?o . FILTER(!isLiteral(?o) && ?item != <http://www.w3.org/1999/02/22-rdf-syntax-ns#type>)'
  return (
    'SELECT ?item (COUNT(DISTINCT ?s) AS ?n) WHERE { { SELECT ?item ?s WHERE { VALUES ?g { ' +
    iriSet(graphs) +
    ' } GRAPH ?g { ' +
    pattern +
    ' FILTER(isIRI(?s)) } } LIMIT 25000 } } GROUP BY ?item ORDER BY DESC(?n) ?item LIMIT 60'
  )
}

// A short, named list is enough for an entry point. For exhaustive work the
// regular statement browser and the query editor remain available.
export function membersQuery(graphs: string[], kind: Facet, value: string) {
  const iri = iriSet([value])
  const pattern = kind === 'types' ? '?s a ' + iri : '?s ' + iri + ' ?item . FILTER(!isLiteral(?item))'
  return (
    'SELECT DISTINCT ?s WHERE { VALUES ?g { ' +
    iriSet(graphs) +
    ' } GRAPH ?g { ' +
    pattern +
    ' FILTER(isIRI(?s)) } } LIMIT 24'
  )
}

export function describeQuery(graphs: string[], ids: string[]) {
  return neighborQuery(iriSet(graphs), ids, false, 900)
}
