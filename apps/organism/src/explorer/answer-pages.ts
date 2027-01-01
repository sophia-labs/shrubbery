import type { Answer } from './query-record.js'

/** A read page belongs to a particular run. Cursors are short-lived
 * transport data. Neither the editor nor an imported notebook can supply one. */
export interface ReadPage {
  text: string
  at: string
  start: number
  data: {
    answer: Answer
    total?: number
    truncated?: boolean
    cursor?: string
    more?: boolean
  }
}

/** Keep a small window for live Back and Forward. Unstable ORDER BY,
 * edits and a sleeping graph make replaying the first query incorrect.
 * Retain at most six earlier pages, each under 256 Ki UTF-16 units.
 * Never jump over a page that could not be retained. */
export class RecentAnswers {
  #past: ReadPage[] = []
  #future: ReadPage[] = []
  #page?: ReadPage

  get current() {
    return this.#page
  }
  get previous() {
    return this.#past.length > 0
  }
  get next() {
    return this.#future.length > 0
  }

  clear() {
    this.#past = []
    this.#future = []
    this.#page = undefined
  }

  show(page: ReadPage) {
    const prior = this.#page
    if (page.start === 0) this.clear()
    else if (
      !prior ||
      this.next ||
      page.text !== prior.text ||
      !prior.data.cursor ||
      page.start !== prior.start + prior.data.answer.results.bindings.length ||
      !page.data.answer.results.bindings.length ||
      page.data.cursor === prior.data.cursor
    ) {
      throw Error('The result stopped advancing. Run the query again.')
    } else if (JSON.stringify(prior.data).length > 256 * 1024) {
      this.clear()
    } else {
      this.#past.push(prior)
      if (this.#past.length > 6) this.#past.shift()
    }
    this.#page = page
  }

  move(back: boolean) {
    const previous = back ? this.#past : this.#future
    const following = back ? this.#future : this.#past
    const chosen = previous.pop()
    if (!chosen || !this.#page) return false
    following.push(this.#page)
    this.#page = chosen
    return true
  }
}

/** Keep the question about provenance visible in either representation.
 * An assertion in the reporting graph and one elsewhere are separate rows. */
export function sourceQuery(form: 'fields' | 'triple', match: boolean | 'count' | 'cited' | 'verify') {
  const assertion = match === true || match === 'count'
  const cited = match === 'cited' || match === 'verify'
  const report = form === 'fields'
    ? '?record rdf:subject ?s ; rdf:predicate ?p ; rdf:object ?o .'
    : '?record rdf:reifies <<( ?s ?p ?o )>> .'
  const select = match === 'count'
    ? 'SELECT ?reportedIn ?assertedIn (COUNT(?record) AS ?matches)'
    : 'SELECT ?record ?reportedIn' + (assertion ? ' ?assertedIn' : cited ? ' ?source' : '') + ' ?s ?p ?o'
  return 'PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>\n' +
    (cited ? 'PREFIX prov: <http://www.w3.org/ns/prov#>\n' : '') +
    select + ' WHERE {\n' +
    '  GRAPH ?reportedIn {\n    ' + report +
    (cited ? '\n    ?record prov:wasDerivedFrom ?source .' : '') + '\n  }\n' +
    (assertion ? '  GRAPH ?assertedIn { ?s ?p ?o }\n' : '') +
    (match === 'verify' ? '  GRAPH ?source { ?s ?p ?o }\n' : '') + '}' +
    (match === 'count' ? '\nGROUP BY ?reportedIn ?assertedIn\nORDER BY DESC(?matches) ?reportedIn ?assertedIn' : '')
}
