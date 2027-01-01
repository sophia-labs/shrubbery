import type { Dataset, Value } from './source.js'
import type { Reference } from './notebook.js'

export const correspondenceQuestion = 'Who connects Darwin to the Linnean Society?'
const people = {
  darwin: 'Charles Darwin',
  gray: 'Asa Gray',
  lyell: 'Charles Lyell',
  hooker: 'Joseph Dalton Hooker',
  wallace: 'Alfred Russel Wallace',
  society: 'Linnean Society',
}
type Party = keyof typeof people
interface Record {
  id: number
  date: string
  senders: Party[]
  recipient: Party
  mentions: Party[]
  text: string
}
// An editorial selection of names, not a transcript or a complete register.
// Follow the DCP heading for each address, including the organizational recipient
// of 2299. Square brackets in dates mark editorial supplies.
// Mentions are of people named in the letter itself, not in its enclosures.
const register: Record[] = [
  {
    id: 2136,
    date: '5 September [1857]',
    senders: ['darwin'],
    recipient: 'gray',
    mentions: ['hooker'],
    text: 'Darwin sent Asa Gray an outline of his theory. An abstract appeared in print the following year.',
  },
  {
    id: 2285,
    date: '18 [June 1858]',
    senders: ['darwin'],
    recipient: 'lyell',
    mentions: ['wallace'],
    text: 'Darwin forwards Wallace’s manuscript to Lyell and asks for it back.',
  },
  {
    id: 2294,
    date: '[25 June 1858]',
    senders: ['darwin'],
    recipient: 'lyell',
    mentions: ['wallace', 'gray', 'hooker'],
    text: 'Writing to Lyell again, Darwin recalls showing Hooker his earlier work and sending a sketch to Gray.',
  },
  {
    id: 2297,
    date: '[29 June 1858]',
    senders: ['darwin'],
    recipient: 'hooker',
    mentions: ['gray', 'lyell'],
    text: 'Darwin tells Hooker he can get his letter to Gray copied.',
  },
  {
    id: 2299,
    date: '30 June 1858',
    senders: ['lyell', 'hooker'],
    recipient: 'society',
    mentions: ['darwin', 'gray', 'wallace'],
    text: 'Lyell and Hooker sign together. They address the Society through its secretary, J. J. Bennett, and list papers by Darwin and Wallace.',
  },
]

export function correspondence(): Dataset {
  const terms: Value[] = [],
    rows: Dataset['rows'] = [],
    graphs: Dataset['graphs'] = [],
    references: Reference[] = []
  const ids = new Map<string, number>()
  function term(kind: 'i' | 'l', text: string) {
    const key = kind + text
    if (!ids.has(key)) ids.set(key, terms.push([kind, text]) - 1)
    return ids.get(key)!
  }
  const iri = (value: string) => term('i', value)
  const literal = (value: string) => term('l', value)
  const schema = (name: string) => iri('https://schema.org/' + name)
  const party = (key: Party) => iri('urn:sophia:example:correspondence:' + key)
  const type = iri('http://www.w3.org/1999/02/22-rdf-syntax-ns#type')
  const label = iri('http://www.w3.org/2000/01/rdf-schema#label')
  const date = iri('http://purl.org/dc/terms/date')
  for (const entry of register) {
    const g = graphs.length
    const url = 'https://www.darwinproject.ac.uk/view/letters/DCP-LETT-' + entry.id
    const letter = iri(url)
    const name = 'Letter ' + entry.id
    const address = entry.senders.map((id) => people[id]).join(' and ') + ' to ' + people[entry.recipient]
    references.push({
      url,
      citation: 'Darwin Correspondence Project, letter ' + entry.id + ', ' + address + ', ' + entry.date + '.',
      text: entry.text,
    })
    const first = rows.length
    rows.push(
      [letter, type, schema('Message'), g],
      [letter, label, literal(entry.date), g],
      [letter, date, literal(entry.date), g],
    )
    for (const id of entry.senders) rows.push([letter, schema('sender'), party(id), g])
    rows.push([letter, schema('recipient'), party(entry.recipient), g])
    for (const id of entry.mentions) rows.push([letter, schema('mentions'), party(id), g])
    for (const id of new Set([...entry.senders, entry.recipient, ...entry.mentions])) {
      rows.push(
        [party(id), type, schema(id === 'society' ? 'Organization' : 'Person'), g],
        [party(id), label, literal(people[id]), g],
      )
    }
    graphs.push([name, url, rows.length - first])
  }
  return { terms, graphs, rows, correspondence: { start: party('darwin'), end: party('society'), references } }
}
