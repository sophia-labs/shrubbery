import { sections, readDirectory, showDirectory } from './directory.js'
import {
  catalog,
  countGraphs,
  describeQuery,
  isProjection,
  layerName,
  loadLayers,
  membersQuery,
  neighborhood,
  overviewQuery,
  searchQuery,
  titleQuery,
  type Dataset,
  type Facet,
  type Results,
  type Read,
} from './source.js'
import { documentBrowser, pageGraph } from './documents.js'
import { homeLayout, icon } from './home.js'
import { correspondence } from './correspondence.js'
import { letters } from './darwin.js'
import { claimStudy } from './claim-study.js'
import { titleStudy } from './title-study.js'
import { rdf } from './claims.js'
import { sample, type Transcription } from './collection.js'
import { enterPassages } from './transcriptions.js'
import { accept, readFiles } from './inputs.js'
import {
  trackNotebook,
  openNotebook,
  saveFile,
  readNotebook,
  mergeFindings,
  type Finding,
  type Destination,
} from './notebook.js'
import { quartos } from './quartos.js'
import { odyssey, odysseyFile } from './odyssey.js'
import styles from './style.css?inline'
import glass from './glass.css?inline'
import type { ClientAddress } from './client.js'
import { showWorkspace, type ViewOptions } from './view.js'

