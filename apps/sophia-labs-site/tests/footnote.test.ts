import { expect, it } from 'vitest'
import { Store } from 'oxigraph'
import { sample } from '../../organism/src/explorer/collection.ts'
import { nt } from '../../organism/src/explorer/rdf-terms.ts'
import { FOOTNOTE_ANSWER, FOOTNOTE_QUERY } from '../src/footnote.ts'

it('prints the answer its query gives over the Hamlet example', () => {
  const { rows, terms, graphs } = sample()
  const store = new Store()
  store.load(rows.map(([s, p, o, g]) => `${nt(terms[s])} ${nt(terms[p])} ${nt(terms[o])} <${graphs[g][1]}> .`).join('\n'), { format: 'application/n-quads' })
  const answer = store.query(FOOTNOTE_QUERY) as Map<string, { value: string }>[]
  expect(answer.map((row) => ({ text: row.get('text')!.value, place: row.get('place')!.value }))).toEqual(FOOTNOTE_ANSWER)
})
