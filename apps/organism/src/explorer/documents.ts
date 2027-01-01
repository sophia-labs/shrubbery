import { sign } from './sign.js'
import { iriSet, type Read } from './source.js'
const pageSize = 20
const documentBase = 'urn:mnemosyne:local:document:'
export const pageGraph = (iri: string) => iri.includes(':projection:document:')
const projection = (workspace: string) => workspace.slice(0, -'workspace'.length) + 'document:'

/** Scope to the authority's workspace projection. Search one body per page,
 * not its HTML, serialized editor state or individual text nodes. Return a
 * short excerpt around the first occurrence. No body read on initial open. */
export function documentsQuery(workspace: string, phrase: string, offset = 0) {
  if (
    !workspace.endsWith(':projection:workspace') ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    phrase.length > 320
  )
    throw Error('Choose a Garden workspace and a short search.')
  const word = JSON.stringify(phrase.trim().toLowerCase())
  const search = phrase.trim()
    ? ' OPTIONAL { GRAPH ?g { ?s <https://mnemosyne.local/ns#body> ?body } ' +
      'FILTER(STRSTARTS(STR(?g),' +
      JSON.stringify(projection(workspace)) +
      ') && CONTAINS(LCASE(STR(?body)), ' +
      word +
      ')) ' +
      'BIND(STRLEN(STRBEFORE(LCASE(STR(?body)), ' +
      word +
      ')) AS ?pos) ' +
      'BIND(SUBSTR(STR(?body), IF(?pos > 45, ?pos - 44, 1), 190) AS ?piece) } ' +
      'FILTER(BOUND(?piece)||CONTAINS(LCASE(STR(?title)), ' +
      word +
      ')) '
    : ''
  return (
    'PREFIX doc: <http://mnemosyne.dev/doc#> SELECT DISTINCT ?s ?title ?piece WHERE { GRAPH ' +
    iriSet([workspace]) +
    ' { ?s a doc:TipTapDocument ; <http://purl.org/dc/terms/title> ?title } ' +
    'FILTER(isIRI(?s) && STRSTARTS(STR(?s),"' +
    documentBase +
    '")) ' +
    search +
    '} ORDER BY LCASE(STR(?title)) ?s LIMIT ' +
    (pageSize + 1) +
    ' OFFSET ' +
    offset
  )
}

export function documentBrowser(
  host: HTMLElement,
  read: Read,
  workspace: string,
  options: {
    initial: string
    href?: (id: string) => string
    inspect: (iri: string, layer: string, reopen: () => void) => void
  },
) {
  const dialog = document.createElement('dialog')
  dialog.className = 'documentShelf'
  dialog.setAttribute('aria-label', 'Garden documents')
  dialog.innerHTML =
    '<div class="row"><h2>Garden documents</h2><div class="spacer"></div><button class="plain" id="closePages">Close ' + sign('x') + '</button></div>' +
    '<p>Search titles and page text across this workspace, independently of the graph selection.</p>' +
    '<form class="row"><input type="search" maxlength="320" aria-label="Document title or text" placeholder="Find a page or passage"><button class="primary">Search</button></form>' +
    '<p role="status"></p><div class="pages"></div><div class="row pager"><button class="plain" id="priorPages">' + sign('arrow-left') + ' Previous</button><button class="plain" id="nextPages">Next ' + sign('arrow-right') + '</button></div>'
  const button = (id: string) => dialog.querySelector<HTMLButtonElement>('#' + id)!
  const input = dialog.querySelector('input')!
  const list = dialog.querySelector<HTMLElement>('.pages')!
  const status = dialog.querySelector<HTMLElement>('[role=status]')!
  const previous = button('priorPages'),
    next = button('nextPages')
  let last = options.initial,
    offset = 0,
    serial = 0
  input.value = last
  function show() {
    if (!host.isConnected) return
    host.append(dialog)
    dialog.showModal()
  }
  async function load(phrase: string, at: number) {
    const task = ++serial
    list.replaceChildren()
    previous.hidden = next.hidden = true
    status.textContent = 'Reading documents…'
    last = phrase
    offset = at
    try {
      const answer = await read(documentsQuery(workspace, phrase, at), pageSize + 1)
      if (!dialog.isConnected || task !== serial) return
      const rows = answer.results.bindings
      const items = rows.slice(0, pageSize)
      status.textContent = items.length
        ? 'Documents ' + (at + 1) + '–' + (at + items.length)
        : 'No matching documents. Try fewer words.'
      previous.hidden = at === 0
      next.hidden = rows.length <= pageSize
      for (const { s, title, piece } of items) {
        const id = s.value.slice(documentBase.length)
        const card = document.createElement('article')
        const heading = document.createElement('h3')
        heading.textContent = title.value
        card.append(heading)
        if (piece?.value) {
          const excerpt = document.createElement('p')
          excerpt.textContent = piece.value.trim()
          card.append(excerpt)
        }
        const examine = document.createElement('button')
        examine.className = 'link'
        examine.innerHTML = 'Inspect links ' + sign('arrow-right')
        examine.onclick = () => {
          const pos = dialog.scrollTop
          dialog.close()
          options.inspect(s.value, projection(workspace) + id, () => {
            show()
            examine.focus({ preventScroll: true })
            dialog.scrollTop = pos
          })
        }
        card.append(examine)
        if (options.href && /^[\p{L}\p{N}._:-]{1,256}$/u.test(id) && id !== '.' && id !== '..') {
          const link = document.createElement('a')
          link.href = options.href(id)
          link.target = '_blank'
          link.rel = 'noopener noreferrer'
          link.innerHTML = 'Open in Garden ' + sign('arrow-up-right')
          card.append(link)
        }
        list.append(card)
      }
      dialog.scrollTop = 0
    } catch {
      if (dialog.isConnected && task === serial)
        status.textContent = 'Could not read the document list. Try a shorter query or browse the graphs directly.'
    }
  }
  dialog.onclose = () => {
    if (!dialog.open) {
      serial++
      dialog.remove()
    }
  }
  button('closePages').onclick = () => dialog.close()
  dialog.querySelector('form')!.onsubmit = (e) => {
    e.preventDefault()
    void load(input.value.trim(), 0)
  }
  next.onclick = () => void load(last, offset + pageSize)
  previous.onclick = () => void load(last, Math.max(0, offset - pageSize))
  show()
  void load(options.initial, 0)
  return dialog
}
