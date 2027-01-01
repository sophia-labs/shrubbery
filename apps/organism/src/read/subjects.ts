/**
 * subjects.ts: what there is to read, and getting hold of one of them: a PDF, a book, or a document of the graph, each
 * as the source the Reader opens.
 */
import type { ReaderSource } from '../cell/reader/mn-reader.js'
import { loadSidebarRows, type SidebarRows } from '../cell/sidebar-documents.js'
import { NOTES_PREFIX } from '../cell/files-kinds/registry.js'
import type { FilesTypeFacts } from '../cell/files-policy.js'
import { viewerKindOf, type FileViewerKind } from '../cell/files-viewers/registry.js'
import type { GraphDoor, ReadGraph } from './engine.js'
import { HAS_WORDS, NOT_TEXT } from './has-words.js'
import { isBusy } from './queue.js'

export interface ReadItem {
  readonly graphId: string
  readonly owner: string | null
  readonly documentId: string | null
  readonly artifactId: string | null
  readonly title: string
  readonly kind: 'pdf' | 'epub' | 'document'
  readonly at: number
}

/** `words`: a file whose words the browser can read as they are (file-book.ts). */
export type Original = 'pdf' | 'epub' | 'words'

function originalKind(file: FilesTypeFacts): Original | null {
  const all = [file.fileType, file.mimeType, file.originalFilename].filter(Boolean).join(' ').toLowerCase()
  if (/application\/pdf|\.pdf\b|\bpdf\b/.test(all)) return 'pdf'
  if (/epub/.test(all)) return 'epub'
  return HAS_WORDS.has(viewerKindOf(file).viewer) ? 'words' : null
}
const MIME: Readonly<Record<Original, string>> = { pdf: 'application/pdf', epub: 'application/epub+zip', words: 'text/plain' }
/** Files that are written to be read. Code is read where it is opened; it is not put on the shelf. */
const SHELF = new Set(['markdown', 'html', 'docx', 'text'])
const shelved = (kind: Original | null): ReadItem['kind'] | null => kind === 'words' ? 'document' : kind


/** What a file says it is. Its name here may be another than it came with. */
const factsOf = (artifact: SidebarRows['artifacts'][number]): FilesTypeFacts => ({ fileType: artifact.fileType, mimeType: artifact.mimeType, originalFilename: artifact.label })
/** The name without the ending that says only what kind of file it is. A program's ending is part of its name. */
const titleOf = (label: string, original: Original): string => original === 'words' ? label : label.replace(/\.(pdf|epub)$/i, '')

export function readableItems(graph: Pick<ReadGraph, 'graphId' | 'owner'>, rows: Pick<SidebarRows, 'docs' | 'artifacts'>): ReadItem[] {
  const { graphId, owner } = graph
  const names = new Set(rows.artifacts.map(({ id }) => id))
  // Notes on a file are found with the file.
  const beside = (id: string): boolean => id.startsWith(NOTES_PREFIX) && names.has(id.slice(NOTES_PREFIX.length))
  const documents = rows.docs.filter(({ id, documentKind }) => !beside(id) && !NOT_TEXT.has(documentKind ?? '')).map((doc): ReadItem => ({
    graphId, owner, documentId: doc.id, artifactId: null, title: doc.label || doc.id,
    kind: (doc.sourceFile && shelved(originalKind(doc.sourceFile))) || 'document',
    at: doc.createdAt ?? 0,
  }))
  const held = new Set(rows.docs.map(({ id }) => id))
  const files = rows.artifacts.flatMap((artifact): ReadItem[] => {
    const facts = factsOf(artifact)
    const original = originalKind(facts)
    const kind = original === 'words' && !SHELF.has(viewerKindOf(facts).viewer) ? null : shelved(original)
    // A file with a document is found as that document.
    if (!kind || (artifact.ingestedDocumentId && held.has(artifact.ingestedDocumentId))) return []
    return [{ graphId, owner, documentId: null, artifactId: artifact.id, title: titleOf(artifact.label, original!) || artifact.id, kind, at: 0 }]
  })
  return [...documents, ...files].sort((a, b) => b.at - a.at || a.title.localeCompare(b.title))
}

