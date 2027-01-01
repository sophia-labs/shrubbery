/**
 * sidebar-marks-gardend-browser.mts: the row the sidebar marks as open is the document or board that is open, however
 * it came to be open, in a real browser on a real gardend. Rows selected on purpose are another matter, and stay.
 * Several cases watch every frame, not only the last: marks that are not what the `active-document` channel says may last
 * no longer than the shell takes to draw a change (its render is put off to a frame, or 100 ms at most).
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:sidebar-marks-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 *   ONLY=board ...     the cases whose name contains "board"
 */
import type { NavigationRequest, ShellNavigation } from '@shrubbery/nucleus'
import { chromium, webkit, type Browser, type Page } from 'playwright'
import { mcpText } from '../src/cell/loopback-mcp.js'
import { GRAPH, writeDocument } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)]
  assert(a === b, `${message}\n  is  ${a}\n  not ${b}`)
}

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const only = process.env.ONLY ?? ''
const server = await startLeafServer()
const browser: Browser = await engine.launch()

// ── what is there to open ───────────────────────────────────────────────────
const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
  const result = await server.mcp.toolsCall(name, args)
  const text = mcpText(result)
  assert(!(result as { isError?: boolean }).isError, `seed ${name}: ${text.slice(0, 400)}`)
  return text
}
const OTHER_GRAPH = 'heath-notebook'
const madeId = (text: string): string => {
  const id = /"documentId"\s*:\s*"([^"]+)"/.exec(text)?.[1]
  assert(id, `no documentId in ${text.slice(0, 300)}`)
  return id
}
await call('write_document', {
  graphId: GRAPH, documentId: 'transect', format: 'xml', awaitDurable: true,
  content: `<paragraph data-tags='["tides"]'>Read the gauge first <tagChip name="tides"/>, then <wikilink targetDocId="year" label="the year"/>.</paragraph>`,
})
for (const [documentId, title] of [['spare-one', 'Spare stake'], ['spare-two', 'Spare quadrat']] as const) {
  await call('create_document', { graphId: GRAPH, documentId, title })
  await writeDocument(server.mcp, documentId, title)
}
await call('create_graph', { graph_id: OTHER_GRAPH, title: 'Heath notebook' })
const boardId = madeId(await call('whiteboard_create', { graphId: GRAPH, title: 'Food web' }))
const workflowId = madeId(await call('workflow_plan_create', { graphId: GRAPH, title: 'Survey the creek' }))
// The graph is checkpointed into source authority before the object writes (card-object-browser-harness.mts).
await call('source_pull', { graphId: GRAPH })
await call('emporium_write', {
  graph_id: GRAPH, vocab: 'emporium-bookmark',
  records: [{ kind: 'Bookmark', clientRef: 'marks-bookmark', url: 'https://shrubbery.test/tides', title: 'Tide gauge handbook' }],
})
const found = await call('sparql_query', { graphId: GRAPH, query: 'SELECT ?s WHERE { GRAPH ?g { ?s a ?c . FILTER(STRENDS(STR(?c), "Bookmark")) } }' })
const objectIri = (JSON.parse(found) as { results?: { bindings?: { s?: { value?: string } }[] } }).results?.bindings?.[0]?.s?.value
assert(objectIri, `no Bookmark subject in ${found.slice(0, 300)}`)

// ── the page ────────────────────────────────────────────────────────────────
type Shell = { context: { get(channel: string): unknown }; navigation: ShellNavigation }
type Watched = { __shrubberyShell: Shell; __wrong: string[]; __actions: unknown[] }

const rowOf = (id: string): string => `mn-sidebar-panel [role="treeitem"][data-node-id="${id}"]`

/** The rows drawn as open or selected. */
const marked = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelector('mn-sidebar-panel')!.shadowRoot!.querySelectorAll<HTMLElement>('[role="treeitem"][aria-selected="true"]'))
    .map(row => row.dataset.nodeId!).sort())

const channel = (page: Page, name: string): Promise<unknown> =>
  page.evaluate(asked => (window as unknown as Watched).__shrubberyShell.context.get(asked), name)

/** What the channel says is open, and the only row marked. */
async function marks(page: Page, expected: readonly string[], message: string): Promise<void> {
  const deadline = Date.now() + 1_500
  let now = await marked(page)
  while (JSON.stringify(now) !== JSON.stringify([...expected].sort()) && Date.now() < deadline) {
    await page.waitForTimeout(50)
    now = await marked(page)
  }
  equal(now, [...expected].sort(), message)
  // And they are the marks once the sidebar has been read again, too.
  await page.waitForTimeout(700)
  equal(await marked(page), [...expected].sort(), `${message}, a moment later`)
}

