/**
 * layout.ts — each page of the site as data: one LayoutDocument per page, kept
 * in the graph's `:ux:config` as `ux:layoutJson` (the Koch and Ovillo pattern),
 * validated by the nucleus layout validator against this site's closed face
 * catalogue.
 *
 * A page is a `stack` grid: one column of sections, top to bottom, each cell a
 * face bound to a resource in the graph (the product, a page, a section). The
 * shell's surface wears `fit-content`, so the page scrolls as a document.
 * A page the graph has no layout for uses the built-in one and the footer says
 * so; a layout the graph states but that fails validation is refused, loudly.
 */

import { TripleSourceError, termToNT, triplesOf, type Triple, type TripleSource } from '@shrubbery/nucleus'
import { createValidatedLayoutDocument, type GridCell, type LayoutDocument } from '@shrubbery/nucleus/layout'
import { pageIri, sectionIri } from './graph.js'
import { NIDRA_GRAPH_ID, NIDRA_UX_GRAPH, PRODUCT_IRI, RDFS_LABEL, RDF_TYPE, SITE_ORIGIN } from './vocab.js'

export const UX_NS = 'http://mnemosyne.dev/ux#'
export const UX_LAYOUT_JSON = `${UX_NS}layoutJson`
export const UX_LAYOUT_DOCUMENT = `${UX_NS}LayoutDocument`

/** The site's closed face catalogue: the faces a graph-authored Nidra layout may name. */
export const NIDRA_FACE_IDS = Object.freeze({
  hero: 'nidra.hero.v1',
  about: 'nidra.about.v1',
  run: 'nidra.run.v1',
  pageHead: 'nidra.page-head.v1',
  prose: 'nidra.prose.v1',
  cards: 'nidra.cards.v1',
  pipeline: 'nidra.pipeline.v1',
  commands: 'nidra.commands.v1',
  downloads: 'nidra.downloads.v1',
  waitlist: 'nidra.waitlist.v1',
})
export type NidraFaceId = (typeof NIDRA_FACE_IDS)[keyof typeof NIDRA_FACE_IDS]
const FACE_IDS: ReadonlySet<string> = new Set(Object.values(NIDRA_FACE_IDS))
export const isNidraFaceId = (faceId: string): faceId is NidraFaceId => FACE_IDS.has(faceId)

export const ROUTE_NAMES = ['home', 'how-it-works', 'run-locally', 'download'] as const
export type NidraRouteName = (typeof ROUTE_NAMES)[number]

export const surfaceIri = (route: NidraRouteName): string => `${SITE_ORIGIN}/id/surface/${route}`

export class NidraLayoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NidraLayoutError'
  }
}

function cell(id: string, faceId: NidraFaceId, iri: string): GridCell {
  return { id, descriptor: { schemaVersion: 1, faceId, resource: { kind: 'iri', iri }, params: { bindingId: id } } }
}

