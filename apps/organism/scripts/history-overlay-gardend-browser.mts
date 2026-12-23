/**
 * history-overlay-gardend-browser.mts: Version history as the app opens it over a document, in a real browser on a
 * real gardend. The leaf alone at an address is leaf-gardend-browser.mts; this is the same panel inside the shell.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:history-overlay-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { chromium, webkit, type Browser, type Page } from 'playwright'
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

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser: Browser = await engine.launch()
const history = cellHistory(server)

const panel = (page: Page) => page.locator('mn-doc-history-panel')
const dialog = (page: Page) => page.locator('mn-confirmation-dialog')

/** The comparison as drawn: each side's marked lines. */
const comparison = async (page: Page) => ({
  pair: (await panel(page).locator('.side-pill').allInnerTexts()).map((text) => text.trim()),
  removed: await panel(page).locator('[data-side="older"] .diff-line:is([data-kind="removed"], [data-kind="changed"]) .line-text').allInnerTexts(),
  added: await panel(page).locator('[data-side="newer"] .diff-line:is([data-kind="added"], [data-kind="changed"]) .line-text').allInnerTexts(),
  same: await panel(page).locator('[data-side="newer"] .diff-line[data-kind="same"]').count(),
})

/** The app on the seeded graph, with `documentId` open in its editor. */
async function appWith(documentId: string): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, GRAPH] as const)
  await page.waitForFunction(
    () => !!document.querySelector('sh-editor-host')?.shadowRoot?.querySelector('.editor-mount [contenteditable="true"]')?.textContent?.trim(),
    undefined,
    { timeout: 60_000 },
  )
  return { page, errors }
}

async function openHistory(page: Page): Promise<void> {
  await page.locator('mn-editor-toolbar [data-toolbar-more]').first().click()
  await page.locator('mn-editor-toolbar [data-menu-item-id="history"]').first().click()
  await panel(page).locator('.rail-row').first().waitFor({ timeout: 30_000 })
}

/** Wait until the comparison of these two sides has been read and drawn: as lines, or as the sentence that there are none to mark. */
async function compared(page: Page, older: string | RegExp, newer: string | RegExp): Promise<void> {
  await panel(page).locator('.side-pill[data-side="older"]', { hasText: older }).waitFor({ timeout: 30_000 })
  await panel(page).locator('.side-pill[data-side="newer"]', { hasText: newer }).waitFor({ timeout: 30_000 })
  await panel(page).locator('.diff-line').or(panel(page).getByText('No changes')).first().waitFor({ timeout: 30_000 })
}

/** What the panel says, for a failure's message. */
const said = async (page: Page): Promise<string> => (await panel(page).innerText().catch(() => '(no panel)')).replace(/\s+/g, ' ').slice(0, 900)

const live = async (documentId: string): Promise<string> => (await history.text(GRAPH, documentId, 'live')).text

