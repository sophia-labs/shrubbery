import { randomUUID, sha256Digest } from '@shrubbery/nucleus/web-crypto'
import type { Dataset, Value } from './source.js'
import { quartos } from './quartos.js'

export const limit = 120000
export type Citation = {
  title: string
  origin?: string
  authors: string[]
  translators?: string[]
  editors?: string[]
  edition?: string
  language?: string
  isbn?: string
  year: string
  publication: string
  source: string
  locator: string
  url: string
  text: string
  abstract: string
  subjects: string[]
  kind: string
  id: string
  doi: string
}
export type SourceRecord = Citation & { subject: number; rows: number[] }
export type Collection = {
  records: SourceRecord[]
  format: string
  example?: 'hamlet' | 'odyssey'
  pasted?: boolean
  core?: { rows: number; terms: number }
  citationOnly?: boolean
}

const clean = (x: unknown) => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '')
const list = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))]
const names = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .map((author) => {
          if (!author || typeof author !== 'object') return clean(author)
          return (
            clean(author.literal) ||
            [
              author.given,
              author['dropping-particle'],
              author['non-dropping-particle'],
              author.family,
              author.suffix,
            ]
              .map(clean)
              .filter(Boolean)
              .join(' ')
          )
        })
        .filter(Boolean)
    : []
