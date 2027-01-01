import { Store } from 'oxigraph'
import { describe, it, expect, vi } from 'vitest'
import { loadLayers, results } from './source.js'
import { showWorkspace } from './view.js'

async function openStudy(keepSelection?: (data: string, count: number) => Promise<boolean>) {
  const store = new Store()
  store.load(
    `
    @prefix ex: <urn:example:> .
    @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
    @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
    ex:one {
      ex:note rdfs:label "Line seven" .
      ex:note ex:references ex:first, ex:second .
      ex:first rdf:value "the light in the window"@en .
      ex:second rdf:value "the light at the window"@en .
    }
    ex:two {
      ex:note ex:references ex:first .
      ex:first rdf:value "the light in the window"@en .
    }`,
    { format: 'application/trig' },
  )
  const read = async (q: string) =>
    results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string))
  const data = await loadLayers(
    read,
    ['urn:example:one', 'urn:example:two'],
    new AbortController().signal,
    () => {},
  )
  const host = document.body.appendChild(document.createElement('div'))
  const app = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('section'))
  const book: unknown[] = []
  const visits: string[] = []
  const queries: string[] = []
  const liveRead = (q: string) => {
    queries.push(q)
    return read(q)
  }
  const dispose = showWorkspace(
    app,
    { ...data, partial: 'Preview only' },
    {
      title: 'study',
      book,
      focus: 'urn:example:note',
      results: () => { visits.push('results') },
      read: liveRead,
      keepSelection,
      choose: () => { visits.push('choose') },
    },
  )
  const click = (act: string, id?: string) =>
    app
      .querySelector<HTMLButtonElement>(
        '[data-act="' + act + '"]' + (id === undefined ? '' : '[data-id="' + id + '"]'),
      )!
      .click()
  return {
    app,
    book,
    click,
    queries,
    visits,
    close() {
      dispose()
      host.remove()
    },
  }
}

describe('reading in Explorer', () => {
  it('compares two readings, records the sources of each statement, and restores the search', async () => {
    const { app, click, book, visits, close } = await openStudy()
    try {
      expect(app.querySelector('#main h1')?.textContent).toContain('Line seven')
      click('reviewTexts')
      const input = app.querySelector<HTMLInputElement>('#intext')!
      input.value = 'LIGHT'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      const cards = Array.from(app.querySelectorAll<HTMLElement>('#excerpts .excerpt'))
      expect(cards).toHaveLength(2)
      expect(cards.map((c) => c.querySelector('mark')?.textContent)).toEqual(['light', 'light'])
      const first = cards.find((c) => c.textContent?.includes('light in'))!
      expect(first.querySelectorAll('[data-act=inspect]')).toHaveLength(4)
      const keep = first.querySelector<HTMLButtonElement>('[data-act=keep]')!
      keep.click()
      keep.click()
      expect(book).toHaveLength(1)
      expect(book[0]).toMatchObject({
        partial: 'Preview only',
        quads: expect.arrayContaining([
          expect.stringContaining('"the light in the window"@en <urn:example:one>'),
          expect.stringContaining('"the light in the window"@en <urn:example:two>'),
          expect.stringContaining('<urn:example:references> <urn:example:first>'),
        ]),
      })
      click('back')
      click('forward')
      expect(app.querySelector<HTMLInputElement>('#intext')?.value).toBe('LIGHT')
      click('back')
      click('back')
      expect(visits).toEqual(['results'])
    } finally {
      close()
    }
  })
  it('limits both excerpts and evidence to the chosen graph', async () => {
    const { app, click, close } = await openStudy()
    try {
      click('scope', '1')
      click('reviewTexts')
      expect(app.querySelectorAll('#excerpts .excerpt')).toHaveLength(1)
      expect(app.querySelectorAll('#excerpts [data-act=inspect]')).toHaveLength(2)
      expect(app.querySelector('#excerpts')?.textContent).not.toContain('light at')
    } finally {
      close()
    }
  })
})

it('keeps the command as run when the editor changes before Keep', async () => {
  const { app, book, click, close } = await openStudy()
  try {
    click('view', 'query')
    const area = app.querySelector<HTMLTextAreaElement>('#query')!
    const original = 'ASK { GRAPH ?g { ?s ?p ?o } }'
    area.value = original
    click('run')
    await vi.waitFor(() => expect(app.querySelector('#results')?.textContent).toContain('true'))
    area.value = 'ASK { GRAPH ?g { ?s <urn:new> ?o } }'
    area.dispatchEvent(new Event('input', { bubbles: true }))
    expect(app.querySelector<HTMLElement>('#queryEdited')?.hidden).toBe(false)
    click('keepAnswer')
    expect(book).toHaveLength(1)
    expect(book[0]).toMatchObject({ run: { text: original }, quads: [] })
    expect(app.querySelector('.notebook')?.textContent).toContain(original)
    expect(app.querySelector('.notebook [data-act=checkEvidence]')).toBeNull()
    expect(app.querySelector('.notebook [data-act=saveAnswer]')).toBeTruthy()
  } finally {
    close()
  }
})

describe('where a workspace query runs', () => {
  // Worker paging, cancellation, stale replies, local errors and scope
  // switching run in real browsers in scripts/explorer-sample.mts.
  it('can keep a sample without a live read, query text or credentials', async () => {
    const kept: [string, number][] = []
    const store = async (text: string, count: number) => {
      kept.push([text, count])
      return true
    }
    const { app, click, close, queries } = await openStudy(store)
    try {
      click('view', 'query')
      expect(app.querySelector('[data-act=keepSelection]')).toBeNull()
      click('queryTarget', 'loaded')
      const query = app.querySelector<HTMLTextAreaElement>('#query')!
      query.value = 'ASK { <urn:private> ?p ?o }'
      query.dispatchEvent(new Event('input', { bubbles: true }))
      click('keepSelection')
      expect(kept).toHaveLength(1)
      const [data, count] = kept[0]
      expect(count).toBe(7)
      expect(data).toMatch(/^# Sophia \| Partial sample/)
      expect(data).not.toContain('urn:private')
      const verified = new Store()
      verified.load(data, { format: 'application/n-quads' })
      expect(verified.match()).toHaveLength(7)
      expect(queries).toHaveLength(0)
    } finally { close() }
  })
})
