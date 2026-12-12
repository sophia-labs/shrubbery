/**
 * parse-term.ts — unwrap SPARQL row values (N-Triples-style term STRINGS) into
 * typed terms.
 *
 * HOISTED from apps/rhizome/src/garden-client.ts:60-92 @ b2f408e — rhizome's
 * copy stays app-local; @shrubbery/source is the sole external
 * adapter-consumption convention. Behavior is as-is; only the return type is
 * widened to the contract's `SourceTerm` (a supertype of the shape rhizome
 * produced). Bare `_:b0`-style tokens still land in the lenient bare-literal
 * branch — the JSON-bindings path of the generic SPARQL adapter (which is
 * where blank nodes arrive typed) does its own `bnode` mapping.
 *
 * gardend's sparql_query rows come back as term strings, e.g.
 *   "<urn:…:record:3c37…>"  |  "\"active\""  |  "\"2\"^^<…#integer>".
 */

import type { SourceTerm } from '@shrubbery/nucleus'

const ECHAR: Readonly<Record<string, string>> = { t: '\t', b: '\b', n: '\n', r: '\r', f: '\f', '"': '"', "'": "'", '\\': '\\' }

/**
 * A literal's lexical form, unescaped in one pass as N-Triples writes it: every ECHAR (`\t \b \n \r \f \" \' \\`)
 * and UCHAR (`\uXXXX`, `\UXXXXXXXX`). An escape outside the grammar is kept as written. (Until 2026-10-21 only
 * `\"`, `\n` and `\\` were undone, one after another: a tab came back as the two characters `\t`, which a note list
 * in TSV made visible.)
 */
export function unescapeLexical(lex: string): string {
  return lex.replace(/\\(?:u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8})|([\s\S]))/g, (whole, u4: string | undefined, u8: string | undefined, c: string | undefined) => {
    if (u4) return String.fromCharCode(Number.parseInt(u4, 16))
    if (u8) {
      const cp = Number.parseInt(u8, 16)
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : whole
    }
    return (c !== undefined && ECHAR[c]) || whole
  })
}

/**
 * Unwrap a SPARQL row value (an N-Triples-style string) into a SourceTerm.
 *   "<iri>"                 → { type:'iri', value:'iri' }
 *   "\"lex\"^^<dt>"         → { type:'literal', value:'lex', datatype:'dt' }
 *   "\"lex\""               → { type:'literal', value:'lex' }
 *   bare "lex"              → { type:'literal', value:'lex' }  (lenient)
 */
export function parseTerm(raw: string): SourceTerm {
  const s = raw.trim()
  if (s.startsWith('<') && s.endsWith('>')) {
    return { type: 'iri', value: s.slice(1, -1) }
  }
  if (s.startsWith('"')) {
    // find the closing unescaped quote
    let close = -1
    for (let i = 1; i < s.length; i++) {
      if (s[i] === '\\') {
        i++
        continue
      }
      if (s[i] === '"') {
        close = i
        break
      }
    }
    if (close === -1) return { type: 'literal', value: s }
    const lex = unescapeLexical(s.slice(1, close))
    const rest = s.slice(close + 1).trim()
    if (rest.startsWith('^^<') && rest.endsWith('>')) {
      return { type: 'literal', value: lex, datatype: rest.slice(3, -1) }
    }
    return { type: 'literal', value: lex }
  }
  // bare token (some cells return unquoted literals) — treat as a plain literal.
  return { type: 'literal', value: s }
}

/** Parse one raw SELECT row (var → term string) into var → SourceTerm. */
export function parseRow(raw: Readonly<Record<string, string>>): Record<string, SourceTerm> {
  const parsed: Record<string, SourceTerm> = {}
  for (const [k, v] of Object.entries(raw)) parsed[k] = parseTerm(v)
  return parsed
}

/**
 * The MCP result shape (since the 2026-12-11 result envelope): W3C SPARQL 1.1 Query Results JSON.
 *   SELECT → { resultType:'solutions', head:{vars}, results:{ bindings:[{ var:{ type, value, datatype?, 'xml:lang'? } }] } }
 * `type` is 'uri' | 'literal' | 'bnode' | 'triple'. This is the ONE helper that turns MCP bindings into SourceTerms
 * (the REST routes still answer N-Triples term strings: those go through parseTerm/parseRow above).
 * A language tag has no slot on the nucleus literal: the lexical value is kept, the tag dropped.
 * Throws a plain Error naming the problem; callers wrap it in their own error type.
 */
export function termFromBinding(raw: unknown): SourceTerm {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`not a SPARQL JSON term object: ${JSON.stringify(raw)?.slice(0, 200) ?? typeof raw}`)
  }
  const t = raw as { type?: unknown; value?: unknown; datatype?: unknown }
  if (typeof t.type !== 'string' || typeof t.value !== 'string') {
    throw new Error(`not a SPARQL JSON term object: ${JSON.stringify(raw).slice(0, 200)}`)
  }
  switch (t.type) {
    case 'uri':
      return { type: 'iri', value: t.value }
    case 'literal':
      return typeof t.datatype === 'string'
        ? { type: 'literal', value: t.value, datatype: t.datatype }
        : { type: 'literal', value: t.value }
    case 'bnode':
      return { type: 'bnode', value: t.value }
    default:
      throw new Error(`unsupported SPARQL JSON term type '${t.type}'`)
  }
}

/** One W3C solution (var → term object) into var → SourceTerm. */
export function rowFromBinding(binding: unknown): Record<string, SourceTerm> {
  if (binding === null || typeof binding !== 'object' || Array.isArray(binding)) {
    throw new Error(`solution is not a var→term record: ${JSON.stringify(binding)?.slice(0, 200) ?? typeof binding}`)
  }
  const row: Record<string, SourceTerm> = {}
  for (const [name, term] of Object.entries(binding as Record<string, unknown>)) {
    try {
      row[name] = termFromBinding(term)
    } catch (e) {
      throw new Error(`var '${name}': ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return row
}

/**
 * The rows of an MCP SELECT answer (`results.bindings`), typed. Returns undefined when the payload is not a
 * SELECT result (no `results.bindings` array), so the caller can say what it got instead.
 */
export function rowsFromSelectResult(payload: unknown): Array<Record<string, SourceTerm>> | undefined {
  if (payload === null || typeof payload !== 'object') return undefined
  const bindings = (payload as { results?: { bindings?: unknown } }).results?.bindings
  if (!Array.isArray(bindings)) return undefined
  return bindings.map((b, i) => {
    try {
      return rowFromBinding(b)
    } catch (e) {
      throw new Error(`row ${i}: ${e instanceof Error ? e.message : String(e)}`)
    }
  })
}
