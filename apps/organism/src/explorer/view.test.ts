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
  const back = vi.fn()
  const liveRead = vi.fn(read)
  const dispose = showWorkspace(
    app,
    { ...data, partial: 'Preview only' },
    {
      title: 'study',
      book,
      focus: 'urn:example:note',
      results: back,
      read: liveRead,
      keepSelection,
      choose: vi.fn(),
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
    liveRead,
    back,
    close() {
      dispose()
      host.remove()
    },
  }
}

describe('reading in Explorer', () => {
  it('compares two readings, records the sources of each statement, and restores the search', async () => {
    const { app, click, book, back, close } = await openStudy()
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
      expect(back).toHaveBeenCalledTimes(1)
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
  function stubWorker() {
    const send = vi.fn()
    const stop = vi.fn()
    const responses: ((value: unknown) => void)[] = []
    vi.stubGlobal('Worker', class {
      onmessage?: (event: { data: unknown }) => void
      terminate = stop
      postMessage(value: unknown) {
        send(value)
        responses.push(data => this.onmessage?.({ data }))
      }
    })
    return { send, stop, responses }
  }

  it('jumps to an exact block without another query and pauses page changes while editing', async () => {
    const { send, responses } = stubWorker()
    const { app, click, close, book, liveRead } = await openStudy()
    const block = (start: number, size: number, more: boolean) => ({
      total: 1041, more, answer: {
        head: { vars: ['row'] },
        results: { bindings: Array.from({ length: size }, (_, i) => ({
          row: { type: 'literal', value: String(start + i + 1) },
        })) },
      },
    })
    const number = () => app.querySelector<HTMLInputElement>('#pageNumber')!
    const go = () => app.querySelector<HTMLFormElement>('#goToPage')!.requestSubmit()
    try {
      click('view', 'query')
      click('queryTarget', 'loaded')
      click('run')
      responses[0](block(0, 100, true))
      expect(number().max).toBe('11')
      number().value = '12'
      go()
      number().value = '3.5'
      go()
      const editor = app.querySelector<HTMLTextAreaElement>('#query')!
      editor.value = 'ASK {}'
      editor.dispatchEvent(new Event('input', { bubbles: true }))
      expect(number().disabled).toBe(true)
      expect(send).toHaveBeenCalledOnce()
      click('restoreRun')
      number().value = '11'
      expect(number().disabled).toBe(false)
      expect(number().checkValidity()).toBe(true)
      expect(number().valueAsNumber).toBe(11)
      go()
      expect(send.mock.calls[1][0]).toEqual({ page: 1000 })
      responses[1](block(1000, 41, false))
      expect(number().value).toBe('11')
      expect(app.querySelector('#results tbody td')!.textContent).toContain('1001')
      number().value = '1'
      go()
      expect(send.mock.calls[2][0]).toEqual({ page: 0 })
      responses[2](block(0, 100, true))
      expect(number().value).toBe('1')
      expect(book).toHaveLength(0)
      expect(liveRead).not.toHaveBeenCalled()
    } finally { close(); vi.unstubAllGlobals() }
  })

  it('can keep a sample without a live read, query text or credentials', async () => {
    const store = vi.fn(async (_text: string, _count: number) => true)
    const { app, click, close, liveRead } = await openStudy(store)
    try {
      click('view', 'query')
      expect(app.querySelector('[data-act=keepSelection]')).toBeNull()
      click('queryTarget', 'loaded')
      const query = app.querySelector<HTMLTextAreaElement>('#query')!
      query.value = 'ASK { <urn:private> ?p ?o }'
      query.dispatchEvent(new Event('input', { bubbles: true }))
      click('keepSelection')
      expect(store).toHaveBeenCalledOnce()
      const [data, count] = store.mock.calls[0]
      expect(count).toBe(7)
      expect(data).toMatch(/^# Sophia \| Partial sample/)
      expect(data).not.toContain('urn:private')
      const verified = new Store()
      verified.load(data, { format: 'application/n-quads' })
      expect(verified.match()).toHaveLength(7)
      expect(liveRead).not.toHaveBeenCalled()
    } finally { close() }
  })

  it('retains distinct drafts, ignores old replies and keeps a sample visibly partial', async () => {
    const { app, book, click, close, liveRead } = await openStudy()
    const { send, stop, responses } = stubWorker()
    const question = () => app.querySelector<HTMLTextAreaElement>('#query')!
    const answer = (value: boolean) => ({ answer: { head: {}, boolean: value }, more: false })
    const live = 'ASK { GRAPH ?g { ?s ?p ?o } }'
    const privateText = 'ASK { GRAPH ?g { ?s <urn:only-here> ?o } }'
    try {
      click('view', 'query')
      expect(app.querySelector('[data-act=queryTarget][aria-pressed=true]')?.textContent).toBe('Live workspace')
      question().value = live
      click('run')
      click('queryTarget', 'loaded')
      expect(question().value).toBe(live)
      await Promise.resolve()
      expect(app.querySelector('#results')?.textContent).toBe('')
      expect(app.querySelector('#main')?.textContent).toContain('Sample only')
      expect(app.querySelector('[data-act=saveSelection]')).toBeTruthy()
      expect(app.querySelector('[data-act=keepSelection]')).toBeNull()
      question().value = privateText
      question().dispatchEvent(new Event('input', { bubbles: true }))
      click('run')
      const request = send.mock.calls[0][0]
      expect(request).toMatchObject({ text: privateText, size: 7 })
      const index = new Store()
      index.load(request.nquads, { format: 'application/n-quads' })
      expect(index.size).toBe(7)
      expect(request.nquads).toContain('Partial sample')
      click('queryTarget', 'live')
      expect(question().value).toBe(live)
      expect(stop).toHaveBeenCalledTimes(1)
      responses[0](answer(false))
      expect(app.querySelector('#results')?.textContent).toBe('')
      click('run')
      await vi.waitFor(() => expect(app.querySelector('#results')?.textContent).toContain('true'))
      click('queryTarget', 'loaded')
      expect(question().value).toBe(privateText)
      click('run')
      responses[1](answer(false))
      expect(app.querySelector('#results')?.textContent).toContain('false · loaded sample only')
      click('run')
      expect(send.mock.calls[2][0]).toEqual({ text: privateText })
      responses[2](answer(false))
      click('keepAnswer')
      expect(book[0]).toMatchObject({
        run: { text: privateText }, scope: expect.stringContaining('7 statements loaded here'),
        partial: expect.stringContaining('Preview only'),
      })
      expect(liveRead.mock.calls.map(call => call[0])).toEqual([live, live])
    } finally {
      close()
      vi.unstubAllGlobals()
    }
  })

  it('does not retry a failed local question on the live graph', async () => {
    const { app, click, close, liveRead } = await openStudy()
    const { responses } = stubWorker()
    try {
      click('view', 'query')
      click('queryTarget', 'loaded')
      click('run')
      responses[0]({ error: 'No local index' })
      expect(app.querySelector('#results')?.textContent).toBe('No local index')
      expect(app.querySelector('[data-act=queryTarget][data-id=loaded]')?.getAttribute('aria-pressed')).toBe('true')
      expect(liveRead).not.toHaveBeenCalled()
    } finally {
      close()
      vi.unstubAllGlobals()
    }
  })
})
