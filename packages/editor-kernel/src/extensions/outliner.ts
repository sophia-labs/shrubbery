/**
 * TipTap Outliner Extension
 *
 * Provides full outliner functionality:
 * - Hierarchical indentation (Tab/Shift+Tab)
 * - When indenting a block, its children move with it
 * - Collapse/expand blocks to hide/show children
 * - Move a block and its subtree up/down among siblings
 *
 * "Children" are defined as: all subsequent blocks with indent > parent's indent,
 * until we hit a block with indent <= parent's indent.
 *
 * Keyboard shortcuts:
 * - Tab: Increase indent (with children)
 * - Shift+Tab: Decrease indent (with children)
 * - Cmd/Ctrl+.: Toggle collapse
 * - Cmd/Ctrl+ArrowUp / Cmd/Ctrl+ArrowDown: collapse / expand the current block
 * - Alt+Shift+ArrowUp / Alt+Shift+ArrowDown: move the current block subtree
 */

import { formatShortcutLabel, t } from '@shrubbery/nucleus'
import { Extension, type Editor } from '@tiptap/core'
import { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import {
  MAX_INDENT,
  OUTLINER_NODE_TYPES,
  blockHasChildren,
  blockIndexById,
  canIndentSubtree,
  computeOutlinerDecorations,
  findChildren,
  findParentIndex,
  foldedIndentTarget,
  getHiddenIndexSet,
  getIndent,
  getOutlinerBlocks,
  getSubtreeRange,
  isCollapsed,
  planMoveDown,
  planMoveUp,
  type OutlinerBlock,
} from '../outliner-tree'
import { getZoomedBlockId, setZoomMeta, zoomKey, type ZoomState } from './outliner-zoom'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    outliner: {
      increaseIndent: () => ReturnType
      decreaseIndent: () => ReturnType
      toggleCollapse: () => ReturnType
      toggleCollapseAt: (pos: number) => ReturnType
      expandBlock: () => ReturnType
      collapseBlock: () => ReturnType
      collapseAll: () => ReturnType
      expandAll: () => ReturnType
      moveBlockUp: () => ReturnType
      moveBlockDown: () => ReturnType
    }
  }
}

interface OutlinerDecorationState {
  readonly zoomId: string | null
  readonly positional: boolean
  readonly set: DecorationSet
}

const outlinerPluginKey = new PluginKey<OutlinerDecorationState>('outliner')

/**
 * Position just inside the closing token of a block's innermost textblock.
 *
 * For a plain paragraph/heading this is `blockStart + nodeSize - 1`. For a
 * container block such as a `listItem`, it descends into the last child so the
 * collapsed-count pill anchors inside the inner paragraph rather than below the
 * list item.
 */
export function innerTextEnd(doc: ProseMirrorNode, blockStart: number): number {
  let node = doc.nodeAt(blockStart)
  if (!node) return blockStart
  let start = blockStart
  while (!node.isTextblock && node.childCount > 0) {
    const lastChild = node.child(node.childCount - 1)
    let offset = 1
    for (let i = 0; i < node.childCount - 1; i++) offset += node.child(i).nodeSize
    start += offset
    node = lastChild
  }
  return start + node.nodeSize - 1
}

/**
 * Accessible state for a block's focusable fold control.
 */
export interface FoldButtonState {
  hasChildren: boolean
  expanded: boolean
  label: string
}

export function foldButtonState(blocks: OutlinerBlock[], index: number): FoldButtonState {
  const hasChildren = blockHasChildren(blocks, index)
  const expanded = !(hasChildren && isCollapsed(blocks[index].node))
  return {
    hasChildren,
    expanded,
    label: expanded ? 'Collapse block' : 'Expand block',
  }
}

/**
 * Find the outliner block containing the selection.
 * Walks up the tree to find a direct child of the document.
 * This handles cases where the cursor is inside a paragraph within a listItem.
 *
 * Returns { depth, node } or null if no outliner block found.
 */
