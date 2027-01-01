/**
 * TipTap Flat List Item Extension
 *
 * A custom list item node that exists at the document root level (not nested
 * inside bulletList/orderedList containers). This enables the Outliner model
 * where hierarchy is expressed via data-indent attributes, not DOM nesting.
 *
 * Attributes:
 * - listType: 'bullet' | 'ordered' | 'task' - determines visual rendering
 * - indent: 0-6 - hierarchy level (managed by Outliner extension)
 * - checked: boolean - for task items
 *
 * Visual rendering is handled by CSS based on these attributes.
 * Tab/Shift-Tab indentation is handled by the Outliner extension.
 */

import { formatShortcutLabel, t } from '@shrubbery/nucleus'
import { InputRule, Node, mergeAttributes, type Command } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { NodeView as PMNodeView } from '@tiptap/pm/view'
import { getOutlinerBlocks, getSubtreeRange, isCollapsed, outlinerLabelText } from '../outliner-tree'

export interface ListItemOptions {
  HTMLAttributes: Record<string, unknown>
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    listItem: {
      /**
       * Toggle a bullet list item
       */
      toggleBulletItem: () => ReturnType
      /**
       * Toggle an ordered list item
       */
      toggleOrderedItem: () => ReturnType
      /**
       * Toggle a task item
       */
      toggleTaskItem: () => ReturnType
      /**
       * Set the list type of current item
       */
      setListType: (listType: 'bullet' | 'ordered' | 'task') => ReturnType
      /**
       * Toggle the checked state of a task item
       */
      toggleChecked: () => ReturnType
    }
  }
}

type FlatListType = 'bullet' | 'ordered' | 'task'

/** The top-level block owns its id, tags, source anchors and outline position.
 * The nested paragraph keeps paragraph-only formatting such as alignment. */
function wrapParagraph(paragraph: ProseMirrorNode, listType: FlatListType, checked = false): ProseMirrorNode {
  const type = paragraph.type.schema.nodes.listItem
  const inner = { ...paragraph.attrs }
  for (const name of Object.keys(type.spec.attrs ?? {})) delete inner[name]
  return type.create(
    { ...paragraph.attrs, listType, checked },
    paragraph.type.create(inner, paragraph.content, paragraph.marks),
  )
}

function unwrapItem(item: ProseMirrorNode) {
  // Preserve all children, including code and quotes after the leading block.
  const first = item.firstChild!
  const attrs = { ...first.attrs }
  for (const [name, value] of Object.entries(item.attrs)) {
    if (name in attrs && value != null) attrs[name] = value
  }
  return item.content.replaceChild(0, first.type.create(attrs, first.content, first.marks))
}

/** Wrap a selection, switch its kind, or unwrap it if every item already matches. */
function toggleList(listType: FlatListType): Command {
  return ({ state, tr }) => {
    const selection = state.selection
    const blocks: Array<{ pos: number; node: ProseMirrorNode }> = []
    state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
      if (node.type.name === 'paragraph' || node.type.name === 'listItem') blocks.push({ pos, node })
      return false // Direct document children only.
    })
    if (blocks.length === 0) return false
    const unwrap = blocks.every(({ node }) => node.type.name === 'listItem' && node.attrs.listType === listType)

    // Work from the end, so earlier positions stay valid. Wrapping adds one
    // position inside the item and two beyond it. Removing the wrapper reverses
    // that shift, even in a backwards selection spanning unconverted headings.
    let { anchor, head } = selection
    for (const { node, pos } of blocks.reverse()) {
      if (unwrap) {
        tr.replaceWith(pos, pos + node.nodeSize, unwrapItem(node))
      } else if (node.type.name === 'paragraph') {
        tr.replaceWith(pos, pos + node.nodeSize, wrapParagraph(node, listType))
      } else {
        if (node.attrs.listType !== listType) {
          tr.setNodeMarkup(pos, null, { ...node.attrs, listType, checked: false })
        }
        continue
      }
      const shift = unwrap ? -1 : 1
      const move = (point: number): number =>
        point <= pos ? point : point + (point < pos + node.nodeSize ? shift : 2 * shift)
      anchor = move(anchor)
      head = move(head)
    }
    if (selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, anchor, head))
    return true
  }
}

