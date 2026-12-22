/** The "[[ ]]" button is typing `[[` (NO MOCKS: the real <hoja-editor> and its real TipTap editor). */
import { afterEach, describe, expect, it } from 'vitest'

import { HojaEditor } from '../hoja-editor.js'

void HojaEditor

afterEach(() => {
  document.body.innerHTML = ''
})

const settle = async (element: HojaEditor): Promise<void> => {
  await element.updateComplete
  await new Promise((resolve) => setTimeout(resolve, 0))
  await element.updateComplete
}

describe('the reference button', () => {
  it('narrows the list by what is typed after it', async () => {
    const queries: string[] = []
    const element = document.createElement('hoja-editor') as HojaEditor
    element.posture = 'composer'
    element.value = 'Summarise '
    element.resolveWikiLinks = (request) => {
      queries.push(request.query)
      return []
    }
    document.body.appendChild(element)
    await settle(element)
    const editor = (element as unknown as { editor: { commands: { focus(at: string): void; insertContent(text: string): void }; getText(): string } }).editor
    editor.commands.focus('end')
    element.querySelector<HTMLButtonElement>('.hoja-editor__wikilink-toggle')!.click()
    await settle(element)
    editor.commands.insertContent('salt')
    await settle(element)

    expect(queries).toEqual(['', 'salt'])
    expect(editor.getText()).toContain('[[salt')
  })
})
