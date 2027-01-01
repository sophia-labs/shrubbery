import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGardendLocalSource, McpClient } from '@shrubbery/source'
import type { TripleSource } from '@shrubbery/nucleus'
import {
  loopbackSeedTarget,
  resolveGardendBin,
  spawnGardend,
  type GardendCell,
} from '@shrubbery/source/node'
import { existsSync } from 'node:fs'
import { DEFAULT_SETTINGS, generatePrompt, scoreCopy } from '../src/koch.js'
import { buildDefaultKochLayout, loadKochLayout, persistKochLayout } from '../src/layout.js'
import {
  ensureKochInformationModel,
  loadGraphPerformance,
  loadPreferences,
  loadProgress,
  loadUnconverted,
  savePreferences,
  saveSession,
} from '../src/progress.js'
import {
  KOCH_NS,
  kochProjectionGraphIri,
  legacyProgressGraphIri,
  sessionIri,
  userRdfGraphIri,
} from '../src/vocabulary.js'

const hasGardend = existsSync(resolveGardendBin())
const real = hasGardend ? describe : describe.skip

real('Koch information model against a real gardend cell', () => {
  let cell: GardendCell
  let client: McpClient
  const sources: TripleSource[] = []

  async function createGraph(graphId: string): Promise<TripleSource> {
    await client.callTool('create_graph', { graph_id: graphId, title: `Koch integration ${graphId}` })
    const source = createGardendLocalSource({ manifest: cell.manifest, graphId })
    sources.push(source)
    return source
  }

  beforeAll(async () => {
    cell = await spawnGardend({ readyTimeoutMs: 30_000 })
    client = new McpClient(loopbackSeedTarget(cell))
  }, 35_000)

  afterAll(async () => {
    await Promise.all(sources.map((source) => source.close()))
    await cell?.kill()
  })

  it('round-trips the model, layout, preferences, and a copy run through their declared seams', async () => {
    const graphId = 'koch-roundtrip-integration'
    const actor = { id: 'integration-user', displayName: 'Integration Learner' }
    const source = await createGraph(graphId)
    await ensureKochInformationModel(client, source, graphId, actor)
    const layout = buildDefaultKochLayout(graphId, '2026-07-20T18:00:00.000Z', actor.id)
    await persistKochLayout(client, graphId, layout, actor.id)
    await savePreferences(client, graphId, {
      settings: { ...DEFAULT_SETTINGS, characterCount: 10, toneHz: 700 },
      showNotation: true,
    }, actor)

    const prompt = generatePrompt(2, { ...DEFAULT_SETTINGS, characterCount: 10 }, () => 0.25)
    const score = scoreCopy(prompt.plain, prompt.plain)
    await saveSession(client, graphId, {
      prompt,
      score,
      settings: { ...DEFAULT_SETTINGS, characterCount: 10 },
      id: 'real-gardend-session',
      completedAt: '2026-07-20T18:00:00.000Z',
      actor,
    })

    const [progress, storedLayout, preferences, performance] = await Promise.all([
      loadProgress(source, graphId, actor.id),
      loadKochLayout(source, graphId, actor.id),
      loadPreferences(source, graphId, actor.id),
      loadGraphPerformance(source, graphId),
    ])
    expect(progress.sessions).toHaveLength(1)
    expect(progress.sessions[0]).toMatchObject({ lesson: 2, correct: 10, total: 10, accuracy: 1 })
    expect(progress.currentLesson).toBe(3)
    expect(progress.characterStats.reduce((sum, stat) => sum + stat.seen, 0)).toBe(10)
    expect(progress.testimony).toMatchObject({
      graphIri: kochProjectionGraphIri(graphId),
      adapter: 'gardend-local',
    })
    expect(progress.testimony?.tripleCount).toBeGreaterThan(100)
    expect(storedLayout.source).toBe('graph')
    expect(storedLayout.document).toEqual(layout)
    expect(preferences).toMatchObject({ showNotation: true, settings: { characterCount: 10, toneHz: 700 } })
    expect(performance.standings).toEqual([
      expect.objectContaining({ displayName: actor.displayName, activity: 'receive', runs: 1, bestScore: 1 }),
    ])
    expect(performance.participants).toEqual([
      expect.objectContaining({ displayName: actor.displayName, receive: expect.objectContaining({ runs: 1 }) }),
    ])
    const vocabulary = await client.callTool('emporium_vocab', { name: 'koch-morse' }) as {
      registryStatus?: string
      contract?: { classes?: Record<string, unknown> }
    }
    expect(vocabulary.registryStatus).toBe('domain-pack')
    expect(vocabulary.contract?.classes).toHaveProperty('KochCourse')
    expect(vocabulary.contract?.classes).toHaveProperty('Learner')
  }, 25_000)

  it('projects a previously recorded prototype run without deleting its graph', async () => {
    const graphId = 'koch-migration-integration'
    const source = await createGraph(graphId)
    const legacyGraph = legacyProgressGraphIri(graphId)
    const session = 'urn:prototype:koch:session:remember-me'
    const attempt = `${session}:attempt:1`
    await client.callTool('sparql_update', {
      graphId,
      update: `PREFIX old: <https://sophia-labs.com/ns/koch#>
INSERT DATA { GRAPH <${legacyGraph}> {
  <${session}> a old:PracticeSession ;
    old:lesson 2 ; old:accuracy 1.0 ; old:correct 1 ; old:total 1 ;
    old:target "K" ; old:copy "K" ; old:characterWpm 20 ; old:effectiveWpm 12 ;
    old:completedAt "2026-07-20T16:00:00.000Z"^^<http://www.w3.org/2001/XMLSchema#dateTime> ;
    old:hasAttempt <${attempt}> .
  <${attempt}> old:position 1 ; old:expected "K" ; old:entered "K" ; old:isCorrect true .
} }`,
    })
    await client.callTool('sparql_update', {
      graphId,
      update: `PREFIX koch: <${KOCH_NS}>
INSERT DATA { GRAPH <${userRdfGraphIri(graphId)}> {
  <${session}> koch:room <urn:obsolete:nested-room> .
  <urn:obsolete:nested-room> a koch:PracticeRoom ; koch:roomSlug "commons" .
  koch:PracticeRoom a <http://www.w3.org/2000/01/rdf-schema#Class> .
} }`,
    })

    const older = await loadUnconverted(source, graphId)
    const shown = await loadProgress(source, graphId, 'local', older)
    const standings = await loadGraphPerformance(source, graphId, older)
    expect(shown.sessions).toMatchObject([{ id: sessionIri(graphId, `legacy-${session}`), accuracy: 1 }])
    expect((await source.read(kochProjectionGraphIri(graphId))).tripleCount).toBe(0)

    await ensureKochInformationModel(client, source, graphId)
    expect(await loadUnconverted(source, graphId)).toEqual([])
    const progress = await loadProgress(source, graphId)
    expect({ ...progress, testimony: null }).toEqual({ ...shown, testimony: null })
    expect((await loadGraphPerformance(source, graphId)).standings).toEqual(standings.standings)
    const legacyRead = await source.read(legacyGraph)
    expect(progress.sessions).toHaveLength(1)
    expect(progress.sessions[0]?.id).toBe(sessionIri(graphId, `legacy-${session}`))
    expect(progress.characterStats).toEqual([{ character: 'K', seen: 1, correct: 1, accuracy: 1 }])
    expect(legacyRead.tripleCount).toBeGreaterThan(0)
    const canonicalRead = await source.read(kochProjectionGraphIri(graphId))
    expect(canonicalRead.nt).toContain(`<${KOCH_NS}PracticeSession>`)
    expect(canonicalRead.nt).toContain(`"${session}"`)
    expect(canonicalRead.nt).not.toContain(`<${KOCH_NS}room>`)
    const directRead = await source.read(userRdfGraphIri(graphId))
    expect(directRead.nt).toContain(`<${KOCH_NS}PracticeRoom>`)
  }, 25_000)

  it('shows what an older Koch wrote, with its learner and settings, and converts it at the first save', async () => {
    const graphId = 'koch-older-integration'
    const source = await createGraph(graphId)
    const root = `urn:mnemosyne:local:graph:${graphId}:koch`
    const ada = { id: 'ada', displayName: 'Learner ada' }
    await client.callTool('sparql_update', {
      graphId,
      update: `PREFIX koch: <${KOCH_NS}>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
INSERT DATA { GRAPH <${userRdfGraphIri(graphId)}> {
  <${root}:learner:ada> a koch:Learner ; rdfs:label "Ada" ; koch:characterWpm 24 ; koch:effectiveWpm 9 ;
    koch:toneHz 650 ; koch:preferredRunLength 50 ; koch:showNotation true .
  <${root}:character:K> rdfs:label "K" . <${root}:character:M> rdfs:label "M" .
  <${root}:session:one> a koch:PracticeSession ; koch:lessonNumber 2 ; koch:accuracy 0.5 ; koch:correctCount 1 ;
    koch:characterCount 2 ; koch:expectedCopy "KM" ; koch:submittedCopy "KK" ; koch:characterWpm 24 ; koch:effectiveWpm 9 ;
    prov:wasAssociatedWith <${root}:learner:ada> ;
    prov:endedAtTime "2026-07-20T16:00:00.000Z"^^<http://www.w3.org/2001/XMLSchema#dateTime> ;
    koch:hasAttempt <${root}:attempt:1>, <${root}:attempt:2> .
  <${root}:attempt:1> a koch:CopyAttempt ; koch:position 1 ; koch:expectedCharacter <${root}:character:K> ;
    koch:enteredCharacter "K" ; koch:isCorrect true .
  <${root}:attempt:2> a koch:CopyAttempt ; koch:position 2 ; koch:expectedCharacter <${root}:character:M> ;
    koch:enteredCharacter "K" ; koch:isCorrect false .
} }`,
    })
    const read = async () => {
      const older = await loadUnconverted(source, graphId, ada)
      const [progress, preferences, performance] = await Promise.all([
        loadProgress(source, graphId, ada.id, older),
        loadPreferences(source, graphId, ada.id, older),
        loadGraphPerformance(source, graphId, older, ada),
      ])
      return { older: older.length, progress: { ...progress, testimony: null }, preferences, participants: performance.participants, standings: performance.standings }
    }
    const before = await read()
    expect(before.older).toBe(4)
    expect(before.preferences).toMatchObject({ name: 'Ada', showNotation: true, settings: { characterWpm: 24, toneHz: 650, characterCount: 50 } })
    expect(before.progress).toMatchObject({ totalCopied: 2, totalCorrect: 1, currentLesson: 2, sessions: [{ lesson: 2, accuracy: 0.5 }] })
    expect(before.progress.characterStats).toEqual([
      { character: 'M', seen: 1, correct: 0, accuracy: 0 },
      { character: 'K', seen: 1, correct: 1, accuracy: 1 },
    ])
    expect(before.participants).toMatchObject([{ displayName: 'Ada', receive: { runs: 1, bestScore: 0.5 }, send: null }])
    expect((await source.read(kochProjectionGraphIri(graphId))).tripleCount).toBe(0)

    await ensureKochInformationModel(client, source, graphId, ada)
    expect(await read()).toEqual({ ...before, older: 0 })

    // Ready already: nothing is written again, and the name that the graph has is not overwritten.
    const ready = (await source.read(kochProjectionGraphIri(graphId))).nt
    await ensureKochInformationModel(client, source, graphId, ada)
    expect((await source.read(kochProjectionGraphIri(graphId))).nt).toBe(ready)
  }, 25_000)
})