/** The pages this suite is reloading now. */
const reloading = new Set<Page>()
interface App { readonly page: Page; readonly errors: string[] }
async function app(): Promise<App> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors: string[] = []
  // WebKit reports a request that a reload cut off as a page error (`… due to access control checks`). The reload below
  // is this suite's own, and the sidebar may be reading its rows when it comes, so that one message is set aside for a
  // second around a reload, as sidebar-truth does. At any other time it counts.
  page.on('pageerror', (error) => {
    if (reloading.has(page) && /due to access control checks/.test(error.message)) return
    errors.push(error.stack ?? error.message)
  })
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  return { page, errors }
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  for (const id of ['year', 'transect', boardId, workflowId, 'tag:tides']) {
    await page.locator(rowOf(id)).first().waitFor({ state: 'visible', timeout: 60_000 })
  }
  await page.evaluate(() => {
    const seen = window as unknown as Watched
    seen.__actions = []
    document.addEventListener('mn-sidebar-action', event => { seen.__actions.push((event as CustomEvent<{ nodeIds?: string[] }>).detail.nodeIds) }, true)
  })
}

/** From here, note marks that stay wrong for longer than a render takes. Rows of documents and boards only. */
const watch = (page: Page): Promise<void> => page.evaluate((ids) => {
  const seen = window as unknown as Watched
  seen.__wrong = []
  let since: number | null = null
  const frame = (): void => {
    const open = (seen.__shrubberyShell.context.get('active-document') as { documentId: string } | null)?.documentId ?? null
    const rows = Array.from(document.querySelector('mn-sidebar-panel')?.shadowRoot?.querySelectorAll<HTMLElement>('[role="treeitem"][aria-selected="true"]') ?? [])
      .map(row => row.dataset.nodeId!).filter(id => ids.includes(id))
    if (rows.join() === (open ?? '')) since = null
    else {
      since ??= performance.now()
      if (performance.now() - since > 150) seen.__wrong.push(`open ${open}, marked ${rows.join()}`)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}, ['year', 'transect', 'questions', 'spare-one', 'spare-two', boardId])

const neverWrong = async (page: Page): Promise<void> => {
  const wrong = await page.evaluate(() => (window as unknown as Watched).__wrong)
  equal([...new Set(wrong)], [], `${wrong.length} frames too late in which the marks were not what was open`)
}

// ── ways to arrive ──────────────────────────────────────────────────────────
const inEditor = async (page: Page, documentId: string): Promise<void> => {
  await page.waitForFunction(id => ((window as unknown as Watched).__shrubberyShell.context.get('active-document') as { documentId: string } | null)?.documentId === id, documentId, { timeout: 20_000 })
  await page.waitForFunction(
    () => !!document.querySelector('sh-editor-host')?.shadowRoot?.querySelector('.editor-mount [contenteditable="true"]')?.textContent?.trim(),
    undefined, { timeout: 60_000 },
  )
}
const click = (page: Page, id: string, options: { modifiers?: ('ControlOrMeta' | 'Shift')[]; button?: 'right' } = {}): Promise<void> =>
  page.locator(`${rowOf(id)} .label`).first().click(options)
const openRow = async (page: Page, id: string): Promise<void> => { await click(page, id); await inEditor(page, id) }
const goHome = async (page: Page): Promise<void> => {
  await page.locator('mn-top-bar [data-app-action="home"]').first().click()
  await page.locator('mn-home-view').first().waitFor({ timeout: 20_000 })
}
const bySwitcher = async (page: Page, id: string): Promise<void> => {
  await page.evaluate(([documentId, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId } }))
  }, [id, GRAPH] as const)
}
const byService = async (page: Page, request: NavigationRequest): Promise<void> => {
  const outcome = await page.evaluate(asked => (window as unknown as Watched).__shrubberyShell.navigation.open(asked), request)
  equal(outcome.status, 'opened', `navigation.open ${JSON.stringify(request.target)}`)
}
/** What a card, a chip or a workflow's item asks for when it is opened full size. */
const openObject = (page: Page): Promise<void> => page.evaluate(([iri, graphId]) => {
  document.dispatchEvent(new CustomEvent('sh-object-view-intent', { detail: { intent: { kind: 'open-object', iri, graphId } } }))
}, [objectIri, GRAPH] as const)
const centre = (page: Page, leaf: string) => page.locator(`[data-layout-node-id="workspace-center-${leaf}"]`).first().waitFor({ timeout: 20_000 })
/** Change the graph in the page: the source strip's own graph field and button. The hosted workspace picker runs the same function. */
const switchGraph = async (page: Page, graphId: string): Promise<void> => {
  await page.evaluate((id) => {
    document.querySelector<HTMLInputElement>('#cell-graph-id')!.value = id
    document.querySelector<HTMLButtonElement>('#cell-refresh-btn')!.click()
  }, graphId)
  await page.waitForTimeout(1_500)
}
const board = { target: { kind: 'document', graphId: GRAPH, documentId: boardId } } as const

