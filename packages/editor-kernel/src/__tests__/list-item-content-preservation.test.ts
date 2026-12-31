/**
 * Regression tests for Garden PR #4's list-item content-preservation fixes.
 *
 * NO mocks: these mount a real TipTap Editor with the Shrubbery kernel roster.
 * The data-loss failures were concrete writing-surface bugs:
 * - Enter-splitting a list item must move the trailing ProseMirror fragment, not
 *   flatten it through textBetween().
 * - Toggling a list item off must unwrap every child block, not only firstChild.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Editor, Node } from '@tiptap/core'
import { kernelExtensions } from '../index'

/** A minimal inline atom standing in for wikilink / tag chip / inline math. */
const Atom = Node.create({
  name: 'atom',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return { label: { default: '' } }
  },

  parseHTML() {
    return [{ tag: 'span[data-atom]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', { ...HTMLAttributes, 'data-atom': '' }, HTMLAttributes.label ?? '']
  },
})

const editors: Editor[] = []

afterEach(() => {
  while (editors.length) editors.pop()?.destroy()
  document.body.innerHTML = ''
})

function mount(): Editor {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({ element, extensions: [Atom, ...kernelExtensions()] })
  editors.push(editor)
  return editor
}

function pressKey(editor: Editor, key: string, modifiers: KeyboardEventInit = {}): boolean {
  let handled = false
  editor.view.someProp('handleKeyDown', (fn) => {
    handled = fn(editor.view, new KeyboardEvent('keydown', { key, ...modifiers })) || handled
    return handled
  })
  return handled
}

const pressEnter = (editor: Editor): boolean => pressKey(editor, 'Enter')
const modEnter = (editor: Editor): boolean => pressKey(editor, 'Enter',
  /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true })

/** Position just after the Nth character of the first paragraph's text run. */
function caretAfterChars(editor: Editor, n: number): void {
  let paragraphStart = -1
  editor.state.doc.descendants((node, pos) => {
    if (paragraphStart === -1 && node.type.name === 'paragraph') paragraphStart = pos + 1
  })
  if (paragraphStart === -1) throw new Error('paragraph not found')
  editor.commands.setTextSelection(paragraphStart + n)
}

