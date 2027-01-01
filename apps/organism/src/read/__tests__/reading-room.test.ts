import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { appHref, readAddress, readHref } from '../address.js'
import { bookColumns, marginOpens, marginWidth } from '../layout.js'
import { countWords, languageOf, nativeBook, picturesOf } from '../native-book.js'
import { isPassing, WaitingMarks, waitingKey, type MarkWords } from '../queue.js'

describe('the address', () => {
  const at = (path: string) => readAddress(new URL(path, 'https://sophia.test'))
  it('says the same thing read as written', () => {
    for (const item of [
      { graphId: 'reading', owner: null, documentId: 'd 1', artifactId: null, view: 'original' as const },
      { graphId: 'reading', owner: 'user:a-b', documentId: null, artifactId: 'a&b', view: 'original' as const },
      { graphId: 'reading', owner: null, documentId: 'd', artifactId: null, view: 'text' as const },
    ]) expect(at(readHref(item))).toEqual({ kind: 'item', ...item })
  })
  it('without a graph and something in it, is the library', () => {
    for (const path of ['/read.html', '/read?graph=g', '/read?doc=d', readHref(null)]) expect(at(path)).toEqual({ kind: 'library' })
  })
  it('leads back to the same document in the app', () => {
    expect(appHref('my graph', 'd', 'user:x')).toBe('/g/my%20graph?owner=user%3Ax&explorerDocument=d')
  })
})

describe('the widths', () => {
  it('give the margin the column of the table, and none under 700', () => {
    expect([1376, 1280, 1210, 1100, 1032, 1000, 834, 700, 699, 390].map(marginWidth)).toEqual([300, 300, 280, 280, 260, 260, 200, 200, 0, 0])
    expect([marginOpens(834, 'book'), marginOpens(834, 'pdf'), marginOpens(1032, 'pdf'), marginOpens(699, 'book')]).toEqual([true, false, true, false])
  })
  it('never let text and margin overlap or leave the window', () => {
    for (let width = 320; width <= 1600; width += 1) {
      const margin = marginWidth(width)
      const { left, text } = bookColumns(width, 680, margin)
      expect(left + text + (margin ? 30 + margin : 0), `${width}`).toBeLessThanOrEqual(width - 17)
      expect(left).toBeGreaterThanOrEqual(17)
    }
  })
})

describe('a document as a book', () => {
  const made = (build: (content: Y.XmlFragment) => void, title = 'A title') => {
    const content = new Y.Doc().getXmlFragment('content')
    build(content)
    return { content, book: nativeBook(content.toArray(), { title }) }
  }
  const block = (name: string, attributes: Record<string, unknown>, ...children: (string | Y.XmlElement)[]): Y.XmlElement => {
    const element = new Y.XmlElement(name)
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value as string)
    element.insert(0, children.map((child) => { if (typeof child !== 'string') return child; const text = new Y.XmlText(); text.insert(0, child); return text }))
    return element
  }

  it('lets nothing in a document reach the page as markup', () => {
    const { book } = made((content) => content.insert(0, [
      block('paragraph', { 'data-block-id': '"><img src=x onerror=alert(1)>' }, '<script>alert(1)</script>'),
      block('image', { src: 'javascript:alert(1)', alt: '"><b>' }),
      block('paragraph', {}, block('wikilink', { label: '<i>', targetDocId: '" onclick="x' })),
    ]), '<b>')
    const html = book.chapters.map((chapter) => chapter.html).join('')
    const page = document.createElement('div')
    page.innerHTML = html
    expect([...page.querySelectorAll('*')].map(({ localName }) => localName)).toEqual(['h1', 'p', 'p', 'p', 'a'])
    expect([...page.querySelectorAll('*')].flatMap((element) => element.getAttributeNames()).filter((name) => name.startsWith('on'))).toEqual([])
    expect(page.textContent).toContain('<script>alert(1)</script>')
  })
  it('keeps only links that lead to the web or to a letter', () => {
    const { book } = made((content) => {
      const text = new Y.XmlText()
      const paragraph = new Y.XmlElement('paragraph')
      content.insert(0, [paragraph])
      paragraph.insert(0, [text])
      text.insert(0, 'good', { link: { href: 'https://a.test/?a=1&b="' } })
      text.insert(4, 'bad', { link: { href: 'javascript:alert(1)' } })
    })
    expect(book.chapters[0]!.html).toContain('<a href="https://a.test/?a=1&amp;b=&quot;" data-rd-external>good</a>bad')
  })
  it('says its title once, and numbers a list as it is nested', () => {
    const item = (indent: number, text: string) => block('listItem', { listType: 'ordered', indent }, block('paragraph', {}, text))
    const { book } = made((content) => content.insert(0, [block('heading', { level: 1 }, 'a title'), item(0, 'one'), item(1, 'within'), item(0, 'two')]))
    expect(book.chapters[0]!.html.match(/<h1/g)).toHaveLength(1)
    expect([...book.chapters[0]!.html.matchAll(/data-sign="([^"]+)"/g)].map(([, sign]) => sign)).toEqual(['1.', '1.', '2.'])
  })
  it('is a long one in parts, none of it lost', () => {
    const words = 'word '.repeat(900).trim()
    const { book } = made((content) => content.insert(0, [1, 2, 3, 4, 5, 6].flatMap((n) => [block('heading', { level: 2 }, `Part ${n}`), block('paragraph', {}, words)])))
    expect(book.chapters.length).toBe(6)
    expect(book.toc.map(({ label, chapterIndex }) => [label, book.chapters[chapterIndex!]!.html.includes(`>${label}<`)])).toEqual([1, 2, 3, 4, 5, 6].map((n) => [`Part ${n}`, true]))
    expect(countWords(book.chapters.map(({ html }) => html.replace(/<[^>]+>/g, ' ')).join(' '))).toBe(6 * 902 + 2)
  })
  it('knows Japanese, and the pictures it needs', () => {
    expect([languageOf('山路を登りながら、こう考えた。'), languageOf('草枕'), languageOf('Walden'), languageOf('')]).toEqual(['ja', 'ja', '', ''])
    const { content } = made((fragment) => fragment.insert(0, [block('image', { src: 'a' }), block('image', { src: 'a' }), block('image', {})]))
    expect(picturesOf(content.toArray())).toEqual(['a'])
  })
})