function pageDoc(route: NidraRouteName, cells: GridCell[], timestamp: string): LayoutDocument {
  const rootId = `nidra-${route}`
  return {
    schemaVersion: 1,
    layoutId: `nidra-${route}-v1`,
    scope: 'workspace',
    graphId: NIDRA_GRAPH_ID,
    rootNodeId: rootId,
    nodes: { [rootId]: { kind: 'grid', id: rootId, flow: 'stack', minCellWidth: 280, gridRevision: 0, children: { kind: 'fixed', cells } } },
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

export function validateNidraLayout(candidate: LayoutDocument) {
  return createValidatedLayoutDocument(candidate, {
    isFaceRegistered: (view) => isNidraFaceId(view.faceId),
    isFaceGridEligible: isNidraFaceId,
  })
}

/** The site's own layouts: what a graph without `:ux:config` gets, and what the fossil stores. */
export function defaultNidraLayouts(timestamp = '2026-11-03T00:00:00.000Z'): Record<NidraRouteName, LayoutDocument> {
  const F = NIDRA_FACE_IDS
  const s = sectionIri
  const docs: Record<NidraRouteName, LayoutDocument> = {
    home: pageDoc('home', [
      cell('hero', F.hero, PRODUCT_IRI),
      cell('run', F.run, s('home-run')),
      cell('gardend', F.cards, s('home-gardend')),
      cell('gardend-more', F.prose, s('home-gardend-more')),
      cell('about', F.about, PRODUCT_IRI),
      cell('agent', F.prose, s('home-agent')),
      cell('capabilities', F.cards, s('home-capabilities')),
      cell('waitlist', F.waitlist, s('home-waitlist')),
    ], timestamp),
    'how-it-works': pageDoc('how-it-works', [
      cell('head', F.pageHead, pageIri('how-it-works')),
      cell('pipeline', F.pipeline, s('how-pipeline')),
      cell('graph', F.prose, s('how-graph')),
      cell('proof', F.cards, s('how-proof')),
    ], timestamp),
    'run-locally': pageDoc('run-locally', [
      cell('head', F.pageHead, pageIri('run-locally')),
      cell('run', F.run, s('home-run')),
      cell('settings', F.prose, s('local-settings')),
      cell('lifecycle', F.commands, s('local-lifecycle')),
      cell('warehouse', F.prose, s('local-warehouse')),
      cell('ask', F.commands, s('local-ask')),
      cell('built', F.prose, s('local-built')),
    ], timestamp),
    download: pageDoc('download', [
      cell('head', F.pageHead, pageIri('download')),
      cell('run', F.run, s('home-run')),
      cell('files', F.downloads, s('download-files')),
      cell('steps', F.commands, s('local-steps')),
      cell('ports', F.prose, s('local-ports')),
      cell('sophia', F.prose, s('local-sophia')),
    ], timestamp),
  }
  for (const [route, doc] of Object.entries(docs)) {
    const verdict = validateNidraLayout(doc)
    if (!verdict.ok) throw new NidraLayoutError(`the built-in ${route} layout is invalid: ${JSON.stringify(verdict.diagnostics)}`)
  }
  return docs
}

const ROUTE_LABELS: Record<NidraRouteName, string> = {
  home: 'Nidra home page',
  'how-it-works': 'Nidra: how it works',
  'run-locally': 'Nidra: run it locally',
  download: 'Nidra: download',
}

/** The `:ux:config` triples that state these layouts. */
export function layoutTriples(docs: Partial<Record<NidraRouteName, LayoutDocument>>): Triple[] {
  const out: Triple[] = []
  for (const route of ROUTE_NAMES) {
    const doc = docs[route]
    if (!doc) continue
    const s = surfaceIri(route)
    out.push({ s, p: RDF_TYPE, o: { type: 'iri', value: UX_LAYOUT_DOCUMENT } })
    out.push({ s, p: RDFS_LABEL, o: { type: 'literal', value: ROUTE_LABELS[route] } })
    out.push({ s, p: UX_LAYOUT_JSON, o: { type: 'literal', value: JSON.stringify(doc) } })
  }
  return out
}

export const layoutNTriples = (docs: Partial<Record<NidraRouteName, LayoutDocument>>): string =>
  `${layoutTriples(docs).map((t) => `<${t.s}> <${t.p}> ${termToNT(t.o)} .`).join('\n')}\n`

export interface NidraLayouts {
  readonly docs: Record<NidraRouteName, LayoutDocument>
  /** Per route: from the graph, or the site's built-in one. */
  readonly sources: Record<NidraRouteName, 'graph' | 'built-in'>
}

/** Parse the layouts a `:ux:config` read returned; each page the graph does not state uses the built-in one. */
export function layoutsFrom(triples: readonly Triple[]): NidraLayouts {
  const docs = { ...defaultNidraLayouts() }
  const sources = Object.fromEntries(ROUTE_NAMES.map((r) => [r, 'built-in'])) as Record<NidraRouteName, 'graph' | 'built-in'>
  for (const route of ROUTE_NAMES) {
    const values = triples.filter((t) => t.s === surfaceIri(route) && t.p === UX_LAYOUT_JSON)
    if (values.length === 0) continue
    if (values.length > 1) throw new NidraLayoutError(`<${surfaceIri(route)}> has ${values.length} ux:layoutJson values; refusing to pick one`)
    let candidate: unknown
    try {
      candidate = JSON.parse(values[0]!.o.value)
    } catch (e) {
      throw new NidraLayoutError(`the ${route} ux:layoutJson is not JSON: ${e instanceof Error ? e.message : String(e)}`)
    }
    const verdict = validateNidraLayout(candidate as LayoutDocument)
    if (!verdict.ok) throw new NidraLayoutError(`the graph's ${route} layout failed validation: ${JSON.stringify(verdict.diagnostics)}`)
    docs[route] = verdict.doc
    sources[route] = 'graph'
  }
  return { docs, sources }
}

/** Read the layouts from a source's `:ux:config`; a source that has none gives the built-in ones. */
export async function loadNidraLayouts(source: TripleSource): Promise<NidraLayouts> {
  try {
    const read = await source.read(NIDRA_UX_GRAPH)
    return layoutsFrom(triplesOf(read))
  } catch (cause) {
    if (cause instanceof TripleSourceError && cause.code === 'not-found') return layoutsFrom([])
    throw cause
  }
}