function findOutlinerBlockAtSelection(
  $from: { depth: number; node: (depth: number) => ProseMirrorNode }
): { depth: number; node: ProseMirrorNode } | null {
  let targetDepth = $from.depth
  let node = $from.node(targetDepth)

  // Walk up until we find a node whose parent is the doc
  while (targetDepth > 1) {
    const parent = $from.node(targetDepth - 1)
    if (parent.type.name === 'doc') {
      break
    }
    targetDepth--
    node = $from.node(targetDepth)
  }

  if (!OUTLINER_NODE_TYPES.includes(node.type.name)) {
    return null
  }

  return { depth: targetDepth, node }
}

/**
 * Get all top-level outliner blocks that overlap with a position range.
 * Used for multi-block selection operations (Tab/Shift+Tab on a range selection).
 * Unlike findOutlinerBlockAtSelection, this returns ALL blocks in the range,
 * not just the one at the cursor.
 */
function getTopLevelBlocksInRange(
  doc: ProseMirrorNode,
  from: number,
  to: number
): Array<{ pos: number; node: ProseMirrorNode }> {
  const blocks: Array<{ pos: number; node: ProseMirrorNode }> = []
  doc.nodesBetween(from, to, (node, pos, parent) => {
    if (parent === doc && OUTLINER_NODE_TYPES.includes(node.type.name)) {
      blocks.push({ pos, node })
      return false // Don't descend into this node's children
    }
    return true
  })
  return blocks
}

/** Keep the original id attached to its content at the start of a block.
 * A split inside an expanded parent adds its first child. A same-level
 * sibling there would silently take ownership of its existing children.
 * Folded parents get a visible sibling after the entire subtree. */
function enterInOutline(editor: Editor): boolean {
  const { state, view } = editor
  const { empty, $from } = state.selection
  if (!editor.isEditable || view.composing || !empty || !$from.depth) return false
  const node = $from.node(1)
  const list = node.type.name === 'listItem'
  if (list) {
    if ($from.depth !== 2 || $from.parent.type.name !== 'paragraph' || node.childCount !== 1) return false
  } else if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return false
  const pos = $from.before(1)
  const before = $from.parentOffset === 0 && $from.parent.content.size > 0

  const blocks = getOutlinerBlocks(state.doc)
  const index = blocks.findIndex(block => block.pos === pos)
  if (index < 0) return false
  const parent = blocks[index]
  const zoomId = getZoomedBlockId(state)
  const focusedRoot = zoomId !== null && zoomId === node.attrs['data-block-id']
  const hasChildren = blockHasChildren(blocks, index)
  if (!before && !hasChildren && !focusedRoot) return false
  const sibling = before || (hasChildren && isCollapsed(node)) || parent.indent >= MAX_INDENT
  const boundary = before ? parent.pos : sibling ? getSubtreeRange(blocks, index).to : parent.end
  const indent = sibling ? parent.indent : hasChildren ? blocks[index + 1].indent : parent.indent + 1
  // Keep marks, hard breaks and inline atoms in the new block. Do not
  // normalize spacing around the split or rebuild the rest of the branch.
  const suffix = before ? null : $from.parent.content.cut($from.parentOffset)
  const paragraph = state.schema.nodes.paragraph.create(list ? null : { indent }, suffix)
  const next = list
    ? node.type.create({ listType: node.attrs.listType, indent, checked: false }, paragraph)
    : paragraph
  const tr = state.tr
  // A focused leaf can retain a fold from an earlier child. Its first
  // new child must be visible before the next keystroke arrives.
  if (!sibling && isCollapsed(node)) tr.setNodeMarkup(pos, null, { ...node.attrs, collapsed: false })
  if (suffix?.size) tr.delete($from.pos, $from.end())
  const at = tr.mapping.map(boundary)
  tr.insert(at, next)
  tr.setSelection(Selection.near(tr.doc.resolve(at)))

  // A sibling cannot be seen in a view focused on the original parent.
  // Return to its enclosing branch, unless that branch is itself folded.
  if (sibling && focusedRoot) {
    const outer = findParentIndex(blocks, index)
    if (outer >= 0 && isCollapsed(blocks[outer].node)) {
      view.dispatch(tr)
      editor.commands.zoomIntoCurrent()
      return true
    }
    setZoomMeta(tr, { blockId: outer < 0 ? null : blocks[outer].node.attrs['data-block-id'] ?? null })
  }
  view.dispatch(tr.scrollIntoView())
  return true
}

