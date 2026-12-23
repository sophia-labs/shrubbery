/**
 * document-history-service.ts: what the Version history leaf needs from the
 * engine. It joins the versions' REST routes (document-snapshot-service.ts) and
 * the engine's tools, which alone give a document's stored XML.
 */
import { localeSource } from '@shrubbery/nucleus'
import type { DocHistorySnapshot } from '../render-workspace.js'
import { restoreSnapshotExactly, toolRecord, type DocHistoryRestoreCaller } from './document-history-restore.js'
import type { DocumentSnapshotService } from './document-snapshot-service.js'
import { documentTextFromXml } from './document-text.js'

/** What a version's text was read from. Two sides read from different bases must not be compared. */
export type DocumentTextBasis = 'xml' | 'markdown'

export interface DocumentVersionText {
  readonly text: string
  readonly basis: DocumentTextBasis
  /** Null for a version, and for an engine that does not say. */
  readonly revision: number | null
  readonly title: string | null
}

export interface DocumentHistoryService {
  list(graphId: string, documentId: string, limit: number): Promise<{ readonly snapshots: readonly DocHistorySnapshot[]; readonly totalCount: number | null }>
  /**
   * Both sides of a comparison come through here, so they are flattened the same
   * way: from stored XML, unless the version has none or `basis` asks for markdown.
   */
  text(graphId: string, documentId: string, version: 'live' | string, basis?: DocumentTextBasis): Promise<DocumentVersionText>
  save(graphId: string, documentId: string): Promise<void>
  /** Keep a labelled copy of a version. */
  bookmark(graphId: string, documentId: string, snapshotId: string, label: string): Promise<void>
  remove(graphId: string, documentId: string, snapshotId: string): Promise<void>
  /** 'unavailable': the version predates stored XML and needs `html` and an editor. Rejects with `NoteChangedSinceHistoryOpened`. */
  restore(request: {
    readonly graphId: string
    readonly documentId: string
    readonly snapshotId: string
    /** The revision of the document the person last saw. */
    readonly expectedRevision: number
  }): Promise<'restored' | 'unavailable'>
  html(graphId: string, documentId: string, snapshotId: string): Promise<string>
}

/** A long document comes in pages, and may be written between two of them. */
const MAX_READS = 3

async function readWhole(tools: DocHistoryRestoreCaller, graphId: string, documentId: string, format: DocumentTextBasis) {
  for (let attempt = 1; ; attempt += 1) {
    let content = ''
    let cursor: string | number | null = null
    let first: Record<string, unknown> | null = null
    let torn = false
    do {
      const page: Record<string, unknown> = toolRecord(await tools.callTool('read_document', {
        graphId, documentId, format, includeComments: false, ...(cursor === null ? {} : { cursor }),
      }))
      first ??= page
      torn = page.revision !== first.revision
      content += typeof page.content === 'string' ? page.content : ''
      const next = page.nextCursor
      cursor = typeof next === 'string' || typeof next === 'number' ? next : null
    } while (cursor !== null && !torn)
    if (torn && attempt < MAX_READS) continue
    if (torn) throw new Error('The document kept changing while it was being read.')
    return {
      content,
      revision: typeof first.revision === 'number' ? first.revision : null,
      title: typeof first.title === 'string' ? first.title : null,
    }
  }
}

export function createDocumentHistoryService(options: {
  readonly snapshots: DocumentSnapshotService
  readonly tools: DocHistoryRestoreCaller
}): DocumentHistoryService {
  const { snapshots, tools } = options
  return {
    list: (graphId, documentId, limit) => snapshots.list(graphId, documentId, limit),
    async text(graphId, documentId, version, basis = 'xml') {
      if (version === 'live') {
        const { content, revision, title } = await readWhole(tools, graphId, documentId, basis)
        return { text: basis === 'xml' ? documentTextFromXml(content) : content, basis, revision, title }
      }
      const at = toolRecord(await tools.callTool('read_document_at_snapshot', { graphId, documentId, snapshotId: version }))
      const title = typeof at.title === 'string' ? at.title : null
      if (basis === 'xml' && typeof at.tiptapXml === 'string') {
        return { text: documentTextFromXml(at.tiptapXml), basis, revision: null, title }
      }
      const text = typeof at.content === 'string' ? at.content : await snapshots.readText(graphId, documentId, version)
      return { text, basis: 'markdown', revision: null, title }
    },
    async save(graphId, documentId) {
      await snapshots.save(graphId, documentId)
    },
    bookmark: (graphId, documentId, snapshotId, label) => snapshots.bookmark(graphId, documentId, snapshotId, label),
    remove: (graphId, documentId, snapshotId) => snapshots.remove(graphId, documentId, snapshotId),
    restore: async (request) => (await restoreSnapshotExactly(tools, request) === 'xml' ? 'restored' : 'unavailable'),
    html: (graphId, documentId, snapshotId) => snapshots.readHtml(graphId, documentId, snapshotId),
  }
}

/** Two texts of one document, both read from the same basis. */
export async function readVersionPair(
  service: DocumentHistoryService,
  graphId: string,
  documentId: string,
  olderId: string,
  newerId: 'live' | string,
): Promise<{ readonly older: DocumentVersionText; readonly newer: DocumentVersionText }> {
  const both = (basis?: DocumentTextBasis) => Promise.all([
    service.text(graphId, documentId, olderId, basis),
    service.text(graphId, documentId, newerId, basis),
  ])
  let [older, newer] = await both()
  if (older.basis !== newer.basis) [older, newer] = await both('markdown')
  return { older, newer }
}

/** gardend's snapshot times are strings of epoch milliseconds, which `Date.parse` reads as nothing. */
function timeOf(value: string | number | Date): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (/^\d{12,}$/.test(value)) return Number(value)
  return Date.parse(value)
}

/** A version's moment in words, or null when it has none that can be read. */
export function versionTimeInWords(createdAt: string | number | Date): string | null {
  const at = timeOf(createdAt)
  return Number.isFinite(at) ? new Date(at).toLocaleString(localeSource.get(), { dateStyle: 'long', timeStyle: 'short' }) : null
}

/**
 * Where History stands when it opens: at the newest version, or, when a change link asked for the version before
 * then (`standBefore`), at that version and no other. With none kept, nothing is selected and `beforeMissing` says so.
 */
export function historyStandpoint(
  snapshots: readonly { readonly id: string; readonly createdAt: string | number | Date }[],
  standBefore: number | undefined,
): { readonly olderId: string; readonly beforeMissing: boolean } {
  if (standBefore === undefined) return { olderId: snapshots[0]?.id ?? '', beforeMissing: false }
  const olderId = snapshotBefore(snapshots, standBefore)
  return { olderId: olderId ?? '', beforeMissing: olderId === null }
}

/** The newest History version taken before `before` (ms), or null. */
export function snapshotBefore(
  snapshots: readonly { readonly id: string; readonly createdAt: string | number | Date }[],
  before: number | null | undefined,
): string | null {
  if (typeof before !== 'number' || !Number.isFinite(before)) return null
  let best: { id: string; at: number } | null = null
  for (const snapshot of snapshots) {
    const at = timeOf(snapshot.createdAt)
    if (!Number.isFinite(at) || at >= before) continue
    if (!best || at > best.at) best = { id: snapshot.id, at }
  }
  return best?.id ?? null
}
