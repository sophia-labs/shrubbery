import { describe, expect, it } from 'vitest'
import { importCollection, sourceURL, delimited, sample } from './collection.js'
import { initialShelf, library, parallel } from './library.js'
import { markdownNotes, mergeFindings, pack, unpack, type Finding } from './notebook.js'
import { changedValues, compareGraphs } from './research.js'
import { letters } from './darwin.js'
import { odyssey } from './odyssey.js'
import type { Quad } from './source.js'

describe('Local source collections', () => {
  it('keeps the two R. F. credits distinct and keeps the exercise out of imported collections', () => {
    const c = importCollection(odyssey, 'json', 'two-books').collection!
    const entries = c.records
    expect(entries.map((r) => r.title)).toEqual(['The Odyssey', 'The Odyssey'])
    expect(entries.map((r) => r.translators)).toEqual([['Robert Fitzgerald'], ['Robert Fagles']])
    expect(entries.map((r) => r.isbn)).toEqual(['9780679410478', '9780143039952'])
    expect(entries[0].subject).not.toBe(entries[1].subject)
    const demo = { ...c, example: 'odyssey' as const }
    const html = library(demo)(initialShelf(demo), '', 0)
    expect(html).toContain('Who is R. F.?')
    expect(html).toContain('Translated by Robert Fitzgerald')
    expect(html).toContain('Translated by Robert Fagles')
    expect(html).toContain('Download both records')
    expect(html).not.toContain('Hamlet')
    for (const record of entries) expect(html).toContain(record.url)
    const imported = library(c)({ ...initialShelf(demo) }, '', 0)
    expect(imported).not.toContain('Who is R. F.?')
    expect(imported).not.toContain('Download both records')
  })
  it('reads Zotero CSL JSON as bibliographic records, preserving distinct identities for the same name', () => {
    const row = {
      id: 'A',
      title: 'A note',
      type: 'article-journal',
      author: [{ given: 'Ada', family: 'Lovelace' }, { literal: 'The Society' }],
      issued: { 'date-parts': [[1843, 1, 1]] },
      keyword: 'Correspondence; Translation',
      abstract: 'Text',
      DOI: 'doi:10.1234/example',
      'container-title': 'Annual',
      note: 'excluded',
      attachments: [{ url: 'file://xyz' }],
    }
    const data = importCollection(JSON.stringify([row, { ...row, id: 'B', title: 'Another' }]), 'json')
    const [a, b] = data.collection!.records
    expect(a).toMatchObject({
      title: 'A note',
      authors: ['Ada Lovelace', 'The Society'],
      url: 'https://doi.org/10.1234/example',
      publication: 'Annual',
      year: '1843',
      subjects: ['Correspondence', 'Translation'],
    })
    expect(a.subject).not.toBe(b.subject)
    expect(JSON.stringify(data)).not.toMatch(/excluded|file:\/\/xyz/)
    expect(data.graphs[0][2]).toBe(data.rows.length)
    const people = data.rows.filter(([, p]) => data.terms[p][1].endsWith('/creator'))
    expect(people).toHaveLength(4)
    expect(people.every(([, , o]) => data.terms[o][0] === 'l')).toBe(true)
    expect(b.rows.some((i) => data.terms[data.rows[i][2]][1] === 'Correspondence')).toBe(true)
  })
  it('preserves quoted cells and clears unsafe URLs, including in reopened notebooks', () => {
    const input =
      '\uFEFFTitle,Author,Publication Year,Passage,URL,Locator\r\n"A, B",A;B,1611,"He said ""Look.""\r\nAnd left.",javascript:alert(1),IV'
    const data = importCollection(input, 'csv')
    expect(data.collection!.records[0]).toMatchObject({
      title: 'A, B',
      year: '1611',
      authors: ['A', 'B'],
      text: 'He said "Look."\r\nAnd left.',
      url: '',
      locator: 'IV',
    })
    expect(delimited('a\tb\nc\t"word\tword"', '\t')).toEqual([
      ['a', 'b'],
      ['c', 'word\tword'],
    ])
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,bad',
      'https://me:pass@example.org',
      'https://',
      '//example.org',
      'file://x',
    ])
      expect(sourceURL(url)).toBe('')
  })
  it('rejects malformed and unrecognized inputs with useful messages', () => {
    for (const input of ['Title\r\n"unclosed', 'name,name\nA,B', 'A,B\n1,2', 'Title\nA,B'])
      expect(() => importCollection(input, 'csv')).toThrow()
    for (const input of ['{}', '[]', '[{}]', '[null]']) expect(() => importCollection(input, 'json')).toThrow()
  })
  it('renders editorial markup as text and shows real differences with capped work', () => {
    const collection = importCollection('title,abstract\n<img src=x onerror=x()>,a\nB,b', 'csv').collection!
    const html = library(collection)(initialShelf(collection), '', 0)
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('<img')
    const result = parallel('Τοῦ <i>ποίημα</i>', 'Τοῦ κόσμου')
    expect(result.readings.join('')).toContain('<mark>')
    expect(result.readings.join('')).not.toContain('<i>')
    expect(parallel('word  word', 'word word').status).toContain('spacing')
    const big = '!'.repeat(33000)
    expect(parallel('other', big).readings[1]).toHaveLength(big.length)
  })
  it('keeps both textual witnesses and the editorial source locators', () => {
    const collection = sample().collection!
    const html = library(collection)(initialShelf(collection), '', 0)
    expect(html).toContain('#tln-1710')
    expect(html).toContain('Q1 line 836')
    expect(html).toContain('Q2 line 1630')
    expect(html).toContain('point')
    expect(html).toContain('question')
    expect(html).toContain('Keep both in notebook')
  })
})
describe('Notebook portability', () => {
  const note: Finding = {
    dataset: 'study',
    title: '<script>',
    scope: 'partial',
    partial: 'Sample only',
    quads: ['<urn:x> <urn:y> "Δ" .'],
    note: '![x](https://example.org)\n<tag>',
    references: [{ citation: 'A', text: 'five', url: 'javascript:alert(1)' }],
  }
  it('reopens all text and exact evidence, discards active links and retains two distinct annotations', () => {
    const entries = unpack(pack([note]))
    expect(entries[0].references![0].url).toBe('')
    expect(entries[0].quads).toEqual(note.quads)
    const book: Finding[] = []
    expect(mergeFindings(book, entries)).toBe(1)
    expect(mergeFindings(book, entries)).toBe(0)
    expect(mergeFindings(book, [{ ...entries[0], note: 'Another interpretation' }])).toBe(1)
    const md = markdownNotes(book)
    expect(md).toContain('Sample only')
    expect(md).not.toMatch(/<script>|!\[x\]|javascript:/)
    expect(md).toContain('    ' + note.quads[0])
  })
  it('preserves readable prose and confines imported evidence even across lone carriage returns', () => {
    const markdown = markdownNotes([
      { ...note, note: 'Darwin’s cover-letter, 1858.\r\n1. A list', quads: ['a\r<img src=x>\r\n\`\`\`'] },
    ])
    expect(markdown).toContain('Darwin’s cover-letter, 1858.\n1\\. A list')
    expect(markdown).toContain('\n    <img src=x>\n    ')
    expect(markdown).not.toContain('\r')
    expect(() => pack([{ ...note, references: Array(200).fill(note.references![0]) }])).toThrow()
  })
  it('never replaces the notebook with unsupported data', () => {
    expect(() => unpack('[]')).toThrow()
    expect(() => unpack(pack([{ ...note, quads: [] }]))).toThrow()
    expect(() => unpack(pack([note]).replace('notebook/1', 'notebook/8'))).toThrow()
  })
})
describe('Property comparisons', () => {
  it('keeps all terms on both sides and excludes properties present only on one side', () => {
    const rows: Quad[] = [
      [1, 2, 3, 0],
      [1, 2, 4, 0],
      [1, 2, 4, 1],
      [1, 2, 5, 1],
      [1, 6, 7, 1],
      [1, 8, 4, 0],
      [1, 8, 4, 1],
      [1, 8, 7, 1],
    ]
    const diff = compareGraphs(rows)(0, 1)
    expect(changedValues(rows, diff)).toEqual([
      { left: [0, 1], right: [3, 2] },
      { left: [5], right: [7, 6] },
    ])
  })
  it('finds the date across the two journal pages and the shared September reading', () => {
    const data = letters()
    const pair = compareGraphs(data.rows)
    expect(changedValues(data.rows, pair(0, 1))).toHaveLength(1)
    expect(changedValues(data.rows, pair(1, 2))).toHaveLength(0)
    expect(data.study?.references.map((r) => r.url)).toEqual(data.graphs.map((g) => g[1]))
  })
})
