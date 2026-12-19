import type { ShellExtensionRouteContext } from '../cell/shell-extensions.js'
import {
  searchQuery,
  titleQuery,
  neighborhood,
  catalog,
  isProjection,
  loadLayers,
  readSource,
  type Caller,
  type Dataset,
} from './source.js'
import styles from './style.css?inline'
import { showWorkspace } from './view.js'

export function mount(host: HTMLElement, context: ShellExtensionRouteContext) {
  const shell = host.attachShadow({ mode: 'open' })
  const css = document.createElement('style')
  css.textContent = styles
  const app = document.createElement('section')
  app.className = 'graph-workspace'
  shell.append(css, app)
  const caller = (context.contract as { rawMcp?: Caller } | null)?.rawMcp
  const controller = new AbortController()
  const signal = controller.signal
  const title = context.graphId
  let close: (() => void) | undefined
  let pending: AbortController | undefined
  let chosen: string[] | undefined
  const header = document.createElement('h1')
  header.textContent = 'Explorer'
  const help = document.createElement('p')
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  function error(e: unknown) {
    status.textContent = e instanceof Error ? e.message : String(e)
  }
  if (!caller || !title) {
    app.append(header, help)
    help.textContent = 'Open a workspace in Garden to explore its RDF.'
    return () => controller.abort()
  }
  const read = readSource(caller, title)
  const book: unknown[] = []
  function button(label: string, fn: () => void, primary = false) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = primary ? 'primary' : 'plain'
    b.textContent = label
    b.onclick = fn
    return b
  }
  function display(
    data: Dataset,
    openFile = false,
    options: { focus?: string; more?: () => void; results?: () => void } = {},
  ) {
    if (signal.aborted) return
    close?.()
    close = showWorkspace(app, data, { title, read, book, openFile, ...options, choose: () => void picker(true) })
  }
  async function picker(customize = false) {
    close?.()
    close = undefined
    pending?.abort()
    pending = new AbortController()
    const task = pending
    const panel = document.createElement('div')
    panel.className = 'picker'
    app.replaceChildren(panel)
    const kicker = document.createElement('div')
    kicker.className = 'meta'
    kicker.textContent = title + '  /  Read only'
    header.textContent = 'What are you looking for?'
    help.textContent = 'Search by name, identifier or words from the text. Follow links back to their sources.'
    const actions = document.createElement('div')
    actions.className = 'row wrap entry-actions'
    const search = document.createElement('input')
    search.type = 'search'
    search.autocomplete = 'off'
    search.maxLength = 320
    search.placeholder = 'Find a resource or passage'
    search.setAttribute('aria-label', search.placeholder)
    const tools = document.createElement('div')
    tools.className = 'row wrap'
    const bypass = (file: boolean) => {
      task.abort()
      display({ terms: [], rows: [], graphs: [] }, file)
    }
    tools.append(
      button('Open local RDF', () => bypass(true)),
      button('SPARQL', () => bypass(false)),
    )
    panel.append(kicker, header, help, actions, status, tools)
    actions.append(search)
    status.textContent = 'Reading the graph catalogue…'
    let names: string[]
    try {
      names = await catalog(read, task.signal)
    } catch (e) {
      if (signal.aborted || task.signal.aborted) return
      error(e)
      panel.append(button('Retry', () => void picker()))
      return
    }
    if (task.signal.aborted || signal.aborted) return
    const preferred = (g: string) => !isProjection(g) || g.endsWith(':projection:types')
    const selected = new Set(chosen?.filter((g) => names.includes(g)) ?? names.filter(preferred))
    if (!chosen && !selected.size && names.length)
      selected.add(names.find((g) => g.endsWith(':projection:workspace')) ?? names[0]!)
    const bar = document.createElement('div')
    bar.className = 'row wrap'
    const list = document.createElement('div')
    list.className = 'layers'
    const find = document.createElement('input')
    find.type = 'search'
    find.placeholder = 'Filter graph names'
    find.setAttribute('aria-label', 'Filter named graphs')
    const settings = document.createElement('details')
    settings.open = customize
    const summary = document.createElement('summary')
    const matches = document.createElement('div')
    matches.className = 'matches'
    panel.insertBefore(matches, tools)
    const lookup = () => {
      if (!search.value.trim()) {
        status.textContent = 'Enter a name, identifier or phrase, or choose Browse connections.'
        search.focus()
        return
      }
      void start(search.value.trim())
    }
    const launch = button('Search', lookup, true)
    const browse = button('Browse connections', () => void start(''))
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !launch.disabled) launch.click()
    })
    actions.append(launch, browse)
    const stop = button('Cancel', () => {
      task.abort()
      void picker(settings.open)
    })
    function update() {
      matches.replaceChildren()
      if (lastStatus) status.textContent = 'Sources changed. Run the search again.'
      launch.disabled = browse.disabled = !selected.size
      summary.textContent = 'Choose graphs · ' + selected.size + ' of ' + names.length + ' selected'
    }
    function redraw() {
      list.replaceChildren()
      const frag = document.createDocumentFragment()
      for (const iri of names.filter((g) => g.toLowerCase().includes(find.value.trim().toLowerCase()))) {
        const label = document.createElement('label')
        const input = document.createElement('input')
        input.type = 'checkbox'
        input.checked = selected.has(iri)
        input.onchange = () => {
          if (input.checked) selected.add(iri)
          else selected.delete(iri)
          update()
        }
        const caption = document.createElement('span')
        caption.textContent = iri
        label.append(input, caption)
        if (isProjection(iri)) {
          const badge = document.createElement('small')
          badge.textContent = 'System'
          label.append(badge)
        }
        frag.append(label)
      }
      list.append(frag)
      update()
    }
    function restore() {
      close?.()
      close = undefined
      app.replaceChildren(panel)
      actions.inert = matches.inert = tools.inert = settings.inert = false
      list.inert = bar.inert = find.disabled = false
      stop.remove()
      status.textContent = lastStatus
    }
    let lastStatus = ''
    async function start(query: string, focus?: string, full = false, allText = false) {
      if (task.signal.aborted || actions.inert || !selected.size) return
      matches.inert = actions.inert = tools.inert = settings.inert = true
      chosen = [...selected]
      const prev = chosen
      list.inert = true
      bar.inert = true
      find.disabled = true
      panel.insertBefore(stop, tools)
      status.textContent = 'Reading statements…'
      try {
        if (focus && !full) {
          status.textContent = 'Reading nearby resources…'
          const data = await neighborhood(read, prev, focus, task.signal)
          if (task.signal.aborted || signal.aborted) return
          display(data, false, {
            focus,
            results: restore,
            more: () => {
              restore()
              void start(query, focus, true)
            },
          })
          return
        }
        if (query && !full) {
          matches.replaceChildren()
          status.textContent = 'Looking in the selected graphs…'
          const head = allText ? null : await read(titleQuery(prev, query), 40)
          task.signal.throwIfAborted()
          const named = !!head?.results.bindings.length
          const page = named && head ? head : await read(searchQuery(prev, query), 40)
          if (task.signal.aborted || signal.aborted) return
          const seen = new Set<string>()
          for (const { s, o } of page.results.bindings) {
            if (!s || s.type !== 'uri' || seen.has(s.value)) continue
            seen.add(s.value)
            const text = o.type === 'literal' ? o.value : s.value
            const begin = Math.max(0, text.toLowerCase().indexOf(query.toLowerCase()) - 48)
            const row = button('', () => void start(query, s.value))
            row.className = 'hit'
            const name = document.createElement('strong')
            name.textContent =
              (begin ? '…' : '') + text.slice(begin, begin + 165) + (text.length > begin + 165 ? '…' : '')
            const id = document.createElement('small')
            id.textContent = s.value
            row.append(name, id)
            matches.append(row)
          }
          lastStatus = seen.size
            ? 'Open a result to see its neighborhood. Showing ' +
              seen.size +
              ' distinct subjects from up to 40 matches.'
            : 'No matching named subjects. Try fewer words or browse all resources.'
          if (named)
            matches.prepend(button('Search all text and IRIs', () => void start(query, undefined, false, true)))
          status.textContent = lastStatus
          return
        }
        const data = await loadLayers(read, prev, task.signal, (n) => {
          status.textContent = 'Read ' + n.toLocaleString() + ' statements…'
        })
        if (task.signal.aborted || signal.aborted) return
        display(data, false, { focus, results: restore })
      } catch (e) {
        if (!signal.aborted && !task.signal.aborted) error(e)
      } finally {
        if (!signal.aborted && panel.isConnected) {
          matches.inert = actions.inert = tools.inert = settings.inert = false
          list.inert = false
          bar.inert = false
          find.disabled = false
          stop.remove()
        }
      }
    }
    function select(which: (name: string) => boolean) {
      selected.clear()
      for (const name of names) if (which(name)) selected.add(name)
      redraw()
    }
    search.oninput = () => {
      lastStatus = ''
      matches.replaceChildren()
      status.textContent = 'Search the selected graphs or browse a working copy.'
    }
    find.oninput = redraw
    status.textContent = names.length
      ? 'Search looks up named subjects. Browse loads up to 100,000 statements. SPARQL queries the live workspace.'
      : 'No named graphs found. You can still query the workspace.'
    bar.append(
      button('Data and types', () => select(preferred)),
      button('All', () => select(() => true)),
      button('None', () => select(() => false)),
    )
    settings.append(summary, bar, find, list)
    panel.insertBefore(settings, status)
    redraw()
  }
  void picker()
  return () => {
    controller.abort()
    pending?.abort()
    close?.()
    shell.replaceChildren()
  }
}
