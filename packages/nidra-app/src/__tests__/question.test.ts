/**
 * A question as the page shows it, from what the service and Compute really said on Vera's Sophia, 2026-11-03:
 * `fixtures/question-genres.json` is `GET /services/nidra/nidra/questions/cae4ad82…` (Nidra's being asked it through
 * `nidra_ask`), `fixtures/session-genres-events.json` the tool events of the Compute session that asked it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { testimonyOf, type HistoryItem } from '../api.js'
import {
  engineLinksToMarkdown,
  fromRecord,
  linkNames,
  nameIndex,
  personWitness,
  provenanceQuery,
  questionIdOfTool,
  shapeProvenance,
  witnessWords,
} from '../question.js'
import { questionIdsOfEvents } from '../views/questions.js'

const here = join(import.meta.dirname, 'fixtures')
const record = (JSON.parse(readFileSync(join(here, 'question-genres.json'), 'utf8')) as { question: HistoryItem }).question
const events = JSON.parse(readFileSync(join(here, 'session-genres-events.json'), 'utf8')) as unknown[]
const ID = 'cae4ad82-c945-4c86-b247-fc5256e1dc99'

describe('a question from the service\'s record', () => {
  it('keeps the answer, the SQL, the rows with their count, and every step with its seconds', () => {
    const shown = fromRecord(record)
    expect(shown.status).toBe('answered')
    expect(shown.sql).toMatch(/FROM "Genre"/)
    expect(shown.rows?.map(row => row.Name)).toEqual(['Rock', 'Latin', 'Metal', 'Alternative & Punk', 'Jazz'])
    expect(shown.rowCount).toBe(5)
    expect(shown.steps[0]).toMatchObject({ label: 'Classifying the question', state: 'done' })
    expect(shown.steps.every(step => typeof step.seconds === 'number')).toBe(true)
    expect(shown.agentId).toBe('agent-1bf361d63710b699')
    expect(shown.iri).toBe(`urn:nidra:question/${ID}`)
  })
  it('is running while the service says so, its open step timed to now', () => {
    const open = { ...record, steps: [{ node: 'question_intent', label: 'Classifying the question', startedAt: 1000, endedAt: null, thought: null }] }
    const shown = fromRecord(open, true, 3500)
    expect(shown.status).toBe('running')
    expect(shown.steps[0]).toEqual({ label: 'Classifying the question', state: 'running', seconds: 2.5, thought: null })
  })
  it('says the model failed rather than showing the engine\'s placeholder as an answer', () => {
    const failed = fromRecord({ ...record, ok: false, error: null, answer: 'LLM failed to produce a response.' })
    expect(failed.answer).toBeNull()
    expect(failed.error).toMatch(/model did not answer/)
  })
})

describe('the question a being\'s tool call asked', () => {
  it('is named by the receipt Compute keeps on the call, never by its content', () => {
    expect(questionIdsOfEvents(events)).toEqual([ID])
    const completed = events.find(event => (event as { type: string }).type === 'tool.completed') as { payload: { value: { targets: unknown[] } } }
    expect(questionIdOfTool({ tool: 'nidra_ask', metadata: { targets: completed.payload.value.targets } })).toBe(ID)
    expect(questionIdOfTool({ tool: 'nidra_ask', metadata: null })).toBeNull()
    expect(questionIdOfTool({ tool: 'nidra_ask', output: JSON.stringify({ iri: `urn:nidra:question/${ID}` }) })).toBe(ID)
    expect(questionIdOfTool({ tool: 'nidra_ask', metadata: { targets: [{ kind: 'object', iri: 'urn:elsewhere:x' }] } })).toBeNull()
  })
})

describe('the names in an answer', () => {
  const provenance = shapeProvenance([
    { column: 'urn:ao:catalog_column/id=9aed1c02-7110-426e-87fa-b198495e934c', columnName: 'Name', tableName: 'Genre', term: 'urn:ao:term/id=t-genre', termName: 'Genre' },
    { column: 'urn:ao:catalog_column/id=64acb853-574c-4e6f-ae9e-99aa8f692bc0', columnName: 'GenreId', tableName: 'Track' },
  ])
  it('come from the columns the SQL used and the terms those columns are', () => {
    expect(provenance.columns.map(column => `${column.table}.${column.name}`)).toEqual(['Genre.Name', 'Track.GenreId'])
    expect(provenance.terms).toEqual([{ iri: 'urn:ao:term/id=t-genre', id: 't-genre', name: 'Genre' }])
    const query = provenanceQuery(record.sqlColumns ?? [])
    expect(query).toContain('GRAPH ?g')
    expect(query).toContain('<urn:ao:catalog_column/id=9aed1c02-7110-426e-87fa-b198495e934c>')
    expect(provenanceQuery(['not-an-id'])).toBeNull()
  })
  it('link into the Glossary and the Catalog when they are code names the answer carries, and nothing else changes', () => {
    const index = nameIndex(provenance)
    const html = '<p>The <code>Genre</code> table joins <code>Track</code> on <code>GenreId</code>; <code>Track.GenreId</code> too.</p>'
    const linked = linkNames(html, index)
    expect(linked).toContain('data-nidra-tab="glossary" data-nidra-focus="Genre"')
    expect(linked).toContain('data-nidra-tab="catalog" data-nidra-focus="Track"')
    expect(linked).toContain('<code>GenreId</code>;')
    expect(linkNames(html, new Map())).toBe(html)
  })
  it('turn the engine\'s private links into plain names', () => {
    expect(engineLinksToMarkdown('See <data/1234-ab|Track> and <data/x|Genre.Name>.')).toBe('See `Track` and `Genre.Name`.')
  })
})

describe('testimony', () => {
  it('is witnessed by the person in their own membrane, or by the being', () => {
    expect(personWitness('owner')).toBe('user-owner')
    expect(personWitness('Vera@Example.com')).toBe('user-vera-example-com')
    const being = { agentId: 'agent-1bf361d63710b699', label: 'Nidra' }
    expect(witnessWords('urn:sophia:agent:agent-1bf361d63710b699', being, 'user-owner')).toBe('Nidra')
    expect(witnessWords('urn:sophia:agent:user-owner', being, 'user-owner')).toBe('you')
    expect(witnessWords(null, being, 'user-owner')).toBe('the commons')
  })
  it('reads one hydrated record (Emporium\'s object query) as who said what, when', () => {
    const item = testimonyOf({
      subject: 'urn:mnemosyne:local:graph:nidra:projection:memory:agent:user-owner:record:65f6',
      predicates: {
        'http://mnemosyne.dev/memory#content': ['"Correction to the glossary term \\"Genre\\": it is the music genre."'],
        'http://mnemosyne.dev/memory#observedBy': ['<urn:sophia:agent:user-owner>'],
        'http://mnemosyne.dev/memory#createdAt': ['"2026-11-04T07:30:00Z"^^<http://www.w3.org/2001/XMLSchema#dateTime>'],
        'http://mnemosyne.dev/memory#tag': ['"nidra"', '"correction"', '"term:t-genre"'],
      },
    }, 'user-owner')
    expect(item.content).toBe('Correction to the glossary term "Genre": it is the music genre.')
    expect(item.witness).toBe('urn:sophia:agent:user-owner')
    expect(item.at).toBe('2026-11-04T07:30:00Z')
    expect(item.tags).toEqual(['nidra', 'correction', 'term:t-genre'])
  })
})
