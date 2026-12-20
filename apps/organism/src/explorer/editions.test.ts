import { describe, it, expect } from 'vitest'
import { citation, importCollection, type SourceRecord } from './collection.js'
import { initialShelf, library, review } from './library.js'
import { combine } from './files.js'
import type { Dataset } from './source.js'

const row = {
  type: 'book',
  title: 'The Invisible Letter',
  author: [{ given: 'A.', family: 'Scribe' }],
  editor: [{ literal: 'The Series Board' }],
  translator: [{ given: 'M.', 'non-dropping-particle': 'de', family: 'Luz' }],
  language: 'pt-BR',
  edition: 2,
  ISBN: '978-0-0000-0000-0',
}
const data = () =>
  importCollection(
    JSON.stringify([
      row,
      { ...row, language: 'es', edition: 'Third edition', translator: [{ literal: 'X <script>' }] },
    ]),
    'json',
  )
function facts(d: Dataset, r: SourceRecord) {
  return r.rows.map((i) => d.rows[i].slice(0, 3).map((id) => d.terms[id][1]))
}

describe('Distinguishing two editions', () => {
  it('preserves edition fields in a citation and the exact statements behind it', () => {
    const d = data()
    const [a, b] = d.collection!.records
    expect(citation(a)).toContain(
      'Edition 2 · Edited by The Series Board · Translated by M. de Luz · pt-BR · ISBN 978-0-0000-0000-0',
    )
    const graph = facts(d, a)
    const subj = d.terms[a.subject][1]
    const bibo = 'http://purl.org/ontology/bibo/'
    expect(graph).toContainEqual([subj, bibo + 'edition', '2'])
    expect(graph).toContainEqual([subj, bibo + 'isbn', row.ISBN])
    expect(graph).toContainEqual([subj, 'https://schema.org/inLanguage', 'pt-BR'])
    const editor = graph.find(([, p]) => p === bibo + 'editor')![2]
    expect(graph).toContainEqual([editor, 'http://www.w3.org/2000/01/rdf-schema#label', 'The Series Board'])
    expect(facts(d, b).flat()).not.toContain(editor)
    expect(facts(d, b).flat()).not.toContain('M. de Luz')
    expect(review([a, b])).toContainEqual(['ISBN · ' + row.ISBN, [0, 1]])
    expect(d.graphs[0][2]).toBe(d.rows.length)
  })
  it('reads tabular credits and leaves older tables with only an Edition heading intact', () => {
    const table = importCollection('Title,Edition,Editors,Translator,Language,ISBN\nA,2,X;Y,Z;W,fr,120', 'csv')
    expect(table.collection!.records[0]).toMatchObject({
      editors: ['X', 'Y'],
      translators: ['Z', 'W'],
      edition: '2',
      language: 'fr',
      isbn: '120',
    })
    const old = importCollection('Edition,Passage\nQuarto,Line', 'csv').collection!.records[0]
    expect(old.title).toBe('Quarto')
    expect(citation(old)).toBe('Quarto')
  })
  it('indexes names by role and lines up missing and differing fields without interpreting markup', () => {
    const c = data().collection!
    const list = library(c)
    const marker = initialShelf(c)
    const filtered = list({ ...marker, facet: 'translators' }, 'M. de Luz', 0)
    expect(filtered.match(/class="sourceRow"/g)).toHaveLength(1)
    expect(filtered).toContain('data-id="editors"')
    expect(filtered).toContain('data-id="language"')
    delete c.records[1].isbn
    const two = list({ ...marker, selected: [0, 1], comparing: true }, '', 0)
    expect(two).toContain('Edition details')
    expect(two).toContain('X &lt;script&gt;')
    expect(two).toContain('Not listed')
    expect(two).toContain('Third edition')
    expect(two).not.toContain('<script>')
  })
  it('retains every previously supported record and labels the RDF limit on a large pair or a single large table', () => {
    // Three core statements, with two more for the translator, per record.
    const csv = (n: number) => 'Title,Translator\n' + 'Work,X\n'.repeat(n)
    const a = importCollection(csv(13000), 'csv', 'A')
    const b = importCollection(csv(13000), 'csv', 'B')
    const pair = combine({ name: 'A', dataset: a }, { name: 'B', dataset: b })
    expect(pair.collection!.citationOnly).toBe(true)
    expect(pair.rows.length).toBe(78000)
    expect(a.rows.length).toBe(65000)
    expect(pair.collection!.records.length).toBe(26000)
    expect(citation(pair.collection!.records[25999])).toContain('Translated by X')
    expect(facts(pair, pair.collection!.records[25999]).flat()).toContain('Work')
    const one = importCollection(csv(26000), 'csv')
    expect(one.collection!.citationOnly).toBe(true)
    expect(one.rows.length).toBe(78000)
    expect(one.graphs[0][2]).toBe(one.rows.length)
    expect(one.collection!.records[0].rows.length).toBe(3)
    expect(one.terms.some((term) => term[1].includes('/bibo/translator'))).toBe(false)
  }, 30000)
})
