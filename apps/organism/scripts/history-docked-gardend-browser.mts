/**
 * history-docked-gardend-browser.mts: Version history as a person asks for it in the app, in a real browser on a real
 * gardend. However it is asked for, it is one leaf: beside the document in a wide window, in the document's place in a
 * window with one pane. The leaf alone at an address is leaf-gardend-browser.mts; the two docking commands and what
 * docking must not disturb are companions-gardend-browser.mts.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:history-docked-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import WebSocket from 'ws'
import type * as Y from 'yjs'
import { LoopbackCrdtBackend } from '../src/cell/loopback-crdt-backend.js'
import { cellHistory, GRAPH, writeDocument } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}

const YEAR = 'The salt marsh through a year'
const TRANSECT = 'Transect protocol'

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
/** The end of the line: a Mac's End scrolls and leaves the caret where it is. */
const LINE_END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
const server = await startLeafServer()
const browser: Browser = await engine.launch()
const history = cellHistory(server)

const node = (page: Page, id: string): Locator => page.locator(`sh-workspace-surface [data-layout-node-id="${id}"]`)
const head = (page: Page): Locator => node(page, 'companion:centre:head')
const leaf = (page: Page): Locator => node(page, 'companion:centre')
const panel = (page: Page): Locator => leaf(page).locator('mn-doc-history-panel')
const dialog = (page: Page): Locator => page.locator('mn-confirmation-dialog')
const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]')
const said = (page: Page): Locator => panel(page).locator('[role="alert"]')

/** Every Version history on the page, by the leaf it is in. The overlay that once held one was in no leaf. */
const histories = (page: Page): Promise<(string | null)[]> => page.locator('mn-doc-history-panel').evaluateAll(
  (panels) => panels.map((element) => element.closest('[data-layout-node-kind="leaf"]')?.getAttribute('data-layout-node-id') ?? null),
)
const status = (page: Page): Promise<string> => head(page).locator('.leaf-status').innerText()
const editorHasKeys = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement?.localName === 'sh-editor-host' && !!document.activeElement.shadowRoot?.activeElement)

/** The comparison as drawn: each side's marked lines. */
const comparison = async (page: Page) => ({
  pair: (await panel(page).locator('.side-pill').allInnerTexts()).map((text) => text.trim()),
  removed: await panel(page).locator('[data-side="older"] .diff-line:is([data-kind="removed"], [data-kind="changed"]) .line-text').allInnerTexts(),
  added: await panel(page).locator('[data-side="newer"] .diff-line:is([data-kind="added"], [data-kind="changed"]) .line-text').allInnerTexts(),
})

interface App {
  readonly page: Page
  readonly errors: string[]
}

async function openDocument(page: Page, documentId: string): Promise<void> {
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, GRAPH] as const)
}

/** The app on the seeded graph, with `documentId` open in its editor. */
async function appWith(documentId: string, { width = 1440, height = 900, touch = false } = {}): Promise<App> {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce',
    colorScheme: 'light',
    ...(touch ? { isMobile: true, hasTouch: true } : {}),
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript(() => localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ theme: 'light' })))
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
  await openDocument(page, documentId)
  await page.waitForFunction(
    () => !!document.querySelector('sh-editor-host')?.shadowRoot?.querySelector('.editor-mount [contenteditable="true"]')?.textContent?.trim(),
    undefined,
    { timeout: 60_000 },
  )
  return { page, errors }
}

/** Wait until the docked leaf has listed its versions. */
const listed = (page: Page): Promise<void> => panel(page).locator('.rail-row').first().waitFor({ timeout: 30_000 })

/** The editor's toolbar, the way most people ask: its Version history button, or that item of its menu where the button does not fit. */
async function fromToolbar(page: Page): Promise<void> {
  const toolbar = page.locator('sh-editor-host:not([aria-hidden="true"]) mn-editor-toolbar')
  // On a phone the toolbar is five buttons, and the rest is a sheet that the last of them opens.
  const tools = toolbar.locator('[data-compact-tools-toggle]')
  if (await tools.isVisible()) await tools.click()
  const button = toolbar.locator('[data-version-history-open]')
  if (await button.isVisible()) await button.click()
  else {
    await toolbar.locator('[data-toolbar-more]').first().click()
    await toolbar.locator('[data-menu-item-id="history"]').first().click()
  }
  await listed(page)
}