/** Native joins operate on document order, even across display:none
 * blocks. Join simple prose to the visible parent or expose the hidden
 * neighbor first. Never merge with a block outside the current zoom. */
function revealBeforeJoin(editor: Editor, direction: -1 | 1): boolean {
  const { state, view } = editor
  const { empty, $from } = state.selection
  if (!editor.isEditable || view.composing || !empty || !$from.depth) return false
  const node = $from.node(1)
  if (node.type.name === 'listItem') {
    if ($from.depth !== 2 || $from.parent.type.name !== 'paragraph') return false
  } else if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return false
  const pos = $from.before(1)
  if (direction < 0 ? $from.pos !== pos + $from.depth : $from.pos !== $from.end()) return false
  if (direction > 0 && $from.pos !== innerTextEnd(state.doc, pos)) return false

  const blocks = getOutlinerBlocks(state.doc)
  const index = blocks.findIndex(block => block.pos === pos)
  const neighbor = index + direction
  if (index < 0 || !blocks[neighbor]) return false
  if (direction < 0 ? blocks[neighbor].end !== pos : blocks[neighbor].pos !== blocks[index].end) return false
  const zoomId = getZoomedBlockId(state)
  const zoom = zoomId ? blockIndexById(blocks, zoomId) : -1
  if (zoom >= 0 && (neighbor < zoom || neighbor > getSubtreeRange(blocks, zoom).endIndex)) return true
  const hidden = getHiddenIndexSet(blocks, zoom)
  if (!hidden.has(neighbor)) return false
  let parent = neighbor
  while (hidden.has(parent)) parent = findParentIndex(blocks, parent)
  if (parent < 0 || !isCollapsed(blocks[parent].node)) return true
  const target = blocks[parent]
  // Only remove an ordinary paragraph without children or authored
  // metadata. A blank sibling returns to the visible parent's end.
  const plain = node.type.name === 'paragraph' && !blockHasChildren(blocks, index) &&
    node.sameMarkup(node.type.create({ indent: node.attrs.indent, 'data-block-id': node.attrs['data-block-id'] })) &&
    (!node.childCount || (node.childCount === 1 && node.firstChild?.isText && !node.firstChild.marks.length))
  if (direction < 0 && plain && target.indent === blocks[index].indent &&
      (target.node.type.name === 'paragraph' || !node.childCount)) {
    const join = innerTextEnd(state.doc, target.pos)
    const tr = state.tr.delete(pos, blocks[index].end)
    if (node.childCount) tr.insert(join, node.content)
    tr.setSelection(Selection.near(tr.doc.resolve(join)))
    view.dispatch(tr.scrollIntoView())
    return true
  }
  editor.commands.toggleCollapseAt(target.pos)
  return true
}

