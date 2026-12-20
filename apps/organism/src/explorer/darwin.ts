import type { Dataset, Layer, Value } from './source.js'

import { dateQuestion, sources } from './darwin-sources.js'
const edition = sources[2].url
/** Three editorial records. A graph IRI names the page used for that reading.
 * Dates are normalized descriptions, retaining the precision of each source. */
export function letters(): Dataset {
  const terms: Value[] = [
    ['i', edition],
    ['i', 'http://purl.org/dc/terms/date'],
    ['i', 'https://schema.org/sender'],
    ['i', 'https://schema.org/recipient'],
    ['i', 'urn:sophia:example:darwin:charles-darwin'],
    ['i', 'urn:sophia:example:darwin:asa-gray'],
    ['i', 'http://www.w3.org/2000/01/rdf-schema#label'],
    ['l', 'Darwin to Gray'],
    ['l', 'Charles Darwin'],
    ['l', 'Asa Gray'],
    ['l', sources[0].date],
    ['l', sources[1].date],
  ]
  const graphs: Layer[] = sources.map(({ name, url }) => [name, url, 6])
  return {
    terms,
    graphs,
    study: { title: dateQuestion, references: sources },
    rows: graphs.flatMap(
      (_, g) =>
        [
          [0, 1, g === 0 ? 10 : 11, g],
          [0, 2, 4, g],
          [0, 3, 5, g],
          [0, 6, 7, g],
          [4, 6, 8, g],
          [5, 6, 9, g],
        ] as Dataset['rows'],
    ),
  }
}
