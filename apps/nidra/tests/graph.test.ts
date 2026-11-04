/**
 * The `nidra-site` graph: the committed fossils are what the source gives, the
 * launch page's copy survives exactly, "NVIDIA" never names Nidra, and the
 * model reads back everything the site draws. NO MOCKS: the real files, the
 * real nucleus codec.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseNT } from '@shrubbery/nucleus'
import { parseFossilHeader } from '@shrubbery/source'
import { CHECKSUMS_FILE, CONTENT_REVISION, DOWNLOADS, LEGAL_LINE, PAGES, PRODUCT, SECTIONS } from '../src/content.js'
import { dataFossil, uxFossil, DATA_FOSSIL, UX_FOSSIL } from '../src/fossils.js'
import { NotTheSiteGraphError, formatBytes, parseSite } from '../src/model.js'
import { NIDRA_DATA_GRAPH, NIDRA_UX_GRAPH } from '../src/vocab.js'

const PUBLIC = join(__dirname, '..', 'public')
const committed = (file: string) => readFileSync(join(PUBLIC, file), 'utf8')

describe('the committed graph', () => {
  it('is exactly what content.ts and layout.ts give (run `pnpm --filter @shrubbery/nidra graph` after an edit)', () => {
    expect(committed(DATA_FOSSIL)).toBe(dataFossil())
    expect(committed(UX_FOSSIL)).toBe(uxFossil())
  })

  it('carries fossil provenance: the graph and the content revision as the capture time', () => {
    expect(parseFossilHeader(committed(DATA_FOSSIL))).toEqual({ graphIri: NIDRA_DATA_GRAPH, capturedAt: Date.parse(CONTENT_REVISION), source: 'apps/nidra/src/content.ts' })
    expect(parseFossilHeader(committed(UX_FOSSIL))?.graphIri).toBe(NIDRA_UX_GRAPH)
  })
})

describe('the copy that must survive from the launch page', () => {
  const model = parseSite(parseNT(committed(DATA_FOSSIL)))
  it('keeps the name, the description, "Coming soon", the contact line and the legal line exactly', () => {
    expect(model.product.title).toBe('Nidra')
    expect(model.product.description).toBe(
      'Connect a SQL warehouse and Nidra profiles its tables and columns, then compiles a semantic layer over them: a glossary of your business terms, what each column means, the joins that matter and named SQL for your metrics. Every customer gets an isolated knowledge graph that people and agents can read, correct and extend. Ask a question in plain language and you get the answer with the SQL behind it, and your Claude, Cursor or in-house agents can sign in to the same layer over MCP.',
    )
    expect(model.product.status).toBe('Coming soon')
    expect(`${model.product.contactLabel} ${model.product.contactEmail}`).toBe('Early access and questions: vera@sophia-labs.com')
    expect(model.product.legal).toBe('Nidra is built on NVIDIA Auto Ontology (Apache-2.0). Sophia Labs is not affiliated with NVIDIA.')
    expect(LEGAL_LINE).toBe(model.product.legal)
  })

  it('never puts NVIDIA in Nidra’s name or branding (names, taglines, page titles, nav, kickers, headings)', () => {
    const branding = [PRODUCT.title, PRODUCT.tagline, PRODUCT.status, PRODUCT.statusNote, ...PAGES.flatMap((p) => [p.title, p.navLabel, p.kicker ?? '']), ...SECTIONS.flatMap((s) => [s.kicker ?? '', s.title ?? ''])]
    expect(branding.filter((text) => /nvidia/i.test(text))).toEqual([])
  })
})

describe('the model', () => {
  const model = parseSite(parseNT(committed(DATA_FOSSIL)))

  it('reads the four pages in order, each with its path', () => {
    expect(model.pages.map((p) => [p.slug, p.path])).toEqual([['home', '/'], ['how-it-works', '/how-it-works'], ['run-locally', '/run-locally'], ['download', '/download']])
  })

  it('reads every section of every page in order, and its items in order', () => {
    for (const page of PAGES) {
      const want = SECTIONS.filter((s) => s.page === page.slug)
      const got = model.sectionsByPage.get(model.pageBySlug.get(page.slug)!.iri) ?? []
      expect(got.map((s) => s.title)).toEqual(want.map((s) => s.title ?? ''))
      for (const [i, s] of got.entries()) expect(s.items.map((item) => item.code || item.title)).toEqual((want[i]!.items ?? []).map((item) => item.code ?? item.title))
    }
  })

  it('reads the downloads with their sizes, sums and URLs, and the checksum file', () => {
    expect(model.downloads.map((d) => [d.fileName, d.bytes, d.sha256, d.href])).toEqual(DOWNLOADS.map((d) => [d.fileName, d.bytes, d.sha256, `/download/${d.fileName}`]))
    expect(model.product.checksumsHref).toBe(`/download/${CHECKSUMS_FILE}`)
    for (const d of model.downloads) expect(d.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(formatBytes(11581371)).toBe('11.6 MB')
    expect(formatBytes(365117235)).toBe('365.1 MB')
  })

  it('says each file’s license beside it, with the license text linked', () => {
    const [engine, image] = model.downloads
    expect(engine!.license).toBe('The Nidra engine, [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), built on NVIDIA Auto Ontology (Sophia Labs is not affiliated with NVIDIA).')
    expect(image!.license).toContain('The Sophia engine (gardend) image, [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/); commercial use by arrangement with Sophia Labs.')
    expect(image!.license).toContain('ONNX Runtime ([MIT]')
    expect(image!.license).toContain('multilingual-e5-small embedding model ([MIT](https://huggingface.co/intfloat/multilingual-e5-small), intfloat)')
  })

  it('refuses a graph that is not the site graph', () => {
    expect(() => parseSite(parseNT('<urn:x> <urn:p> "o" .\n'))).toThrow(NotTheSiteGraphError)
  })
})
