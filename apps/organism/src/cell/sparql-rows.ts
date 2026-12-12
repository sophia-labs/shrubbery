/**
 * The one reader of a `sparql_query` answer in the shell. Since the 2026-12-11 result envelope the tool answers W3C
 * SPARQL 1.1 JSON (`results.bindings`, typed terms); the REST routes still answer N-Triples term strings and do NOT
 * go through here. The conversion itself lives in @shrubbery/source (`rowsFromSelectResult`).
 */
import { rowsFromSelectResult } from '@shrubbery/source'
import type { SourceTerm } from '@shrubbery/nucleus'

export type SparqlRow = Readonly<Record<string, SourceTerm>>

/** The SELECT solutions of a tool answer, typed; none (not a SELECT answer) reads as no rows. */
export function selectRows(result: unknown): SparqlRow[] {
  return rowsFromSelectResult(result) ?? []
}

/** A term's lexical form or IRI, or null for an unbound variable. */
export function termString(term: SourceTerm | undefined): string | null {
  return term === undefined ? null : term.value
}
