import type { FileViewerId } from '../cell/files-viewers/registry.js'

/** The files whose words the Reader shows, and so can be marked. A table keeps its grid, a picture its page. */
export const HAS_WORDS: ReadonlySet<FileViewerId> = new Set(['markdown', 'html', 'docx', 'text', 'code', 'json'])

/** What has no text to read: boards, conversations, drawings. */
export const NOT_TEXT: ReadonlySet<string> = new Set(['whiteboard', 'board', 'chat', 'conversation', 'workflow', 'datasheet'])