const steps: [string, () => Promise<void>][] = [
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
    await openHistory(page)
    await compared(page, /./, 'Live (now)')
    const { removed, added } = await comparison(page)
    equal([removed, added], [[], []], 'nothing is marked as changed')
    await panel(page).getByText('No changes').waitFor()
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['what was typed a moment ago is in the comparison', async () => {
    const { page, errors } = await appWith('transect')
    // The editor takes keys once its room has synced; until then a click lands on nothing.
    const body = page.locator('sh-editor-host .editor-mount [contenteditable="true"]')
    for (let attempt = 0; !/Typed just before History opened\./.test(await body.innerText()); attempt += 1) {
      assert(attempt < 20, `the editor took no typing: ${await body.innerText()}`)
      await page.locator('sh-editor-host .editor-mount p').first().click({ position: { x: 200, y: 12 } })
      await page.waitForTimeout(500)
      if (await page.evaluate(() => !!document.querySelector('sh-editor-host')?.shadowRoot?.activeElement)) {
        await page.keyboard.press('End')
        await page.keyboard.type(' Typed just before History opened.')
      }
    }
    await openHistory(page)
    await panel(page).locator('[data-side="newer"] .diff-line', { hasText: 'Typed just before History opened.' }).first().waitFor({ timeout: 15_000 })
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await said(page)}\n${error.message}`) })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a refused restore turns a comparison of two versions to the document as it is', async () => {
    const documentId = 'creek'
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: 'Creek' })
    const keep = async (label: string): Promise<void> => {
      const [newest] = (await history.list(GRAPH, documentId, 1)).snapshots
      await history.bookmark(GRAPH, documentId, newest!.id, label)
    }
    await writeDocument(server.mcp, documentId, 'The creek at low water.')
    await keep('Low water')
    await writeDocument(server.mcp, documentId, 'The creek at low water.', 'The creek at high water.')
    await keep('High water')
    await writeDocument(server.mcp, documentId, 'The creek at low water.', 'The creek at high water.', 'The creek in flood.')

    const { page, errors } = await appWith(documentId)
    await openHistory(page)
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
    await page.getByText("Didn't restore that version").first().waitFor({ timeout: 15_000 })
      .catch(async (error: Error) => { throw new Error(`the panel says: ${await said(page)}\n${error.message}`) })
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
    await openHistory(page)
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
    await page.getByText("Didn't restore that version").first().waitFor({ timeout: 15_000 })
    await panel(page).getByText('Written elsewhere.').first().waitFor({ timeout: 15_000 })
    equal(await live(documentId), 'Written elsewhere.', 'the document after a refused restore')

    await restore()
    await dialog(page).getByRole('button', { name: /restore/i }).click()
    for (let attempt = 0; await live(documentId) !== 'Nine stakes.'; attempt += 1) {
      assert(attempt < 50, `the document was not restored: ${await live(documentId)}`)
      await page.waitForTimeout(200)
    }
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['Close takes it off the screen', async () => {
    const { page, errors } = await appWith('questions')
    await openHistory(page)
    await compared(page, /./, 'Live (now)')
    await page.waitForTimeout(1_000) // nothing else is left to draw
    await panel(page).getByRole('button', { name: /close/i }).first().click()
    await panel(page).waitFor({ state: 'detached', timeout: 5_000 })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a read-only document offers its versions, and nothing that writes', async () => {
    const room = new LoopbackCrdtBackend({
      mcpUrl: server.cell.mcpUrl,
      token: server.cell.token,
      WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
      fetchWorkspaceSnapshot: (graphId) => server.mcp.workspaceSnapshot(graphId),
    }).open({ kind: 'workspace', graphId: GRAPH }, undefined)
    await room.whenSynced
    const entry = (room.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('questions')!
    const { page, errors } = await appWith('questions')
    const open = async (): Promise<string[]> => {
      await page.evaluate(() => document.querySelector('mn-document-switcher')!.dispatchEvent(
        new CustomEvent('mn-document-switcher-run-action', { detail: { actionId: 'document.history' } }),
      ))
      await panel(page).locator('.rail-row').first().waitFor({ timeout: 30_000 })
      await compared(page, /./, 'Live (now)')
      return panel(page).getByRole('button', { name: /save|restore|delete|bookmark/i }).allInnerTexts()
    }
    const close = async (): Promise<void> => {
      await panel(page).getByRole('button', { name: /close/i }).first().click()
      await panel(page).waitFor({ state: 'detached' })
    }
    assert((await open()).length >= 2, 'a document that can be changed offers Save and Restore')
    await close()
    entry.set('readOnly', true)
    try {
      // The engine answers from its projection of the workspace, a moment after the workspace changed.
      for (let attempt = 0, offered = await open(); offered.length > 0; attempt += 1, offered = await open()) {
        assert(attempt < 20, `still offered: ${offered.join(', ')}`)
        await close()
        await page.waitForTimeout(250)
      }
      assert(await panel(page).locator('.rail-row').count() >= 2, 'its versions can still be read')
      equal(errors, [], 'errors')
    } finally {
      entry.set('readOnly', false)
      room.destroy()
    }
    await page.context().close()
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
