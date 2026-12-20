import { assertionQuery, citations, type Claim, type Index, type Status } from './claims.js'
import { nt, type Value } from './rdf-terms.js'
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
      (data.claimStudy ? btn('saveData', 0, 'Download all three graphs · N-Quads', 'link') : '') +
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
          '" target="_blank" rel="noopener noreferrer">Check the source ↗</a></p>'
        : '') +
      (data.partial
        ? '<p class="caption">This is a partial view. Check the full graph before drawing conclusions.</p>'
        : '') +
      '<div class="row wrap">' +
      btn('saveReport', id, 'Keep evidence · ' + evidence.toLocaleString(), 'primary') +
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
  return { banner, list, show, headline, method: (r: Claim) => r.issue || detail[r.status] }
}
