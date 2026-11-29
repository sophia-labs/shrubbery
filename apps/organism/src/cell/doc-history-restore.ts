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
  /** The note's revision when its history was opened; a note changed since is refused, not overwritten. */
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
  constructor(readonly expected: number, readonly actual: number) {
    super(`This note changed since its history was opened (revision ${expected}, now ${actual}). Open the history again to restore.`)
  }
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
  let revision = typeof now.revision === 'number' ? now.revision : null
  if (request.expectedRevision !== null && revision !== null && revision !== request.expectedRevision) {
    throw new NoteChangedSinceHistoryOpened(request.expectedRevision, revision)
  }
  // An XML write onto a note whose only content is an empty block leaves that empty block above the restored
  // ones (an engine wrinkle the command line works around the same way): clear an empty note's blocks first.
  const blockCount = typeof now.block_count === 'number' ? now.block_count : 0
  if (String(now.content ?? '').trim() === '' && blockCount > 0) {
    const ids = toolRecord(await caller.callTool('read_document', { graphId, documentId, format: 'ids_only' }))
    const blockIds = Array.isArray(ids.block_ids) ? ids.block_ids.filter((id): id is string => typeof id === 'string') : []
    if (blockIds.length > 0) {
      await caller.callTool('delete_blocks', { graphId, documentId, blockIds })
      const after = toolRecord(await caller.callTool('read_document', { graphId, documentId, format: 'markdown' }))
      revision = typeof after.revision === 'number' ? after.revision : null
    }
  }
  await caller.callTool('write_document', {
    graphId,
    documentId,
    content: xml,
    format: 'xml',
    awaitDurable: true,
    ...(revision !== null ? { expectedRevision: revision } : {}),
  })
  return 'xml'
}
