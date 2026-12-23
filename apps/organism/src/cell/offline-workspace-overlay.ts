/**
 * Read-your-writes projection for source intents that have not yet appeared
 * in a pulled authority epoch.
 *
 * The durable outbox remains the source of truth. This module replays its
 * mediated workspace commands over a clone of the mirrored workspace Y.Doc,
 * then replaces only the affected RDF subjects in the disposable local
 * Oxigraph store. A later source pull retires the whole store and therefore
 * cannot retain optimistic state past its authority epoch.
 */

import { Store, literal, namedNode, quad } from 'oxigraph'
import * as Y from 'yjs'
import type {
  SourceBundle,
  SourceOutboxRecord,
} from '@shrubbery/source'
import { workspaceProjectionGraphIri } from '@shrubbery/runtime'
import { replayWorkspaceIntents, text, workspaceEntitiesOf, type Entity, type EntityKind } from './workspace-entities.js'

export interface OfflineWorkspaceOverlay {
  readonly documents: ReadonlyMap<string, Entity>
  readonly folders: ReadonlyMap<string, Entity>
  readonly artifacts: ReadonlyMap<string, Entity>
  readonly wires: ReadonlyMap<string, Entity>
  readonly touched: Readonly<Record<EntityKind, ReadonlySet<string>>>
  readonly key: string
}

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'
const DOC = 'http://mnemosyne.dev/doc#'
const DCTERMS = 'http://purl.org/dc/terms/'
const NFO = 'http://www.semanticdesktop.org/ontologies/2007/03/22/nfo#'
const NIE = 'http://www.semanticdesktop.org/ontologies/2007/01/19/nie#'
const WIRE = 'http://mnemosyne.ai/vocab#'

