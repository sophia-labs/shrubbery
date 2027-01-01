import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { kernelExtensions } from '../index'

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null; document.body.innerHTML = '' })

async function open(content: string): Promise<HTMLElement> {
  const element = document.createElement('div')
  document.body.appendChild(element)
  editor = new Editor({ element, extensions: kernelExtensions(), content })
  editor.commands.focus('start')
  await new Promise(resolve => setTimeout(resolve, 20))
  return editor.view.dom
}

describe('the empty page’s invitation', () => {
  for (const [name, html] of [['paragraph', '<p></p>'], ['outline item', '<ul><li data-list-type="bullet"><p></p></li></ul>']] as const) {
    it(`marks the first paragraph of an empty ${name}`, async () => {
      const dom = await open(html)
      expect(dom.querySelector('p.is-editor-empty')?.getAttribute('data-placeholder')).toContain('type / to add something')
    })
  }

  it('is gone at the first character, and never marks a blank line inside a written page', async () => {
    const dom = await open('<p></p>')
    editor!.commands.insertContent('a')
    expect(dom.querySelector('.is-editor-empty')).toBeNull()
    editor!.commands.setContent('<p>words</p><p></p>')
    editor!.commands.focus('end')
    expect(dom.querySelector('.is-editor-empty')).toBeNull()
  })
})