describe('outline identity during list edits', () => {
  it.each(['toggleBulletItem', 'toggleOrderedItem', 'toggleTaskItem'] as const)(
    '%s keeps the parent relation, id, tags and caret on a round trip', command => {
      const editor = mount()
      const identity = { indent: 1, 'data-block-id': 'block-record', 'data-tags': '["decision"]' }
      editor.commands.setContent({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Case' }] },
          { type: 'paragraph', attrs: identity, content: [{ type: 'text', text: 'Study' }] },
        ],
      })
      const point = editor.state.doc.child(0).nodeSize + 4
      editor.commands.setTextSelection(point)
      expect(editor.commands[command]()).toBe(true)
      const item = editor.state.doc.child(1)
      expect(item.attrs).toMatchObject(identity)
      expect(item.child(0).attrs.indent).toBe(0)
      expect(item.child(0).attrs['data-block-id']).not.toBe(identity['data-block-id'])
      expect(item.child(0).attrs['data-tags']).toBeNull()
      expect(editor.state.selection.from).toBe(point + 1)
      expect(editor.commands[command]()).toBe(true)
      expect(editor.state.doc.child(1).type.name).toBe('paragraph')
      expect(editor.state.doc.child(1).attrs).toMatchObject(identity)
      expect(editor.state.selection.from).toBe(point)
    },
  )

  it('keeps hierarchy and checked status when formatting a mixed selection', () => {
    const editor = mount()
    editor.commands.setContent('<li data-list-type="task" data-block-id="a" data-checked="true"><p>One</p></li><p data-block-id="b" data-indent="1">Two</p>')
    editor.commands.setTextSelection({ from: 2, to: 10 })
    editor.commands.toggleTaskItem()
    expect(editor.state.doc.child(0).attrs).toMatchObject({ 'data-block-id': 'a', checked: true })
    expect(editor.state.doc.child(1).attrs).toMatchObject({ 'data-block-id': 'b', indent: 1, checked: false })
    expect(editor.state.selection.empty).toBe(false)
    editor.commands.toggleTaskItem()
    expect(editor.state.doc.child(0).type.name).toBe('paragraph')
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    expect(editor.state.doc.child(1).attrs).toMatchObject({ 'data-block-id': 'b', indent: 1 })
  })

  it('uses Mod+Enter on prose and tasks, keeping Shift+Enter and other contexts available', () => {
    const editor = mount()
    editor.commands.setContent('<p data-block-id="original">Mail</p>')
    caretAfterChars(editor, 3)
    expect(modEnter(editor)).toBe(true)
    expect(editor.state.doc.firstChild?.attrs).toMatchObject({ 'data-block-id': 'original', listType: 'task', checked: false })
    expect(editor.state.selection.$from.parentOffset).toBe(3)
    expect(modEnter(editor)).toBe(true)
    expect(editor.state.doc.firstChild?.attrs.checked).toBe(true)
    expect(modEnter(editor)).toBe(true)
    expect(editor.state.doc.firstChild?.attrs.checked).toBe(false)
    expect(pressKey(editor, 'Enter', { shiftKey: true })).toBe(true)
    expect(editor.state.doc.firstChild?.firstChild?.child(1).type.name).toBe('hardBreak')
    editor.commands.setContent('<p>Prose</p>')
    caretAfterChars(editor, 2)
    expect(pressKey(editor, 'Enter', { shiftKey: true })).toBe(true)
    expect(editor.state.doc.firstChild?.child(1).type.name).toBe('hardBreak')
    editor.commands.setContent('<blockquote><p>Quoted</p></blockquote>')
    caretAfterChars(editor, 3)
    modEnter(editor)
    expect(editor.state.doc.firstChild?.type.name).toBe('blockquote')
    expect(editor.state.doc.firstChild?.firstChild?.type.name).toBe('paragraph')
  })

  it('reads current task attributes on click and respects live changes to read-only status', () => {
    const editor = mount()
    editor.commands.setContent('<p>Parent</p><li data-list-type="task" data-block-id="task"><p>Check</p></li>')
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 2)
    const input = () => editor.view.dom.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    editor.commands.increaseIndent()
    input().click()
    expect(editor.state.doc.child(1).attrs).toMatchObject({ indent: 1, checked: true, 'data-block-id': 'task' })
    editor.setEditable(false)
    expect(input().disabled).toBe(true)
    input().click()
    expect(editor.state.doc.child(1).attrs.checked).toBe(true)
    editor.setEditable(true)
    expect(input().disabled).toBe(false)
    input().click()
    expect(editor.state.doc.child(1).attrs.checked).toBe(false)
  })

  it('exits the last task with Enter twice and creates only the one requested empty line', () => {
    const editor = mount()
    editor.commands.setContent('<p data-block-id="record">Review</p>')
    caretAfterChars(editor, 6)
    editor.commands.toggleTaskItem()
    expect(editor.state.doc.childCount).toBe(1)
    expect(pressEnter(editor)).toBe(true)
    expect(editor.state.doc.childCount).toBe(2)
    expect(editor.state.doc.child(1).attrs.listType).toBe('task')
    const secondId = editor.state.doc.child(1).attrs['data-block-id']
    expect(pressEnter(editor)).toBe(true)
    expect(editor.state.doc.childCount).toBe(2)
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    expect(editor.state.doc.child(1).attrs['data-block-id']).toBe(secondId)
    editor.commands.insertContent('Next')
    expect(editor.state.doc.child(0).textContent).toBe('Review')
    expect(editor.state.doc.child(1).textContent).toBe('Next')
  })

  it('splits and rejoins a checked task without losing its text, emphasis, or original id', () => {
    const editor = mount()
    editor.commands.setContent('<li data-list-type="task" data-checked="true" data-block-id="record"><p>File <strong>exhibit</strong></p></li>')
    caretAfterChars(editor, 5)
    expect(pressEnter(editor)).toBe(true)
    expect(editor.state.doc.childCount).toBe(2)
    expect(editor.state.doc.child(1).attrs).toMatchObject({ listType: 'task', checked: false })
    expect(editor.state.doc.child(1).textContent).toBe('exhibit')
    // First Backspace removes the second checkbox. Second joins the text.
    expect(pressKey(editor, 'Backspace')).toBe(true)
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    expect(pressKey(editor, 'Backspace')).toBe(true)
    expect(editor.state.doc.childCount).toBe(1)
    const item = editor.state.doc.child(0)
    expect(item.attrs).toMatchObject({ checked: true, 'data-block-id': 'record' })
    expect(item.textContent).toBe('File exhibit')
    expect(item.firstChild?.lastChild?.marks[0]?.type.name).toBe('bold')
    expect(editor.state.selection.$from.parentOffset).toBe(5)
  })

  it('never treats a linked task as an empty item on Backspace', () => {
    const editor = mount()
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Case' }] },
        { type: 'listItem', attrs: { listType: 'task' }, content: [
          { type: 'paragraph', content: [{ type: 'atom', attrs: { label: 'link' } }] },
        ] },
      ],
    })
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 2)
    expect(pressKey(editor, 'Backspace')).toBe(true)
    expect(editor.state.doc.child(1).type.name).toBe('paragraph')
    expect(editor.state.doc.child(1).firstChild?.type.name).toBe('atom')
  })
})

