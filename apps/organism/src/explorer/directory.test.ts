import { Store } from 'oxigraph'
import { describe, expect, it } from 'vitest'
import { directoryQuery, readDirectory, sections, showDirectory } from './directory.js'
import { results } from './source.js'

const person = 'http://xmlns.com/foaf/0.1/Person'
const other = 'http://www.cidoc-crm.org/cidoc-crm/E21_Person'
const scope = ['urn:a', 'urn:b']
const types = [person, other]
const section = { name: 'People', types }
function fixture(queries: string[] = []) {
  const store = new Store()
  store.load(
    `@prefix f: <http://xmlns.com/foaf/0.1/> .
    @prefix h: <http://schema.org/> .
    <urn:a> {
      <urn:one> a <${person}>, <${other}> .
      <urn:two> a <${person}>; f:name "Anne Smith" .
      <urn:three> a <${other}> .
      <urn:four> a f:Agent .
      [] a f:Person .
    }
    <urn:b> {
      <urn:one> a <${person}>; f:name "Anne Smith" ; h:name "Ánne Example" .
    }
    <urn:other> {
      <urn:one> f:name "Wrong graph" .
      <urn:extra> a f:Person .
    }`,
    { format: 'application/trig' },
  )
  return async (q: string) => {
    queries.push(q)
    return results(JSON.parse(store.query(q, { results_format: 'application/sparql-results+json' }) as string))
  }
}
describe('Directories across vocabularies', () => {
  it('starts with declared types and never guesses a person from an agent or a suffix', () => {
    expect(sections([...types, person, 'urn:Agent', 'urn:NotAPerson', 'urn:Book', 'urn:PersonKind'])).toEqual([
      section,
      { name: 'Works', types: ['urn:Book'] },
    ])
    expect(() => directoryQuery(scope, ['bad> ?a ?b'])).toThrow()
  })
  it('groups exact IDs, keeps namesakes, and uses labels in the selected graphs only', async () => {
    const queries: string[] = []
    const read = fixture(queries)
    const directory = await readDirectory(read, scope, types)
    expect(queries).toEqual([directoryQuery(scope, types)])
    expect(directory.partial).toBe(false)
    expect(directory.items.map((row) => row.id).sort()).toEqual(['urn:one', 'urn:three', 'urn:two'])
    expect(directory.items.filter((row) => row.title === 'Anne Smith')).toHaveLength(2)
    const row = directory.items.find((row) => row.id === 'urn:one')!
    expect(row.aliases).toEqual(['Ánne Example'])
    expect(row.types.sort()).toEqual([...types].sort())
    expect(JSON.stringify(directory)).not.toContain('Wrong graph')
    expect((await readDirectory(read, ['urn:a'], types)).items.find((row) => row.id === 'urn:one')!.title).toBe(
      'one',
    )
  })
  it('marks partial coverage, filters by aliases, and reopens at the same record', async () => {
    const directory = await readDirectory(async (q) => ({ ...(await fixture()(q)), cursor: 'more' }), scope, types)
    expect(directory.partial).toBe(true)
    const host = document.createElement('div')
    document.body.append(host)
    const visits: { id: string; reopen: () => void }[] = []
    try {
      showDirectory(host, section, directory, (id, reopen) => visits.push({ id, reopen }))
      expect(host.textContent).toContain('sample')
      const input = host.querySelector('input')!
      input.value = 'anne exam'
      input.dispatchEvent(new Event('input'))
      expect(host.querySelectorAll('.directoryItem')).toHaveLength(1)
      host.querySelector<HTMLButtonElement>('.directoryItem')!.click()
      expect(host.querySelector('dialog')).toBeNull()
      expect(visits[0].id).toBe('urn:one')
      visits[0].reopen()
      expect(host.querySelector('input')?.value).toBe('anne exam')
      expect(host.querySelectorAll('.directoryItem')).toHaveLength(1)
    } finally {
      host.remove()
    }
  })
})
