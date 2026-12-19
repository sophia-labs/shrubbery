/** Read-only, workspace-bound SPARQL. Never select the owner from an RDF term or from a saved view. */
export interface Caller {
  callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown>
}
export interface Term {
  type: 'uri' | 'literal' | 'bnode'
  value: string
  datatype?: string
  'xml:lang'?: string
}
type Binding = Record<string, Term>
export interface Results {
  head: { vars: string[] }
  results: { bindings: Binding[] }
  boolean?: boolean
  cursor?: string
  warnings: string[]
}
export type Value = [kind: 'i' | 'l' | 'b', value: string, language?: string, datatype?: string]
export type Quad = [subject: number, predicate: number, object: number, graph: number]
export type Layer = [title: string, iri: string, size: number]
export interface Dataset {
  terms: Value[]
  rows: Quad[]
  graphs: Layer[]
  partial?: string
}

// Old loopback cells return serialized RDF terms. New cells use W3C results JSON.
// Preserve language, lexical form and blank-node kind in both cases.
export function bindingTerm(raw: unknown): Term {
  if (typeof raw === 'string') {
    if (raw.startsWith('<') && raw.endsWith('>')) return { type: 'uri', value: raw.slice(1, -1) }
    if (raw.startsWith('_:')) return { type: 'bnode', value: raw.slice(2) }
    const m = /^("(?:[^"\\]|\\.)*")(?:@([a-zA-Z0-9-]+)|\^\^<([^>]+)>)?$/s.exec(raw)
    if (m)
      return {
        type: 'literal',
        value: JSON.parse(m[1]),
        ...(m[2] ? { 'xml:lang': m[2] } : {}),
        ...(m[3] ? { datatype: m[3] } : {}),
      }
  }
  if (raw && typeof raw === 'object' && 'type' in raw && 'value' in raw && typeof raw.value === 'string') {
    if (raw.type === 'uri' || raw.type === 'bnode' || raw.type === 'literal') return raw as Term
  }
  throw Error('Unsupported RDF term. This view requires RDF 1.1 results.')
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
type Read = ReturnType<typeof readSource>
export function layerQuery(iris: string[]): string {
  if (
    !iris.length ||
    iris.some((iri) => !iri || !/^([a-z][a-z\d+.-]*):/i.test(iri) || /[\s<>"{}|^\\\x60\x00-\x1f]/.test(iri))
  )
    throw Error('Select valid named graph IRIs.')
  return (
    'SELECT ?g ?s ?p ?o WHERE { VALUES ?g { ' +
    iris.map((g) => '<' + g + '>').join(' ') +
    ' } GRAPH ?g { ?s ?p ?o } }'
  )
}
export async function catalog(read: Read, signal: AbortSignal) {
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    signal.throwIfAborted()
    const page = await read(catalogQuery, 1000, cursor)
    for (const { g } of page.results.bindings) {
      if (g?.type !== 'uri') throw Error('A graph has no addressable IRI.')
      seen.add(g.value)
    }
    if (page.cursor && page.cursor === cursor) throw Error('The graph catalogue stopped advancing.')
    if (!page.cursor && page.warnings.some((w) => /truncat/i.test(w)))
      throw Error('The server truncated the catalogue.')
    cursor = page.cursor
  } while (cursor)
  return [...seen].sort()
}
export function isProjection(iri: string) {
  return /:projection:|:ledger:|:ux:|^urn:mnemosyne:local:profile:/.test(iri)
}
export function layerName(iri: string) {
  const name = iri.split(/[:/#]/).filter(Boolean).slice(-2).join(' · ')
  return name || iri
}
export async function loadLayers(
  read: Read,
  iris: string[],
  signal: AbortSignal,
  progress: (n: number) => void,
  limit = 100000,
): Promise<Dataset> {
  const query = layerQuery(iris)
  const terms: Value[] = [],
    rows: Quad[] = [],
    graphs: Layer[] = iris.map((g) => [layerName(g), g, 0])
  const ids = new Map<string, number>()
  const graphIndex = new Map(iris.map((g, i) => [g, i]))
  let characters = 0
  function intern(term: Term) {
    const value: Value =
      term.type === 'literal'
        ? ['l', term.value, term['xml:lang'] ?? '', term.datatype ?? '']
        : [term.type === 'uri' ? 'i' : 'b', term.value]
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
  let cursor: string | undefined
  do {
    signal.throwIfAborted()
    const page = await read(query, Math.min(2500, limit - rows.length), cursor)
    signal.throwIfAborted()
    for (const { g, s, p, o } of page.results.bindings) {
      const gi = graphIndex.get(g?.value)
      if (gi === undefined || !s || !p || !o || p.type !== 'uri' || s.type === 'literal')
        throw Error('The graph returned an invalid statement.')
      rows.push([intern(s), intern(p), intern(o), gi])
      graphs[gi][2]++
    }
    progress(rows.length)
    if (page.cursor && (page.cursor === cursor || !page.results.bindings.length))
      throw Error('The result stopped advancing. Try a smaller selection.')
    cursor = page.cursor
    if (
      (cursor && (rows.length >= limit || characters > 24000000)) ||
      (!cursor && page.warnings.some((w) => /truncat/i.test(w)))
    ) {
      return {
        terms,
        rows,
        graphs,
        partial: 'Partial snapshot. Select fewer graphs for complete results or query the live workspace.',
      }
    }
  } while (cursor)
  return { terms, rows, graphs }
}
