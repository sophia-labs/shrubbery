import { bindingTerm, resultTriple } from './rdf-terms.js'
import type { Finding } from './notebook.js'
import type { Results, Term } from './source.js'

/** A result set is an observation, not a graph. Keep the command that produced
 * it and the displayed bindings, including unbound cells and RDF term types.
 * Never record an access cursor or run a command from a notebook. */
export type RecordedQuery = { text: string; result: string }
export type Answer = Pick<Results, 'head' | 'results' | 'boolean'>
const bad = () => Error('Invalid recorded SPARQL result.')
function term(value: Term): object {
  if (value?.type === 'triple') return resultTriple(bindingTerm(value).value)
  if (!value || typeof value.value !== 'string') throw bad()
  const { type, value: text, datatype, 'xml:lang': language } = value
  if (type === 'bnode' || type === 'uri') return { type, value: text }
  if (
    type !== 'literal' ||
    (value['its:dir'] !== undefined &&
      (!language || (value['its:dir'] !== 'ltr' && value['its:dir'] !== 'rtl'))) ||
    (language != null && typeof language !== 'string') ||
    (datatype != null && typeof datatype !== 'string')
  )
    throw bad()
  return {
    type,
    value: text,
    ...(language ? { 'xml:lang': language } : datatype ? { datatype } : {}),
    ...(value['its:dir'] ? { 'its:dir': value['its:dir'] } : {}),
  }
}

export function serializeResult(answer: Answer) {
  if (typeof answer?.boolean === 'boolean') return JSON.stringify({ head: {}, boolean: answer.boolean }, null, 2)
  const vars = answer?.head?.vars
  const rows = answer?.results?.bindings
  if (
    !Array.isArray(vars) ||
    !vars.every((v) => typeof v === 'string') ||
    !Array.isArray(rows) ||
    rows.length > 100
  )
    throw bad()
  const names = new Set(vars)
  const bindings = rows.map((row) => {
    if (!row || Array.isArray(row) || typeof row !== 'object') throw bad()
    return Object.fromEntries(
      Object.entries(row).map(([k, t]) => {
        if (!names.has(k)) throw bad()
        return [k, term(t)]
      }),
    )
  })
  return JSON.stringify({ head: { vars }, results: { bindings } }, null, 2)
}

export function parseRun(run: RecordedQuery): RecordedQuery {
  if (typeof run?.text !== 'string' || !run.text.trim() || typeof run.result !== 'string') throw bad()
  try {
    return { text: run.text, result: serializeResult(JSON.parse(run.result)) }
  } catch {
    throw bad()
  }
}

export function recordQuery(
  text: string,
  dataset: string,
  local: boolean,
  answer: Answer,
  total: number | undefined,
  truncated: boolean,
  at: string,
  start = 0,
): Finding {
  const ask = typeof answer.boolean === 'boolean'
  const size = ask ? 0 : answer.results.bindings.length
  const count = start > 0
    ? (start + 1) + '–' + (start + size) + (total == null ? '' : ' of ' + total)
    : truncated || total == null ? size + ' shown' : size + ' of ' + total
  return {
    title: ask
      ? 'ASK · ' + answer.boolean
      : start > 0
        ? 'SELECT · rows ' + count
        : 'SELECT · ' + count + (total === 1 && !truncated ? ' row' : ' rows'),
    dataset,
    scope: (local ? 'Loaded data · all graphs' : 'Live workspace · independent of graph selection') + ' · ' + at,
    partial:
      start > 0 || truncated || (!ask && total != null && size < total)
        ? 'Partial result. Only the displayed answer is saved.'
        : '',
    quads: [],
    note: '',
    run: { text, result: serializeResult(answer) },
  }
}

export function evidenceBlocks(entry: Finding): [string, string][] {
  return entry.run
    ? [
        ['SPARQL query', entry.run.text],
        ['Displayed answer (SPARQL Results JSON)', entry.run.result],
      ]
    : [['Evidence (N-Quads)', entry.quads.join('\n')]]
}
