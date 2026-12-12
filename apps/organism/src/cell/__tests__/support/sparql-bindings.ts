/**
 * Fixtures author SELECT rows tersely, as N-Triples term strings (`<iri>`, `"lex"`, `"1"^^<dt>`). A `sparql_query` tool answer is
 * W3C SPARQL JSON since the 2026-12-11 result envelope (`results.bindings` of `{type, value, datatype?}`): this turns one into
 * the other, so a test can feed the readers the shape the cell now sends.
 */
export type NtRow = Record<string, string | Record<string, unknown> | undefined>

export function ntBinding(term: string | Record<string, unknown>): Record<string, unknown> {
  if (typeof term !== 'string') return term
  if (term.startsWith('<') && term.endsWith('>')) return { type: 'uri', value: term.slice(1, -1) }
  if (term.startsWith('_:')) return { type: 'bnode', value: term.slice(2) }
  if (!term.startsWith('"')) return { type: 'literal', value: term }
  const close = term.lastIndexOf('"')
  const rest = term.slice(close + 1)
  const value = JSON.parse(term.slice(0, close + 1)) as string
  if (rest.startsWith('^^<')) return { type: 'literal', value, datatype: rest.slice(3, -1) }
  if (rest.startsWith('@')) return { type: 'literal', value, 'xml:lang': rest.slice(1) }
  return { type: 'literal', value }
}

/** The rows as binding objects (what the readers take from `results.bindings`). */
export function ntRows(rows: readonly NtRow[]): Record<string, Record<string, unknown>>[] {
  return rows.map(row => Object.fromEntries(Object.entries(row).filter((entry): entry is [string, string | Record<string, unknown>] => entry[1] !== undefined).map(([name, term]) => [name, ntBinding(term)])))
}

/** A whole SELECT answer. */
export function solutions(rows: readonly NtRow[]): Record<string, unknown> {
  const vars = [...new Set(rows.flatMap(row => Object.keys(row)))]
  return { resultType: 'solutions', head: { vars }, results: { bindings: ntRows(rows) } }
}
