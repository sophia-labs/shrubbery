import { sign } from './sign.js'
import { iriSet, labelFields, type Read } from './source.js'
import { escapeText as h } from './notebook.js'

// Navigation hints only. Match exact class names across vocabularies.
// Never treat generic Agents as people or equate nodes by their names.
const categories: [string, string[]][] = [
  ['People', ['Person', 'Human', 'E21_Person']],
  [
    'Works',
    [
      'Work',
      'CreativeWork',
      'Text',
      'Book',
      'Edition',
      'Chapter',
      'Article',
      'AcademicArticle',
      'ScholarlyArticle',
      'Manuscript',
      'Document',
      'Play',
      'BookSection',
      'Thesis',
      'E33_Linguistic_Object',
    ],
  ],
  ['Places', ['Place', 'City', 'Country', 'Region', 'Location', 'SpatialThing', 'E53_Place']],
  [
    'Events',
    [
      'Event',
      'PublicationEvent',
      'TheaterEvent',
      'MusicEvent',
      'ExhibitionEvent',
      'Performance',
      'E5_Event',
      'E7_Activity',
    ],
  ],
  ['Citations', ['Citation', 'Reference', 'BibliographicReference']],
  ['Passages', ['Excerpt', 'Passage', 'Quotation', 'Quote', 'TextQuoteSelector']],
  ['Groups', ['Organization', 'Organisation', 'Group', 'Institution', 'E74_Group']],
  ['Images', ['Image', 'ImageObject', 'VisualArtwork', 'StillImage', 'E36_Visual_Item']],
  ['Letters', ['Letter', 'Correspondence', 'Message', 'EmailMessage']],
  ['Annotations', ['Annotation']],
]
export type Section = { name: string; types: string[] }
export type RecordItem = { id: string; title: string; aliases: string[]; types: string[] }
export type Directory = { items: RecordItem[]; partial: boolean }
const local = (iri: string) => iri.split(/[:/#]/).pop() ?? ''
export function sections(types: string[]): Section[] {
  const unique = [...new Set(types)]
  return categories
    .map(([name, kinds]) => ({
      name,
      types: unique.filter((iri) => kinds.includes(local(iri))),
    }))
    .filter((c) => c.types.length)
}
const bindingLimit = 3000
const membershipLimit = 1500
export function directoryQuery(graphs: string[], types: string[]) {
  const scope = iriSet(graphs)
  iriSet(types)
  const union = types.map((x) => '{ ?s a <' + x + '> BIND(<' + x + '> AS ?kind) }').join(' UNION ')
  const names = labelFields.map((x) => '<' + x + '>').join(', ')
  // Constant type objects let the store use the index. A label can legitimately
  // come from a different selected graph. An unlabeled resource remains visible.
  return (
    'SELECT DISTINCT ?s ?kind ?p ?label WHERE { { SELECT DISTINCT ?s ?kind WHERE { VALUES ?g { ' +
    scope +
    ' } GRAPH ?g { ' +
    union +
    ' FILTER(isIRI(?s)) } } LIMIT ' +
    (membershipLimit + 1) +
    ' } OPTIONAL { VALUES ?h { ' +
    scope +
    ' } GRAPH ?h { ?s ?p ?label . FILTER (?p IN (' +
    names +
    ') && isLiteral(?label)) } } } LIMIT ' +
    (bindingLimit + 1)
  )
}
export async function readDirectory(read: Read, graphs: string[], types: string[]): Promise<Directory> {
  const result = await read(directoryQuery(graphs, types), bindingLimit + 1)
  const records = new Map<string, { types: Set<string>; names: Map<string, number> }>()
  let count = 0
  const rows = result.results.bindings
  for (const { s, kind, p, label } of rows.slice(0, bindingLimit)) {
    if (s?.type !== 'uri' || kind?.type !== 'uri') continue
    let record = records.get(s.value)
    if (!record) {
      record = { types: new Set<string>(), names: new Map<string, number>() }
      records.set(s.value, record)
    }
    if (!record.types.has(kind.value)) count++
    record.types.add(kind.value)
    if (p && label?.type === 'literal' && label.value.trim()) {
      const rank = labelFields.indexOf(p.value)
      const value = label.value.trim()
      if (rank >= 0) record.names.set(value, Math.min(record.names.get(value) ?? Infinity, rank))
    }
  }
  const items = Array.from(records, ([id, { types, names }]) => {
    const labels = [...names].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map((pair) => pair[0])
    return { id, title: labels[0] || local(id) || id, aliases: labels.slice(1), types: [...types] }
  })
  return {
    items,
    partial:
      !!result.cursor ||
      rows.length > bindingLimit ||
      count > membershipLimit ||
      result.warnings.some((w) => /truncat/i.test(w)),
  }
}
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s)
const pageSize = 16

export function showDirectory(
  host: HTMLElement,
  section: Section,
  data: Directory,
  inspect: (id: string, reopen: () => void) => void,
) {
  const dialog = document.createElement('dialog')
  dialog.className = 'documentShelf directory'
  dialog.setAttribute('aria-labelledby', 'directoryHeading')
  dialog.innerHTML =
    '<div class="row wrap"><h2 id="directoryHeading">' +
    h(section.name) +
    '</h2><div class="spacer"></div><button class="plain" id="closeRecords">Close ' + sign('x') + '</button></div>' +
    '<p class="caption">One record per IRI. Equal names can belong to different records.' +
    (data.partial ? ' This is a sample. Select fewer graphs for more detail.' : '') +
    '</p>' +
    '<details><summary>Grouped by class name · ' +
    section.types.length +
    ' ' +
    (section.types.length === 1 ? 'type' : 'types') +
    '</summary><ul>' +
    section.types.map((t) => '<li>' + h(t) + '</li>').join('') +
    '</ul></details>' +
    '<div class="row wrap dirFilter"><input type="search" aria-label="Filter records" placeholder="Find a name, title or IRI"><select aria-label="Limit to a class"><option value="">All types</option></select></div>' +
    '<div class="row wrap"><span role="status" class="caption"></span><div class="spacer"></div><button id="directoryPrev" class="plain" aria-label="Previous page">' + sign('arrow-left') + '</button><button id="directoryNext" class="plain" aria-label="Next page">' + sign('arrow-right') + '</button></div><div class="records"></div>'
  const input = dialog.querySelector('input')!
  const select = dialog.querySelector('select')!
  const status = dialog.querySelector('[role=status]')!
  const list = dialog.querySelector<HTMLElement>('.records')!
  const previous = dialog.querySelector<HTMLButtonElement>('#directoryPrev')!
  const next = dialog.querySelector<HTMLButtonElement>('#directoryNext')!
  for (const type of section.types) {
    const option = document.createElement('option')
    option.value = option.textContent = type
    select.append(option)
  }
  select.hidden = section.types.length < 2
  const entries = [...data.items]
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
    .map((row) => ({
      row,
      key: fold([row.title, ...row.aliases, row.id].join('\n')),
    }))
  const show = () => {
    host.append(dialog)
    dialog.showModal()
  }
  let page = 0
  function draw() {
    const words = fold(input.value.trim()).split(/\s+/)
    const visible = entries.filter(
      ({ row, key }) => (!select.value || row.types.includes(select.value)) && words.every((w) => key.includes(w)),
    )
    const from = page * pageSize
    const rows = visible.slice(from, from + pageSize)
    previous.disabled = page === 0
    next.disabled = from + pageSize >= visible.length
    status.textContent =
      (rows.length ? from + 1 + '–' + (from + rows.length) + ' of ' + visible.length : 'No matching records') +
      (data.partial ? ' · sample' : '')
    list.replaceChildren()
    for (const { row } of rows) {
      const item = document.createElement('button')
      item.className = 'directoryItem'
      const alias = row.aliases.find((v) => input.value && words.some((w) => w && fold(v).includes(w)))
      item.innerHTML =
        '<strong>' +
        h(short(row.title, 240)) +
        '</strong>' +
        (alias ? '<span>' + h(short(alias, 180)) + '</span>' : '') +
        '<small>' +
        h(row.id) +
        '</small><span aria-hidden="true">' + sign('arrow-right') + '</span>'
      item.title = row.types.join('\n')
      item.onclick = () => {
        const top = dialog.scrollTop
        dialog.close()
        dialog.remove()
        inspect(row.id, () => {
          show()
          item.focus({ preventScroll: true })
          dialog.scrollTop = top
        })
      }
      list.append(item)
    }
  }
  dialog.querySelector<HTMLButtonElement>('#closeRecords')!.onclick = () => dialog.close()
  dialog.onclose = () => {
    if (!dialog.open) dialog.remove()
  }
  dialog.onkeydown = (e) => e.stopPropagation()
  input.oninput = select.onchange = () => {
    page = 0
    draw()
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) list.querySelector('button')?.click()
  }
  previous.onclick = () => {
    if (page > 0) {
      page--
      draw()
    }
  }
  next.onclick = () => {
    if (!next.disabled) {
      page++
      draw()
    }
  }
  draw()
  show()
  input.focus()
}
