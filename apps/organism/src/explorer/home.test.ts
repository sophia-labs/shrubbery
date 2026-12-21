import { Store } from 'oxigraph'
import { afterEach, expect, it, describe, vi } from 'vitest'
import { catalogQuery, results, type Read } from './source.js'
import { documentsQuery } from './documents.js'
import { startExplorer, mount } from './mount.js'
import { notebookLink } from '../cell/notebook-links.js'

function makeCollection() {
  const store = new Store()
  store.load(
    `
  @prefix doc: <http://mnemosyne.dev/doc#> .
  @prefix dc: <http://purl.org/dc/terms/> .
  @prefix ex: <urn:fixture:> .
  @prefix m: <https://mnemosyne.local/ns#> .
  @prefix d: <urn:mnemosyne:local:document:> .
  ex:archive { ex:first a ex:Letter ; dc:title "Letter A" ; ex:sender ex:person . }
  ex:catalogue { ex:second a ex:Book ; dc:title "Letter B" . }
  ex:projection:workspace {
    d:first a doc:TipTapDocument ; dc:title "Letter" .
    d:second a doc:TipTapDocument ; dc:title "Introduction" .
  }
  ex:projection:document:first {d:first m:body "This is the preface under study." .}
  ex:projection:document:second {d:second m:body "A second preface" .}
  <urn:other:projection:document:first> {d:first m:body "Different workspace" .}
 `,
    { format: 'application/trig' },
  )
  return (q: string) =>
    results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string))
}

const cleanup: Array<() => void> = []
afterEach(() => {
  for (const done of cleanup.splice(0)) done()
  vi.useRealTimers()
})
function fixture() {
  const el = document.body.appendChild(document.createElement('div'))
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => el.shadowRoot!.querySelector<T>(s)!
  cleanup.push(() => el.remove())
  return { el, get }
}
function historyOf(execute: Read) {
  const queries: Parameters<Read>[] = []
  const read: Read = (...input) => {
    queries.push(input)
    return execute(...input)
  }
  return { read, queries }
}

