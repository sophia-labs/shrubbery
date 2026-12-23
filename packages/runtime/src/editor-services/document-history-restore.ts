/**
 * Restoring a note from one of its Version history snapshots, by the exact route when the engine offers it.
 *
 * An engine that stores a snapshot's document (`read_document_at_snapshot` answers with `tiptapXml`) restores it
 * byte for byte through `write_document {format: "xml"}`, block ids and formatting included: the same route the
 * command line's `sophia doc restore` takes. An engine that does not answers without `tiptapXml`; the caller then
 * keeps the older route (the snapshot's HTML written into the open editor).
 */

export interface DocHistoryRestoreCaller {
  callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown>
}

export interface ExactRestoreRequest {
  readonly graphId: string
  readonly documentId: string
  readonly snapshotId: string
  /** The revision the person last saw; a note changed since is refused, not overwritten. Null checks nothing. */
  readonly expectedRevision: number | null
}

/** A tool answer as a record: the structured content, or the JSON in its first text part, or the value itself. */
export function toolRecord(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {}
  const value = raw as Record<string, unknown>
  if (value.structuredContent && typeof value.structuredContent === 'object') {
    return value.structuredContent as Record<string, unknown>
  }
  if (Array.isArray(value.content)) {
    const first = value.content[0] as { text?: unknown } | undefined
    if (typeof first?.text === 'string') {
      try {
        const parsed = JSON.parse(first.text) as unknown
        if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
      } catch {
        // not JSON: fall through
      }
    }
  }
  return value
}

export class NoteChangedSinceHistoryOpened extends Error {
  constructor(readonly expected: number, readonly actual: number | null) {
    super(`This note changed since its history was opened (revision ${expected}, now ${actual ?? 'unknown'}). Open the history again to restore.`)
  }
}

/** The engine's own refusal of a write against a revision that is no longer the stored one. */
function changedSince(error: unknown): NoteChangedSinceHistoryOpened | null {
  const conflict = /revision conflict: expected (\d+), actual (\d+)/.exec(error instanceof Error ? error.message : '')
  return conflict && new NoteChangedSinceHistoryOpened(Number(conflict[1]), Number(conflict[2]))
}

/**
 * `'xml'`: restored by the exact route. `'unavailable'`: this engine keeps no stored document for the snapshot;
 * nothing was written, and the caller restores by its older route.
 */
export async function restoreSnapshotExactly(
  caller: DocHistoryRestoreCaller,
  request: ExactRestoreRequest,
): Promise<'xml' | 'unavailable'> {
  const { graphId, documentId, snapshotId } = request
  const at = toolRecord(await caller.callTool('read_document_at_snapshot', { graphId, documentId, snapshotId }))
  const xml = typeof at.tiptapXml === 'string' && at.tiptapXml.trim() !== '' ? at.tiptapXml : null
  if (xml === null) return 'unavailable'

  const now = toolRecord(await caller.callTool('read_document', { graphId, documentId, format: 'markdown' }))
  const revision = typeof now.revision === 'number' ? now.revision : null
  if (request.expectedRevision !== null && revision !== request.expectedRevision) {
    throw new NoteChangedSinceHistoryOpened(request.expectedRevision, revision)
  }
  // One write and nothing before it, so that the engine's check of the revision covers all that changes. Text typed
  // into the note and not yet stored has no revision; the engine keeps it beside what this write brings.
  try {
    await caller.callTool('write_document', {
      graphId,
      documentId,
      content: xml,
      format: 'xml',
      awaitDurable: true,
      ...(revision !== null ? { expectedRevision: revision } : {}),
    })
  } catch (error) {
    throw changedSince(error) ?? error
  }
  return 'xml'
}
