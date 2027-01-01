import { describe, expect, it, vi } from 'vitest'
import { Store } from 'oxigraph'
import { readFileSync } from 'node:fs'
import { RecentAnswers, sourceQuery, type ReadPage } from './answer-pages.js'
import { startExplorer } from './mount.js'
import { pack, type Finding } from './notebook.js'
import { recordQuery } from './query-record.js'
import { catalogQuery, results, type Read } from './source.js'
import { showWorkspace } from './view.js'

const text = 'SELECT ?g WHERE { GRAPH ?g {} }'
const at = '2026-12-19T17:15:51.190Z'

function live(start: number, count: number, cursor?: string) {
  const rows = Array.from({ length: count }, (_, i) => ({ g: '<urn:source:' + (start + i) + '>' }))
  return results({ variables: ['g'], rows, nextCursor: cursor })
}
function page(start: number, cursor = 'p' + start): ReadPage {
  return { start, text, at, data: { cursor, answer: live(start, 100, cursor) } }
}

describe('Exploring a result beyond its first page', () => {
  it('keeps a bounded, contiguous window and rejects a stuck cursor', () => {
    const answers = new RecentAnswers()
    for (let n = 0; n <= 9; n++) answers.show(page(n * 100))
    expect(answers.next).toBe(false)
    expect(() => answers.show(page(1000, 'p900'))).toThrow('stopped advancing')
    expect(() => answers.show(page(1100))).toThrow()
    expect(() => answers.show({ ...page(1000), text: 'ASK {}' })).toThrow()
    while (answers.move(true)) { /* back to first retained page */ }
    expect(answers.previous).toBe(false)
    expect(answers.current?.start).toBe(300)
    while (answers.move(false)) { /* forward to last page */ }
    expect(answers.current?.start).toBe(900)
    const huge = page(1000)
    huge.data.answer.results.bindings[0].g.value = 'x'.repeat(300_000)
    answers.show(huge)
    answers.show(page(1100))
    expect(answers.previous).toBe(false)
    answers.clear()
    expect(answers.current).toBeUndefined()
  })

  it('labels even the final page as an excerpt and omits the continuation', () => {
    const answer = live(100, 1, 'private-handle')
    const entry = recordQuery(text, 'Study', false, answer, 101, false, at, 100)
    expect(entry.title).toContain('101–101 of 101')
    expect(entry.partial).toContain('Partial')
    expect(pack([entry])).not.toContain('private-handle')
  })

  it('separates description and matching assertion for both RDF representations', () => {
    const db = new Store()
    db.load(readFileSync('src/explorer/examples/letter.nq', 'utf-8'), { format: 'application/n-quads' })
    const query = (kind: 'triple' | 'fields', match: boolean | 'count' | 'cited') =>
      results(JSON.parse(db.query(sourceQuery(kind, match), { results_format: 'application/sparql-results+json' }) as string))
        .results.bindings
    expect(query('fields', false)).toHaveLength(1)
    expect(query('fields', true)).toHaveLength(0)
    expect(query('triple', false)).toHaveLength(2)
    expect(query('fields', 'count')).toHaveLength(0)
    expect(query('triple', 'count').map((r) => r.matches.value)).toEqual(['1', '1'])
    const citations = query('fields', 'cited')
    expect(citations).toHaveLength(1)
    expect(citations[0].source.value).toContain('darwin-online')
    expect(citations[0].assertedIn).toBeUndefined()
    expect(query('triple', 'cited')).toHaveLength(2)
    const matches = query('triple', true)
    expect(matches).toHaveLength(2)
    expect(matches.filter((r) => r.reportedIn.value === r.assertedIn.value)).toHaveLength(1)
  })

  it('moves by explicit cursor, keeps edits separate and serves recent pages without refetch', async () => {
    const book: Finding[] = []
    const host = document.body.appendChild(document.createElement('div'))
    const app = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'))
    const store = new Store()
    store.load(Array.from({ length: 102 }, (_, i) =>
      '<urn:s> <urn:p> <urn:o> <urn:source:' + i + '> .').join('\n'), { format: 'application/n-quads' })
    const requests: Parameters<Read>[] = []
    const read: Read = async (...input) => {
      requests.push(input)
      const [query, limit, cursor] = input
      const offset = cursor === 'first-private' ? 100 : 0
      const all = results(JSON.parse(store.query(query, { results_format: 'application/sparql-results+json' }) as string))
      all.results.bindings = all.results.bindings.slice(offset, offset + (limit ?? 100))
      return { ...all, cursor: offset ? undefined : 'first-private' }
    }
    const close = showWorkspace(app, { graphs: [], rows: [], terms: [] },
      { title: 'Archive', book, initial: 'query', read, choose: () => {} })
    const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) => app.querySelector<T>(selector)!
    const next = () => get('[data-act=answerPage][data-id="1"]')
    const back = () => get('[data-act=answerPage][data-id="-1"]')
    try {
      const query = get<HTMLTextAreaElement>('#query')
      query.value = text
      get('[data-act=run]').click()
      await vi.waitFor(() => expect(next()).toBeTruthy())
      expect(back()).toBeNull()
      expect(requests).toHaveLength(1)
      query.value = 'ASK {}'
      query.dispatchEvent(new Event('input', { bubbles: true }))
      expect(next().disabled).toBeTruthy()
      get('[data-act=restoreRun]').click()
      expect(query.value).toBe(text)
      expect(next().disabled).toBe(false)
      next().click()
      await vi.waitFor(() => expect(back()).toBeTruthy())
      expect(get('#pageRange').textContent).toContain('101–102 of 102')
      expect(requests.at(-1)).toEqual([text, 100, 'first-private'])
      back().click()
      expect(get('#pageRange').textContent).toContain('1–100')
      next().click()
      expect(requests).toHaveLength(2)
      expect(next()).toBeNull()
      get('[data-act=keepAnswer]').click()
      expect(book[0].partial).toContain('Partial')
      expect(book[0].title).toContain('101–102')
      expect(JSON.parse(book[0].run!.result).results.bindings).toHaveLength(2)
      expect(pack(book)).not.toContain('first-private')
    } finally {
      close()
      host.remove()
    }
  })

  it('retains the observed page if the graph changed, never stitching in a new first page', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const requests: Parameters<Read>[] = []
    const read: Read = async (...input) => {
      requests.push(input)
      if (input[2] === 'after-two') throw Error('Cursor is stale')
      return live(0, 2, 'after-two')
    }
    const close = startExplorer(host, {
      title: 'Archive',
      read: (query, size, cursor) => query === catalogQuery ? Promise.resolve(live(0, 0)) : read(query, size, cursor),
    })
    const get = (selector: string) => host.shadowRoot!.querySelector<HTMLButtonElement>(selector)!
    try {
      get('#query').click()
      get('[data-act=run]').click()
      await vi.waitFor(() => expect(get('[data-act=answerPage]')).toBeTruthy())
      get('[data-act=answerPage]').click()
      await vi.waitFor(() => expect(get('#results').textContent).toContain('Cursor is stale'))
      expect(get('#results').textContent).toContain('urn:source:1')
      expect(requests).toHaveLength(2)
    } finally {
      close()
      host.remove()
    }
  })
})