function decodeBase64(value: string): Uint8Array {
  const binary = globalThis.atob(value)
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

function visibleOutbox(bundle: SourceBundle, outbox: readonly SourceOutboxRecord[]): SourceOutboxRecord[] {
  const witnessed = new Set(bundle.receipts.map(receipt => receipt.operationId))
  return [...outbox]
    .filter(item => !witnessed.has(item.operation.operationId))
    .filter(item => item.status === 'pending' || item.status === 'accepted' || item.status === 'applied')
    .sort((left, right) => left.createdAt - right.createdAt || left.key.localeCompare(right.key))
}

function replayKey(replay: readonly SourceOutboxRecord[]): string {
  return replay.map(item => `${item.operation.operationId}:${item.status}:${item.updatedAt}`).join('|')
}

/** The same optimistic read identity as the query engine, without replaying a Y.Doc. */
export function offlineWorkspaceOverlayKey(bundle: SourceBundle, outbox: readonly SourceOutboxRecord[]): string {
  return replayKey(visibleOutbox(bundle, outbox))
}

export function offlineWorkspaceOverlay(
  bundle: SourceBundle,
  outbox: readonly SourceOutboxRecord[],
): OfflineWorkspaceOverlay {
  const ydoc = new Y.Doc()
  // gardend's source_pull carries a never-written workspace (a graph just created) as zero
  // bytes, not as Yjs's own two-byte empty update; zero bytes are an empty workspace, and
  // applying them throws lib0's "Unexpected end of array" (Files then failed on a new graph).
  const workspaceUpdate = decodeBase64(bundle.workspace.updateBase64)
  if (workspaceUpdate.byteLength > 0) Y.applyUpdate(ydoc, workspaceUpdate)
  const state = workspaceEntitiesOf(ydoc)
  const replay = visibleOutbox(bundle, outbox)
  const touched = replayWorkspaceIntents(state, replay)
  return { ...state, touched, key: replayKey(replay) }
}

function documentIri(id: string): string {
  return id.startsWith('urn:mnemosyne:')
    ? id
    : `urn:mnemosyne:local:document:${id}`
}

function entityIri(graphId: string, kind: 'folder' | 'artifact' | 'wire', id: string): string {
  return id.startsWith('urn:mnemosyne:')
    ? id
    : `urn:mnemosyne:local:graph:${graphId}:${kind}:${id}`
}

function blockIri(documentId: string, blockId: string): string {
  return blockId.startsWith('urn:mnemosyne:') && blockId.includes('#block-')
    ? blockId
    : `${documentIri(documentId)}#block-${blockId}`
}

function addText(
  store: Store,
  subject: string,
  predicate: string,
  value: unknown,
  graph: ReturnType<typeof namedNode>,
): void {
  if (typeof value === 'string') store.add(quad(namedNode(subject), namedNode(predicate), literal(value), graph))
  else if (typeof value === 'number' && Number.isFinite(value)) {
    store.add(quad(namedNode(subject), namedNode(predicate), literal(String(value)), graph))
  } else if (typeof value === 'boolean') {
    store.add(quad(namedNode(subject), namedNode(predicate), literal(String(value)), graph))
  }
}

function addNode(
  store: Store,
  subject: string,
  predicate: string,
  value: string,
  graph: ReturnType<typeof namedNode>,
): void {
  store.add(quad(namedNode(subject), namedNode(predicate), namedNode(value), graph))
}

function clearSubject(store: Store, graph: ReturnType<typeof namedNode>, subject: string): void {
  for (const existing of [...store.match(namedNode(subject), null, null, graph)]) store.delete(existing)
}

function clearPredicates(
  store: Store,
  graph: ReturnType<typeof namedNode>,
  subject: string,
  predicates: readonly string[],
): void {
  for (const predicate of predicates) {
    for (const existing of [...store.match(namedNode(subject), namedNode(predicate), null, graph)]) {
      store.delete(existing)
    }
  }
}

export function applyOfflineWorkspaceOverlay(
  store: Store,
  graphId: string,
  overlay: OfflineWorkspaceOverlay,
): void {
  const graph = namedNode(workspaceProjectionGraphIri(graphId))
  const documentPredicates = [
    RDF_TYPE,
    `${DCTERMS}title`,
    `${DOC}title`,
    `${NFO}belongsToContainer`,
    `${DOC}order`,
    `${DOC}section`,
    `${DOC}readOnly`,
    `${DOC}createdAt`,
    `${DOC}updatedAt`,
    `${DOC}sourceStorageKey`,
    `${DOC}sourceOriginalFilename`,
    `${DOC}sourceMimeType`,
    `${DOC}sourceContentSize`,
    `${DOC}sourceFileType`,
  ]
  for (const id of overlay.touched.documents) {
    const subject = documentIri(id)
    clearPredicates(store, graph, subject, documentPredicates)
    const value = overlay.documents.get(id)
    if (!value) continue
    addNode(store, subject, RDF_TYPE, `${DOC}TipTapDocument`, graph)
    addText(store, subject, `${DCTERMS}title`, text(value.title) ?? 'Untitled', graph)
    const parentId = text(value.parentId)
    if (parentId) addNode(store, subject, `${NFO}belongsToContainer`, entityIri(graphId, 'folder', parentId), graph)
    addText(store, subject, `${DOC}order`, value.order ?? 0, graph)
    addText(store, subject, `${DOC}section`, 'documents', graph)
    addText(store, subject, `${DOC}readOnly`, value.readOnly === true, graph)
    addText(store, subject, `${DOC}createdAt`, value.createdAt, graph)
    addText(store, subject, `${DOC}updatedAt`, value.updatedAt, graph)
    for (const [field, predicate] of [
      ['sf_storageKey', `${DOC}sourceStorageKey`],
      ['sf_originalFilename', `${DOC}sourceOriginalFilename`],
      ['sf_mimeType', `${DOC}sourceMimeType`],
      ['sf_sizeBytes', `${DOC}sourceContentSize`],
      ['sf_fileType', `${DOC}sourceFileType`],
    ] as const) addText(store, subject, predicate, value[field], graph)
  }
  for (const id of overlay.touched.folders) {
    const subject = entityIri(graphId, 'folder', id)
    clearSubject(store, graph, subject)
    const value = overlay.folders.get(id)
    if (!value) continue
    addNode(store, subject, RDF_TYPE, `${DOC}Folder`, graph)
    addText(store, subject, `${NFO}fileName`, text(value.name) ?? 'Untitled Folder', graph)
    const parentId = text(value.parentId)
    if (parentId) addNode(store, subject, `${NFO}belongsToContainer`, entityIri(graphId, 'folder', parentId), graph)
    addText(store, subject, `${DOC}order`, value.order ?? 0, graph)
    addText(store, subject, `${DOC}section`, value.section === 'artifacts' ? 'artifacts' : 'documents', graph)
  }
  for (const id of overlay.touched.artifacts) {
    const subject = entityIri(graphId, 'artifact', id)
    clearSubject(store, graph, subject)
    const value = overlay.artifacts.get(id)
    if (!value) continue
    addNode(store, subject, RDF_TYPE, `${DOC}Artifact`, graph)
    addText(store, subject, `${NFO}fileName`, text(value.name) ?? text(value.label) ?? id, graph)
    const parentId = text(value.parentId)
    if (parentId) addNode(store, subject, `${NFO}belongsToContainer`, entityIri(graphId, 'folder', parentId), graph)
    addText(store, subject, `${DOC}order`, value.order ?? 0, graph)
    addText(store, subject, `${NIE}mimeType`, value.mimeType ?? 'application/octet-stream', graph)
    addText(store, subject, `${DOC}status`, value.status ?? 'ready', graph)
    addText(store, subject, `${DOC}fileType`, value.fileType, graph)
    const ingested = text(value.ingestedDocId)
    if (ingested) addNode(store, subject, `${DOC}ingestedDocId`, documentIri(ingested), graph)
  }
  for (const id of overlay.touched.wires) {
    const subject = entityIri(graphId, 'wire', id)
    clearSubject(store, graph, subject)
    const value = overlay.wires.get(id)
    if (!value) continue
    const sourceDocumentId = text(value.sourceDocumentId)
    const targetDocumentId = text(value.targetDocumentId)
    if (!sourceDocumentId || !targetDocumentId) continue
    addNode(store, subject, RDF_TYPE, `${WIRE}Wire`, graph)
    addNode(store, subject, `${WIRE}sourceDocument`, documentIri(sourceDocumentId), graph)
    addNode(store, subject, `${WIRE}targetDocument`, documentIri(targetDocumentId), graph)
    const sourceBlockId = text(value.sourceBlockId)
    const targetBlockId = text(value.targetBlockId)
    if (sourceBlockId) addNode(store, subject, `${WIRE}sourceBlock`, blockIri(sourceDocumentId, sourceBlockId), graph)
    if (targetBlockId) addNode(store, subject, `${WIRE}targetBlock`, blockIri(targetDocumentId, targetBlockId), graph)
    addText(store, subject, `${WIRE}targetGraph`, text(value.targetGraphId) ?? graphId, graph)
    const predicate = text(value.predicate) ?? 'isWiredTo'
    addNode(
      store,
      subject,
      `${WIRE}predicate`,
      /^(?:https?:|urn:)/.test(predicate) ? predicate : `${WIRE}${predicate}`,
      graph,
    )
    addText(store, subject, `${WIRE}bidirectional`, value.bidirectional === true, graph)
    for (const field of ['sourceTitle', 'sourceSnippet', 'targetTitle', 'targetSnippet'] as const) {
      addText(store, subject, `${WIRE}${field}`, value[field], graph)
    }
    addText(store, subject, `${DOC}createdAt`, value.createdAt, graph)
  }
}
