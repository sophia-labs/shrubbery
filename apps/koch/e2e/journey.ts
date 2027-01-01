/**
 * journey.ts: what a person does in Koch, in a real browser against a real gardend, wherever Koch stands. Koch's own page
 * (koch-gardend.browser.mts) and Sophia's (apps/organism/scripts/koch-gardend-browser.mts) go through the same steps.
 */
import type { Locator, Page } from 'playwright'
import { kochSource } from '../src/source.js'
import { KOCH, KOCH_NS, kochProjectionGraphIri, userRdfGraphIri } from '../src/vocabulary.js'

export interface KochCell {
  /** Calls a tool of the engine and gives its answer back. */
  call(name: string, args: Record<string, unknown>): Promise<unknown>
}

export interface KochJourney {
  readonly cell: KochCell
  readonly page: Page
  readonly check: (name: string, ok: boolean, detail?: unknown) => void
  readonly shot: (page: Page, name: string) => Promise<void>
  /** Opens Koch at a graph, in this page. */
  readonly open: (graphId: string) => Promise<unknown>
}

interface Course { backend: string; phase: string; prompt: { plain: string } | null }

async function count(cell: KochCell, graphId: string, pattern: string): Promise<number> {
  const { rows } = await kochSource({ callTool: cell.call }, graphId).select!(`SELECT (COUNT(*) AS ?n) WHERE { ${pattern} }`)
  return Number(rows[0]?.n?.value)
}
const graphsOf = (graphId: string): string => `VALUES ?g { <${kochProjectionGraphIri(graphId)}> <${userRdfGraphIri(graphId)}> } GRAPH ?g { ?s ?p ?o }`
const held = (cell: KochCell, graphId: string): Promise<number> => count(cell, graphId, graphsOf(graphId))
const ofType = (cell: KochCell, graphId: string, type: string): Promise<number> =>
  count(cell, graphId, `GRAPH <${kochProjectionGraphIri(graphId)}> { ?x a <${type}> }`)

const phase = (page: Page): Promise<string> => page.locator('koch-course').evaluate((course) => (course as unknown as Course).phase)
const ready = async (page: Page): Promise<void> => {
  await page.locator('koch-course').waitFor({ state: 'attached', timeout: 60_000 })
  await page.locator('koch-course .koch-practice').waitFor({ timeout: 30_000 })
  await page.waitForFunction((course) => (course as unknown as Course).backend === 'online', await page.locator('koch-course').elementHandle(), { timeout: 30_000 })
}

