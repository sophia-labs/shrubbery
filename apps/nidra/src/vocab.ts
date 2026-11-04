/**
 * vocab.ts — the `nid:` vocabulary of the `nidra-site` graph and its named graphs.
 *
 * The site's words are triples: the product, its pages, each page's sections,
 * a section's items, and the downloads. Subjects live under
 * https://nidra.computer/id/<kind>/<slug>; titles and descriptions are
 * `dcterms:`; the layouts are the graph's `:ux:config` (`ux:layoutJson`, the
 * Koch and Ovillo pattern).
 *
 *   nid:Product   dcterms:title, nid:pitch, nid:cta, nid:ctaHref, nid:platformNote, nid:tagline,
 *                 dcterms:description, nid:status,
 *                 nid:statusNote, nid:contactLabel, nid:contactEmail,
 *                 nid:contactSubject, nid:legal, nid:copyright, nid:checksums,
 *                 nid:source (the engine's repository), nid:licenseNote
 *   nid:Page      dcterms:title, nid:path, nid:position, nid:navLabel,
 *                 dcterms:description (the meta description), nid:kicker, nid:lede
 *   nid:Section   nid:onPage → Page, nid:position, nid:kicker, dcterms:title, nid:body
 *   nid:Item      nid:inSection → Section, nid:position, dcterms:title, nid:body,
 *                 nid:icon, nid:code, nid:codeLabel, nid:language, nid:href, nid:hrefLabel
 *   nid:Download  nid:position, nid:fileName, nid:href, nid:bytes (xsd:integer),
 *                 nid:sha256, dcterms:description, nid:license
 *
 * A body is plain text: paragraphs split by a blank line, `code` in
 * backticks, and [a link](/path) — nothing else, never HTML (inline.ts).
 */

import { uxConfigGraphIri } from '@shrubbery/nucleus'

export const NIDRA_GRAPH_ID = 'nidra-site'
export const SITE_ORIGIN = 'https://nidra.computer'

export const NID = 'https://nidra.computer/ns/site#'
export const DCT = 'http://purl.org/dc/terms/'
export const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
export const RDFS = 'http://www.w3.org/2000/01/rdf-schema#'
export const XSD = 'http://www.w3.org/2001/XMLSchema#'

export const nid = (local: string): string => NID + local
export const RDF_TYPE = `${RDF}type`
export const RDFS_LABEL = `${RDFS}label`
export const DCT_TITLE = `${DCT}title`
export const DCT_DESCRIPTION = `${DCT}description`
export const XSD_INTEGER = `${XSD}integer`

/** `urn:mnemosyne:local:graph:{graph_id}:user:rdf` — where gardend keeps a graph's own triples. */
export const userRdfGraphIri = (graphId: string): string => `urn:mnemosyne:local:graph:${graphId}:user:rdf`

export const NIDRA_DATA_GRAPH = userRdfGraphIri(NIDRA_GRAPH_ID)
export const NIDRA_UX_GRAPH = uxConfigGraphIri(NIDRA_GRAPH_ID)

/** A subject in the site's id space. */
export const idIri = (kind: string, slug: string): string => `${SITE_ORIGIN}/id/${kind}/${slug}`

/** The product's IRI: the one nid:Product the site is about. */
export const PRODUCT_IRI = idIri('product', 'nidra')
