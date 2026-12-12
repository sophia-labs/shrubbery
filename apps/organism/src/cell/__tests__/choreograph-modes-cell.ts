/**
 * A cell-shaped MCP caller over a REAL SPARQL engine (Oxigraph, the same
 * engine gardend embeds). `sparql_query` returns the gardend envelope
 * (W3C SPARQL JSON, since the 2026-12-11 result envelope:
 * `{ resultType, head: { vars }, results: { bindings: [{ var: { type, value } }] } }`), `sparql_update` executes for real, and
 * `tools/list` returns descriptors shaped exactly like gardend's
 * (`_meta["sophia.local.requiredScopes"]`), with scopes copied from
 * garden/parity/local-loopback-surface.json.
 */
import { Store } from 'oxigraph'

export interface CellCall {
  readonly name: string
  readonly args: Readonly<Record<string, unknown>>
}

function tool(name: string, scopes: readonly string[], description = `${name} tool`): Record<string, unknown> {
  return {
    name,
    description,
    inputSchema: { type: 'object' },
    _meta: {
      'sophia.local.requiredScopes': scopes,
      'sophia.local.scopeMode': 'all',
      'sophia.local.requiredScopeMode': 'all',
    },
  }
}

/** A slice of the live gardend catalogue (real names, real scopes). */
export const CELL_TOOLS: readonly Record<string, unknown>[] = [
  tool('list_graphs', ['graphs.read']),
  tool('read_document', ['documents.read']),
  tool('get_workspace', ['documents.read']),
  tool('write_document', ['documents.write.crdt']),
  tool('sparql_query', ['rdf.query']),
  tool('sparql_update', ['rdf.update']),
  tool('rdf_dump', ['rdf.dump']),
  tool('semantic_search', ['search.semantic.read']),
  tool('search_documents', ['search.lexical.read']),
  tool('recall', ['memory.read']),
  tool('remember', ['memory.write']),
  tool('delete', ['documents.delete.crdt', 'workspace.delete.crdt', 'wires.delete', 'graphs.delete']),
  tool('query_graph', ['rdf.query', 'jobs.read']),
]

type Term = { termType: string; value: string; datatype?: { value: string }; language?: string }

/** An Oxigraph term as a W3C SPARQL JSON term. */
function jsonTerm(term: Term): Record<string, string> {
  if (term.termType === 'NamedNode') return { type: 'uri', value: term.value }
  if (term.termType === 'BlankNode') return { type: 'bnode', value: term.value }
  const xsdString = 'http://www.w3.org/2001/XMLSchema#string'
  const langString = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#langString'
  const datatype = term.datatype?.value
  return {
    type: 'literal',
    value: term.value,
    ...(term.language ? { 'xml:lang': term.language } : {}),
    ...(datatype && datatype !== xsdString && datatype !== langString ? { datatype } : {}),
  }
}

export class OxigraphMcpCell {
  readonly store = new Store()
  readonly calls: CellCall[] = []
  /** When set, the next sparql_query answer carries this cell warning. */
  warning: string | null = null

  constructor(private readonly tools: readonly Record<string, unknown>[] = CELL_TOOLS) {}

  async callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown> {
    this.calls.push({ name, args })
    if (name === 'sparql_query') {
      const result = this.store.query(String(args.query))
      if (!Array.isArray(result)) throw new Error('sparql_query: only SELECT is used by the modes surface')
      const solutions = result as Map<string, Term>[]
      const bindings = solutions.map(binding =>
        Object.fromEntries([...binding.entries()].map(([key, term]) => [key, jsonTerm(term)])))
      const vars = [...new Set(solutions.flatMap(binding => [...binding.keys()]))]
      const warning = this.warning
      this.warning = null
      const answer = { resultType: 'solutions', head: { vars }, results: { bindings } }
      return warning ? { ...answer, warnings: [warning] } : answer
    }
    if (name === 'sparql_update') {
      this.store.update(String(args.update))
      return { ok: true }
    }
    throw new Error(`OxigraphMcpCell: tool '${name}' is not served`)
  }

  async toolsList(): Promise<readonly Record<string, unknown>[]> {
    this.calls.push({ name: 'tools/list', args: {} })
    return this.tools
  }

  /** Every triple in one named graph, as sorted N-Triples-ish lines. */
  triples(graphIri: string): string[] {
    return this.store
      .match(null, null, null, null)
      .filter(quad => quad.graph.value === graphIri)
      .map(quad => `${quad.subject.toString()} ${quad.predicate.toString()} ${quad.object.toString()}`)
      .sort()
  }
}