/** The command palette, as a person uses it. */
async function fromPalette(page: Page): Promise<void> {
  await page.keyboard.press('Control+k')
  const switcher = page.locator('mn-document-switcher')
  await switcher.locator('input.input').fill('Open Version History')
  await switcher.locator('[data-action-id="document.history"]').click()
  await listed(page)
}

/** Wait until the comparison of these two sides has been read and drawn: as lines, or as the sentence that there are none to mark. */
async function compared(page: Page, older: string | RegExp, newer: string | RegExp): Promise<void> {
  await panel(page).locator('.side-pill[data-side="older"]', { hasText: older }).waitFor({ timeout: 30_000 })
  await panel(page).locator('.side-pill[data-side="newer"]', { hasText: newer }).waitFor({ timeout: 30_000 })
  await panel(page).locator('.diff-line').or(panel(page).getByText('No changes')).first().waitFor({ timeout: 30_000 })
}

async function close(page: Page): Promise<void> {
  await head(page).getByRole('button', { name: 'Close Version history' }).click()
  await leaf(page).waitFor({ state: 'detached', timeout: 5_000 })
}

/** One leaf beside the document, on this document, and no Version history anywhere else. */
async function oneLeafOn(page: Page, title: string, how: string): Promise<void> {
  await head(page).locator('.leaf-status', { hasText: title }).waitFor({ timeout: 30_000 })
    .catch(async () => { throw new Error(`${how}: the leaf is on “${await status(page).catch(() => '(none)')}”, not “${title}”`) })
  equal(await histories(page), ['companion:centre'], `${how}: every Version history on the page`)
  equal(await page.locator('[data-doc-history-overlay]').count(), 0, `${how}: overlays`)
}

/** What the panel says, for a failure's message. */
const text = async (page: Page): Promise<string> => (await panel(page).innerText().catch(() => '(no panel)')).replace(/\s+/g, ' ').slice(0, 900)

const live = async (documentId: string): Promise<string> => (await history.text(GRAPH, documentId, 'live')).text

/** Type at the end of the document's first paragraph. */
async function type(page: Page, words: string): Promise<void> {
  for (let attempt = 0; !(await editor(page).innerText()).includes(words.trim()); attempt += 1) {
    // The editor takes keys once its room has synced; until then a click lands on nothing.
    assert(attempt < 20, `the editor took no typing: ${await editor(page).innerText()}`)
    await editor(page).locator('p').first().click({ position: { x: 60, y: 10 } })
    await page.waitForTimeout(300)
    if (await editorHasKeys(page)) {
      await page.keyboard.press(LINE_END)
      await page.keyboard.type(words)
    }
  }
}

/** A document with two kept versions and a third state as it is now. */
async function threeStates(documentId: string, title: string, [first, second, now]: readonly [string, string, string], [firstLabel, secondLabel]: readonly [string, string]): Promise<void> {
  await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title })
  const keep = async (label: string): Promise<void> => {
    const [newest] = (await history.list(GRAPH, documentId, 1)).snapshots
    await history.bookmark(GRAPH, documentId, newest!.id, label)
  }
  await writeDocument(server.mcp, documentId, first)
  await keep(firstLabel)
  await new Promise((done) => setTimeout(done, 1_100)) // the versions are told apart by their second
  await writeDocument(server.mcp, documentId, first, second)
  await keep(secondLabel)
  await new Promise((done) => setTimeout(done, 1_100))
  await writeDocument(server.mcp, documentId, first, second, now)
}

