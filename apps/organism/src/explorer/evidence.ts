import type { Dataset, Value } from './source.js'

// The evidence file and the loaded graph have separate term dictionaries.
// An untyped string and xsd:string are one RDF term, as are equivalent language
// tags with different case. A date and its spelling as text remain distinct.
const xsdString = 'http://www.w3.org/2001/XMLSchema#string'
const langString = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#langString'
export function identity([kind, text, lang, datatype]: Value) {
  if (kind !== 'l') return kind + text
  return JSON.stringify([kind, text, lang?.toLowerCase() || '', datatype || (lang ? langString : xsdString)])
}

type Outcome = 'present' | 'other' | 'absent' | 'unloaded' | 'blank'
type Match = { outcome: Outcome; example?: number }
export interface Check {
  count: Record<Outcome, number>
  examples: { outcome: Outcome; row: number; example?: number }[]
}

/** Compare against the copy already open in Explorer. Never query a workspace
 * based on a notebook someone sent, even when the person is signed in.
 * Index only the statements being checked, streaming over the loaded snapshot. */
export function check(evidence: Dataset, data: Dataset): Check {
  const count: Check['count'] = { present: 0, other: 0, absent: 0, unloaded: 0, blank: 0 }
  const graphs = new Set(data.graphs.map((g) => g[1]))
  const wanted = new Map<string, Map<string, number>>()
  const subjects = new Set<string>()
  const match: Match[] = []
  const slot = (g: string, s: string, p: string) => JSON.stringify([g, s, p])
  for (const [index, [s, p, o, g]] of evidence.rows.entries()) {
    const iri = evidence.graphs[g][1]
    const subject = evidence.terms[s],
      object = evidence.terms[o]
    if (iri.startsWith('_:') || subject[0] === 'b' || object[0] === 'b') {
      match.push({ outcome: 'blank' })
      continue
    }
    if (!graphs.has(iri)) {
      match.push({ outcome: 'unloaded' })
      continue
    }
    const key = slot(iri, subject[1], evidence.terms[p][1])
    const values = wanted.get(key) ?? new Map<string, number>()
    values.set(identity(object), index)
    wanted.set(key, values)
    subjects.add(subject[1])
    match.push({ outcome: 'absent' })
  }
  const candidates = new Map<string, number>()
  for (const [j, [s, p, o, g]] of data.rows.entries()) {
    const subject = data.terms[s]
    if (subject[0] !== 'i' || !subjects.has(subject[1])) continue
    const key = slot(data.graphs[g][1], subject[1], data.terms[p][1])
    const values = wanted.get(key)
    if (!values) continue
    const i = values.get(identity(data.terms[o]))
    if (i !== undefined) match[i] = { outcome: 'present' }
    if (!candidates.has(key)) candidates.set(key, j)
  }
  for (const [key, example] of candidates) {
    for (const i of wanted.get(key)!.values()) {
      if (match[i].outcome === 'absent') match[i] = { outcome: 'other', example }
    }
  }
  const examples: Check['examples'] = []
  for (const [row, item] of match.entries()) {
    count[item.outcome]++
    if (item.outcome !== 'present' && examples.length < 6) examples.push({ ...item, row })
  }
  return { count, examples }
}
function value([type, text, lang, datatype]: Value) {
  if (type === 'b') return '_:' + text
  if (type === 'i') return '<' + text + '>'
  return (
    JSON.stringify(text) + (lang ? '@' + lang : datatype && datatype !== xsdString ? '^^<' + datatype + '>' : '')
  )
}
export function report(evidence: Dataset, data: Dataset, title: string) {
  const { count, examples } = check(evidence, data)
  const result = document.createElement('div')
  result.className = 'evidence-report'
  const append = (kind: string, content: string) => {
    const el = document.createElement(kind)
    el.textContent = content
    result.append(el)
  }
  const total = evidence.rows.length
  append(
    'strong',
    count.present + ' of ' + total + (total === 1 ? ' statement' : ' statements') + ' found in the loaded copy',
  )
  append(
    'p',
    title +
      ' · all loaded graphs. ' +
      (data.partial ? 'This is a sample. ' : '') +
      'Checks exact RDF terms and graph names. No live query or citation check.',
  )
  const reason: Record<Outcome, string> = {
    blank: 'Blank nodes cannot be matched across files',
    other: 'Same subject and property, different value',
    absent: 'No such statement in the loaded copy',
    unloaded: 'Graph name absent from the loaded copy',
    present: 'Found',
  }
  if (count.present !== total) {
    const totals = (['other', 'absent', 'unloaded', 'blank'] as const)
      .filter((key) => count[key])
      .map((key) => reason[key] + ' (' + count[key] + ')')
    append('p', totals.join(' · ') + '. This does not establish that a statement was deleted.')
    if (count.unloaded)
      append(
        'p',
        'For local imports, use the unchanged files in the original order to recover generated graph names.',
      )
  }
  for (const { outcome, row, example } of examples) {
    const [s, p, o, g] = evidence.rows[row]
    const label = evidence.graphs[g][1] || 'Default graph'
    const comparison =
      example !== undefined ? '\nHere (one value)   ' + value(data.terms[data.rows[example][2]]) : ''
    append('small', reason[outcome])
    append(
      'pre',
      label +
        '\n' +
        value(evidence.terms[s]) +
        ' ' +
        value(evidence.terms[p]) +
        '\nKept   ' +
        value(evidence.terms[o]) +
        comparison,
    )
  }
  if (total - count.present > examples.length)
    append('p', 'Showing the first ' + examples.length + ' unmatched statements.')
  return result
}
