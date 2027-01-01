/**
 * wires-leaf-gardend-browser.mts: the Wires leaf in a real browser on a real gardend: as the Wires view of the live
 * app's right panel, and alone at an address.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:wires-leaf-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 *   SHOTS_DIR=<folder>   also write pictures
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import WebSocket from 'ws'
import type * as Y from 'yjs'
import { mcpText } from '../src/cell/loopback-mcp.js'
import { LoopbackCrdtBackend } from '../src/cell/loopback-crdt-backend.js'
import { blockIds, GRAPH, LEAF_SCENES } from './leaf-scenes.mjs'
import { openScene, pageText, settled, startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}
/** Ask until it answers as expected. The last answer is in the message. */
async function comes(ask: () => Promise<unknown>, expected: unknown, message: string, within = 15_000): Promise<void> {
  const until = Date.now() + within
  let answer: unknown
  do {
    answer = await ask()
    if (JSON.stringify(answer) === JSON.stringify(expected)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  } while (Date.now() < until)
  equal(answer, expected, message)
}

const YEAR = 'The salt marsh through a year'
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser: Browser = await engine.launch()
const call = async (name: string, args: Record<string, unknown>): Promise<string> => mcpText(await server.mcp.toolsCall(name, { graphId: GRAPH, ...args }))
/** Another client of the engine makes a wire. */
const wire = (wireId: string, sourceDocumentId: string, targetDocumentId: string, rest: Record<string, unknown> = {}): Promise<string> =>
  call('create_wires', { wires: [{ wireId, sourceDocumentId, targetDocumentId, predicate: 'relatedTo', ...rest }] })
/**
 * Wait until the engine lists the wire, or no longer does. A change made in the app is kept in the page first and shown
 * at once from the local copy of the graph; it is sent to the engine after that, and the engine then writes it where
 * `get_wires` reads. So the list on screen says nothing yet about the engine.
 */
const engineComesTo = (has: boolean, wireId: string, message: string, documentId = 'year'): Promise<void> =>
  comes(async () => (await call('get_wires', { documentId })).includes(wireId), has, `${message}: whether the engine has ${wireId}`)

const [year, transect] = await Promise.all([blockIds(server.mcp, 'year'), blockIds(server.mcp, 'transect')])
const board = /"documentId"\s*:\s*"([^"]+)"/.exec(await call('whiteboard_create', { title: 'Creek food web' }))![1]!
await wire('w-board', board, 'transect')
await wire('w-self', 'year', 'year', { sourceBlockId: year[0], targetBlockId: year[3], predicate: 'qualifies' })
await wire('w-two-way', 'year', 'transect', { bidirectional: true })

/** The workspace itself, as another client holds it. */
const room = new LoopbackCrdtBackend({
  mcpUrl: server.cell.mcpUrl,
  token: server.cell.token,
  WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
  fetchWorkspaceSnapshot: (graphId) => server.mcp.workspaceSnapshot(graphId),
}).open({ kind: 'workspace', graphId: GRAPH }, undefined)
await room.whenSynced
const wiresNow = (): string[] => [...(room.doc as Y.Doc).getMap('wires').keys()]
const SEEDED = ['w-bands', 'w-reading', 'w-pannes', 'w-board', 'w-self', 'w-two-way']
await comes(async () => SEEDED.every((id) => wiresNow().includes(id)), true, 'the wires to begin with, in the workspace')

/** Each case begins with the same wires and titles, however the one before it ended. */
async function putBack(failed: boolean): Promise<void> {
  // A case that stopped halfway may have left a change on its way to the engine.
  if (failed) await new Promise((resolve) => setTimeout(resolve, 2_000))
  for (const wireId of wiresNow()) if (!SEEDED.includes(wireId)) await call('delete', { type: 'wires', wireId })
  if (failed) await call('rename', { entityType: 'document', entityId: 'questions', newName: 'Open questions' })
  await comes(async () => wiresNow().filter((id) => !SEEDED.includes(id)), [], 'the wires a case has left behind')
}

const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]')
const composer = (page: Page): Locator => page.locator('sh-chat-panel hoja-editor [contenteditable="true"]')
const tab = (page: Page, id: string): Locator => page.locator(`sh-pane-tabs[data-pane="right"] [data-tab="${id}"]`)
const panel = (page: Page): Locator => page.locator('sh-wires-panel')
const card = (page: Page, wireId: string): Locator => panel(page).locator(`[data-wire-id="${wireId}"]`).first()
const control = (page: Page, wireId: string, name: string): Locator => card(page, wireId).locator(`[data-wire-panel-${name}]`)

