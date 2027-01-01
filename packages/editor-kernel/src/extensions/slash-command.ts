/**
 * Pure event source for host-owned slash commands.
 *
 * Garden's SlashCommand extension combines trigger detection, popup DOM, and
 * command execution. Shrubbery keeps the kernel pure: this extension only
 * detects `/query` at a line start or after whitespace and dispatches structural
 * DOM events. Runtime glue owns filtering UI and the live editor owns execution.
 */

import { t } from '@shrubbery/nucleus'
import { Extension } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'
import { textTriggerPlugin } from './text-trigger-input'

export const OPEN_SLASH_COMMAND_EVENT = 'open-slash-command'
export const CLOSE_SLASH_COMMAND_EVENT = 'close-slash-command'

export type SlashCommandId =
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'
  | 'table'
  | 'image'
  | 'queryBlock'
  | 'object'
  | 'math'
  | 'citation'
  | 'horizontalRule'

export interface SlashCommandItem {
  readonly id: SlashCommandId
  readonly label: string
  readonly description: string
  readonly keywords: string
  readonly unavailable?: boolean
}

export interface SlashCommandRange {
  readonly from: number
  readonly to: number
}

export interface OpenSlashCommandDetail {
  readonly query: string
  readonly matchedText: string
  readonly range: SlashCommandRange
}

export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
  {
    id: 'heading1',
    get label() { return t('Heading 1') },
    get description() { return t('Large section heading') },
    keywords: 'h1 title',
  },
  {
    id: 'heading2',
    get label() { return t('Heading 2') },
    get description() { return t('Medium section heading') },
    keywords: 'h2 subtitle',
  },
  {
    id: 'heading3',
    get label() { return t('Heading 3') },
    get description() { return t('Small section heading') },
    keywords: 'h3',
  },
  {
    id: 'bulletList',
    get label() { return t('Bullet List') },
    get description() { return t('Unordered list') },
    keywords: 'ul unordered bullets',
  },
  {
    id: 'orderedList',
    get label() { return t('Numbered List') },
    get description() { return t('Ordered list') },
    keywords: 'ol numbered',
  },
  {
    id: 'taskList',
    get label() { return t('Task List') },
    get description() { return t('Checklist with toggles') },
    keywords: 'todo checkbox check',
  },
  {
    id: 'blockquote',
    get label() { return t('Quote') },
    get description() { return t('Block quotation') },
    keywords: 'quote blockquote',
  },
  {
    id: 'codeBlock',
    get label() { return t('Code Block') },
    get description() { return t('Fenced code block') },
    keywords: 'code pre fence',
  },
  {
    id: 'table',
    get label() { return t('Table') },
    description: '3x3 table',
    keywords: 'grid rows columns',
  },
  {
    id: 'image',
    get label() { return t('Image') },
    get description() { return t('Upload an image') },
    keywords: 'img picture photo upload',
  },
  {
    id: 'queryBlock',
    get label() { return t('Query Block') },
    get description() { return t('SPARQL query block') },
    keywords: 'sparql query database search rdf graph',
  },
  {
    id: 'object',
    get label() { return t('Object') },
    get description() { return t('Embed a typed object (a dream report, a finding)') },
    keywords: 'object embed injerto typed card class item finding transclude',
  },
  {
    id: 'math',
    get label() { return t('Math Block') },
    get description() { return t('LaTeX math equation') },
    keywords: 'latex equation formula katex',
  },
  {
    id: 'citation',
    get label() { return t('Citation') },
    get description() { return t('Cite a source from Zotero') },
    keywords: 'cite citation source reference zotero bibliography paper book',
  },
  {
    id: 'horizontalRule',
    get label() { return t('Divider') },
    get description() { return t('Horizontal rule') },
    keywords: 'hr separator line divider',
  },
]

export function filterSlashCommands(query: string): readonly SlashCommandItem[] {
  const q = query.toLowerCase().trim()
  if (!q) return SLASH_COMMANDS
  return SLASH_COMMANDS.filter(
    command =>
      command.label.toLowerCase().includes(q) ||
      command.id.toLowerCase().includes(q) ||
      command.keywords.includes(q),
  )
}

function dispatchClose(view: EditorView): void {
  view.dom.ownerDocument.dispatchEvent(new CustomEvent(CLOSE_SLASH_COMMAND_EVENT))
}

function dispatchOpen(view: EditorView, detail: OpenSlashCommandDetail): void {
  view.dom.ownerDocument.dispatchEvent(
    new CustomEvent<OpenSlashCommandDetail>(OPEN_SLASH_COMMAND_EVENT, { detail }),
  )
}

function slashTriggerAtTextEnd(
  text: string,
): { readonly matchedText: string; readonly query: string; readonly startOffset: number } | null {
  const match = /(?:^|\s)(\/[^\s/\uFFFC]*)$/.exec(text)
  const matchedText = match?.[1] ?? null
  if (!matchedText) return null
  return {
    matchedText,
    query: matchedText.slice(1),
    startOffset: text.length - matchedText.length,
  }
}

export const SlashCommand = Extension.create({
  name: 'slashCommand',
  // Collaboration/ySync owns text insertion at priority 1000 and returns true
  // from handleTextInput. Trigger observers must run first, then return false so
  // the CRDT plugin still performs the actual edit.
  priority: 1100,

  addProseMirrorPlugins() {
    return [textTriggerPlugin(slashTriggerAtTextEnd, dispatchOpen, dispatchClose)]
  },
})

export default SlashCommand
