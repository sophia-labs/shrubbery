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

  it('open the home page with the Download hero, then the graph explained, then what Nidra is, then the files, and end on the waitlist', () => {
    const cells = pageCells(layouts, 'home')
    expect(cells.slice(0, 5).map((c) => c.faceId)).toEqual([NIDRA_FACE_IDS.hero, NIDRA_FACE_IDS.cards, NIDRA_FACE_IDS.prose, NIDRA_FACE_IDS.about, NIDRA_FACE_IDS.downloads])
    expect(cells[1]!.iri).toBe('https://nidra.computer/id/section/home-gardend')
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

  it('home: the description, both downloads with their SHA-256, and a waitlist form that posts without script', () => {
    const html = staticPageHtml(model, layouts, 'home')
    expect(html).toContain('Connect a SQL warehouse and Nidra profiles its tables and columns')
    for (const d of model.downloads) {
      expect(html).toContain(`href="/download/${d.fileName}"`)
      expect(html).toContain(d.sha256)
    }
    expect(html).toMatch(/<form method="post" action="\/api\/waitlist">/)
    expect(html).toContain('name="email"')
  })

  it('llms.txt holds every page, the files and the legal line', () => {
    const text = llmsTxt(model, layouts, ROUTE_NAMES)
    expect(text.startsWith('# Nidra\n')).toBe(true)
    for (const page of model.pages) expect(text).toContain(`https://nidra.computer${page.path}`)
    for (const d of model.downloads) expect(text).toContain(d.sha256)
    expect(text.trimEnd().endsWith(LEGAL_LINE)).toBe(true)
  })
})
