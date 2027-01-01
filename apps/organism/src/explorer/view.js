import { sign } from './sign.ts'
import { startWorker } from './start-worker.ts'
import { nt as lexical } from './rdf-terms.ts'
import { assertionQuery, citations, indexClaims, rdf } from './claims.ts'
import { compareSources } from './value-sources.ts'
import { claimPanel } from './claim-panel.ts'
import { sections, showDirectory } from './directory.ts'
import { labelFields } from './source.ts'
import { serializeSelection } from './loaded-selection.ts'
import { recordQuery } from './query-record.ts'
import { shortest } from './routes.ts'
import { routeOptions, routePanel } from './route-panel.ts'
import { linkedTexts, excerpt } from './passages.ts'
import { grouped, relationship, trace, sharedLinks, compareGraphs, changedValues } from './research.ts'
import { isProjection } from './source.ts'
import { initialShelf, library } from './library.ts'
import { originsNote } from './files.ts'
import { accept, checkForms, readFiles } from './inputs.ts'
import { citation, sourceURL } from './collection.ts'
import { odyssey, odysseyFile } from './odyssey.ts'
import { RecentAnswers, sourceQuery } from './answer-pages.ts'
import { notebookChanged, openNotebook, saveFile, readNotebook, mergeFindings } from './notebook.ts'
let cytoscape