/** The list as drawn: each section with its wires, in order. */
const listed = (page: Page): Promise<string[]> => panel(page).locator('.section-header, [data-wire-id]').evaluateAll((rows) =>
  rows.map((row) => row.getAttribute('data-wire-id') ?? (row.textContent ?? '').replace(/[^A-Za-z]/g, '')))
const YEARS = ['Outgoing', 'w-bands', 'w-reading', 'w-self', 'w-two-way', 'Incoming', 'w-pannes', 'w-self']
/** The number on the tab. */
const count = async (page: Page): Promise<number> => Number(/\d+/.exec(await tab(page, 'wires').innerText())?.[0] ?? 0)
const channels = (page: Page): Promise<{ document: string | null; selection: unknown }> => page.evaluate(() => {
  const { context } = (window as unknown as { __shrubberyShell: { context: { get(name: string): Record<string, unknown> | null } } }).__shrubberyShell
  return { document: (context.get('active-document')?.documentId ?? null) as string | null, selection: context.get('selection')?.kind ?? null }
})
const marked = (page: Page): Promise<string[]> => page.evaluate(() =>
  [...document.querySelector('sh-editor-host')!.shadowRoot!.querySelectorAll('[data-wire-highlighted]')].map((block) => (block.textContent ?? '').trim()))

interface App {
  readonly page: Page
  readonly errors: string[]
}

async function show(page: Page, documentId: string): Promise<void> {
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, GRAPH] as const)
  await comes(async () => (await channels(page)).document, documentId, 'the open document')
}

/** The app with a document open in its editor, and the Wires view of its right panel shown. */
async function appWith(documentId: string | null = 'year', viewport = { width: 1440, height: 900 }): Promise<App> {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce', colorScheme: 'light' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript(() => localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ theme: 'light' })))
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
  if (documentId) {
    await show(page, documentId)
    if (documentId !== board) await editor(page).locator('p').first().waitFor({ timeout: 60_000 })
  }
  await tab(page, 'wires').click()
  await panel(page).waitFor()
  return { page, errors }
}
async function done({ page, errors }: App): Promise<void> {
  equal(errors, [], 'errors')
  await page.context().close()
}

async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.SHOTS_DIR
  if (!folder) return
  mkdirSync(folder, { recursive: true })
  await page.mouse.move(700, 5)
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(folder, `${name}.png`) })
}

const scene = (name: string) => LEAF_SCENES.find((candidate) => candidate.name === name)!

