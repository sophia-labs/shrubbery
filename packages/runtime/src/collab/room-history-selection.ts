import type { Editor } from '@tiptap/core'
import {
  getRelativeSelection,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
  yUndoPluginKey,
  type ProsemirrorBinding,
} from '@tiptap/y-tiptap'
import { blockIndexAtPos, blockIndexById, getHiddenIndexSet, getOutlinerBlocks, getZoomedBlockId } from '@shrubbery/editor-kernel'
import type { UndoManager } from 'yjs'

type RelativeSelection = ReturnType<typeof getRelativeSelection>

function bindingFor(editor: Editor): ProsemirrorBinding | undefined {
  return ySyncPluginKey.getState(editor.state)?.binding
}

/** Keep a local selection with a room history item, without storing the
 * editor on the shared stack or creating another recording authority.
 * A selection belongs only to the view that made the edit. */
export function createHistorySelection(manager: UndoManager) {
  const selections = new WeakMap<object, RelativeSelection>()

  function observe(editor: Editor): void {
    const pending = new WeakMap<object, { previous?: object; selection: RelativeSelection }>()
    editor.on('beforeTransaction', ({ transaction, nextState }) => {
      if (!transaction.docChanged || transaction.getMeta('addToHistory') === false ||
          transaction.getMeta(ySyncPluginKey)?.isChangeOrigin) return
      const binding = bindingFor(editor)
      if (!binding) return
      // The stock yUndo plugin already mapped the pre-edit selection. A
      // subsequent BlockId transaction replaces that snapshot with the
      // post-split caret, so use the original view state in that case.
      const selection = nextState.doc === transaction.doc
        ? yUndoPluginKey.getState(nextState)?.prevSel
        : getRelativeSelection(binding, editor.state)
      if (selection?.type === 'text') pending.set(transaction, { previous: manager.undoStack.at(-1), selection })
    })
    editor.on('transaction', ({ transaction }) => {
      const before = pending.get(transaction)
      if (!before) return
      const item = manager.undoStack.at(-1)
      // Continuous typing coalesces into one history step. Keep its start.
      if (item && item !== before.previous) selections.set(item, before.selection)
    })
  }

  function replay(editor: Editor, action: 'undo' | 'redo'): void {
    const binding = bindingFor(editor)
    const current = binding && getRelativeSelection(binding, editor.state)
    const item = manager[action]()
    if (!item || !binding || editor.isDestroyed) return
    const inverse = (action === 'undo' ? manager.redoStack : manager.undoStack).at(-1)
    if (inverse && current?.type === 'text') selections.set(inverse, current)
    const target = selections.get(item)
    if (!target?.anchor || !target.head) return
    const { doc, type, mapping } = binding
    const from = relativePositionToAbsolutePosition(doc, type, target.anchor, mapping)
    const to = relativePositionToAbsolutePosition(doc, type, target.head, mapping)
    const state = editor.state
    // A remote deletion or newer zoom can invalidate a saved target.
    if (from === null || to === null || Math.min(from, to) < 0 || Math.max(from, to) > state.doc.content.size ||
        !state.doc.resolve(from).parent.inlineContent || !state.doc.resolve(to).parent.inlineContent) return
    const blocks = getOutlinerBlocks(state.doc)
    const zoom = getZoomedBlockId(state)
    const hidden = getHiddenIndexSet(blocks, zoom ? blockIndexById(blocks, zoom) : undefined)
    if (hidden.has(blockIndexAtPos(blocks, from)) || hidden.has(blockIndexAtPos(blocks, to))) return
    if (state.selection.anchor === from && state.selection.head === to) return
    const chain = editor.chain().setTextSelection({ from, to })
    if (editor.isFocused) chain.scrollIntoView()
    chain.run()
  }

  return { observe, replay }
}
