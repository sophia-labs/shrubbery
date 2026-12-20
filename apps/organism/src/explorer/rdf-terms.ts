/** The compact dataset keeps triple terms as canonical N-Triples strings.
 * They can occur in object position. They never introduce an asserted row
 * or a traversable edge. Oxigraph parses RDF files in the existing worker. */
export interface Term {
  type: 'uri' | 'literal' | 'bnode' | 'triple'
  value: string
  datatype?: string
  'xml:lang'?: string
  'its:dir'?: 'rtl' | 'ltr'
}
export type Value = [kind: 'i' | 'l' | 'b' | 't', value: string, language?: string, datatype?: string]
export type Parts = [Value, Value, Value]
const xsd = 'http://www.w3.org/2001/XMLSchema#string'
const rdf = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const invalid = () => Error('Unsupported or malformed RDF term.')
const maxDepth = 32
// These values can be embedded in N-Quads and in a query draft. A
// SPARQL response must not change the boundaries of a serialized term.
const badIri = /[<>"{}|^\x60\\\x00-\x20]/
const badBlank = /[\s<>"{}|^\x60\\'\x00-\x20]|[.]$/
const languageTag = /^[a-zA-Z]+(?:-[a-zA-Z0-9]+)*$/
function identifier(type: 'uri' | 'bnode', value: string): Term {
  if (!value || (type === 'uri' ? badIri : badBlank).test(value)) throw invalid()
  return { type, value }
}
function checkDepth(depth: number) {
  if (depth > maxDepth) throw Error('This triple term has more than 32 levels of nesting.')
}

export function nt([kind, text, lang, dt]: Value) {
  if (kind === 't') return text
  if (kind === 'i') return '<' + text + '>'
  if (kind === 'b') return '_:' + text
  return JSON.stringify(text) + (lang ? '@' + lang : dt && dt !== xsd ? '^^<' + dt + '>' : '')
}

function triple([s, p, o]: Parts): Value {
  if ((s[0] !== 'i' && s[0] !== 'b') || p[0] !== 'i') throw invalid()
  return ['t', '<<( ' + nt(s) + ' ' + nt(p) + ' ' + nt(o) + ' )>>']
}

export function asValue(t: Term): Value {
  if (t.type !== 'literal') return [t.type === 'uri' ? 'i' : t.type === 'triple' ? 't' : 'b', t.value]
  const lang = t['xml:lang'] || ''
  const dir = t['its:dir']
  if (dir && (!lang || (dir !== 'rtl' && dir !== 'ltr'))) throw invalid()
  return ['l', t.value, dir ? lang + '--' + dir : lang, t.datatype || '']
}

function asTerm([kind, text, language, datatype]: Value): Term {
  if (kind !== 'l') return { type: kind === 'i' ? 'uri' : kind === 't' ? 'triple' : 'bnode', value: text }
  const [lang, dir] = language?.split('--') ?? []
  if (dir && dir !== 'rtl' && dir !== 'ltr') throw invalid()
  return {
    type: 'literal',
    value: text,
    ...(lang ? { 'xml:lang': lang } : datatype ? { datatype } : {}),
    ...(dir === 'rtl' || dir === 'ltr' ? { 'its:dir': dir } : {}),
  }
}

// This accepts the lexical forms produced by the engine for a single term.
// A file in Turtle, TriG or N-Quads still goes through the full RDF parser.
const token =
  /<([^<>"{}|^\x60\\\x00-\x20]*)>|_:([^\s<>]+)|("(?:[^"\\]|\\.)*")(?:@([a-zA-Z0-9-]+)|\^\^<([^<>"{}|^\x60\\\x00-\x20]*)>)?/y

function atomic(m: RegExpExecArray): Value {
  if (m[1] !== undefined) return asValue(identifier('uri', m[1]))
  if (m[2] !== undefined) return asValue(identifier('bnode', m[2]))
  if (m[4] && !languageTag.test(m[4].replace(/--(rtl|ltr)$/, ''))) throw invalid()
  if (m[5] === '') throw invalid()
  return ['l', JSON.parse(m[3]), m[4] || '', m[5] || '']
}

export function parts(text: string): Parts {
  let i = 0
  function space() {
    while (i < text.length && /\s/.test(text[i])) i++
  }
  function term(depth: number): Value {
    space()
    if (text.startsWith('<<(', i)) return triple(read(depth + 1))
    token.lastIndex = i
    const m = token.exec(text)
    if (!m) throw invalid()
    i = token.lastIndex
    return atomic(m)
  }
  function read(depth: number): Parts {
    checkDepth(depth)
    if (!text.startsWith('<<(', i)) throw invalid()
    i += 3
    const s = term(depth),
      p = term(depth),
      o = term(depth)
    space()
    if (!text.startsWith(')>>', i) || (s[0] !== 'i' && s[0] !== 'b') || p[0] !== 'i') throw invalid()
    i += 3
    return [s, p, o]
  }
  const value = read(1)
  if (i !== text.length) throw invalid()
  return value
}

/** Both gardend's serialized RDF terms and SPARQL Results JSON. */
export function bindingTerm(raw: unknown, depth = 0): Term {
  if (typeof raw === 'string') {
    if (raw.startsWith('<<(')) return asTerm(triple(parts(raw)))
    if (!raw.startsWith('<<') && raw.startsWith('<') && raw.endsWith('>'))
      return identifier('uri', raw.slice(1, -1))
    if (raw.startsWith('_:')) return identifier('bnode', raw.slice(2))
    token.lastIndex = 0
    const m = token.exec(raw)
    if (m && token.lastIndex === raw.length) return asTerm(atomic(m))
    throw invalid()
  }
  if (!raw || typeof raw !== 'object' || !('value' in raw) || !('type' in raw)) throw invalid()
  const { type, value } = raw
  if (type === 'triple') {
    checkDepth(depth + 1)
    if (typeof value === 'string') return asTerm(triple(parts(value)))
    if (!value || typeof value !== 'object' || !('subject' in value && 'predicate' in value && 'object' in value))
      throw invalid()
    const read = (v: unknown) => asValue(bindingTerm(v, depth + 1))
    return asTerm(triple([read(value.subject), read(value.predicate), read(value.object)]))
  }
  if (typeof value !== 'string') throw invalid()
  if (type === 'uri' || type === 'bnode') return identifier(type, value)
  if (type !== 'literal') throw invalid()
  const { datatype, 'xml:lang': lang, 'its:dir': direction } = raw as Term
  if (lang !== undefined && (typeof lang !== 'string' || !languageTag.test(lang))) throw invalid()
  if (direction !== undefined && (!lang || (direction !== 'rtl' && direction !== 'ltr'))) throw invalid()
  if (datatype !== undefined && (typeof datatype !== 'string' || !datatype || badIri.test(datatype)))
    throw invalid()
  return raw as Term
}

/** Standard JSON representation for saved query answers, including nested terms. */
export function resultTriple(text: string): object {
  const [s, p, o] = parts(text)
  const term = (v: Value): object => (v[0] === 't' ? resultTriple(v[1]) : asTerm(v))
  return { type: 'triple', value: { subject: term(s), predicate: term(p), object: term(o) } }
}

interface RdfJsTerm {
  termType: string
  value: string
  language?: string
  direction?: string
  datatype?: { value: string }
  subject?: RdfJsTerm
  predicate?: RdfJsTerm
  object?: RdfJsTerm
  graph?: { termType: string }
}

export function workerValue(term: RdfJsTerm, depth = 0): Value {
  const kind = term.termType
  if (kind === 'NamedNode') return ['i', term.value]
  if (kind === 'BlankNode') return ['b', term.value]
  if (kind === 'Literal') {
    const dir = term.direction
    const lang = (term.language || '') + (dir ? '--' + dir : '')
    return ['l', term.value, lang, term.datatype?.value || '']
  }
  if (kind === 'Quad' && term.graph?.termType === 'DefaultGraph') {
    checkDepth(depth + 1)
    const { subject, predicate, object } = term
    if (!subject || !predicate || !object) throw invalid()
    const read = (t: RdfJsTerm) => workerValue(t, depth + 1)
    return triple([read(subject), read(predicate), read(object)])
  }
  throw invalid()
}

export function hasBlank(value: Value): boolean {
  return value[0] === 'b' || (value[0] === 't' && parts(value[1]).some(hasBlank))
}

export function scopedValue(value: Value, scope: string): Value {
  if (value[0] === 'b') return ['b', scope + value[1]]
  if (value[0] !== 't') return value
  const [s, p, o] = parts(value[1])
  return triple([scopedValue(s, scope), p, scopedValue(o, scope)])
}

function tripleKey(value: Value): unknown {
  return value[0] === 't' ? parts(value[1]).map(tripleKey) : identity(value)
}
export function identity([kind, text, lang, datatype]: Value): string {
  if (kind === 't') return 't' + JSON.stringify(parts(text).map(tripleKey))
  if (kind !== 'l') return kind + text
  const dt = lang ? rdf + (lang.includes('--') ? 'dirLangString' : 'langString') : datatype || xsd
  return JSON.stringify([kind, text, lang?.toLowerCase() || '', dt])
}