export const Outliner = Extension.create({
  name: 'outliner',

  addGlobalAttributes() {
    return [
      {
        types: OUTLINER_NODE_TYPES,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const indent = element.getAttribute('data-indent')
              return indent ? parseInt(indent, 10) : 0
            },
            renderHTML: (attributes) => {
              const indent = attributes.indent as number
              if (!indent || indent <= 0) return {}
              return { 'data-indent': indent }
            },
          },
          collapsed: {
            default: false,
            parseHTML: (element) => element.getAttribute('data-collapsed') === 'true',
            renderHTML: (attributes) => {
              if (!attributes.collapsed) return {}
              return { 'data-collapsed': 'true' }
            },
          },
        },
      },
    ]
  },

  addCommands() {
    return {
      increaseIndent:
        () =>
        ({ editor, tr, state, dispatch }) => {
          if (!editor.isEditable) return false
          const { $from, $to, empty } = state.selection

          if (!empty) {
            // Multi-block selection: indent each selected block individually.
            // No child cascade — the user selected exactly what they want indented.
            const selected = getTopLevelBlocksInRange(state.doc, $from.pos, $to.pos)
            if (!selected.length || selected.some(block => getIndent(block.node) >= MAX_INDENT)) return false
            if (dispatch) {
              const blocks = getOutlinerBlocks(state.doc)
              const receiver = foldedIndentTarget(blocks, blocks.findIndex(block => block.pos === selected[0].pos))
              if (receiver) tr.setNodeMarkup(receiver.pos, null, { ...receiver.node.attrs, collapsed: false })
              for (const { pos, node } of selected) {
                tr.setNodeMarkup(pos, null, { ...node.attrs, indent: getIndent(node) + 1 })
              }
              dispatch(tr)
            }
            return true
          }

          // Cursor (empty selection): cascade — parent block moves with its children
          const target = findOutlinerBlockAtSelection($from)
          if (!target) return false

          const parentPos = $from.before(target.depth)
          const blocks = getOutlinerBlocks(state.doc)
          const index = blocks.findIndex(block => block.pos === parentPos)
          if (!canIndentSubtree(blocks, index)) return false

          if (dispatch) {
            const receiver = foldedIndentTarget(blocks, index)
            if (receiver) tr.setNodeMarkup(receiver.pos, null, { ...receiver.node.attrs, collapsed: false })
            const { endIndex } = getSubtreeRange(blocks, index)
            for (let i = endIndex; i >= index; i--) {
              const block = blocks[i]
              tr.setNodeMarkup(block.pos, null, { ...block.node.attrs, indent: block.indent + 1 })
            }
            dispatch(tr)
          }

          return true
        },

      decreaseIndent:
        () =>
        ({ editor, tr, state, dispatch }) => {
          if (!editor.isEditable) return false
          const { $from, $to, empty } = state.selection

          if (!empty) {
            // Multi-block selection: dedent each selected block individually.
            // No child cascade — the user selected exactly what they want dedented.
            const blocks = getTopLevelBlocksInRange(state.doc, $from.pos, $to.pos)
            if (blocks.length === 0) return false

            let changed = false
            for (const { pos, node } of blocks) {
              const currentIndent = getIndent(node)
              if (currentIndent > 0) {
                if (dispatch) {
                  tr.setNodeMarkup(pos, null, {
                    ...node.attrs,
                    indent: currentIndent - 1,
                  })
                }
                changed = true
              }
            }

            if (changed && dispatch) dispatch(tr)
            return changed
          }

          // Cursor (empty selection): cascade — parent block moves with its children
          const target = findOutlinerBlockAtSelection($from)
          if (!target) return false

          const { depth: targetDepth, node } = target
          const currentIndent = getIndent(node)
          if (currentIndent <= 0) {
            return false
          }

          if (dispatch) {
            const parentPos = $from.before(targetDepth)
            const children = findChildren(state.doc, parentPos, currentIndent)

            // Update parent
            tr.setNodeMarkup(parentPos, null, {
              ...node.attrs,
              indent: currentIndent - 1,
            })

            // Update children - iterate in reverse to maintain positions
            for (let i = children.length - 1; i >= 0; i--) {
              const child = children[i]
              const childIndent = getIndent(child.node)

              if (childIndent > 0) {
                tr.setNodeMarkup(child.pos, null, {
                  ...child.node.attrs,
                  indent: childIndent - 1,
                })
              }
            }

            dispatch(tr)
          }

          return true
        },

      toggleCollapse:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && changeFold(state, tr, dispatch, 'toggle'),

      toggleCollapseAt:
        (pos: number) =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && changeFold(state, tr, dispatch, 'toggle', pos),

      expandBlock:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && changeFold(state, tr, dispatch, 'expand'),

      collapseBlock:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && changeFold(state, tr, dispatch, 'collapse'),

      collapseAll:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && setCollapsedAll(state, tr, dispatch, true),

      expandAll:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && setCollapsedAll(state, tr, dispatch, false),

      moveBlockUp:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && moveBlock(state, tr, dispatch, 'up'),

      moveBlockDown:
        () =>
        ({ editor, tr, state, dispatch }) =>
          editor.isEditable && moveBlock(state, tr, dispatch, 'down'),
    }
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => enterInOutline(editor),
      Backspace: ({ editor }) => revealBeforeJoin(editor, -1),
      Delete: ({ editor }) => revealBeforeJoin(editor, 1),
      Tab: ({ editor }) => {
        if (editor.isActive('codeBlock') || editor.isActive('table')) {
          return false
        }
        return editor.commands.increaseIndent()
      },
      'Shift-Tab': ({ editor }) => {
        if (editor.isActive('codeBlock') || editor.isActive('table')) {
          return false
        }
        return editor.commands.decreaseIndent()
      },
      'Mod-.': ({ editor }) => editor.commands.toggleCollapse(),
      'Mod-ArrowUp': ({ editor }) => editor.commands.collapseBlock(),
      'Mod-ArrowDown': ({ editor }) => editor.commands.expandBlock(),
      'Alt-Shift-ArrowUp': ({ editor }) => editor.commands.moveBlockUp(),
      'Alt-Shift-ArrowDown': ({ editor }) => editor.commands.moveBlockDown(),
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<OutlinerDecorationState>({
        key: outlinerPluginKey,
        state: {
          init: (_, state) => buildOutlinerDecorations(state.doc, getZoomedBlockId(state)),
          apply(tr, previous) {
            const zoom = tr.getMeta(zoomKey) as ZoomState | undefined
            const zoomId = zoom ? zoom.blockId : previous.zoomId
            if (zoomId === previous.zoomId) {
              if (!tr.docChanged) return previous
              // Plain inline edits only move existing controls. Rebuild when
              // a table or other unkeyed control uses a position as its key.
              if (!previous.positional && isInlineReplacement(tr)) {
                return { ...previous, set: previous.set.map(tr.mapping, tr.doc) }
              }
            }
            return buildOutlinerDecorations(tr.doc, zoomId)
          },
        },
        props: { decorations: state => outlinerPluginKey.getState(state)?.set },
        view(view) {
          // Changing permissions reuses existing widgets.
          let editable = view.editable
          return {
            update(next) {
              if (editable === next.editable) return
              editable = next.editable
              for (const fold of next.dom.querySelectorAll<HTMLButtonElement>('.outliner-fold-button')) {
                fold.disabled = !editable
              }
              for (const bullet of next.dom.querySelectorAll<HTMLButtonElement>('.outliner-node-button')) {
                updateBulletAccess(bullet, editable)
              }
            },
          }
        },
      }),
    ]
  },
})

