import type { SelectResult, SourceTerm, TripleSource } from '@shrubbery/nucleus'
import { rowsFromSelectResult } from '@shrubbery/source'

/** What Koch reads through: SELECT queries over one graph, and where they go. */
export type KochSource = Pick<TripleSource, 'select' | 'description'>

/** A source over a caller of the engine's own tools: what the shell hands a page or a face. Every page of an answer is read. */
export function kochSource(
  caller: { callTool(name: string, args: Record<string, unknown>): Promise<unknown> },
  graphId: string,
): KochSource {
  return {
    description: { kind: 'gardend-local', liveness: 'poll', sparql: true },
    async select(query): Promise<SelectResult> {
      const rows: Record<string, SourceTerm>[] = []
      let cursor: string | undefined
      do {
        const answer = await caller.callTool('sparql_query', { graphId, query, ...(cursor ? { cursor } : {}) })
        const page = rowsFromSelectResult(answer)
        if (!page) throw new Error('The workspace did not answer the query.')
        rows.push(...page)
        const next = (answer as { nextCursor?: unknown }).nextCursor
        if (next && next === cursor) throw new Error('The answer stopped advancing.')
        cursor = typeof next === 'string' && next ? next : undefined
      } while (cursor)
      return { rows, readAt: Date.now() }
    },
  }
}
