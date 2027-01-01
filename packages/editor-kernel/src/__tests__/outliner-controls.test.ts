import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { kernelExtensions } from '../index'

let editor: Editor
afterEach(() => editor?.destroy())
function fixture(content = '<p data-block-id="parent">Parent</p><p data-block-id="child" data-indent="1">Child</p><p data-block-id="next">Next</p>') {
  editor = new Editor({ extensions: kernelExtensions(), content })
  return editor
}
it('moves a hidden descendant caret to its visible parent when folding', () => {
  const e = fixture()
  e.commands.setTextSelection(10)
  e.view.dom.querySelector<HTMLButtonElement>('.outliner-fold-button')!.click()
  expect(e.state.selection.$from.parent.attrs['data-block-id']).toBe('parent')
  expect(e.state.selection.$from.parentOffset).toBe(6)
})
it('applies the same visible typing target for direct fold commands and selection ranges', () => {
  const e = fixture()
  e.commands.setTextSelection(10)
  expect(e.can().toggleCollapseAt(0)).toBe(true)
  expect(e.state.selection.from).toBe(10)
  expect(e.commands.toggleCollapseAt(0)).toBe(true)
  expect(e.state.selection.$from.parent.attrs['data-block-id']).toBe('parent')
  expect(e.state.selection.$from.parentOffset).toBe(6)
  expect(e.commands.expandBlock()).toBe(true)
  expect(e.commands.expandBlock()).toBe(false)
  e.commands.setTextSelection({ from: 2, to: 12 })
  expect(e.commands.collapseBlock()).toBe(true)
  expect(e.commands.collapseBlock()).toBe(false)
  expect(e.state.selection.empty).toBe(true)
  expect(e.state.selection.$from.parentOffset).toBe(6)
})

function deleteAt(e: Editor, pos: number, key: 'Backspace' | 'Delete') {
  e.commands.setTextSelection(pos)
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  e.view.dom.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
}

it.each(['', 'Next'])('joins a plain sibling "%s" to the visible folded parent and preserves the hidden child', text => {
  const e = fixture('<p data-block-id="case" data-collapsed="true">Case</p><p data-indent="1" data-block-id="date">Date</p>' +
    `<p data-block-id="sibling">${text}</p>`)
  const before = e.getJSON()
  deleteAt(e, 13, 'Backspace')
  expect(e.state.doc.childCount).toBe(2)
  expect(e.state.doc.firstChild!.textContent).toBe('Case' + text)
  expect(e.state.doc.firstChild!.attrs).toMatchObject({ 'data-block-id': 'case', collapsed: true })
  expect(e.getJSON().content![1]).toEqual(before.content![1])
  expect(e.state.selection.from).toBe(5)
  expect(e.commands.undo()).toBe(true)
  expect(e.getJSON()).toEqual(before)
})

it.each(['Backspace', 'Delete'] as const)('reveals a fold before %s could merge hidden or rich text', key => {
  const e = fixture('<p data-block-id="case" data-collapsed="true">Case</p><p data-indent="1" data-block-id="date">Date</p>' +
    '<p data-block-id="sibling"><strong>Next</strong></p>')
  const before = e.getJSON()
  const pos = key === 'Delete' ? 5 : 13
  deleteAt(e, pos, key)
  expect(e.state.doc.firstChild!.attrs.collapsed).toBe(false)
  expect(e.getJSON().content!.slice(1)).toEqual(before.content!.slice(1))
  expect(e.state.selection.from).toBe(pos)
})

it('protects both neighbors outside a focused leaf on Backspace and Delete', () => {
  const e = fixture()
  const before = e.getJSON()
  e.commands.zoomIntoBlock('child')
  deleteAt(e, 9, 'Backspace')
  deleteAt(e, 14, 'Delete')
  expect(e.getJSON()).toEqual(before)
})

it('resolves retained controls by block identity after content is inserted above', () => {
  const e = fixture()
  const fold = e.view.dom.querySelector<HTMLButtonElement>('.outliner-fold-button')!
  e.commands.insertContentAt(0, '<p data-block-id="intro">Introduction</p>')
  fold.click()
  const parent = e.getJSON().content!.find(node => node.attrs?.['data-block-id'] === 'parent')!
  expect(parent.attrs?.collapsed).toBe(true)
  expect(e.getJSON().content![0].attrs?.collapsed).toBe(false)
})
it('maps a retained bullet to its current position across inline insertions and deletions', () => {
  const e = fixture()
  const child = () => e.view.dom.querySelector<HTMLButtonElement>('[data-block-id="child"] .outliner-node-button')!
  const retained = child()
  const requests: Array<{ blockId: string; blockPos: number }> = []
  e.view.dom.addEventListener('mn-outliner-menu-request', event => requests.push((event as CustomEvent).detail))
  e.view.dispatch(e.state.tr.insertText('Exhibit ', 1))
  expect(child()).toBe(retained)
  retained.click()
  expect(requests.at(-1)).toEqual({ blockId: 'child', blockPos: e.state.doc.child(0).nodeSize })
  e.view.dispatch(e.state.tr.delete(1, e.state.doc.child(0).nodeSize - 1))
  retained.click()
  expect(requests.at(-1)).toEqual({ blockId: 'child', blockPos: 2 })
  expect(e.view.dom.querySelectorAll('.outliner-node-button')).toHaveLength(3)
})