function updateBulletAccess(button: HTMLButtonElement, editable: boolean): void {
  button.setAttribute('draggable', String(editable))
  button.title = editable
    ? t('editor.bulletTitle', { shortcut: formatShortcutLabel('Shift+F10') })
    : t('Block actions')
}

function isInlineReplacement(tr: Transaction): boolean {
  const step = tr.steps[0]
  if (tr.steps.length !== 1 || !(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false
  const from = tr.before.resolve(step.from)
  return from.parent.isTextblock && from.sameParent(tr.before.resolve(step.to))
}

function buildOutlinerDecorations(doc: ProseMirrorNode, zoomId: string | null): OutlinerDecorationState {
  const blocks = getOutlinerBlocks(doc)
  const decorations: Decoration[] = []

  blocks.forEach((block, index) => {
    const { hasChildren, expanded, label } = foldButtonState(blocks, index)
    const id = block.node.attrs['data-block-id'] || String(block.pos)
    decorations.push(Decoration.widget(block.pos + 1, (view, getPos) => {
      const control = document.createElement('span')
      control.className = 'outliner-control'
      control.setAttribute('contenteditable', 'false')
      control.setAttribute('role', 'group')
      control.setAttribute('aria-label', 'Block controls')
      if (!block.node.attrs['data-block-id']) control.dataset.outlinerPos = String(block.pos)
      control.addEventListener('keydown', event => event.stopPropagation())
      if (hasChildren) {
        const fold = document.createElement('button')
        fold.type = 'button'
        fold.className = 'outliner-fold-button'
        fold.disabled = !view.editable
        fold.setAttribute('aria-expanded', String(expanded))
        fold.setAttribute('aria-label', label)
        fold.title = label
        fold.setAttribute('contenteditable', 'false')
        fold.addEventListener('mousedown', event => event.preventDefault())
        fold.addEventListener('keydown', event => {
          if (!['Enter', ' ', 'Spacebar'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          fold.click()
        })
        fold.addEventListener('click', event => {
          event.preventDefault()
          event.stopPropagation()
          if (!view.editable) return
          const pos = block.node.attrs['data-block-id']
            ? getOutlinerBlocks(view.state.doc).find(b => b.node.attrs['data-block-id'] === id)?.pos
            : block.pos
          if (pos === undefined || !changeFold(view.state, view.state.tr, tr => view.dispatch(tr), 'toggle', pos)) return
          if (event.detail === 0) {
            refocusFoldButtonAt(view, pos)
            // Collaboration can replace the decoration once more as
            // the collapse/selection transaction settles.
            queueMicrotask(() => refocusFoldButtonAt(view, pos))
          }
        })
        control.append(fold)
      }
      const node = document.createElement('button')
      node.type = 'button'
      node.className = 'outliner-node-button block-drag-handle'
      updateBulletAccess(node, view.editable)
      node.setAttribute('contenteditable', 'false')
      node.setAttribute('aria-label', 'Block actions; drag to move')
      node.setAttribute('aria-haspopup', 'menu')
      node.setAttribute('aria-expanded', 'false')
      node.setAttribute('aria-keyshortcuts', 'Shift+F10')
      node.addEventListener('contextmenu', event => {
        event.preventDefault()
        event.stopPropagation()
        node.click()
      })
      node.addEventListener('keydown', event => {
        if (!['Enter', ' ', 'Spacebar', 'ContextMenu'].includes(event.key)
          && !(event.shiftKey && event.key === 'F10')) return
        event.preventDefault()
        event.stopPropagation()
        node.click()
      })
      node.addEventListener('click', event => {
        if (event.shiftKey || event.metaKey || event.ctrlKey) return
        event.preventDefault()
        event.stopPropagation()
        node.dispatchEvent(new CustomEvent('mn-outliner-menu-request', {
          bubbles: true, composed: true, detail: { blockId: block.node.attrs['data-block-id'] ?? null, blockPos: (getPos() ?? block.pos + 1) - 1 },
        }))
      })
      control.append(node)
      return control
    }, { side: -2, key: `control-${id}-${hasChildren}-${expanded}`, ignoreSelection: true }))
  })

  const zoom = zoomId ? blockIndexById(blocks, zoomId) : -1
  for (const decoration of computeOutlinerDecorations(blocks, zoom)) {
    decorations.push(
      Decoration.node(decoration.from, decoration.to, {
        class: `outliner-${decoration.kind}`,
      }),
    )

    if (decoration.kind === 'collapsed' && decoration.count && decoration.count > 0) {
      const count = decoration.count
      decorations.push(
        Decoration.widget(
          innerTextEnd(doc, decoration.from),
          () => {
            const pill = document.createElement('span')
            pill.className = 'outliner-collapsed-count'
            pill.setAttribute('contenteditable', 'false')
            pill.textContent = String(count)
            pill.title = `${count} hidden ${count === 1 ? 'block' : 'blocks'}`
            return pill
          },
          { side: 1, key: `cc-${decoration.from}-${count}`, ignoreSelection: true },
        ),
      )
    }
  }

  return {
    zoomId,
    positional: blocks.some(block => !block.node.attrs['data-block-id']),
    set: DecorationSet.create(doc, decorations),
  }
}

/** Fold buttons, the keyboard and host commands must keep the same visible
 * typing target. A ranged selection can extend into a child even when the
 * command starts at the parent. */
function changeFold(
  state: EditorState,
  tr: Transaction,
  dispatch: ((tr: Transaction) => void) | undefined,
  action: 'toggle' | 'collapse' | 'expand',
  pos?: number,
): boolean {
  const { $from } = state.selection
  if (pos === undefined) {
    if (!$from.depth) return false
    pos = $from.before(1)
  }
  const blocks = getOutlinerBlocks(state.doc)
  const index = blocks.findIndex(block => block.pos === pos)
  if (index < 0) return false
  const { node, end } = blocks[index]
  // A saved fold can remain after its last child moves away. Allow the
  // explicit expand command to clear it, but never create a leaf fold.
  if (action !== 'expand' && !blockHasChildren(blocks, index)) return false
  const collapsed = action === 'toggle' ? !isCollapsed(node) : action === 'collapse'
  if (collapsed === isCollapsed(node)) return false
  if (!dispatch) return true

  tr.setNodeMarkup(pos, null, { ...node.attrs, collapsed })
  if (collapsed && state.selection.to > end && state.selection.from < getSubtreeRange(blocks, index).to) {
    tr.setSelection(Selection.near(tr.doc.resolve(innerTextEnd(tr.doc, pos))))
  }
  dispatch(tr)
  return true
}

function refocusFoldButtonAt(view: { nodeDOM: (pos: number) => Node | null; isDestroyed?: boolean }, pos: number): void {
  if (view.isDestroyed) return
  const dom = view.nodeDOM(pos)
  const root = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null)
  root?.querySelector<HTMLElement>('.outliner-fold-button')?.focus()
}

/**
 * Collapse or expand every block in the current view. When zoomed, folding
 * ancestors outside the view would hide even the focused subtree's root.
 */
export function setCollapsedAll(
  state: EditorState,
  tr: Transaction,
  dispatch: ((tr: Transaction) => void) | undefined,
  collapsed: boolean,
): boolean {
  const blocks = getOutlinerBlocks(state.doc)
  const zoomId = getZoomedBlockId(state)
  const zoom = zoomId ? blockIndexById(blocks, zoomId) : -1
  const start = zoom < 0 ? 0 : zoom
  const end = zoom < 0 ? blocks.length - 1 : getSubtreeRange(blocks, zoom).endIndex
  let changed = false
  let caretParent: number | null = null
  for (let i = start; i <= end; i++) {
    const block = blocks[i]
    if (collapsed && !blockHasChildren(blocks, i)) continue
    if (isCollapsed(block.node) === collapsed) continue
    if (!dispatch) return true
    // The first folding ancestor remains visible. Never leave the next
    // keystroke targeting a hidden descendant.
    if (collapsed && caretParent === null && state.selection.to > block.end
      && state.selection.from < getSubtreeRange(blocks, i).to) caretParent = block.pos
    tr.setNodeMarkup(block.pos, null, { ...block.node.attrs, collapsed })
    changed = true
  }
  if (caretParent !== null) tr.setSelection(Selection.near(tr.doc.resolve(innerTextEnd(tr.doc, caretParent))))
  if (changed && dispatch) dispatch(tr)
  return changed
}

/**
 * Move the current block together with its subtree, swapping it with the
 * adjacent sibling subtree. Block IDs and attrs are preserved because this moves
 * existing slices instead of rebuilding nodes.
 */
export function moveBlock(
  state: EditorState,
  tr: Transaction,
  dispatch: ((tr: Transaction) => void) | undefined,
  direction: 'up' | 'down',
): boolean {
  const { $from } = state.selection
  const target = findOutlinerBlockAtSelection($from)
  if (!target) return false

  const parentPos = $from.before(target.depth)
  const blocks = getOutlinerBlocks(state.doc)
  const index = blocks.findIndex((block) => block.pos === parentPos)
  if (index === -1) return false

  const plan = direction === 'up' ? planMoveUp(blocks, index) : planMoveDown(blocks, index)
  if (!plan) return false

  if (dispatch) {
    const { source, target: sibling } = plan
    const sourceSlice = state.doc.slice(source.from, source.to)
    const siblingSlice = state.doc.slice(sibling.from, sibling.to)

    if (direction === 'up') {
      tr.replaceWith(sibling.from, source.to, sourceSlice.content.append(siblingSlice.content))
      const delta = sibling.from - source.from
      tr.setSelection(Selection.near(tr.doc.resolve($from.pos + delta)))
    } else {
      tr.replaceWith(source.from, sibling.to, siblingSlice.content.append(sourceSlice.content))
      const delta = sibling.to - source.to
      tr.setSelection(Selection.near(tr.doc.resolve($from.pos + delta)))
    }

    dispatch(tr)
  }

  return true
}
