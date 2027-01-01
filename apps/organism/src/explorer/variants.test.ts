import { it, expect, describe } from 'vitest'
import { transcriptions } from './collection.js'
import { library, initialShelf } from './library.js'
import { parallel, variants } from './variants.js'

describe('Comparing the wording of two sources', () => {
  const a = {
    title: 'Edition A',
    locator: 'p. 6',
    url: 'https://example.org/#page6',
    text: 'She told them the news.',
  }
  const b = { title: 'Edition B', locator: 'p. 9', url: '', text: 'She told the news.' }
  it('shows an omission in context while preserving the exact words', () => {
    const result = parallel(a.text, b.text)
    expect(result.changes).toEqual([
      [
        { before: 'She told ', value: 'them', after: ' the news.' },
        { before: 'She told ', value: '', after: 'the news.' },
      ],
    ])
    expect(result.readings).toEqual(['She told <mark>them</mark> the news.', b.text])
    expect(variants(result.changes!, ['A', 'B'])).toContain('<em>no text here</em>')
  })
  it('keeps the gaps at the start and end, even around punctuation and non-Latin words', () => {
    const result = parallel('“λέγει  τι”', 'λέγει τι')
    expect(result.changes!.map((d) => d.map((p) => p.value))).toEqual([
      ['“', ''],
      ['”', ''],
    ])
    expect(parallel('one', 'one\ntwo').changes![0][0]).toEqual({ before: 'one', value: '', after: '' })
    expect(parallel('A  B', 'A B').changes).toEqual([])
    expect(parallel('a.b', 'a b').changes![0][1].value).toBe('')
  })
  it('escapes text and labels in the list, even for a completely different reading', () => {
    const diff = parallel('Some words', '<img src="bad">')
    expect(diff.changes).toHaveLength(1)
    expect(variants(diff.changes!, ['<svg>', '<a>'])).not.toMatch(/<(img|svg|a)>?/)
    expect(variants(diff.changes!, ['A', 'B'])).toContain('&lt;img')
  })
  it('opens the two records directly, without inventing a source or including the example commentary', async () => {
    const sources = await transcriptions([a, b])
    const collection = sources.collection!
    const html = library(collection)(initialShelf(collection), '', 0)
    expect(html).toContain('Edit passages')
    expect(html).toContain('Keep both in notebook')
    expect(html).toContain('1 difference in context')
    expect(html).not.toContain('Textual introduction')
    expect(sources.terms).toContainEqual(['l', a.text, '', ''])
    expect(sources.terms).toContainEqual(['i', a.url])
    expect(sources.terms).not.toContainEqual(['l', 'no text here', '', ''])
    expect(collection.records[1].locator).toBe('p. 9')
    expect(sources.graphs).toEqual((await transcriptions([a, b])).graphs)
    const revision = await transcriptions([a, { ...b, text: ' ' + b.text }])
    expect(sources.graphs[0][1]).not.toBe(revision.graphs[0][1])
    expect(revision.collection!.records[1].text).toBe(' ' + b.text)
    expect(sources.collection!.records[1].text).toBe(b.text)
  })
  it('uses neutral labels for untitled excerpts, rejects unusable data and never truncates lengthy text', async () => {
    const blank = { ...a, title: '' }
    const collection = (await transcriptions([blank, blank])).collection!
    expect(collection.records.map((r) => r.title)).toEqual(['First passage', 'Second passage'])
    expect(collection.records[0].subject).not.toBe(collection.records[1].subject)
    await expect(transcriptions([a, { ...b, text: ' '.repeat(4) }])).rejects.toThrow('both')
    await expect(transcriptions([a, { ...b, text: 'a'.repeat(32001) }])).rejects.toThrow('shorter')
    await expect(transcriptions([a, { ...b, url: 'javascript:alert(0)' }])).rejects.toThrow('link')
  })
})