describe('marks that wait', () => {
  const words: MarkWords = { kind: 'comment', color: 'green', quote: 'q', prefix: '', suffix: '', place: { kind: 'page', page: 1 }, text: 'mine' }
  const who = { author: 'A', authorId: 'a' }
  const pair = (key = 'k') => { localStorage.clear(); return [new WaitingMarks(localStorage, key), new WaitingMarks(localStorage, key)] as const }

  it('are crossed out only by an answer about the same words', () => {
    const [marks] = pair()
    marks.mark('1', words, who)
    const [sent] = marks.list()
    marks.change('1', { text: 'later', color: 'pink', kind: 'comment' })
    marks.done(sent!)
    expect(marks.list()).toMatchObject([{ op: 'mark', mark: { text: 'later', color: 'pink', quote: 'q' } }])
    marks.done(marks.list()[0]!)
    expect(marks.list()).toEqual([])
  })
  it('made in two windows are all kept', () => {
    const [one, two] = pair()
    one.mark('1', words, who)
    two.mark('2', words, who)
    one.mark('3', words, who)
    expect(two.list().map(({ id }) => id)).toEqual(['1', '2', '3'])
  })
  it('that were never sent are forgotten when removed; one that may have arrived is deleted there', () => {
    const [marks] = pair()
    marks.mark('1', words, who)
    marks.mark('2', words, who)
    marks.sending(['2'])
    marks.change('1', 'delete')
    marks.change('2', 'delete')
    expect(marks.list()).toMatchObject([{ id: '2', op: 'change', patch: 'delete' }])
  })
  it('stay when they are refused, with the reason, until they are asked for again', () => {
    const [marks, later] = pair()
    marks.mark('1', words, who)
    marks.refuse(marks.list()[0]!, 'no')
    expect(later.list()).toMatchObject([{ id: '1', refused: 'no', mark: { text: 'mine' } }])
    later.again()
    expect(marks.list()[0]!.refused).toBeUndefined()
  })
  it('of a file go with it when it becomes a document, and are never in neither place', () => {
    const [file] = pair('file')
    const full = { getItem: (key: string) => localStorage.getItem(key), removeItem: () => {}, setItem: () => { throw new Error('full') } }
    file.mark('1', words, who)
    const unkept = new WaitingMarks(full, 'doc')
    unkept.adopt(file)
    expect([unkept.kept, unkept.list().length, file.list().length]).toEqual([false, 1, 1])
    const doc = new WaitingMarks(localStorage, 'doc')
    doc.adopt(file)
    expect([doc.list().length, file.list().length]).toEqual([1, 0])
  })
  it('belong to one person and one thing', () => {
    const item = { graphId: 'g', owner: null, documentId: 'd', artifactId: null }
    const keys = [waitingKey('a', item), waitingKey('b', item), waitingKey('a', { ...item, owner: 'user:z' }), waitingKey('a', { ...item, documentId: null, artifactId: 'd' }), waitingKey('a/g', { ...item, graphId: '' })]
    expect(new Set(keys).size).toBe(keys.length)
  })
  it('are refused only by an answer that means it', () => {
    expect([new TypeError('Failed to fetch'), { status: 503 }, { status: 401 }, { status: 429 }].map(isPassing)).toEqual([true, true, true, true])
    expect([{ status: 403 }, new Error('document d is not in graph g'), null].map(isPassing)).toEqual([false, false, false])
  })
})
