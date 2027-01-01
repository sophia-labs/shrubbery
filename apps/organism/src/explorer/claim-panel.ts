import { sign } from './sign.js'
import { assertionQuery, citations, citedGraphs, type Claim, type Index, type Status } from './claims.js'
import { nt, type Value } from './rdf-terms.js'
import type { Comparison } from './value-sources.js'
import type { Dataset } from './source.js'

const titles: Record<Status, string> = {
  here: 'Asserted here',
  elsewhere: 'Only elsewhere',
  unseen: 'No match',
  unclear: 'Needs review',
}
const detail: Record<Status, string> = {
  here: 'The reporting graph also contains this triple as a statement.',
  elsewhere: 'This view shows the triple in another graph. The report here describes it.',
  unseen: 'No matching assertion appears in this view. The source may be incomplete.',
  unclear: 'The description does not identify a single statement.',
}
const kinds: Record<Claim['kind'], string> = {
  record: 'RDF statement record',
  triple: 'Report using rdf:reifies',
  mention: 'Triple term used as an object',
}

export interface Display {
  h: (s: string) => string
  label: (i: number) => string
  short: (s: string) => string
  cut: (s: string, n: number) => string
  go: (i: number) => string
  graph: (g: number) => string
  btn: (act: string, id: string | number, html: string, cls: string, title?: string, pressed?: boolean) => string
  paged: (ids: number[], fn: (j: number) => string, size?: number) => string
  triple: (j: number) => string
  idByIRI: Map<string, number>
  fold: (s: string) => string
}

