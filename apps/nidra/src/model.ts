/**
 * model.ts — the `nidra-site` graph read back into what the site draws.
 *
 * Pure: triples in, a typed model out. Nothing is filled in that the graph does
 * not state; a graph with no nid:Product is refused (it is not this site's
 * graph), and each page, section and item comes out in its nid:position order.
 */

import type { Triple } from '@shrubbery/nucleus'
import { DCT_DESCRIPTION, DCT_TITLE, NID, PRODUCT_IRI, RDF_TYPE, nid } from './vocab.js'

export interface SiteProduct {
  readonly iri: string
  readonly title: string
  readonly pitch: string
  readonly cta: string
  readonly ctaHref: string
  readonly platformNote: string
  readonly tagline: string
  readonly description: string
  readonly status: string
  readonly statusNote: string
  readonly contactLabel: string
  readonly contactEmail: string
  readonly contactSubject: string
  readonly legal: string
  readonly copyright: string
  /** Where the SHA256SUMS file is served, if the graph names one. */
  readonly checksumsHref: string
  /** The engine's public source. */
  readonly source: string
  /** One line about licensing (inline format). */
  readonly licenseNote: string
}

export interface SitePage {
  readonly iri: string
  readonly slug: string
  readonly path: string
  readonly title: string
  readonly navLabel: string
  readonly description: string
  readonly kicker: string
  readonly lede: string
  readonly position: number
}

export interface SiteItem {
  readonly iri: string
  readonly position: number
  readonly title: string
  readonly body: string
  readonly icon: string
  readonly code: string
  readonly codeLabel: string
  readonly language: string
  readonly href: string
  readonly hrefLabel: string
}

export interface SiteSection {
  readonly iri: string
  readonly page: string
  readonly position: number
  readonly kicker: string
  readonly title: string
  readonly body: string
  readonly items: readonly SiteItem[]
}

export interface SiteDownload {
  readonly iri: string
  readonly position: number
  readonly fileName: string
  readonly href: string
  readonly bytes: number
  readonly sha256: string
  readonly description: string
  /** What the file is and its license (inline format, the license text linked). */
  readonly license: string
}

export interface SiteModel {
  readonly product: SiteProduct
  /** In nid:position order. */
  readonly pages: readonly SitePage[]
  readonly pageBySlug: ReadonlyMap<string, SitePage>
  readonly pageByPath: ReadonlyMap<string, SitePage>
  readonly sectionByIri: ReadonlyMap<string, SiteSection>
  /** Each page's sections in nid:position order, keyed by the page IRI. */
  readonly sectionsByPage: ReadonlyMap<string, readonly SiteSection[]>
  /** In nid:position order. */
  readonly downloads: readonly SiteDownload[]
  readonly tripleCount: number
}

export class NotTheSiteGraphError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotTheSiteGraphError'
  }
}

/** subject → predicate → literal/IRI values, in graph order. */
function index(triples: readonly Triple[]): Map<string, Map<string, string[]>> {
  const out = new Map<string, Map<string, string[]>>()
  for (const t of triples) {
    let props = out.get(t.s)
    if (!props) {
      props = new Map()
      out.set(t.s, props)
    }
    const values = props.get(t.p)
    if (values) values.push(t.o.value)
    else props.set(t.p, [t.o.value])
  }
  return out
}

