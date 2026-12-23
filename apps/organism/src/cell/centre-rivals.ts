/**
 * centre-rivals.ts: who gives way when something takes the centre of the shell.
 *
 * The centre shows one thing, chosen by precedence among several pieces of state in main.ts, so whatever opens has to
 * retire the state that would be drawn over it or come back later. This table is what each opener retires, in order;
 * main's `retireRivals` carries it out. It records what the shell does, not what it should do: the entries marked
 * FAULT are known to be missing something, and `scripts/centre-arrivals.record.json` holds what each pair of arrivals
 * leaves on screen.
 */

/**
 * One thing to retire. A document has three ways out, and they differ:
 *   close-document   everything the open document brought: its selection, panels, history and tag lens. Nothing if none is open.
 *   reset-document   the document and its panels; the opener says what is selected next.
 *   drop-document    the document and its editor only. Its panel data stays until the next read replaces it.
 */
export type Retirement =
  | 'close-document' | 'reset-document' | 'drop-document'
  | 'workflow' | 'object' | 'tag' | 'zotero' | 'history' | 'contested' | 'parked' | 'files'
  /** The artifact view alone: a board stays open beneath. */
  | 'artifact'
  | 'artifact-and-board'

export type Arrival =
  | 'board' | 'workflow' | 'object' | 'tag' | 'zotero' | 'artifact' | 'files' | 'contested' | 'parked' | 'home'
  /**
   * A document arrives in steps. `document` is asked for (the document may still have to be looked up);
   * `document-surface` is drawn, which focusing a centre pane also does; `another-document` replaces an open one.
   */
  | 'document' | 'document-surface' | 'another-document'

export const CENTRE_RIVALS: Readonly<Record<Arrival, readonly Retirement[]>> = {
  board: ['contested', 'parked', 'workflow', 'object', 'tag', 'zotero', 'artifact-and-board', 'drop-document'],
  workflow: ['contested', 'parked', 'workflow', 'object', 'tag', 'zotero', 'artifact-and-board', 'drop-document'],
  // A board or a workflow waits beneath the object page: leaving the page goes back to it.
  object: ['contested', 'parked', 'close-document', 'tag', 'zotero', 'artifact'],
  // An object page or workflow beneath a tag lens is hidden while the lens is open.
  tag: ['contested', 'parked', 'zotero', 'artifact-and-board', 'reset-document', 'history'],
  zotero: ['contested', 'parked', 'object', 'workflow', 'tag', 'artifact-and-board', 'history', 'reset-document'],
  artifact: ['contested', 'parked', 'object', 'workflow', 'tag', 'zotero', 'history', 'reset-document', 'artifact-and-board'],
  files: ['close-document', 'object', 'workflow', 'tag', 'zotero', 'artifact-and-board', 'history', 'contested', 'parked'],
  document: ['object'],
  // An open workflow is hidden while a document is open.
  'document-surface': ['contested', 'parked', 'tag', 'zotero', 'artifact-and-board'],
  'another-document': ['history'],
  // Both are drawn over everything, so whatever opens retires them, and each retires the other.
  contested: ['parked'],
  parked: ['contested'],
  home: ['files', 'close-document', 'object', 'workflow', 'tag', 'zotero', 'artifact-and-board', 'history', 'contested', 'parked'],
}
