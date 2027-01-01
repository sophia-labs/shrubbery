/**
 * app-address-gardend-browser.mts: the address says which app and what is open, in the self-host build served by a
 * real gardend. Choosing an app or a document is a step that Back returns from; a reload stays; a copied link opens
 * the same thing; and none of it writes to the graph's own layout.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:app-address     (SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=dir)
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type BrowserContextOptions, type Page } from 'playwright'
import { build } from 'vite'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'
import { createGraphAndSeedUxConfig, spawnGardend } from '../src/cell/spawn-gardend.js'

const GRAPH = 'app-address-proof'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const work = mkdtempSync(join(tmpdir(), 'app-address.'))
const ui = join(work, 'ui')
const services = join(work, 'services')
const seed = readFileSync(resolve(dirname(createRequire(import.meta.url).resolve('@shrubbery/nucleus')), 'workspace/__generated__/garden-default.ux.nt'), 'utf8')
const closers: (() => Promise<unknown>)[] = []
let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`)
}

try {
  process.env.VITE_SHRUBBERY_SELF_HOST = '1'
  process.env.VITE_GATEWAY_BASE_URL = ''
  await build({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'error', build: { outDir: ui, emptyOutDir: true } })
  mkdirSync(services)
  const cell = await spawnGardend({ readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui, GARDEN_SERVICES_DIR: services } })
  closers.push(() => cell.kill())
  await createGraphAndSeedUxConfig(cell, GRAPH, seed)
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  const write = (documentId: string, title: string) => mcp.toolsCall('write_document', {
    graphId: GRAPH, documentId, title, content: `<paragraph>${title}, its text.</paragraph>`, format: 'xml', awaitDurable: true,
  })
  for (const [id, title] of [['first', 'First letter'], ['second', 'Second letter']] as const) {
    await mcp.toolsCall('create_document', { graphId: GRAPH, documentId: id, title })
    await write(id, title)
  }
  const board = /"documentId"\s*:\s*"([^"]+)"/.exec(mcpText(await mcp.toolsCall('whiteboard_create', { graphId: GRAPH, title: 'Tide board' })))?.[1]
  if (!board) throw new Error('whiteboard_create named no document')
  /** The graph's own layout, every statement of it. */
  const layout = async (): Promise<string> => {
    const graph = `urn:mnemosyne:local:graph:${GRAPH}:ux:config`
    const read = mcpText(await mcp.toolsCall('rdf_dump', { graphId: GRAPH, sourceGraphIri: graph, format: 'nt' }))
    return read.split('\n').filter(line => line.trim()).sort().join('\n')
  }
  const documents = async (): Promise<string> => mcpText(await mcp.toolsCall('list_documents', { graphId: GRAPH }))
  const layoutBefore = await layout()
  check('the graph has a layout of its own', layoutBefore.length > 1000, layoutBefore.length)

  const browser = await engine.launch()
  closers.unshift(() => browser.close())
  const errors: string[] = []
  const open = async (path: string, context: BrowserContextOptions = {}): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, ...context })).newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${cell.apiUrl}${path}#key=${cell.token}`)
    return page
  }
  const settled = (page: Page) => page.waitForFunction(() => ['route', 'local-cell', 'error'].includes(document.body.dataset.organismMode ?? ''), undefined, { timeout: 60_000 })
  const param = (page: Page, name: string): string | null => new URL(page.url()).searchParams.get(name)
  const arrives = async (page: Page, name: string, value: string | null): Promise<boolean> => page
    .waitForFunction(([key, wanted]) => new URL(location.href).searchParams.get(key!) === wanted, [name, value] as const, { timeout: 15_000 })
    .then(() => true, () => false)
  const titled = async (page: Page, pattern: RegExp): Promise<boolean> => page
    .waitForFunction(source => new RegExp(source).test(document.title), pattern.source, { timeout: 15_000 }).then(() => true, () => false)
  const shown = async (page: Page, selector: string, text?: string): Promise<boolean> => page
    .locator(selector, text ? { hasText: text } : {}).first().waitFor({ state: 'visible', timeout: 20_000 }).then(() => true, () => false)
  /** What the list says: names, which is current, and whether each is a link. */
  const listed = (page: Page, bar = 'mn-top-bar') => page.locator(`${bar} .app-switcher-btn`).evaluateAll(rows => rows.map(row => ({
    id: (row as HTMLElement).dataset.appId, name: row.querySelector('.switcher-label')?.textContent?.trim(), current: row.getAttribute('aria-current') === 'true',
  })))
  const choose = async (page: Page, id: string, bar = 'mn-top-bar'): Promise<void> => {
    await page.locator(`${bar} .app-picker`).click()
    await page.locator(`${bar} .app-switcher-btn[data-app-id="${id}"]`).click({ timeout: 10_000 })
  }
  const row = (page: Page, title: string) => page.locator('mn-sidebar-panel [role=treeitem]', { hasText: title }).first()

  // ── The app ──
  const desk = await open(`/?graph=${GRAPH}`)
  await settled(desk)
  await row(desk, 'First letter').waitFor({ timeout: 60_000 })
  check('the desk is named, with its workspace', await titled(desk, /^Sophia Desk · .+/), await desk.title())
  const onDesk = await listed(desk)
  check('the list names the apps as people know them', JSON.stringify(onDesk.slice(0, 2).map(app => app.name)) === '["Sophia Desk","Compute"]', onDesk)
  await choose(desk, 'choreograph')
  check('choosing an app names it in the address', await arrives(desk, 'app', 'choreograph'), desk.url())
  check('and in the title', await titled(desk, /^Compute · .+ · Sophia$/), await desk.title())
  await desk.reload()
  await settled(desk)
  check('a reload stays in the app', await shown(desk, 'choreo-modes-surface') && param(desk, 'app') === 'choreograph', desk.url())
  await desk.goBack()
  check('Back returns to the desk', await arrives(desk, 'app', null) && await shown(desk, 'mn-sidebar-panel') && await desk.locator('choreo-modes-surface').isVisible().catch(() => false) === false, desk.url())
  await desk.goForward()
  check('Forward goes to the app again', await arrives(desk, 'app', 'choreograph') && await shown(desk, 'choreo-modes-surface'), desk.url())
  const copied = await open(new URL(desk.url()).pathname + new URL(desk.url()).search)
  await settled(copied)
  check('a copied link opens the app', await shown(copied, 'choreo-modes-surface'), copied.url())
  await copied.context().close()
  await choose(desk, 'garden')
  check('the desk itself has no app in its address', await arrives(desk, 'app', null), desk.url())

  // ── The document ──
  await row(desk, 'First letter').click()
  check('an open document is in the address, with its graph', await arrives(desk, 'doc', 'first') && param(desk, 'graph') === GRAPH, desk.url())
  check('and in the title', await titled(desk, /^First letter · .+ · Sophia$/), await desk.title())
  await row(desk, 'Second letter').click()
  check('the next one is the next step', await arrives(desk, 'doc', 'second') && await titled(desk, /^Second letter/), desk.url())
  await desk.goBack()
  check('Back returns to the document before', await arrives(desk, 'doc', 'first') && await shown(desk, '.ProseMirror', 'First letter, its text.') && await titled(desk, /^First letter/), [desk.url(), await desk.title()])
  await desk.reload()
  await settled(desk)
  check('a reload opens it again, once', await shown(desk, '.ProseMirror', 'First letter, its text.') && param(desk, 'doc') === 'first', desk.url())
  const steps = await desk.evaluate(() => history.length)
  await desk.waitForTimeout(1500)
  check('and takes no step of its own', await desk.evaluate(() => history.length) === steps && param(desk, 'doc') === 'first')
  await row(desk, 'Tide board').click()
  check('an open board is in the address in place of the document', await arrives(desk, 'wb', board) && param(desk, 'doc') === null, desk.url())
  await desk.goBack()
  check('Back returns from it to the document', await arrives(desk, 'doc', 'first') && await shown(desk, '.ProseMirror', 'First letter, its text.') && param(desk, 'wb') === null, desk.url())
  for (const [name, path] of [['a copied link', `/?graph=${GRAPH}&doc=second`], ['a link the Explorer once made', `/g/${GRAPH}?explorerDocument=second`]] as const) {
    const page = await open(path)
    await settled(page)
    check(`${name} opens the document`, await shown(page, '.ProseMirror', 'Second letter, its text.') && await arrives(page, 'doc', 'second') && param(page, 'explorerDocument') === null, page.url())
    check('  in the one step it arrived with', await page.evaluate(() => history.length) <= 2, await page.evaluate(() => history.length))
    await page.context().close()
  }
  const before = await documents()
  const missing = await open(`/?graph=${GRAPH}&doc=never-written`)
  await settled(missing)
  await row(missing, 'First letter').waitFor({ timeout: 60_000 })
  check('a link to a document that is not here says so', await missing.getByText('The document in this link is not in this workspace.', { exact: false }).first().waitFor({ timeout: 20_000 }).then(() => true, () => false))
  check('and makes none', await documents() === before)
  await missing.context().close()

  // ── Settings, and the commands ──
  await desk.locator('mn-top-bar [data-action="settings"]').first().click()
  const overlay = '[data-organism-route="settings"] > mn-top-bar'
  await desk.locator(overlay).waitFor({ timeout: 20_000 })
  check('Settings is named', await titled(desk, /^Settings/), await desk.title())
  const inSettings = await listed(desk, overlay)
  check('Settings lists the same apps, and is none of them', JSON.stringify(inSettings.map(app => app.id)) === JSON.stringify(onDesk.map(app => app.id)) && inSettings.length > 0 && inSettings.every(app => !app.current), inSettings)
  const cold = await open(`/settings?source=cell&graph=${GRAPH}`)
  await cold.locator('.organism-route-frame > mn-top-bar').waitFor({ timeout: 20_000 })
  const wanted = onDesk.map(app => app.id).join()
  await cold.waitForFunction(({ wanted }) => [...document.querySelector('.organism-route-frame > mn-top-bar')!.shadowRoot!.querySelectorAll<HTMLElement>('[data-app-row]')]
    .map(row => row.dataset.appId).join() === wanted, { wanted }, { timeout: 10_000 }).catch(() => null)
  const coldList = await listed(cold, '.organism-route-frame > mn-top-bar')
  check('so does Settings opened at its own address', coldList.map(app => app.id).join() === wanted, coldList)
  await cold.context().close()
  const theme = () => desk.evaluate(() => document.documentElement.dataset.theme)
  const themeBefore = await theme()
  await desk.locator(`${overlay} [data-action="theme"]`).click()
  check('its light and dark button works', await theme() !== themeBefore, themeBefore)
  await desk.locator(`${overlay} [data-action="theme"]`).click()
  await choose(desk, 'choreograph', overlay)
  check('an app chosen there closes Settings and opens', await arrives(desk, 'app', 'choreograph') && await shown(desk, 'choreo-modes-surface') && await desk.locator(overlay).count() === 0, desk.url())
  await choose(desk, 'garden')
  await arrives(desk, 'app', null)
  await desk.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await desk.keyboard.press('ControlOrMeta+Shift+O')
  const inList = (page = desk): Promise<boolean> => page.waitForFunction(() => document.querySelector('mn-top-bar')?.shadowRoot?.activeElement?.hasAttribute('data-app-row') === true, undefined, { timeout: 10_000 }).then(() => true, () => false)
  const inPalette = (page = desk): Promise<boolean> => page.waitForFunction(() => document.querySelector('mn-document-switcher')?.shadowRoot?.activeElement instanceof HTMLInputElement, undefined, { timeout: 10_000 }).then(() => true, () => false)
  check('the key opens the list', await inList())
  await desk.keyboard.press('Escape')
  await desk.keyboard.press('ControlOrMeta+K')
  await inPalette()
  await desk.keyboard.type('open compute')
  await desk.getByText('Open Compute', { exact: true }).first().waitFor({ timeout: 10_000 }).catch(() => undefined)
  await desk.keyboard.press('Enter')
  check('the palette opens an app', await arrives(desk, 'app', 'choreograph'), desk.url())
  await desk.context().close()
  // The list opens a frame after its key. A palette that is opened in that frame, or over the open list, has the keyboard.
  for (const [when, pause] of [['right after', 0], ['over', 400]] as const) {
    const keys = await open(`/?graph=${GRAPH}`)
    await settled(keys)
    await row(keys, 'First letter').waitFor({ timeout: 60_000 })
    await keys.evaluate(async ({ mac, pause }) => {
      for (const [key, code, shiftKey] of [['O', 'KeyO', true], ['k', 'KeyK', false]] as const) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, shiftKey, metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true, composed: true }))
        if (shiftKey && pause) await new Promise(done => setTimeout(done, pause))
      }
    }, { mac: process.platform === 'darwin', pause })
    await keys.waitForTimeout(600)
    const listStands = await keys.evaluate(() => document.querySelector('mn-top-bar')?.shadowRoot?.querySelector('.app-switcher:popover-open') != null)
    check(`the palette opened ${when} the list has the keyboard, and the list is gone`, await inPalette(keys) && !listStands, { listStands })
    await keys.context().close()
  }

  // ── An app the graph does not have, an app's own page, and the phone ──
  const absent = await open(`/?graph=${GRAPH}&app=atelier`)
  await settled(absent)
  check('an app this graph does not have is said to be absent', await shown(absent, '[data-workspace-renderer="app-absent"]', 'Atelier'), absent.url())
  await choose(absent, 'garden')
  check('and the list leads out of it', await shown(absent, 'mn-sidebar-panel'), absent.url())
  await absent.context().close()

  const route = await open(`/explorer?graph=${GRAPH}`)
  await settled(route)
  const routeBar = '.organism-route-frame > mn-top-bar'
  await route.waitForFunction(([selector, count]) => document.querySelector(selector as string)?.shadowRoot?.querySelectorAll('.app-switcher-btn').length === count, [routeBar, onDesk.length] as const, { timeout: 20_000 }).catch(() => undefined)
  const onRoute = await listed(route, routeBar)
  check('an app\'s own page lists the same apps in the same order', JSON.stringify(onRoute.map(app => [app.id, app.name])) === JSON.stringify(onDesk.map(app => [app.id, app.name])) && onRoute.find(app => app.current)?.id === 'explorer', onRoute)
  check('and is named', await titled(route, /^Explorer · .+ · Sophia$/), await route.title())
  await choose(route, 'choreograph', routeBar)
  await route.waitForURL(url => url.pathname === '/', { timeout: 20_000 })
  await settled(route)
  check('and the page that comes is drawn, not frozen behind the one that left', await route.evaluate(() => new Promise<boolean>(done => { requestAnimationFrame(() => done(true)); setTimeout(() => done(false), 3000) })))
  check('its list leads to an app of the desk', await arrives(route, 'app', 'choreograph') && await shown(route, 'choreo-modes-surface') && param(route, 'graph') === GRAPH, route.url())
  await route.context().close()

  const phone = await open(`/?graph=${GRAPH}&app=atelier`, { viewport: { width: 390, height: 844 } })
  await settled(phone)
  check('on a phone any app fills the page', await shown(phone, '[data-workspace-renderer="app-absent"] mn-empty-state') && await phone.locator('mn-mobile-tabs').isVisible() === false)
  await phone.locator('.organism-mobile-chrome .app-picker').click()
  const wide = await phone.locator('.organism-mobile-chrome .app-switcher').evaluate(panel => { const box = panel.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight })
  check('and the list fits it', wide)
  await phone.context().close()

  check('the graph\'s own layout is as it was, statement for statement', await layout() === layoutBefore)
  check('no page errors', errors.length === 0, errors)
} catch (error) {
  failed++
  console.log(`FAIL ${(error as Error).stack ?? error}`)
} finally {
  for (const close of closers) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
