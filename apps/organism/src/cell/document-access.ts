/**
 * document-access.ts: may this person change this document, asked of the engine.
 * The shell answers from what it has already loaded (its sidebar, its catalogue);
 * a leaf alone on a page has neither.
 */
import { documentSubject, workspaceProjectionGraphIri } from '@shrubbery/runtime/editor-services/sparql-terms'
import type { LoopbackRestClient } from './gardend-contract.js'

export async function documentCanBeChanged(
  rest: Pick<LoopbackRestClient, 'graphs' | 'query'>,
  graphId: string,
  documentId: string,
): Promise<boolean> {
  const [{ graphs }, { rows }] = await Promise.all([
    rest.graphs(),
    rest.query(graphId, [
      'PREFIX doc: <http://mnemosyne.dev/doc#>',
      `SELECT ?readOnly WHERE { GRAPH <${workspaceProjectionGraphIri(graphId)}> {`,
      `  <${documentSubject(encodeURI(documentId))}> doc:readOnly ?readOnly`,
      '} }',
    ].join('\n')),
  ])
  if (graphs.find((graph) => graph.graphId === graphId)?.role === 'viewer') return false
  return !(rows ?? []).some((row) => /^"?(true|1)\b/.test(row.readOnly ?? ''))
}