/** A click where the element is. Koch's own page has three shadow roots in one another, which WebKit's hit test reports as the outermost. */
async function press(page: Page, target: Locator): Promise<void> {
  await target.waitFor({ state: 'visible', timeout: 15_000 })
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

/** One finished run and a changed setting, as a Koch from before July 2026 left them. */
export async function seedOlderKoch(cell: KochCell, graphId: string): Promise<void> {
  const root = `urn:mnemosyne:local:graph:${graphId}:koch`
  await cell.call('sparql_update', { graphId, update: `PREFIX koch: <${KOCH_NS}>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
INSERT DATA { GRAPH <${userRdfGraphIri(graphId)}> {
  <${root}:learner:local> a koch:Learner ; rdfs:label "Ada" ; koch:characterWpm 24 ; koch:effectiveWpm 9 ;
    koch:toneHz 650 ; koch:preferredRunLength 50 ; koch:showNotation true .
  <${root}:character:K> rdfs:label "K" . <${root}:character:M> rdfs:label "M" .
  <${root}:session:one> a koch:PracticeSession ; koch:lessonNumber 2 ; koch:accuracy 1.0 ; koch:correctCount 2 ;
    koch:characterCount 2 ; koch:expectedCopy "KM" ; koch:submittedCopy "KM" ; koch:characterWpm 24 ; koch:effectiveWpm 9 ;
    prov:wasAssociatedWith <${root}:learner:local> ; prov:endedAtTime "2026-07-20T16:00:00.000Z"^^xsd:dateTime ;
    koch:hasAttempt <${root}:attempt:1>, <${root}:attempt:2> .
  <${root}:attempt:1> a koch:CopyAttempt ; koch:position 1 ; koch:expectedCharacter <${root}:character:K> ; koch:enteredCharacter "K" ; koch:isCorrect true .
  <${root}:attempt:2> a koch:CopyAttempt ; koch:position 2 ; koch:expectedCharacter <${root}:character:M> ; koch:enteredCharacter "M" ; koch:isCorrect true .
} }` })
}

export async function openingWritesNothing({ cell, page, check, shot, open }: KochJourney, graphId: string): Promise<void> {
  const before = await held(cell, graphId)
  await open(graphId)
  await ready(page)
  await page.waitForTimeout(2_000)
  const after = await held(cell, graphId)
  check('opening Koch writes nothing in the graph', after === before, { before, after })
  check('and it says that practising will', await page.locator('koch-course .first-run').isVisible())
  await shot(page, 'koch-first')
}

/** Space belongs to the pane where one practises, and to nobody else's text. */
export async function spaceStaysAtHome({ page, check }: KochJourney): Promise<void> {
  // Nothing has the focus, as after a click on an empty place.
  await page.evaluate(() => {
    let active: Element | null | undefined = document.activeElement
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
    ;(active as HTMLElement | null)?.blur?.()
  })
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  check('Space outside the practice pane does not start a run', await phase(page) === 'ready', await phase(page))
  const name = page.locator('koch-course .room-fields input')
  await press(page, name)
  await name.fill('')
  await page.keyboard.type('Ada B')
  check('and a space typed in a text is a space', await name.inputValue() === 'Ada B' && await phase(page) === 'ready', await name.inputValue())
}

export async function oneRun({ cell, page, check, shot }: KochJourney, graphId: string): Promise<void> {
  await press(page, page.locator('koch-course .koch-practice .segmented button').filter({ hasText: /^10$/ }))
  await page.locator('koch-course [data-practice-pane]').focus()
  await page.keyboard.press('Space')
  check('Space in the practice pane starts a run', await phase(page) !== 'ready', await phase(page))
  const expected = await page.locator('koch-course').evaluate((course) => (course as unknown as Course).prompt!.plain)
  const copy = page.locator('koch-course .koch-practice hoja-editor .ProseMirror')
  await press(page, copy)
  // The groups may be typed with a space between them, which must be a space and no second run.
  await page.keyboard.type(`${expected.slice(0, 5)} ${expected.slice(5)}`)
  await press(page, page.locator('koch-course .copy-actions mn-button[icon="check"]'))
  await page.locator('koch-course .review-card').waitFor({ timeout: 30_000 })
  const review = await page.locator('koch-course .review-card').innerText()
  check('the finished run is scored', review.includes('100%'), review)
  const filed = {
    courses: await ofType(cell, graphId, KOCH.KochCourse),
    learners: await ofType(cell, graphId, KOCH.Learner),
    sessions: await ofType(cell, graphId, KOCH.PracticeSession),
    attempts: await ofType(cell, graphId, KOCH.CopyAttempt),
  }
  check('and it writes the course, the learner, one session and its ten characters',
    JSON.stringify(filed) === JSON.stringify({ courses: 1, learners: 1, sessions: 1, attempts: 10 }), filed)
  await shot(page, 'koch-after-run')
}

export async function olderRecordsAreShownThenConverted({ cell, page, check, open }: KochJourney, graphId: string): Promise<void> {
  const before = await held(cell, graphId)
  await open(graphId)
  await ready(page)
  await page.waitForTimeout(1_500)
  const recent = page.locator('koch-course .koch-progress')
  const words = await recent.innerText()
  check('an older Koch\'s run is in the history', words.includes('100%') && words.includes('Ada'), words.slice(0, 400))
  check('and opening it changed nothing', await held(cell, graphId) === before && await ofType(cell, graphId, KOCH.PracticeSession) === 0)
  check('its settings are kept', await page.locator('koch-course .segmented button[aria-pressed="true"]').filter({ hasText: /^50$/ }).count() === 1)
  await press(page, page.locator('koch-course .koch-practice .segmented button').filter({ hasText: /^25$/ }))
  const deadline = Date.now() + 15_000
  while (await ofType(cell, graphId, KOCH.PracticeSession) === 0 && Date.now() < deadline) await page.waitForTimeout(250)
  check('the first thing saved brings the older run along', await ofType(cell, graphId, KOCH.PracticeSession) === 1)
  await open(graphId)
  await ready(page)
  const later = await recent.innerText()
  check('which is there once, as before', later.includes('100%') && later.includes('Ada') && await ofType(cell, graphId, KOCH.PracticeSession) === 1, later.slice(0, 400))
}
