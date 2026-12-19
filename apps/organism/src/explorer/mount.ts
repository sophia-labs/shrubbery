import type { ShellExtensionRouteContext } from '../cell/shell-extensions.js'
import { catalog, isProjection, loadLayers, readSource, type Caller, type Dataset } from './source.js'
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
  function button(label: string, fn: () => void, primary = false) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = primary ? 'primary' : 'plain'
    b.textContent = label
    b.onclick = fn
    return b
  }
  function display(data: Dataset) {
    if (signal.aborted) return
    close?.()
    close = showWorkspace(app, data, { title, read, choose: () => void picker() })
  }
  async function picker() {
    close?.()
    close = undefined
    pending?.abort()
    pending = new AbortController()
    const task = pending
    const panel = document.createElement('div')
    panel.className = 'picker'
    app.replaceChildren(panel)
    panel.append(header, help, status)
    help.textContent =
      'Choose the named graphs to explore in ' +
      title +
      '. This reads a working copy into this tab. Your workspace stays unchanged.'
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
    const launch = button('Explore', () => void start(), true)
    const stop = button('Cancel', () => task.abort())
    function update() {
      launch.disabled = !selected.size
      launch.textContent = 'Explore selected (' + selected.size + ')'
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
    async function start() {
      chosen = [...selected]
      const prev = chosen
      list.inert = true
      bar.inert = true
      find.disabled = true
      panel.insertBefore(stop, list)
      status.textContent = 'Reading statements…'
      try {
        const data = await loadLayers(read, prev, task.signal, (n) => {
          status.textContent = 'Read ' + n.toLocaleString() + ' statements…'
        })
        if (task.signal.aborted || signal.aborted) return
        display(data)
      } catch (e) {
        if (!signal.aborted && !task.signal.aborted) error(e)
      } finally {
        if (!signal.aborted && panel.isConnected) {
          list.inert = false
          bar.inert = false
          find.disabled = false
          stop.remove()
          if (task.signal.aborted && task === pending) void picker()
        }
      }
    }
    function select(which: (name: string) => boolean) {
      selected.clear()
      for (const name of names) if (which(name)) selected.add(name)
      redraw()
    }
    find.oninput = redraw
    status.textContent = names.length
      ? names.length +
        ' named graphs · limit 100,000 statements per working copy. Use SPARQL for the whole workspace.'
      : 'No named graphs found. You can still query the workspace.'
    bar.append(
      launch,
      button('Data and types', () => select(preferred)),
      button('All', () => select(() => true)),
      button('None', () => select(() => false)),
      button('SPARQL', () => display({ terms: [], rows: [], graphs: [] })),
    )
    panel.append(bar, find, list)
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