const steps: [string, (page: Page) => Promise<void>][] = [
  ['Home after a document marks nothing', async (page) => {
    await openRow(page, 'transect')
    await marks(page, ['transect'], 'the open document')
    await watch(page)
    await goHome(page)
    await marks(page, [], 'Home')
    await neverWrong(page)
  }],

  ['a tag page, a workflow, an object page and Files after a document leave no mark on it', async (page) => {
    const ways: [string, string[], () => Promise<void>][] = [
      ['tag-lens', ['tag:tides'], () => click(page, 'tag:tides')],
      ['workflow-plan', [workflowId], () => click(page, workflowId)],
      ['object-page', [], () => openObject(page)],
      ['files', [], () => page.locator('mn-sidebar-panel [data-action-id="open-files"]').first().click()],
    ]
    for (const [leaf, expected, leave] of ways) {
      await openRow(page, 'transect')
      await leave()
      await centre(page, leaf)
      await marks(page, expected, leaf)
    }
  }],

  ['a workflow under an object page is marked again when the page is closed', async (page) => {
    await click(page, workflowId)
    await centre(page, 'workflow-plan')
    await openObject(page)
    await centre(page, 'object-page')
    await marks(page, [], 'the object page')
    await page.locator('[data-layout-node-id="workspace-center-object-page"] .objp-bar button.up').first().click()
    await centre(page, 'workflow-plan')
    await marks(page, [workflowId], 'the workflow again')
  }],

  ['a tag page and a workflow reached without their rows are marked alone, and Home after them marks nothing', async (page) => {
    await openRow(page, 'transect')
    await byService(page, { target: { kind: 'tag', graphId: GRAPH, tagName: 'tides' } })
    await marks(page, ['tag:tides'], 'the tag')
    await goHome(page)
    await marks(page, [], 'Home after the tag')
    await openRow(page, 'transect')
    await byService(page, { target: { kind: 'document', graphId: GRAPH, documentId: workflowId }, view: { faceId: 'garden.workflow-plan' } })
    await marks(page, [workflowId], 'the workflow')
    await goHome(page)
    await marks(page, [], 'Home after the workflow')
  }],

  ['Contested and Parked work are drawn over a document that stays open, and stays marked', async (page) => {
    await openRow(page, 'transect')
    await watch(page)
    for (const place of ['parked-work', 'contested'] as const) {
      await byService(page, { target: { kind: 'place', place, graphId: GRAPH } })
      await marks(page, ['transect'], place)
    }
    await goHome(page)
    await marks(page, [], 'Home after them')
    await neverWrong(page)
  }],

  ['the way back from the only document leads to Home, and marks nothing', async (page) => {
    await openRow(page, 'transect')
    await watch(page)
    await page.locator('[data-pane-back="center-primary"]').first().click()
    await marks(page, [], 'back from the document')
    await centre(page, 'home')
    equal(await channel(page, 'active-document'), null, 'what is open')
    await neverWrong(page)
  }],

  ['a second document from the switcher is the only one marked', async (page) => {
    await openRow(page, 'transect')
    await watch(page)
    await bySwitcher(page, 'questions')
    await inEditor(page, 'questions')
    await marks(page, ['questions'], 'the second document')
    await goHome(page)
    await marks(page, [], 'Home')
    await neverWrong(page)
  }],

  ['a second document from a link in the first is the only one marked', async (page) => {
    await openRow(page, 'transect')
    await watch(page)
    const link = page.locator('sh-editor-host .ProseMirror .wikilink').first()
    for (let attempt = 0; attempt < 5 && await marked(page).then(rows => !rows.includes('year')); attempt += 1) {
      await link.click({ timeout: 10_000 })
      await page.waitForTimeout(700)
    }
    await inEditor(page, 'year')
    await marks(page, ['year'], 'the document linked to')
    await neverWrong(page)
  }],

  ['a board is marked while it is open, however it was reached, and not after', async (page) => {
    await openRow(page, 'transect')
    await watch(page)
    await byService(page, board)
    await page.locator('sh-whiteboard').first().waitFor()
    await marks(page, [boardId], 'the board, after a document')
    await bySwitcher(page, 'questions')
    await inEditor(page, 'questions')
    await marks(page, ['questions'], 'a document, after the board')
    await click(page, boardId)
    await page.locator('sh-whiteboard').first().waitFor()
    await marks(page, [boardId], 'the board, by its row')
    await goHome(page)
    await marks(page, [], 'Home after the board')
    await neverWrong(page)
  }],

  ['the open board keeps its mark while the menu of another row is up', async (page) => {
    await click(page, boardId)
    await page.locator('sh-whiteboard').first().waitFor()
    await click(page, 'questions', { button: 'right' })
    await marks(page, [boardId, 'questions'], 'the board, and the row whose menu it is')
  }],

  ['after a reload only the open document is marked', async (page) => {
    await openRow(page, 'transect')
    await bySwitcher(page, 'questions')
    await inEditor(page, 'questions')
    reloading.add(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    setTimeout(() => reloading.delete(page), 1000)
    await ready(page)
    await inEditor(page, 'questions')
    await marks(page, ['questions'], 'after a reload')
  }],

  ['rows selected on purpose stay selected through Home and a new arrival, until they are cleared', async (page) => {
    await openRow(page, 'transect')
    await click(page, 'spare-one', { modifiers: ['ControlOrMeta'] })
    await marks(page, ['spare-one', 'transect'], 'the open document and one more')
    const bar = page.locator('mn-sidebar-panel .selection-copy')
    equal(await bar.innerText(), '2 items selected', 'the bar')
    await goHome(page)
    await marks(page, ['spare-one', 'transect'], 'the two, at Home')
    await bySwitcher(page, 'questions')
    await inEditor(page, 'questions')
    await marks(page, ['questions', 'spare-one', 'transect'], 'the two, and what is open')
    equal(await bar.innerText(), '2 items selected', 'the bar counts what was selected')
    await page.locator('mn-sidebar-panel .selection-bar button[aria-label="Clear selection"]').click()
    await marks(page, ['questions'], 'cleared')
    await goHome(page)
    await marks(page, [], 'Home')
  }],

  ['a range is selected with shift, and an action on one of the rows is about all of them', async (page) => {
    await click(page, 'spare-one', { modifiers: ['ControlOrMeta'] })
    await click(page, 'spare-two', { modifiers: ['Shift'] })
    await page.locator('mn-sidebar-panel .selection-copy').waitFor({ timeout: 5_000 })
    const range = await marked(page)
    assert(range.length >= 2 && range.includes('spare-one') && range.includes('spare-two'), `the range: ${range}`)
    await click(page, 'spare-two', { button: 'right' })
    const asked = await page.evaluate(() => (window as unknown as Watched).__actions.at(-1)) as string[]
    equal([...asked].sort(), range, 'what the menu is about')
  }],

  ['the menu of one row is about that row alone, whatever is open', async (page) => {
    await openRow(page, 'transect')
    await click(page, 'spare-one', { button: 'right' })
    equal(await page.evaluate(() => (window as unknown as Watched).__actions.at(-1)), ['spare-one'], 'with a document open')
    await page.keyboard.press('Escape')
    await byService(page, board)
    await click(page, 'spare-two', { button: 'right' })
    equal(await page.evaluate(() => (window as unknown as Watched).__actions.at(-1)), ['spare-two'], 'with a board open')
  }],

  ['a workflow does not keep the selection of what was open before it', async (page) => {
    await openRow(page, 'transect')
    equal((await channel(page, 'selection') as { documentId?: string } | null)?.documentId, 'transect', 'the document is the selection')
    await click(page, workflowId)
    await centre(page, 'workflow-plan')
    equal(await channel(page, 'selection'), null, 'the selection, with the workflow open')
  }],

  ['another graph does not open with the workflow or the object page of the last one', async (page) => {
    for (const [leaf, open] of [['workflow-plan', () => click(page, workflowId)], ['object-page', () => openObject(page)]] as const) {
      await open()
      await centre(page, leaf)
      await switchGraph(page, OTHER_GRAPH)
      await page.locator('mn-home-view').first().waitFor({ timeout: 20_000 })
        .catch(() => { throw new Error(`the ${leaf} of ${GRAPH} is still in the centre of ${OTHER_GRAPH}`) })
      equal(await page.locator(`[data-layout-node-id="workspace-center-${leaf}"]`).count(), 0, leaf)
      await switchGraph(page, GRAPH)
      await page.locator(rowOf(workflowId)).first().waitFor({ timeout: 30_000 })
    }
  }],
]

let passed = 0
const wanted = steps.filter(([name]) => name.includes(only))
try {
  for (const [name, step] of wanted) {
    const { page, errors } = await app()
    try {
      await step(page)
      equal(errors, [], 'errors')
      passed += 1
      console.log(`ok   ${name}`)
    } catch (error) {
      console.log(`FAIL ${name}\n${(error as Error).message}`)
    } finally {
      await page.context().close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(`${passed} of ${wanted.length} passed (${engine.name()})`)
process.exit(passed === wanted.length && wanted.length > 0 ? 0 : 1)
