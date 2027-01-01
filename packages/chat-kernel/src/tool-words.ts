/**
 * A tool call in words: what it is doing while it runs, and what could not be done when it fails.
 * Pure. The tool's own name stays on the card; these sentences sit beside it.
 */

import { baseToolName, isWriteTool } from './turn-changes.js'
import type { ToolCall } from './types.js'

export interface ToolWords {
  /** "Editing Transect protocol" */
  readonly running: string
  /** "Could not edit Transect protocol." */
  readonly failed: string
}

type Phrase = readonly [running: string, failed: string]

/** `{}` is the document the call names. */
const PHRASES: Readonly<Record<string, Phrase>> = {
  read_document: ['Reading {}', 'read {}'],
  read_blocks: ['Reading {}', 'read {}'],
  get_block: ['Reading {}', 'read {}'],
  query_blocks: ['Searching blocks', 'search the blocks'],
  search_blocks: ['Searching blocks', 'search the blocks'],
  search_documents: ['Searching documents', 'search the documents'],
  semantic_search: ['Searching by meaning', 'search by meaning'],
  get_workspace: ['Looking at the workspace', 'read the workspace'],
  get_wires: ['Reading wires', 'read the wires'],
  traverse_wires: ['Following wires', 'follow the wires'],
  create_document: ['Creating a document', 'create the document'],
  write_document: ['Editing {}', 'edit {}'],
  insert_blocks: ['Adding text to {}', 'add text to {}'],
  update_blocks: ['Editing {}', 'edit {}'],
  edit_block_text: ['Editing {}', 'edit {}'],
  delete_blocks: ['Removing text from {}', 'remove text from {}'],
  edit_comment: ['Writing a comment on {}', 'change the comment on {}'],
  value: ['Valuing blocks in {}', 'value the blocks in {}'],
  create_folder: ['Creating a folder', 'create the folder'],
  move_documents: ['Moving documents', 'move the documents'],
  move_folder: ['Moving a folder', 'move the folder'],
  rename: ['Renaming', 'rename it'],
  create_wires: ['Adding wires', 'add the wires'],
  create_artifact_text: ['Creating a file', 'create the file'],
  write_artifact_text: ['Editing a file', 'edit the file'],
  restore_artifact_revision: ['Restoring a file', 'restore the file'],
  delete_document: ['Deleting {}', 'delete {}'],
  delete: ['Deleting', 'delete it'],
}

/** Tools that only read: a failure of one, or a success, changes nothing. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  'read_document', 'read_blocks', 'get_block', 'query_blocks', 'search_blocks', 'search_documents',
  'semantic_search', 'get_workspace', 'get_wires', 'traverse_wires',
])

function inputRecord(input: unknown): Record<string, unknown> {
  let value = input
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return {} }
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

/** The words for a call, or null for a tool this panel does not know (its name then speaks for it). */
export function toolWords(tool: ToolCall, nameOf?: (documentId: string) => string | null): ToolWords | null {
  const base = baseToolName(tool.tool)
  if (!Object.hasOwn(PHRASES, base)) return null
  const [running, failed] = PHRASES[base]!
  const args = inputRecord(tool.input)
  const id = typeof args.documentId === 'string' ? args.documentId
    : typeof args.document_id === 'string' ? args.document_id : null
  const name = (id ? nameOf?.(id) : null) ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : null) ?? id ?? 'a document'
  return {
    running: running.replace('{}', () => name),
    failed: `Could not ${failed.replace('{}', () => name)}.`,
  }
}

/**
 * Whether it is known that nothing changed when `failed` failed: the failed call is one this panel
 * knows, and every other call of the turn either only reads or was refused too.
 */
export function nothingChanged(failed: ToolCall, turn: readonly ToolCall[]): boolean {
  const base = baseToolName(failed.tool)
  if (!READ_TOOLS.has(base) && !isWriteTool(base)) return false
  return turn.every(call => call.id === failed.id || call.status === 'error' || READ_TOOLS.has(baseToolName(call.tool)))
}
