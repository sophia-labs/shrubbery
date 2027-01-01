import { describe, expect, it } from 'vitest'
import { Store } from 'oxigraph'
import {
  bindingTerm,
  catalog,
  catalogQuery,
  countGraphs,
  defaultTriples,
  isProjection,
  layerQuery,
  loadLayers,
  readSource,
  titleQuery,
  overviewQuery,
  membersQuery,
  describeQuery,
  neighborhood,
  searchQuery,
  results,
} from './source.js'
import { register } from './register.js'
import { shellApps } from '../cell/app-list.js'
import { registerShellExtensions, resetShellExtensions } from '../cell/shell-extensions.js'

describe('Explorer', () => {
  it('reads the same assertion in both graphs and keeps the language', () => {
    const store = new Store()
    store.load(
      '<urn:s> <urn:p> "word"@en <urn:left> .\n<urn:s> <urn:p> "word"@en <urn:right> .\n<urn:s> <urn:p> "mot"@fr <urn:right> .',
      { format: 'application/n-quads' },
    )
    const run = (q: string) =>
      results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string)).results
        .bindings
    const names = run(catalogQuery).map(({ g }) => g.value)
    expect(names.sort()).toEqual(['urn:left', 'urn:right'])
    expect(run(layerQuery(names))).toHaveLength(3)
    expect(run(layerQuery(['urn:left']))[0].o['xml:lang']).toBe('en')
    expect(
      run(layerQuery(['urn:right']))
        .map(({ o }) => o['xml:lang'])
        .sort(),
    ).toEqual(['en', 'fr'])
  })
  it('keeps cursor and term identity across engine versions', () => {
    expect(bindingTerm('_:abc')).toEqual({ type: 'bnode', value: 'abc' })
    expect(bindingTerm('"word"@en')).toEqual({ type: 'literal', value: 'word', 'xml:lang': 'en' })
    expect(results({ rows: [{ x: '"1"^^<urn:int>' }], next: 'after' })).toMatchObject({
      cursor: 'after',
      results: { bindings: [{ x: { datatype: 'urn:int' } }] },
    })
    expect(results({ head: { vars: ['s'] }, results: { bindings: [] }, nextCursor: 'after' }).cursor).toBe('after')
    expect(() => results({})).toThrow()
    expect(() => layerQuery(['urn:untrusted> } ?s ?p ?o'])).toThrow()
    expect(isProjection('urn:mnemosyne:local:graph:x:projection:document:d')).toBe(true)
  })
  it('carries the owner into Explorer and back to Garden', () => {
    const input = {
      deploymentMode: 'hosted' as const,
      env: {},
      userId: 'viewer',
      dev: false,
      graphId: 'notes',
      owner: 'user:other',
      declared: ['garden'],
      inShell: false,
      current: 'explorer',
    }
    try {
      registerShellExtensions([{ register }])
      expect(shellApps(input).find((a) => a.id === 'explorer')?.href).toBe(
        '/explorer?graph=notes&owner=user%3Aother',
      )
      expect(shellApps(input)[0].href).toBe('/?graph=notes&owner=user%3Aother')
    } finally {
      resetShellExtensions()
    }
  })
  it('pages through the catalogue and assertions without changing the workspace or merging graphs', async () => {
    const cursors: unknown[] = []
    const read = readSource(
      {
        async callTool(name, args) {
          expect(name).toBe('sparql_query')
          expect(args.graphId).toBe('demo')
          cursors.push(args.cursor)
          const g = args.cursor ? '<urn:b>' : '<urn:a>'
          if (args.query === catalogQuery) return { rows: [{ g }], next: args.cursor ? undefined : 'names' }
          expect(args.query).toBe(layerQuery(['urn:a', 'urn:b']))
          const row = { g, s: '<urn:s>', p: '<urn:p>', o: '"dos"@es' }
          return { rows: [row], next: args.cursor ? undefined : 'data' }
        },
      },
      'demo',
    )
    const { signal } = new AbortController()
    const { names, blank } = await catalog(read, signal)
    expect(blank).toBe(0)
    const data = await loadLayers(read, names, signal, () => {})
    expect(cursors).toEqual([undefined, 'names', undefined, 'data'])
    expect(data.rows).toEqual([
      [0, 1, 2, 0],
      [0, 1, 2, 1],
    ])
    expect(data.terms[2]).toEqual(['l', 'dos', 'es', ''])
    expect(data.partial).toBeUndefined()
  })
  it('marks incomplete results and refuses repeated cursors', async () => {
    const { signal } = new AbortController()
    const row = { g: '<urn:a>', s: '<urn:s>', p: '<urn:p>', o: '_:object' }
    const next = async () => results({ rows: [row], next: 'same' })
    const stopped = async () => results({ rows: [row], warnings: ['truncated'] })
    expect((await loadLayers(next, ['urn:a'], signal, () => {}, 1)).partial).toBeTruthy()
    expect((await loadLayers(stopped, ['urn:a'], signal, () => {})).partial).toBeTruthy()
    await expect(loadLayers(next, ['urn:a'], signal, () => {})).rejects.toThrow('stopped advancing')
    await expect(catalog(next, signal)).rejects.toThrow('stopped advancing')
  })
  it('discards a pending read when the user leaves the workspace', async () => {
    const task = new AbortController()
    const read = async () => {
      task.abort()
      return results({ rows: [] })
    }
    await expect(loadLayers(read, ['urn:a'], task.signal, () => {})).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('lookup and preview', () => {
  const store = new Store()
  store.load(
    `
  <urn:work> <urn:label> "Name [one]"@en <urn:a> .
  <urn:work> <urn:label> "Name [one]"@en <urn:b> .
  <urn:work> <urn:cites> <urn:ref> <urn:a> .
  <urn:work> <urn:cites> <urn:ref> <urn:b> .
  <urn:other> <urn:cites> <urn:ref> <urn:a> .
  <urn:ref> <urn:text> "Example" <urn:a> .
  <urn:hidden> <urn:label> "Name [one]"@en <urn:c> .
  <urn:hidden> <urn:cites> <urn:ref> <urn:c> .
 `,
    { format: 'application/n-quads' },
  )
  const read = async (q: string) =>
    results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string))
  it('restricts names and IRIs to selected graphs and escapes search syntax', async () => {
    for (const q of ['nAME [one]', '<urn:work>']) {
      const page = await read(searchQuery(['urn:a'], q))
      expect([...new Set(page.results.bindings.map((b) => b.s.value))]).toEqual(['urn:work'])
      expect(page.results.bindings.every((b) => b.g.value === 'urn:a')).toBe(true)
    }
    expect((await read(searchQuery(['urn:a'], '") } UNION { ?s ?p ?o } #'))).results.bindings).toEqual([])
    expect(() => searchQuery([], 'a')).toThrow()
    expect(() => searchQuery(['urn:a'], '   ')).toThrow()
  })
  it('follows nearby citations without crossing scope or double-counting repeated reads', async () => {
    const data = await neighborhood(read, ['urn:a', 'urn:b'], 'urn:work', new AbortController().signal)
    expect(data.partial).toMatch(/neighborhood/)
    expect(data.rows).toHaveLength(6)
    expect(data.graphs.map((g) => g[2])).toEqual([4, 2])
    expect(data.terms.map((t) => t[1])).toContain('urn:other')
    expect(data.terms.map((t) => t[1])).not.toContain('urn:hidden')
  })
  it('keeps blank nodes in separate query responses apart', async () => {
    let n = 0
    const lookup = async () =>
      results({
        rows: n++
          ? [{ g: '<urn:a>', s: '<urn:ref>', p: '<urn:p>', o: '_:x' }]
          : [
              { g: '<urn:a>', s: '<urn:work>', p: '<urn:p>', o: '_:x' },
              { g: '<urn:a>', s: '<urn:work>', p: '<urn:p>', o: '<urn:ref>' },
            ],
      })
    const data = await neighborhood(lookup, ['urn:a'], 'urn:work', new AbortController().signal)
    expect(data.terms.filter((t) => t[0] === 'b')).toHaveLength(2)
  })
})
describe('independent ways into a collection', () => {
  const store = new Store()
  store.load(
    `
    @prefix ex: <urn:fixture:> .
    @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
    ex:left {ex:note a ex:Note ; rdfs:label "Paper [A]" ; ex:ref ex:work .}
    ex:right {ex:note a ex:Note ; rdfs:label "Paper [A]" ; ex:ref ex:work .
      ex:another a ex:Note ; ex:ref ex:other .}
    ex:elsewhere {ex:other a ex:Note ; rdfs:label "Paper [A]" ; ex:secret ex:note .}
  `,
    { format: 'application/trig' },
  )
  const run = (q: string) =>
    results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string)).results
      .bindings
  const graphs = ['urn:fixture:left', 'urn:fixture:right']
  it('looks up titles once per subject and offers a separate full-text search', () => {
    expect(run(titleQuery(graphs, 'pAPER [A]')).map((r) => r.s.value)).toEqual(['urn:fixture:note'])
    expect(run(titleQuery(graphs, '") } UNION { ?s ?p ?o } #'))).toHaveLength(0)
    expect(run(titleQuery(graphs, 'urn:fixture:note'))).toHaveLength(0)
    expect(run(searchQuery(graphs, 'urn:fixture:note')).length).toBeGreaterThan(0)
  })
  it('counts named subjects once per type and relationship, and loads only the requested entities', () => {
    for (const kind of ['types', 'links'] as const) {
      const rows = run(overviewQuery(graphs, kind))
      expect(rows).toHaveLength(1)
      expect(rows[0].n.value).toBe('2')
      const value = kind === 'types' ? 'urn:fixture:Note' : 'urn:fixture:ref'
      expect(rows[0].item.value).toBe(value)
      const ids = run(membersQuery(graphs, kind, value)).map((r) => r.s.value)
      expect(ids.sort()).toEqual(['urn:fixture:another', 'urn:fixture:note'])
      const described = run(describeQuery(graphs, ids))
      expect(described).toHaveLength(8)
      expect(described.every((r) => graphs.includes(r.g.value))).toBe(true)
      expect(() => membersQuery(graphs, kind, 'urn:bad> ?a ?b ?c')).toThrow()
    }
  })
  it('retries an oversized first page and propagates the error if the fallback also fails', async () => {
    const sizes: Array<number | undefined> = []
    const read = async (_: string, size?: number) => {
      sizes.push(size)
      if (size !== 2500) throw Error('Response too large')
      return results({ rows: [{ g: '<urn:fixture:left>', s: '<urn:work>', p: '<urn:p>', o: '"a"' }] })
    }
    const data = await loadLayers(read, graphs, new AbortController().signal, () => {})
    expect(data.rows.length).toBe(1)
    expect(sizes).toEqual([10000, 2500])
    await expect(
      loadLayers(
        async () => {
          throw Error('Response too large')
        },
        graphs,
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow('Response too large')
  })
  it('retries a size-limited read at the same cursor without dropping or duplicating a page', async () => {
    const row = { g: '<urn:fixture:left>', s: '<urn:work>', p: '<urn:p>', o: '"a"' }
    const read = async (_: string, size?: number, cursor?: string) => {
      if (!cursor) return results({ rows: [row], next: 'second' })
      if ((size || 0) > 2500) throw Error('Response too large')
      return results({ rows: [{ ...row, o: '"b"' }] })
    }
    const data = await loadLayers(read, graphs, new AbortController().signal, () => {})
    expect(data.rows.length).toBe(2)
    expect(data.terms.map((t) => t[1])).toContain('b')
  })
})