it('keeps a fold count attached after typing and resets visibility with the zoom scope', () => {
  const e = fixture()
  e.view.dom.querySelector<HTMLButtonElement>('.outliner-fold-button')!.click()
  const child = () => e.view.dom.querySelector('[data-block-id="child"]')!
  const end = e.state.doc.firstChild!.nodeSize - 1
  e.view.dispatch(e.state.tr.insertText('!', end))
  expect(e.view.dom.querySelector('[data-block-id="parent"]')?.textContent).toBe('Parent!1')
  expect(child().classList.contains('outliner-hidden')).toBe(true)
  e.commands.zoomIntoBlock('child')
  expect(child().classList.contains('outliner-hidden')).toBe(false)
  expect(child().classList.contains('outliner-zoom-root')).toBe(true)
  e.commands.zoomOut()
  expect(child().classList.contains('outliner-hidden')).toBe(true)
})

it('prevents read-only controls and commands from editing the outline, even across an access change', () => {
  const e = fixture()
  const doc = e.state.doc
  const fold = e.view.dom.querySelector<HTMLButtonElement>('.outliner-fold-button')!
  const bullet = e.view.dom.querySelector<HTMLButtonElement>('.outliner-node-button')!
  e.setEditable(false)
  expect(fold.disabled).toBe(true)
  expect(bullet.getAttribute('draggable')).toBe('false')
  fold.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(e.commands.collapseAll()).toBe(false)
  expect(e.commands.toggleCollapseAt(0)).toBe(false)
  expect(e.commands.moveBlockDown()).toBe(false)
  expect(e.commands.increaseIndent()).toBe(false)
  expect(e.commands.zoomIntoBlock('child')).toBe(true)
  expect(e.commands.zoomOut()).toBe(true)
  expect(e.state.doc).toBe(doc)
  e.setEditable(true)
  expect(fold.disabled).toBe(false)
  expect(bullet.getAttribute('draggable')).toBe('true')
  fold.click()
  expect(e.state.doc.firstChild!.attrs.collapsed).toBe(true)
})

function enterAtEnd(e: Editor, index = 0) {
  let pos = 0
  e.state.doc.forEach((node, start, i) => {
    if (i === index) pos = start + node.nodeSize - (node.type.name === 'listItem' ? 2 : 1)
  })
  enterAt(e, pos)
}

function enterAt(e: Editor, pos: number) {
  e.commands.setTextSelection(pos)
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  e.view.dom.dispatchEvent(enter)
  expect(enter.defaultPrevented).toBe(true)
}

it.each(['p', 'h2', 'li'])('preserves both child identities when Enter adds the first child of a %s', tag => {
  const e = fixture()
  const parent = tag === 'li'
    ? '<li data-block-id="p" data-list-type="task" data-checked="true"><p>Case</p></li>'
    : `<${tag} data-block-id="p">Case</${tag}>`
  e.commands.setContent(parent + '<p data-block-id="a" data-indent="1">First</p><p data-block-id="b" data-indent="1">Second</p>')
  const original = e.getJSON().content!
  enterAtEnd(e)
  const [root, added, ...rest] = e.getJSON().content!
  expect(root).toEqual(original[0])
  expect(rest).toEqual(original.slice(1))
  expect(added.type).toBe(tag === 'li' ? 'listItem' : 'paragraph')
  if (tag === 'li') expect(added.attrs).toMatchObject({ listType: 'task', checked: false })
  expect(added.attrs!.indent).toBe(1)
  expect(added.attrs!['data-block-id']).toBeTruthy()
  expect(e.state.selection.$from.node(1).attrs['data-block-id']).toBe(added.attrs!['data-block-id'])
})

it.each(['p', 'h2', 'li'])('inserts above the start of a folded %s and leaves the original id on its content', tag => {
  const root = tag === 'li'
    ? '<li data-block-id="case" data-collapsed="true" data-list-type="task" data-checked="true"><p data-block-id="inner">Exhibit</p></li>'
    : `<${tag} data-block-id="case" data-collapsed="true">Exhibit</${tag}>`
  const e = fixture(root + '<p data-block-id="date" data-indent="1">Date</p>')
  const original = e.getJSON()
  e.commands.zoomIntoBlock('case')
  enterAt(e, tag === 'li' ? 2 : 1)
  const [added, ...rest] = e.getJSON().content!
  expect(rest).toEqual(original.content)
  expect(added.attrs?.['data-block-id']).toBeTruthy()
  expect(added.attrs?.['data-block-id']).not.toBe('case')
  expect(added.attrs?.indent).toBe(0)
  expect(e.state.selection.$from.node(1)).toBe(e.state.doc.firstChild)
  expect(e.state.selection.$from.parentOffset).toBe(0)
  expect(e.view.dom.querySelector('.outliner-zoom-root')).toBeNull()
  expect(e.commands.undo()).toBe(true)
  expect(e.getJSON()).toEqual(original)
})

