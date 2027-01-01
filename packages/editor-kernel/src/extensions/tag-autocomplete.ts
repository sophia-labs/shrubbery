/**
 * Pure event source for host-owned tag autocomplete.
 *
 * Garden's full TagSuggestion extension combines trigger detection, tag lookup,
 * and popup rendering. Shrubbery keeps the kernel pure: this extension only
 * detects heading-safe `#tag` text and dispatches structural DOM events. Runtime
 * glue owns lookup, dropdown UI, and commit.
 */

import { Extension } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'
import { shouldShowTagSuggestion } from '../tag-suggestions'
import { textTriggerPlugin } from './text-trigger-input'

export const OPEN_TAG_PICKER_EVENT = 'open-tag-picker'
export const CLOSE_TAG_PICKER_EVENT = 'close-tag-picker'

export interface TagPickerRange {
  readonly from: number
  readonly to: number
}

export interface OpenTagPickerDetail {
  readonly query: string
  readonly matchedText: string
  readonly range: TagPickerRange
}

function dispatchClose(view: EditorView): void {
  view.dom.ownerDocument.dispatchEvent(new CustomEvent(CLOSE_TAG_PICKER_EVENT))
}

function dispatchOpen(view: EditorView, detail: OpenTagPickerDetail): void {
  view.dom.ownerDocument.dispatchEvent(
    new CustomEvent<OpenTagPickerDetail>(OPEN_TAG_PICKER_EVENT, { detail }),
  )
}

function tagTriggerAtTextEnd(text: string): { matchedText: string; query: string; startOffset: number } | null {
  const match = /(?:^|\s)(#[^\s]*)$/.exec(text)
  const matchedText = match?.[1] ?? null
  if (!matchedText || !shouldShowTagSuggestion(matchedText)) return null
  return {
    matchedText,
    query: matchedText.slice(1),
    startOffset: text.length - matchedText.length,
  }
}

export const TagAutocomplete = Extension.create({
  name: 'tagAutocomplete',
  // Observe before Collaboration/ySync's priority-1000 input owner consumes
  // handleTextInput; return false so the CRDT plugin still performs the edit.
  priority: 1100,

  addProseMirrorPlugins() {
    return [textTriggerPlugin(tagTriggerAtTextEnd, dispatchOpen, dispatchClose, 'after-input')]
  },
})

export default TagAutocomplete
