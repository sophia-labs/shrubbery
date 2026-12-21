import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { showSavedDocuments, savedText, type SavedDocument } from '../saved-documents.js'

function entry(title: string, text: string) {
  const doc = new Y.Doc()
  const p = new Y.XmlElement('paragraph')
  const query = new Y.XmlElement('queryBlock')
  doc.getXmlFragment('content').push([p, query])
  p.push([new Y.XmlText(text)])
  query.setAttribute('query', 'SELECT * WHERE { ?s ?p ?o }')
  const raw = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  const record = {
    documentId: 'd', revision: 3, title, bytes: raw as Uint8Array | undefined, reads: 0,
    read() { record.reads++; return record.bytes },
  }
  return record
}

function mount(items: SavedDocument[]) {
  const root = document.createElement('div')
  document.body.append(root)
  const stop = showSavedDocuments(root, items, () => true, () => {})
  const search = async (q: string) => {
    root.querySelector('input')!.value = q
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(root.querySelector('#matches')!.textContent).toContain('for “' + q + '”'))
  }
  return { root, search, close: () => { stop(); root.remove() } }
}

describe('reading the text of a saved workspace', () => {
  it('keeps queries inert, handles empty notes, and respects a withdrawn copy', () => {
    const e = entry('One', 'Dionysus')
    expect(savedText(e)).toBe('Dionysus\n\nSELECT * WHERE { ?s ?p ?o }')
    expect(savedText({ ...e, read: () => new Uint8Array() })).toBe('')
    expect(savedText({ ...e, read: () => undefined })).toBeUndefined()
  })

  it('lists titles without decoding bodies, searches literally and never renders active markup', async () => {
    const first = entry('<script>one</script>', 'Poets <img src=x> [a-z]+')
    const second = entry('Other', 'Poets and readers')
    const { root, search, close } = mount([second, first])
    try {
      expect(first.reads).toBe(0)
      expect(second.reads).toBe(0)
      await search('[A-Z]+')
      expect(first.reads).toBeGreaterThan(0)
      expect(root.querySelectorAll('li')).toHaveLength(1)
      expect(root.querySelector('mark')?.textContent).toBe('[a-z]+')
      root.querySelector('li button')!.dispatchEvent(new Event('click'))
      expect(root.querySelector('article h3')!.textContent).toBe(first.title)
      expect(root.querySelector('.page')!.textContent).toContain('Poets <img src=x>')
      expect(root.querySelector('script, img, iframe, a')).toBeNull()
      root.querySelector<HTMLButtonElement>('#listBack')!.click()
      expect(root.querySelector('article')!.hidden).toBe(true)
      expect(root.querySelector('.page')!.textContent).toBe('')
    } finally { close() }
  })

  it('reports unreadable sources and abandons an invalidated search', async () => {
    const intact = entry('A', 'read this')
    const broken = { ...intact, title: 'B', read: () => Uint8Array.of(1) }
    const { root, search, close } = mount([intact, broken])
    try {
      await search('read')
      expect(root.querySelector('#matches')!.textContent).toContain('1 could only be searched by title')
      intact.bytes = undefined
      root.querySelector<HTMLButtonElement>('li button')!.click()
      expect(root.querySelector('#matches')!.textContent).toContain('changed')
      expect(root.querySelector('article')!.hidden).toBe(true)
    } finally { close() }
  })

  it('paginates the list without opening any note', () => {
    const a = entry('A', 'first')
    const { root, close } = mount(Array.from({ length: 31 }, () => a))
    try {
      expect(root.querySelectorAll('li')).toHaveLength(30)
      root.querySelector<HTMLButtonElement>('#moreDocuments')!.click()
      expect(root.querySelectorAll('li')).toHaveLength(31)
      expect(a.reads).toBe(0)
    } finally { close() }
  })
})
