import { describe, expect, it } from 'vitest'
import { Store } from 'oxigraph'
import { bindingTerm, catalogQuery, isProjection, layerQuery, results } from './source.js'
import { register } from './register.js'
import { extensionRouteAppLinks, suiteAppLinks } from '../cell/hoja-suite.js'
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
    }
    try {
      registerShellExtensions([{ register }])
      expect(suiteAppLinks(input).find((a) => a.id === 'explorer')?.href).toBe(
        '/explorer?graph=notes&owner=user%3Aother',
      )
      expect(extensionRouteAppLinks(input, 'explorer')[0].href).toBe('/?graph=notes&owner=user%3Aother')
    } finally {
      resetShellExtensions()
    }
  })
})
