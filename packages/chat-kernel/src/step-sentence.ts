/**
 * A run of steps in words: "read Transect protocol, edited two blocks".
 *
 * Pure. Every word comes from what the pane really holds: the tool's name, its arguments, its result and
 * its status. A page whose title is not known is "a page"; a count is given only where the arguments give
 * it; a tool this file does not know keeps its own name. What is still running, what failed and what is
 * waiting are separate clauses, each carrying its state, so that the pane can show them without anything
 * being opened. A refusal reads as a failure: the pane is not told which it was, and the reason stands below.
 */

import { formatNumber, t, type MessageKey, type MessageParams } from '@shrubbery/nucleus'
import { baseToolName } from './turn-changes.js'
import type { ToolCall } from './types.js'

export type StepState = 'done' | 'running' | 'waiting' | 'failed'

export type Step =
  | { readonly kind: 'thought'; readonly running?: boolean }
  | { readonly kind: 'tool'; readonly call: ToolCall }

export interface StepClause {
  readonly text: string
  readonly state: StepState
  /** What kind of step it is: a family of this file's, or `used` for a tool it does not know. */
  readonly family: string
  /** How many calls (or thoughts) the clause stands for. */
  readonly calls: number
}

type Target = 'page' | 'none'

/** Each tool this pane knows, by family. A family has three forms in the catalog: done, doing, do. */
const FAMILIES: Readonly<Record<string, readonly [family: string, target: Target]>> = {
  read_document: ['read', 'page'],
  read_blocks: ['read', 'page'],
  get_block: ['read', 'page'],
  query_blocks: ['search', 'none'],
  search_blocks: ['search', 'none'],
  search_documents: ['search', 'none'],
  semantic_search: ['search', 'none'],
  get_workspace: ['workspace', 'none'],
  get_wires: ['wires', 'none'],
  traverse_wires: ['follow', 'none'],
  create_document: ['create', 'page'],
  write_document: ['edit', 'page'],
  insert_blocks: ['edit', 'page'],
  update_blocks: ['edit', 'page'],
  edit_block_text: ['edit', 'page'],
  delete_blocks: ['removeText', 'page'],
  edit_comment: ['comment', 'page'],
  value: ['value', 'page'],
  create_folder: ['folder', 'none'],
  move_documents: ['move', 'none'],
  move_folder: ['moveFolder', 'none'],
  rename: ['rename', 'none'],
  create_wires: ['wire', 'none'],
  create_artifact_text: ['fileCreate', 'none'],
  write_artifact_text: ['fileEdit', 'none'],
  restore_artifact_revision: ['fileRestore', 'none'],
  delete_document: ['deletePage', 'page'],
  delete: ['delete', 'none'],
}

/** The families, for the catalog's test: each must have its three forms in every language. */
export const STEP_FAMILIES: readonly string[] = [...new Set(Object.values(FAMILIES).map(([family]) => family)), 'uncomment', 'used']

const key = (name: string): MessageKey => `chat.step.${name}` as MessageKey
const say = (name: string, params?: MessageParams): string => t(key(name), params)

function record(value: unknown): Record<string, unknown> {
  let read = value
  if (typeof read === 'string') {
    try { read = JSON.parse(read) } catch { return {} }
  }
  return read !== null && typeof read === 'object' && !Array.isArray(read) ? read as Record<string, unknown> : {}
}

