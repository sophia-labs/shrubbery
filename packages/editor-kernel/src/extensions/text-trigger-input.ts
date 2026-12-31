import type { ResolvedPos } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** Normalized insertion context shared by slash, tag, and wikilink triggers. */
export interface TextTriggerInputContext {
  readonly text: string
  readonly textBefore: string
  readonly parentStart: number
  readonly insertionFrom: number
}

// A link or chip occupies one document position. Dropping it shifts every
// later replacement range one character to the left. Soft breaks start a line.
function textBeforeCaret(pos: ResolvedPos): string {
  return pos.parent.textBetween(0, pos.parentOffset, '', leaf =>
    leaf.type.name === 'hardBreak' ? '\n' : '\uFFFC')
}

/**
 * Resolve the text that will precede an insertion without owning the insertion.
 *
 * Most typing is a collapsed TextSelection. Replacing text in one textblock is
 * equally well-defined and must keep autocomplete working. ProseMirror also
 * leaves an AllSelection after select-all/delete on an otherwise-empty document;
 * the next printable key creates a fresh paragraph, whose content begins at 1.
 */
export function resolveTextTriggerInput(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): TextTriggerInputContext | null {
  if (text.length === 0) return null
  const doc = view.state.doc
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  if ($from.parent === $to.parent && $from.parent.isTextblock) {
    return {
      text,
      textBefore: textBeforeCaret($from),
      parentStart: $from.start(),
      insertionFrom: from,
    }
  }
  if (from === 0 && to === doc.content.size) {
    return { text, textBefore: '', parentStart: 1, insertionFrom: 1 }
  }
  return null
}

interface TextTriggerMatch {
  readonly query: string
  readonly matchedText: string
  readonly startOffset: number
}

interface TextTriggerDetail {
  readonly query: string
  readonly matchedText: string
  readonly range: { from: number; to: number }
}

/** Slash commands and tags keep focus in the document while their menu is up.
 * Observe typing before ySync consumes it, then reconcile the actual caret on
 * edits that bypass text input. Merely visiting saved text never opens a menu. */
export function textTriggerPlugin(
  match: (text: string) => TextTriggerMatch | null,
  open: (view: EditorView, detail: TextTriggerDetail) => void,
  close: (view: EditorView) => void,
  anchor: 'before-input' | 'after-input' = 'before-input',
): Plugin {
  let lastInput: string | null = null
  let active: string | null = null
  let pendingInput = false

  const dismiss = (view: EditorView): void => {
    pendingInput = false
    active = null
    close(view)
  }

  const update = (view: EditorView, before: string, start: number, end: number): void => {
    const trigger = match(before)
    if (!trigger) {
      dismiss(view)
      return
    }
    const from = start + trigger.startOffset
    const signature = `${from}:${end}:${trigger.matchedText}`
    if (signature === active) return
    active = signature
    open(view, { query: trigger.query, matchedText: trigger.matchedText, range: { from, to: end } })
  }

  const observe = (view: EditorView, from: number, to: number, text: string): void => {
    const signature = `${from}:${to}:${text}`
    if (lastInput === signature) return
    lastInput = signature
    queueMicrotask(() => {
      if (lastInput === signature) lastInput = null
    })
    // Slash commands open at the original slash. A tag popup follows the
    // completed query, so its listener must see the committed caret, even if
    // suggestions resolve in a microtask before the DOM receives the text.
    if (anchor === 'after-input') {
      pendingInput = true
      return
    }
    const input = resolveTextTriggerInput(view, from, to, text)
    if (!input) {
      dismiss(view)
      return
    }
    update(view, input.textBefore + text, input.parentStart, input.insertionFrom + text.length)
  }

  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        observe(view, from, to, text)
        return false
      },
      handlePaste() {
        // ProseMirror dispatches the paste synchronously after these observers.
        pendingInput = true
        queueMicrotask(() => { pendingInput = false })
        return false
      },
      handleDOMEvents: {
        beforeinput(view, event) {
          const input = event as InputEvent
          if (input.inputType !== 'insertText' || !input.data) return false
          const { from, to } = view.state.selection
          observe(view, from, to, input.data)
          return false
        },
        blur(view) {
          if (active || pendingInput) dismiss(view)
          return false
        },
      },
      handleKeyDown(view, event) {
        if (event.key === 'Escape') dismiss(view)
        return false
      },
    },
    view() {
      return {
        update(view, previous) {
          if (!active && !pendingInput) return
          const { selection, doc } = view.state
          if (previous.doc.eq(doc)) {
            if (!previous.selection.eq(selection)) dismiss(view)
            return
          }
          pendingInput = false
          const { $from } = selection
          if (!selection.empty || !$from.parent.isTextblock) return dismiss(view)
          update(view, textBeforeCaret($from), $from.start(), selection.from)
        },
      }
    },
  })
}