function emptyItem(item: ProseMirrorNode): boolean {
  // textContent omits links and other atoms. A link-only task has content.
  return item.childCount === 1 && item.firstChild?.type.name === 'paragraph' && item.firstChild.content.size === 0
}

export const ListItem = Node.create<ListItemOptions>({
  name: 'listItem',

  group: 'block',

  // Rich content: paragraphs, headings, code blocks, blockquotes
  // Explicitly excludes listItem to prevent structural nesting
  // (nesting is via indent attribute, not DOM structure)
  content: '(paragraph | heading | codeBlock | blockquote)+',

  // Keeps node identity when content changes
  defining: true,

  addOptions() {
    return {
      HTMLAttributes: {},
    }
  },

  addAttributes() {
    return {
      listType: {
        default: 'bullet',
        parseHTML: (element) => {
          // Check data attribute first
          const dataType = element.getAttribute('data-list-type')
          if (dataType) return dataType

          // Infer from parent for legacy nested lists
          const parent = element.parentElement
          if (parent?.tagName === 'OL') return 'ordered'
          if (parent?.getAttribute('data-type') === 'taskList') return 'task'
          return 'bullet'
        },
        renderHTML: (attributes) => ({
          'data-list-type': attributes.listType,
        }),
      },
      indent: {
        default: 0,
        parseHTML: (element) => {
          const indent = element.getAttribute('data-indent')
          return indent ? parseInt(indent, 10) : 0
        },
        renderHTML: (attributes) => {
          if (!attributes.indent || attributes.indent <= 0) return {}
          return { 'data-indent': attributes.indent }
        },
      },
      checked: {
        default: false,
        parseHTML: (element) => {
          return element.getAttribute('data-checked') === 'true'
        },
        renderHTML: (attributes) => {
          if (!attributes.checked) return {}
          return { 'data-checked': 'true' }
        },
      },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'li',
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)

    // For task items, render with checkbox
    if (node.attrs.listType === 'task') {
      return [
        'li',
        attrs,
        [
          'label',
          { contenteditable: 'false' },
          [
            'input',
            {
              type: 'checkbox',
              checked: node.attrs.checked ? 'checked' : null,
            },
          ],
        ],
        ['div', { class: 'list-item-content' }, 0],
      ]
    }

    // For bullet/ordered items, content is direct child
    return ['li', attrs, 0]
  },

  addCommands() {
    return {
      toggleBulletItem: () => toggleList('bullet'),
      toggleOrderedItem: () => toggleList('ordered'),
      toggleTaskItem: () => toggleList('task'),

      setListType:
        (listType) =>
        ({ commands }) => {
          return commands.updateAttributes('listItem', { listType })
        },

      toggleChecked:
        () =>
        ({ editor, state, tr }) => {
          const { $from, empty } = state.selection
          if (!editor.isEditable || !empty || !$from.depth) return false
          const item = $from.node(1)
          if (item.type.name !== 'listItem' || item.attrs.listType !== 'task') return false
          tr.setNodeMarkup($from.before(1), null, { ...item.attrs, checked: !item.attrs.checked })
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      // Shift+Enter remains the line break. Other contexts retain their
      // native shortcuts, including tables, code blocks and nested quotes.
      'Mod-Enter': ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!editor.isEditable || !empty || $from.parent.type.name !== 'paragraph' || editor.isActive('code')) return false
        if ($from.depth === 1) return editor.commands.toggleTaskItem()
        return $from.depth === 2 && editor.commands.toggleChecked()
      },

      // Enter: Create new list item with same type and indent
      Enter: ({ editor }) => {
        if (!editor.isActive('listItem')) {
          return false
        }

        const { state } = editor
        const { $from, $to: _$to } = state.selection

        // Find the listItem
        let listItemDepth = -1
        for (let d = $from.depth; d >= 1; d--) {
          if ($from.node(d).type.name === 'listItem') {
            listItemDepth = d
            break
          }
        }
        if (listItemDepth === -1) return false

        const listItem = $from.node(listItemDepth)
        const { listType, indent } = listItem.attrs

        // If list item is empty, convert to paragraph
        if (emptyItem(listItem)) {
          // Use the appropriate toggle based on current type
          if (listType === 'bullet') return editor.commands.toggleBulletItem()
          if (listType === 'ordered') return editor.commands.toggleOrderedItem()
          if (listType === 'task') return editor.commands.toggleTaskItem()
          return false
        }

        // Get content after cursor to move to new list item
        const listItemEnd = $from.after(listItemDepth)

        // Find the paragraph within the list item
        let paragraphDepth = -1
        for (let d = $from.depth; d > listItemDepth; d--) {
          if ($from.node(d).type.name === 'paragraph') {
            paragraphDepth = d
            break
          }
        }
        if (paragraphDepth === -1) return false

        const paragraphEnd = $from.end(paragraphDepth)

        // Capture the inline content after the cursor as a FRAGMENT (not text),
        // so marks and inline atoms are carried into the new list item rather
        // than flattened to plain text or dropped.
        const paragraphStartPos = $from.start(paragraphDepth)
        const fragmentAfter = $from.node(paragraphDepth).content.cut($from.pos - paragraphStartPos)

        // Build transaction
        const tr = state.tr

        // Delete the content after the cursor in the current paragraph; it moves
        // to the new list item.
        if ($from.pos < paragraphEnd) {
          tr.delete($from.pos, paragraphEnd)
        }

        // Create new list item carrying the preserved fragment.
        const newParagraph = state.schema.nodes.paragraph.create(
          null,
          fragmentAfter.size > 0 ? fragmentAfter : null
        )
        const newListItem = state.schema.nodes.listItem.create(
          { listType, indent, checked: false },
          newParagraph
        )

        // Insert after current list item (position adjusted for deletion)
        const deleteLength = paragraphEnd - $from.pos
        let insertPos = listItemEnd - deleteLength

        // If the item is collapsed, its descendants are hidden from layout. A
        // new same-indent sibling must land after the whole hidden subtree.
        if (isCollapsed(listItem)) {
          const listItemPos = $from.before(listItemDepth)
          const blocks = getOutlinerBlocks(state.doc)
          const index = blocks.findIndex((block) => block.pos === listItemPos)
          if (index !== -1) {
            const { to } = getSubtreeRange(blocks, index)
            if (to > listItemEnd) insertPos = to - deleteLength
          }
        }
        tr.insert(insertPos, newListItem)

        // Move cursor to start of new list item's paragraph
        const newCursorPos = insertPos + 2 // +1 listItem open, +1 paragraph open
        tr.setSelection(Selection.near(tr.doc.resolve(newCursorPos)))

        editor.view.dispatch(tr)
        return true
      },

      // Shift+Enter: Insert soft line break (hard break) within the list item
      'Shift-Enter': ({ editor }) => {
        // Check if we're in a listItem
        if (!editor.isActive('listItem')) {
          return false
        }
        // Insert a hard break instead of splitting the block
        return editor.commands.setHardBreak()
      },

      // Backspace: handle list item unwrap AND joining paragraph into list item above
      Backspace: ({ editor }) => {
        const { state } = editor
        const { $from, empty } = state.selection

        if (!empty) return false

        // Case 1: Cursor at start of a paragraph that follows a listItem
        // (backspacing INTO a list item from below)
        for (let depth = $from.depth; depth >= 1; depth--) {
          const node = $from.node(depth)
          const parent = depth > 1 ? $from.node(depth - 1) : state.doc

          if (node.type.name === 'paragraph' && parent.type.name === 'doc') {
            // Check if we're at the very start of this paragraph
            const paragraphStart = $from.before(depth)
            if ($from.pos !== paragraphStart + 1) continue // Not at start

            // Check if previous sibling is a listItem
            const $paragraphStart = state.doc.resolve(paragraphStart)
            if ($paragraphStart.nodeBefore?.type.name === 'listItem') {
              const listItem = $paragraphStart.nodeBefore
              const listItemPos = paragraphStart - listItem.nodeSize
              const paragraphContent = node.content

              // Append paragraph content to listItem's last child (paragraph)
              const listItemLastChild = listItem.lastChild
              if (listItemLastChild && listItemLastChild.type.name === 'paragraph') {
                const tr = state.tr
                const lastParaEndPos = listItemPos + listItem.nodeSize - 2 // Position at end of text in last para

                // Delete the paragraph we're in
                tr.delete(paragraphStart, paragraphStart + node.nodeSize)

                // Append content to end of listItem's last paragraph
                if (paragraphContent.size > 0) {
                  tr.insert(lastParaEndPos, paragraphContent)
                }

                // Set cursor at join point
                tr.setSelection(Selection.near(tr.doc.resolve(lastParaEndPos)))

                editor.view.dispatch(tr)
                return true
              }
            }
            break
          }
        }

        // Case 2: Cursor inside a listItem at start - unwrap or decrease indent
        let listItemDepth = -1
        for (let d = $from.depth; d >= 1; d--) {
          if ($from.node(d).type.name === 'listItem') {
            listItemDepth = d
            break
          }
        }

        if (listItemDepth === -1) return false

        const listItem = $from.node(listItemDepth)
        const indent = listItem.attrs.indent || 0

        // Check if cursor is at start of content
        const listItemStart = $from.before(listItemDepth)
        const contentStart = listItemStart + 1 // After the listItem opening
        const paragraphStart = contentStart + 1 // After the paragraph opening
        const isAtStart = $from.pos === paragraphStart

        if (!isAtStart) return false

        // If indented, decrease indent first
        if (indent > 0) {
          return editor.commands.decreaseIndent()
        }

        // At indent 0: if the listItem is empty, delete it and join cursor with
        // the previous block instead of converting it to an empty paragraph.
        // Without this, Enter → Backspace on an empty listItem produces a phantom
        // blank paragraph (<p></p>) that looks like whitespace but has no content.
        if (emptyItem(listItem)) {
          const $listItemStart = state.doc.resolve(listItemStart)
          if ($listItemStart.nodeBefore) {
            const tr = state.tr
            tr.delete(listItemStart, listItemStart + listItem.nodeSize)
            tr.setSelection(Selection.near(tr.doc.resolve(listItemStart - 1), -1))
            editor.view.dispatch(tr)
            return true
          }
        }

        // At indent 0, convert to paragraph - use toggle command to unwrap
        if (listItem.attrs.listType === 'task') return editor.commands.toggleTaskItem()
        if (listItem.attrs.listType === 'ordered') return editor.commands.toggleOrderedItem()
        return editor.commands.toggleBulletItem()
      },
    }
  },

  addInputRules() {
    const wrapInListItem = (
      state: EditorState,
      range: { from: number; to: number },
      listType: FlatListType,
      checked = false,
    ) => {
      const $from = state.doc.resolve(range.from)
      if ($from.depth !== 1 || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== 0) return null
      const paragraph = $from.parent
      const remaining = paragraph.copy(paragraph.content.cut(range.to - range.from))
      const pos = $from.before()
      const tr = state.tr.replaceWith(pos, pos + paragraph.nodeSize, wrapParagraph(remaining, listType, checked))
      tr.setSelection(Selection.near(tr.doc.resolve(pos + 2)))
    }

    return [
      // Bullet list: "- " or "* " at start of line
      new InputRule({
        find: /^[-*]\s$/,
        handler: ({ state, range }) => {
          return wrapInListItem(state, range, 'bullet')
        },
      }),

      // Ordered list: "1. " at start of line (any number works)
      new InputRule({
        find: /^(\d+)\.\s$/,
        handler: ({ state, range }) => {
          return wrapInListItem(state, range, 'ordered')
        },
      }),

      // Task list (unchecked): "[ ] " at start of line
      new InputRule({
        find: /^\[\s?\]\s$/,
        handler: ({ state, range }) => {
          return wrapInListItem(state, range, 'task')
        },
      }),

      // Task list (checked): "[x] " or "[X] " at start of line
      new InputRule({
        find: /^\[[xX]\]\s$/,
        handler: ({ state, range }) => {
          return wrapInListItem(state, range, 'task', true)
        },
      }),
    ]
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      // Toggling read-only mode does not rebuild existing node views.
      view(view) {
        let editable = view.editable
        return {
          update(next) {
            if (editable === next.editable) return
            editable = next.editable
            for (const box of next.dom.querySelectorAll<HTMLInputElement>('li[data-list-type="task"] > label > input')) {
              box.disabled = !editable
            }
          },
        }
      },
    })]
  },

  // Handle checkbox clicks for task items
  addNodeView() {
    return ({ node, getPos, editor }) => {
      if (node.attrs.listType === 'ordered') {
        const dom = document.createElement('li')
        dom.setAttribute('data-list-type', 'ordered')
        if (node.attrs['data-block-id']) {
          dom.setAttribute('data-block-id', node.attrs['data-block-id'])
        }
        if (node.attrs.indent) {
          dom.setAttribute('data-indent', String(node.attrs.indent))
        }

        const numberSpan = document.createElement('span')
        numberSpan.className = 'list-item-number'
        numberSpan.contentEditable = 'false'
        dom.appendChild(numberSpan)

        const contentDOM = document.createElement('div')
        contentDOM.classList.add('list-item-content')
        dom.appendChild(contentDOM)

        return {
          dom,
          contentDOM,
          update: (updatedNode) => {
            if (updatedNode.type.name !== 'listItem') return false
            if (updatedNode.attrs.listType !== 'ordered') return false

            if (updatedNode.attrs['data-block-id']) {
              dom.setAttribute('data-block-id', updatedNode.attrs['data-block-id'])
            }
            if (updatedNode.attrs.indent) {
              dom.setAttribute('data-indent', String(updatedNode.attrs.indent))
            } else {
              dom.removeAttribute('data-indent')
            }
            return true
          },
        }
      }

      if (node.attrs.listType !== 'task') {
        // Returning an empty object signals ProseMirror to use default rendering
        // for bullet items. Casting is required because PMNodeView mandates `dom`,
        // but ProseMirror's node-view resolution accepts {} as "no custom view".
        // Do NOT change to null — tiptap resolves null differently from {}.
        return {} as PMNodeView
      }

      const dom = document.createElement('li')
      dom.setAttribute('data-list-type', 'task')
      if (node.attrs['data-block-id']) {
        dom.setAttribute('data-block-id', node.attrs['data-block-id'])
      }
      if (node.attrs.indent) {
        dom.setAttribute('data-indent', String(node.attrs.indent))
      }
      if (node.attrs.checked) {
        dom.setAttribute('data-checked', 'true')
      }

      const label = document.createElement('label')
      label.contentEditable = 'false'

      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = node.attrs.checked
      checkbox.disabled = !editor.options.editable
      checkbox.title = formatShortcutLabel('Mod+Enter')
      const describe = (item: ProseMirrorNode) =>
        checkbox.setAttribute('aria-label', outlinerLabelText(item, 120) || t('Task list'))
      describe(node)
      checkbox.addEventListener('change', () => {
        const pos = getPos()
        if (!editor.isEditable || typeof pos !== 'number') return
        editor.chain()
          .focus()
          .command(({ tr }) => {
            // A reused node view may have moved, been indented or gained tags.
            const current = tr.doc.nodeAt(pos)
            if (current?.type.name !== 'listItem' || current.attrs.listType !== 'task') return false
            tr.setNodeMarkup(pos, undefined, { ...current.attrs, checked: checkbox.checked })
            return true
          })
          .run()
      })

      label.appendChild(checkbox)
      dom.appendChild(label)

      const contentDOM = document.createElement('div')
      contentDOM.classList.add('list-item-content')
      dom.appendChild(contentDOM)

      return {
        dom,
        contentDOM,
        update: (updatedNode) => {
          if (updatedNode.type.name !== 'listItem') return false
          if (updatedNode.attrs.listType !== 'task') return false

          describe(updatedNode)
          if (updatedNode.attrs['data-block-id']) dom.setAttribute('data-block-id', updatedNode.attrs['data-block-id'])
          checkbox.checked = updatedNode.attrs.checked
          if (updatedNode.attrs.checked) {
            dom.setAttribute('data-checked', 'true')
          } else {
            dom.removeAttribute('data-checked')
          }
          if (updatedNode.attrs.indent) {
            dom.setAttribute('data-indent', String(updatedNode.attrs.indent))
          } else {
            dom.removeAttribute('data-indent')
          }

          return true
        },
      }
    }
  },
})

export default ListItem