const preferred = (g: string) => !isProjection(g) || g.endsWith(':projection:types')
const clean = (iri: string) => iri.split(/[/#:]/).filter(Boolean).pop() || iri
const readable = (iri: string) =>
  clean(iri)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll(/[-_]+/g, ' ')
function text(el: HTMLElement, value: string) {
  el.textContent = value
  return el
}
function button(label: string, click: () => void, classes = 'plain') {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = classes
  el.onclick = click
  return text(el, label)
}
function csvSample() {
  const headings = ['title', 'author', 'year', 'publication', 'source', 'locator', 'url', 'passage']
  const body = quartos.map((q) => [q.title, q.author, q.year, q.publication, q.source, q.locator, q.url, q.text])
  saveFile(
    [headings, ...body]
      .map((row) => row.map((cell) => '"' + cell.replaceAll('"', '""') + '"').join(','))
      .join('\r\n') + '\r\n',
    'Quarto readings.csv',
    'text/csv',
  )
}
interface Session {
  title: string
  read?: Read
  guest?: boolean
  /** A caller can open a verified local snapshot without giving the reader any transport. */
  snapshot?: { data: Dataset; name: string; onDirty?(value: boolean): void }
  example?: string | null
  mentions?: boolean
  destination?: Destination
  keepSelection?: ViewOptions['keepSelection']
  documentHref?: (id: string) => string
  client?: ClientAddress
}
type Recent = { id: string; label: string; graphs: string[] }
type Bucket = { iri: string; name: string; count?: number }
type Kind = Facet | 'graphs'

/** Also used by the standalone reader. A guest has no graph contract, identity,
 * credentials or remote query fallback, even if a URL supplies a graph name. */
export function startExplorer(host: HTMLElement, session: Session) {
  const { title, read } = session
  const client = read && !session.guest ? session.client : undefined
  // A short-lived cache belongs to one mounted workspace. Reopening Home
  // incurs no read during that window. Graphs and Refresh always re-read.
  let cache: { expires: number; names: string[]; blank: number } | undefined
  const overview = new Map<string, Bucket[]>()
  const invalidate = () => {
    cache = undefined
    overview.clear()
  }
  const target = session.destination
  const destination: Destination | undefined = target && {
    ...target,
    async create(entries, name) {
      try {
        return await target.create(entries, name)
      } finally {
        invalidate()
      }
    },
  }
  const prefers = window.matchMedia?.('(prefers-color-scheme: dark)')
  const syncTheme = () => {
    const theme = document.documentElement.dataset.theme
    host.toggleAttribute('data-dark', theme === 'dark' || (!theme && !!prefers?.matches))
  }
  const themeObserver = new MutationObserver(syncTheme)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  prefers?.addEventListener('change', syncTheme)
  syncTheme()
  const shell = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  const css = document.createElement('style')
  css.textContent = styles + '\n' + glass
  const app = document.createElement('section')
  app.className = 'graph-workspace'
  shell.replaceChildren(css, app)
  let alive = true,
    close: (() => void) | undefined,
    home: AbortController | undefined
  let chosen: string[] | undefined
  const recent: Recent[] = []
  const book: Finding[] = []
  const untrack = trackNotebook(book, session.snapshot?.onDirty)
  const noRead = async (): Promise<Results> => {
    throw Error('Open a Garden workspace for live queries.')
  }
  function display(data: Dataset, options: Partial<ViewOptions> = {}) {
    if (!alive) return
    close?.()
    close = showWorkspace(app, data, {
      title,
      book,
      read: read ?? noRead,
      client: options.localTitle == null ? client : undefined,
      keepSelection: read && !session.guest && options.localTitle == null ? session.keepSelection : undefined,
      destination,
      ...options,
      passages,
      choose: (customize = false) => picker(customize),
    })
  }
  function passages(previous?: Transcription[]) {
    enterPassages(app, (dataset) => display(dataset, { localTitle: 'Pasted passages' }), previous)
  }
  function example() {
    display(sample(), { localTitle: 'Hamlet' })
  }
  function network(includeMentions = false) {
    display(correspondence(), { localTitle: 'Darwin’s correspondence', includeMentions })
  }
  function claims() {
    display(claimStudy(), { localTitle: 'Two dates for one letter' })
  }
  function titles() {
    display(titleStudy(), { localTitle: 'Nietzsche · Two titles' })
  }
  function dates() {
    display(letters(), { localTitle: 'Darwin to Gray' })
  }
  function picker(customize = false, startWithBooks = false) {
    if (!alive) return
    const returning = !!close
    close?.()
    close = undefined
    home?.abort()
    home = new AbortController()
    const signal = home.signal
    const panel = document.createElement('div')
    panel.setAttribute('role', 'main')
    panel.setAttribute('aria-labelledby', 'explorerTitle')
    panel.tabIndex = -1
    panel.className = 'picker' + (read ? ' live' : ' local')
    panel.innerHTML = homeLayout(title, !!read, !!session.guest, !!client?.isCurrent())
    app.replaceChildren(panel)
    if (returning) panel.focus({ preventScroll: true })
    const el = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!
    const input = (id: string) => el<HTMLInputElement>('#' + id)
    const btn = (id: string) => el<HTMLButtonElement>('#' + id)
    const status = el('[role=status]')
    let current: AbortController | undefined
    let scheduleOverview = () => {}
    signal.addEventListener('abort', () => current?.abort(), { once: true })
    const desk = el('.desk')
    const cancel = btn('cancel')
    const feedback = (message: string) => {
      text(status, message)
      if (panel.isConnected && message && status.getBoundingClientRect().top < 0)
        status.scrollIntoView({ block: 'nearest' })
    }
    const restore = () => {
      if (signal.aborted) return
      close?.()
      close = undefined
      app.replaceChildren(panel)
      updateBook()
      busy(false)
      feedback(resultLabel)
      if (read) {
        showRecent()
        scheduleOverview()
      }
      if (lastTrigger?.isConnected) {
        lastTrigger.focus({ preventScroll: true })
        panel.scrollTop = offset
      } else panel.focus({ preventScroll: true })
    }
    let offset = 0,
      lastTrigger: HTMLElement | null = null,
      resultLabel = ''
    function busy(value: boolean) {
      panel.setAttribute('aria-busy', String(value))
      for (const element of Array.from(desk.children))
        if (element instanceof HTMLElement && element.id !== 'notice') element.inert = value
      cancel.hidden = !value
    }
    function run(message: string, work: (s: AbortSignal) => Promise<void>) {
      if (signal.aborted || current) return
      offset = panel.scrollTop
      lastTrigger = shell.activeElement as HTMLElement | null
      const waiting = new AbortController()
      current = waiting
      busy(true)
      feedback(message)
      cancel.onclick = () => {
        waiting.abort()
        current = undefined
        busy(false)
        feedback('Cancelled. Your selection is unchanged.')
        scheduleOverview()
      }
      void work(waiting.signal)
        .catch((err) => {
          if (!waiting.signal.aborted)
            feedback(err instanceof Error ? err.message : 'Could not open this selection.')
        })
        .finally(() => {
          if (current !== waiting) return
          current = undefined
          busy(false)
          scheduleOverview()
        })
    }
    const resumeTitle = el('#resumeHeading').textContent!
    const resumeDescription = el('#resumeDescription').textContent!
    function updateBook() {
      const latest = book.at(-1)
      btn('continueNotebook').hidden = !latest
      text(
        el('#resumeHeading'),
        latest
          ? book.length + (book.length === 1 ? ' finding in this tab' : ' findings in this tab')
          : resumeTitle,
      )
      text(
        el('#resumeDescription'),
        latest
          ? 'Last kept · ' + latest.title.slice(0, 250) + (latest.title.length > 250 ? '…' : '')
          : resumeDescription,
      )
      text(el('#homeNotebook span'), book.length ? 'Notebook (' + book.length + ')' : 'Notebook')
    }
    updateBook()
    function showNotebook() {
      openNotebook(app, book, {
        destination,
        changed: updateBook,
        openEvidence(data, i) {
          if (signal.aborted || !panel.isConnected) return
          display(
            {
              ...data,
              partial:
                'This view contains only the evidence attached to one finding. Labels and links may be incomplete.',
            },
            { localTitle: 'Evidence · finding ' + (i + 1), initial: 'table' },
          )
        },
      })
    }
    btn('homeNotebook').onclick = showNotebook
    const file = input('file')
    btn('continueNotebook').onclick = showNotebook
    const notebookFile = document.createElement('input')
    notebookFile.type = 'file'
    notebookFile.accept = '.sophia.json,.json'
    notebookFile.hidden = true
    panel.append(notebookFile)
    btn('restoreNotebook').onclick = () => notebookFile.click()
    notebookFile.onchange = () => {
      const f = notebookFile.files?.[0]
      notebookFile.value = ''
      if (f) local([f], true)
    }
    const local = (files: File[], notebook = false) =>
      run('Reading in this tab…', async (s) => {
        if (files.length === 1 && (notebook || files[0].name.toLowerCase().endsWith('.sophia.json'))) {
          const findings = await readNotebook(files[0])
          s.throwIfAborted()
          const added = mergeFindings(book, findings)
          feedback(added ? 'Reopened notebook.' : 'These findings are already in your notebook.')
          showNotebook()
          return
        }
        const { dataset, name } = await readFiles(files, s)
        s.throwIfAborted()
        display(dataset, { localTitle: name })
      })
    file.onchange = () => {
      const files = Array.from(file.files ?? [])
      file.value = ''
      if (files.length) local(files)
    }
    btn('filePick').onclick = () => {
      file.accept = '.json,.tsv,.csv'
      file.click()
    }
    btn('rdfPick').onclick = () => {
      file.accept = '.nq,.nt,.ttl,.trig'
      file.click()
    }
    btn('paste').onclick = () => passages()
    btn('example').onclick = example
    btn('dates').onclick = dates
    btn('claims').onclick = claims
    btn('titles').onclick = titles
    btn('letters').onclick = () => network()
    btn('sampleCSV').onclick = csvSample
    const books = () =>
      run('Opening the two editions…', async (s) => {
        const { dataset } = await readFiles([new File([odyssey], odysseyFile)], s)
        s.throwIfAborted()
        if (!dataset.collection) throw Error('Could not read the edition records.')
        dataset.collection.example = 'odyssey'
        display(dataset, { localTitle: 'Two Odysseys' })
      })
    btn('odyssey').onclick = books
    panel.ondragover = (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      panel.classList.add('dropping')
    }
    panel.ondragleave = (e) => {
      if (!panel.contains(e.relatedTarget as Node | null)) panel.classList.remove('dropping')
    }
    panel.ondrop = (e) => {
      e.preventDefault()
      panel.classList.remove('dropping')
      const files = e.dataTransfer?.files
      if (files?.length) local(Array.from(files))
      else feedback('Choose one or two files.')
    }
    if (startWithBooks) books()
    if (!read) return
    const query = read
    btn('quickFile').onclick = () => {
      file.accept = accept
      file.click()
    }
    btn('query').onclick = () =>
      display({ terms: [], rows: [], graphs: [] }, { initial: 'query', results: restore })
    const scopes = el<HTMLDetailsElement>('#scopes')
    const search = el<HTMLInputElement>('.entry-actions input')
    const result = el('#result')
    const hits = el('.matches')
    const filter = input('filter')
    const buckets = el('#buckets')
    const selected = new Set<string>()
    const previews = new Map<string, Dataset>()
    let serial = 0,
      page = 0,
      kind: Kind = 'types',
      names: string[] = [],
      timer: number | undefined
    let needsOverview = false
    const limit = 5
    const scopeKey = () => JSON.stringify([...selected])
    const resetResults = () => {
      result.hidden = true
      hits.replaceChildren()
      resultLabel = ''
      feedback('')
    }
    btn('dismiss').onclick = () => {
      resetResults()
      search.focus()
      scheduleOverview()
    }
    function showRecent() {
      const bar = el('.recent')
      bar.replaceChildren(text(document.createElement('span'), 'Recent'))
      bar.hidden = !recent.length
      for (const r of recent.slice(0, 4)) {
        const b = button(
          r.label,
          () => {
            const ok = r.graphs.every((g) => names.includes(g))
            if (!ok) {
              feedback('A graph for this result has moved. Search for the title again.')
              return
            }
            selected.clear()
            for (const g of r.graphs) selected.add(g)
            refreshSelection()
            open(r.id)
          },
          'soft',
        )
        b.title = r.id
        bar.append(b)
      }
    }
    function remember(graphs: string[]) {
      return (id: string, label: string) => {
        const at = recent.findIndex((r) => r.id === id)
        if (at >= 0) recent.splice(at, 1)
        recent.unshift({ id, label, graphs })
        recent.length = Math.min(6, recent.length)
      }
    }
    function load(graphs: string[], focus?: string, initial?: ViewOptions['initial']) {
      if (!graphs.length) return
      chosen = [...selected]
      run('Reading statements…', async (s) => {
        const data = await loadLayers(query, graphs, s, (n) =>
          feedback('Read ' + n.toLocaleString() + ' statements…'),
        )
        s.throwIfAborted()
        display(data, { focus, initial, results: restore, record: remember(graphs) })
      })
    }
    function open(id: string, graphs = [...selected], reopen?: () => void) {
      if (!graphs.length) return
      chosen = [...selected]
      run('Reading nearby resources…', async (s) => {
        const key = JSON.stringify([graphs, id])
        const data = previews.get(key) ?? (await neighborhood(query, graphs, id, s))
        s.throwIfAborted()
        if (previews.size >= 4) previews.delete(previews.keys().next().value!)
        previews.set(key, data)
        display(data, {
          focus: id,
          record: remember(graphs),
          results: reopen
            ? () => {
                restore()
                reopen()
              }
            : restore,
          more: () => {
            restore()
            load(graphs, id)
          },
        })
      })
    }
    function showHits(heading: string, items: Map<string, string>, message: string, q = '') {
      text(el('#result h2'), heading)
      result.hidden = false
      hits.replaceChildren()
      resultLabel = message
      feedback(message)
      btn('fullText').hidden = !q
      if (q) btn('fullText').onclick = () => lookup(q, true)
      for (const [id, label] of items) {
        const row = button('', () => open(id), 'hit')
        const pos = Math.max(0, label.toLowerCase().indexOf(search.value.toLowerCase()) - 48)
        const summary = (pos ? '…' : '') + label.slice(pos, pos + 162) + (label.length > pos + 162 ? '…' : '')
        row.append(text(document.createElement('strong'), summary), text(document.createElement('small'), id))
        hits.append(row)
      }
      panel.scrollTop = 0
    }
    function lookup(phrase: string, allText = false) {
      if (!phrase) {
        feedback('Enter a name, identifier or phrase.')
        search.focus()
        return
      }
      const graphs = [...selected]
      if (!graphs.length) return
      chosen = graphs
      const iri = /^<([a-z][a-z0-9+.-]*:[^\s<>]+)>$/i.exec(phrase)
      if (iri && !allText) {
        open(iri[1])
        return
      }
      run(allText ? 'Searching all text and identifiers…' : 'Looking for names and titles…', async (s) => {
        const head = allText ? null : await query(titleQuery(graphs, phrase), 40)
        s.throwIfAborted()
        const named = !!head?.results.bindings.length
        if (!named) feedback('Searching all text and identifiers…')
        const result = named && head ? head : await query(searchQuery(graphs, phrase), 40)
        s.throwIfAborted()
        const items = new Map<string, string>()
        for (const { s: subject, o } of result.results.bindings) {
          if (subject?.type !== 'uri' || items.has(subject.value)) continue
          items.set(subject.value, o?.type === 'literal' ? o.value : subject.value)
        }
        showHits(
          named ? 'Names and titles' : 'Text and identifiers',
          items,
          items.size
            ? items.size +
                ' distinct ' +
                (items.size === 1 ? 'subject' : 'subjects') +
                ' from up to 40 matches. Open one to inspect its links.'
            : 'No matching named subjects. Try fewer words or choose more graphs.',
          named ? phrase : '',
        )
      })
    }
    function members(bucket: Bucket, facet: Facet) {
      const graphs = [...selected]
      run('Finding resources…', async (s) => {
        const ids = (await query(membersQuery(graphs, facet, bucket.iri), 24)).results.bindings.map(
          (r) => r.s.value,
        )
        s.throwIfAborted()
        const items = new Map(ids.map((id) => [id, readable(id)]))
        if (ids.length) {
          const rows = (await query(describeQuery(graphs, ids), 900)).results.bindings
          s.throwIfAborted()
          const priorities = [
            'prefLabel',
            'label',
            'name',
            'title',
            'identifier',
            'value',
            'description',
            'abstract',
          ]
          const seen = new Map<string, number>()
          for (const r of rows) {
            if (r.o.type !== 'literal' || !r.o.value.trim()) continue
            const rank = priorities.indexOf(clean(r.p.value))
            if (rank < 0 || rank >= (seen.get(r.s.value) ?? Infinity)) continue
            seen.set(r.s.value, rank)
            items.set(r.s.value, r.o.value)
          }
        }
        showHits(
          bucket.name,
          items,
          items.size ? 'Up to 24 named subjects · ' + bucket.iri : 'No named subjects remain for this selection.',
        )
      })
    }
    const directories = el('#directories')
    function drawDirectories(rows: Bucket[]) {
      directories.replaceChildren()
      const found = sections(rows.map((row) => row.iri))
      // Use the summary already requested. Graphs with sparse statements
      // still get the full check under Browse connections.
      const claims =
        rows.some((row) => row.iri === rdf + 'Statement') ||
        overview
          .get('links' + scopeKey())
          ?.some((row) => ['reifies', 'subject', 'predicate', 'object'].some((v) => row.iri === rdf + v))
      directories.hidden = !found.length && !claims
      if (directories.hidden) return
      directories.append(text(document.createElement('span'), 'Browse records'))
      if (claims)
        directories.append(button('Reported claims', () => load([...selected], undefined, 'reports'), 'soft'))
      for (const section of found) {
        const control = button(
          section.name,
          () => {
            const scope = [...selected]
            run('Reading ' + section.name.toLowerCase() + '…', async (s) => {
              const data = await readDirectory(query, scope, section.types)
              s.throwIfAborted()
              feedback('')
              showDirectory(app, section, data, (id, reopen) => open(id, scope, reopen))
            })
          },
          'soft',
        )
        control.title = section.types.join('\n')
        directories.append(control)
      }
    }
    // Counts are opt-in. Opening the Graphs tab itself uses only the
    // catalogue. Keep one completed selection in this mounted picker.
    let counted: { key: string; rows: Bucket[] } | undefined
    const graphRows = (graphs: string[]) => {
      const names = new Map<string, number>()
      for (const iri of graphs) {
        const name = layerName(iri)
        names.set(name, (names.get(name) ?? 0) + 1)
      }
      const label = (iri: string) => {
        const short = layerName(iri)
        return names.get(short) === 1 ? short : iri
      }
      return graphs.map((iri) => ({ iri, name: label(iri) }))
    }
    btn('countGraphs').onclick = () => {
      if (!selected.size || kind !== 'graphs') return
      const key = scopeKey()
      const graphs = [...selected]
      const token = ++serial
      run('Counting statements in the selected graphs…', async (s) => {
        const counts = await countGraphs(query, graphs, s)
        s.throwIfAborted()
        if (token !== serial || scopeKey() !== key || kind !== 'graphs') {
          feedback('Selection changed. Count again to see current totals.')
          return
        }
        const ordered = graphRows(counts.map(({ iri }) => iri))
        counted = { key, rows: ordered.map((row, i) => ({ ...row, count: counts[i].count })) }
        page = 0
        drawBuckets(counted.rows)
        feedback('')
      })
    }
    btn('defaultGraph').onclick = () => {
      chosen = [...selected]
      run('Reading the default graph…', async (s) => {
        const data = await loadLayers(query, 'default', s, (n) =>
          feedback('Read ' + n.toLocaleString() + ' statements…'))
        s.throwIfAborted()
        if (!data.rows.length) {
          feedback('The default graph has no statements. Named graphs are separate.')
          return
        }
        display(data, { results: restore, initial: 'table' })
      })
    }
    function drawBuckets(rows: Bucket[]) {
      if (kind === 'types' || kind === 'links') drawDirectories(overview.get('types' + scopeKey()) ?? [])
      buckets.replaceChildren()
      const last = Math.max(0, Math.ceil(rows.length / limit) - 1)
      page = Math.max(0, Math.min(last, page))
      btn('prevBucket').hidden = btn('nextBucket').hidden = last === 0
      btn('prevBucket').disabled = page === 0
      btn('nextBucket').disabled = page === last
      btn('prevBucket').onclick = () => {
        page--
        drawBuckets(rows)
      }
      btn('nextBucket').onclick = () => {
        page++
        drawBuckets(rows)
      }
      const max = rows[0]?.count || 1
      const activeKind = kind
      el('#graphCounts').hidden = kind !== 'graphs' || !rows.length
      if (kind === 'graphs') {
        const counted = rows[0]?.count != null
        text(btn('countGraphs'), counted ? 'Recount' : 'Count statements')
        const total = counted ? rows.reduce((n, row) => n + BigInt(row.count ?? 0), BigInt(0)) : BigInt(0)
        text(el('#graphCounts .caption'), counted
          ? total.toLocaleString() + (total === BigInt(1) ? ' statement' : ' statements') + ' in selection'
          : 'Across the selected graphs')
      }
      for (const item of rows.slice(page * limit, page * limit + limit)) {
        const b = button(
          '',
          () => (activeKind === 'graphs' ? load([item.iri]) : members(item, activeKind)),
          'bucket',
        )
        b.title = item.iri
        const label = text(document.createElement('span'), item.name)
        b.append(label)
        if (item.count != null) {
          const meter = document.createElement('span')
          meter.className = 'bar'
          const fill = document.createElement('i')
          fill.style.width = (item.count === 0 ? 0 : Math.max(1, (item.count / max) * 100)) + '%'
          meter.append(fill)
          b.append(meter, text(document.createElement('b'), item.count.toLocaleString()))
        }
        b.insertAdjacentHTML('beforeend', icon('arrow'))
        buckets.append(b)
      }
      if (!rows.length) {
        const p = text(
          document.createElement('p'),
          !selected.size
            ? 'Choose at least one graph.'
            : activeKind === 'types'
              ? 'No named subjects with types found. Try relationships or inspect the statements directly.'
              : 'No links between resources found in this selection.',
        )
        buckets.append(p)
        if (selected.size)
          buckets.append(button('Browse statements', () => load([...selected], undefined, 'table')))
      }
      text(
        el('.inventory-foot .caption'),
        activeKind === 'graphs'
          ? 'Open a single selected graph.'
          : 'Distinct subjects · up to 25,000 statements sampled',
      )
    }
    // One summary per visited selection, never while the picker is open,
    // a user-initiated read is running, or the home screen has gone away.
    const idle = () =>
      !signal.aborted &&
      panel.isConnected &&
      !current &&
      !scopes.open &&
      result.hidden &&
      !app.querySelector('dialog[open]')
    scheduleOverview = () => {
      window.clearTimeout(timer)
      if (needsOverview && idle()) {
        timer = window.setTimeout(() => {
          if (idle()) void refreshBuckets()
        }, 240)
      }
    }
    app.addEventListener('close', () => scheduleOverview(), { capture: true, signal })
    scopes.ontoggle = () => {
      if (scopes.open && !el('.layers').childElementCount) redraw()
      scheduleOverview()
    }
    async function refreshBuckets() {
      needsOverview = false
      const token = ++serial
      const graphs = [...selected]
      if (kind === 'graphs' || !graphs.length) {
        drawBuckets(counted?.key === scopeKey() ? counted.rows : graphRows(graphs))
        return
      }
      el('#graphCounts').hidden = true
      const key = kind + scopeKey()
      const cached = overview.get(key)
      if (cached) {
        drawBuckets(cached)
        return
      }
      text(buckets, 'Reading a sample…')
      btn('prevBucket').hidden = btn('nextBucket').hidden = true
      try {
        const page = await query(overviewQuery(graphs, kind), 60)
        if (signal.aborted || serial !== token) return
        const rows = page.results.bindings
          .filter((r) => r.item?.type === 'uri' && r.n)
          .map((r) => ({ iri: r.item.value, name: readable(r.item.value), count: Number(r.n.value) }))
        if (overview.size >= 8) overview.delete(overview.keys().next().value!)
        overview.set(key, rows)
        drawBuckets(rows)
      } catch {
        if (signal.aborted || serial !== token) return
        text(buckets, 'The summary is unavailable. You can still search and browse.')
        buckets.append(button('Retry summary', () => void refreshBuckets()))
      }
    }
    for (const b of panel.querySelectorAll<HTMLButtonElement>('[data-kind]')) {
      b.onclick = () => {
        for (const other of panel.querySelectorAll('[data-kind]'))
          other.setAttribute('aria-pressed', String(other === b))
        kind = b.dataset.kind as Kind
        page = 0
        window.clearTimeout(timer)
        void refreshBuckets()
      }
    }
    function refreshSelection() {
      resetResults()
      drawDirectories(overview.get('types' + scopeKey()) ?? [])
      page = 0
      serial++
      const graphs = [...selected]
      btn('find').disabled = btn('trace').disabled = btn('browse').disabled = !graphs.length
      btn('compare').disabled = graphs.length < 2
      el('#graphCounts').hidden = true
      el('#pickPair').hidden = true
      btn('compare').setAttribute('aria-expanded', 'false')
      text(el('summary'), 'Choose graphs · ' + graphs.length + ' of ' + names.length + ' selected')
      for (const node of panel.querySelectorAll<HTMLInputElement>('.layers input'))
        node.checked = selected.has(node.value)
      window.clearTimeout(timer)
      if (!names.length) {
        feedback(
          cache?.blank
            ? 'Open the graphs with blank node names together. Their labels only identify them within one result.'
            : 'No named graphs yet. Open Choose graphs to inspect the default graph.',
        )
        drawBuckets([])
      } else {
        text(buckets, scopes.open ? 'Close the graph list to refresh the summary.' : 'Reading a sample…')
        needsOverview = true
        scheduleOverview()
      }
    }
    function redraw(limit = 120) {
      const list = el('.layers')
      const keyword = filter.value.trim().toLowerCase()
      const frag = document.createDocumentFragment()
      const matches = keyword ? names.filter((name) => name.toLowerCase().includes(keyword)) : names
      for (const iri of matches.slice(0, limit)) {
        const label = document.createElement('label')
        const check = document.createElement('input')
        check.type = 'checkbox'
        check.value = iri
        check.checked = selected.has(iri)
        check.onchange = () => {
          if (check.checked) selected.add(iri)
          else selected.delete(iri)
          refreshSelection()
        }
        label.append(check, text(document.createElement('span'), iri))
        if (isProjection(iri))
          label.append(text(document.createElement('small'), pageGraph(iri) ? 'Page' : 'System'))
        frag.append(label)
      }
      if (!matches.length) frag.append(text(document.createElement('p'), 'No matching graph names.'))
      if (matches.length > limit) {
        const more = button('Show more graphs · ' + limit + ' of ' + matches.length, () => {
          redraw(limit + 120)
          const next = list.querySelectorAll<HTMLInputElement>('input')[limit]
          next?.focus()
        })
        frag.append(more)
      }
      list.replaceChildren(frag)
    }
    function select(test: (g: string) => boolean) {
      selected.clear()
      for (const iri of names) if (test(iri)) selected.add(iri)
      refreshSelection()
    }
    filter.oninput = () => redraw()
    btn('all').onclick = () => select(() => true)
    btn('none').onclick = () => select(() => false)
    btn('preferred').onclick = () => select(preferred)
    btn('trace').onclick = () => load([...selected], undefined, 'routes')
    btn('browse').onclick = () => load([...selected])
    btn('compare').onclick = () => {
      const pair = el('#pickPair')
      pair.hidden = !pair.hidden
      btn('compare').setAttribute('aria-expanded', String(!pair.hidden))
      if (pair.hidden) return
      const a = el<HTMLSelectElement>('#from'),
        b = el<HTMLSelectElement>('#to')
      const graphs = [...selected]
      const data = graphs.filter((g) => !isProjection(g))
      const labels = new Map<string, number>()
      for (const graph of graphs) {
        const name = layerName(graph)
        labels.set(name, (labels.get(name) ?? 0) + 1)
      }
      for (const field of [a, b]) {
        field.replaceChildren()
        for (const value of graphs) {
          const name = layerName(value)
          const opt = new Option(labels.get(name) === 1 ? name : value, value)
          opt.title = value
          field.add(opt)
        }
      }
      a.value = data[0] ?? graphs[0]
      b.value = data[1] ?? graphs.find((g) => g !== a.value)!
      btn('compareNow').onclick = () => {
        if (a.value === b.value) {
          feedback('Choose two different graphs.')
          return
        }
        load([a.value, b.value], undefined, 'compare')
      }
    }
    btn('find').onclick = () => lookup(search.value.trim())
    search.oninput = () => {
      resetResults()
      scheduleOverview()
    }
    search.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing && !btn('find').disabled) btn('find').click()
    }
    panel.onkeydown = (e) => {
      if (e.key === '/' && !['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        e.preventDefault()
        search.focus()
      }
      if (e.key === 'Escape') {
        resetResults()
        scopes.open = false
        scheduleOverview()
      }
    }
    btn('retry').onclick = () => picker(customize)
    signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true })
    text(status, 'Reading the graph catalogue…')
    btn('trace').disabled = btn('browse').disabled = btn('compare').disabled = true
    scopes.open = customize
    btn('fresh').onclick = () => {
      chosen = [...selected]
      invalidate()
      picker(scopes.open)
    }
    if (customize || (cache && cache.expires <= Date.now())) invalidate()
    const pending = cache ? Promise.resolve(cache) : catalog(query, signal)
    void pending
      .then(({ names: list, blank }) => {
        if (signal.aborted) return
        cache ??= { names: list, blank, expires: Date.now() + 45000 }
        if (blank) {
          const button = btn('blankGraphs')
          button.hidden = false
          text(button, 'Open graphs with blank node names · ' + blank.toLocaleString())
          button.onclick = () => {
            chosen = [...selected]
            run('Reading graphs with blank node names…', async (s) => {
              const data = await loadLayers(query, 'blank', s, (n) =>
                feedback('Read ' + n.toLocaleString() + ' statements…'),
              )
              s.throwIfAborted()
              if (!data.rows.length) {
                feedback('No statements were found in graphs with blank node names.')
                return
              }
              display(data, { results: restore })
            })
          }
        }
        btn('fresh').disabled = false
        names = list
        const workspace = names.find((g) => g.endsWith(':projection:workspace'))
        const pages = names.filter(pageGraph)
        if (workspace && pages.length) {
          const documents = btn('documents')
          documents.hidden = btn('docLayers').hidden = false
          text(documents.querySelector('span')!, 'Garden documents · ' + pages.length.toLocaleString())
          btn('docLayers').onclick = () => select((g) => g === workspace || pageGraph(g))
          documents.onclick = () =>
            documentBrowser(app, query, workspace, {
              initial: search.value.trim(),
              href: session.documentHref,
              inspect(iri, layer, reopen) {
                const graphs = [
                  ...new Set([
                    workspace,
                    ...(names.includes(layer) ? [layer] : []),
                    ...[...selected].filter((g) => !pageGraph(g)),
                  ]),
                ]
                open(iri, graphs, reopen)
              },
            })
        }
        const currentNames = new Set(names)
        const initial = chosen?.filter((g) => currentNames.has(g)) ?? names.filter(preferred)
        if (!chosen && !initial.length && names.length)
          initial.push(names.find((g) => g.endsWith(':projection:workspace')) ?? names[0])
        for (const g of initial) selected.add(g)
        if (scopes.open) redraw()
        else el('.layers').replaceChildren()
        refreshSelection()
        showRecent()
      })
      .catch((e) => {
        if (signal.aborted) return
        feedback(e instanceof Error ? e.message : 'Could not read the catalogue.')
        btn('retry').hidden = false
      })
  }
  if (session.snapshot && !read) display(session.snapshot.data, { localTitle: session.snapshot.name })
  else if (session.example === 'hamlet') example()
  else if (session.example === 'darwin') dates()
  else if (session.example === 'claims') claims()
  else if (session.example === 'nietzsche') titles()
  else if (session.example === 'letters') network(session.mentions)
  else {
    picker(false, session.example === 'odyssey')
    if (session.example === 'passages') passages()
  }
  return () => {
    alive = false
    untrack()
    themeObserver.disconnect()
    prefers?.removeEventListener('change', syncTheme)
    home?.abort()
    close?.()
    shell.replaceChildren()
  }
}
