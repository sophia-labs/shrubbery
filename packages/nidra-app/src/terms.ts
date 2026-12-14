/**
 * gardend's SPARQL rows carry each binding as an N-Triples term: `<iri>`, `_:b0`, `"lit"`,
 * `"lit"@en`, `"227"^^<http://www.w3.org/2001/XMLSchema#integer>`. This turns them into values.
 */

const XSD = 'http://www.w3.org/2001/XMLSchema#'
const INTEGERS = new Set(['integer', 'int', 'long', 'short', 'byte', 'nonNegativeInteger', 'positiveInteger', 'unsignedInt', 'unsignedLong'])
const DECIMALS = new Set(['decimal', 'double', 'float'])

export type Term =
  | { readonly kind: 'iri'; readonly value: string }
  | { readonly kind: 'bnode'; readonly value: string }
  | { readonly kind: 'literal'; readonly value: string; readonly datatype: string | null; readonly lang: string | null }

const ESCAPES: Record<string, string> = { t: '\t', b: '\b', n: '\n', r: '\r', f: '\f', '"': '"', "'": "'", '\\': '\\' }

function unescapeLiteral(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch !== '\\' || i === text.length - 1) {
      out += ch
      continue
    }
    const next = text[i + 1]
    if (next === 'u' || next === 'U') {
      const width = next === 'u' ? 4 : 8
      const hex = text.slice(i + 2, i + 2 + width)
      if (/^[0-9a-fA-F]+$/.test(hex) && hex.length === width) {
        out += String.fromCodePoint(parseInt(hex, 16))
        i += 1 + width
        continue
      }
    }
    if (next in ESCAPES) {
      out += ESCAPES[next]
      i += 1
      continue
    }
    out += ch
  }
  return out
}

/** One N-Triples term. Text that is not one is taken as a plain literal (never thrown away). */
export function parseTerm(raw: string): Term {
  const text = raw.trim()
  if (text.startsWith('<') && text.endsWith('>')) return { kind: 'iri', value: text.slice(1, -1) }
  if (text.startsWith('_:')) return { kind: 'bnode', value: text.slice(2) }
  if (text.startsWith('"')) {
    // The closing quote is the last unescaped one.
    let end = -1
    for (let i = 1; i < text.length; i++) {
      if (text[i] === '\\') {
        i++
        continue
      }
      if (text[i] === '"') end = i
    }
    if (end > 0) {
      const lexical = unescapeLiteral(text.slice(1, end))
      const rest = text.slice(end + 1)
      if (rest.startsWith('^^<') && rest.endsWith('>')) return { kind: 'literal', value: lexical, datatype: rest.slice(3, -1), lang: null }
      if (rest.startsWith('@')) return { kind: 'literal', value: lexical, datatype: null, lang: rest.slice(1) }
      if (rest === '') return { kind: 'literal', value: lexical, datatype: null, lang: null }
    }
  }
  return { kind: 'literal', value: raw, datatype: null, lang: null }
}

export type TermValue = string | number | boolean | null

/** A term as a value: IRIs and literals as strings, numbers and booleans typed. */
export function termValue(raw: string | null | undefined): TermValue {
  if (raw === null || raw === undefined) return null
  const term = parseTerm(raw)
  if (term.kind !== 'literal') return term.value
  const type = term.datatype?.startsWith(XSD) ? term.datatype.slice(XSD.length) : null
  if (type && INTEGERS.has(type)) {
    const n = Number.parseInt(term.value, 10)
    return Number.isFinite(n) ? n : term.value
  }
  if (type && DECIMALS.has(type)) {
    const n = Number.parseFloat(term.value)
    return Number.isFinite(n) ? n : term.value
  }
  if (type === 'boolean') return term.value === 'true' || term.value === '1'
  return term.value
}

export type ValueRow = Record<string, TermValue>

/** The rows of a `sparql_query` envelope (`{ rows: [{ var: term }] }`), values parsed; unbound is absent. */
export function envelopeRows(envelope: unknown): ValueRow[] {
  const rows = envelope && typeof envelope === 'object' ? (envelope as { rows?: unknown }).rows : undefined
  if (!Array.isArray(rows)) return []
  return rows.map(row => {
    const out: ValueRow = {}
    if (row && typeof row === 'object') {
      for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
        if (typeof value === 'string') out[key] = termValue(value)
        else if (typeof value === 'number' || typeof value === 'boolean') out[key] = value
      }
    }
    return out
  })
}

/**
 * The rows of a `sparql_query` envelope as W3C SPARQL JSON terms (`{ type, value }`), the shape the components'
 * readers take since the 2026-12-11 result envelope; unbound is absent.
 */
export function envelopeTermRows(envelope: unknown): Record<string, { type: 'uri' | 'bnode' | 'literal'; value: string }>[] {
  const rows = envelope && typeof envelope === 'object' ? (envelope as { rows?: unknown }).rows : undefined
  if (!Array.isArray(rows)) return []
  return rows.map(row => {
    const out: Record<string, { type: 'uri' | 'bnode' | 'literal'; value: string }> = {}
    if (row && typeof row === 'object') {
      for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
        if (typeof value !== 'string') continue
        const term = parseTerm(value)
        out[key] = { type: term.kind === 'iri' ? 'uri' : term.kind, value: term.value }
      }
    }
    return out
  })
}

/** An IRI safe to write between `<` and `>` in a query (it came from the graph; still, never trust it). */
export function safeIri(iri: string): boolean {
  return iri.length > 0 && !/[<>"{}|^`\\\s]/.test(iri)
}