function text(source: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const name of keys) {
    const value = source[name]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

/** A small number in words where the language has them ("two blocks"), in figures otherwise. */
export function countWord(count: number): string {
  if (Number.isInteger(count) && count >= 2 && count <= 12) return say(`number.${count}`)
  return formatNumber(count)
}

function stateOf(call: ToolCall): StepState {
  if (call.status === 'running') return 'running'
  if (call.status === 'pending') return 'waiting'
  if (call.status === 'error') return 'failed'
  return 'done'
}

interface Read {
  readonly family: string
  readonly target: Target
  readonly state: StepState
  /** `used`: the tool's own name. */
  readonly tool: string
  readonly pageId: string | null
  readonly pageTitle: string | null
  /** Block ids an edit names, or null when the arguments do not say which blocks. */
  readonly blocks: readonly string[] | null
  readonly query: string | null
}

let anonymous = 0

function readCall(call: ToolCall, nameOf?: (documentId: string) => string | null): Read {
  const base = baseToolName(call.tool)
  const state = stateOf(call)
  const args = record(call.input)
  if (!Object.hasOwn(FAMILIES, base)) {
    return { family: 'used', target: 'none', state, tool: call.tool, pageId: null, pageTitle: null, blocks: null, query: null }
  }
  let [family] = FAMILIES[base]!
  const target = FAMILIES[base]![1]
  if (base === 'edit_comment' && args.action === 'delete') family = 'uncomment'
  const result = state === 'done' ? record(call.output) : {}
  const pageId = target === 'page' ? text(args, ['documentId', 'document_id']) ?? text(result, ['documentId', 'document_id']) : null
  let named: string | null = null
  if (pageId) {
    try { named = nameOf?.(pageId)?.trim() || null } catch { named = null }
  }
  const pageTitle = target === 'page' ? named ?? text(args, ['title']) ?? (base === 'create_document' ? text(result, ['title']) : null) : null
  return { family, target, state, tool: call.tool, pageId, pageTitle, blocks: blocksOf(base, args), query: family === 'search' ? text(args, ['query', 'q']) : null }
}

/** The blocks an edit touched, only where the arguments name or list them. */
function blocksOf(base: string, args: Record<string, unknown>): readonly string[] | null {
  const one = text(args, ['blockId', 'block_id'])
  if (base === 'edit_block_text') return one ? [one] : null
  if (base === 'update_blocks') {
    if (Array.isArray(args.edits) && args.edits.length > 0) {
      const ids = args.edits.map(edit => text(record(edit), ['blockId', 'block_id']))
      return ids.every((id): id is string => id !== null) ? ids : null
    }
    return one ? [one] : null
  }
  if (base === 'insert_blocks') {
    // New blocks have no ids yet: each is its own.
    return Array.isArray(args.blocks) && args.blocks.length > 0 ? args.blocks.map(() => `new:${anonymous += 1}`) : null
  }
  return null
}

function pageWords(group: readonly Read[]): { page: string; named: boolean; single: string | null } {
  const ids = group.map(read => read.pageId)
  const titles = [...new Set(group.map(read => read.pageTitle).filter((title): title is string => title !== null))]
  const known = ids.every((id): id is string => id !== null)
  const distinct = known ? new Set(ids).size : null
  if ((distinct === 1 || group.length === 1) && titles.length === 1) return { page: titles[0]!, named: true, single: ids[0] ?? titles[0]! }
  if (distinct === 1 || group.length === 1) return { page: say('pages', { count: 1, n: countWord(1) }), named: false, single: ids[0] ?? null }
  if (distinct !== null) return { page: say('pages', { count: distinct, n: countWord(distinct) }), named: false, single: null }
  // Several calls and not every page known: they may be the same page, so no number is given.
  return { page: say('pages.some'), named: false, single: null }
}

function wrap(state: StepState, family: string, params: MessageParams): string {
  if (state === 'done') return say(`${family}.done`, params)
  if (state === 'running') return say('running', { doing: say(`${family}.doing`, params) })
  return say(state, { do: say(`${family}.do`, params) })
}

/**
 * The clauses of a run, in the order things happened. Consecutive calls of one kind and one state are one
 * clause ("read three pages"). That she thought is said once, where she first did.
 */
export function stepClauses(steps: readonly Step[], nameOf?: (documentId: string) => string | null): StepClause[] {
  const clauses: StepClause[] = []
  let thought: { index: number; calls: number; running: boolean } | null = null
  let group: Read[] = []
  /** The one page the clause before named, so that "edited two blocks" need not name it again. */
  let lastPage: string | null = null

  const flush = (): void => {
    if (group.length === 0) return
    const { family, state, target } = group[0]!
    const calls = group.length
    let words: string
    let single: string | null = null
    if (family === 'used') {
      words = wrap(state, calls > 1 && state === 'done' ? 'used.times' : 'used', { name: group[0]!.tool, count: calls, n: countWord(calls) })
    } else if (target === 'page') {
      const page = pageWords(group)
      single = page.single
      const blocks = family === 'edit' && state === 'done' && page.single !== null && group.every(read => read.blocks !== null)
        ? new Set(group.flatMap(read => read.blocks!)).size
        : 0
      if (blocks > 0) {
        const same = lastPage !== null && page.single === lastPage
        words = say(same ? 'edit.blocks.same' : 'edit.blocks', { count: blocks, n: countWord(blocks), page: page.page })
      } else {
        words = wrap(state, family, { page: page.page })
      }
    } else if (family === 'search' && state === 'done' && calls === 1 && group[0]!.query) {
      words = say('search.for', { query: group[0]!.query })
    } else if (calls > 1 && state === 'done') {
      words = say('times', { what: say(`${family}.done`), count: calls, n: countWord(calls) })
    } else {
      words = wrap(state, family, {})
    }
    clauses.push({ text: words, state, family, calls })
    lastPage = single
    group = []
  }

  for (const step of steps) {
    if (step.kind === 'thought') {
      if (thought) {
        thought.calls += 1
        thought.running = thought.running || step.running === true
        continue
      }
      flush()
      thought = { index: clauses.length, calls: 1, running: step.running === true }
      clauses.push({ text: '', state: 'done', family: 'thought', calls: 1 })
      continue
    }
    const read = readCall(step.call, nameOf)
    const head = group[0]
    if (head && (head.family !== read.family || head.state !== read.state || (read.family === 'used' && head.tool !== read.tool))) flush()
    group.push(read)
  }
  flush()
  if (thought) {
    clauses[thought.index] = {
      text: thought.running ? say('running', { doing: say('thought.doing') }) : say('thought.done'),
      state: thought.running ? 'running' : 'done',
      family: 'thought',
      calls: thought.calls,
    }
  }
  return clauses
}

/** The whole line: the clauses, joined as the language joins a list. */
export function stepSentence(steps: readonly Step[], nameOf?: (documentId: string) => string | null): string {
  return stepClauses(steps, nameOf).map(clause => clause.text).join(say('join'))
}

/** The state a closed run must show: the most urgent among its clauses. */
export function runState(clauses: readonly StepClause[]): StepState {
  for (const state of ['failed', 'waiting', 'running'] as const) {
    if (clauses.some(clause => clause.state === state)) return state
  }
  return 'done'
}
