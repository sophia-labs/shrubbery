import { sources } from './darwin-sources.js'
import { rdf } from './claims.js'
import type { Dataset, Value } from './source.js'

/** A teaching catalogue we supply. Every report points to its own source.
 * Only the catalogue adds a separate triple for the date. */
export function claimStudy(): Dataset {
  const letter = sources[2].url
  const date = 'http://purl.org/dc/terms/date'
  const base = 'urn:sophia:example:letter-date:'
  const reported = sources[2].date
  const terms: Value[] = [
    ['i', letter],
    ['i', date],
    ['i', rdf + 'subject'],
    ['i', rdf + 'predicate'],
    ['i', rdf + 'object'],
    ['i', rdf + 'type'],
    ['i', rdf + 'Statement'],
    ['i', rdf + 'reifies'],
    ['i', 'http://www.w3.org/2000/01/rdf-schema#label'],
    ['i', 'http://www.w3.org/ns/prov#wasDerivedFrom'],
    ['i', base + 'cover'],
    ['i', base + 'heading'],
    ['i', base + 'entry'],
    ['l', 'The covering letter'],
    ['l', 'The printed heading'],
    ['l', 'The catalogue entry'],
    ['i', sources[0].url],
    ['i', sources[1].url],
    ['l', sources[0].date],
    ['l', reported],
    ['t', '<<( <' + letter + '> <' + date + '> ' + JSON.stringify(reported) + ' )>>'],
    ['l', 'Darwin to Asa Gray'],
    ['l', 'date'],
  ]
  const rows: Dataset['rows'] = [
    [10, 8, 13, 0],
    [10, 9, 16, 0],
    [10, 5, 6, 0],
    [10, 2, 0, 0],
    [10, 3, 1, 0],
    [10, 4, 18, 0],
    [11, 8, 14, 1],
    [11, 9, 17, 1],
    [11, 7, 20, 1],
    [12, 8, 15, 2],
    [12, 9, 0, 2],
    [12, 7, 20, 2],
    [0, 1, 19, 2],
  ]
  const graphs: Dataset['graphs'] = ['Journal · p. 45', 'Journal · p. 50', 'Sample catalogue'].map((name, g) => {
    rows.push([0, 8, 21, g], [1, 8, 22, g])
    return [name, base + 'graph' + g, rows.filter((row) => row[3] === g).length]
  })
  return {
    terms,
    rows,
    graphs,
    claimStudy: {
      title: 'Which date goes in the catalogue?',
      compare: 'Compare dates',
      text: 'In 1858 Lyell and Hooker placed Darwin’s letter in October. Five pages later the heading says September. This sample catalogue records both dates and adopts one. Open a report to see where the date is asserted.',
      references: sources,
    },
  }
}
