/**
 * document-access.ts: may this person change this document, asked of the engine.
 * The shell knows the person's role from the catalogue it has already loaded; a
 * leaf alone on a page has none.
 */
import type { RestClient } from '@shrubbery/nucleus'
import { documentSubject, workspaceProjectionGraphIri } from '@shrubbery/runtime/editor-services/sparql-terms'
import type { LoopbackRestClient } from './loopback-rest.js'

/** The document itself is kept from changes, whoever is asking. */
export async function documentIsReadOnly(rest: Pick<RestClient, 'query'>, graphId: string, documentId: string): Promise<boolean> {
  const { rows } = await rest.query(graphId, [
    'PREFIX doc: <http://mnemosyne.dev/doc#>',
    `SELECT ?readOnly WHERE { GRAPH <${workspaceProjectionGraphIri(graphId)}> {`,
    `  <${documentSubject(encodeURI(documentId))}> doc:readOnly ?readOnly`,
    '} }',
  ].join('\n')) as { readonly rows?: readonly Readonly<Record<string, string | undefined>>[] | null }
  return (rows ?? []).some((row) => /^"?(true|1)\b/.test(row.readOnly ?? ''))
}

/** This person may write in the graph. What is kept from changes in it, a document's text above all, is another matter. */
export async function graphCanBeChanged(rest: Pick<LoopbackRestClient, 'graphs'>, graphId: string): Promise<boolean> {
  const { graphs } = await rest.graphs()
  return graphs.find((graph) => graph.graphId === graphId)?.role !== 'viewer'
}

export async function documentCanBeChanged(
  rest: Pick<LoopbackRestClient, 'graphs' | 'query'>,
  graphId: string,
  documentId: string,
): Promise<boolean> {
  const [writes, readOnly] = await Promise.all([graphCanBeChanged(rest, graphId), documentIsReadOnly(rest, graphId, documentId)])
  return writes && !readOnly
}
