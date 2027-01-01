/**
 * shell-extensions-gardend-browser.mts: a small extension (tests/support/tides-extension) and Nidra, compiled into the
 * self-host build and served by a real gardend. One of each thing the door takes is there: an app with a header, a face
 * beside a document that a reload keeps, a command with a key, a settings section. In a build without it there is none.
 * Nidra wears the skin that the reader chose.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:shell-extensions     (SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=dir)
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type BrowserContextOptions, type Page } from 'playwright'
import { build } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { createGraphAndSeedUxConfig, spawnGardend } from '../src/cell/spawn-gardend.js'

const GRAPH = 'extension-proof'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const shotsDir = process.env.SHOTS_DIR
const work = mkdtempSync(join(tmpdir(), 'shell-extensions.'))
const seed = readFileSync(resolve(dirname(createRequire(import.meta.url).resolve('@shrubbery/nucleus')), 'workspace/__generated__/garden-default.ux.nt'), 'utf8')
const closers: (() => Promise<unknown>)[] = []
let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`)
}

async function serve(name: string, extensions: string) {
  const ui = join(work, name)
  const services = join(work, `${name}-services`)
  process.env.SHRUBBERY_EXTENSIONS = extensions
  await build({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'error', build: { outDir: ui, emptyOutDir: true } })
  mkdirSync(services)
  const cell = await spawnGardend({ readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui, GARDEN_SERVICES_DIR: services } })
  closers.push(() => cell.kill())
  await createGraphAndSeedUxConfig(cell, GRAPH, seed)
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  for (const [documentId, title] of [['first', 'First letter'], ['second', 'Second letter']] as const) {
    await mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title })
    await mcp.toolsCall('write_document', { graphId: GRAPH, documentId, title, content: `<paragraph>${title}, its text.</paragraph>`, format: 'xml', awaitDurable: true })
  }
  return cell
}

const shown = (page: Page, selector: string, text?: string): Promise<boolean> => page
  .locator(selector, text ? { hasText: text } : {}).first().waitFor({ state: 'visible', timeout: 20_000 }).then(() => true, () => false)
const gone = (page: Page, selector: string): Promise<boolean> => page
  .locator(selector).first().waitFor({ state: 'detached', timeout: 10_000 }).then(() => true, () => false)
const rows = (page: Page) => page.locator('mn-top-bar .app-switcher-btn').evaluateAll(all => all.map(row => (row as HTMLElement).dataset.appId))
const shot = async (page: Page, name: string): Promise<void> => {
  if (!shotsDir) return
  mkdirSync(shotsDir, { recursive: true })
  await page.screenshot({ path: join(shotsDir, `${name}.png`) })
}

try {
  process.env.VITE_SHRUBBERY_SELF_HOST = '1'
  process.env.VITE_GATEWAY_BASE_URL = ''
  const withThem = await serve('with', [resolve(appDir, 'tests/support/tides-extension'), resolve(appDir, '../../packages/nidra-app')].join(','))
  const without = await serve('without', '')
  const browser = await engine.launch()
  closers.push(() => browser.close())
  const errors: string[] = []
  const open = async (cell: typeof withThem, path: string, context: BrowserContextOptions = {}): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, ...context })).newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${cell.apiUrl}${path}#key=${cell.token}`)
    return page
  }
  const FACE = '[data-tides]'

  // ── The face, and the command that opens it ──
  const desk = await open(withThem, `/?graph=${GRAPH}&doc=first`)
  check('the desk opens', await shown(desk, '.ProseMirror', 'First letter, its text.'))
  check('its app is in the list', (await rows(desk)).includes('tides'), await rows(desk))
  await desk.keyboard.press('ControlOrMeta+K')
  await desk.waitForFunction(() => document.querySelector('mn-document-switcher')?.shadowRoot?.activeElement instanceof HTMLInputElement, undefined, { timeout: 10_000 })
  await desk.keyboard.type('read with tides')
  check('its command is in the palette', await desk.getByText('Read with Tides', { exact: true }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false))
  await desk.keyboard.press('Enter')
  check('which opens its face beside the document', await shown(desk, FACE, 'First letter, its text.') && await shown(desk, '.ProseMirror'))
  await shot(desk, 'face-beside-document')
  await desk.reload()
  check('a reload keeps the face, beside the same document', await shown(desk, FACE, 'First letter, its text.') && await shown(desk, '.ProseMirror', 'First letter, its text.'))
  await desk.locator('[data-surface-part="companion-head"] button').last().click()
  check('closed, it is gone', await gone(desk, FACE))
  await desk.reload()
  check('and a reload does not bring it back', await shown(desk, '.ProseMirror', 'First letter, its text.') && await desk.locator(FACE).count() === 0)
  await desk.locator('.ProseMirror').first().click()
  await desk.keyboard.press('ControlOrMeta+Alt+J')
  check('its key opens it too', await shown(desk, FACE, 'First letter, its text.'))

  // ── Settings ──
  await desk.locator('mn-top-bar [data-action="settings"]').first().click()
  await desk.locator('mn-settings-page').getByText('Tides', { exact: true }).first().click()
  check('its section opens, with its own numbers and its own drawing', await shown(desk, '[slot="ext:tides.readings"]', 'Drawn by Tides itself.') && await shown(desk, 'mn-settings-page', 'Readings'))
  await shot(desk, 'settings-section')
  await desk.context().close()

  // ── The page, its header, and its way to the desk ──
  const page = await open(withThem, `/tides?graph=${GRAPH}`)
  const header = '[data-extension-header="tides"]'
  check('its page has its own row under the bar', await shown(page, header, 'This week'))
  const edges = async (selector: string) => { const box = (await page.locator(selector).first().boundingBox())!; return { top: box.y, bottom: box.y + box.height } }
  const boxes = { bar: await edges('.organism-route-frame > mn-top-bar'), row: await edges(header), page: await edges('.organism-extension-route') }
  check('between the bar and the page', boxes.bar.bottom <= boxes.row.top + 1 && boxes.row.bottom <= boxes.page.top + 1 && boxes.row.bottom > boxes.row.top, boxes)
  const ground = () => page.locator('.organism-extension-route').evaluate(element => getComputedStyle(element).backgroundColor)
  const byDay = await ground()
  await page.locator('mn-top-bar [data-action="theme"]').first().click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', undefined, { timeout: 5_000 }).catch(() => undefined)
  const byNight = await ground()
  check('a page that paints no ground stands on the skin\'s, by day and by night', byDay !== byNight && ![byDay, byNight].includes('rgba(0, 0, 0, 0)'), [byDay, byNight])
  await shot(page, 'page-with-header')
  await page.getByText('Read the first document').click()
  check('it opens a document on the desk, with its face beside it', await shown(page, FACE, 'First letter, its text.') && new URL(page.url()).searchParams.get('doc') === 'first', page.url())
  await page.context().close()
  const phone = await open(withThem, `/tides?graph=${GRAPH}`, { viewport: { width: 320, height: 700 } })
  await shown(phone, header)
  check('on a phone the row is no wider than the window', await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await phone.context().close()

  // ── Alone ──
  const alone = await open(withThem, `/leaf.html?face=tides.reading&resource=document&graph=${GRAPH}&document=second`)
  check('the face opens alone', await shown(alone, FACE, 'Second letter, its text.'), (await alone.locator('body').innerText()).slice(0, 300))
  await alone.context().close()

  // ── Skins ──
  const nidra = await open(withThem, '/nidra')
  check('Nidra opens', await shown(nidra, 'nidra-app', 'Nidra'))
  const worn = () => nidra.evaluate(() => [document.documentElement, document.body].map(element => element.getAttribute('data-skin')))
  check('and takes no skin of its own', !(await worn()).includes('nidra'), await worn())
  await nidra.locator('mn-top-bar mn-skin-picker').first().evaluate(element => element.dispatchEvent(new CustomEvent('mn-skin-select', { detail: { skin: '98' }, bubbles: true, composed: true })))
  check('a skin chosen there is the one it wears', (await worn())[0] === '98', await worn())
  await shot(nidra, 'nidra-in-98')
  await nidra.context().close()

  // ── A build without them ──
  const plain = await open(without, `/?graph=${GRAPH}&doc=first`)
  check('without it the desk opens', await shown(plain, '.ProseMirror', 'First letter, its text.'))
  check('and lists no such app', !(await rows(plain)).some(id => id === 'tides' || id === 'nidra'), await rows(plain))
  await plain.keyboard.press('ControlOrMeta+K')
  await plain.waitForFunction(() => document.querySelector('mn-document-switcher')?.shadowRoot?.activeElement instanceof HTMLInputElement, undefined, { timeout: 10_000 })
  await plain.keyboard.type('read with tides')
  await plain.waitForTimeout(500)
  check('has no such command', await plain.getByText('Read with Tides').count() === 0)
  const nowhere = await open(without, `/leaf.html?face=tides.reading&resource=document&graph=${GRAPH}&document=second`)
  check('and no such face', await shown(nowhere, 'body', 'There is no face'), (await nowhere.locator('body').innerText()).slice(0, 200))

  check('no page errors', errors.length === 0, errors)
} finally {
  for (const close of closers.reverse()) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
if (failed) { console.error(`${failed} failed`); process.exit(1) }