const split = (v: string) => list(v.split(/\s*[;|]\s*/))
function date(v: unknown) {
  if (!v || typeof v !== 'object') return clean(v)
  const fields = v as Record<string, unknown>
  const parts = fields['date-parts']
  return clean(Array.isArray(parts) ? parts[0]?.[0] : null) || clean(fields.literal) || clean(fields.raw)
}
/** External navigation always requires a click. Never dereference a URL from an import. */
export function sourceURL(value: string) {
  if (!/^https?:\/\//i.test(value)) return ''
  try {
    const url = new URL(value)
    return url.username || url.password ? '' : url.href
  } catch {
    return ''
  }
}
const urlFor = (url: string, doi: string) =>
  sourceURL(url) || (doi.match(/^10\.\d{4,9}\//) ? sourceURL('https://doi.org/' + doi) : '')
const doiOf = (id: string) => id.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '')
function fromCsl(v: unknown, i: number): Citation {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw Error('Expected a bibliographic record at item ' + (i + 1) + '.')
  const r = v as Record<string, unknown>
  const title = clean(r.title)
  if (!title && !clean(r.type))
    throw Error('Item ' + (i + 1) + ' has neither a title nor a type. Choose a CSL JSON export.')
  const doi = doiOf(clean(r.DOI))
  return {
    title: title || '[Untitled item ' + (i + 1) + ']',
    authors: names(r.author),
    editors: names(r.editor ?? r['editor-translator']),
    translators: names(r.translator ?? r['editor-translator']),
    edition: clean(r.edition),
    language: clean(r.language),
    isbn: clean(r.ISBN),
    publication: clean(r['container-title']) || clean(r['collection-title']),
    year: date(r.issued),
    locator: clean(r.page),
    source: clean(r.publisher) || clean(r.archive),
    kind: clean(r.type) || 'document',
    url: urlFor(clean(r.URL), doi),
    text: '',
    abstract: clean(r.abstract),
    id: clean(r.id),
    doi,
    subjects: Array.isArray(r.keyword) ? list(r.keyword.map(clean)) : list(clean(r.keyword).split(/\s*[,;]\s*/)),
  }
}

/** Quoted newlines, double quotes, CRLF and a final row without a line ending.
 * Treat all cells as text. Formulas never execute and we never write the input. */
export function delimited(input: string, delimiter: string) {
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  function next() {
    row.push(cell.trim())
    if (row.length > 512) throw Error('Choose a table with at most 512 columns.')
    cell = ''
    closed = false
  }
  for (let i = 0; i <= input.length; i++) {
    const c = input[i] ?? '\n'
    if (quoted) {
      if (i === input.length)
        throw Error('A quoted field has no closing quote in record ' + (rows.length + 1) + '.')
      if (c === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else cell += c
    } else if (c === '\r' || c === '\n') {
      next()
      if (row.some(Boolean)) rows.push(row)
      if (rows.length > 40001) throw Error('Choose a smaller collection of at most 40,000 records.')
      row = []
      if (c === '\r' && input[i + 1] === '\n') i++
    } else if (c === delimiter) next()
    else if (c === '"' && !cell && !closed) quoted = true
    else if (closed && !/\s/.test(c))
      throw Error('Unexpected text after a closing quote in record ' + (rows.length + 1) + '.')
    else cell += c
  }
  return rows
}
function fromTable(input: string, separator: string) {
  const [header, ...items] = delimited(input, separator)
  if (!header || !items.length) throw Error('Supply a header row and at least one source.')
  const keys = header.map((k) => k.toLowerCase().replace(/[ _-]/g, ''))
  if (new Set(keys.filter(Boolean)).size !== keys.filter(Boolean).length)
    throw Error('Column names must be distinct.')
  if (!['title', 'name', 'work', 'edition', 'label'].some((c) => keys.includes(c)))
    throw Error('Include a title column. Optional columns include author, year, passage, locator, source and url.')
  return items.map((row, i): Citation => {
    if (row.length > header.length)
      throw Error('More fields than headings in record ' + (i + 1) + '. Quote fields containing commas.')
    const get = (...cols: string[]) => cols.map((name) => row[keys.indexOf(name)]).find(Boolean) || ''
    const doi = doiOf(get('doi'))
    return {
      title: get('title', 'name', 'work', 'edition', 'label') || '[Untitled item ' + (i + 1) + ']',
      authors: split(get('author', 'authors', 'creator')),
      editors: split(get('editor', 'editors')),
      translators: split(get('translator', 'translators')),
      // Older tables may use Edition as their only title column.
      edition: get('title', 'name', 'work') ? get('edition') : '',
      language: get('language', 'lang'),
      isbn: get('isbn'),
      year: get('year', 'publicationyear', 'date', 'issued'),
      publication: get('publication', 'publicationtitle', 'containertitle', 'collection', 'journal'),
      source: get('source', 'archive', 'publisher'),
      locator: get('locator', 'pages', 'page', 'line', 'location'),
      url: urlFor(get('url', 'link', 'uri'), doi),
      text: get('passage', 'text', 'quotation', 'quote', 'excerpt', 'transcription'),
      abstract: get('abstract', 'abstractnote', 'description'),
      id: get('id', 'key', 'identifier'),
      doi,
      subjects: split(get('subjects', 'keywords', 'keyword', 'tags', 'manualtags', 'subject')),
      kind: get('type', 'itemtype') || 'document',
    }
  })
}

const rdf = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const dct = 'http://purl.org/dc/terms/'
const bibo = 'http://purl.org/ontology/bibo/'
const label = 'http://www.w3.org/2000/01/rdf-schema#label'
const schema = 'https://schema.org/'

/** Each record keeps its own identity. A shared author string supports
 * discovery, but is never promoted to an assertion of person identity. */
function project(entries: Citation[], format: string, base: string, example?: Collection['example']): Dataset {
  if (!entries.length) throw Error('This export contains no sources.')
  const terms: Value[] = [],
    ids = new Map<string, number>(),
    records: SourceRecord[] = []
  const dataset: Dataset = {
    terms,
    rows: [],
    graphs: [[format, base, 0]],
    collection: { records, format, example },
  }
  const id = (value: string, literal = false) => {
    const key = (literal ? 'l' : 'i') + value
    let index = ids.get(key)
    if (index === undefined) {
      index = terms.length
      ids.set(key, index)
      terms.push(literal ? ['l', value, '', ''] : ['i', value])
    }
    return index
  }
  const collections = new Map<string, number>()
  const headings = new Map<string, number>()
  const defined = new Map<number, number>()
  function group(mapping: Map<string, number>, text: string, type: string) {
    if (!mapping.has(text)) mapping.set(text, id(base + ':' + type + ':' + (mapping.size + 1)))
    return mapping.get(text)!
  }
  for (const [i, entry] of entries.entries()) {
    const subject = id(base + ':record:' + (i + 1))
    const rows: number[] = []
    function add(p: string, o: string | number, s = subject) {
      if (o === '') return
      if (dataset.rows.length >= limit)
        throw Error('The import would exceed 120,000 statements. Export a smaller selection.')
      rows.push(dataset.rows.length)
      dataset.rows.push([s, id(p), typeof o === 'string' ? id(o, true) : o, 0])
    }
    function shared(predicate: string, map: Map<string, number>, text: string, type: string) {
      const k = group(map, text, type)
      add(predicate, k)
      if (!defined.has(k)) {
        defined.set(k, dataset.rows.length)
        add(label, text, k)
      } else rows.push(defined.get(k)!)
    }
    add(rdf + 'type', id(bibo + 'Document'))
    add(dct + 'title', entry.title)
    add(dct + 'type', entry.kind)
    add(dct + 'issued', entry.year)
    add(dct + 'identifier', entry.id)
    if (entry.doi) add(bibo + 'doi', entry.doi)
    add(dct + 'abstract', entry.abstract)
    add(rdf + 'value', entry.text)
    add(dct + 'source', entry.source)
    add(bibo + 'locator', entry.locator)
    if (entry.url) add(schema + 'url', id(entry.url))
    for (const name of list(entry.authors)) add('http://purl.org/dc/elements/1.1/creator', name)
    if (entry.publication) shared(dct + 'isPartOf', collections, entry.publication, 'collection')
    for (const text of entry.subjects) shared(dct + 'subject', headings, text, 'topic')
    records.push({ ...entry, subject, rows })
  }
  dataset.graphs[0][2] = dataset.rows.length
  // Append edition data after the original projection. A file that already
  // fits must still open, even if the extra fields would cross the RDF limit.
  const core = { rows: dataset.rows.length, terms: terms.length }
  for (const record of records) {
    const { subject, rows, edition, language, isbn, editors = [], translators = [] } = record
    const size =
      Number(!!edition) + Number(!!language) + Number(!!isbn) + 2 * (editors.length + translators.length)
    if (!size) continue
    dataset.collection!.core = core
    if (dataset.rows.length + size > limit) return coreProjection(dataset)
    function statement(s: number, predicate: string, object: number) {
      rows.push(dataset.rows.length)
      dataset.rows.push([s, id(predicate), object, 0])
    }
    if (edition) statement(subject, bibo + 'edition', id(edition, true))
    if (language) statement(subject, schema + 'inLanguage', id(language, true))
    if (isbn) statement(subject, bibo + 'isbn', id(isbn, true))
    // BIBO editor and translator point to agents. A name alone cannot
    // identify the same person or organization across records or roles.
    for (const [role, names] of [
      ['editor', editors],
      ['translator', translators],
    ] as const) {
      for (const [index, name] of names.entries()) {
        const agent = id(terms[subject][1] + ':' + role + ':' + (index + 1))
        statement(subject, bibo + role, agent)
        statement(agent, label, id(name, true))
      }
    }
  }
  dataset.graphs[0][2] = dataset.rows.length
  return dataset
}
/** For the 120k limit, keep the original statements and *all* citation
 * fields. Do not truncate the list or enrich only part of a bibliography. */
export function coreProjection(dataset: Dataset): Dataset {
  const { collection } = dataset
  if (!collection?.core || dataset.comparison) return dataset
  const { rows, terms } = collection.core
  const [label, graph] = dataset.graphs[0]
  return {
    ...dataset,
    terms: dataset.terms.slice(0, terms),
    rows: dataset.rows.slice(0, rows),
    graphs: [[label, graph, rows]],
    collection: {
      ...collection,
      core: undefined,
      citationOnly: true,
      records: collection.records.map((r) => ({ ...r, rows: r.rows.filter((i) => i < rows) })),
    },
  }
}
export function importCollection(
  input: string,
  format: 'json' | 'tsv' | 'csv',
  localKey: string = randomUUID(),
): Dataset {
  const text = input.replace(/^\uFEFF/, '')
  const base = 'urn:sophia:collection:' + localKey
  if (format === 'json') {
    const data = JSON.parse(text)
    if (!Array.isArray(data))
      throw Error('Expected an array of sources. Choose CSL JSON when exporting from Zotero.')
    if (data.length > 40000) throw Error('Choose at most 40,000 sources.')
    return project(data.map(fromCsl), 'CSL JSON', base)
  }
  return project(fromTable(text, format === 'tsv' ? '\t' : ','), format.toUpperCase(), base)
}
export type Transcription = Pick<Citation, 'title' | 'text' | 'locator' | 'url'>

/** Every revision is a separate, reproducible comparison. Store the full
 * transcription in the graph. Highlights are only an aid to reading. */
export async function transcriptions(pair: [Transcription, Transcription]) {
  const records = pair.map(({ title, text, locator, url }, i): Citation => {
    if (!text.trim()) throw Error('Enter both passages.')
    if (text.length > 32000) throw Error('Use a shorter excerpt, up to 32,000 characters on each side.')
    if (url.trim() && !sourceURL(url.trim())) throw Error('Use an http or https link without login details.')
    return {
      title: title.trim() || (i ? 'Second passage' : 'First passage'),
      text,
      locator: locator.trim(),
      url: sourceURL(url.trim()),
      kind: 'transcription',
      authors: [],
      subjects: [],
      id: '',
      year: '',
      publication: '',
      source: '',
      abstract: '',
      doi: '',
    }
  })
  const digest = await sha256Digest(new TextEncoder().encode(JSON.stringify(records)))
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  const dataset = project(records, 'Pasted passages', 'urn:sophia:transcriptions:' + key)
  dataset.collection!.pasted = true
  dataset.localKey = key
  return dataset
}
export function sample() {
  return project(
    quartos.map((q) => ({
      ...q,
      authors: [q.author],
      subjects: ['Soliloquy'],
      id: q.code,
      kind: 'quarto',
      doi: '',
      abstract: '',
    })),
    'Quarto readings',
    'urn:sophia:example:hamlet',
    'hamlet',
  )
}
export function editionDetails(r: Citation) {
  return [
    r.edition && (/\bedition\b/i.test(r.edition) ? r.edition : 'Edition ' + r.edition),
    r.editors?.length ? 'Edited by ' + r.editors.join(', ') : '',
    r.translators?.length ? 'Translated by ' + r.translators.join(', ') : '',
    r.language,
    r.isbn && 'ISBN ' + r.isbn,
  ]
    .filter(Boolean)
    .join(' · ')
}
export function citation(r: Citation) {
  return [
    [r.authors.join(', '), r.title].filter(Boolean).join('. '),
    r.publication,
    editionDetails(r),
    r.year,
    r.source,
    r.locator,
    r.origin,
  ]
    .filter(Boolean)
    .join(' · ')
}