export function parseSite(triples: readonly Triple[]): SiteModel {
  const bySubject = index(triples)
  const one = (s: string, p: string): string => bySubject.get(s)?.get(p)?.[0] ?? ''
  const num = (s: string, p: string): number => {
    const n = Number(one(s, p))
    return Number.isFinite(n) ? n : 0
  }
  const ofType = (local: string): string[] =>
    [...bySubject.entries()].filter(([, props]) => props.get(RDF_TYPE)?.includes(nid(local))).map(([s]) => s)

  if (!ofType('Product').includes(PRODUCT_IRI)) {
    throw new NotTheSiteGraphError(`no <${PRODUCT_IRI}> a <${NID}Product>: the source answered, but this is not the nidra-site graph`)
  }
  const product: SiteProduct = {
    iri: PRODUCT_IRI,
    title: one(PRODUCT_IRI, DCT_TITLE),
    pitch: one(PRODUCT_IRI, nid('pitch')),
    cta: one(PRODUCT_IRI, nid('cta')),
    ctaHref: one(PRODUCT_IRI, nid('ctaHref')),
    platformNote: one(PRODUCT_IRI, nid('platformNote')),
    tagline: one(PRODUCT_IRI, nid('tagline')),
    description: one(PRODUCT_IRI, DCT_DESCRIPTION),
    status: one(PRODUCT_IRI, nid('status')),
    statusNote: one(PRODUCT_IRI, nid('statusNote')),
    contactLabel: one(PRODUCT_IRI, nid('contactLabel')),
    contactEmail: one(PRODUCT_IRI, nid('contactEmail')),
    contactSubject: one(PRODUCT_IRI, nid('contactSubject')),
    legal: one(PRODUCT_IRI, nid('legal')),
    copyright: one(PRODUCT_IRI, nid('copyright')),
    checksumsHref: one(PRODUCT_IRI, nid('checksums')),
    source: one(PRODUCT_IRI, nid('source')),
    licenseNote: one(PRODUCT_IRI, nid('licenseNote')),
  }

  const byPosition = <T extends { readonly position: number; readonly iri: string }>(a: T, b: T) => a.position - b.position || a.iri.localeCompare(b.iri)

  const pages = ofType('Page').map((s): SitePage => ({
    iri: s,
    slug: s.slice(s.lastIndexOf('/') + 1),
    path: one(s, nid('path')),
    title: one(s, DCT_TITLE),
    navLabel: one(s, nid('navLabel')),
    description: one(s, DCT_DESCRIPTION),
    kicker: one(s, nid('kicker')),
    lede: one(s, nid('lede')),
    position: num(s, nid('position')),
  })).sort(byPosition)

  const items = new Map<string, SiteItem[]>()
  for (const s of ofType('Item')) {
    const section = one(s, nid('inSection'))
    const item: SiteItem = {
      iri: s,
      position: num(s, nid('position')),
      title: one(s, DCT_TITLE),
      body: one(s, nid('body')),
      icon: one(s, nid('icon')),
      code: one(s, nid('code')),
      codeLabel: one(s, nid('codeLabel')),
      language: one(s, nid('language')),
      href: one(s, nid('href')),
      hrefLabel: one(s, nid('hrefLabel')),
    }
    const list = items.get(section)
    if (list) list.push(item)
    else items.set(section, [item])
  }

  const sectionByIri = new Map<string, SiteSection>()
  const sectionsByPage = new Map<string, SiteSection[]>()
  for (const s of ofType('Section')) {
    const section: SiteSection = {
      iri: s,
      page: one(s, nid('onPage')),
      position: num(s, nid('position')),
      kicker: one(s, nid('kicker')),
      title: one(s, DCT_TITLE),
      body: one(s, nid('body')),
      items: (items.get(s) ?? []).sort(byPosition),
    }
    sectionByIri.set(s, section)
    const list = sectionsByPage.get(section.page)
    if (list) list.push(section)
    else sectionsByPage.set(section.page, [section])
  }
  for (const list of sectionsByPage.values()) list.sort(byPosition)

  const downloads = ofType('Download').map((s): SiteDownload => ({
    iri: s,
    position: num(s, nid('position')),
    fileName: one(s, nid('fileName')),
    href: one(s, nid('href')),
    bytes: num(s, nid('bytes')),
    sha256: one(s, nid('sha256')),
    description: one(s, DCT_DESCRIPTION),
    license: one(s, nid('license')),
  })).sort(byPosition)

  return {
    product,
    pages,
    pageBySlug: new Map(pages.map((page) => [page.slug, page])),
    pageByPath: new Map(pages.map((page) => [page.path, page])),
    sectionByIri,
    sectionsByPage,
    downloads,
    tripleCount: triples.length,
  }
}

/** "11.6 MB": decimal megabytes, one decimal, as a download page states a size. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} kB`
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}
