/**
 * The site without script: inline text stays text, each page drawn as escaped
 * HTML from the graph in its layout's order with the legal line and a working
 * waitlist form, llms.txt for agents. NO MOCKS: the real committed graph.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseNT } from '@shrubbery/nucleus'
import { LEGAL_LINE } from '../src/content.js'
import { DATA_FOSSIL, UX_FOSSIL } from '../src/fossil-paths.js'
import { inlineHtml, inlineTokens, paragraphs, safeHref } from '../src/inline.js'
import { NIDRA_FACE_IDS, ROUTE_NAMES, defaultNidraLayouts, layoutsFrom, validateNidraLayout, surfaceIri, UX_LAYOUT_JSON } from '../src/layout.js'
import { parseSite } from '../src/model.js'
import { llmsTxt, pageCells, staticPageHtml } from '../src/static-page.js'

const PUBLIC = join(__dirname, '..', 'public')
const model = parseSite(parseNT(readFileSync(join(PUBLIC, DATA_FOSSIL), 'utf8')))
const uxTriples = parseNT(readFileSync(join(PUBLIC, UX_FOSSIL), 'utf8'))
const layouts = layoutsFrom(uxTriples)

describe('inline text', () => {
  it('knows code and links, and nothing else', () => {
    expect(inlineTokens('Run `make` then [read](/run-locally).')).toEqual([
      { kind: 'text', text: 'Run ' }, { kind: 'code', text: 'make' }, { kind: 'text', text: ' then ' },
      { kind: 'link', text: 'read', href: '/run-locally' }, { kind: 'text', text: '.' },
    ])
    expect(paragraphs('one\n\ntwo\n  \nthree')).toEqual(['one', 'two', 'three'])
  })

  it('leaves an unsafe link as text and escapes everything it writes', () => {
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('//evil.example/')).toBeNull()
    expect(inlineHtml('[x](javascript:alert(1)) <b>&')).toBe('[x](javascript:alert(1)) &lt;b&gt;&amp;')
  })
})

describe('the layouts', () => {
  it('are in the graph for every page, and valid', () => {
    expect(Object.values(layouts.sources)).toEqual(ROUTE_NAMES.map(() => 'graph'))
    for (const route of ROUTE_NAMES) expect(validateNidraLayout(layouts.docs[route]).ok).toBe(true)
  })

  it('open the home page with the hero, then the one command, then the graph explained and what Nidra is, and end on the waitlist', () => {
    const cells = pageCells(layouts, 'home')
    expect(cells.slice(0, 5).map((c) => c.faceId)).toEqual([NIDRA_FACE_IDS.hero, NIDRA_FACE_IDS.run, NIDRA_FACE_IDS.cards, NIDRA_FACE_IDS.prose, NIDRA_FACE_IDS.about])
    expect(cells[1]!.iri).toBe('https://nidra.computer/id/section/home-run')
    expect(cells.some((c) => c.faceId === NIDRA_FACE_IDS.downloads)).toBe(false)
    expect(cells.at(-1)!.faceId).toBe(NIDRA_FACE_IDS.waitlist)
  })

  it('refuse a graph layout that names a face outside the catalogue, loudly', () => {
    const bad = structuredClone(defaultNidraLayouts().home)
    const root = bad.nodes[bad.rootNodeId]!
    if (root.kind === 'grid' && root.children.kind === 'fixed') (root.children.cells[0]!.descriptor as { faceId: string }).faceId = 'nidra.unknown.v1'
    expect(() => layoutsFrom([{ s: surfaceIri('home'), p: UX_LAYOUT_JSON, o: { type: 'literal', value: JSON.stringify(bad) } }])).toThrow(/failed validation/)
  })
})

describe('each page without script', () => {
  for (const route of ROUTE_NAMES) {
    it(`${route}: carries the legal line, the Source link, its title and every section's title`, () => {
      const html = staticPageHtml(model, layouts, route)
      expect(html).toContain(LEGAL_LINE)
      expect(html).toContain('<a href="https://github.com/sophia-labs/nidra">Source</a>')
      const page = model.pageBySlug.get(route)!
      for (const s of model.sectionsByPage.get(page.iri) ?? []) if (s.title) expect(html).toContain(inlineHtml(s.title))
      expect(html).not.toMatch(/<script/i)
    })
  }

  it('home: the description, all three ways to run it as rows, and a waitlist form that posts without script', () => {
    const html = staticPageHtml(model, layouts, 'home')
    expect(html).toContain('Connect a SQL warehouse and Nidra profiles its tables and columns')
    expect(html).toContain('<section id="run">')
    expect(html).toContain('curl -fsSL https://nidra.computer/install.sh | sh')
    expect(html).toContain('irm https://nidra.computer/install.ps1 | iex')
    expect(html).toContain('ghcr.io/sophia-labs/nidra')
    expect(html).not.toContain('nidra-gardend-20261103.tar.gz')
    expect(html).toMatch(/<form method="post" action="\/api\/waitlist">/)
    expect(html).toContain('name="email"')
  })

  it('advanced: the one command first, then both files with their SHA-256', () => {
    const html = staticPageHtml(model, layouts, 'download')
    expect(html.indexOf('install.sh')).toBeLessThan(html.indexOf('nidra-gardend-20261103.tar.gz'))
    for (const d of model.downloads) {
      expect(html).toContain(`href="/download/${d.fileName}"`)
      expect(html).toContain(d.sha256)
    }
  })

  it('serves the two install scripts as they are in the fork', () => {
    const sh = readFileSync(join(PUBLIC, 'install.sh'), 'utf8')
    const ps1 = readFileSync(join(PUBLIC, 'install.ps1'), 'utf8')
    expect(sh.startsWith('#!/bin/sh\n# Nidra: ask your databases questions in plain words.')).toBe(true)
    expect(sh).toContain('ghcr.io/sophia-labs/nidra:latest')
    expect(ps1).toContain("'ghcr.io/sophia-labs/nidra:latest'")
    const headers = readFileSync(join(PUBLIC, '_headers'), 'utf8')
    expect(headers).toMatch(/\/install\.sh\n {2}Content-Type: text\/plain; charset=utf-8/)
    expect(headers).toMatch(/\/install\.ps1\n {2}Content-Type: text\/plain; charset=utf-8/)
  })

  it('the CSP lets Cloudflare’s cookieless analytics through, and nothing else widens', () => {
    const csp = /Content-Security-Policy: (.*)/.exec(readFileSync(join(PUBLIC, '_headers'), 'utf8'))![1]!
    const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]))
    expect(directives['default-src']).toEqual(["'none'"])
    expect(directives['script-src']).toEqual(["'self'", 'https://static.cloudflareinsights.com'])
    expect(directives['connect-src']).toEqual(["'self'", 'https://cloudflareinsights.com'])
    for (const name of ['img-src', 'font-src', 'manifest-src']) expect(directives[name]).toEqual(["'self'"])
    expect(directives['style-src']).toEqual(["'self'", "'unsafe-inline'"])
    expect(directives['form-action']).toEqual(["'self'"])
    expect(directives['frame-ancestors']).toEqual(["'none'"])
  })

  it('llms.txt holds every page, the files and the legal line', () => {
    const text = llmsTxt(model, layouts, ROUTE_NAMES)
    expect(text.startsWith('# Nidra\n')).toBe(true)
    for (const page of model.pages) expect(text).toContain(`https://nidra.computer${page.path}`)
    for (const d of model.downloads) expect(text).toContain(d.sha256)
    expect(text.trimEnd().endsWith(LEGAL_LINE)).toBe(true)
  })
})
