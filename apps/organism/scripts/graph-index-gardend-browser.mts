/**
 * graph-index-gardend-browser.mts: what the shell and a leaf know a document by (its name, its kind, its folder), in a
 * real browser on a real gardend: with the sidebar closed, on a page that has no sidebar, and while names change here
 * and elsewhere.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:graph-index-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { chromium, webkit, type Browser, type Page } from 'playwright'
import type { NavigationOutcome, NavigationRequest } from '@shrubbery/nucleus'
import type { GraphIndex } from '@shrubbery/runtime/editor-services/graph-index'
import { mcpText } from '../src/cell/loopback-mcp.js'
import { GRAPH } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

interface Shell {
  readonly graphIndex: () => GraphIndex
  readonly navigation: { open(request: NavigationRequest): Promise<NavigationOutcome> }
}
interface Moment { readonly at: number; readonly why: 'index' | 'sidebar'; readonly index: string | null; readonly sidebar: string | null }
type Shown = Window & { __shrubberyShell: Shell; __moments: Moment[] }

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser: Browser = await engine.launch()

const CREEK = 'creek-notebook'
const call = async (name: string, args: Record<string, unknown>): Promise<string> => mcpText(await server.mcp.toolsCall(name, args))
const rename = (graphId: string, entityId: string, newName: string): Promise<string> =>
  call('rename', { graphId, entityType: 'document', entityId, newName })
await call('create_graph', { graph_id: CREEK, title: 'Creek notebook' })
await call('create_folder', { graphId: CREEK, folderId: 'fld-surveys', name: 'Surveys', section: 'documents' })
await call('create_document', { graphId: CREEK, documentId: 'gauge', title: 'Tide gauge readings', parentId: 'fld-surveys' })
await call('create_document', { graphId: CREEK, documentId: 'salinity', title: 'Salinity by month' })
await call('create_folder', { graphId: GRAPH, folderId: 'fld-field', name: 'Field notes', section: 'documents' })
const boardId = /"documentId"\s*:\s*"([^"]+)"/.exec(await call('whiteboard_create', { graphId: CREEK, title: 'Creek food web' }))?.[1]
assert(boardId, 'whiteboard_create names its document')

async function openApp({ sidebar }: { readonly sidebar: boolean }): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  if (!sidebar) await page.addInitScript(() => sessionStorage.setItem('shrubbery.organism.panel-layout.v1', JSON.stringify({ leftCollapsed: true })))
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell' && (window as unknown as Shown).__shrubberyShell.graphIndex().ready, undefined, { timeout: 90_000 })
  if (sidebar) await page.locator('mn-sidebar-panel [data-node-id="questions"]').waitFor()
  return { page, errors }
}

const go = (page: Page, graphId: string, documentId: string): Promise<NavigationOutcome> => page.evaluate(
  (target) => (window as unknown as Shown).__shrubberyShell.navigation.open({ target: { kind: 'document', ...target } }),
  { graphId, documentId },
)

/** What fills the centre: a board by its title, or the documents in text editors by the name of their pane's head. */
const centre = (page: Page) => page.evaluate(() => {
  const found = { boards: [] as (string | undefined)[], editors: 0, panes: [] as string[] }
  const roots: (Document | ShadowRoot)[] = [document]
  for (let root = roots.pop(); root; root = roots.pop()) {
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      if (element.shadowRoot) roots.push(element.shadowRoot)
      if (element.localName === 'sh-whiteboard') found.boards.push((element as HTMLElement & { page?: { title?: string } }).page?.title)
      if (element.localName === 'sh-editor-host') found.editors += 1
      // A pane's head is named after its document whether or not it prints the name (one pane open: it does not).
      if (element.matches('[data-surface-part="pane-header"] .surface-pane-header')) found.panes.push((element.getAttribute('aria-label') ?? '').replace(/ navigation$/, ''))
    }
  }
  return found
})

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, timeoutMs = 30_000): Promise<T> {
  const started = Date.now()
  for (;;) {
    const value = await read()
    if (ok(value)) return value
    assert(Date.now() - started < timeoutMs, `${what}: ${JSON.stringify(value)}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/**
 * Keep every moment at which the index, or the sidebar's rows, said something new of `id`: its name, and whether it is
 * in a folder. A document that is not made yet is watched for by its name. The rows are read whenever anything in the
 * sidebar changes, before the browser paints it.
 */
const watch = (page: Page, id: string): Promise<void> => page.evaluate((nodeId) => {
  const shown = window as unknown as Shown
  const moments: Moment[] = []
  shown.__moments = moments
  const index = (): string | null => {
    const known = shown.__shrubberyShell.graphIndex()
    const entry = known.entry(nodeId) ?? known.entries().find(({ title }) => title === nodeId)
    return entry ? `${entry.title}${entry.parentId ? ' (in a folder)' : ''}` : null
  }
  const observed = new WeakSet<Node>()
  const sidebar = (): string | null => {
    let row: string | null = null
    const roots: ParentNode[] = Array.from(document.querySelectorAll('mn-sidebar-panel'))
    for (let root = roots.pop(); root; root = roots.pop()) {
      const own = (root as HTMLElement).shadowRoot
      if (own) roots.push(own)
      if (!observed.has(root)) {
        observed.add(root)
        new MutationObserver(() => note('sidebar')).observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
      }
      for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
        if (element.shadowRoot) roots.push(element.shadowRoot)
        if (element.getAttribute('role') !== 'treeitem') continue
        const name = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (element.dataset.nodeId !== nodeId && name !== nodeId) continue
        row = `${name}${Number(element.getAttribute('aria-level')) > 1 ? ' (in a folder)' : ''}`
      }
    }
    return row
  }
  const note = (why: Moment['why']): void => {
    const now = { index: index(), sidebar: sidebar() }
    const last = moments.at(-1)
    if (last?.index !== now.index || last?.sidebar !== now.sidebar) moments.push({ at: Math.round(performance.now()), why, ...now })
  }
  shown.__shrubberyShell.graphIndex().subscribe(() => note('index'))
  note('sidebar')
}, id)

/** Wait for the sidebar to say `now`, then hold every moment since `watch` to the rule: the index is never behind it. */
async function together(page: Page, was: string | null, now: string, what: string): Promise<void> {
  const moments = await until(
    () => page.evaluate(() => (window as unknown as Shown).__moments),
    (all) => all.at(-1)?.sidebar === now && all.at(-1)?.index === now,
    `${what}: the sidebar and the index should both say “${now}”`,
  )
  const behind = moments.filter(({ index, sidebar }) => sidebar === now && index !== now)
  equal(behind, [], `${what}: the index was behind the sidebar`)
  const strange = moments.filter(({ index, sidebar }) => ![was, now].includes(index) || ![was, now].includes(sidebar))
  equal(strange, [], `${what}: something else was said on the way`)
  const known = moments.findIndex(({ index }) => index === now)
  equal(moments.slice(known).filter(({ index }) => index !== now), [], `${what}: the index went back`)
  const shown = moments.find(({ sidebar }) => sidebar === now)!
  console.log(`  ${what}: on the screen ${shown.at - moments[known]!.at} ms after the index had it`)
}

const sidebarSays = (page: Page, type: string, detail: unknown): Promise<void> => page.evaluate(([name, value]) => {
  document.querySelector('mn-sidebar-panel')!.dispatchEvent(new CustomEvent(name as string, { bubbles: true, composed: true, detail: value }))
}, [type, detail] as const)

const steps: [string, () => Promise<void>][] = [
  ['with the sidebar closed, a board opens as a board, and a document under its name, in this graph and in another', async () => {
    const { page, errors } = await openApp({ sidebar: false })
    const closed = async (): Promise<void> => equal(
      await page.evaluate(() => document.querySelector('mn-sidebar-panel')?.checkVisibility() ?? false), false, 'the sidebar is closed')
    const openText = async (graphId: string, id: string, title: string): Promise<void> => {
      equal((await go(page, graphId, id)).status, 'opened', title)
      const { boards } = await until(() => centre(page), ({ editors, panes }) => editors > 0 && panes[0] === title, `an editor under the name “${title}”`)
      equal(boards, [], 'no board beside it')
    }
    await closed()
    await openText(GRAPH, 'transect', 'Transect protocol')

    // Another graph, entered by one of its documents and then read. What is opened before that read opens as text and
    // keeps its id for a name, a board too. That is known, and is not what this checks.
    equal((await go(page, CREEK, 'gauge')).status, 'opened', 'the other graph')
    await page.waitForFunction((graphId) => {
      const index = (window as unknown as Shown).__shrubberyShell.graphIndex()
      return index.graphId === graphId && index.ready
    }, CREEK)
    equal((await go(page, CREEK, boardId)).status, 'opened', 'the board')
    const board = await until(() => centre(page), ({ boards }) => boards.length > 0, 'a board on the screen')
    equal([board.boards, board.editors], [['Creek food web'], 0], 'the board, by its name, and no text editor')
    await openText(CREEK, 'salinity', 'Salinity by month')
    // Renamed while it is open: its pane is named anew too, not by the name it was opened with.
    await rename(CREEK, 'salinity', 'Salinity, month by month')
    await until(() => centre(page), ({ panes }) => panes[0] === 'Salinity, month by month', 'the open pane under the new name')
    const known = await page.evaluate((ids) => {
      const index = (window as unknown as Shown).__shrubberyShell.graphIndex()
      return ids.map((id) => {
        const entry = index.entry(id)
        return entry && [entry.title, entry.kind, entry.kind === 'document' ? entry.documentKind : null, entry.parentId]
      })
    }, [boardId, 'gauge', 'fld-surveys', 'nothing'])
    equal(known, [
      ['Creek food web', 'document', 'whiteboard', null],
      ['Tide gauge readings', 'document', null, 'fld-surveys'],
      ['Surveys', 'folder', null, null],
      null,
    ], 'what the index says')
    await closed()
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a name, a folder and a new document made elsewhere reach the index and the sidebar together', async () => {
    const { page, errors } = await openApp({ sidebar: true })
    await watch(page, 'transect')
    await rename(GRAPH, 'transect', 'Transect protocol, 2026')
    await together(page, 'Transect protocol', 'Transect protocol, 2026', 'renamed elsewhere')

    await sidebarSays(page, 'mn-sidebar-node-toggle', { id: 'fld-field', node: { id: 'fld-field', label: 'Field notes', kind: 'folder' } })
    await watch(page, 'transect')
    await call('move_documents', { graphId: GRAPH, documentIds: ['transect'], parentId: 'fld-field' })
    await together(page, 'Transect protocol, 2026', 'Transect protocol, 2026 (in a folder)', 'moved elsewhere')

    await watch(page, 'pannes')
    await call('create_document', { graphId: GRAPH, documentId: 'pannes', title: 'The pannes' })
    await together(page, null, 'The pannes', 'created elsewhere')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['and so do those made here, before the engine has answered', async () => {
    const { page, errors } = await openApp({ sidebar: true })
    // This page's own changes are drawn at once when it holds a complete copy of the graph. Wait until it does.
    await until(() => page.evaluate(async (graphId) => {
      if (!(await indexedDB.databases()).some(({ name }) => name === 'shrubbery-source-mirror-v1')) return false
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('shrubbery-source-mirror-v1')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      try {
        if (!db.objectStoreNames.contains('mirrors')) return false
        return await new Promise<boolean>((resolve, reject) => {
          const request = db.transaction('mirrors', 'readonly').objectStore('mirrors').getAllKeys()
          request.onsuccess = () => resolve(request.result.some((key) => String(key).includes(graphId)))
          request.onerror = () => reject(request.error)
        })
      } finally {
        db.close()
      }
    }, GRAPH), Boolean, 'a copy of the graph in this browser', 60_000)
    await page.waitForTimeout(1_000)

    // From here the engine gets nothing this page asks, until it is let go.
    let letGo = (): void => {}
    const held = new Promise<void>((resolve) => { letGo = resolve })
    await page.route('**/cell/mcp', async (route) => { await held; await route.continue().catch(() => {}) })
    const engineSays = async (): Promise<string> => call('list_documents', { graphId: GRAPH })

    const row = { id: 'questions', label: 'Open questions', kind: 'document', parentId: null, section: 'documents' }
    await watch(page, 'questions')
    await sidebarSays(page, 'mn-sidebar-action', { action: 'rename', nodeId: 'questions', node: row, proposedLabel: 'Questions still open' })
    await together(page, 'Open questions', 'Questions still open', 'renamed here')
    assert((await engineSays()).includes('Open questions'), 'the engine has not heard of the new name')

    await watch(page, 'questions')
    await sidebarSays(page, 'mn-sidebar-node-drop', { sourceId: 'questions', targetId: 'fld-field', position: 'inside' })
    await together(page, 'Questions still open', 'Questions still open (in a folder)', 'moved here')

    await watch(page, 'questions')
    letGo()
    for (let attempt = 0; !(await engineSays()).includes('Questions still open'); attempt += 1) {
      assert(attempt < 100, 'the engine never heard of the new name')
      await page.waitForTimeout(200)
    }
    await page.waitForTimeout(3_000)
    equal((await page.evaluate(() => (window as unknown as Shown).__moments)).map(({ index, sidebar }) => [index, sidebar]),
      [['Questions still open (in a folder)', 'Questions still open (in a folder)']], 'neither moved while the engine took the change')

    await watch(page, 'Creek at spring tide')
    await sidebarSays(page, 'mn-sidebar-action', { action: 'new-document' })
    await page.locator('mn-input-dialog input').fill('Creek at spring tide')
    await page.keyboard.press('Enter')
    const made = await until(() => page.evaluate(() => {
      const entry = (window as unknown as Shown).__shrubberyShell.graphIndex().entries().find(({ title }) => title === 'Creek at spring tide')
      return entry ? { kind: entry.kind } : null
    }), Boolean, 'the new document in the index')
    equal(made?.kind, 'document', 'what was made')
    await together(page, null, 'Creek at spring tide', 'created here')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a page with one leaf and no sidebar names its document, and follows its name', async () => {
    const context = await browser.newContext({ viewport: { width: 900, height: 720 }, reducedMotion: 'reduce' })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
    await page.addInitScript('window.__name = (f) => f')
    await page.goto(`${server.origin}/leaf.html?${new URLSearchParams({ face: 'doc.history', resource: 'document', graph: CREEK, document: 'gauge' })}`)
    const status = (): Promise<string | undefined> => page.evaluate(() => window.__leaf?.header?.status)
    await until(status, (name) => name === 'Tide gauge readings', 'the name of the document', 60_000)
    equal(await page.locator('mn-sidebar-panel').count(), 0, 'there is no sidebar')
    await rename(CREEK, 'gauge', 'Tide gauge, all years')
    const began = Date.now()
    await until(status, (name) => name === 'Tide gauge, all years', 'the new name')
    console.log(`  the leaf had the new name ${Date.now() - began} ms after the engine answered`)

    const read = await page.evaluate(`(async () => {
      const [{ createLeafGraphIndexes }, { EditorRoomPool }, { findLeafEngine }] = await Promise.all([
        import('/src/leaf/graph-index.ts'),
        import('/@fs${new URL('../../../packages/runtime/src/', import.meta.url).pathname}collab/editor-room-pool.ts'),
        import('/src/leaf/engine.ts'),
      ])
      const engine = await findLeafEngine()
      const pool = new EditorRoomPool(engine.crdt)
      const lease = createLeafGraphIndexes(engine, pool).acquire('${CREEK}')
      if (!lease.index.ready) await new Promise((resolve) => { const stop = lease.index.subscribe(() => { stop(); resolve() }) })
      const { index } = lease
      const says = ['${boardId}', 'gauge', 'fld-surveys'].map((id) => { const { title, kind, documentKind, parentId } = index.entry(id); return [title, kind, documentKind ?? null, parentId] })
      lease.release()
      return { says, after: [index.ready, index.entries().length, pool.snapshot().rooms.flatMap((room) => room.attachmentIds).length] }
    })()`) as { says: unknown; after: unknown }
    equal(read.says, [
      ['Creek food web', 'document', 'whiteboard', null],
      ['Tide gauge, all years', 'document', null, 'fld-surveys'],
      ['Surveys', 'folder', null, null],
    ], 'names, kinds and folders')
    equal(read.after, [false, 0, 0], 'a released index follows nothing')
    equal(errors, [], 'errors')
    await context.close()
  }],
]

let failed = 0
try {
  for (const [name, run] of steps) {
    try {
      await run()
      console.log(`ok   ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}\n${(error as Error).stack}`)
      for (const context of browser.contexts()) await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(`${steps.length - failed} of ${steps.length} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
