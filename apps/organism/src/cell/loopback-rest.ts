/**
 * loopback-rest.ts: SPARQL and the graph catalogue over a cell's `/mcp`. It
 * stands apart from gardend-contract.ts so that a page which needs only this
 * does not load the shell's whole contract.
 */
import { restSparqlEnvelope, uxConfigGraphIri } from '@shrubbery/nucleus'
import type { RestClient } from '@shrubbery/nucleus/contract'
import { mcpText, type LoopbackMcpClient } from './loopback-mcp.js'

/** Shape of the gardend sparql_query envelope (the part the shell consumes). */
export interface SparqlQueryEnvelope {
  /** SELECT rows: each cell is a stringified RDF term (e.g. "227"^^xsd:integer). */
  rows?: Array<Record<string, string>>
  /** CONSTRUCT/DESCRIBE may return a serialized body here. */
  data?: string
  /** MISLEADING — counts response-set machinery, not the graph. Do not trust. */
  quadCount?: number
  [k: string]: unknown
}

/** Shape of the gardend rdf_dump envelope. */
export interface RdfDumpEnvelope {
  /** N-Triples body of the source named graph (line count = authoritative). */
  data?: string
  format?: string
  mediaType?: string
  /** MISLEADING — see SparqlQueryEnvelope.quadCount. */
  quadCount?: number
  [k: string]: unknown
}

/** One graph in gardend's hosted-compatible graph catalog projection. */
export interface GraphCatalogEntry {
  readonly graphUri: string
  readonly graphId: string
  readonly title: string
  readonly description: string | null
  readonly status: string
  /** ISO 8601 UTC. */
  readonly createdAt: string
  readonly updatedAt: string
  readonly tripleCount: number | null
  readonly lastQueryAt: string | null
  readonly lastUpdateAt: string | null
  readonly role: string
  readonly ownerUserId: string
  readonly grantedAt?: string
  readonly [k: string]: unknown
}

/** Exact structured-content shape returned by gardend's `list_graphs` MCP tool. */
export interface GraphCatalogEnvelope {
  readonly graphs: readonly GraphCatalogEntry[]
  readonly count: number
}

function parseGraphCatalog(body: string): GraphCatalogEnvelope {
  const parsed = JSON.parse(body) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LoopbackRestClient.graphs(): list_graphs returned a non-object catalog')
  }
  const catalog = parsed as Record<string, unknown>
  if (!Array.isArray(catalog.graphs) || typeof catalog.count !== 'number') {
    throw new Error('LoopbackRestClient.graphs(): list_graphs returned a malformed { graphs, count } catalog')
  }
  if (catalog.count !== catalog.graphs.length) {
    throw new Error(
      `LoopbackRestClient.graphs(): list_graphs count ${catalog.count} does not match ${catalog.graphs.length} graph entries`,
    )
  }
  return parsed as GraphCatalogEnvelope
}

/**
 * Exported (not just used internally by `createGardendContract`) so a
 * narrower caller that only needs SPARQL read/write — e.g. the layout-as-data
 * workbench's `sparql.bindings-table` face, which needs a real `RestClient`
 * but none of `GardendContract`'s auth/UI/wire-writer concerns — can build
 * one directly over the SAME `LoopbackMcpClient` transport, rather than
 * standing up the whole contract or hand-rolling a second REST client.
 */
export class LoopbackRestClient implements RestClient {
  constructor(private readonly mcp: LoopbackMcpClient) {}

  async graphs(): Promise<GraphCatalogEnvelope> {
    // gardend projects its local GraphRecords into catalog entries (camelCase keys, ISO times). The MCP form wraps them in
    // `{ graphs, count }`; preserve that contract rather than inventing a shell
    // shape or reaching around the cell into its profile directory.
    const result = await this.mcp.toolsCall('list_graphs', {})
    return parseGraphCatalog(mcpText(result))
  }

  /** POST /graphs/query equivalent → sparql_query tools/call. Returns the parsed envelope. */
  async query(graphId: string, sparql: string): Promise<SparqlQueryEnvelope> {
    const result = await this.mcp.toolsCall('sparql_query', { graphId, query: sparql })
    return restSparqlEnvelope(JSON.parse(mcpText(result))) as SparqlQueryEnvelope
  }

  async update(graphId: string, sparql: string): Promise<void> {
    await this.mcp.toolsCall('sparql_update', { graphId, update: sparql })
  }

  documentUpdate(
    graphId: string,
    documentId: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<Uint8Array> {
    return this.mcp.documentUpdate(graphId, documentId, options)
  }

  documentSnapshot(
    graphId: string,
    documentId: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<{ readonly update: Uint8Array; readonly incarnation: string | null }> {
    return this.mcp.documentSnapshot(graphId, documentId, options)
  }

  // ── extra read primitive the session-store uses to dump the :ux:config graph ──
  // (Not on the RestClient interface — exposed on the concrete for the store.)
  async dumpUxConfig(graphId: string): Promise<RdfDumpEnvelope> {
    let result: Awaited<ReturnType<LoopbackMcpClient['toolsCall']>>
    try {
      result = await this.mcp.toolsCall('rdf_dump', {
        graphId,
        format: 'application/n-triples',
        sourceGraphIri: uxConfigGraphIri(graphId),
      })
    } catch (error) {
      // A public Sophia's visitor reads no RDF dump (gardend public mode): the workspace opens with the built-in
      // layout, as a graph without one does.
      if (error instanceof Error && /not open to visitors/.test(error.message)) return { data: '' }
      throw error
    }
    return JSON.parse(mcpText(result)) as RdfDumpEnvelope
  }
}
