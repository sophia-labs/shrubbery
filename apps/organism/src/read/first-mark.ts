/**
 * first-mark.ts: a file that somebody writes on becomes a document, once. Reading it changes nothing.
 *
 * The document's id comes from the file's id, so a second mark, a second window and a second device all name the same
 * document; the engine keeps the blocks of a document that is written again with the same words, and the comments on
 * them. The file is read here, in the browser, as an upload is: an engine without a parser service cannot do it.
 */
import { GardendDocumentTransferService } from '../cell/document-transfer.js'
import type { FileViewerKind } from '../cell/files-viewers/registry.js'
import { loadSidebarRows } from '../cell/sidebar-documents.js'
import type { GraphDoor } from './engine.js'

/** What the engine says of a document by this id. */
async function state(door: GraphDoor, graphId: string, documentId: string): Promise<'there' | 'deleted' | 'none'> {
  try {
    await door.call(graphId, 'read_document', { documentId, maxChars: 1000 })
    return 'there'
  } catch (error) {
    const said = error instanceof Error ? error.message : ''
    if (/tombstoned|was deleted/i.test(said)) return 'deleted'
    if (/not found/i.test(said)) return 'none'
    throw error
  }
}

/** One at a time in this browser, whatever window asks. */
function alone<T>(name: string, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks
  return locks ? locks.request(name, work) as Promise<T> : work()
}

export function documentOfFile(
  door: GraphDoor,
  graphId: string,
  artifactId: string,
  file: File,
  userId: string,
  /** A file of words, and which kind. */
  kind: FileViewerKind | null = null,
): Promise<string> {
  return alone(`mn-read:first-mark:${door.base(graphId)}:${graphId}:${artifactId}`, async () => {
    const { artifacts } = await loadSidebarRows(door, graphId)
    const artifact = artifacts.find(({ id }) => id === artifactId)
    const own = `from-${artifactId}`
    const linked = artifact?.ingestedDocumentId ?? null
    if (linked && await state(door, graphId, linked) === 'there') return linked
    const before = await state(door, graphId, own)
    // A document that was thrown away stays there until its owner takes it back. This mark begins another.
    const documentId = before === 'deleted' ? `${own}-${Date.now().toString(36)}` : own
    const transfer = new GardendDocumentTransferService({
      auth: { token: () => door.headers().Authorization?.replace(/^Bearer /, '') ?? null, userId: () => userId },
      runtime: { graphBaseUrl: () => door.base(graphId), mode: () => 'hosted' },
    } as unknown as ConstructorParameters<typeof GardendDocumentTransferService>[0])
    const words = kind && (await import('./file-book.js')).fileDocument(kind, new Uint8Array(await file.arrayBuffer()))
    return (await transfer.documentOfStoredFile(graphId, { artifactId, documentId, file, parentId: artifact?.parentId ?? null, ...(words ? { words, fileType: kind.id } : {}) })).documentId
  })
}