export function claimPanel(data: Dataset, ui: Display) {
  const { h, label, short, cut, go, graph, btn, paged, triple, idByIRI, fold } = ui
  function words(t: Value) {
    const i = t[0] === 'i' ? idByIRI.get(t[1]) : undefined
    return i != null && label(i) !== t[1] ? label(i) : t[0] === 'i' ? short(t[1]) : nt(t)
  }
  const labels = data.partial ? { ...titles, elsewhere: 'Found elsewhere', unseen: 'No match in sample' } : titles
  const tag = (r: Claim) => '<span class="claimStatus ' + r.status + '">' + labels[r.status] + '</span>'
  function headline(r: Claim) {
    return r.statement?.map((t) => cut(words(t), 82)).join('  →  ') ?? label(r.subject)
  }
  function banner(index: Index | undefined) {
    if (!index?.claims.length) return ''
    const count = index.claims.length
    return (
      '<div class="claimIntro"><div><strong>Which claims are asserted?</strong><p>' +
      index.counts.here.toLocaleString() +
      ' of ' +
      count.toLocaleString() +
      (count === 1 ? ' report has' : ' reports have') +
      ' a matching statement in the same graph.</p></div>' +
      btn('reports', '', 'Check claims', 'primary') +
      '</div>'
    )
  }

  function list(index: Index, items: number[], scope: string, tab: string, search: string) {
    const q = fold(search.trim())
    const filtered = q
      ? items.filter((i) => {
          const r = index.claims[i]
          return [
            label(r.subject),
            data.graphs[r.graph].join(' '),
            data.terms[r.subject][1],
            ...(r.statement?.flatMap((t) => [words(t), t[1]]) ?? []),
          ].some((s) => fold(s).includes(q))
        })
      : items
    const options = [['all', 'All'], ...Object.entries(labels)]
    const total = data.graphs.length === 3 ? 'three' : data.graphs.length.toLocaleString()
    const download = data.claimStudy ? btn('saveData', 0, 'Download all ' + total + ' graphs · N-Quads', 'link') : ''
    return (
      '<div class="claimList"><div class="meta">' +
      h(scope) +
      '</div><h1>' +
      h(data.claimStudy?.title ?? 'Reported claims') +
      '</h1>' +
      '<p>' +
      h(
        data.claimStudy?.text ??
          'A graph can describe a statement without asserting it. Look for the same subject, predicate and object together. A match shows where a claim was made. Its truth remains open.',
      ) +
      '</p>' +
      (data.partial ? '<p class="caption">These matches cover only the loaded sample.</p>' : '') +
      (data.claimStudy && items.length && index.claims[items[0]].statement
        ? '<div class="row wrap">' + btn('compareReport', items[0], h(data.claimStudy.compare), 'primary') + download + '</div>'
        : download) +
      '<div class="row wrap claimFilters switch" role="group" aria-label="Filter reports by assertion">' +
      options
        .map(([k, title]) => {
          const n = k === 'all' ? filtered.length : filtered.filter((j) => index.claims[j].status === k).length
          return n || k === tab || k === 'all'
            ? btn('tab', k, title + ' · ' + n.toLocaleString(), 'plain', '', k === tab)
            : ''
        })
        .join('') +
      '</div>' +
      paged(
        filtered.filter((j) => tab === 'all' || tab === index.claims[j].status),
        (i) => {
          const report = index.claims[i]
          return btn(
            'report',
            i,
            '<span><strong>' +
              h(headline(report)) +
              '</strong><small>' +
              h(cut(label(report.subject), 76)) +
              ' · ' +
              h(cut(data.graphs[report.graph][0], 65)) +
              '</small></span>' +
              tag(report),
            'claimItem',
          )
        },
        18,
      ) +
      '</div>'
    )
  }

  function show(index: Index, id: number) {
    const r = index.claims[id]
    if (!r) return '<p>No report in this selection.</p>'
    const ask = assertionQuery(r, data)
    const records = Array.from(new Set([...r.description, ...r.sources]))
    const evidence = citations(r).length
    const named = citedGraphs(data, r)
    const source = data.claimStudy?.references[r.graph]
    return (
      '<article class="claimReport"><div class="row wrap">' +
      btn('reports', '', 'All reports', 'plain') +
      tag(r) +
      '</div>' +
      '<h1>' +
      h(cut(label(r.subject), 156)) +
      '</h1>' +
      '<div class="row wrap">' +
      graph(r.graph) +
      '<span class="caption">' +
      kinds[r.kind] +
      '</span></div>' +
      (r.statement
        ? '<dl class="claimStatement">' +
          r.statement
            .map((t, i) => {
              const item = t[0] === 'i' ? idByIRI.get(t[1]) : undefined
              return (
                '<dt>' +
                ['Subject', 'Predicate', 'Object'][i] +
                '</dt><dd>' +
                (item == null ? h(cut(words(t), 240)) : go(item)) +
                '</dd>'
              )
            })
            .join('') +
          '</dl>'
        : '') +
      '<p class="claimFinding">' +
      h(r.issue || detail[r.status]) +
      '</p>' +
      (source && /^https:\/\//.test(source.url)
        ? '<p>' +
          h(source.text) +
          ' <a class="link" href="' +
          h(source.url) +
          '" target="_blank" rel="noopener noreferrer">Check the source ' + sign('arrow-up-right') + '</a></p>'
        : '') +
      (data.partial
        ? '<p class="caption">This is a partial view. Check the full graph before drawing conclusions.</p>'
        : '') +
      '<div class="row wrap">' +
      btn('saveReport', id, 'Keep evidence · ' + evidence.toLocaleString(), 'primary') +
      (r.statement ? btn('compareReport', id, 'Compare sources', 'plain') : '') +
      (ask ? btn('testReport', id, 'See ASK query', 'plain') : '') +
      btn('go', r.subject, 'Open record', 'plain') +
      '</div>' +
      (r.statement
        ? '<details class="raw"><summary>Exact RDF terms</summary><pre>' +
          h(r.statement.map(nt).join(' ') + ' .') +
          '</pre></details>'
        : '') +
      (r.matches.length
        ? '<h2>Matching assertions · ' +
          r.matches.length.toLocaleString() +
          '</h2>' +
          (named.length
            ? '<div class="row wrap"><span class="caption">Matching graphs cited by this report</span>' +
              named.slice(0, 5).map(graph).join('') +
              (named.length > 5 ? '<span class="caption">and ' + (named.length - 5).toLocaleString() + ' more</span>' : '') +
              '</div>'
            : r.sources.length
              ? '<p class="caption">The source links name none of these graphs. A source may be outside this collection.</p>'
              : '') +
          r.matches
            .slice(0, 5)
            .map((j) => triple(j))
            .join('') +
          (r.matches.length > 5 ? btn('reportRows', id, 'All matching assertions', 'plain') : '')
        : '') +
      '<h2>Report and sources · ' +
      records.length.toLocaleString() +
      '</h2>' +
      records
        .slice(0, 8)
        .map((j) => triple(j))
        .join('') +
      (records.length > 8 ? btn('reportDescription', id, 'All report statements', 'plain') : '') +
      '</article>'
    )
  }
  const summary = (c: Comparison) => {
    const n = c.readings.length
    return n.toLocaleString() + (n === 1 ? ' value' : ' values') + ' across ' +
      c.graphCount.toLocaleString() + (c.graphCount === 1 ? ' graph' : ' graphs')
  }
  const question = (c: Comparison) => cut(words(c.subject), 88) + ' · ' + cut(words(c.predicate), 65)
  const method = (c: Comparison) =>
    summary(c) + '. Compared exact RDF objects for the same subject and property. ' +
    'Descriptions and assertions are recorded separately. Several values can coexist.'
  function comparison(c: Comparison | undefined, scope: string, index?: Index) {
    if (!c) return '<p>No statement in this selection.</p>'
    const roles = (reading: number, descriptions: boolean) => {
      const list = descriptions ? c.readings[reading].reports : c.readings[reading].assertions
      const group = descriptions ? 'valueReports' : 'valueAssertions'
      const items = list.slice(0, 4).map((id) => {
        const report = descriptions ? index?.claims[id] : undefined
        const g = report?.graph ?? data.rows[id][3]
        const [name, iri] = data.graphs[g]
        const graphName = cut(name || iri || 'Default graph', 80)
        return btn(report ? 'report' : 'inspect', id,
          '<span>' + h(graphName) + '</span>' +
          (report ? '<small>' + h(cut(label(report.subject), 66)) + '</small>' : ''),
          'readingSource', (report ? kinds[report.kind] : 'Statement') + ' · ' + (iri || 'Default graph'))
      }).join('')
      const link = list.length > 4
        ? btn(group, reading, 'All ' + list.length.toLocaleString() + (descriptions ? ' reports' : ' assertions'), 'link')
        : ''
      const title = descriptions ? 'Described in' : 'Asserted in'
      return '<div class="readingRole ' + (descriptions ? 'described' : 'asserted') + '">' +
        '<span class="readingCaption">' + title + '</span>' +
        (items || '<span class="readingAbsent">None in view</span>') + link + '</div>'
    }
    const term = (v: Value) => {
      const exact = nt(v)
      return (v[0] === 'i' ? '<strong>' + h(cut(words(v), 104)) + '</strong>' : '') +
        (exact.length > 180
          ? '<details><summary>' + h(cut(exact, 100)) + '</summary><code>' + h(exact) + '</code></details>'
          : '<code dir="auto">' + h(exact) + '</code>')
    }
    return '<article class="valueSources"><div class="meta">' + h(scope) + '</div><h1>' + h(question(c)) + '</h1>' +
      '<p><strong>' + summary(c) + '.</strong> A description can quote a value without asserting it. ' +
      'Open a source to inspect the evidence. Several values can coexist.</p>' +
      (data.partial ? '<p class="caption">Only the loaded sample is included.</p>' : '') +
      '<div class="row wrap">' +
      btn('keepComparison', 0, 'Keep comparison · ' + c.evidence.length.toLocaleString(), 'primary',
        'Save the reports, their source links and the assertions shown across all pages') +
      (c.reportQuery ? btn('queryDescriptions', 0, 'Query reports', 'plain', 'List reports and their source links') : '') +
      (c.query ? btn('queryComparison', 0, 'Query assertions', 'plain', 'List direct assertions') : '') +
      '</div>' +
      (c.query ? '<p class="caption">Both queries search all named graphs.</p>' : '') +
      '<details class="raw"><summary>Subject and property</summary><code>' + h(nt(c.subject)) + ' ' + h(nt(c.predicate)) + '</code></details>' +
      '<div class="readingHead" aria-hidden="true"><span>Value</span><span>Described in</span><span>Asserted in</span></div>' +
      paged(c.readings.map((_, i) => i), (i) =>
        '<section class="readingLine"><div class="readingObject">' + term(c.readings[i].value) +
        '</div>' + roles(i, true) + roles(i, false) + '</section>', 16) + '</article>'
  }
  return { banner, list, show, headline, comparison, question, comparisonMethod: method, method: (r: Claim) => r.issue || detail[r.status] }
}