it.each(['p', 'h2', 'li'])('splits a focused %s without losing the suffix, marks or children', tag => {
  const body = 'Exhibit A <strong>Station records</strong><span class="wikilink" data-target-doc-id="dates" data-label="Dates">[[Dates]]</span>'
  const root = tag === 'li'
    ? `<li data-block-id="case" data-list-type="task" data-checked="true"><p data-block-id="inner">${body}</p></li>`
    : `<${tag} data-block-id="case">${body}</${tag}>`
  const e = fixture(root + '<p data-block-id="date" data-indent="1">Date</p>')
  const original = e.getJSON()
  e.commands.zoomIntoBlock('case')
  enterAt(e, (tag === 'li' ? 2 : 1) + 'Exhibit A '.length)
  const [parent, added, date] = e.getJSON().content!
  expect(parent.attrs).toEqual(original.content![0].attrs)
  expect(date).toEqual(original.content![1])
  expect(added.attrs?.indent).toBe(1)
  expect(added.attrs?.['data-block-id']).not.toBe('case')
  expect(e.state.selection.$from.node(1)).toBe(e.state.doc.child(1))
  expect(e.state.selection.$from.parentOffset).toBe(0)
  expect(e.state.selection.$from.parent.firstChild?.marks[0]?.type.name).toBe('bold')
  expect(e.state.selection.$from.parent.lastChild?.type.name).toBe('wikilink')
  expect(e.state.doc.child(0).textContent).toBe('Exhibit A ')
  expect(e.state.doc.child(1).textContent).toBe('Station records')
  expect(e.view.dom.querySelector('.outliner-zoom-hidden')).toBeNull()
  expect(e.commands.undo()).toBe(true)
  expect(e.getJSON()).toEqual(original)
})

it('keeps a split suffix after a folded branch and restores its contents on undo', () => {
  const e = fixture('<p data-block-id="parent" data-collapsed="true">Case file</p>' +
    '<p data-block-id="child" data-indent="1">Hearing</p><p data-block-id="tail">Other</p>')
  const original = e.getJSON()
  enterAt(e, 6)
  const [parent, child, suffix, tail] = e.getJSON().content!
  expect(parent.attrs).toEqual(original.content![0].attrs)
  expect(child).toEqual(original.content![1])
  expect(tail).toEqual(original.content![2])
  expect(e.state.doc.child(0).textContent).toBe('Case ')
  expect(e.state.doc.child(2).textContent).toBe('file')
  expect(suffix.attrs).toMatchObject({ indent: 0, collapsed: false })
  expect(e.state.selection.$from.node(1)).toBe(e.state.doc.child(2))
  expect(e.state.selection.$from.parentOffset).toBe(0)
  expect(e.commands.undo()).toBe(true)
  expect(e.getJSON()).toEqual(original)
})

it('inserts a visible sibling beyond a folded subtree without reparenting hidden descendants', () => {
  const e = fixture()
  e.commands.toggleCollapseAt(0)
  e.commands.zoomIntoBlock('parent')
  const original = e.getJSON().content!
  enterAtEnd(e)
  const [parent, child, added, next] = e.getJSON().content!
  expect([parent, child, next]).toEqual(original)
  expect(added.attrs!.indent).toBe(0)
  expect(e.view.dom.querySelector('[data-block-id="child"]')!.classList.contains('outliner-hidden')).toBe(true)
  expect(e.view.dom.querySelector('.outliner-zoom-root')).toBeNull()
  expect(e.state.selection.$from.parent.attrs['data-block-id']).toBe(added.attrs!['data-block-id'])
})

it('keeps a new child inside a focused leaf when pressing Enter at its end', () => {
  const e = fixture()
  e.commands.zoomIntoBlock('child')
  enterAtEnd(e, 1)
  expect(e.state.selection.$from.parent.attrs.indent).toBe(2)
  expect(e.view.dom.querySelectorAll('.outliner-zoom-hidden')).toHaveLength(2)
})

it('clears a stale saved fold when a focused leaf receives its first child', () => {
  const e = fixture()
  e.commands.setContent('<p data-block-id="leaf" data-collapsed="true">Hearing</p><p>Other</p>')
  e.commands.zoomIntoBlock('leaf')
  enterAtEnd(e)
  expect(e.state.doc.child(0).attrs.collapsed).toBe(false)
  expect(e.state.selection.$from.parent.attrs.indent).toBe(1)
  expect(e.view.dom.querySelector('.outliner-hidden')).toBeNull()
  e.commands.insertContent('Witness')
  expect(e.state.doc.child(0).textContent).toBe('Hearing')
  expect(e.state.doc.child(1).textContent).toBe('Witness')
})

it('exposes one named action target per block and explicit fold state only for parents', () => {
  const e = fixture()
  expect(e.view.dom.querySelectorAll('.outliner-control')).toHaveLength(3)
  expect(e.view.dom.querySelectorAll('.outliner-fold-button')).toHaveLength(1)
  expect(e.view.dom.querySelectorAll('.outliner-node-button[aria-haspopup="menu"]')).toHaveLength(3)
})