describe('list item Enter-split preserves inline content', () => {
  it('keeps marks on moved text', () => {
    const editor = mount()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'listItem',
          attrs: { listType: 'bullet' },
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'foo ' },
                { type: 'text', marks: [{ type: 'bold' }], text: 'bar' },
              ],
            },
          ],
        },
      ],
    })

    caretAfterChars(editor, 4)
    expect(pressEnter(editor)).toBe(true)

    const items = ((editor.getJSON().content ?? []) as Array<{ type: string; content?: any[] }>)
      .filter((node) => node.type === 'listItem')
    expect(items).toHaveLength(2)
    expect(items[0].content?.[0]?.content?.[0]?.text).toBe('foo ')
    const moved = items[1].content?.[0]?.content?.[0]
    expect(moved?.text).toBe('bar')
    expect(moved?.marks?.some((mark: { type: string }) => mark.type === 'bold')).toBe(true)
  })

  it('keeps an inline atom after the cursor', () => {
    const editor = mount()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'listItem',
          attrs: { listType: 'bullet' },
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'hi ' },
                { type: 'atom', attrs: { label: 'X' } },
                { type: 'text', text: ' end' },
              ],
            },
          ],
        },
      ],
    })

    caretAfterChars(editor, 3)
    expect(pressEnter(editor)).toBe(true)

    const items = ((editor.getJSON().content ?? []) as Array<{ type: string; content?: any[] }>)
      .filter((node) => node.type === 'listItem')
    expect(items).toHaveLength(2)
    const movedTypes = (items[1].content?.[0]?.content ?? []).map((node: { type: string }) => node.type)
    expect(movedTypes).toContain('atom')
    expect(movedTypes).toContain('text')
  })

  it('inserts the new sibling after a collapsed parent subtree', () => {
    const editor = mount()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'listItem',
          attrs: { listType: 'bullet', indent: 0, collapsed: true },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] }],
        },
        {
          type: 'listItem',
          attrs: { listType: 'bullet', indent: 1 },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hidden child' }] }],
        },
      ],
    })

    caretAfterChars(editor, 'Parent'.length)
    expect(pressEnter(editor)).toBe(true)

    const items = ((editor.getJSON().content ?? []) as Array<{ type: string; attrs?: Record<string, unknown>; content?: any[] }>)
      .filter((node) => node.type === 'listItem')
    expect(items).toHaveLength(3)
    expect(items.map((item) => item.content?.[0]?.content?.[0]?.text ?? '')).toEqual([
      'Parent',
      'Hidden child',
      '',
    ])
    expect(items.map((item) => item.attrs?.indent ?? 0)).toEqual([0, 1, 0])
  })
})

describe('list item unwrap preserves all child blocks', () => {
  it('toggling a bullet item off keeps paragraph plus code block', () => {
    const editor = mount()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'listItem',
          attrs: { listType: 'bullet' },
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'lead' }] },
            { type: 'codeBlock', content: [{ type: 'text', text: 'code()' }] },
          ],
        },
      ],
    })

    caretAfterChars(editor, 1)
    expect(editor.commands.toggleBulletItem()).toBe(true)

    const top = ((editor.getJSON().content ?? []) as Array<{ type: string }>).map((node) => node.type)
    expect(top.slice(0, 2)).toEqual(['paragraph', 'codeBlock'])
    const code = (editor.getJSON().content ?? []).find((node: { type: string }) => node.type === 'codeBlock') as
      | { content?: Array<{ text?: string }> }
      | undefined
    expect(code?.content?.[0]?.text).toBe('code()')
  })

  it('toggling a task item off keeps paragraph plus blockquote', () => {
    const editor = mount()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'listItem',
          attrs: { listType: 'task', checked: false },
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'todo' }] },
            {
              type: 'blockquote',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'note' }] }],
            },
          ],
        },
      ],
    })

    caretAfterChars(editor, 1)
    expect(editor.commands.toggleTaskItem()).toBe(true)

    const top = ((editor.getJSON().content ?? []) as Array<{ type: string }>).map((node) => node.type)
    expect(top.slice(0, 2)).toEqual(['paragraph', 'blockquote'])
  })
})
