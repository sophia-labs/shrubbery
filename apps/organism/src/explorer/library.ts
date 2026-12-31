import { sign, type SignName } from './sign.js'
import { citation, editionDetails, sourceURL, type Collection, type SourceRecord } from './collection.js'
import { buttonLabel, escapeText as h } from './notebook.js'
import { parallel, variants } from './variants.js'
export { parallel }
import { exampleContext, exampleDescription, question } from './quartos.js'

type Field =
  | 'origin'
  | 'doi'
  | 'authors'
  | 'subjects'
  | 'publication'
  | 'year'
  | 'editors'
  | 'translators'
  | 'language'
type Facet = Field | 'review'
const facets: { [K in Field]: string } = {
  doi: 'DOI',
  origin: 'Files',
  authors: 'Author names',
  translators: 'Translators',
  editors: 'Editors',
  language: 'Languages',
  subjects: 'Subjects',
  publication: 'Publications',
  year: 'Years',
}
export interface Shelf {
  selected: number[]
  facet: Facet
  item?: number
  comparing: boolean
  plain?: boolean
  listPage: number
}
export function initialShelf(collection?: Collection): Shelf {
  return {
    facet: 'authors',
    selected: collection?.example || collection?.pasted ? [0, 1] : [],
    comparing: !!(collection?.example || collection?.pasted),
    listPage: 0,
  }
}
const normal = (s: string) => s.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
const button = (action: string, id: number | string, text: string, style = 'plain', pressed?: boolean, glyph?: SignName) =>
  '<button class="' +
  style +
  '" data-act="' +
  action +
  '" data-id="' +
  id +
  '"' +
  (pressed == null ? '' : ' aria-pressed="' + pressed + '"') +
  '>' +
  buttonLabel(text, glyph) +
  '</button>'
const via = (r: SourceRecord) =>
  sourceURL(r.url)
    ? '<a class="link" target="_blank" rel="noopener noreferrer" href="' +
      h(sourceURL(r.url)) +
      '">Open source ' + sign('arrow-up-right') + '</a>'
    : ''
const pageSize = 20,
  groupSize = 10

// An index for a human to inspect. Even an identical DOI may describe
// different records of an edition. Never merge, infer or discard a row.
export function review(records: SourceRecord[]) {
  const issues = new Map<string, number[]>(),
    matches = new Map<string, number[]>()
  const add = (to: Map<string, number[]>, key: string, i: number) => {
    if (!to.has(key)) to.set(key, [])
    to.get(key)!.push(i)
  }
  for (const [i, r] of records.entries()) {
    if (!r.url) add(issues, 'No source link', i)
    if (!r.year) add(issues, 'No year', i)
    if (r.text && !r.locator) add(issues, 'Passages without a locator', i)
    if (r.doi) add(matches, 'DOI · ' + r.doi.toLowerCase(), i)
    if (r.isbn) add(matches, 'ISBN · ' + r.isbn, i)
    const title = r.title.trim().normalize('NFC').toLowerCase()
    if (title && !title.startsWith('[untitled item ')) add(matches, 'Title · ' + title, i)
  }
  const repeated = [...matches].filter(([, rows]) => rows.length > 1)
  return [...issues, ...repeated]
}
function group(records: SourceRecord[], facet: Facet) {
  if (facet === 'review') return review(records)
  const map = new Map<string, number[]>()
  for (const [i, r] of records.entries()) {
    const values = facet === 'doi' ? r.doi.toLowerCase() : (r[facet] ?? '')
    for (const name of new Set(typeof values === 'string' ? [values] : values)) {
      if (!name) continue
      if (!map.has(name)) map.set(name, [])
      map.get(name)!.push(i)
    }
  }
  return [...map.entries()].sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))
}
const pages = (action: string, n: number, total: number, size: number) =>
  total > size
    ? '<div class="pager">' +
      (n > 0 ? button(action, n - 1, 'Previous', 'plain', undefined, 'arrow-left') : '') +
      '<span>' +
      String(n * size + 1) +
      '–' +
      Math.min(total, (n + 1) * size) +
      ' of ' +
      total.toLocaleString('en-US') +
      '</span>' +
      ((n + 1) * size < total ? button(action, n + 1, 'Next', 'plain', undefined, 'arrow-right') : '') +
      '</div>'
    : ''