const steps: [string, () => Promise<void>][] = [
  // ── each way of asking ─────────────────────────────────────────────────────────────────────────────────────────
  ['the editor\'s menu opens it beside the document, which stays as it was', async () => {
    const { page, errors } = await appWith('year')
    await type(page, ' Its room has synced.')
    await page.evaluate(() => Object.assign(window, { __editor: document.querySelector('sh-editor-host') }))
    await fromToolbar(page)
    await oneLeafOn(page, YEAR, 'the editor\'s menu')
    assert(await page.evaluate(() => (window as unknown as { __editor: Element }).__editor === document.querySelector('sh-editor-host')), 'the editor is the one that was there')
    const [written, beside] = [(await editor(page).boundingBox())!, (await leaf(page).boundingBox())!]
    assert(beside.x >= written.x + written.width - 1 && beside.width >= 320, `it stands beside the document, not over it: ${JSON.stringify({ written, beside })}`)
    await type(page, ' And is still written in.')
    await panel(page).locator('.diff-line', { hasText: 'And is still written in.' }).first().waitFor({ timeout: 15_000 })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['Mod+Shift+H opens it from inside the document, and a second press does not make a second one', async () => {
    const { page, errors } = await appWith('year')
    await type(page, ' Keys go here.')
    await page.keyboard.press('ControlOrMeta+Shift+H')
    await listed(page)
    await oneLeafOn(page, YEAR, 'the keys')
    await panel(page).locator('.rail-row', { hasText: 'First walk' }).click()
    await compared(page, 'First walk', 'Live (now)')
    await page.evaluate(() => Object.assign(window, { __panel: document.querySelector('mn-doc-history-panel') }))
    await editor(page).locator('p').first().click({ position: { x: 60, y: 10 } })
    await page.keyboard.press('ControlOrMeta+Shift+H')
    await page.waitForTimeout(1_000)
    await oneLeafOn(page, YEAR, 'the keys, again')
    assert(await page.evaluate(() => (window as unknown as { __panel: Element }).__panel === document.querySelector('mn-doc-history-panel')), 'it is the leaf that was there')
    equal((await comparison(page)).pair[0], 'First walk', 'the version that was chosen in it')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['the palette\'s Open Version History opens it, and a row\'s menu turns it to that row\'s document', async () => {
    const { page, errors } = await appWith('year')
    await fromPalette(page)
    await oneLeafOn(page, YEAR, 'the palette')

    await page.locator('mn-sidebar-panel [role="treeitem"][data-node-id="transect"]').click({ button: 'right' })
    await page.locator('mn-context-menu button[data-menu-item-id="document.history"]').click()
    await editor(page).getByText('Nine stakes at ten metre intervals').first().waitFor({ timeout: 60_000 })
    await oneLeafOn(page, TRANSECT, 'a row\'s menu')
    await panel(page).locator('.rail-row', { hasText: 'As first planned' }).waitFor({ timeout: 30_000 })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a change the chat lists opens it at the version from before that turn, and at each asking where it was asked to stand', async () => {
    const documentId = 'ledger'
    await threeStates(documentId, 'Ledger', ['Opening balance.', 'A deposit.', 'A withdrawal.'], ['First entry', 'Second entry'])
    const kept = (await history.list(GRAPH, documentId, 50)).snapshots
    const timeOf = (label: string): number => {
      const at = kept.find((version) => version.label === label)?.createdAt
      assert(at !== undefined, `a version labelled ${label}: ${JSON.stringify(kept)}`)
      return typeof at === 'number' ? at : /^\d+$/.test(String(at)) ? Number(at) : new Date(at).getTime()
    }
    // What the chat's "History" link beside a changed document says: the document, and when the turn began.
    const ask = (page: Page, before?: number): Promise<void> => page.locator('sh-chat-panel').first().evaluate(
      (chat, intent) => (chat as unknown as { onChangeAction(intent: unknown): void }).onChangeAction(intent),
      { type: 'open-history', documentId, ...(before === undefined ? {} : { before }) },
    )
    const { page, errors } = await appWith('year')

    // A turn that began just after the first entry was kept.
    await ask(page, timeOf('First entry') + 1)
    await editor(page).getByText('A withdrawal.').first().waitFor({ timeout: 60_000 })
    await oneLeafOn(page, 'Ledger', 'the chat\'s link')
    await compared(page, 'First entry', 'Live (now)')
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await text(page)}\n${error.message}`) })
    equal((await comparison(page)).added, ['A deposit.', 'A withdrawal.'], 'what has come since the version before the turn')

    // The link of a later turn: the leaf stands where this one asks, not where the last one left it.
    await ask(page, timeOf('Second entry') + 1)
    await compared(page, 'Second entry', 'Live (now)')
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await text(page)}\n${error.message}`) })
    equal((await comparison(page)).added, ['A withdrawal.'], 'what has come since the version before the later turn')
    await oneLeafOn(page, 'Ledger', 'the chat\'s link, for a later turn')

    // A turn whose start is not known: no version is picked in its place.
    await ask(page)
    await panel(page).locator('mn-empty-state[title="No version from before this change"]').waitFor({ timeout: 30_000 })
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await text(page)}\n${error.message}`) })
    assert(await panel(page).locator('.rail-row').count() >= 3, 'its versions are still listed')
    await oneLeafOn(page, 'Ledger', 'the chat\'s link, for a turn of unknown time')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['Settings\' Open document history closes Settings and opens it beside the document', async () => {
    const { page, errors } = await appWith('year')
    await page.locator('mn-top-bar button.settings-action').click()
    const settings = page.locator('mn-settings-page')
    await settings.locator('button.nav-item[data-section-id="history"]').click({ timeout: 60_000 })
    await settings.getByRole('button', { name: 'Open document history' }).click()
    await listed(page)
    await settings.waitFor({ state: 'detached', timeout: 10_000 })
    await oneLeafOn(page, YEAR, 'Settings')
    assert(await leaf(page).isVisible() && await editor(page).isVisible(), 'the document and its history can both be seen')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  // ── what it does, which the overlay did ────────────────────────────────────────────────────────────────────────
  ['a heading, a list and a quotation that have not changed show no changes', async () => {
    const documentId = 'kit'
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: 'Field kit' })
    await server.mcp.toolsCall('write_document', {
      graphId: GRAPH,
      documentId,
      format: 'markdown',
      awaitDurable: true,
      content: '## Before you leave\n\n- Tide table\n- Quadrat and stakes\n\n> Never work the creek alone.\n\nRecord the time at each stake.\n',
    })
    const { page, errors } = await appWith(documentId)
    await fromToolbar(page)
    await compared(page, /./, 'Live (now)')
    const { removed, added } = await comparison(page)
    equal([removed, added], [[], []], 'nothing is marked as changed')
    await panel(page).getByText('No changes').waitFor()
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['what was typed a moment ago is in the comparison', async () => {
    const { page, errors } = await appWith('transect')
    await type(page, ' Typed just before History opened.')
    await fromToolbar(page)
    await panel(page).locator('[data-side="newer"] .diff-line', { hasText: 'Typed just before History opened.' }).first().waitFor({ timeout: 15_000 })
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await text(page)}\n${error.message}`) })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a refused restore turns a comparison of two versions to the document as it is', async () => {
    const documentId = 'creek'
    await threeStates(documentId, 'Creek', ['The creek at low water.', 'The creek at high water.', 'The creek in flood.'], ['Low water', 'High water'])
    const { page, errors } = await appWith(documentId)
    await fromToolbar(page)
    const row = (label: string) => panel(page).locator('.rail-row', { hasText: label })
    await row('Low water').click()
    await compared(page, 'Low water', 'Live (now)')
    await panel(page).getByRole('button', { name: 'Focus newer' }).click()
    await panel(page).getByRole('button', { name: 'Focus older' }).waitFor()
    await row('High water').click()
    await compared(page, 'Low water', 'High water')

    await panel(page).getByRole('button', { name: /restore older/i }).first().click()
    await dialog(page).getByRole('button', { name: /restore/i }).waitFor()
    await writeDocument(server.mcp, documentId, 'Written elsewhere.')
    await dialog(page).getByRole('button', { name: /restore/i }).click()
    await said(page).getByText('The document changed after you opened its history').waitFor({ timeout: 15_000 })
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await text(page)}\n${error.message}`) })
    await compared(page, 'Low water', 'Live (now)')
    await panel(page).getByText('Written elsewhere.').first().waitFor({ timeout: 15_000 })
    equal(await live(documentId), 'Written elsewhere.', 'the document after a refused restore')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a restore is refused when the document changed after it was shown, and then goes through over what is shown', async () => {
    const documentId = 'stakes'
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: 'Stakes' })
    await writeDocument(server.mcp, documentId, 'Nine stakes.')
    const [version] = (await history.list(GRAPH, documentId, 1)).snapshots
    await history.bookmark(GRAPH, documentId, version!.id, 'As first set out')
    await writeDocument(server.mcp, documentId, 'Nine stakes, and a tenth at the creek.')

    const { page, errors } = await appWith(documentId)
    await fromToolbar(page)
    await panel(page).locator('.rail-row', { hasText: 'As first set out' }).first().click()
    await panel(page).getByText('Nine stakes, and a tenth at the creek.').first().waitFor()
    const restore = async (): Promise<void> => {
      await panel(page).getByRole('button', { name: /restore older/i }).first().click()
      await dialog(page).getByRole('button', { name: /restore/i }).waitFor()
    }
    await restore()
    // Someone else writes while the question is on the screen.
    await writeDocument(server.mcp, documentId, 'Written elsewhere.')
    await dialog(page).getByRole('button', { name: /restore/i }).click()
    await said(page).getByText('The document changed after you opened its history').waitFor({ timeout: 15_000 })
    await panel(page).getByText('Written elsewhere.').first().waitFor({ timeout: 15_000 })
    equal(await live(documentId), 'Written elsewhere.', 'the document after a refused restore')

    await restore()
    await dialog(page).getByRole('button', { name: /restore/i }).click()
    for (let attempt = 0; await live(documentId) !== 'Nine stakes.'; attempt += 1) {
      assert(attempt < 50, `the document was not restored: ${await live(documentId)}`)
      await page.waitForTimeout(200)
    }
    await editor(page).getByText('Nine stakes.', { exact: true }).waitFor({ timeout: 20_000 })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['Close takes it off the screen and gives the keyboard to the document', async () => {
    const { page, errors } = await appWith('questions')
    await type(page, ' Its room has synced.')
    await fromToolbar(page)
    await compared(page, /./, 'Live (now)')
    await head(page).getByRole('button', { name: 'Close Version history' }).focus()
    await page.keyboard.press('Enter')
    await leaf(page).waitFor({ state: 'detached', timeout: 5_000 })
    equal(await histories(page), [], 'Version history on the page after Close')
    assert(await editorHasKeys(page), 'the document has the keyboard')
    await page.keyboard.type(' Typed on.')
    assert((await editor(page).innerText()).includes('Typed on.'), `and takes what is typed: ${await editor(page).innerText()}`)
    // Asked for again, it is a new look at the document: nothing of the closed one is kept.
    await fromToolbar(page)
    await compared(page, /./, 'Live (now)')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['someone who may not change the document is offered nothing that writes, and is refused what was offered before', async () => {
    const documentId = 'tides'
    await threeStates(documentId, 'Tides', ['Springs at new moon.', 'Neaps at the quarters.', 'A surge in March.'], ['New moon', 'Quarters'])
    const room = new LoopbackCrdtBackend({
      mcpUrl: server.cell.mcpUrl,
      token: server.cell.token,
      WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
      fetchWorkspaceSnapshot: (graphId) => server.mcp.workspaceSnapshot(graphId),
    }).open({ kind: 'workspace', graphId: GRAPH }, undefined)
    await room.whenSynced
    const entry = (room.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get(documentId)!
    const writes = (page: Page): Promise<string[]> => panel(page).getByRole('button', { name: /save|restore|delete|bookmark/i }).allInnerTexts()
    const { page, errors } = await appWith(documentId)
    try {
      await fromToolbar(page)
      await compared(page, /./, 'Live (now)')
      assert((await writes(page)).length >= 2, 'a document that can be changed offers Save and Restore')

      // The document is closed to changes while Restore is still drawn. The engine answers from its projection of
      // the workspace, a moment after the workspace changed: until then the app asks, and is told no here.
      entry.set('readOnly', true)
      const restore = panel(page).getByRole('button', { name: /restore older/i }).first()
      const refusal = said(page).getByText('This document may no longer be changed.')
      for (let attempt = 0; ; attempt += 1) {
        assert(attempt < 40, `Restore was still offered and asked about: ${await text(page)}`)
        await restore.click()
        await dialog(page).getByRole('button', { name: /restore/i }).or(refusal).first().waitFor({ timeout: 15_000 })
        if (await refusal.isVisible()) break
        await dialog(page).getByRole('button', { name: /cancel/i }).click()
        await page.waitForTimeout(250)
      }
      equal(await dialog(page).getByRole('button', { name: /restore/i }).count(), 0, 'questions asked of someone who is refused')
      equal(await writes(page), [], 'what writes, once the app has been told no')
      equal(await live(documentId), 'Springs at new moon.\nNeaps at the quarters.\nA surge in March.', 'the document')

      // Asked for afresh, it offers its versions to read and nothing else.
      await close(page)
      await fromPalette(page)
      await compared(page, /./, 'Live (now)')
      equal(await writes(page), [], 'what writes, in a leaf opened on a document that may not be changed')
      assert(await panel(page).locator('.rail-row').count() >= 3, 'its versions can still be read')
      equal(errors, [], 'errors')
    } finally {
      entry.set('readOnly', false)
      room.destroy()
    }
    await page.context().close()
  }],

  // ── where nothing can stand beside the document ────────────────────────────────────────────────────────────────
  ['in a window with one pane it stands in the document\'s place until it is closed, and goes with its document', async () => {
    const { page, errors } = await appWith('year', { width: 900, height: 800 })
    await type(page, ' Its room has synced.')
    await page.keyboard.press('Control+k')
    const switcher = page.locator('mn-document-switcher')
    await switcher.locator('input.input').fill('Version history')
    await page.waitForTimeout(300)
    equal(
      (await switcher.locator('[data-action-id]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-action-id')!))).filter((id) => /history/.test(id)),
      ['document.history'],
      'the ways of asking that a one-pane window offers',
    )
    await switcher.locator('[data-action-id="document.history"]').click()
    await listed(page)
    await oneLeafOn(page, YEAR, 'a one-pane window')
    const surface = (await page.locator('sh-workspace-surface').boundingBox())!
    const [top, body] = [(await head(page).boundingBox())!, (await leaf(page).boundingBox())!]
    assert(Math.abs(top.width - surface.width) < 2 && Math.abs(body.width - surface.width) < 2 && Math.abs(body.y + body.height - (surface.y + surface.height)) < 2,
      `it takes the pane: ${JSON.stringify({ surface, top, body })}`)
    assert(await page.evaluate(() => {
      const leafAt = (x: number, y: number): string | null | undefined => document.elementFromPoint(x, y)?.closest('[data-layout-node-kind="leaf"]')?.getAttribute('data-layout-node-id')
      return leafAt(innerWidth / 2, innerHeight / 2) === 'companion:centre'
    }), 'it is what is seen there, not the document under it')
    await compared(page, /./, 'Live (now)')

    await close(page)
    assert(await editor(page).isVisible(), 'the document is back')
    assert(await editorHasKeys(page), 'and has the keyboard')

    // It is of its document: when another is opened, it is not kept to come back over that one or this one.
    await fromPalette(page)
    await openDocument(page, 'transect')
    await editor(page).getByText('Nine stakes at ten metre intervals').first().waitFor({ timeout: 60_000 })
    await leaf(page).waitFor({ state: 'detached', timeout: 10_000 })
    await openDocument(page, 'year')
    await editor(page).getByText('A salt marsh is a meadow').first().waitFor({ timeout: 60_000 })
    await page.waitForTimeout(1_000)
    equal(await histories(page), [], 'Version history, back at the first document')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a window made narrow keeps it in the document\'s place, and made wide again stands it beside the document', async () => {
    const { page, errors } = await appWith('year')
    await fromToolbar(page)
    await panel(page).locator('.rail-row', { hasText: 'First walk' }).click()
    await compared(page, 'First walk', 'Live (now)')
    await page.evaluate(() => Object.assign(window, { __panel: document.querySelector('mn-doc-history-panel') }))
    const same = (): Promise<boolean> => page.evaluate(() => (window as unknown as { __panel: Element }).__panel === document.querySelector('mn-doc-history-panel'))

    await page.setViewportSize({ width: 900, height: 800 })
    await page.waitForFunction(() => document.querySelector('[data-organism-mobile-shell="true"][data-mobile-history="true"]') !== null, undefined, { timeout: 10_000 })
    for (let attempt = 0; ; attempt += 1) {
      const [surface, body] = [(await page.locator('sh-workspace-surface').boundingBox())!, (await leaf(page).boundingBox())!]
      if (Math.abs(body.width - surface.width) < 2 && Math.abs(body.x - surface.x) < 2) break
      assert(attempt < 20, `it takes the pane: ${JSON.stringify({ surface, body, between: await leaf(page).evaluate((element) => {
        const boxes: string[] = []
        for (let at = element.parentElement; at && at.localName !== 'sh-workspace-surface'; at = at.parentElement) {
          const box = at.getBoundingClientRect()
          boxes.push(`${at.localName}#${at.getAttribute('data-layout-node-id') ?? at.className} ${getComputedStyle(at).position}/${getComputedStyle(at).display} ${Math.round(box.x)}+${Math.round(box.width)}`)
        }
        return boxes
      }) })}`)
      await page.waitForTimeout(250)
    }
    assert(await same(), 'it is the leaf that was there')
    equal((await comparison(page)).pair[0], 'First walk', 'the version that was chosen in it')

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForFunction(() => document.querySelector('[data-organism-mobile-shell="true"]') === null, undefined, { timeout: 10_000 })
    for (let attempt = 0; ; attempt += 1) {
      const [written, beside] = [(await editor(page).boundingBox())!, (await leaf(page).boundingBox())!]
      if (written.width > 320 && beside.width >= 320 && beside.x >= written.x + written.width - 1) break
      assert(attempt < 20, `it stands beside the document again: ${JSON.stringify({ written, beside })}`)
      await page.waitForTimeout(250)
    }
    assert(await same(), 'and is still that leaf')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['on a phone it is asked for from the editor\'s menu, Back leaves it for the document, and nothing raises the keyboard', async () => {
    const { page, errors } = await appWith('year', { width: 390, height: 844, touch: true })
    await page.locator('[data-organism-mobile-shell="true"][data-mobile-view="document"]').waitFor({ timeout: 30_000 })
    await fromToolbar(page)
    await oneLeafOn(page, YEAR, 'a phone')
    const surface = (await page.locator('sh-workspace-surface').boundingBox())!
    const body = (await leaf(page).boundingBox())!
    assert(Math.abs(body.width - surface.width) < 2 && body.height > surface.height - 60, `it takes the pane: ${JSON.stringify({ surface, body })}`)
    await compared(page, /./, 'Live (now)')

    await page.locator('.organism-mobile-back').click()
    await leaf(page).waitFor({ state: 'detached', timeout: 5_000 })
    await page.locator('[data-organism-mobile-shell="true"][data-mobile-view="document"]').waitFor()
    assert(await editor(page).isVisible(), 'Back leaves the document on the screen')
    // A caret put in the document would raise the keyboard of a phone over it.
    equal(await editorHasKeys(page), !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)), 'the document has the keyboard only where there is one to have')

    await fromToolbar(page)
    await close(page)
    assert(await editor(page).isVisible(), 'Close leaves the document on the screen too')

    // Asked for from Sophia, where the chat is: it is shown where its document is, so that comes forward.
    await page.locator('mn-mobile-tabs button.destination:visible').filter({ hasText: 'Sophia' }).first().click()
    await page.locator('[data-organism-mobile-shell="true"][data-mobile-root="sophia"]').waitFor({ timeout: 10_000 })
    await page.locator('sh-chat-panel').first().evaluate(
      (chat) => (chat as unknown as { onChangeAction(intent: unknown): void }).onChangeAction({ type: 'open-history', documentId: 'year' }),
    )
    await page.locator('[data-organism-mobile-shell="true"][data-mobile-view="document"][data-mobile-history="true"]').waitFor({ timeout: 10_000 })
    await oneLeafOn(page, YEAR, 'a phone, from Sophia')
    assert(await leaf(page).isVisible(), 'and can be seen')
    equal(errors, [], 'errors')
    await page.context().close()
  }],
]

/** ONLY=<words of a case's name> runs the cases whose names have them; `|` between words of several cases. */
const only = process.env.ONLY?.split('|')
const chosen = steps.filter(([name]) => !only || only.some((words) => name.includes(words)))
let failed = 0
try {
  for (const [name, run] of chosen) {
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
console.log(`${chosen.length - failed} of ${chosen.length} passed (${engine.name()})`)
if (!chosen.length) process.exit(1)
process.exit(failed ? 1 : 0)
