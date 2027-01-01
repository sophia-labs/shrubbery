/**
 * subjects.ts: what there is to read, and getting hold of one of them: a PDF, a book, or a document of the graph, each
 * as the source the Reader opens.
 */
import type { ReaderSource } from '../cell/reader/mn-reader.js'
import { loadSidebarRows, type SidebarRows } from '../cell/sidebar-documents.js'
import type { GraphDoor, ReadGraph } from './engine.js'

export interface ReadItem {
  readonly graphId: string
  readonly owner: string | null
  readonly documentId: string | null
  readonly artifactId: string | null
  readonly title: string
  readonly kind: 'pdf' | 'epub' | 'document'
  readonly at: number
}

type Original = 'pdf' | 'epub'

function originalKind(...says: readonly (string | null | undefined)[]): Original | null {
  const all = says.filter(Boolean).join(' ').toLowerCase()
  if (/application\/pdf|\.pdf\b|\bpdf\b/.test(all)) return 'pdf'
  return /epub/.test(all) ? 'epub' : null
}

/** What has no text to read: boards, conversations, drawings. */
const NOT_TEXT = new Set(['whiteboard', 'board', 'chat', 'conversation', 'workflow', 'datasheet'])

export function readableItems(graph: Pick<ReadGraph, 'graphId' | 'owner'>, rows: Pick<SidebarRows, 'docs' | 'artifacts'>): ReadItem[] {
  const { graphId, owner } = graph
  const documents = rows.docs.filter(({ documentKind }) => !NOT_TEXT.has(documentKind ?? '')).map((doc): ReadItem => ({
    graphId, owner, documentId: doc.id, artifactId: null, title: doc.label || doc.id,
    kind: (doc.sourceFile && originalKind(doc.sourceFile.fileType, doc.sourceFile.mimeType, doc.sourceFile.originalFilename)) || 'document',
    at: doc.createdAt ?? 0,
  }))
  const held = new Set(rows.docs.map(({ id }) => id))
  const files = rows.artifacts.flatMap((artifact): ReadItem[] => {
    const kind = originalKind(artifact.fileType, artifact.mimeType)
    // A file with a document is found as that document.
    if (!kind || (artifact.ingestedDocumentId && held.has(artifact.ingestedDocumentId))) return []
    return [{ graphId, owner, documentId: null, artifactId: artifact.id, title: artifact.label.replace(/\.(pdf|epub)$/i, '') || artifact.id, kind, at: 0 }]
  })
  return [...documents, ...files].sort((a, b) => b.at - a.at || a.title.localeCompare(b.title))
}

export const readGraph = async (door: GraphDoor, graph: ReadGraph): Promise<ReadItem[]> =>
  readableItems(graph, await loadSidebarRows(door, graph.graphId))

/** What the page reads about the one thing it opens. */
export interface Subject {
  readonly title: string
  readonly documentId: string | null
  readonly artifactId: string | null
  readonly original: Original | null
  readonly filename: string
}

export class NothingThere extends Error {}

export async function findSubject(
  door: GraphDoor,
  graphId: string,
  asked: { readonly documentId: string | null; readonly artifactId: string | null },
): Promise<Subject> {
  const rows = await loadSidebarRows(door, graphId)
  const artifact = asked.artifactId ? rows.artifacts.find(({ id }) => id === asked.artifactId) : undefined
  const documentId = asked.documentId ?? (artifact?.ingestedDocumentId && rows.docs.some(({ id }) => id === artifact.ingestedDocumentId) ? artifact.ingestedDocumentId : null)
  if (documentId) {
    const doc = rows.docs.find(({ id }) => id === documentId)
    if (!doc) throw new NothingThere()
    const file = doc.sourceFile
    const from = /^local:\/\/artifacts\/([^/]+)\/original\//.exec(file?.storageKey ?? '')?.[1]
    return {
      title: doc.label || documentId, documentId,
      artifactId: from ? decodeURIComponent(from) : artifact?.id ?? rows.artifacts.find((item) => item.ingestedDocumentId === documentId)?.id ?? null,
      original: file ? originalKind(file.fileType, file.mimeType, file.originalFilename) : null,
      filename: file?.originalFilename || doc.label,
    }
  }
  if (!artifact) throw new NothingThere()
  const original = originalKind(artifact.fileType, artifact.mimeType)
  if (!original) throw new NothingThere()
  const filename = new RegExp(`\\.${original}$`, 'i').test(artifact.label) ? artifact.label : `${artifact.label}.${original}`
  return { title: artifact.label.replace(/\.(pdf|epub)$/i, ''), documentId: null, artifactId: artifact.id, original, filename }
}

/** The file as it was given. */
export async function originalBytes(door: GraphDoor, graphId: string, subject: Subject): Promise<Uint8Array> {
  const base = `${door.base(graphId)}/artifacts/${encodeURIComponent(graphId)}`
  const ways = [
    ...(subject.documentId ? [`${base}/documents/${encodeURIComponent(subject.documentId)}/download-original?inline=true`] : []),
    ...(subject.artifactId ? [`${base}/${encodeURIComponent(subject.artifactId)}/download?inline=true`] : []),
  ]
  let status = 404
  for (const way of ways) {
    const response = await fetch(way, { headers: door.headers() })
    if (response.ok) return new Uint8Array(await response.arrayBuffer())
    status = response.status
    if (status !== 404) break
  }
  throw Object.assign(new Error(`HTTP ${status}`), { status })
}

export async function originalSource(kind: Original, key: string, bytes: Uint8Array, filename: string): Promise<ReaderSource> {
  if (kind === 'pdf') return { kind: 'pdf', key, data: bytes }
  const { readEpubBook } = await import('../cell/reader/epub-book.js')
  return { kind: 'epub', key, book: await readEpubBook(bytes, filename) }
}
