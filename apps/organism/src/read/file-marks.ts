/**
 * file-marks.ts: where the marks on a file are kept. A file that is written on stays the file it is: its words are not
 * copied, and nothing takes its place in the graph. What a person marks is kept beside it, on the page that already holds
 * their notes on that file (`notes-<file id>`, files-notes.ts), which no list shows next to the file.
 *
 * The page's id comes from the file's, so a second mark, a second window and a second device all find the same one.
 */
import { fileDocumentTitle } from '../cell/document-title.js'
import { NOTES_PREDICATE, notesDocumentId } from '../cell/files-notes.js'
import type { GraphDoor } from './engine.js'

/** The page, made at the first mark if nobody has written notes yet. */
export async function marksOfFile(door: GraphDoor, graphId: string, artifactId: string, filename: string): Promise<string> {
  const documentId = notesDocumentId(artifactId)
  await door.call(graphId, 'create_document', { documentId, title: fileDocumentTitle('Notes on ', filename), ifExists: 'keep' })
  // The wire says whose notes these are. The id says it too, so a wire that could not be made costs nothing.
  await door.call(graphId, 'create_wires', { wires: [{
    wireId: `wire-${documentId}`, sourceDocumentId: documentId, targetDocumentId: artifactId, targetGraphId: graphId, predicate: NOTES_PREDICATE, bidirectional: false,
  }] }).catch(() => undefined)
  return documentId
}
