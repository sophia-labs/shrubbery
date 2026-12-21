import { bindingTerm, type Term } from './rdf-terms.js'

const size = 100
const maxLength = 4 * 1024 * 1024
type Binding = Record<string, Term>
interface Answer {
  head: { vars?: string[]; link?: string[] }
  results?: { bindings: Binding[] }
  boolean?: boolean
}
interface Page {
  answer: Answer
  total?: number
  more: boolean
}
interface Pages {
  header: Answer
  blocks: string[]
  total: number
}

// Nested triple terms arrive as structured JSON. Normalize only visible
// rows, keeping the original representation for a return visit.
function present(header: Answer, rows: Binding[], total: number, more: boolean): Page {
  const bindings = rows.map((row) => {
    let visible = row
    for (const name of Object.keys(row)) {
      if (row[name].type !== 'triple') continue
      if (visible === row) visible = { ...row }
      visible[name] = bindingTerm(row[name])
    }
    return visible
  })
  return { answer: { ...header, results: { ...header.results, bindings } }, total, more }
}

/** Post before packing. The worker finishes packing before its next message.
 * Retain one bounded answer as strings, never the full tree of JS objects. */
export function postFirst(raw: string, send: (page: Page) => void): Pages | undefined {
  const answer: Answer = JSON.parse(raw)
  const rows = answer.results?.bindings
  if (!Array.isArray(rows)) {
    send({ answer, total: undefined, more: false })
    return
  }
  const total = rows.length
  const header = { ...answer, results: { ...answer.results, bindings: [] } }
  const more = total > size && raw.length <= maxLength
  send(present(header, rows.slice(0, size), total, more))
  if (!more) return
  const blocks: string[] = []
  for (let i = 0; i < total; i += size) blocks.push(JSON.stringify(rows.slice(i, i + size)))
  return { header, blocks, total }
}

export function pageAt({ header, blocks, total }: Pages, start: number): Page {
  if (!Number.isSafeInteger(start) || start < 0 || start >= total || start % size !== 0)
    throw Error('Outside the saved query result.')
  return present(header, JSON.parse(blocks[start / size]), total, start + size < total)
}