const steps: [string, () => Promise<void>][] = [
  ['the panel lists the open document\'s wires both ways, as many as its tab says, and is a leaf', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => listed(page), YEARS, 'the wires of the document')
    await comes(() => count(page), 6, 'the number on the tab')
    equal(await panel(page).locator('.subject').innerText(), YEAR, 'the document it names')
    equal(await panel(page).evaluate((element) => element.closest('[data-layout-node-id]')!.getAttribute('data-layout-node-id')), 'workspace-panel:right:wires', 'the leaf it is in')
    const [box, body] = await Promise.all([panel(page).boundingBox(), page.locator('.right-panel-body').boundingBox()])
    equal(box, body, 'it fills the pane under the tabs')
    await picture(page, 'wires-year')
    await done(app)
  }],

  ['it follows the open document in place, to a board too, and is itself when nothing is open', async () => {
    const app = await appWith(null)
    const { page } = app
    await panel(page).getByText('No document open').waitFor()
    equal(await count(page), 0, 'the number on the tab with nothing open')
    equal(await panel(page).locator('[data-wire-panel-wire-document]').count(), 0, 'buttons that make a wire from no document')
    await picture(page, 'wires-nothing-open')
    await show(page, 'year')
    await comes(() => listed(page), YEARS, 'the first document')
    await panel(page).evaluate((element) => Object.assign(window, { __panel: element }))
    await show(page, 'questions')
    await comes(() => listed(page), ['Outgoing', 'w-pannes', 'Incoming', 'w-reading'], 'the next document')
    await show(page, board)
    await comes(() => listed(page), ['Outgoing', 'w-board'], 'a board')
    await comes(() => count(page), 1, 'the number on the tab for a board')
    equal(await panel(page).locator('.subject').innerText(), 'Creek food web', 'the board it names')
    equal(await panel(page).evaluate((element) => element === (window as unknown as { __panel: Element }).__panel), true, 'the same panel throughout')
    await done(app)
  }],

  ['what another client does shows in the list and on the tab, without a refresh', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => listed(page), YEARS, 'the wires to begin with')
    // The complete local copy of the graph has come, and nothing more is on its way.
    await page.waitForTimeout(4_000)
    let pulls = 0
    page.on('request', (request) => { if (request.postData()?.includes('source_pull')) pulls += 1 })
    await wire('w-elsewhere', 'questions', 'year')
    await comes(() => listed(page), [...YEARS.slice(0, 6), 'w-elsewhere', ...YEARS.slice(6)], 'with a wire made elsewhere')
    await comes(() => count(page), 7, 'the number on the tab')
    await call('delete', { type: 'wires', wireId: 'w-elsewhere' })
    await comes(() => listed(page), YEARS, 'after it was deleted elsewhere')
    await page.waitForTimeout(2_500)
    equal(pulls, 0, 'times the whole graph was pulled for it')
    await done(app)
  }],

  ['a wire is made with +, changed on its pinned card and deleted, in the engine', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => listed(page), YEARS, 'the wires to begin with')
    const known = new Set(await panel(page).locator('[data-wire-id]').evaluateAll((cards) => cards.map((element) => element.getAttribute('data-wire-id')!)))
    await panel(page).locator('[data-wire-panel-wire-document]').click()
    await page.getByText('Link to…', { exact: true }).waitFor()
    await page.keyboard.type('Transect')
    await page.waitForTimeout(600)
    await page.keyboard.press('Enter')
    let made: string | undefined
    await comes(async () => {
      made = (await panel(page).locator('[data-wire-id]').evaluateAll((cards) => cards.map((element) => element.getAttribute('data-wire-id')!))).find((id) => !known.has(id))
      return made !== undefined
    }, true, 'a new wire in the list')
    await engineComesTo(true, made!, 'the new wire')

    // Its pinned card is where a wire is changed: here, into one that goes both ways, which is a new wire for the engine.
    await card(page, made!).hover()
    await control(page, made!, 'pin-wire').click()
    const pin = page.locator('sh-wire-pinned-layer')
    await pin.locator('[data-wire-pinned-wire-bidirectional]').click()
    await comes(async () => {
      made = (await panel(page).locator('[data-wire-id]').evaluateAll((cards) => cards.map((element) => element.getAttribute('data-wire-id')!))).find((id) => !known.has(id))
      return made !== undefined && await card(page, made).locator('.bi').count() === 1
    }, true, 'the wire going both ways, in the list')
    await engineComesTo(true, made!, 'the changed wire')
    await page.keyboard.press('Escape')

    await card(page, made!).hover()
    await control(page, made!, 'delete').click()
    await comes(() => listed(page), YEARS, 'after deleting it')
    await comes(() => count(page), 6, 'the number on the tab')
    await engineComesTo(false, made!, 'the deleted wire')
    await done(app)
  }],

  ['refreshing a wire brings the other document\'s new title, and its passage opens under it', async () => {
    const app = await appWith()
    const { page } = app
    const title = card(page, 'w-reading').locator('.endpoint-title')
    await comes(() => title.innerText(), 'Open questions', 'the title to begin with')
    await call('rename', { entityType: 'document', entityId: 'questions', newName: 'Questions still open' })
    await card(page, 'w-reading').hover()
    await control(page, 'w-reading', 'refresh').click()
    await comes(() => title.innerText(), 'Questions still open', 'the title after a refresh')
    await call('rename', { entityType: 'document', entityId: 'questions', newName: 'Open questions' })
    await panel(page).locator('[data-wire-panel-refresh-all]').click()
    await comes(() => title.innerText(), 'Open questions', 'the title after refreshing all')
    await card(page, 'w-bands').hover()
    await control(page, 'w-bands', 'context').click()
    await panel(page).locator('.context-inline').getByText('Nine stakes at ten metre intervals').first().waitFor()
    await card(page, 'w-bands').hover()
    await control(page, 'w-bands', 'pin-wire').click()
    await page.locator('sh-wire-pinned-layer').getByText('Transect protocol').first().waitFor()
    await done(app)
  }],

  ['pointing at a wire marks its paragraph in the editor, and leaving it takes the mark away', async () => {
    const app = await appWith()
    const { page } = app
    await card(page, 'w-bands').hover()
    await comes(async () => (await marked(page)).length, 1, 'marked paragraphs')
    assert(/plants sort themselves/.test((await marked(page))[0]!), `the paragraph the wire is attached to: ${await marked(page)}`)
    await card(page, 'w-pannes').hover()
    await comes(async () => /Evaporation leaves salt/.test((await marked(page)).join()), true, 'the other wire’s paragraph')
    await page.mouse.move(700, 5)
    await comes(() => marked(page), [], 'marks once the pointer has left')
    await done(app)
  }],

  ['a wire opens its other end, at its passage, and the panel goes along', async () => {
    const app = await appWith()
    const { page } = app
    await card(page, 'w-bands').locator('.endpoint-title').click()
    await comes(() => channels(page), { document: 'transect', selection: 'document' }, 'what is open and selected')
    await editor(page).getByText('Nine stakes').first().waitFor()
    await comes(() => listed(page), ['Outgoing', 'w-two-way', 'Incoming', 'w-bands', 'w-board', 'w-two-way'].filter((id, at) => at !== 1 && id !== 'Outgoing'), 'the wires of the other end')
    assert(transect[0], 'the other end is a passage')
    await comes(async () => (await marked(page)).some((text) => text.includes('Nine stakes')), true, 'the passage it is attached to is marked')
    await done(app)
  }],

  ['Chat and Wires take turns, and the chat, its draft and the editor stay as they are', async () => {
    const app = await appWith()
    const { page } = app
    await tab(page, 'chat').click()
    await composer(page).click()
    await page.keyboard.type('A question not yet asked')
    await page.evaluate(() => {
      const host = document.querySelector('sh-editor-host')!
      const nodes = () => [document.querySelector('sh-chat-host'), document.querySelector('sh-chat-host')?.shadowRoot?.firstElementChild ?? null, document.querySelector('sh-editor-host'), host.shadowRoot!.querySelector('.editor-mount [contenteditable="true"]')]
      const held = nodes()
      Object.assign(window, { __same: () => nodes().map((node, at) => node !== null && node === held[at]), __gone: 0 })
      new MutationObserver((records) => {
        for (const { removedNodes } of records) for (const node of removedNodes) {
          if (node instanceof Element && (node.matches('sh-chat-host, sh-editor-host') || node.querySelector('sh-chat-host, sh-editor-host'))) (window as unknown as { __gone: number }).__gone += 1
        }
      }).observe(document.body, { childList: true, subtree: true })
    })
    for (const id of ['wires', 'chat', 'wires', 'chat']) {
      await tab(page, id).click()
      await (id === 'wires' ? card(page, 'w-bands') : composer(page)).waitFor()
      equal(await page.evaluate(() => (window as unknown as { __same(): boolean[] }).__same()), [true, true, true, true], `the same nodes after ${id}`)
    }
    equal(await page.evaluate(() => (window as unknown as { __gone: number }).__gone), 0, 'times one of them left the page')
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the draft')
    await done(app)
  }],

  ['a document whose text is read-only is wired like any other', async () => {
    const entry = (room.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('questions')!
    const writes = (page: Page) => panel(page).locator('[data-wire-panel-wire-document], [data-wire-panel-refresh-all], [data-wire-panel-refresh], [data-wire-panel-delete]').count()
    const app = await appWith('questions')
    try {
      entry.set('readOnly', true)
      await comes(() => app.page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]').count(), 0, 'its text can be edited')
      // Time for the page to have asked again whether it may be changed.
      await app.page.waitForTimeout(2_000)
      // Two wires with refresh and delete, and the two buttons above them.
      await comes(() => writes(app.page), 6, 'what writes is offered')
      await picture(app.page, 'wires-read-only')
      await wire('w-of-read-only', 'questions', 'transect')
      await card(app.page, 'w-of-read-only').hover()
      await control(app.page, 'w-of-read-only', 'refresh').click()
      await control(app.page, 'w-of-read-only', 'delete').click()
      await comes(() => listed(app.page), ['Outgoing', 'w-pannes', 'Incoming', 'w-reading'], 'after deleting one')
      await engineComesTo(false, 'w-of-read-only', 'the deleted wire', 'questions')

      const { page, errors } = await openScene(browser, server.origin, { ...scene('wires'), url: scene('wires').url.replace('=year', '=questions') })
      await comes(() => listed(page), ['Outgoing', 'w-pannes', 'Incoming', 'w-reading'], 'its wires, alone at an address')
      await comes(() => writes(page), 5, 'what writes, alone at an address, where + is not offered')
      equal(errors, [], 'errors')
      await page.context().close()
    } finally {
      entry.set('readOnly', false)
    }
    await done(app)
  }],

  ['in a narrow window, where one pane is shown at a time, a leaf in the right panel is shown with it', async () => {
    const app = await appWith()
    const { page } = app
    await page.setViewportSize({ width: 390, height: 800 })
    await page.waitForTimeout(500)
    // This shell opens the right panel for the chat. The rule that hides its other leaves must not reach inside one.
    equal(await panel(page).evaluate((element) => getComputedStyle(element.closest('[data-layout-node-kind="leaf"]')!).display), 'block', 'the leaf inside the pane')
    await done(app)
  }],

  ['alone at an address, with no editor and no sidebar, it lists the wires and hears what is done elsewhere', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('wires'))
    await comes(() => listed(page), YEARS, 'the wires')
    equal(await page.evaluate(() => window.__leaf!.header?.status), YEAR, 'the header names the document')
    equal(await page.evaluate(`(() => {
      const found = performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /tiptap|prosemirror|editor-kernel|hoja/i.test(name))
      const walk = (root) => root.querySelectorAll('*').forEach((element) => {
        if (element.matches('[contenteditable], .ProseMirror, hoja-editor, sh-editor-host, sh-file-pane, mn-sidebar-panel')) found.push(element.tagName)
        if (element.shadowRoot) walk(element.shadowRoot)
      })
      walk(document)
      return found
    })()`), [], 'editors and sidebars on the page')
    equal(await panel(page).locator('[data-wire-panel-wire-document], [data-wire-panel-pin], [data-wire-panel-pin-wire], [data-wire-panel-pin-block]').count(), 0, 'what only the app can do is not offered')
    await wire('w-while-alone', 'transect', 'year')
    await comes(async () => (await listed(page)).includes('w-while-alone'), true, 'a wire made elsewhere')
    await card(page, 'w-while-alone').hover()
    await control(page, 'w-while-alone', 'delete').click()
    await comes(() => listed(page), YEARS, 'after deleting it here')
    await engineComesTo(false, 'w-while-alone', 'the deleted wire')
    await picture(page, 'wires-alone')

    await card(page, 'w-bands').locator('.endpoint-title').click()
    equal(await page.evaluate(() => window.__leaf!.navigations.map(({ target, at }) => ({ target, at }))), [
      { target: { kind: 'document', graphId: GRAPH, documentId: 'transect' }, at: { blockId: transect[0] } },
    ], 'what it asked the page to open')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['alone, it follows the open document, and says so when there is none', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('wires-following'))
    await comes(() => listed(page), YEARS, 'the wires of the first')
    await page.evaluate((graphId) => window.__leaf!.setContext('active-document', { kind: 'document', graphId, documentId: 'questions' }), GRAPH)
    await comes(() => listed(page), ['Outgoing', 'w-pannes', 'Incoming', 'w-reading'], 'the wires of the next')
    await page.evaluate(() => window.__leaf!.setContext('active-document', null))
    await settled(page, 'empty')
    assert((await pageText(page)).includes('Open a document to see its wires.'), await pageText(page))
    equal(errors, [], 'errors')
    await page.context().close()
  }],
]

const only = process.env.ONLY
let failed = 0
const chosen = steps.filter(([name]) => !only || name.includes(only))
try {
  for (const [name, run] of chosen) {
    let ended = false
    try {
      await run()
      ended = true
      console.log(`ok   ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}\n${(error as Error).stack}`)
      const [page] = browser.contexts().at(-1)?.pages() ?? []
      if (page) await picture(page, `failed-${failed}`)
      for (const context of browser.contexts()) await context.close()
    } finally {
      await putBack(!ended)
    }
  }
} finally {
  room.destroy()
  await browser.close()
  await server.close()
}
console.log(`${chosen.length - failed} of ${chosen.length} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
