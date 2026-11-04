/**
 * source.ts — where the page reads the `nidra-site` graph from: its two
 * N-Triples fossils, served beside the page (graph/nidra.nt, graph/ux-config.nt),
 * each read through @shrubbery/source's static-nt adapter (the hoisted one; no
 * app-local copy). The fossil header carries the capture time, so the footer's
 * testimony is the graph's age, never the page's load time.
 */

import { TripleSourceError, triplesOf, type Triple } from '@shrubbery/nucleus'
import { staticNtSource } from '@shrubbery/source'
import { loadNidraLayouts, type NidraLayouts } from './layout.js'
import { parseSite, type SiteModel } from './model.js'
import { DATA_FOSSIL, UX_FOSSIL } from './fossil-paths.js'
import { NIDRA_DATA_GRAPH } from './vocab.js'

export interface SiteRead {
  readonly model: SiteModel
  readonly layouts: NidraLayouts
  readonly triples: readonly Triple[]
  readonly capturedAt: number
  readonly sourceKind: string
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  const response = await fetchImpl(url, { headers: { Accept: 'application/n-triples, text/plain;q=0.9' } })
  if (!response.ok) throw new TripleSourceError(response.status === 404 ? 'not-found' : 'unavailable', `GET ${url} → ${response.status}`)
  return response.text()
}

/** Read the site graph and its layouts from the fossils at `base` (the page's origin by default). */
export async function readSite(base: string, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)): Promise<SiteRead> {
  const [dataText, uxText] = await Promise.all([
    fetchText(new URL(`/${DATA_FOSSIL}`, base).href, fetchImpl),
    fetchText(new URL(`/${UX_FOSSIL}`, base).href, fetchImpl).catch((cause: unknown) => {
      if (cause instanceof TripleSourceError && cause.code === 'not-found') return null
      throw cause
    }),
  ])
  const data = staticNtSource(dataText)
  const read = await data.read(NIDRA_DATA_GRAPH)
  const triples = triplesOf(read)
  const layouts = await loadNidraLayouts(uxText === null ? data : staticNtSource(uxText))
  return { model: parseSite(triples), layouts, triples, capturedAt: read.readAt, sourceKind: data.description.kind }
}
