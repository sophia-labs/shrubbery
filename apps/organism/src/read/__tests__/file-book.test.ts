// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { viewerKindOf } from '../../cell/files-viewers/registry.js'
import { fileBook, fileDocument, isNoWords } from '../file-book.js'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const kindOf = (name: string) => viewerKindOf({ originalFilename: name, mimeType: null, fileType: null })
const page = async (name: string, text: string) => {
  const book = await fileBook(kindOf(name), bytes(text), name)
  const body = document.createElement('div')
  body.innerHTML = book.chapters.map(({ html }) => html).join('')
  return { book, body }
}

describe('a file of words, read as a book', () => {
  it('reads Markdown with its headings as the contents', async () => {
    const { book, body } = await page('notes.md', '# On the pond\n\nThe *awakening* hour.\n\n## Evening\n\n- perch\n- pickerel\n')
    expect([...body.querySelectorAll('h1, h2')].map(({ textContent }) => textContent)).toEqual(['On the pond', 'Evening'])
    expect(body.querySelector('em')?.textContent).toBe('awakening')
    expect(body.querySelectorAll('li')).toHaveLength(2)
    expect(JSON.stringify(book.toc)).toContain('Evening')
  })

  it('lets nothing of a saved page run or dress the room', async () => {
    const { body } = await page('page.html', '<style>p{color:red}</style><h1>Woods</h1><p onclick="boom()" style="color:red">To live <a href="javascript:boom()">deliberately</a>.</p><script>boom()</script><iframe src="https://example.org"></iframe><img src="x" onerror="boom()">')
    expect(body.textContent).toContain('To live deliberately.')
    expect(body.textContent).not.toContain('boom')
    expect(body.querySelector('script, style, iframe')).toBeNull()
    expect([...body.querySelectorAll('*')].flatMap((element) => element.getAttributeNames()).filter((name) => /^on|^style$/.test(name))).toEqual([])
    expect(body.innerHTML).not.toContain('javascript:')
  })

  it('fits typed prose to the page and leaves verse as it was set', async () => {
    const line = 'Time is but the stream I go a-fishing in. I drink at it; but while I'
    const { body } = await page('a.txt', `${line}\n${line}\nshort end.\n\nTyger Tyger,\nburning bright\n\n${line}\n${line}\nthe last.\n\n`)
    expect([...body.querySelectorAll('p')].map(({ className }) => className)).toEqual(['rd-typed', 'rd-lines', 'rd-typed'])
  })

  it('keeps every line of code, and what looks like markup in it is text', async () => {
    const code = 'const a = "<b>x</b>"\n\n/* one\n   two */\nreturn a\n'
    const { body } = await page('walk.ts', code)
    expect(body.querySelectorAll('.rd-line')).toHaveLength(5)
    expect(body.querySelector('b')).toBeNull()
    expect(body.querySelector('pre')!.textContent).toBe(code)
  })

  it('reads a long file of code in parts, and loses nothing between them', async () => {
    const code = Array.from({ length: 1900 }, (_, index) => `line(${index})`).join('\n')
    const { book, body } = await page('long.js', code)
    expect(book.chapters).toHaveLength(3)
    expect([...body.querySelectorAll('.rd-line')].map(({ textContent }) => textContent!.trim()).join('\n')).toBe(code)
  })

  it('says that a file of bytes has no words', async () => {
    const error = await fileBook(kindOf('not.txt'), new Uint8Array([0, 1, 0, 0, 255, 254, 0, 3]), 'not.txt').catch((reason: unknown) => reason)
    expect(isNoWords(error)).toBe(true)
  })

  it('is written as a document with the same words that were marked', () => {
    expect(JSON.stringify(fileDocument(kindOf('a.md'), bytes('# One\r\n\r\ntwo')))).toContain('# One\\n\\ntwo')
    expect(JSON.stringify(fileDocument(kindOf('a.ts'), bytes('let a = 1')))).toContain('let a = 1')
    expect(fileDocument(kindOf('a.docx'), bytes('PK'))).toBeNull()
  })
})
