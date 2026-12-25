import { rdf } from './claims.js'
import { nt, type Value } from './rdf-terms.js'
import type { Dataset } from './source.js'

const title = 'http://purl.org/dc/terms/title'
const work = 'http://www.wikidata.org/entity/Q1053359'
const volume = 'https://haab-digital.klassik-stiftung.de/viewer/image/1390184692/'
const first = 'Die Geburt der Tragödie aus dem Geiste der Musik'
const later = 'Die Geburt der Tragödie. Oder: Griechenthum und Pessimismus'

/** The three Weimar scans belong to one digitized copy, shelfmark C 4577.
 * Check the printed words on the leaves, not the viewer's catalogue header.
 * https://haab-digital.klassik-stiftung.de/viewer/api/v1/records/1390184692/manifest/
 * https://www.e-rara.ch/i3f/v20/21430365/manifest
 *
 * The catalogue records below are ours. Each named graph contains a direct
 * transcription and a separately citable description. The two encodings
 * have the same purpose and say nothing about the age of a page. */
const pages = [
  {
    place: 'Cover', graph: 'Weimar · 3', url: volume + '3/', copy: volume,
    citation: 'Herzogin Anna Amalia Bibliothek, C 4577, scan 3.',
    text: 'Read the words above the medallion on the paper cover. Now turn to scan 8 of this copy.',
    reading: first, fields: true,
  },
  {
    place: 'Title page', graph: 'Weimar · 8', url: volume + '8/', copy: volume,
    citation: 'Herzogin Anna Amalia Bibliothek, C 4577, scan 8.',
    text: 'Below the author’s name, the title page announces a new edition with an attempt at self-criticism. That essay begins on scan 10.',
    reading: later, fields: false,
  },
  {
    place: 'Inner heading', graph: 'Weimar · 26', url: volume + '26/', copy: volume,
    citation: 'Herzogin Anna Amalia Bibliothek, C 4577, scan 26.',
    text: 'After the new essay, the earlier wording returns. The preface to Richard Wagner follows on scan 28.',
    reading: first, fields: false,
  },
  {
    place: 'First edition', graph: 'Basel · 1872', url: 'https://www.e-rara.ch/bau_1/content/pageview/21430370',
    copy: 'https://doi.org/10.3931/e-rara-76035',
    citation: 'Universitätsbibliothek Basel, if 260, title page. Leipzig, E. W. Fritzsch, 1872.',
    text: 'A different copy. Compare the title above Nietzsche’s name with the words on the Weimar cover.',
    reading: first, fields: true,
  },
]

export function titleStudy(): Dataset {
  const terms: Value[] = [], rows: Dataset['rows'] = [], graphs: Dataset['graphs'] = []
  const ids = new Map<string, number>()
  function term(value: Value) {
    const key = nt(value)
    const existing = ids.get(key)
    if (existing != null) return existing
    const id = terms.push(value) - 1
    ids.set(key, id)
    return id
  }
  const iri = (s: string) => term(['i', s])
  const label = 'http://www.w3.org/2000/01/rdf-schema#label'
  for (const [g, page] of pages.entries()) {
    const start = rows.length
    const report = iri('urn:sophia:example:birth:reading-' + g)
    const value = term(['l', page.reading, 'de'])
    const say = (s: number, p: string, o: number) => rows.push([s, iri(p), o, g])
    say(iri(work), label, term(['l', 'The Birth of Tragedy', 'en']))
    say(iri(title), label, term(['l', 'title', 'en']))
    say(iri(work), title, value)
    say(iri(page.url), 'http://purl.org/dc/terms/isPartOf', iri(page.copy))
    say(report, label, term(['l', page.place, 'en']))
    say(report, 'http://www.w3.org/ns/prov#wasDerivedFrom', iri(page.url))
    if (page.fields) {
      say(report, rdf + 'type', iri(rdf + 'Statement'))
      say(report, rdf + 'subject', iri(work))
      say(report, rdf + 'predicate', iri(title))
      say(report, rdf + 'object', value)
    } else {
      say(report, rdf + 'reifies', term(['t', '<<( <' + work + '> <' + title + '> ' + nt(terms[value]) + ' )>>']))
    }
    graphs.push([page.graph, page.url, rows.length - start])
  }
  return {
    terms, rows, graphs,
    claimStudy: {
      title: 'How many titles does one book have?',
      text: 'Read the cover, the title page and the inner heading in a Weimar copy (C 4577) of the new edition of Nietzsche’s The Birth of Tragedy, catalogued as [1886]. Then compare the 1872 title page in Basel. Open any reading to check its scan. We regularized capitals and omitted final periods.',
      compare: 'Compare titles',
      references: pages.map(({ citation, text, url }) => ({ citation, text, url })),
    },
  }
}