// This view owns its DOM, renderer and listeners only for the lifetime of the route.
export function showWorkspace(app, data, options) {
  let dispose
  const book = options.book
  const $ = (id) => app.querySelector('#' + id)
  function boot(dataset, localTitle) {
    const { terms: T, rows: R, graphs: G, collection, study, comparison, correspondence } = dataset
    const partial =
      dataset.partial ||
      (collection?.citationOnly
        ? 'Edition details, language and credits appear in citations only. Open fewer sources to include them in the RDF graph.'
        : '')
    const local = localTitle != null
    const client = local ? undefined : options.client
    const opened = new Date().toISOString()
    const canQueryHere = !local && R.length > 0
    let inTab = local, otherDraft
    let forms = local ? dataset.indexForms : null
    let checking = null, formError = ''
    const affected = []
    let formCount
    function indexChanges() {
      affected.length = 0
      if (forms?.size) {
        for (let j = 0; j < R.length; j++) if (forms.has(R[j][2])) affected.push(j)
      }
      formCount = affected.length.toLocaleString() + (affected.length === 1 ? ' statement' : ' statements')
    }
    indexChanges()
    const canAdd =
      local &&
      !dataset.claimStudy &&
      !comparison &&
      !dataset.partial &&
      !study &&
      !correspondence &&
      !collection?.example
    app.innerHTML = `
<header>
<button data-act="home" class="plain homeBtn" title="Explorer home">${sign('home')} Home</button><button data-act="choose" class="plain">Graphs</button><button data-act="back" class="plain">${sign('arrow-left')} Back</button><button data-act="forward" class="plain" aria-label="Forward">${sign('arrow-right')}</button><div class="project" role="status" aria-label="Current data"></div><div class="spacer"></div>
<button id="notebook" data-act="notebook" class="plain">Notebook</button><button data-act="openRdf" class="plain" title="CSL JSON, CSV, TSV or local RDF">Open file</button><button data-act="loadBoard" class="plain" title="Restore a canvas after reopening the same data">Open view</button><button data-act="saveBoard" class="plain" title="Save the canvas layout and selection. Use Notebook for evidence.">Save view ${sign('download')}</button><button id="about">About</button><button id="moreTools" class="plain" data-act="tools">More</button>
<input hidden type="file" id="second"><input hidden multiple type="file" id="file" accept="${accept}">
<input hidden type="file" id="board" accept=".json">
</header>
<div class="partial" role="status" hidden></div><div class="tools" role="region" aria-label="Search and views">
<button id="toggle" aria-label="Open index">☰</button>
<div class="search">${sign('search')}
<input id="search" type="search" aria-label="Search the selected graphs" placeholder="Search text or IRI" autocomplete="off" spellcheck="false"><kbd>/</kbd></div>
<nav id="nav" aria-label="Views"></nav>
<div class="spacer"></div><div id="scope"></div>
</div>
<div id="layout">
<aside id="index" aria-label="Index"></aside>
<main id="main" tabindex="-1"></main>
<aside id="rail" aria-label="Connections"></aside>
</div>
<dialog id="dialog"></dialog>
<div id="toast" role="status"></div>
`
    if (local) app.querySelector('[data-act=choose]').hidden = true
    if (book.length) $('notebook').textContent = 'Notebook (' + book.length + ')'
    const P = {
      title: local
        ? (collection?.example || study || correspondence
            ? 'Example · '
            : comparison
              ? 'Two files · '
              : collection?.pasted
                ? 'Local · '
                : 'Local file · ') + localTitle
        : options.title + ' · Read only',
    }
    if (!local && options.more) {
      $('search').placeholder = 'Search neighborhood'
      $('search').setAttribute('aria-label', 'Search loaded neighborhood')
    }
    const notice = app.querySelector('.partial')
    if (partial) {
      notice.hidden = false
      notice.textContent = partial
      if (!local && options.more) {
        const more = document.createElement('button')
        more.className = 'link'
        more.textContent = 'Load selected graphs →'
        more.onclick = options.more
        notice.append(' ', more)
      }
    }
    const visits = []
    const ahead = []
    const backButton = app.querySelector('[data-act=back]')
    const forwardButton = app.querySelector('[data-act=forward]')
    const history = {
      replaceState(s) {
        visits[visits.length - 1] = s
      },
      pushState(s) {
        ahead.length = 0
        visits.push(s)
      },
    }
    const listeners = new AbortController()
    const listen = (name, fn) => {
      app.addEventListener(name, fn)
      listeners.signal.addEventListener('abort', () => app.removeEventListener(name, fn), { once: true })
    }
    const stamp = Date.now()
    app.querySelector('.project').textContent = P.title
    const graphTerm = (g) => (!G[g][1] ? '' : G[g][1].startsWith('_:') ? G[g][1] : '<' + G[g][1] + '>')

    const h = (s) =>
      String(s ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      )
    const num = (n) => n.toLocaleString('en-US')
    const cut = (x, n) => (x.length <= n ? x : x.slice(0, n).trim() + '…')
    const fold = (s) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    const v = (i) => T[i][1],
      lit = (i) => T[i][0] === 'l' || T[i][0] === 't'
    const idByIRI = new Map()
    for (let i = 0; i < T.length; i++) if (T[i][0] === 'i') idByIRI.set(T[i][1], i)
    const ns = {
      rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
      rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
      oa: 'http://www.w3.org/ns/oa#',
      prov: 'http://www.w3.org/ns/prov#',
      dct: 'http://purl.org/dc/terms/',
      schema: 'https://schema.org/',
      bibo: 'http://purl.org/ontology/bibo/',
      foaf: 'http://xmlns.com/foaf/0.1/',
      cito: 'http://purl.org/spar/cito/',
      crm: 'http://www.cidoc-crm.org/cidoc-crm/',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      owl: 'http://www.w3.org/2002/07/owl#',
      skos: 'http://www.w3.org/2004/02/skos/core#',
      z: 'http://www.zotero.org/namespaces/export#',
    }
    const prefixes = Object.entries(ns)
    function short(s) {
      for (const [k, b] of prefixes) if (s.startsWith(b)) return k + ':' + s.slice(b.length)
      return s
    }
    const compact = T.map((t) => (t[0] === 'i' ? short(t[1]) : t[1]))
    const key = (i) => compact[i]
    const locals = []
    const localName = (i) => (locals[i] ??= key(i).split(/[#:/]/).filter(Boolean).pop() || v(i))
    const readable = (i) =>
      localName(i)
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[-_]+/g, ' ')
    const rdfType = idByIRI.get(ns.rdf + 'type')
    const hasReports =
      ['subject', 'predicate', 'object', 'Statement', 'reifies'].some((name) => idByIRI.has(rdf + name)) ||
      T.some((term) => term[0] === 't')
    let reports
    const nt = (i) => lexical(T[i])
    const nq = ([s, p, o, g]) => [nt(s), nt(p), nt(o), graphTerm(g) + ' .'].join(' ')
    const btn = (act, id, text, cls = '', title = '', pressed) =>
      '<button data-act="' +
      act +
      '" data-id="' +
      id +
      '" class="' +
      cls +
      '" title="' +
      h(title) +
      '"' +
      (pressed == null ? '' : ' aria-pressed="' + (pressed ? 'true' : 'false') + '"') +
      '>' +
      text +
      '</button>'
    const empty = (text) => '<p class="empty">' + h(text) + '</p>'
    const meta = (text) => '<div class="meta">' + h(text) + '</div>'
    const groups = (arr, f) => {
      const m = new Map()
      for (const x of arr) {
        const k = f(x)
        if (!m.has(k)) m.set(k, [])
        m.get(k).push(x)
      }
      return m
    }
    const names = [
      'skos:prefLabel',
      'rdfs:label',
      'foaf:name',
      'schema:name',
      'dct:title',
      'dct:bibliographicCitation',
      'dct:identifier',
    ]
    const all = R.map((_, i) => i)
    const outgoing = groups(all, (i) => R[i][0]),
      incoming = groups(all, (i) => R[i][2]),
      asProp = groups(all, (i) => R[i][1])
    const list = (m, s) => m.get(s) || []
    function computeLabel(i) {
      if (lit(i)) return v(i)
      const page = list(outgoing, i).find(
        (j) =>
          ['page', 'pageStart', 'pageNumber', 'pagination', 'pageLabel', 'sequenceIdentifier'].includes(
            localName(R[j][1]),
          ) && lit(R[j][2]),
      )
      if (
        page != null &&
        list(outgoing, i).some((j) => R[j][1] === rdfType && ['Page', 'ImageObject'].includes(localName(R[j][2])))
      )
        return 'Page ' + v(R[page][2])

      let rank = names.length,
        label
      for (const j of list(outgoing, i)) {
        const [, p, o] = R[j],
          r =
            names.indexOf(key(p)) >= 0
              ? names.indexOf(key(p))
              : ['name', 'label', 'title', 'siglum'].includes(localName(p))
                ? 7
                : -1
        if (lit(o) && r >= 0 && r < rank) {
          rank = r
          label = v(o)
        }
      }
      if (label) return label
      const value = list(outgoing, i)
        .map((j) => R[j])
        .find(([, p, o]) => lit(o) && ['rdf:value', 'dct:description', 'oa:hasBody'].includes(key(p)))
      if (value) return cut(v(value[2]), 100)
      if (key(i) !== v(i)) return key(i)
      if (v(i).startsWith('urn:')) return v(i).split(':').slice(-2).join(' · ')
      return v(i)
    }
    const labels = [],
      valuesFolded = [],
      labelsFolded = [],
      text = []
    const label = (i) => (labels[i] ??= computeLabel(i))
    const valueFolded = (i) => (valuesFolded[i] ??= fold(v(i)))
    const labelFolded = (i) => (labelsFolded[i] ??= fold(label(i)))
    const go = (i, display, cls = 'link') => btn('go', i, h(display ?? cut(label(i), 98)), cls, v(i))
    const unique = (a) => Array.from(new Set(a))
    const count = (n) => '<span class="num">' + num(n) + '</span>'
    const tag = (s, cls = '') => '<span class="tag ' + cls + '">' + h(s) + '</span>'
    const mark = (g) => '<i class="dot d' + g + '"></i>'
    const graph = (g) => btn('graph', g, mark(g) + h(G[g][0]), 'stamp', G[g][1])
    const panel = claimPanel(
      { ...dataset, partial },
      {
        h,
        label,
        short,
        cut,
        go,
        graph,
        btn,
        paged,
        triple,
        idByIRI,
        fold,
      },
    )
    const attrs = (i) =>
      T[i][0] === 't'
        ? 'Triple term'
        : lit(i)
          ? T[i][2]
            ? '@' + T[i][2]
            : T[i][3]
              ? short(T[i][3])
              : 'xsd:string'
          : T[i][0] === 'b'
            ? 'Blank node'
            : 'IRI'
    const focus = local ? undefined : idByIRI.get(options.focus)
    const collectionView = collection ? library(collection) : null
    const records = collection?.records || []
    const recordIndex = new Map(records.map((r, k) => [r.subject, k]))
    let state = {
      stamp,
      journey: {
        start: correspondence?.start ?? null,
        end: correspondence?.end ?? null,
        via: correspondence && !options.includeMentions ? 'mail' : 'any',
        forward: false,
      },
      view: dataset.claimStudy
        ? 'reports'
        : correspondence
          ? 'routes'
          : collection
            ? 'sources'
            : focus != null
              ? 'resource'
              : study || comparison
                ? 'compare'
                : ((!local || partial) && options.initial) || (R.length ? 'explore' : 'query'),
      shelf: initialShelf(collection),
      subject: focus ?? null,
      scope: -1,
      tab: study || comparison ? 'values' : 'all',
      q: '',
      filter: null,
      page: 0,
      pin: null,
    }
    let active, byS, byO, byP, byT, untyped, onlyO, items, termSet, draft, loadedScope, job, runTimer, toastTimer
    const inScope = (j) => state.scope === -1 || R[j][3] === state.scope
    const out = (i) => list(byS, i),
      inc = (i) => list(byO, i)
    const types = (i) =>
      unique(
        out(i)
          .filter((j) => R[j][1] === rdfType)
          .map((j) => R[j][2]),
      )
    const first = (i, p) => {
      const j = out(i).find((j) => key(R[j][1]) === p)
      return j == null ? null : R[j][2]
    }
    function index() {
      if (loadedScope === state.scope) return
      loadedScope = state.scope
      const combined = state.scope === -1
      active = combined ? all : all.filter(inScope)
      reports = hasReports ? indexClaims(dataset, active) : undefined
      byS = combined ? outgoing : groups(active, (i) => R[i][0])
      byO = combined ? incoming : groups(active, (i) => R[i][2])
      byP = combined ? asProp : groups(active, (i) => R[i][1])
      byT = groups(list(byP, rdfType), (i) => R[i][2])
      const typed = new Set(list(byP, rdfType).map((j) => R[j][0]))
      untyped = [...byS.keys()].filter((i) => !typed.has(i))
      onlyO = [...byO.keys()].filter((i) => !lit(i) && !byS.has(i))
      items = [...byS.keys(), ...onlyO]
      termSet = new Set([...items, ...byP.keys()])
    }
    const scopeTitle = () => (state.scope < 0 ? 'Loaded graphs' : G[state.scope][0])
    const navNames = !R.length
      ? { query: 'SPARQL' }
      : {
          ...(collection ? { sources: 'Sources' } : {}),
          explore: 'Explore',
          canvas: 'Canvas',
          table: 'Statements',
          ...(!collection || G.length > 1 ? { compare: 'Compare' } : {}),
          query: 'SPARQL',
        }
    const trail = new Set()
    function sidebar(onShelf) {
      backButton.disabled = visits.length <= 1 && !local && !options.results
      forwardButton.disabled = !ahead.length
      if (state.subject != null && state.view === 'resource') {
        trail.delete(state.subject)
        trail.add(state.subject)
        if (!local && T[state.subject][0] === 'i')
          options.record?.(v(state.subject), cut(label(state.subject), 92))
      }
      const sum = (act, i, title, n, sel, icon = '') =>
        btn(
          act,
          i,
          icon + '<span>' + h(title) + '</span>' + count(n),
          sel ? 'line active' : 'line',
          act === 'scope' && i >= 0 ? G[i][1] : title,
        )
      $('scope').innerHTML =
        mark(state.scope) + h(scopeTitle()) + ' &nbsp; / &nbsp; ' + num(active.length) + ' statements'
      $('nav').innerHTML = Object.entries(navNames)
        .map(([id, title]) =>
          btn(
            'view',
            id,
            title,
            ([
              'catalog',
              'resource',
              'connections',
              'sideBySide',
              'compareTexts',
              'routes',
              'reports',
              'report',
              'valueSources',
            ].includes(state.view)
              ? 'explore'
              : state.view) === id
              ? 'chosen'
              : '',
          ),
        )
        .join('')
      if (onShelf) return
      $('index').innerHTML =
        (trail.size
          ? meta('Recent resources') +
            [...trail]
              .reverse()
              .slice(0, 6)
              .map((i) =>
                btn(
                  'go',
                  i,
                  '<span>' + h(label(i)) + '</span>',
                  i === state.subject && state.view === 'resource' ? 'line active' : 'line',
                  v(i),
                ),
              )
              .join('') +
            '<hr>'
          : '') +
        meta('Named graphs') +
        sum('scope', -1, 'Loaded graphs', R.length, state.scope === -1, '<i class="dot d-1"></i>') +
        G.map(([name, , n], i) => sum('scope', i, name, n, state.scope === i, mark(i))).join('') +
        '<hr>' +
        meta('Browse') +
        [
          ['subjects', 'Subjects', byS.size],
          ['classes', 'Classes', byT.size],
          ['properties', 'Predicates', byP.size],
          ['untyped', 'Without a type', untyped.length],
          ['objects', 'Referenced only', onlyO.length],
        ]
          .map(([id, name, n]) => sum('browse', id, name, n, state.filter?.[0] === id && state.view === 'catalog'))
          .join('') +
        '<hr><p class="asideNote">Read only<br>' +
        G.length +
        ' graphs loaded<br>' +
        btn('help', 0, 'Scope and exclusions', 'link') +
        '</p>'
    }
    function show(msg) {
      $('toast').textContent = msg
      $('toast').classList.add('on')
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2400)
    }
    function modal(title, html) {
      $('dialog').innerHTML =
        '<div class="row"><h2>' +
        h(title) +
        '</h2><span class="spacer"></span>' +
        btn('close', 0, 'Close ' + sign('x'), 'plain') +
        '</div>' +
        html
      if (!$('dialog').open) $('dialog').showModal()
    }
    function about() {
      modal(
        'Explorer · preview',
        empty(
          local
            ? 'The SPARQL console runs in this tab. Use Home to open other files. Only findings you explicitly save to Garden can be shared from here.'
            : 'The canvas, index and comparisons use a read-only snapshot of the selected named graphs. Choose Graphs to refresh. In SPARQL, choose the live workspace or run on the loaded statements in this tab.',
        ) +
          empty(
            'Select a node to inspect its links. Shift-select a second node to trace up to five steps in either direction. Labels can come from other loaded graphs. Counts describe the current selection. Saved views contain identifiers and positions. They confer no access.',
          ) +
          G.map(
            ([name, iri, n], g) =>
              '<p>' + mark(g) + h(name) + ' · ' + num(n) + '<br><code>' + h(iri) + '</code></p>',
          ).join(''),
      )
    }
    function inspect(j) {
      const [s, p, o, g] = R[j]
      modal(
        'Statement',
        '<dl>' +
          [
            ['Subject', s],
            ['Predicate', p],
            ['Object', o],
          ]
            .map(
              ([name, i]) =>
                '<dt>' +
                name +
                ' · ' +
                h(attrs(i)) +
                '</dt><dd>' +
                (lit(i) ? h(v(i)) : go(i)) +
                '<br><code>' +
                h(nt(i)) +
                '</code></dd>',
            )
            .join('') +
          '<dt>Named graph</dt><dd>' +
          graph(g) +
          '<br><code>' +
          h(G[g][1]) +
          '</code></dd></dl>' +
          meta('N-Quads') +
          '<pre>' +
          h(nq(R[j])) +
          '</pre>' +
          btn('keep', j, 'Keep', 'primary') +
          ' ' +
          btn('copyQuad', j, 'Copy statement', 'plain') + ' ' +
          btn('compareStatement', j, 'Compare sources', 'plain') +
          ' ' +
          btn('predicate', p, 'All uses of this predicate', 'plain') +
          reportLink('row', j),
      )
    }
    function prose(i) {
      const body = first(i, 'oa:hasBody')
      const value =
        first(i, 'rdf:value') ??
        (body != null ? (lit(body) ? body : first(body, 'rdf:value')) : null) ??
        first(i, 'dct:description')
      if (value == null || !lit(value)) return ''
      const paragraph = h(v(value))
      return (
        '<div class="prose">' +
        (paragraph.length > 525
          ? '<details><summary>' +
            h(cut(v(value), 320)) +
            ' <em>Read more</em></summary><p>' +
            paragraph +
            '</p></details>'
          : paragraph) +
        '</div>'
      )
    }
    function literalCell(i) {
      const value = h(v(i))
      return (
        (v(i).length > 215
          ? '<details><summary>' + h(cut(v(i), 160)) + '</summary>' + value + '</details>'
          : value) +
        ' ' +
        tag(attrs(i))
      )
    }
    function triple(j, relative = false) {
      const [s, p, o, g] = R[j],
        back = relative && o === state.subject && s !== state.subject
      const prop = btn('predicate', p, h(key(p)), 'property', v(p))
      const object = lit(o) ? literalCell(o) : go(o)
      return (
        '<div class="triple ' +
        (relative ? 'relative' : '') +
        '">' +
        (relative ? '' : '<div><span class="term-role">Subject</span>' + go(s) + '</div>') +
        '<div><span class="term-role">Predicate</span>' +
        (relative ? '<span class="arrow">' + sign(back ? 'arrow-left' : 'arrow-right') + '</span>' : '') +
        prop +
        '</div><div class="val"><span class="term-role">' +
        (back ? 'Subject' : 'Object') +
        '</span>' +
        (back ? go(s) : object) +
        '</div><div><span class="term-role">Graph</span>' +
        graph(g) +
        '</div>' +
        btn(
          'inspect',
          j,
          'Inspect<span class="route-sr"> statement ' + (j + 1) + '</span>',
          'inspect',
          'Inspect statement ' + (j + 1),
        ) +
        '</div>'
      )
    }
    function paged(a, fn, size = 40) {
      const start = state.page * size,
        to = Math.min(a.length, start + size)
      return a.length
        ? a.slice(start, to).map(fn).join('') +
            (a.length > size
              ? '<div class="row pager">' +
                (start ? btn('page', state.page - 1, '← Previous', 'plain') : '') +
                '<span>' +
                num(start + 1) +
                '–' +
                num(to) +
                ' of ' +
                num(a.length) +
                '</span>' +
                (a.length > to ? btn('page', state.page + 1, 'Next →', 'plain') : '') +
                '</div>'
              : '')
        : empty('No matches in this selection.')
    }
    // Every pivot uses the same in-scope rows as the statement inspector.
    const verb = (p) =>
      cut(
        readable(p).replace(/\b[A-Z][a-z]+/g, (word) => word.toLowerCase()),
        80,
      )
    const sourceButton = (j) =>
      btn('inspect', j, mark(R[j][3]) + h(cut(G[R[j][3]][0], 35)) + ' ↗', 'stamp', 'Inspect exact statement')
    const overview = (p) => btn('connect', p, h(verb(p)), 'link', v(p))
    const directoryReturns = new WeakMap()
    let directories = []
    function showRecords(section) {
      const names = new Set(labelFields.map((p) => idByIRI.get(p)).filter((p) => p != null))
      const subjects = new Set()
      for (const kind of section.types) {
        for (const j of list(byT, idByIRI.get(kind))) if (T[R[j][0]][0] === 'i') subjects.add(R[j][0])
      }
      const items = [...subjects].map((s) => ({
        id: v(s),
        title: label(s),
        types: types(s)
          .map(v)
          .filter((type) => section.types.includes(type)),
        aliases: out(s)
          .filter((j) => names.has(R[j][1]) && lit(R[j][2]))
          .map((j) => v(R[j][2])),
      }))
      showDirectory(app, section, { items, partial: !!partial }, (id, reopen) => {
        directoryReturns.set(state, reopen)
        visit({ view: 'resource', subject: idByIRI.get(id) })
      })
    }
    let openComparison
    function compared() {
      const origin = state.valueOrigin
      if (!origin) return
      const key = [loadedScope, ...origin].join('/')
      if (openComparison?.key !== key) {
        openComparison = { key, value: compareSources(dataset, active, reports, origin) }
      }
      return openComparison.value
    }
    function relatedReports(kind, i) {
      if (!reports) return []
      if (kind === 'value') return compared()?.readings[i]?.reports ?? []
      if (kind === 'row') return unique([...(reports.byRow.get(i) || []), ...(reports.byAssertion.get(i) || [])])
      if (kind === 'record') return reports.bySubject.get(i) || []
      return reports.claims.map((_, k) => k)
    }
    function reportLink(kind, i) {
      const ids = relatedReports(kind, i)
      if (!ids.length) return ''
      return (
        ' ' +
        btn(
          ids.length === 1 ? 'report' : kind === 'record' ? 'recordReports' : 'rowReports',
          ids.length === 1 ? ids[0] : i,
          ids.length === 1 ? 'Check reported claim' : 'Check ' + num(ids.length) + ' reports',
          'plain',
        )
      )
    }
    function reportList() {
      if (!reports?.claims.length)
        return (
          '<h1>Reported claims</h1>' +
          empty(
            partial
              ? 'No reports in the loaded sample. Select fewer graphs and check again.'
              : 'No reports found in the graphs you loaded.',
          ) +
          btn('view', 'explore', 'Browse connections', 'plain')
        )
      const ids = relatedReports(state.filter?.[0], state.filter?.[1])
      return (
        (state.filter ? btn('reports', '', 'All reports', 'plain') : '') +
        panel.list(reports, ids, scopeTitle(), state.tab, state.q)
      )
    }
    function explore() {
      directories = sections([...byT.keys()].filter((i) => T[i][0] === 'i').map(v))
      const pairs = [...byP]
        .map(([p, rows]) => {
          const objects = new Set(),
            subjects = new Set()
          for (const j of rows) {
            const [s, , o] = R[j]
            if (!lit(o)) {
              subjects.add(s)
              objects.add(o)
            }
          }
          return { p, n: subjects.size, m: objects.size }
        })
        .filter((x) => x.n)
      pairs.sort((a, b) => verb(a.p).localeCompare(verb(b.p)))
      return (
        meta(scopeTitle()) +
        '<h1>Explore connections</h1><p>Choose a relationship to see who shares a source or follow a chain. Counts show distinct resources on each side.</p>' +
        '<div class="wrap row">' +
        btn('routes', '', 'Find a path', 'primary') +
        btn('browse', 'subjects', 'Browse resources', 'plain') +
        btn('browse', 'classes', 'Browse classes', 'plain') +
        btn('browse', 'properties', 'All predicates', 'plain') +
        '</div>' +
        panel.banner(reports) +
        (directories.length
          ? '<div class="dirShortcuts"><span>Browse records</span>' +
            directories
              .map((section, index) => btn('directory', index, h(section.name), 'soft', section.types.join('\n')))
              .join('') +
            '</div>'
          : '') +
        (pairs.length
          ? '<label class="narrow">Filter relationships<input id="relfilter" type="search" autocomplete="off" placeholder="Words or IRI"></label><div id="relrows">' +
            pairs
              .map(({ p, n, m }) =>
                btn(
                  'connect',
                  p,
                  '<span><strong>' +
                    h(verb(p)) +
                    '</strong><small>' +
                    h(cut(key(p), 115)) +
                    '</small></span><span>' +
                    num(n) +
                    ' → ' +
                    num(m) +
                    '</span>',
                  'relrow',
                  v(p),
                ),
              )
              .join('') +
            '</div><p id="nomatch" hidden>No matching relationships.</p>'
          : empty('This selection contains literal values only. Browse resources to read them.'))
      )
    }
    function chain(js) {
      return (
        '<div class="pathline">' +
        go(R[js[0]][0]) +
        js
          .map((j) => '<span class="hop">' + overview(R[j][1]) + ' → ' + sourceButton(j) + '</span>' + go(R[j][2]))
          .join('') +
        '</div>'
      )
    }
    function evidence(js, board = true) {
      return (
        '<div class="row wrap evidence">' +
        btn('keep', js.join(','), 'Keep', 'plain', 'Attach these statements to your notebook') +
        (board
          ? btn('drawRows', js.slice(0, 15).join(','), 'Show on canvas', 'plain', 'Add up to 15 resources')
          : '') +
        btn(
          'copyRows',
          js.join(','),
          'Copy evidence · ' + num(js.length),
          'plain',
          'Copy these statements as N-Quads',
        ) +
        '</div>'
      )
    }
    function connections() {
      const [, p, reverse, root, depth] = state.filter
      const rel = relationship(R, list(byP, p), lit)
      const intro =
        btn('view', 'explore', '← Relationships', 'link') +
        '<h1 class="humanVerb">' +
        h(verb(p)) +
        '</h1><div class="caption">' +
        h(key(p)) +
        ' · ' +
        num(rel.links) +
        ' distinct links · ' +
        h(scopeTitle()) +
        '</div>'
      if (root != null) {
        const routes = trace(R, rel, root, reverse, depth)
        const routesList = [...routes.values()]
        const choices = [
          [1, 'Direct'],
          [2, 'Up to 2 steps'],
          [5, 'Up to 5 steps'],
        ]
        return (
          intro +
          '<div class="highlight">' +
          meta(reverse ? 'Following incoming links to' : 'Following outgoing links from') +
          go(root) +
          '<div class="row wrap">' +
          btn('reverse', 0, '⇄ Reverse direction', 'plain') +
          choices.map(([k, l]) => btn('depth', k, l, depth === k ? 'primary' : 'plain')).join('') +
          '</div></div>' +
          '<h2>' +
          num(routes.size) +
          ' reachable ' +
          (routes.size === 1 ? 'resource' : 'resources') +
          '</h2>' +
          '<p class="caption">One shortest route per resource along this relationship. Each arrow follows a recorded statement.' +
          (state.scope === -1 && G.length > 1
            ? ' Routes can cross graphs. Select one graph to restrict them.'
            : '') +
          '</p>' +
          paged(routesList, (js) => '<article class="linkcard">' + chain(js) + evidence(js) + '</article>', 12)
        )
      }
      const allGroups = grouped(R, rel, reverse)
      const shared = allGroups.filter((group) => group.members.size > 1)
      const shown = state.tab === 'shared' ? shared : allGroups
      return (
        intro +
        '<div class="row wrap choices">' +
        btn('connect', p, 'Group by target · ' + num(rel.to.size), reverse ? 'primary' : 'plain') +
        btn('byOrigin', p, 'Group by source · ' + num(rel.from.size), reverse ? 'plain' : 'primary') +
        btn(
          'tab',
          state.tab === 'shared' ? 'all' : 'shared',
          state.tab === 'shared' ? 'Show all' : 'Shared only · ' + num(shared.length),
          'plain',
        ) +
        btn('predicate', p, 'See statements', 'link') +
        '</div>' +
        paged(
          shown,
          ({ id, js, members }) => {
            const distinct = new Map()
            for (const j of js) {
              const n = R[j][reverse ? 0 : 2]
              if (!distinct.has(n)) distinct.set(n, [])
              distinct.get(n).push(j)
            }
            const firstFour = [...distinct].slice(0, 4)
            const shown = firstFour.flatMap(([, ids]) => ids)
            return (
              '<article class="linkcard"><div class="row wrap">' +
              meta(
                (reverse ? 'Target' : 'Source') +
                  ' · ' +
                  num(members.size) +
                  (reverse ? ' incoming' : ' outgoing'),
              ) +
              '<span class="spacer"></span>' +
              btn('follow', [p, Number(reverse), id].join(','), 'Trace further →', 'plain') +
              '</div><h3>' +
              go(id) +
              '</h3>' +
              firstFour
                .map(
                  ([n, js]) =>
                    '<div class="evidenceLine">' +
                    go(n) +
                    '<span>' +
                    js.map(sourceButton).join(' ') +
                    '</span></div>',
                )
                .join('') +
              (distinct.size > 4
                ? btn('follow', [p, Number(reverse), id].join(','), 'All direct connections →', 'link')
                : '') +
              evidence(shown) +
              '</article>'
            )
          },
          12,
        )
      )
    }
    function related(i) {
      const links = [...out(i), ...inc(i)].filter((j) => R[j][1] !== rdfType && !lit(R[j][2]))
      if (!links.length) return ''
      const groupsByRelation = groups(links, (j) => R[j][1] + ',' + Number(R[j][2] === i))
      const rows = [...groupsByRelation.values()].sort((a, b) => b.length - a.length)
      return (
        '<div class="relationLinks">' +
        meta('Follow a relationship') +
        rows
          .map((js) => {
            const [, p, o] = R[js[0]],
              rev = o === i
            return btn(
              'follow',
              [p, Number(rev), i].join(','),
              '<span>' +
                (rev ? '← ' : '→ ') +
                h(verb(p)) +
                '</span>' +
                count(unique(js.map((j) => R[j][rev ? 0 : 2])).length),
              'line',
              v(p),
            )
          })
          .join('') +
        '</div>'
      )
    }
    function otherUses(i) {
      const candidates = []
      const skip = new Set(['rdf:type', 'prov:wasAttributedTo', 'oa:motivatedBy', 'oa:hasSource'])
      for (const j of out(i)) {
        const [, p, o] = R[j]
        if (lit(o) || skip.has(key(p))) continue
        const ids = inc(o)
        if (ids.length > 300) continue
        const peers = ids.filter((k) => R[k][0] !== i && R[k][1] === p)
        const size = new Set(peers.map((k) => R[k][0])).size
        if (size) candidates.push({ j, peer: peers[0], size })
      }
      if (!candidates.length) return ''
      function score(c) {
        const p = R[c.j][1],
          peer = R[c.peer][0]
        return (
          (key(p) === 'oa:hasTarget' ? -1000 : 0) +
          (label(peer) === v(peer) || v(peer).endsWith(label(peer).split(' · ').pop()) ? 300 : 0) +
          c.size
        )
      }
      candidates.sort((a, b) => score(a) - score(b))
      const { j, peer } = candidates[0]
      const [, p, o] = R[j],
        other = R[peer][0]
      return (
        '<section class="highlight">' +
        meta('Where else?') +
        '<p>' +
        go(other) +
        ' also links to ' +
        go(o) +
        '.</p><p class="caption">Shared relationship · ' +
        overview(p) +
        '</p>' +
        '<div class="row wrap">' +
        btn('beside', other, 'Compare the two', 'primary') +
        btn('follow', p + ',1,' + o, 'Trace this relationship →', 'plain') +
        '</div></section>'
      )
    }
    let passages = []
    function keepReadings() {
      const matches = passages.filter(
        ({ texts }) => !state.word?.trim() || excerpt(v(R[texts[0]][2]), state.word).match,
      )
      if (!matches.length) return
      const refs = matches.map(({ texts }) => {
        const [s, , o] = R[texts[0]]
        const snip = excerpt(v(o), state.word || '', 240)
        return {
          citation: label(s) + ' · ' + v(s),
          url: sourceURL(v(s)),
          text: snip.before + snip.match + snip.after,
        }
      })
      keep(
        unique(matches.flatMap((p) => [...p.links, ...p.texts])),
        refs,
        label(state.subject) + (state.word ? ' · ' + state.word : ''),
      )
      notebook()
    }
    function compareTexts() {
      passages = linkedTexts(R, out(state.subject), out, key, lit)
      return (
        meta('Linked texts · ' + scopeTitle()) +
        '<h1>' +
        go(state.subject) +
        '</h1>' +
        '<p>Each excerpt is connected to this resource. Enter a word or phrase to compare its first occurrence across texts.</p>' +
        '<label class="narrow">Find in these texts<input type="search" id="intext" autocomplete="off" maxlength="200" value="' +
        h(state.word || '') +
        '" placeholder="Word or phrase"></label>' +
        '<div id="excerpts">' +
        excerpts(state.word || '') +
        '</div>'
      )
    }
    function excerpts(q) {
      const terms = q.trim()
      const pieces = passages.map(({ links, texts }) => {
        const [s, , o] = R[texts[0]]
        const snip = excerpt(v(o), q, 100)
        const sample =
          terms && !snip.match
            ? empty('No exact match in this text.')
            : '<p class="sample">' +
              h(snip.before) +
              (snip.match ? '<mark>' + h(snip.match) + '</mark>' : '') +
              h(snip.after) +
              '</p>'
        const why = unique(links.map((j) => verb(R[j][1])))
          .map((x) => tag(x))
          .join(' ')
        const sources = (js) => js.map((j) => sourceButton(j)).join(' ')
        const html =
          '<section class="excerpt"><div class="row wrap">' +
          why +
          '</div><h3>' +
          go(s) +
          '</h3>' +
          sample +
          '<details><summary>Read full text</summary><p class="prose">' +
          h(v(o)) +
          '</p></details>' +
          '<div class="caption">Text ' +
          h(attrs(o)) +
          ' · ' +
          sources(texts) +
          '<br>Link · ' +
          sources(links) +
          '</div>' +
          evidence([...links, ...texts], false) +
          '</section>'
        return { html, match: !!snip.match }
      })
      const matching = terms ? pieces.filter((x) => x.match).length : pieces.length
      const body = pieces
        .sort((a, b) => Number(b.match) - Number(a.match))
        .map((x) => x.html)
        .join('')
      return (
        '<div class="row wrap"><p class="caption">' +
        (terms ? matching + ' of ' : '') +
        passages.length +
        ' distinct linked passages' +
        (passages.length === 32 ? ' · first 32 shown' : '') +
        '</p><div class="spacer"></div>' +
        (matching > 1 ? btn('keepReadings', 0, 'Keep ' + matching + ' readings', 'primary') : '') +
        '</div><div class="passages">' +
        body +
        '</div>'
      )
    }
    function keep(js, references, headline, scope = scopeTitle(), method = '') {
      const cited = study ?? correspondence ?? dataset.claimStudy
      if (!references && cited) references = unique(js.map((j) => R[j][3])).map((g) => cited.references[g])
      const lookup = js.map((j) => nq(R[j]))
      const title =
        headline ||
        js
          .map((j) => {
            const [s, p, o] = R[j]
            return cut(label(s), 56) + ' → ' + verb(p) + ' → ' + cut(label(o), 68)
          })
          .join('\n')
      const context = (originsNote(dataset, js) || scope) + (method ? ' · ' + method : '')
      const key = lookup.join('\n')
      if (
        book.some(
          (entry) => entry.quads.join('\n') === key && entry.dataset === P.title && entry.scope === context,
        )
      ) {
        show('Already in your notebook')
        return
      }
      book.push({
        dataset: P.title,
        title,
        scope: context,
        partial: partial || '',
        quads: lookup,
        note: '',
        ...(references ? { references } : {}),
      })
      $('notebook').textContent = 'Notebook (' + book.length + ')'
      notebookChanged(book)
      show('Kept in this tab · open Notebook to annotate or export')
    }
    function notebook() {
      $('toast').classList.remove('on')
      $('dialog').replaceChildren()
      openNotebook(app, book, {
        destination: options.destination,
        loaded: R.length
          ? {
              data: dataset,
              title: P.title,
              inspect(rows, kind) {
                visit({ view: 'table', scope: -1, filter: ['evidence', kind, rows] })
              },
            }
          : undefined,
        changed() {
          $('notebook').textContent = book.length ? 'Notebook (' + book.length + ')' : 'Notebook'
        },
      })
    }
    function keepRecords(ids) {
      const chosen = ids.map((k) => records[k])
      keep(
        unique(chosen.flatMap((r) => r.rows)),
        chosen.map((r) => ({ citation: citation(r), url: r.url, text: r.text || r.abstract })),
        chosen.map((r) => r.title).join(' / '),
      )
    }
    function shelf(update, page = state.page, replace = false) {
      visit({ view: 'sources', shelf: { ...state.shelf, ...update }, q: state.q, page }, replace)
    }
    function sideBySide() {
      const a = state.pin,
        b = state.subject
      const common = sharedLinks(R, out(a), out(b), lit)
      const priority = ([id, js]) => {
        const rank = Math.min(
          ...js.slice(0, 20).map((j) => {
            const p = key(R[j][1])
            if (p === 'oa:hasTarget') return 0
            if (['rdf:type', 'oa:motivatedBy', 'prov:wasAttributedTo'].includes(p)) return 3
            return p === 'prov:wasDerivedFrom' ? 2 : 1
          }),
        )
        return rank * 1000000 + inc(id).length
      }
      const both = [...common].sort((x, y) => priority(x) - priority(y))
      return (
        meta('Side by side · ' + scopeTitle()) +
        '<h1>What do they share?</h1>' +
        (both.length ? '<p class="contextPair">Both link to ' + go(both[0][0]) + '.</p>' : '') +
        '<div class="duo">' +
        [a, b].map((i) => '<article><h3>' + go(i) + '</h3>' + prose(i) + '</article>').join('') +
        '</div>' +
        title('Common targets', both.length) +
        '<p class="caption">Same RDF term, including links through different predicates. The arrows show each assertion.</p>' +
        paged(
          both,
          ([end, js]) =>
            '<article class="linkcard"><h3>' +
            go(end) +
            '</h3>' +
            js
              .slice(0, 8)
              .map(
                (j) =>
                  '<div class="evidenceLine">' +
                  go(R[j][0]) +
                  ' → ' +
                  overview(R[j][1]) +
                  ' ' +
                  sourceButton(j) +
                  '</div>',
              )
              .join('') +
            (js.length > 8 ? empty('Showing eight of ' + num(js.length) + ' statements.') : '') +
            evidence(js.slice(0, 8)) +
            '</article>',
          10,
        )
      )
    }
    function resource() {
      const i = state.subject,
        from = out(i),
        to = inc(i),
        uses = list(byP, i)
      if (i == null) return empty('Choose a resource from the index.')
      if (!termSet.has(i))
        return (
          '<h1>' +
          h(label(i)) +
          '</h1>' +
          empty('No statements for this resource in the selected graph.') +
          btn('scope', -1, 'Look across loaded graphs', 'primary')
        )
      const tabs = { all: unique([...from, ...to]), out: from, in: to }
      if (uses.length) tabs.uses = uses
      if (!tabs[state.tab]) state.tab = 'all'
      const captions = { all: 'All links', out: 'Outgoing', in: 'Incoming', uses: 'As predicate' }
      const summary =
        types(i)
          .map((t) => btn('type', t, h(key(t)), 'tag clickable', v(t)))
          .join(' ') || tag(uses.length ? 'Predicate' : from.length ? 'No declared type' : 'Referenced only')
      const ranked = [
        'prov:wasDerivedFrom',
        'oa:hasTarget',
        'dct:references',
        'oa:hasBody',
        'dct:source',
        'cito:hasCitedEntity',
        'schema:translationOfWork',
        'dct:creator',
        'dct:isPartOf',
      ]
      const score = (j) => {
        const [, p, o] = R[j],
          n = ranked.indexOf(key(p))
        return n < 0 ? (p === rdfType ? 42 : lit(o) ? 30 : 24) : n
      }
      const rs = tabs[state.tab].slice().sort((a, b) => score(a) - score(b))
      const linked = linkedTexts(R, from, out, key, lit)
      const external = sourceURL(v(i))
        ? '<a class="plain" href="' + h(v(i)) + '" target="_blank" rel="noopener noreferrer">Visit source ↗</a>'
        : ''
      return (
        '<div class="row wrap">' +
        summary +
        '<span class="spacer"></span>' +
        btn('plotOne', i, positions.has(i) ? 'On canvas ↗' : 'Add to canvas', 'primary') +
        btn('routes', i, 'Find a path', 'plain') +
        btn('pin', i, state.pin === i ? 'Unpin' : 'Pin to compare', 'plain') +
        '</div><h1>' +
        h(label(i)) +
        '</h1>' +
        (recordIndex.has(i) ? btn('keepSource', recordIndex.get(i), 'Keep source', 'plain') : '') +
        reportLink('record', i) +
        prose(i) +
        (linked.length ? btn('reviewTexts', i, 'Read linked texts · ' + linked.length, 'primary') : '') +
        otherUses(i) +
        '<div class="row wrap identifier">' +
        btn('iri', i, 'Copy identifier', 'plain', nt(i)) +
        external +
        btn('queryHere', i, 'See in SPARQL', 'plain') +
        (state.pin != null && state.pin !== i && termSet.has(state.pin)
          ? btn('beside', i, 'Compare with pinned resource', 'primary')
          : '') +
        '</div><details class="raw"><summary>Full RDF term</summary><code>' +
        h(nt(i)) +
        '</code></details>' +
        '<div id="relations">' +
        Object.entries(tabs)
          .map(([k, rows]) =>
            btn('tab', k, captions[k] + ' ' + count(rows.length), k === state.tab ? 'chosen' : ''),
          )
          .join('') +
        '</div>' +
        '<div class="caption">Select a predicate to browse its uses. Choose ⌗ for the exact statement.</div>' +
        paged(rs, (j) => triple(j, state.tab !== 'uses'))
      )
    }
    const routeScope = {
      rows: R,
      out,
      inc,
      literal: lit,
      allowed: (p) => p !== rdfType && key(p) !== 'oa:motivatedBy',
    }
    function path(a, b) {
      return shortest(routeScope, a, b, false, 1).paths[0] ?? []
    }
    function endpointMatches(phrase) {
      const q = fold(phrase.trim().replace(/^<([^>]+)>$/, '$1'))
      if (!q) return items.slice(0, 8)
      const hits = [[], [], []]
      for (const i of items) {
        const name = labelFolded(i)
        const value = valueFolded(i)
        const rank =
          name === q || value === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) || value.includes(q) ? 2 : -1
        if (rank >= 0 && hits[rank].length < 8) hits[rank].push(i)
        if (hits[0].length === 8) break
      }
      return hits.flat()
    }
    function suggest(field) {
      const side = field.dataset.point
      $('options-' + side).innerHTML = routeOptions({ people: endpointMatches, text: v, label }, side, field.value)
    }
    function routes() {
      return routePanel(
        {
          ...routeScope,
          label,
          text: v,
          verb,
          scopeName: scopeTitle(),
          predicates: [...byP]
            .filter(([, js]) => js.some((j) => !lit(R[j][2])))
            .map(([p]) => p)
            .sort((a, b) => verb(a).localeCompare(verb(b))),
          people: endpointMatches,
          preset: state.scope === -1 ? correspondence : undefined,
          glossary: (g) => G[g][0] || 'Default graph',
        },
        state.journey,
      )
    }
    function requestRoute(update, focus) {
      visit({ view: 'routes', journey: { ...state.journey, ...update } })
      if (focus) app.querySelector('#main [data-point="' + focus + '"]')?.focus()
    }
    function onRoute(js, draw) {
      const ids = [state.journey.start]
      const parts = [cut(label(ids[0]), 80)]
      for (const j of js) {
        const [s, p, o] = R[j],
          reverse = ids.at(-1) === o,
          next = reverse ? s : o
        ids.push(next)
        const arrow = reverse ? ' ← ' : ' → '
        parts.push(arrow + verb(p) + arrow + cut(label(next), 80))
      }
      if (!draw) {
        const { via, forward } = state.journey
        const links =
          via === 'any'
            ? 'all links except types and annotation motivations'
            : via === 'mail'
              ? 'senders and recipients only'
              : nt(Number(via))
        const method =
          'Shortest path · ' +
          (forward ? 'follow arrows' : 'either direction') +
          ' · ' +
          links +
          ' · up to five steps in ' +
          num(active.length) +
          ' statements'
        keep(js, undefined, parts.join(''), scopeTitle(), method)
        notebook()
        return
      }
      checkpoint()
      destroy()
      positions = new Map(ids.map((id, k) => [id, { x: k * 210, y: k % 2 ? 102 : 0 }]))
      const chosen = new Set(js.map((j) => R[j][1]))
      muted = new Set(onBoardPredicates(ids).filter((p) => !chosen.has(p)))
      selected = [ids[0], ids.at(-1)]
      camera = null
      visit({ view: 'canvas' })
      show('Path on canvas · other relationships hidden · Undo restores the previous board')
    }
    function onBoardPredicates(ids) {
      const group = new Set(ids)
      return ids.flatMap((i) =>
        out(i)
          .filter((j) => group.has(R[j][2]))
          .map((j) => R[j][1]),
      )
    }
    function step(j, next) {
      const [s, p, , g] = R[j]
      return (
        '<div class="step"><div class="verb">' +
        (next === s ? '← ' : '→ ') +
        h(key(p)) +
        '</div>' +
        go(next, cut(label(next), 57)) +
        ' ' +
        btn('inspect', j, mark(g) + '⌗', 'mini', 'Inspect statement in ' + h(G[g][0])) +
        '</div>'
      )
    }
    function rail() {
      const i = state.subject
      let html = ''
      if (state.pin != null && i != null && state.view === 'resource') {
        const a = state.pin
        const trail = path(a, i)
        html =
          '<div class="row">' +
          meta('Pinned path') +
          '<div class="spacer"></div>' +
          btn('pin', a, 'Unpin', 'plain') +
          '</div><div class="root">' +
          go(a) +
          '</div>' +
          (a === i
            ? empty('Visit a second resource to trace a path.')
            : trail.length
              ? '<div class="branch">' + trail.map(([j, n]) => step(j, n)).join('') + '</div>'
              : empty('No path found within five steps in this scope.')) +
          '<p class="asideNote">Follows resource links in either direction, up to five steps. Omits rdf:type and oa:motivatedBy. Arrows preserve the original direction.</p><hr>'
      }
      if (state.view === 'resource') {
        html += related(i)
        if (state.pin == null)
          html +=
            '<hr><p class="asideNote">Pin this resource, then open another to compare them or see a path between them.</p>'
      } else {
        html +=
          meta('Current selection') +
          '<h2 class="scopeHeading">' +
          h(scopeTitle()) +
          '</h2>' +
          [
            ['Statements', active.length],
            ['Subjects', byS.size],
            ['Classes', byT.size],
            ['Predicates', byP.size],
          ]
            .map(([x, n]) => '<div class="row metric">' + x + count(n) + '</div>')
            .join('') +
          '<hr>' +
          meta('Frequent classes') +
          ranked(byT)
            .slice(0, 8)
            .map(([i, n]) => btn('type', i, '<span>' + h(key(i)) + '</span>' + count(n), 'line', v(i)))
            .join('')
      }
      $('rail').innerHTML = html
    }
    const rankings = new WeakMap()
    function ranked(m) {
      if (rankings.has(m)) return rankings.get(m)
      const ranking = [...m]
        .map(([k, rows]) => [k, m === byT ? new Set(rows.map((j) => R[j][0])).size : rows.length])
        .sort((a, b) => b[1] - a[1])
      rankings.set(m, ranking)
      return ranking
    }
    function matches(i, q) {
      if (lit(i)) return valueFolded(i).includes(q)
      return (text[i] ??= valueFolded(i) + ' ' + labelFolded(i) + ' ' + fold(key(i))).includes(q)
    }
    function hit(i, q) {
      const m = q && out(i).find((j) => lit(R[j][2]) && matches(R[j][2], q))
      const o = typeof m === 'number' ? R[m][2] : null
      const ctx = o != null ? v(o) : ''
      const index = fold(ctx).indexOf(q),
        start = Math.max(0, index - 34)
      return btn(
        'go',
        i,
        '<div><strong>' +
          h(cut(label(i), 112)) +
          '</strong> ' +
          h(
            types(i)
              .map(key)
              .map((x) => cut(x, 40))
              .slice(0, 2)
              .join(' · '),
          ) +
          '<small>' +
          h(ctx ? (start ? '…' : '') + cut(ctx.slice(start), 158) : v(i)) +
          '</small></div>' +
          count(unique([...out(i), ...inc(i)]).length),
        'hit',
        v(i),
      )
    }
    function title(title, n) {
      return '<h1>' + h(title) + ' ' + count(n) + '</h1>'
    }
    function catalog() {
      const [k, value] = state.filter || ['subjects'],
        q = fold(state.q.trim().replace(/^<(.+)>$/, '$1'))
      if (k === 'classes' || k === 'properties') {
        const cls = k === 'classes',
          list = ranked(cls ? byT : byP).filter(([i]) => matches(i, q))
        return (
          title(cls ? 'Classes' : 'Predicates', list.length) +
          empty(
            cls
              ? 'Distinct subjects per class. A subject may have several types.'
              : 'Statements using each predicate.',
          ) +
          paged(list, ([i, n]) =>
            btn(
              cls ? 'type' : 'predicate',
              i,
              '<div><strong>' +
                h(readable(i)) +
                '</strong> ' +
                h(key(i)) +
                '<small>' +
                h(v(i)) +
                '</small></div>' +
                count(n),
              'hit',
            ),
          )
        )
      }
      let entries =
        k === 'type'
          ? unique(list(byT, value).map((j) => R[j][0]))
          : k === 'untyped'
            ? untyped
            : k === 'objects'
              ? onlyO
              : k === 'search'
                ? [...termSet]
                : [...byS.keys()]
      const heading = {
        subjects: 'Subjects',
        type: key(value),
        untyped: 'Without a type',
        objects: 'Referenced only',
        search: 'Search results',
      }[k]
      const ranks = new Map()
      if (q)
        entries = entries.filter((i) => {
          const score =
            labelFolded(i) === q || valueFolded(i) === q
              ? 0
              : labelFolded(i).startsWith(q)
                ? 1
                : matches(i, q)
                  ? 2
                  : out(i).some((j) => lit(R[j][2]) && matches(R[j][2], q))
                    ? 3
                    : 4
          ranks.set(i, score)
          return score < 4
        })
      entries.sort((a, b) => (q ? ranks.get(a) - ranks.get(b) : 0) || label(a).localeCompare(label(b)))
      latestHits = entries.slice(state.page * 40, state.page * 40 + 15)
      return (
        title(heading, entries.length) +
        (entries.length
          ? btn(
              'plotHits',
              0,
              latestHits.length === 1
                ? 'Graph this resource'
                : 'Graph first ' + latestHits.length + ' on this page',
              'primary',
            ) + ' '
          : '') +
        (k === 'type' ? go(value, 'Inspect class ↗', 'plain') : '') +
        '<div class="caption">' +
        (k === 'objects'
          ? 'Named resources used as objects with no description in scope.'
          : k === 'search'
            ? 'Matches labels, identifiers, predicates and literal values.'
            : 'Choose a resource to inspect its links.') +
        '</div>' +
        paged(entries, (i) => hit(i, q))
      )
    }
    function spellings(j, exact = false) {
      const [parsed, indexed] = forms.get(R[j][2])
      const code = s => '<code dir="auto">' + h(exact ? s : cut(s.replace('^^<http://www.w3.org/2001/XMLSchema#', '^^xsd:').replace(/>$/, ''), 96)) + '</code>'
      return (local ? 'File ' : 'Loaded ') + code(parsed) + ' &nbsp; · &nbsp; SPARQL ' + code(indexed)
    }
    function formNotice() {
      if (!inTab) return ''
      if (!local && forms === null)
        return '<div class="row wrap caption">' +
          h(formError || (checking ? 'Checking typed values…' : 'The local index can change literal spellings.')) +
          (checking ? btn('cancelForms', 0, 'Stop checking', 'link') : btn('checkForms', 0, 'Check spellings', 'link')) +
          '</div>'
      if (forms === null)
        return '<div class="query-help"><strong>The local index can change how typed values are written.</strong>' +
          '<p>' + h(formError || (checking ? 'Checking all typed values in this tab…' : 'Check the loaded statements against the local query index.')) + '</p>' +
          '<div class="row">' + (checking ? btn('cancelForms', 0, 'Stop checking') : btn('checkForms', 0, 'Check spellings')) + '</div></div>'
      if (!affected.length) return forms ? '<p class="caption">Checked the typed values. The local index retained their spellings.</p>' : ''
      return '<aside class="query-help forms" aria-label="Literal spellings"><strong>The local query index changes a spelling in ' + formCount +
        '.</strong><p>' + spellings(affected[0]) +
        '</p><p>The local index can merge different spellings of a typed value. The statement list retains the original terms.</p>' +
        '<div class="row wrap">' + btn('indexForms', 0, 'Inspect affected statements', 'plain') + '</div></aside>'
    }
    function table() {
      const changed = state.filter?.[0] === 'indexForms' && affected.length > 0
      const pred = state.filter?.[0] === 'predicate' ? state.filter[1] : null
      const board = state.filter?.[0] === 'canvas'
      const evidence = state.filter?.[0] === 'evidence'
      const other = evidence && state.filter[1] === 'alternatives'
      const report = state.filter?.[0] === 'report' ? reports?.claims[state.filter[1]] : null
      const matches = report && state.filter[2] === 'matches'
      const byValue = state.filter?.[0] === 'value'
      const rows = changed
        ? affected
        : byValue
        ? compared()?.readings[state.filter[1]]?.assertions ?? []
        : report
        ? matches
          ? report.matches
          : unique([...report.description, ...report.sources])
        : evidence
          ? state.filter[2]
          : board
            ? onBoard()
            : pred == null
              ? active
              : list(byP, pred)
      latestHits = unique(
        rows
          .slice(state.page * 40, state.page * 40 + 40)
          .flatMap((j) => [R[j][0], R[j][2]])
          .filter((i) => !lit(i)),
      ).slice(0, 15)
      return (
        title(
          changed ? 'Changed spellings' : byValue ? 'Assertions of this value' : report
            ? matches
              ? 'Matching assertions'
              : 'Report and sources'
            : evidence
              ? other
                ? 'Other values'
                : 'Matching statements'
              : board
                ? 'On canvas'
                : pred === null
                  ? 'Statements'
                  : key(pred),
          rows.length,
        ) +
        (changed
          ? '<p>Across all loaded graphs. Each statement shows the loaded spelling and the form in the local query index.</p>' +
            btn('saveForms', 0, 'Download affected N-Quads', 'plain', 'The file’s original terms with their loaded graph names') + ' ' +
            btn('view', 'query', 'SPARQL', 'plain') + ' '
          : '') +
        (evidence
          ? '<p>' +
            (other
              ? 'All loaded values for the same graph, subject and property where a kept value was missing. Some may match other statements in the finding.'
              : 'Exact matches for the finding across all loaded graphs. Open a subject to see the surrounding records.') +
            '</p>' +
            btn('view', 'table', 'All statements', 'plain') +
            ' '
          : '') +
        (changed ? '' : board
          ? btn('view', 'table', 'All statements in scope', 'primary')
          : (evidence ? '' : btn('canvasTable', 0, 'On canvas', 'plain') + ' ') +
            btn(
              'plotHits',
              0,
              latestHits.length === 1 ? 'Graph this resource' : 'Graph first ' + latestHits.length + ' resources',
              'primary',
            )) +
        ' ' +
        (pred == null
          ? ''
          : go(pred, 'Inspect predicate ↗', 'plain') + ' ' + btn('view', 'table', 'Clear predicate', 'plain')) +
        '<div class="triple heading"><div>Subject</div><div>Predicate</div><div>Object</div><div>Graph</div></div>' +
        paged(rows, (j) => triple(j) + (changed ? '<div class="query-help forms">' + spellings(j, true) + '</div>' : ''))
      )
    }
    function termQuery(i) {
      if (T[i][0] === 'b')
        return 'SELECT ?s ?p ?o WHERE { GRAPH ?g { ?s ?p ?o } FILTER(isBlank(?s) || isBlank(?o)) } LIMIT 50'
      if (state.scope === -1 && G.some((g) => !g[1]))
        return (
          'SELECT ?g ?s ?p ?o WHERE { { GRAPH ?g { ?s ?p ?o } } UNION { ?s ?p ?o } FILTER(?s = ' +
          nt(i) +
          ' || ?o = ' +
          nt(i) +
          ') } LIMIT 50'
        )
      if (state.scope >= 0 && !G[state.scope][1])
        return 'SELECT ?s ?p ?o WHERE { ?s ?p ?o FILTER(?s = ' + nt(i) + ' || ?o = ' + nt(i) + ') } LIMIT 50'
      if (state.scope >= 0 && G[state.scope][1].startsWith('_:'))
        return (
          'SELECT ?g ?s ?p ?o WHERE { GRAPH ?g { ?s ?p ?o } FILTER(isBlank(?g) && (?s = ' +
          nt(i) +
          ' || ?o = ' +
          nt(i) +
          ')) } LIMIT 50'
        )
      const graph = state.scope < 0 ? '?g' : graphTerm(state.scope)
      return (
        'SELECT ' +
        (state.scope < 0 ? '?g ' : '') +
        '?s ?p ?o WHERE {\n  GRAPH ' +
        graph +
        ' {\n    { BIND(' +
        nt(i) +
        ' AS ?s) ?s ?p ?o }\n    UNION { BIND(' +
        nt(i) +
        ' AS ?o) ?s ?p ?o }\n  }\n}\nLIMIT 50'
      )
    }
    const templates = {
      fields: sourceQuery('fields', false),
      fieldCited: sourceQuery('fields', 'cited'),
      fieldVerify: sourceQuery('fields', 'verify'),
      fieldSources: sourceQuery('fields', true),
      fieldCounts: sourceQuery('fields', 'count'),
      triple: sourceQuery('triple', false),
      tripleCited: sourceQuery('triple', 'cited'),
      tripleVerify: sourceQuery('triple', 'verify'),
      tripleSources: sourceQuery('triple', true),
      tripleCounts: sourceQuery('triple', 'count'),
      graphs:
        'SELECT ?g (COUNT(*) AS ?statements) WHERE {\n  GRAPH ?g { ?s ?p ?o }\n} GROUP BY ?g ORDER BY DESC(?statements)',
      classes:
        'SELECT ?class (COUNT(DISTINCT ?s) AS ?subjects) WHERE {\n  GRAPH ?g { ?s a ?class }\n} GROUP BY ?class ORDER BY DESC(?subjects)\nLIMIT 100',
      repeated:
        'SELECT ?s ?p ?o (COUNT(DISTINCT ?g) AS ?graphs) WHERE {\n  GRAPH ?g { ?s ?p ?o }\n} GROUP BY ?s ?p ?o HAVING(COUNT(DISTINCT ?g)>1)\nLIMIT 50',
      untyped:
        'SELECT DISTINCT ?s WHERE {\n  GRAPH ?g { ?s ?p ?o }\n  FILTER NOT EXISTS { GRAPH ?h { ?s a ?class } }\n} LIMIT 100',
    }
    const selection = () => serializeSelection(R, nq, !!partial, opened)
    function queryLabel() {
      if (!inTab) return 'live workspace'
      if (local) return partial ? 'local file · partial data' : 'local file'
      return partial ? 'loaded sample only' : 'loaded selection only'
    }
    async function keepHere() {
      if (!canQueryHere || !inTab || !options.keepSelection) return
      try {
        const kept = await options.keepSelection(selection(), R.length)
        if (kept && !listeners.signal.aborted) show('Saved in Home → On this device')
      } catch (error) {
        if (!listeners.signal.aborted) show(error.message || 'Could not store the selection here.')
      }
    }
    function queryTarget() {
      if (!canQueryHere) return ''
      return '<div class="row wrap query-target" role="group" aria-label="Query data">' +
        btn('queryTarget', 'live', 'Live workspace', inTab ? 'plain' : 'primary', 'All accessible graphs', !inTab) +
        btn('queryTarget', 'loaded', 'In this tab · ' + num(R.length), inTab ? 'primary' : 'plain',
          'Only the statements already loaded', inTab) +
        (inTab && options.keepSelection ? btn('keepSelection', 0, 'Keep on this device', 'plain',
          'Save all loaded statements for reading from Home') : '') +
        (inTab ? btn('saveSelection', 0, 'Download N-Quads', 'link', 'Save all loaded statements to a private file') : '') +
        '</div>'
    }
    function queryDescription() {
      if (local) return 'Runs on all the loaded data in this tab.'
      if (!inTab) return 'Runs live against this workspace, independently of the selected graphs.'
      return (partial ? '<strong>Sample only.</strong> ' : '') +
        'Runs here on ' + num(R.length) + ' loaded ' + (R.length === 1 ? 'statement' : 'statements') +
        ' across all loaded graphs. No query is sent. Keep downloads private.'
    }
    function connect() {
      if (inTab || !client?.isCurrent()) return ''
      return (
        '<details class="query-help rdf-client"><summary>Connect an RDF client</summary>' +
        '<p>Use this private SPARQL endpoint in a notebook or query tool. Access follows your workspace permissions.</p>' +
        '<div class="row wrap"><code dir="ltr">' + h(client.endpoint) + '</code>' +
        btn('copyEndpoint', 0, 'Copy endpoint', 'plain') + '</div>' +
        '<p>In <a href="/settings?section=api-mcp" target="_blank" rel="noopener noreferrer">Settings → API &amp; MCP</a>, create a key limited to this workspace with <code>graphs.read</code>. Send it in the Authorization bearer header.</p>' +
        '<p>Run a query here to download a Jupyter notebook. It includes the query and address. ' +
        'Keep the notebook private if your query or address is sensitive. ' +
        'Enter the key in Python when you rerun it. Results may change.</p></details>'
      )
    }
    function query() {
      if (draft == null) draft = templates.graphs
      return (
        '<h1>SPARQL</h1>' + queryTarget() + '<p>Read-only SELECT or ASK. ' + queryDescription() +
        ' GRAPH ?g selects named graphs. Up to 100 rows per page.</p><div id="formCheck" aria-live="polite">' + formNotice() +
        '</div><div class="row wrap">' +
        Object.entries({
          ...(templates.default ? { default: 'Default graph' } : {}),
          graphs: 'Named graphs',
          classes: 'Classes',
          repeated: 'Repeated statements',
          untyped: 'Untyped subjects',
        })
          .map(([k, name]) => btn('example', k, name, 'plain'))
          .join('') +
        '</div><details class="query-help report-templates"><summary>Which sources assert a reported statement?</summary>' +
        '<p>Choose Cited sources to follow <code>prov:wasDerivedFrom</code> on a record. Check cited graphs for a match in that specific graph. A link may point outside this collection. Find assertions searches all named graphs. Counts include each matching combination.</p>' +
        '<div class="row wrap"><code>rdf:subject · rdf:predicate · rdf:object</code>' +
        btn('example', 'fields', 'See reports', 'plain') +
        btn('example', 'fieldCited', 'Cited sources', 'plain') +
        btn('example', 'fieldVerify', 'Check cited graphs', 'plain') +
        btn('example', 'fieldSources', 'Find assertions', 'plain') +
        btn('example', 'fieldCounts', 'Count by source', 'plain') + '</div>' +
        '<div class="row wrap"><code>rdf:reifies · triple terms</code>' +
        btn('example', 'triple', 'See reports', 'plain') +
        btn('example', 'tripleCited', 'Cited sources', 'plain') +
        btn('example', 'tripleVerify', 'Check cited graphs', 'plain') +
        btn('example', 'tripleSources', 'Find assertions', 'plain') +
        btn('example', 'tripleCounts', 'Count by source', 'plain') + '</div></details>' +
        '<textarea id="query" spellcheck="false" aria-label="SPARQL query">' +
        h(draft) +
        '</textarea><div class="row">' +
        btn('run', 0, inTab && !local ? 'Run in this tab' : 'Run query', 'primary') +
        btn('copy', 0, 'Copy', 'plain') +
        '<span class="asideNote">⌘ / Ctrl + Enter</span></div>' +
        connect() + '<div id="results" aria-live="polite"></div>'
      )
    }
    function answerCell(t) {
      if (!t) return '—'
      if (t.type === 'uri') {
        const i = idByIRI.get(t.value),
          g = G.findIndex((row) => row[1] === t.value)
        return g !== -1 ? graph(g) : i != null ? go(i) : h(t.value)
      }
      return (
        h(t.value) +
        ' ' +
        tag(
          t['xml:lang']
            ? '@' + t['xml:lang'] + (t['its:dir'] ? '--' + t['its:dir'] : '')
            : short(t.datatype || t.type),
        )
      )
    }
    // Reuse the parsed index while editing a query on the same local data.
    // Navigation, timeout, failure and Stop discard it. Never cache live answers across visits.
    let localIndex = null
    let observed = null
    let compareColumns = false
    const recent = new RecentAnswers()
    function finish(release = true, reset = true) {
      clearTimeout(runTimer)
      if (release) {
        localIndex?.terminate()
        localIndex = null
      }
      job = null
      if (reset) {
        observed = null
        recent.clear()
      }
    }
    function noticeEdit() {
      if (!observed || !$('queryEdited')) return
      const edited = observed.text !== $('query').value
      $('queryEdited').hidden = !edited
      for (const control of $('results').querySelectorAll('[data-act=answerPage], #goToPage input, #goToPage button'))
        control.disabled = edited
    }
    function keepAnswer() {
      if (!observed) return
      const {
        text,
        at,
        data: { answer, total, truncated },
      } = observed
      try {
        const entry = recordQuery(text, P.title, inTab, answer, total, !!truncated, at, observed.start)
        if (inTab) {
          if (!local) entry.scope += ' · ' + num(R.length) + ' statements loaded here · view opened ' + opened
          if (partial) entry.partial = ('Partial data. ' + partial + ' ' + entry.partial).trim()
          if (forms === null) entry.scope += ' · Local index may change typed values. Spellings unchecked.'
          else if (affected.length) entry.scope += ' · Local index changed literal spellings in ' + formCount
        }
        if (
          !book.some(
            (f) =>
              f.run &&
              f.scope === entry.scope &&
              f.run.text === text &&
              f.run.result === entry.run.result &&
              f.dataset === P.title,
          )
        ) {
          book.push(entry)
          notebookChanged(book)
        }
        notebook()
      } catch (e) {
        show(e.message)
      }
    }
    function showAnswer(page, message = '') {
      observed = page
      const { data, start } = page
      const { answer, total } = data
      const results = $('results')
      const notebook = !inTab && client?.isCurrent()
      const kept =
        '<p class="caption" id="queryEdited" hidden>The editor has changed. ' +
        (notebook ? 'Both exports use the query that produced this answer.' : 'Keep saves the previous query with the answer below.') +
        ' ' + btn('restoreRun', 0, 'Restore query', 'plain') + '</p>' +
        '<div class="row wrap answer-actions">' + btn('keepAnswer', 0, 'Keep query and answer', 'plain') +
        (notebook ? btn('jupyter', 0, 'Download for Jupyter', 'plain', 'Save the query and workspace address in a Python notebook. No credentials or results are included.') : '')
      if ('boolean' in answer) {
        results.innerHTML = kept + '</div><p><strong>' + h(String(answer.boolean)) + '</strong> · ' +
          queryLabel() + '</p>'
        noticeEdit()
        return
      }
      const cols = answer.head.vars,
        rows = answer.results.bindings
      latestQuery = unique(
        rows
          .flatMap((row) =>
            (row.s && row.p && row.o ? [row.s, row.o] : Object.values(row))
              .filter((t) => t.type === 'uri')
              .map((t) => idByIRI.get(t.value)),
          )
          .filter((i) => i != null),
      ).slice(0, 15)
      const previous = inTab ? start > 0 && !!localIndex : recent.previous
      const next = inTab ? !!data.more && !!localIndex : recent.next || !!data.cursor
      const pages = inTab && (previous || next) ? Math.ceil(total / 100) : 0
      const jump = pages > 2
        ? '<form id="goToPage"><label>Page <input type="number" id="pageNumber" inputmode="numeric" ' +
          'min="1" required max="' + pages + '" value="' + (start / 100 + 1) + '" /></label> of ' +
          num(pages) + '<button class="plain" type="submit">Go</button></form>'
        : ''
      const count = start || previous || next
        ? 'Rows ' + num(start + 1) + '–' + num(start + rows.length) + (total != null ? ' of ' + num(total) : '')
        : rows.length + (data.truncated ? ' displayed' : ' of ' + num(total)) + ' rows'
      results.innerHTML =
        kept +
        (latestQuery.length
          ? btn(
              'plotQuery',
              0,
              latestQuery.length === 1
                ? 'Graph this resource'
                : 'Graph first ' + latestQuery.length + ' resources',
              'primary',
            )
          : '') +
        '</div>' +
        (data.truncated && !next ? empty('Partial result. Narrow the query to inspect more rows.') : '') +
        (inTab && !next && start + rows.length < total ? empty('This result is too large to keep for paging. Narrow the query.') : '') +
        '<div class="row wrap answer-pages"><span id="pageRange" tabindex="-1">' + count +
        ' · ' + queryLabel() + '</span>' +
        (previous ? btn('answerPage', -1, 'Previous page', 'plain') : '') +
        (next ? btn('answerPage', 1, 'Next page', 'plain') : '') +
        jump + '</div>' +
        (cols.length > 2 && rows.length
          ? '<label class="compare-columns"><input id="compareColumns" type="checkbox"' +
            (compareColumns ? ' checked' : '') + '> Compare in columns</label>'
          : '') +
        '<div class="scroll bindings' + (compareColumns ? '' : ' by-row') + '">' +
        '<table role="table"><thead role="rowgroup"><tr role="row">' +
        cols.map(c => '<th role="columnheader" scope="col">' + h(c) + '</th>').join('') +
        '</tr></thead><tbody role="rowgroup">' +
        rows.map((row, i) =>
          '<tr role="row" data-row="Row ' + num(start + i + 1) + '">' +
          cols.map(c => '<td role="cell" data-var="?' + h(c) + '"><div>' + answerCell(row[c]) + '</div></td>').join('') +
          '</tr>').join('') +
        '</tbody></table></div>'
      noticeEdit()
      if (message) {
        const warning = document.createElement('p')
        warning.textContent = message
        results.prepend(warning)
      }
      if (start || message || recent.next) $('pageRange')?.focus({ preventScroll: true })
    }
    // Only a retained, immutable answer has a known last page and can
    // move directly to a distant block without evaluating the query again.
    listen('submit', (event) => {
      if (event.target.id !== 'goToPage') return
      event.preventDefault()
      if (!inTab || !localIndex || !observed || job) return
      const number = $('pageNumber').valueAsNumber
      if (!Number.isSafeInteger(number) || number < 1 || number > Math.ceil(observed.data.total / 100)) return
      const target = (number - 1) * 100
      if (target !== observed.start) run(1, target)
      else $('pageRange').focus()
    })
    function run(direction = 0, jumpStart) {
      const results = $('results')
      if (job) {
        if (direction) return
        const previous = observed
        finish(true, !previous)
        if (previous) showAnswer(previous, 'Stopped. The previous page is still here.')
        else results.textContent = 'Stopped displaying results.'
        return
      }
      const text = $('query').value
      if (direction && (!observed || observed.text !== text)) return
      if (direction && !inTab && recent.move(direction < 0)) {
        showAnswer(recent.current)
        return
      }
      const prior = direction ? observed : null
      const cursor = prior?.data.cursor
      if (prior && (inTab ? !localIndex : !cursor || direction < 0)) return
      const start = !prior ? 0 : jumpStart ?? (direction > 0
        ? prior.start + prior.data.answer.results.bindings.length : Math.max(0, prior.start - 100))
      if (!prior) finish(false)
      results.innerHTML =
        '<p>Querying ' + queryLabel() + '… ' + btn('stop', 0, 'Stop', 'plain') + '</p>'
      const warm = !!localIndex
      let nquads
      if (inTab && !warm) {
        try {
          nquads = local ? R.map(nq).join('\n') + '\n' : selection()
        } catch (error) {
          results.textContent = error.message
          return
        }
      }
      const current = inTab
        ? (localIndex ??= startWorker())
        : {}
      job = current
      const active = () => job === current && !listeners.signal.aborted
      function failed(message) {
        if (!active()) return
        finish(true, !prior)
        if (prior) showAnswer(prior, message + ' The previous page is still here. Run again for a fresh result.')
        else results.textContent = message
      }
      job.onmessage = ({ data }) => {
        if (!active()) return
        if (data.error) return failed(data.error)
        const page = { text, start, at: inTab && prior ? prior.at : new Date().toISOString(), data }
        if (!inTab) {
          try {
            recent.show(page)
          } catch (e) {
            return failed(e.message)
          }
        }
        finish(false, false)
        showAnswer(page)
      }
      job.onerror = (e) => failed(e.message || 'The local query worker could not start.')
      runTimer = setTimeout(() => failed('Query stopped after 16 seconds. Try a narrower pattern.'), 16000)
      if (!inTab) {
        options
          .read(text, 100, cursor)
          .then((answer) => {
            if (!active()) return
            const truncated = !!answer.cursor || answer.warnings.some((x) => /truncat/i.test(x))
            current.onmessage({
              data: {
                answer,
                cursor: answer.cursor,
                total: truncated ? undefined : start + answer.results.bindings.length,
                truncated,
              },
            })
          })
          .catch((e) => failed(String(e)))
      } else if (prior) current.postMessage({ page: start })
      else current.postMessage(warm ? { text } : { text, nquads, size: R.length })
    }
    let reader = false,
      cy = null,
      positions = new Map(),
      selected = [],
      camera = null,
      undo = [],
      forward = [],
      muted = new Set()
    let ordering = 'spread',
      latestHits = [],
      latestQuery = [],
      truncated = false
    const MAX = 80
    const color = ['#387963', '#ac6640', '#606da4', '#a35f74', '#90732f', '#457994', '#626969']
    function kind(i) {
      const a = types(i)
      return a.find((t) => !['prov:Entity', 'owl:Thing', 'rdfs:Resource'].includes(key(t))) ?? a[0]
    }
    function hue(i) {
      const k = kind(i)
      return k === undefined ? color[6] : color[([...byT.keys()].indexOf(k) + 1) % 6]
    }
    function sync() {
      if (!cy) return
      cy.nodes().forEach((n) => positions.set(+n.id(), { ...n.position() }))
      camera = { zoom: cy.zoom(), pan: { ...cy.pan() } }
    }
    function destroy() {
      if (cy) {
        sync()
        cy.destroy()
        cy = null
      }
    }
    function snapshot() {
      sync()
      return { nodes: [...positions], selected: [...selected], camera, muted: [...muted] }
    }
    function checkpoint() {
      undo.push(snapshot())
      if (undo.length > 40) undo.shift()
      forward = []
    }
    function restore(board) {
      destroy()
      positions = new Map(board.nodes)
      selected = [...board.selected]
      camera = board.camera
      muted = new Set(board.muted)
      if (selected.length) state.subject = selected[0]
      visit({ view: 'canvas' }, true)
    }
    function writeView() {
      const b = snapshot()
      const obj = {
        format: 'sophia-explorer/1',
        dataset: P.title,
        scope: state.scope < 0 ? null : G[state.scope][1],
        nodes: b.nodes.map(([i, { x, y }]) => [nt(i), x, y]),
        selected: selected.map(nt),
        muted: [...muted].map(nt),
        camera: b.camera,
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = 'Explorer view.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    async function readView(file) {
      try {
        if (file.size > 16000000) throw Error('Choose a view up to 16 MB.')
        const b = JSON.parse(await file.text())
        if (listeners.signal.aborted) return
        if (
          b?.format !== 'sophia-explorer/1' ||
          !Array.isArray(b.nodes) ||
          !Array.isArray(b.selected) ||
          !Array.isArray(b.muted) ||
          b.nodes.length > MAX ||
          b.selected.length > MAX ||
          b.muted.length > T.length
        )
          throw Error('Unsupported view or too many resources.')
        const lookup = new Map()
        for (let i = 0; i < T.length; i++) if (!lit(i)) lookup.set(nt(i), i)
        const index = (s) => {
          const i = lookup.get(s)
          if (i == null || lit(i))
            throw Error('This view refers to resources outside the loaded dataset. Open the matching RDF first.')
          return i
        }
        const val = (n) => {
          if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw Error('Invalid view position.')
          return n
        }
        const scope = b.scope === null ? -1 : G.findIndex((x) => x[1] === b.scope)
        if (scope === -1 && b.scope !== null) throw Error('The named graph is unavailable.')
        const nodes = b.nodes.map(([s, x, y]) => [index(s), { x: val(x), y: val(y) }])
        const selected = b.selected.map(index).filter((i) => nodes.some((n) => n[0] === i))
        const camera = b.camera
          ? { zoom: val(b.camera.zoom), pan: { x: val(b.camera.pan.x), y: val(b.camera.pan.y) } }
          : null
        const board = { nodes, selected, camera, muted: b.muted.map(index) }
        destroy()
        undo = []
        forward = []
        state.scope = scope
        state.pin = null
        restore(board)
      } catch (e) {
        if (!listeners.signal.aborted) show(e.message)
      }
    }
    async function loadRdf(files, add = false) {
      if (reader || !files.length) return
      reader = true
      show('Opening in this tab…')
      try {
        if (!add && files.length === 1 && files[0].name.toLowerCase().endsWith('.sophia.json')) {
          const entries = await readNotebook(files[0])
          if (!listeners.signal.aborted) {
            mergeFindings(book, entries)
            notebook()
          }
          return
        }
        const input = await readFiles(files, listeners.signal, add ? { name: localTitle, dataset } : undefined)
        if (listeners.signal.aborted) return
        dispose()
        boot(input.dataset, input.name)
      } catch (err) {
        if (!listeners.signal.aborted) show(err.message)
      } finally {
        reader = false
      }
    }
    $('second').accept = collection ? '.json,.csv,.tsv' : '.ttl,.nt,.nq,.trig'
    for (const field of ['file', 'second'])
      $(field).onchange = (e) => {
        const files = Array.from(e.target.files)
        e.target.value = ''
        void loadRdf(files, field === 'second')
      }
    $('board').onchange = (e) => {
      const file = e.target.files[0]
      if (file) readView(file)
      e.target.value = ''
    }
    const neighbor = (j, i) => (R[j][0] === i ? R[j][2] : R[j][0])
    const edgesAt = (i) => unique([...out(i), ...inc(i)]).filter((j) => !lit(R[j][2]))
    const linksAt = (i) => edgesAt(i).filter((j) => R[j][1] !== rdfType && !muted.has(R[j][1]))
    const drawn = () => [...positions.keys()].filter((i) => termSet.has(i))
    function onBoard() {
      const pool = new Set(drawn())
      return [...pool].flatMap((i) => out(i).filter((j) => pool.has(R[j][2]) && !muted.has(R[j][1])))
    }
    function addNodes(ids, center = state.subject) {
      sync()
      const wanted = unique(ids.filter((i) => i != null && !lit(i) && !positions.has(i)))
      const add = wanted.slice(0, Math.max(0, Math.min(15, MAX - positions.size)))
      truncated = add.length < wanted.length
      const origin = positions.get(center) || { x: 0, y: 0 }
      let a = 0
      for (const i of add) {
        let pos = { x: origin.x, y: origin.y }
        while ([...positions.values()].some((p) => Math.abs(p.x - pos.x) < 162 && Math.abs(p.y - pos.y) < 104)) {
          const angle = a * 2.4 + 0.16,
            r = Math.sqrt(++a) * 108
          pos = { x: origin.x + Math.cos(angle) * 1.29 * r, y: origin.y + Math.sin(angle) * r }
        }
        positions.set(i, pos)
      }
      if (add.length) camera = null
      if (truncated)
        show('Added ' + add.length + ' of ' + wanted.length + ' new nodes. Limit 15 per step, 80 on canvas.')
    }
    function stage(ids, replace = false, scope = state.scope) {
      checkpoint()
      destroy()
      if (replace) {
        positions.clear()
        muted.clear()
        camera = null
      }
      state.scope = scope
      index()
      addNodes(ids)
      selected = ids.filter((i) => positions.has(i) && termSet.has(i)).slice(0, 1)
      if (selected.length) state.subject = selected[0]
      visit({ view: 'canvas' })
    }
    function expand(mode = '*') {
      if (!selected.length) {
        show('Select a node to expand.')
        return
      }
      checkpoint()
      destroy()
      const more = selected.flatMap((i) =>
        edgesAt(i)
          .filter((j) => {
            const [s, p] = R[j]
            return mode === '*' ? p !== rdfType && !muted.has(p) : (s === i ? 'o' : 'i') + p === mode
          })
          .map((j) => neighbor(j, i)),
      )
      if (mode !== '*') muted.delete(+mode.slice(1))
      if (more.every((i) => positions.has(i))) show('All matching neighbors are already on the canvas.')
      addNodes(more, selected[0])
      render()
    }
    function hide(keep) {
      checkpoint()
      destroy()
      for (const i of positions.keys()) if (keep !== selected.includes(i)) positions.delete(i)
      if (!keep) selected = []
      camera = null
      render()
    }
    function pathView() {
      const ids = state.pin != null && selected.length === 1 ? [state.pin, selected[0]] : selected
      if (ids.length !== 2 || ids[0] === ids[1]) {
        show('Shift-select two nodes, or pin one and select a second.')
        return
      }
      const edges = path(...ids)
      if (!edges.length) {
        show('No path found within five steps in this scope.')
        return
      }
      checkpoint()
      destroy()
      const chain = [ids[0], ...edges.map((t) => t[1])]
      positions = new Map(chain.map((i, k) => [i, { x: k * 205, y: k % 2 ? 120 : 0 }]))
      for (const [j] of edges) muted.delete(R[j][1])
      selected = ids.slice()
      camera = null
      render()
      show(edges.length + ' steps · all links among these nodes are visible')
    }
    function canvas() {
      return (
        '<div class="boardBar row">' +
        btn('undo', 0, '↶', 'plain', 'Undo canvas changes') +
        btn('redo', 0, '↷', 'plain', 'Redo canvas changes') +
        '<span class="sep"></span>' +
        btn('expand', '*', 'Expand', 'primary') +
        btn('trace', 0, 'Path', 'plain', 'Shift-select two nodes') +
        btn('hide', 0, 'Hide', 'plain') +
        btn('isolate', 0, 'Isolate', 'plain') +
        '<span class="spacer"></span>' +
        btn('layout', 0, 'Arrange', 'plain') +
        btn('fit', 0, 'Fit', 'plain') +
        btn('blank', 0, 'Clear', 'plain') +
        '</div>' +
        '<div class="plot"><div id="cy" role="region" aria-label="Interactive graph. Use the index and table for keyboard navigation."></div>' +
        (!drawn().length
          ? '<div class="emptyCanvas"><h2>Start with a resource</h2><p>Find one by name or paste its IRI. Select a result to bring it here.</p>' +
            btn('browse', 'subjects', 'Browse subjects', 'primary') +
            '</div>'
          : '') +
        '<div class="under">' +
        btn('zoom', -1, '−', 'plain', 'Zoom out') +
        btn('zoom', 1, '+', 'plain', 'Zoom in') +
        '</div></div>' +
        '<div class="boardFoot row">' +
        btn('canvasTable', 0, drawn().length + ' nodes · ' + onBoard().length + ' statements ↗', 'link') +
        '<div class="spacer"></div><span>Drag to move · Shift to select · Double-click to expand</span></div>'
      )
    }
    function inspector() {
      selected = selected.filter((i) => termSet.has(i) && positions.has(i))
      const i = selected[0]
      let html = ''
      if (state.pin != null)
        html +=
          '<div class="row">' +
          meta('Pinned') +
          '<span class="spacer"></span>' +
          btn('pin', state.pin, 'Unpin', 'plain') +
          '</div>' +
          go(state.pin) +
          '<hr>'
      if (selected.length > 1) {
        html +=
          meta(selected.length + ' selected') +
          '<h2>Selection</h2>' +
          selected.map((n) => btn('focus', n, h(cut(label(n), 46)), 'line')).join('') +
          (selected.length === 2
            ? '<p>' +
              btn('trace', 0, 'Trace shortest path', 'primary') +
              '</p>' +
              empty('Search up to five steps in either direction. Excludes type and motivation links.')
            : '') +
          '<hr>'
      } else if (i != null) {
        const links = groups(edgesAt(i), (j) => (R[j][0] === i ? 'o' : 'i') + R[j][1])
        html +=
          meta('Inspector') +
          '<h2>' +
          h(cut(label(i), 100)) +
          '</h2>' +
          types(i)
            .slice(0, 4)
            .map((t) => btn('type', t, h(key(t)), 'tag clickable', v(t)))
            .join(' ') +
          '<div class="iri">' +
          btn('iri', i, h(nt(i)), 'mono', 'Copy identifier') +
          '</div>' +
          '<div class="row wrap">' +
          btn('detail', i, 'Inspect ' + unique([...out(i), ...inc(i)]).length + ' links ↗', 'primary') +
          btn('pin', i, state.pin === i ? 'Unpin' : 'Pin', 'plain') +
          '</div>' +
          prose(i) +
          '<hr>' +
          meta('Expand by predicate') +
          [...links]
            .sort((a, b) => b[1].length - a[1].length)
            .map(([k, js]) =>
              btn(
                'expand',
                k,
                '<span>' +
                  (k[0] === 'o' ? '→ ' : '← ') +
                  h(key(+k.slice(1))) +
                  '</span>' +
                  count(unique(js.map((j) => neighbor(j, i))).length),
                'line',
                v(+k.slice(1)),
              ),
            )
            .join('') +
          (!links.size ? empty('No resource links here.') : '') +
          '<hr>'
      }
      const on = new Set(drawn()),
        available = groups(
          [...on].flatMap((i) => out(i).filter((j) => on.has(R[j][2]))),
          (j) => R[j][1],
        )
      html +=
        meta('Visible relationships') +
        [...available]
          .map(([p, js]) =>
            btn(
              'mute',
              p,
              '<span>' + (muted.has(p) ? '○ ' : '● ') + h(key(p)) + '</span>' + count(js.length),
              muted.has(p) ? 'line dim' : 'line',
              v(p),
            ),
          )
          .join('') +
        '<hr>' +
        meta('Canvas nodes') +
        drawn()
          .map((n) =>
            btn(
              'focus',
              n,
              '<span><i class="dot" style="background:' + hue(n) + '"></i>' + h(cut(label(n), 40)) + '</span>',
              selected.includes(n) ? 'active line' : 'line',
            ),
          )
          .join('')
      $('rail').innerHTML = html
    }
    function fitBoard() {
      if (!cy || !cy.nodes().length) return
      cy.fit(cy.elements(), 44)
      if (cy.zoom() > 1.35) {
        cy.zoom(1.35)
        cy.center()
      }
      sync()
    }
    const shellHost = app.getRootNode().host
    const theme = new MutationObserver(() => {
      if (cy) cy.style(canvasStyle())
    })
    if (shellHost) theme.observe(shellHost, { attributes: true, attributeFilter: ['data-dark'] })
    listeners.signal.addEventListener('abort', () => theme.disconnect(), { once: true })
    function canvasStyle() {
      const dark = shellHost?.hasAttribute('data-dark')
      return [
        {
          selector: 'node',
          style: {
            'background-color': 'data(hue)',
            width: 38,
            height: 38,
            label: 'data(label)',
            'text-valign': 'bottom',
            'text-margin-y': 8,
            color: dark ? '#f7f6f1' : '#213438',
            'font-size': 14,
            'font-weight': 600,
            'font-family': 'Arial',
            'text-wrap': 'wrap',
            'text-max-width': 156,
            'border-width': 3,
            'border-color': dark ? '#0c1011' : '#f7f6f1',
            'text-background-color': dark ? '#0c1011' : '#f7f6f1',
            'text-background-opacity': 0.94,
            'text-background-padding': 2,
          },
        },
        {
          selector: 'edge',
          style: {
            'curve-style': 'bezier',
            'control-point-step-size': 75,
            width: 1.6,
            'line-color': dark ? '#a9aaa7' : '#546364',
            'target-arrow-color': dark ? '#a9aaa7' : '#546364',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 1.1,
            label: 'data(label)',
            'text-rotation': 'autorotate',
            color: dark ? '#cdcdc9' : '#415154',
            'font-size': 12,
            'font-family': 'Arial',
            'text-background-color': dark ? '#0c1011' : '#f7f6f1',
            'text-background-opacity': 1,
            'text-background-padding': 3,
          },
        },
        {
          selector: 'node:selected',
          style: {
            'border-color': dark ? '#f7f6f1' : '#213438',
            'border-width': 3,
            'background-color': dark ? '#0c1011' : '#f7f6f1',
            'outline-width': 7,
            'outline-color': dark ? '#343737' : '#d4d4ce',
            'outline-opacity': 0.92,
            width: 44,
            height: 44,
            'font-size': 16,
            color: dark ? '#f7f6f1' : '#213438',
          },
        },
        {
          selector: 'edge:selected',
          style: {
            'line-color': dark ? '#c68674' : '#9b442e',
            'target-arrow-color': dark ? '#c68674' : '#9b442e',
            width: 3,
          },
        },
      ]
    }
    async function paint() {
      const container = $('cy')
      if (!cytoscape) {
        container.setAttribute('aria-busy', 'true')
        try {
          cytoscape = (await import('cytoscape')).default
        } catch {
          if (!listeners.signal.aborted && container === $('cy'))
            container.textContent = 'Could not load the graph renderer. Reopen Canvas to try again.'
          return
        } finally {
          container.removeAttribute('aria-busy')
        }
        if (listeners.signal.aborted || container !== $('cy')) return
      }
      const edges = onBoard(),
        bundles = [...groups(edges, (j) => R[j].slice(0, 3).join()).values()],
        shown = bundles.slice(0, 400)
      const data = drawn().map((i) => ({
        data: { id: String(i), label: cut(label(i), 33), hue: hue(i) },
        position: positions.get(i),
      }))
      cy = cytoscape({
        container: $('cy'),
        layout: { name: 'preset', fit: false },
        minZoom: 0.09,
        maxZoom: 3.5,
        boxSelectionEnabled: true,
        elements: [
          ...data,
          ...shown.map(([j, ...rest]) => ({
            data: {
              id: 'e' + j,
              source: String(R[j][0]),
              target: String(R[j][2]),
              label: cut(readable(R[j][1]).toLowerCase(), 25) + (rest.length ? ' ×' + (1 + rest.length) : ''),
            },
          })),
        ],
        style: canvasStyle(),
      })
      selected.forEach((i) => cy.getElementById(String(i)).select())
      if (camera) {
        cy.zoom(camera.zoom)
        cy.pan(camera.pan)
      } else fitBoard()
      if (shown.length < bundles.length)
        show('Drawing the first 400 edges. Use the table for all ' + edges.length + '.')
      const instance = cy
      cy.on('select unselect', 'node', () => {
        queueMicrotask(() => {
          if (cy !== instance) return
          selected = cy.$('node:selected').map((n) => +n.id())
          if (selected.length) {
            state.subject = selected[0]
            history.replaceState(state, '')
            sidebar()
          }
          inspector()
        })
      })
      cy.on('tap', 'edge', (e) => {
        const j = +e.target.id().slice(1),
          js = shown.find((set) => set[0] === j)
        if (js.length === 1) inspect(j)
        else modal('One relationship · ' + js.length + ' graphs', js.map((row) => triple(row)).join(''))
      })
      cy.on('dbltap', 'node', (e) => {
        selected = [+e.target.id()]
        expand()
      })
      cy.on('grab', 'node', checkpoint)
      cy.on('free', 'node', sync)
    }
    function canvasAction(act, id, i) {
      if (!cy && ['focus', 'zoom', 'layout'].includes(act)) return
      switch (act) {
        case 'openRdf':
          $('file').click()
          break
        case 'loadBoard':
          if (!R.length) {
            show('Load named graphs first.')
            break
          }
          $('board').click()
          break
        case 'saveBoard':
          if (!R.length) {
            show('Load named graphs first.')
            break
          }
          writeView()
          if (!positions.size) show('Saved the scope with an empty canvas. Use Notebook to save findings.')
          break
        case 'canvasTable':
          visit({ view: 'table', filter: ['canvas'] })
          break
        case 'detail':
          visit({ view: 'resource', subject: i })
          break
        case 'focus':
          cy.nodes().unselect()
          cy.getElementById(String(i)).select()
          cy.center(cy.getElementById(String(i)))
          break
        case 'expand':
          expand(id)
          break
        case 'hide':
        case 'isolate':
          if (selected.length) hide(act === 'isolate')
          else show('Select at least one node.')
          break
        case 'blank':
          checkpoint()
          destroy()
          positions.clear()
          camera = null
          muted.clear()
          selected = []
          render()
          break
        case 'undo':
        case 'redo': {
          const a = act === 'undo' ? undo : forward,
            b = a === undo ? forward : undo
          if (a.length) {
            b.push(snapshot())
            restore(a.pop())
          } else show('Nothing to ' + act)
          break
        }
        case 'zoom':
          cy.zoom({
            level: cy.zoom() * (i < 0 ? 0.8 : 1.25),
            renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
          })
          break
        case 'fit':
          fitBoard()
          break
        case 'layout':
          checkpoint()
          cy.layout({
            name: ordering === 'spread' ? 'cose' : 'circle',
            padding: 36,
            animate: false,
            nodeRepulsion: () => 150000,
            idealEdgeLength: () => 175,
            nodeDimensionsIncludeLabels: true,
          }).run()
          ordering = ordering === 'spread' ? 'circle' : 'spread'
          fitBoard()
          break
        case 'trace':
          pathView()
          break
        case 'mute':
          checkpoint()
          if (muted.has(i)) muted.delete(i)
          else muted.add(i)
          render()
          break
        case 'plotQuery':
          stage(latestQuery, true, -1)
          break
        case 'plotHits':
          stage(latestHits, true)
          break
        case 'plotOne':
          stage([i])
          break
      }
    }

    const pairG = [0, comparison?.rightStart ?? 1]
    const comparePair = compareGraphs(R)
    let valuePairs = [],
      previousValues
    function values(diff) {
      if (previousValues !== diff) {
        valuePairs = changedValues(R, diff)
        previousValues = diff
      }
      if (!valuePairs.length)
        return (
          empty(
            diff.added.length || diff.removed.length
              ? 'No different values on a common property. Check Added and Removed for properties missing on one side.'
              : 'The two graphs have the same statements.',
          ) +
          (study
            ? '<div class="valueSides">' +
              diff.shared
                .filter(([j]) => key(R[j][1]) === 'dct:date')
                .flatMap((js) => js.map((j) => side([j])))
                .join('') +
              '</div>'
            : '')
        )
      function side(js) {
        const g = R[js[0]][3]
        const ref = study?.references[g]
        return (
          '<div class="valueSide"><div class="meta">' +
          mark(g) +
          h(G[g][0]) +
          '</div>' +
          js
            .slice(0, 12)
            .map((j) => {
              const o = R[j][2]
              return (
                '<div class="value">' +
                (lit(o) ? '<span>' + h(cut(v(o), 430)) + '</span>' : go(o)) +
                ' ' +
                btn(
                  'inspect',
                  j,
                  study ? 'Inspect' : h(attrs(o)) + ' ↗',
                  'link',
                  'Inspect the statement and its exact RDF terms',
                ) +
                '</div>'
              )
            })
            .join('') +
          (js.length > 12
            ? '<p class="caption">' +
              num(js.length - 12) +
              ' more values · all are included when you keep the sets.</p>'
            : '') +
          (ref
            ? '<p>' +
              h(ref.text) +
              '</p><a target="_blank" rel="noopener noreferrer" href="' +
              h(sourceURL(ref.url)) +
              '">Open source ↗</a>'
            : '') +
          '</div>'
        )
      }
      return paged(
        valuePairs,
        ({ left, right }, i) => {
          const [s, p] = R[left[0]]
          return (
            '<article class="valuePair glass"><div class="row wrap">' +
            go(s) +
            '<span aria-hidden="true"> → </span>' +
            go(p, verb(p)) +
            '<div class="spacer"></div>' +
            btn(
              'keepValues',
              state.page * 10 + i,
              left.length + right.length === 2 ? 'Keep both values' : 'Keep both sets',
              'primary',
            ) +
            '</div><div class="valueSides">' +
            side(left) +
            side(right) +
            '</div></article>'
          )
        },
        10,
      )
    }
    function compare() {
      if (G.length < 2)
        return (
          '<h1>Compare graphs</h1>' +
          (canAdd
            ? '<p>Compare this graph with a second RDF file. Your original files stay on your device.</p>' +
              btn('addFile', 0, 'Open a second RDF file', 'primary')
            : empty('Choose two named graphs or open two local RDF files to compare statements.'))
        )
      const select = (k, word) =>
        '<label>' +
        word +
        '<select id="g' +
        k +
        '">' +
        G.map(
          ([name, s], g) =>
            '<option title="' +
            h(s) +
            '" value="' +
            g +
            '" ' +
            (pairG[k] === g ? 'selected' : '') +
            '>' +
            h(cut(name, 55)) +
            '</option>',
        ).join('') +
        '</select></label>'
      const [left, right] = pairG
      const diff = comparePair(left, right)
      const tab = state.tab === 'values' || Object.hasOwn(diff, state.tab) ? state.tab : 'added'
      return (
        (study
          ? '<div class="reading-room date-study">' +
            meta('A letter · three records') +
            '<h1>' +
            h(study.title) +
            '</h1><p>Two pages of the same 1858 paper date one letter differently. Choose <b>Letter 2136</b> to check the editors’ reading.</p>'
          : '<h1>Compare graphs</h1><p>Compare exact RDF statements in two loaded graphs, independent of the sidebar selection.</p>') +
        (canAdd ? btn('addFile', 0, 'Add a second file', 'plain') : '') +
        (comparison && !collection
          ? '<details class="fileOrigins"><summary>File and graph names</summary><p>Default graphs and repeated graph names get separate local identifiers. Blank nodes stay distinct between files. Export uses these local names.</p>' +
            G.map(
              ([name, iri], g) =>
                '<p><strong>' +
                h(name) +
                '</strong> · ' +
                h(comparison.origins[g].graph || 'default graph') +
                '<br><code>' +
                h(iri) +
                '</code></p>',
            ).join('') +
            '</details>'
          : '') +
        (comparison ? btn('saveData', 0, 'Export N-Quads', 'plain') : '') +
        '<div class="row compare">' +
        select(0, 'Baseline') +
        '<span>' + sign('arrow-right') + '</span>' +
        select(1, 'Comparison') +
        '</div>' +
        (left === right
          ? empty('Choose two different graphs.')
          : '<div id="relations">' +
            btn('tab', 'values', 'Different values', tab === 'values' ? 'chosen' : '') +
            Object.entries({ removed: 'Removed', shared: 'Shared', added: 'Added' })
              .map(([k, name]) => btn('tab', k, name + ' ' + count(diff[k].length), k === tab ? 'chosen' : ''))
              .join('') +
            '</div>' +
            '<div class="caption">' +
            (tab === 'values'
              ? study
                ? 'Dates and names are normalized. Open the sources to check the wording.'
                : 'Same subject and property, different sets of values. Either record may have several valid values.'
              : tab === 'shared'
                ? 'Each match appears twice below so you can inspect both sources.'
                : 'Only in ' + h(G[tab === 'removed' ? left : right][0]) + '.') +
            '</div>' +
            (tab === 'values'
              ? values(diff)
              : paged(
                  diff[tab],
                  (js) => '<div class="diff ' + tab + '">' + js.map((j) => triple(j)).join('') + '</div>',
                  20,
                ))) +
        (study
          ? '<div class="row wrap studyFoot">' +
            btn('saveData', 0, 'Download N-Quads', 'plain') +
            '<span class="caption">Source links and page references travel with each kept value.</span></div></div>'
          : '')
      )
    }
    listen('change', (e) => {
      if (!['g0', 'g1'].includes(e.target.id)) return
      pairG[Number(e.target.id[1])] = Number(e.target.value)
      visit({ view: 'compare', tab: state.tab }, true)
    })

    const defaultSearch = $('search').placeholder
    function render() {
      finish()
      destroy()
      index()
      const onShelf = state.view === 'routes' || state.view === 'sources' || (!!study && state.view === 'compare')
      sidebar(onShelf)
      $('layout').classList.toggle('library', onShelf)
      $('search').placeholder =
        state.view === 'reports' ? 'Filter reports' : state.view === 'sources' ? 'Filter sources' : defaultSearch
      const board = state.view === 'canvas'
      $('layout').classList.toggle('canvas', board)
      if (board) inspector()
      else if (!onShelf) rail()
      if ($('search').value !== state.q) $('search').value = state.q
      $('main').innerHTML = {
        sources: () => collectionView(state.shelf, state.q, state.page),
        explore,
        reports: reportList,
        valueSources: () => panel.comparison(compared(), scopeTitle(), reports),
        report: () => panel.show(reports, state.report),
        routes,
        connections,
        sideBySide,
        compareTexts,
        resource,
        catalog,
        table,
        query,
        canvas,
        compare,
      }[state.view]()
      if (state.view === 'explore' && state.relationText && $('relfilter')) {
        $('relfilter').value = state.relationText
        $('relfilter').dispatchEvent(new Event('input', { bubbles: true }))
      }
      const firstTitle = $('main').querySelector('h1')
      if (firstTitle) {
        firstTitle.id = 'viewHeading'
        $('main').setAttribute('aria-labelledby', 'viewHeading')
      } else $('main').removeAttribute('aria-labelledby')
      if (board) paint()
      $('main').scrollTop = 0
      $('rail').scrollTop = 0
      $('layout').scrollTop = 0
    }
    const scrolls = new WeakMap()
    function recordScroll() {
      const at = visits.at(-1)
      if (at) scrolls.set(at, [$('main').scrollTop, $('rail').scrollTop, $('layout').scrollTop])
    }
    function restoreScroll() {
      const at = scrolls.get(state)
      if (at) [$('main').scrollTop, $('rail').scrollTop, $('layout').scrollTop] = at
    }
    function visit(update, replace = false) {
      recordScroll()
      state = { ...state, page: 0, q: '', tab: 'all', filter: null, relationText: '', ...update }
      history[replace ? 'replaceState' : 'pushState'](state, '')
      $('index').classList.remove('show')
      const fromSearch = app.getRootNode().activeElement === $('search')
      render()
      if (!fromSearch && !$('dialog').open) $('main').focus({ preventScroll: true })
    }
    async function copy(s) {
      try {
        await navigator.clipboard.writeText(s)
        show('Copied')
      } catch {
        modal('Copy text', '<textarea readonly>' + h(s) + '</textarea>')
        $('dialog').querySelector('textarea').select()
      }
    }
    listen('click', (e) => {
      const b = e.target.closest('button[data-act]')
      if (!b) return
      const { act, id } = b.dataset,
        i = Number(id)
      if (!act.startsWith('copy')) $('dialog').close()
      switch (act) {
        case 'routes': {
          const pinned = state.pin
          const start = pinned ?? (id !== '' ? i : null)
          const end = id !== '' && start !== i ? i : null
          requestRoute(id === '' && pinned == null ? {} : { start, end }, start == null ? 'start' : 'end')
          break
        }
        case 'changePoint':
          requestRoute({ [id]: null }, id)
          break
        case 'endpoint': {
          const [side, point] = id.split(',')
          requestRoute({ [side]: Number(point) }, side === 'start' ? 'end' : 'start')
          break
        }
        case 'mailScope':
          requestRoute({ via: id })
          break
        case 'swapPoints':
          requestRoute({ start: state.journey.end, end: state.journey.start })
          break
        case 'keepRoute':
        case 'drawRoute':
          onRoute(id.split(',').map(Number), act === 'drawRoute')
          break
        case 'addFile':
          if (canAdd) $('second').click()
          break
        case 'tools':
          modal(
            'Explorer tools',
            '<div class="row wrap">' +
              (local ? '' : btn('choose', 0, 'Choose graphs', 'plain')) +
              btn('openRdf', 0, 'Open file', 'plain') +
              (canAdd ? btn('addFile', 0, 'Add a second file', 'plain') : '') +
              btn('loadBoard', 0, 'Open view', 'plain') +
              btn('saveBoard', 0, 'Save view ' + sign('download'), 'plain') +
              btn('help', 0, 'About', 'plain') +
              '</div>',
          )
          break
        case 'keepReadings':
          keepReadings()
          break
        case 'reviewTexts':
          visit({ view: 'compareTexts', subject: i, word: '' })
          break
        case 'notebook':
          notebook()
          break
        case 'reports':
          visit({ view: 'reports' })
          break
        case 'recordReports':
        case 'rowReports':
          visit({ view: 'reports', filter: [act === 'recordReports' ? 'record' : 'row', i] })
          break
        case 'report':
          visit({ view: 'report', report: i })
          break
        case 'reportDescription':
        case 'reportRows':
          visit({ view: 'table', filter: ['report', i, act === 'reportRows' ? 'matches' : 'description'] })
          break
        case 'compareReport':
        case 'compareStatement':
          visit({ view: 'valueSources', valueOrigin: [act === 'compareReport' ? 'report' : 'statement', i] })
          break
        case 'valueReports':
          visit({ view: 'reports', filter: ['value', i] })
          break
        case 'valueAssertions':
          visit({ view: 'table', filter: ['value', i] })
          break
        case 'keepComparison': {
          const c = compared()
          if (!c) break
          keep(c.evidence, undefined, panel.question(c), scopeTitle(), panel.comparisonMethod(c))
          notebook()
          break
        }
        case 'queryDescriptions':
        case 'queryComparison':
          draft = act === 'queryDescriptions' ? compared()?.reportQuery : compared()?.query
          if (draft) visit({ view: 'query' })
          break
        case 'saveReport': {
          const r = reports.claims[i]
          keep(citations(r), undefined, panel.headline(r), scopeTitle(), panel.method(r))
          notebook()
          break
        }
        case 'testReport':
          draft = assertionQuery(reports.claims[i], dataset)
          if (draft) visit({ view: 'query' })
          break
        case 'keep':
          keep(id.split(',').map(Number))
          break
        case 'keepSource':
          keepRecords([i])
          break
        case 'passages':
          options.passages?.(collection?.pasted ? records : undefined)
          break
        case 'keepPair':
          keepRecords(state.shelf.selected)
          notebook()
          break
        case 'copyCitation':
          copy([citation(records[i]), records[i].url].filter(Boolean).join(' '))
          break
        case 'keepValues': {
          const pair = valuePairs[i]
          if (!pair) break
          const [s, p] = R[pair.left[0]]
          const values = (js) =>
            cut(
              js
                .slice(0, 4)
                .map((j) => cut(label(R[j][2]), 95))
                .join(', '),
              220,
            ) + (js.length > 4 ? '…' : '')
          const title = label(s) + ' · ' + verb(p) + ' · ' + values(pair.left) + ' ↔ ' + values(pair.right)
          const js = [...pair.left, ...pair.right]
          const graphs = pairG.map((g) => G[g][0]).join(' ↔ ')
          keep(js, undefined, title, graphs)
          notebook()
          break
        }
        case 'downloadEditions':
          saveFile(odyssey, odysseyFile, 'application/json')
          break
        case 'checkForms': {
          if (!inTab || checking || forms !== null) break
          formError = ''
          checking = new AbortController()
          $('formCheck').innerHTML = formNotice()
          $('formCheck').querySelector('button')?.focus()
          checkForms(T, checking.signal)
            .then(changes => {
              forms = changes
              indexChanges()
            })
            .catch(e => { formError = e.message })
            .finally(() => {
              checking = null
              if (listeners.signal.aborted || !$('formCheck')) return
              const restoreFocus = $('formCheck').contains(document.activeElement)
              $('formCheck').innerHTML = formNotice()
              if (restoreFocus) ($('formCheck').querySelector('button') ?? $('query'))?.focus()
            })
          break
        }
        case 'cancelForms':
          checking?.abort()
          break
        case 'indexForms':
          if (affected.length) visit({ view: 'table', filter: ['indexForms'], scope: -1 })
          break
        case 'saveForms':
          if (affected.length) saveFile(affected.map(j => nq(R[j])).join('\n') + '\n', 'Literal spellings.nq', 'application/n-quads')
          break
        case 'saveData':
          saveFile(R.map(nq).join('\n') + '\n', 'Sources.nq', 'application/n-quads')
          break
        case 'selectSource': {
          const selected = state.shelf.selected
          if (!selected.includes(i) && selected.length === 2) {
            show('Remove a selected title before choosing another.')
            break
          }
          const pos = $('main').scrollTop
          shelf(
            { selected: selected.includes(i) ? selected.filter((k) => k !== i) : [...selected, i] },
            state.page,
            true,
          )
          $('main').scrollTop = pos
          break
        }
        case 'allSources':
          shelf({ comparing: false })
          break
        case 'readCandidate':
          shelf({ selected: id.split(',').map(Number), comparing: true })
          break
        case 'readPair':
          shelf({ comparing: true })
          break
        case 'plainReading':
          shelf({ plain: !state.shelf.plain }, state.page, true)
          break
        case 'facet':
          shelf({ facet: id, item: undefined, listPage: 0 }, 0)
          break
        case 'facetItem':
          shelf({ item: state.shelf.item === i ? undefined : i }, 0)
          break
        case 'facetPage':
          shelf({ listPage: i }, state.page, true)
          break
        case 'drawRows':
          stage(unique(id.split(',').flatMap((j) => [R[j][0], R[j][2]])))
          break
        case 'copyRows':
          copy(
            id
              .split(',')
              .map((j) => nq(R[j]))
              .join('\n'),
          )
          break
        case 'beside':
          visit({ view: 'sideBySide', pin: i === state.subject ? state.pin : state.subject, subject: i })
          break
        case 'connect':
        case 'byOrigin':
          visit({ view: 'connections', filter: ['links', i, act === 'connect'] })
          break
        case 'follow': {
          const [p, rev, root] = id.split(',').map(Number)
          visit({ view: 'connections', subject: root, filter: ['links', p, !!rev, root, 1] })
          break
        }
        case 'reverse':
        case 'depth': {
          const [k, p, rev, root, d] = state.filter
          visit({
            view: 'connections',
            filter: [k, p, act === 'reverse' ? !rev : rev, root, act === 'depth' ? i : d],
          })
          break
        }
        case 'home':
          options.choose(false)
          break
        case 'choose':
          options.choose(true)
          break
        case 'back':
          if (visits.length > 1) {
            recordScroll()
            ahead.push(visits.pop())
            state = visits.at(-1)
            render()
            restoreScroll()
            directoryReturns.get(state)?.()
            directoryReturns.delete(state)
          } else if (local) options.choose(false)
          else options.results?.()
          break
        case 'forward':
          if (ahead.length) {
            recordScroll()
            state = ahead.pop()
            visits.push(state)
            render()
            restoreScroll()
          }
          break
        case 'view':
          if (id === 'sources') {
            visit({ view: 'sources', shelf: { ...state.shelf, comparing: false } })
            break
          }
          if (id === 'table' && state.view === 'canvas') {
            visit({ view: 'table', filter: ['canvas'] })
            break
          }
          if (
            id === 'canvas' &&
            state.view === 'resource' &&
            !positions.has(state.subject) &&
            termSet.has(state.subject)
          ) {
            stage([
              state.subject,
              ...linksAt(state.subject)
                .slice(0, 6)
                .map((j) => neighbor(j, state.subject)),
            ])
            break
          }
          visit({ view: id })
          break
        case 'scope':
        case 'graph':
          if (!R.length) break
          if (state.view === 'connections' || state.view === 'sideBySide') {
            visit({ ...state, scope: i, page: 0 })
            break
          }
          if (state.view === 'canvas') {
            destroy()
            camera = null
            visit({ scope: i })
            break
          }
          visit({
            scope: i,
            view: state.view === 'resource' ? 'resource' : 'explore',
          })
          break
        case 'directory':
          showRecords(directories[i])
          break
        case 'go':
          visit({ view: 'resource', subject: i, scope: termSet.has(i) ? state.scope : -1 })
          break
        case 'type':
          visit({ view: 'catalog', filter: ['type', i] })
          break
        case 'browse':
          if (!R.length) {
            options.choose()
            break
          }
          visit({ view: 'catalog', filter: [id] })
          break
        case 'predicate':
          visit({ view: 'table', filter: ['predicate', i] })
          break
        case 'tab':
          visit({ ...state, page: 0, tab: id })
          break
        case 'page':
          visit({ ...state, page: i })
          break
        case 'pin':
          visit({ ...state, pin: state.pin === i ? null : i })
          show(state.pin == null ? 'Unpinned' : 'Pinned · open a second resource')
          break
        case 'inspect':
          inspect(i)
          break
        case 'help':
          about()
          break
        case 'iri':
          copy(nt(i))
          break
        case 'copyQuad':
          copy(nq(R[i]))
          break
        case 'copyEndpoint':
          if (client?.isCurrent()) copy(client.endpoint)
          else show('The workspace changed. Reopen Explorer to connect.')
          break
        case 'jupyter':
          if (inTab || !observed || !client) break
          try {
            saveFile(client.notebook(observed.text, observed.at), 'Sophia query.ipynb', 'application/x-ipynb+json')
          } catch (error) {
            show(error.message)
          }
          break
        case 'queryTarget': {
          if (!canQueryHere || !$('query') || !['loaded', 'live'].includes(id)) break
          const next = id === 'loaded'
          if (next === inTab) break
          // Start the local draft with the live question. Switching back
          // restores the live draft, so private changes never cross over.
          const previous = $('query').value
          draft = otherDraft ?? previous
          otherDraft = previous
          inTab = next
          render()
          app.querySelector('[data-act=queryTarget][aria-pressed=true]')?.focus()
          break
        }
        case 'keepSelection':
          void keepHere()
          break
        case 'saveSelection':
          if (canQueryHere && inTab) {
            try {
              saveFile(selection(), partial ? 'Loaded sample.nq' : 'Loaded selection.nq', 'application/n-quads')
            } catch (error) {
              show(error.message)
            }
          }
          break
        case 'restoreRun':
          if (observed) {
            $('query').value = draft = observed.text
            noticeEdit()
            $('query').focus()
          }
          break
        case 'answerPage':
          run(i)
          break
        case 'keepAnswer':
          keepAnswer()
          break
        case 'queryHere':
          draft = termQuery(i)
          visit({ view: 'query' })
          break
        case 'example':
          draft = templates[id]
          render()
          break
        case 'run':
        case 'stop':
          run()
          break
        case 'copy':
          copy($('query').value)
          break
        default:
          canvasAction(act, id, i)
      }
    })
    $('toggle').onclick = () => $('index').classList.toggle('show')
    $('about').onclick = about
    $('search').oninput = (e) => {
      const q = e.target.value
      if (state.view === 'reports') {
        visit({ ...state, page: 0, q }, !!state.q)
        return
      }
      if (state.view === 'sources') {
        visit({ view: 'sources', q, shelf: { ...state.shelf, comparing: false } }, !!state.q)
        return
      }
      if (!R.length) {
        options.choose()
        return
      }
      visit(q ? { view: 'catalog', q, filter: ['search'] } : { view: 'explore' }, state.filter?.[0] === 'search')
    }
    listen('change', (e) => {
      if (e.target.id === 'compareColumns') {
        compareColumns = e.target.checked
        $('results').querySelector('.bindings')?.classList.toggle('by-row', !compareColumns)
      }
      if (e.target.id === 'via') requestRoute({ via: e.target.value })
      if (e.target.id === 'direction') requestRoute({ forward: e.target.value === 'forward' })
    })
    listen('focusin', (e) => {
      if (e.target.dataset.point) suggest(e.target)
    })
    listen('input', (e) => {
      if (e.target.dataset.point) suggest(e.target)
      if (e.target.id === 'intext') {
        state.word = e.target.value
        $('excerpts').innerHTML = excerpts(state.word)
      }
      if (e.target.id === 'query') {
        draft = e.target.value
        noticeEdit()
      }
      if (e.target.id === 'relfilter') {
        const q = fold(e.target.value.trim())
        state.relationText = e.target.value
        for (const item of $('relrows').children) {
          item.hidden = !fold(item.textContent + ' ' + item.title).includes(q)
        }
        $('nomatch').hidden = !!$('relrows').querySelector('button:not([hidden])')
      }
    })
    listen('keydown', (e) => {
      if (app.querySelector('dialog[open]')) return
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) {
        e.preventDefault()
        $('search').focus()
      }
      if (e.key === 'Escape') $('index').classList.remove('show')
      if (e.target.dataset.point && !e.isComposing && ['Enter', 'ArrowDown'].includes(e.key)) {
        const option = $('options-' + e.target.dataset.point).querySelector('button')
        e.preventDefault()
        if (e.key === 'Enter') option?.click()
        else option?.focus()
      }
      if (e.key === 'Enter' && !e.isComposing && e.target === $('search')) $('main').querySelector('.hit')?.click()
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target === $('query')) run()
    })

    if (G.some((g) => !g[1])) {
      templates.default = 'SELECT ?s ?p ?o WHERE { ?s ?p ?o } LIMIT 50'
      if (G.length === 1) draft = templates.default
    }
    dispose = () => {
      checking?.abort()
      destroy()
      finish()
      listeners.abort()
      clearTimeout(toastTimer)
      $('dialog')?.close()
    }
    index()
    history.pushState(state)
    render()
    $('main').focus({ preventScroll: true })
  }
  boot(data, options.localTitle)
  if (options.openFile) $('file').click()
  return () => dispose?.()
}