function home(read: Read) {
  const fixtureHost = fixture()
  cleanup.push(startExplorer(fixtureHost.el, { title: 'research', read }))
  return fixtureHost
}
describe('Ways into a workspace', () => {
  it('waits for an idle home, reads a summary once per selection, and cancels work on exit', async () => {
    vi.useFakeTimers()
    const run = makeCollection()
    const { read, queries } = historyOf(async (q: string) => run(q))
    const { el, get } = home(read)
    await vi.advanceTimersByTimeAsync(20)
    expect(queries).toEqual([[catalogQuery, 1000, undefined]])
    expect(get('summary').textContent).toContain('2 of 6')
    expect(get('#documents').hidden).toBe(false)
    expect(get('.layers input')).toBeNull()
    const scopes = get<HTMLDetailsElement>('#scopes')
    function toggle(open: boolean) {
      scopes.open = open
      scopes.dispatchEvent(new Event('toggle'))
    }
    toggle(true)
    get('#none').click()
    get('.layers input[value="urn:fixture:archive"]').click()
    await vi.advanceTimersByTimeAsync(1000)
    expect(queries).toHaveLength(1)
    toggle(false)
    await vi.advanceTimersByTimeAsync(500)
    expect(queries).toHaveLength(2)
    expect(get('#buckets').textContent).toContain('Letter')
    expect(get('#buckets').textContent).not.toContain('Book')
    get('[data-kind=graphs]').click()
    get('[data-kind=types]').click()
    expect(queries).toHaveLength(2)
    get('[data-kind=links]').click()
    await vi.advanceTimersByTimeAsync(10)
    expect(get('#buckets').textContent).toContain('sender')
    expect(queries).toHaveLength(3)
    toggle(true)
    get('#all').click()
    toggle(false)
    el.remove()
    await vi.advanceTimersByTimeAsync(500)
    expect(queries).toHaveLength(3)
  })
  it('limits graph controls to a page while all graph names remain searchable', async () => {
    vi.useFakeTimers()
    const { el, get } = home(async () =>
      results({ rows: Array.from({ length: 342 }, (_, i) => ({ g: '<urn:archive:' + i + '>' })) }),
    )
    await vi.advanceTimersByTimeAsync(5)
    const scopes = get<HTMLDetailsElement>('#scopes')
    scopes.open = true
    scopes.dispatchEvent(new Event('toggle'))
    const checks = () => el.shadowRoot!.querySelectorAll('.layers input')
    expect(checks()).toHaveLength(120)
    get('.layers button').click()
    expect(checks()).toHaveLength(240)
    const filter = get<HTMLInputElement>('#filter')
    filter.value = ':341'
    filter.dispatchEvent(new Event('input'))
    expect(checks()).toHaveLength(1)
    get('.layers input').click()
    expect(get('summary').textContent).toContain('341 of 342')
  })
  it('reuses the catalogue and overview on a short trip home and always honors refresh', async () => {
    vi.useFakeTimers()
    const run = makeCollection()
    const { read, queries } = historyOf(async (q: string) => run(q))
    const { get } = home(read)
    await vi.advanceTimersByTimeAsync(500)
    expect(queries).toHaveLength(2)
    get('#example').click()
    get('[data-act=home]').click()
    await vi.advanceTimersByTimeAsync(500)
    expect(get('#buckets').textContent).toContain('Letter')
    expect(queries).toHaveLength(2)
    get('#fresh').click()
    await vi.advanceTimersByTimeAsync(500)
    expect(queries).toHaveLength(4)
    get('#dates').click()
    await vi.advanceTimersByTimeAsync(46000)
    get('[data-act=home]').click()
    await vi.advanceTimersByTimeAsync(500)
    expect(queries).toHaveLength(6)
  })
  it('a fast search costs one title read and no background summary while results are open', async () => {
    vi.useFakeTimers()
    const run = makeCollection()
    const { read, queries } = historyOf(async (q: string) => run(q))
    const { get } = home(read)
    await vi.advanceTimersByTimeAsync(10)
    get<HTMLInputElement>('.entry-actions input').value = 'Letter B'
    get('#find').click()
    await vi.advanceTimersByTimeAsync(1000)
    expect(get('.matches').textContent).toContain('Letter B')
    expect(get('#fullText').hidden).toBe(false)
    expect(queries).toHaveLength(2)
    get('#dismiss').click()
    await vi.advanceTimersByTimeAsync(500)
    expect(queries).toHaveLength(3)
  })
  it('ignores a late response after cancellation and offers a fresh search', async () => {
    vi.useFakeTimers()
    const run = makeCollection()
    let finish!: () => void
    const wait = new Promise<void>((r) => {
      finish = r
    })
    const { get } = home(async (q) => {
      if (q.includes('letter a')) await wait
      return run(q)
    })
    await vi.advanceTimersByTimeAsync(10)
    const input = get<HTMLInputElement>('.entry-actions input')
    input.value = 'letter a'
    get('#find').click()
    get('#cancel').click()
    input.value = 'letter b'
    get('#find').click()
    await vi.advanceTimersByTimeAsync(10)
    finish()
    await vi.advanceTimersByTimeAsync(10)
    expect(get('.matches').textContent).toContain('Letter B')
    expect(get('.matches').textContent).not.toContain('Letter A')
  })
  it.each([
    ['viewer', 'archive', false, false],
    ['editor', 'archive', true, true],
    ['different workspace', 'unknown', true, false],
  ] as const)(
    'keeps an example local and offers the save action only in the bound workspace (%s)',
    (_, graphId, writable, show) => {
      const { el, get } = fixture()
      const tools: string[] = []
      const callTool = (name: string) => {
        tools.push(name)
        throw Error('The local example may not contact Garden')
      }
      cleanup.push(
        mount(el, {
          graphId: 'archive',
          contract: { rawMcp: { callTool } },
          url: new URL('https://example.org/explorer?graph=unknown&write=true&example=hamlet'),
          notebookWorkspace: { graphId, writable, label: 'Test', documentHref: () => '', isCurrent: () => true },
        } as unknown as Parameters<typeof mount>[1]),
      )
      get('[data-act=keepPair]').click()
      expect(!!get('[data-act=sendNote]')).toBe(show)
      expect(tools).toEqual([])
    },
  )
})
describe('Reading a Garden document', () => {
  const workspace = 'urn:fixture:projection:workspace'
  it('lists titles without loading bodies, searches one projection and quotes search terms', () => {
    const run = makeCollection()
    const query = (phrase: string, offset = 0) => run(documentsQuery(workspace, phrase, offset)).results.bindings
    expect(documentsQuery(workspace, '')).not.toContain('#body')
    expect(query('').map((b) => b.title.value)).toEqual(['Introduction', 'Letter'])
    expect(query('', 1)).toHaveLength(1)
    expect(query('preface')).toHaveLength(2)
    expect(query('second')[0].piece.value).toBe('A second preface')
    expect(query('letter')[0].piece).toBeUndefined()
    expect(query('Different workspace')).toHaveLength(0)
    expect(query('") } UNION { ?s ?p ?o } #')).toHaveLength(0)
    expect(() => documentsQuery(workspace, '', -1)).toThrow()
  })
  it('waits for a listed id, resolves once in the expected graph and respects other route targets', () => {
    const url = new URL('https://example.org/g/research?owner=user%3Aabc&explorerDocument=note-1')
    const resolve = notebookLink(url, 'research')!
    expect(resolve('research', [])).toBeNull()
    const docs = [{ id: 'note-1' }]
    expect(resolve('unrelated', docs)).toBeNull()
    expect(resolve('research', docs)).toBe('note-1')
    expect(resolve('research', docs)).toBeNull()
    expect(notebookLink(url, 'unrelated')).toBeNull()
    url.searchParams.set('object', 'another-target')
    expect(notebookLink(url, 'research')).toBeNull()
    url.searchParams.delete('object')
    url.searchParams.set('explorerDocument', '../other')
    expect(notebookLink(url, 'research')).toBeNull()
  })
})

