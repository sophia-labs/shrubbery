/**
 * document-links.ts: where the far end of a wire and the source of a backlink lead.
 *
 * Pure. Whoever opens something decides how; this says what is at the other end. The rule that matters: a board is
 * never opened in the text editor, whichever door it came through.
 */
import type { WbBacklink } from '../whiteboard/semantic-types.js'

/** The surface a document opens on. */
export type DocumentSurface = 'board' | 'editor'

/** `whiteboard` opens the board, never the text editor; everything else opens as before. */
export function surfaceForDocumentKind(documentKind: string | null | undefined): DocumentSurface {
  return documentKind === 'whiteboard' ? 'board' : 'editor'
}

/** Where a backlink row opens: its source document (a board opens as a board), at the block when it names one. */
export interface BacklinkOpening {
  readonly documentId: string
  readonly blockId: string | null
  readonly surface: DocumentSurface
}

export function openingOfBacklink(row: WbBacklink, kindOf?: (documentId: string) => string | null | undefined): BacklinkOpening {
  const kind = row.sourceKind ?? kindOf?.(row.sourceDocumentId) ?? null
  const surface = surfaceForDocumentKind(kind)
  // A board has no text blocks to focus: its shape ids are not editor blocks.
  return { documentId: row.sourceDocumentId, blockId: surface === 'board' ? null : row.sourceBlockId ?? null, surface }
}

/** What a bundle's wire summary may carry beyond the document-to-document fields (gardend G3). */
export interface WireBoardFields {
  /** An object end: the IRI. `otherDocumentId` is then empty. */
  readonly otherIri?: string | null
  /** The board the arrow was drawn on, and the arrow itself. */
  readonly sceneDocumentId?: string | null
  readonly sceneElementId?: string | null
}

export type WireEnd =
  | { readonly kind: 'object'; readonly iri: string; readonly label: string }
  | { readonly kind: 'document'; readonly documentId: string; readonly blockId: string | null; readonly label: string }

function iriTail(iri: string): string {
  const cut = Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/'), iri.lastIndexOf(':'))
  return cut >= 0 && cut < iri.length - 1 ? iri.slice(cut + 1) : iri
}

/** The far end of a wire: an object when it has an IRI (its label is the title the wire remembers), else a document. */
export function wireEndOf(wire: WireBoardFields & {
  readonly otherDocumentId: string
  readonly otherTitle?: string | null
  readonly otherBlockId?: string | null
}): WireEnd {
  const iri = wire.otherIri?.trim()
  if (iri && !wire.otherDocumentId) {
    return { kind: 'object', iri, label: wire.otherTitle?.trim() || iriTail(iri) }
  }
  return {
    kind: 'document',
    documentId: wire.otherDocumentId,
    blockId: wire.otherBlockId ?? null,
    label: wire.otherTitle?.trim() || wire.otherDocumentId,
  }
}

/** "from board {title}" for a wire drawn on a board; `null` for any other wire. The title is the sidebar node's. */
export function wireBoardProvenance(
  wire: WireBoardFields,
  titleOf: (documentId: string) => string | null | undefined,
): { readonly boardId: string; readonly boardTitle: string; readonly label: string } | null {
  const boardId = wire.sceneDocumentId?.trim()
  if (!boardId) return null
  const boardTitle = titleOf(boardId)?.trim() || boardId
  return { boardId, boardTitle, label: `from board ${boardTitle}` }
}
