import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { createKernelEditor, filterSlashCommands, type CitationAttrs } from '../index'

const attrs: CitationAttrs = { artifactId: 'zot-TIDEPOOL', zoteroKey: 'TIDEPOOL', citation: 'Okonkwo and Lind (2019)' }
let close: (() => void) | null = null

function editorWithChip() {
  const element = document.body.appendChild(document.createElement('div'))
  const opened: CitationAttrs[] = []
  const editor = createKernelEditor(element, { onCitationClick: clicked => { opened.push(clicked) } })
  close = () => {
    editor.destroy()
    element.remove()
  }
  editor.commands.setContent('<p>Salt</p>')
  editor.commands.insertCitation(attrs)
  let at = -1
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'citation') at = pos })
  return { editor, opened, at, chip: element.querySelector<HTMLElement>('[data-citation-chip]')! }
}

const press = (target: HTMLElement, key: string): boolean =>
  !target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

describe('a citation in the text', () => {
  afterEach(() => close?.())

  it('opens with Enter when the arrow keys have selected it, and the text stays as it was', () => {
    const { editor, opened, at } = editorWithChip()
    const before = JSON.stringify(editor.getJSON())
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)))
    expect(press(editor.view.dom, 'Enter')).toBe(true)
    expect(opened).toEqual([attrs])
    expect(JSON.stringify(editor.getJSON())).toBe(before)
  })

  it('opens with Enter and Space when the focus is on it, like the button it says it is', () => {
    const { opened, chip } = editorWithChip()
    expect(chip.getAttribute('role')).toBe('button')
    expect([press(chip, 'Enter'), press(chip, ' ')]).toEqual([true, true])
    expect(opened).toEqual([attrs, attrs])
  })

  it('is found in the / menu by the words people use for it', () => {
    for (const words of ['cite', 'zotero', 'reference', 'source']) expect(filterSlashCommands(words).map(item => item.id), words).toContain('citation')
  })
})