describe('Graph names that are blank nodes', () => {
  it('keeps the IRIs available and loads blank graph names without interpolating response labels', async () => {
    vi.useFakeTimers()
    const store = new Store()
    store.load(
      '<urn:s> <urn:label> "edition" <urn:book> .\n<urn:s> <urn:label> "first" _:one .\n<urn:s> <urn:label> "second" _:two .',
      { format: 'application/n-quads' },
    )
    const { read, queries } = historyOf(async (q: string) =>
      results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string)),
    )
    const { get } = home(read)
    await vi.advanceTimersByTimeAsync(18)
    expect(get('#blankGraphs').hidden).toBe(false)
    expect(get('#blankGraphs').textContent).toContain('· 2')
    expect(get('summary').textContent).toContain('1 of 1')
    get('#blankGraphs').click()
    await vi.advanceTimersByTimeAsync(36)
    expect(queries[1][0]).toContain('isBlank(?g)')
    expect(queries[1][0]).not.toContain('_:')
    expect(get('#scope').textContent).toContain('2 statements')
  })
})

it('surfaces reported claims from the existing summary and opens the selected graphs on demand', async () => {
  vi.useFakeTimers()
  const store = new Store()
  store.load(
    '@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> . <urn:catalog> { <urn:r> a rdf:Statement ; rdf:subject <urn:s> ; rdf:predicate <urn:p> ; rdf:object "reported" . }',
    { format: 'application/trig' },
  )
  const { read, queries } = historyOf(async (q: string) =>
    results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string)),
  )
  const { get } = home(read)
  await vi.advanceTimersByTimeAsync(500)
  expect(queries).toHaveLength(2)
  const control = get('#directories button')
  expect(control.textContent).toBe('Reported claims')
  control.click()
  await vi.advanceTimersByTimeAsync(50)
  expect(queries).toHaveLength(3)
  expect(get('.claimItem').textContent).toContain('No match')
})

it('counts only on demand, keeps graph identities and drops old counts on selection changes', async () => {
  vi.useFakeTimers()
  const run = makeCollection()
  const { read, queries } = historyOf(async (q: string) => run(q))
  const { get, el } = home(read)
  await vi.advanceTimersByTimeAsync(20)
  get('[data-kind=graphs]').click()
  expect(queries).toHaveLength(1)
  expect(get('#graphCounts').hidden).toBe(false)
  get('#countGraphs').click()
  await vi.advanceTimersByTimeAsync(20)
  expect(queries).toHaveLength(2)
  expect(queries[1][0]).toContain('GROUP BY ?g')
  expect(get('#graphCounts .caption').textContent).toContain('5 statements')
  expect(get('#buckets .bucket').title).toBe('urn:fixture:archive')
  expect(Array.from(el.shadowRoot!.querySelectorAll('#buckets b'), (b) => b.textContent)).toEqual(['3', '2'])
  const scopes = get<HTMLDetailsElement>('#scopes')
  scopes.open = true
  scopes.dispatchEvent(new Event('toggle'))
  get('.layers input[value="urn:fixture:archive"]').click()
  expect(get('#graphCounts').hidden).toBe(true)
  scopes.open = false
  scopes.dispatchEvent(new Event('toggle'))
  await vi.advanceTimersByTimeAsync(300)
  expect(get('#countGraphs').textContent).toBe('Count statements')
  expect(get('#buckets .bucket').title).toBe('urn:fixture:catalogue')
  expect(queries).toHaveLength(2)
  get('#defaultGraph').click()
  await vi.advanceTimersByTimeAsync(10)
  expect(get('#notice').textContent).toContain('default graph has no statements')
})