export const readGraph = async (door: GraphDoor, graph: ReadGraph): Promise<ReadItem[]> =>
  readableItems(graph, await rowsOf(door, graph.graphId))

/** What is known of the one thing that is opened. */
export interface Subject {
  readonly title: string
  readonly documentId: string | null
  readonly artifactId: string | null
  /** The page of a person's notes on the file, which holds its marks, when there is one. */
  readonly notesId: string | null
  readonly original: Original | null
  /** What kind of words, for an original that is words. */
  readonly kind: FileViewerKind | null
  readonly filename: string
  readonly mimeType: string
}

export class NothingThere extends Error {}

const BUSY_MS = 30_000
/** What the graph holds. An engine that is busy with itself for a moment is asked again. */
async function rowsOf(door: GraphDoor, graphId: string): Promise<SidebarRows> {
  const until = Date.now() + BUSY_MS
  for (;;) {
    try { return await loadSidebarRows(door, graphId) } catch (error) {
      if (!isBusy(error) || Date.now() > until) throw error
      await new Promise((again) => setTimeout(again, 400))
    }
  }
}

export async function findSubject(
  door: GraphDoor,
  graphId: string,
  asked: {
    readonly documentId: string | null
    readonly artifactId: string | null
    /** What whoever opens the file has found it to be, when its name does not say. */
    readonly as?: FileViewerKind
  },
): Promise<Subject> {
  const rows = await rowsOf(door, graphId)
  const artifact = asked.artifactId ? rows.artifacts.find(({ id }) => id === asked.artifactId) : undefined
  const documentId = asked.documentId ?? (artifact?.ingestedDocumentId && rows.docs.some(({ id }) => id === artifact.ingestedDocumentId) ? artifact.ingestedDocumentId : null)
  const of = (facts: FilesTypeFacts, original: Original | null): Pick<Subject, 'original' | 'kind' | 'mimeType'> => ({
    original, kind: original === 'words' ? asked.as ?? viewerKindOf(facts) : null,
    mimeType: facts.mimeType || (original ? MIME[original] : 'application/octet-stream'),
  })
  const file = (): Pick<Subject, 'original' | 'kind' | 'mimeType' | 'filename'> | null => {
    if (!artifact) return null
    const facts = factsOf(artifact)
    const original = asked.as ? 'words' : originalKind(facts)
    if (!original) return null
    const filename = original === 'words' || new RegExp(`\\.${original}$`, 'i').test(artifact.label) ? artifact.label : `${artifact.label}.${original}`
    return { ...of(facts, original), filename }
  }
  if (documentId) {
    const doc = rows.docs.find(({ id }) => id === documentId)
    if (!doc) throw new NothingThere()
    const source = doc.sourceFile
    const from = /^local:\/\/artifacts\/([^/]+)\/original\//.exec(source?.storageKey ?? '')?.[1]
    const own = { title: doc.label || documentId, documentId, notesId: null }
    // A file that was asked for is the file, though the document made from it says nothing of where it came from.
    const asFile = source ? null : file()
    if (asFile) return { ...own, ...asFile, artifactId: artifact!.id }
    return {
      ...own,
      artifactId: from ? decodeURIComponent(from) : artifact?.id ?? rows.artifacts.find((item) => item.ingestedDocumentId === documentId)?.id ?? null,
      ...of(source ?? {}, source ? originalKind(source) : null),
      filename: source?.originalFilename || doc.label,
    }
  }
  const found = file()
  if (!artifact || !found) throw new NothingThere()
  const notesId = `${NOTES_PREFIX}${artifact.id}`
  return {
    title: titleOf(artifact.label, found.original!), documentId: null, artifactId: artifact.id,
    notesId: rows.docs.some(({ id }) => id === notesId) ? notesId : null, ...found,
  }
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

export async function originalSource(subject: Subject, key: string, bytes: Uint8Array): Promise<ReaderSource> {
  if (subject.original === 'pdf') return { kind: 'pdf', key, data: bytes }
  if (subject.original === 'words') {
    const { fileBook } = await import('./file-book.js')
    return { kind: 'epub', key, book: await fileBook(subject.kind!, bytes, subject.filename) }
  }
  const { readEpubBook } = await import('../cell/reader/epub-book.js')
  return { kind: 'epub', key, book: await readEpubBook(bytes, subject.filename) }
}