const credits: [string, (r: SourceRecord) => string | undefined][] = [
  ['Edition', (r) => r.edition],
  ['Editor', (r) => r.editors?.join(', ')],
  ['Translator', (r) => r.translators?.join(', ')],
  ['Language', (r) => r.language],
  ['ISBN', (r) => r.isbn],
]
function editionTable(pair: SourceRecord[]) {
  const rows = credits.flatMap(([field, read]) => {
    const [a, b] = pair.map(read)
    if (!a && !b) return []
    const cell = (s?: string) => '<td>' + (s ? h(s) : '<span class="caption">Not listed</span>') + '</td>'
    return [
      '<tr' +
        (a !== b ? ' class="differs"' : '') +
        '><th scope="row">' +
        field +
        '</th>' +
        cell(a) +
        cell(b) +
        '</tr>',
    ]
  })
  if (!rows.length) return ''
  return (
    '<table class="edition-fields"><caption>Edition details</caption><thead><tr><th scope="col">Field</th>' +
    pair
      .map((r, i) => '<th scope="col">' + (i ? 'Second' : 'First') + (r.year ? ' · ' + h(r.year) : '') + '</th>')
      .join('') +
    '</tr></thead><tbody>' +
    rows.join('') +
    '</tbody></table>'
  )
}
export function library(collection: Collection) {
  const { records, example } = collection
  const paired = !!records[0]?.origin
  const groups = new Map<Facet, ReturnType<typeof group>>()
  const all = records.map((_, i) => i)
  const keys: string[] = []
  const visible = Object.entries(facets).filter(([key]) => {
    if (key === 'origin') return paired
    if (key === 'editors' || key === 'translators' || key === 'language' || key === 'doi')
      return records.some((r) => !!r[key]?.length)
    return true
  })
  const shared = (s: Shelf) => {
    const [a, b] = s.selected.map((i) => records[i])
    if (!a || !b) return ''
    const lines = Object.entries(facets)
      .filter(([key]) => !['origin', 'language', 'editors', 'translators'].includes(key))
      .flatMap(([key, label]) => {
        const l = key === 'doi' ? a.doi.toLowerCase() : (a[key as Field] ?? ''),
          r = key === 'doi' ? b.doi.toLowerCase() : (b[key as Field] ?? '')
        const values = (typeof l === 'string' ? [l] : l).filter(
          (value) => value && (typeof r === 'string' ? value === r : r.includes(value)),
        )
        return values.length
          ? ['<div><span class="caption">' + h(label) + '</span> ' + h([...new Set(values)].join(', ')) + '</div>']
          : []
      })
    return lines.length ? '<section class="common"><h3>Matching fields</h3>' + lines.join('') + '</section>' : ''
  }
  function sourceAction(i: number) {
    const r = records[i]
    return (
      '<div class="row wrap">' +
      button('keepSource', i, 'Keep') +
      button('copyCitation', i, 'Copy citation') +
      button('go', r.subject, 'Inspect links', 'link') +
      '</div>'
    )
  }
  function readings(s: Shelf) {
    const pair = s.selected.map((i) => records[i])
    const body = pair.map((r) => r.text || r.abstract)
    const diff = parallel(body[0], body[1])
    const hamlet = example === 'hamlet'
    const editions = example === 'odyssey'
    const template = hamlet
      ? question
      : editions
        ? 'Who is R. F.?'
        : collection.pasted
          ? 'Compare passages'
          : 'Compare sources'
    const isReading = body.every(Boolean)
    const details = editionTable(pair)
    return (
      '<section class="reading-room"><div class="row wrap">' +
      button('allSources', 0, 'All sources', 'link', undefined, 'arrow-left') +
      (collection.pasted ? button('passages', 0, 'Edit passages', 'plain') : '') +
      '<div class="spacer"></div><span class="caption">' +
      (hamlet ? 'Worked example · Hamlet' : 'Two records · ' + h(collection.format)) +
      '</span></div>' +
      '<h1>' +
      h(template) +
      '</h1>' +
      (editions
        ? '<p>A footnote reads “Homer, <i>The Odyssey</i>, trans. R. F.” Which of these editions could it mean?</p>'
        : '') +
      '<div class="row wrap toolbar">' +
      (isReading
        ? button('plainReading', 0, s.plain ? 'Show differences' : 'Hide differences', 'plain', !s.plain)
        : '') +
      '<span class="caption">' +
      h(isReading && !s.plain ? diff.status : '') +
      '</span><div class="spacer"></div>' +
      button('keepPair', 0, 'Keep both in notebook', 'primary') +
      '</div>' +
      (!s.plain && diff.changes?.length
        ? variants(
            diff.changes,
            pair.map((r) => r.title),
          )
        : '') +
      '<div class="reading-grid">' +
      pair
        .map((r, j) => {
          const i = s.selected[j]
          return (
            '<article class="reading">' +
            (r.origin ? '<div class="fileLabel">' + h(r.origin) + '</div>' : '') +
            '<div class="meta">' +
            h([details && (j ? 'Second' : 'First'), r.year, r.kind].filter(Boolean).join(' · ')) +
            '</div><h2>' +
            h(r.title) +
            '</h2>' +
            (hamlet ? '<p class="byline">' : '<p class="byline custom">') +
            h([r.authors.join(', '), r.publication].filter(Boolean).join(' · ')) +
            '</p>' +
            (r.translators?.length
              ? '<p class="byline custom">Translated by ' + h(r.translators.join(', ')) + '</p>'
              : '') +
            (r.editors?.length ? '<p class="byline custom">Edited by ' + h(r.editors.join(', ')) + '</p>' : '') +
            (body[j]
              ? '<div class="caption">' +
                (r.text ? 'Passage' : 'Abstract') +
                '</div><blockquote>' +
                (s.plain ? h(body[j]) : diff.readings[j]) +
                '</blockquote>'
              : details && !body.some(Boolean)
                ? ''
                : '<p class="caption">No passage or abstract in this record.</p>') +
            '<div class="attribution">' +
            h([r.source, r.locator, r.doi].filter(Boolean).join(' · ')) +
            ' ' +
            via(r) +
            '</div>' +
            sourceAction(i) +
            '</article>'
          )
        })
        .join('') +
      '</div>' +
      details +
      (hamlet
        ? '<div class="reading-note"><h3>What the evidence supports</h3><p>' +
          h(exampleDescription) +
          ' <a href="' +
          exampleContext +
          '" target="_blank" rel="noopener noreferrer">Textual introduction, David Bevington ' + sign('arrow-up-right') + '</a></p><p class="caption">TLN is the through line number, taken from the First Folio of 1623. The Q line numbers are the edition’s. Follow either source to check the reading in context.</p><div class="row wrap"><button class="plain" data-act="passages">Paste your own passages</button><button class="link" data-act="home">Try your own sources ' + sign('arrow-right') + '</button></div></div>'
        : editions
          ? '<div class="reading-note"><h3>What would settle it?</h3><p>Both translators fit. The publisher or ISBN would distinguish these editions. The years above date these editions, not the translations. A later printing can carry an older translation.</p><p>Open each publisher’s record to check the credit. Then try a collection of your own. Choose <b>Check citations</b> to find repeated titles.</p><div class="row wrap"><button class="plain" data-act="downloadEditions">Download both records · CSL JSON</button><button class="link" data-act="home">Open your own collection ' + sign('arrow-right') + '</button></div></div>'
          : shared(s)) +
      '</section>'
    )
  }
  return (s: Shelf, q: string, page: number) => {
    if (s.comparing && s.selected.length === 2) return readings(s)
    if (!groups.has(s.facet)) groups.set(s.facet, group(records, s.facet))
    const terms = groups.get(s.facet)!
    const active = s.item == null ? null : terms[s.item]
    const ids = active ? active[1] : all
    const needle = normal(q.trim())
    const found = needle
      ? ids.filter((i) => {
          const r = records[i]
          return (keys[i] ??= normal(
            [citation(r), r.id, r.doi, r.text, r.abstract, ...r.subjects].join(' '),
          )).includes(needle)
        })
      : ids
    return (
      '<div class="shelf"><div class="shelfHead"><div><div class="meta">' +
      h(collection.format) +
      ' · In this tab</div><h1>Sources ' +
      '<span class="num">' +
      found.length.toLocaleString('en-US') +
      '</span></h1></div>' +
      '<div class="row wrap">' +
      (!example && !paired ? button('addFile', 0, 'Add a second file') : '') +
      button('saveData', 0, 'Export N-Quads') +
      (s.selected.length === 2
        ? button('readPair', 0, 'Compare selected', 'primary')
        : '<span class="caption">' +
          (s.selected.length === 1 ? 'Choose one more source' : 'Choose two sources to compare') +
          '</span>') +
      '</div></div>' +
      (s.selected.length
        ? '<div class="row wrap selections">' +
          s.selected
            .map((i) => button('selectSource', i, records[i].title.slice(0, 48), 'plain', true, 'x'))
            .join('') +
          '</div>'
        : '') +
      '<div class="shelf-grid"><section class="facets"><h2>Browse by</h2><div class="row wrap">' +
      (example ? visible : [...visible, ['review', 'Check citations']])
        .map(([key, label]) => button('facet', key, label, 'plain', s.facet === key))
        .join('') +
      '</div>' +
      (s.facet === 'review'
        ? '<p class="caption">Missing fields and repeated titles, ISBNs or DOIs are prompts to check the sources. Records stay separate.</p>'
        : ['authors', 'editors', 'translators'].includes(s.facet)
          ? '<p class="caption">Names are grouped by exact spelling. Two people can share a name.</p>'
          : '') +
      (terms.length
        ? terms
            .slice(s.listPage * groupSize, (s.listPage + 1) * groupSize)
            .map(([name, hits], i) => {
              const id = i + s.listPage * groupSize
              return (
                '<button class="line" data-act="facetItem" data-id="' +
                id +
                '" aria-pressed="' +
                (id === s.item) +
                '" title="' +
                h(name) +
                '"><span>' +
                h(name) +
                '</span><b>' +
                hits.length +
                '</b></button>'
              )
            })
            .join('') + pages('facetPage', s.listPage, terms.length, groupSize)
        : '<p class="empty">No entries in this field.</p>') +
      '</section><div class="shelf-results">' +
      (active
        ? '<div class="row wrap activeValues">' +
          button('facet', s.facet, active[0], 'plain', true, 'x') +
          (found.length === 2 && !s.selected.length
            ? button('readCandidate', found.join(','), 'Compare these two', 'primary')
            : '') +
          '</div>'
        : '') +
      (found.length
        ? found
            .slice(page * pageSize, (page + 1) * pageSize)
            .map((i) => {
              const r = records[i]
              return (
                '<article class="sourceRow"><div class="row"><button class="link bookTitle" data-act="go" data-id="' +
                r.subject +
                '">' +
                h(r.title) +
                '</button><div class="spacer"></div>' +
                button(
                  'selectSource',
                  i,
                  s.selected.includes(i) ? 'Selected' : 'Select',
                  'plain',
                  s.selected.includes(i),
                  s.selected.includes(i) ? 'check' : undefined,
                ) +
                '</div>' +
                '<div class="caption">' +
                h(
                  [r.authors.join(', '), r.publication, editionDetails(r), r.year, r.source, r.locator, r.origin]
                    .filter(Boolean)
                    .join(' · '),
                ) +
                ' ' +
                via(r) +
                '</div>' +
                (r.text || r.abstract
                  ? '<details><summary>' +
                    h((r.text || r.abstract).slice(0, 94)) +
                    ((r.text || r.abstract).length > 94 ? '…' : '') +
                    '</summary><p>' +
                    h(r.text || r.abstract) +
                    '</p></details>'
                  : '') +
                sourceAction(i) +
                '</article>'
              )
            })
            .join('') + pages('page', page, found.length, pageSize)
        : '<p class="empty">No results. Try another phrase or clear the current filter.</p>') +
      '</div></div></div>'
    )
  }
}