describe('The default graph and the named graph inventory', () => {
  const signal = () => new AbortController().signal
  const graph = (name: string, n: string) => ({
    g: { type: 'uri', value: name }, n: { type: 'literal', value: n, datatype: 'http://www.w3.org/2001/XMLSchema#integer' },
  })
  const counted = (rows: unknown[], meta = {}) => results({ variables: ['g', 'n'], rows, ...meta })

  it('separates the default graph, including when the same triple is also in a named graph', async () => {
    const db = new Store()
    db.load('<urn:s> <urn:p> "one" . <urn:a> { <urn:s> <urn:p> "one","two" }', { format: 'application/trig' })
    const read = async (q: string) => results(JSON.parse(db.query(q, { results_format: 'application/sparql-results+json' }) as string))
    const d = await loadLayers(read, 'default', signal(), () => {})
    expect(d.graphs).toEqual([['Default graph', '', 1]])
    expect(d.rows).toEqual([[0, 1, 2, 0]])
    expect(d.terms[2][1]).toBe('one')
    expect(defaultTriples).not.toContain('GRAPH')
    expect(await countGraphs(read, ['urn:z', 'urn:a', 'urn:a'], signal())).toEqual([
      { iri: 'urn:a', count: 2 }, { iri: 'urn:z', count: 0 },
    ])
    await expect(loadLayers(async () => results({
      rows: [{ g: '<urn:a>', s: '<urn:a>', p: '<urn:p>', o: '"one"' }]
    }), 'default', signal(), () => {})).rejects.toThrow(/invalid statement/)
  })

  it('publishes counts only after the last page and checks every key and number', async () => {
    const names = ['urn:x', 'urn:a', 'urn:b']
    const read = async (_q: string, _n?: number, cursor?: string) => cursor === '2'
      ? counted([graph('urn:a', '7')]) : counted([graph('urn:b', '10')], { next: '2' })
    expect(await countGraphs(read, names, signal())).toEqual([
      { iri: 'urn:b', count: 10 }, { iri: 'urn:a', count: 7 }, { iri: 'urn:x', count: 0 },
    ])
    for (const bad of [
      counted([], { warnings: ['truncated'] }),
      counted([], { next: '2' }),
      counted([graph('urn:wrong', '7')]),
      counted([graph('urn:x', '-1')]),
      counted([graph('urn:x', '9007199254740993')]),
      counted([graph('urn:x', '7'), graph('urn:x', '7')]),
      results({ boolean: false }),
    ]) await expect(countGraphs(async () => bad, names, signal())).rejects.toThrow()
    const abort = new AbortController()
    await expect(countGraphs(async () => {
      abort.abort()
      return counted([graph('urn:x', '7')])
    }, names, abort.signal)).rejects.toThrow()
  })
})
