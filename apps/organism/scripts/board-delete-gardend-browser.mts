/**
 * board-delete-gardend-browser.mts: deleting the whiteboard that is on screen takes it off the screen, in a real
 * browser on a real gardend. A board is not the "open document" of the text editor, so the delete that closed an open
 * document left an open board standing, with its address still naming it.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:board-delete-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { chromium, webkit, type Page } from 'playwright'
import { GRAPH } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser = await engine.launch()

const workspace = async (): Promise<string> => JSON.stringify(await server.mcp.toolsCall('get_workspace', { graphId: GRAPH, depth: 4 }))

/** Ask the shell for what a gesture on a sidebar row asks: the row's own event. */
const sidebarAction = (page: Page, action: string, id: string, label: string): Promise<void> => page.evaluate(([name, nodeId, nodeLabel]) => {
  document.querySelector('mn-sidebar-panel')!.dispatchEvent(new CustomEvent('mn-sidebar-action', {
    bubbles: true,
    composed: true,
    detail: { action: name, nodeId, node: { id: nodeId, label: nodeLabel, kind: 'document', parentId: null, section: 'documents' } },
  }))
}, [action, id, label] as const)

let failed = false
try {
  const made = JSON.stringify(await server.mcp.toolsCall('whiteboard_create', { graphId: GRAPH, title: 'Food web' })).replace(/\\"/g, '"')
  const boardId = /"documentId"\s*:\s*"([^"]+)"/.exec(made)?.[1]
  assert(boardId, `the engine made no whiteboard: ${made.slice(0, 300)}`)

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.goto(`${server.origin}/g/${GRAPH}?wb=${encodeURIComponent(boardId)}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('sh-whiteboard').first().waitFor({ timeout: 60_000 })
  await page.locator('mn-sidebar-panel').getByText('Food web').first().waitFor({ timeout: 30_000 })
  assert(new URL(page.url()).searchParams.get('wb') === boardId, `the address names the board: ${page.url()}`)

  await sidebarAction(page, 'delete', boardId, 'Food web')
  await page.locator('mn-confirmation-dialog').getByRole('button', { name: /delete/i }).click()

  await page.locator('sh-whiteboard').first().waitFor({ state: 'detached', timeout: 20_000 })
  await page.waitForFunction(() => !new URL(location.href).searchParams.has('wb'), undefined, { timeout: 10_000 })
  await page.locator('mn-sidebar-panel').getByText('Food web').first().waitFor({ state: 'detached', timeout: 20_000 })
  // The page takes the deletion into its local copy, draws it, and sends it to the engine after that. So the row
  // can be gone a moment before the engine has been told.
  const told = Date.now() + 10_000
  while ((await workspace()).includes(boardId)) {
    assert(Date.now() < told, 'the engine no longer lists the board')
    await page.waitForTimeout(20)
  }
  // Closing a board sends what it still held to its room. That must not bring a deleted board back.
  await page.waitForTimeout(4_000)
  assert(!(await workspace()).includes(boardId), 'the engine still does not list the board, four seconds on')
  assert(await page.locator('sh-whiteboard').count() === 0, 'no board is on screen')
  assert(errors.length === 0, `errors: ${errors.join('\n')}`)
  console.log('ok   deleting the board on screen takes it off the screen, and it stays deleted')
} catch (error) {
  failed = true
  console.log(`FAIL deleting the board on screen takes it off the screen\n${(error as Error).stack}`)
} finally {
  await browser.close()
  await server.close()
}
console.log(`${failed ? 0 : 1} of 1 passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
