/**
 * graph.ts — the site's words as triples (content.ts → `nidra-site` user:rdf).
 *
 * Deterministic: the same content gives the same N-Triples, sorted, so the
 * committed fossil in public/graph can be checked against the source
 * (`pnpm --filter @shrubbery/nidra graph --check`).
 */

import { termToNT, type Term, type Triple } from '@shrubbery/nucleus'
import type { DownloadContent, ItemContent, PageContent, ProductContent, SectionContent } from './content.js'
import { DCT_DESCRIPTION, DCT_TITLE, PRODUCT_IRI, RDF_TYPE, XSD_INTEGER, idIri, nid } from './vocab.js'

export interface SiteSource {
  readonly product: ProductContent
  readonly pages: readonly PageContent[]
  readonly sections: readonly SectionContent[]
  readonly downloads: readonly DownloadContent[]
  /** The checksum file beside the downloads (served at /download/<file>). */
  readonly checksumsFile: string
}

const lit = (value: string): Term => ({ type: 'literal', value })
const int = (value: number): Term => ({ type: 'literal', value: String(value), datatype: XSD_INTEGER })
const iri = (value: string): Term => ({ type: 'iri', value })

export const pageIri = (slug: string): string => idIri('page', slug)
export const sectionIri = (slug: string): string => idIri('section', slug)
export const itemIri = (section: string, index: number): string => idIri('item', `${section}-${index + 1}`)
export const downloadIri = (fileName: string): string => idIri('download', fileName)

export function siteTriples(site: SiteSource): Triple[] {
  const out: Triple[] = []
  const add = (s: string, p: string, o: Term | undefined): void => {
    if (o && o.value !== '') out.push({ s, p, o })
  }
  const optional = (value: string | undefined): Term | undefined => (value === undefined ? undefined : lit(value))

  const p = site.product
  add(PRODUCT_IRI, RDF_TYPE, iri(nid('Product')))
  add(PRODUCT_IRI, DCT_TITLE, lit(p.title))
  add(PRODUCT_IRI, nid('pitch'), lit(p.pitch))
  add(PRODUCT_IRI, nid('cta'), lit(p.cta))
  add(PRODUCT_IRI, nid('ctaHref'), lit(p.ctaHref))
  add(PRODUCT_IRI, nid('platformNote'), lit(p.platformNote))
  add(PRODUCT_IRI, nid('tagline'), lit(p.tagline))
  add(PRODUCT_IRI, DCT_DESCRIPTION, lit(p.description))
  add(PRODUCT_IRI, nid('status'), lit(p.status))
  add(PRODUCT_IRI, nid('statusNote'), lit(p.statusNote))
  add(PRODUCT_IRI, nid('contactLabel'), lit(p.contactLabel))
  add(PRODUCT_IRI, nid('contactEmail'), lit(p.contactEmail))
  add(PRODUCT_IRI, nid('contactSubject'), lit(p.contactSubject))
  add(PRODUCT_IRI, nid('legal'), lit(p.legal))
  add(PRODUCT_IRI, nid('copyright'), lit(p.copyright))
  add(PRODUCT_IRI, nid('source'), lit(p.source))
  add(PRODUCT_IRI, nid('licenseNote'), lit(p.licenseNote))
  add(PRODUCT_IRI, nid('checksums'), lit(`/download/${site.checksumsFile}`))

  site.pages.forEach((page, index) => {
    const s = pageIri(page.slug)
    add(s, RDF_TYPE, iri(nid('Page')))
    add(s, DCT_TITLE, lit(page.title))
    add(s, nid('path'), lit(page.path))
    add(s, nid('position'), int(index + 1))
    add(s, nid('navLabel'), lit(page.navLabel))
    add(s, DCT_DESCRIPTION, lit(page.description))
    add(s, nid('kicker'), optional(page.kicker))
    add(s, nid('lede'), optional(page.lede))
  })

  const positions = new Map<string, number>()
  for (const section of site.sections) {
    if (!site.pages.some((page) => page.slug === section.page)) throw new Error(`section ${section.slug} names no page "${section.page}"`)
    const s = sectionIri(section.slug)
    const position = (positions.get(section.page) ?? 0) + 1
    positions.set(section.page, position)
    add(s, RDF_TYPE, iri(nid('Section')))
    add(s, nid('onPage'), iri(pageIri(section.page)))
    add(s, nid('position'), int(position))
    add(s, nid('kicker'), optional(section.kicker))
    add(s, DCT_TITLE, optional(section.title))
    add(s, nid('body'), optional(section.body))
    ;(section.items ?? []).forEach((item: ItemContent, index) => {
      const i = itemIri(section.slug, index)
      add(i, RDF_TYPE, iri(nid('Item')))
      add(i, nid('inSection'), iri(s))
      add(i, nid('position'), int(index + 1))
      add(i, DCT_TITLE, optional(item.title))
      add(i, nid('body'), optional(item.body))
      add(i, nid('icon'), optional(item.icon))
      add(i, nid('code'), optional(item.code))
      add(i, nid('codeLabel'), optional(item.codeLabel))
      add(i, nid('language'), optional(item.language))
      add(i, nid('href'), optional(item.href))
      add(i, nid('hrefLabel'), optional(item.hrefLabel))
    })
  }

  site.downloads.forEach((download, index) => {
    const s = downloadIri(download.fileName)
    add(s, RDF_TYPE, iri(nid('Download')))
    add(s, nid('position'), int(index + 1))
    add(s, nid('fileName'), lit(download.fileName))
    add(s, nid('href'), lit(`/download/${download.fileName}`))
    add(s, nid('bytes'), int(download.bytes))
    add(s, nid('sha256'), lit(download.sha256))
    add(s, DCT_DESCRIPTION, lit(download.description))
    add(s, nid('license'), lit(download.license))
  })
  return out
}

/** One triple per line, sorted (stable bytes for one content), a final newline. */
export function ntLines(triples: readonly Triple[]): string {
  const lines = triples.map((t) => `<${t.s}> <${t.p}> ${termToNT(t.o)} .`)
  lines.sort()
  return `${lines.join('\n')}\n`
}
