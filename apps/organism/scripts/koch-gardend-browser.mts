/**
 * koch-gardend-browser.mts: Koch on its page in Sophia: the self-host build, served by a real gardend. The steps are those
 * of Koch's own page (apps/koch/e2e/journey.ts); what Sophia adds is the row under the bar, the two faces that stand
 * beside a document, the languages and the window of a phone.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:koch     (SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=dir)
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Page } from 'playwright'
import { build } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { createGraphAndSeedUxConfig, spawnGardend } from '../src/cell/spawn-gardend.js'
import { olderRecordsAreShownThenConverted, oneRun, openingWritesNothing, seedOlderKoch, spaceStaysAtHome, type KochJourney } from '../../koch/e2e/journey.js'

const GRAPH = 'koch-proof'
const OLDER = 'koch-older'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const shotsDir = process.env.SHOTS_DIR
const work = mkdtempSync(join(tmpdir(), 'koch-in-sophia.'))
const closers: (() => Promise<unknown>)[] = []
let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`)
}
const shot = async (page: Page, name: string): Promise<void> => {
  if (!shotsDir) return
  mkdirSync(shotsDir, { recursive: true })
  await page.screenshot({ path: join(shotsDir, `${name}.png`) })
}
const shown = (page: Page, selector: string, text?: string): Promise<boolean> => page
  .locator(selector, text ? { hasText: text } : {}).first().waitFor({ state: 'visible', timeout: 20_000 }).then(() => true, () => false)

try {
  process.env.VITE_SHRUBBERY_SELF_HOST = '1'
  process.env.VITE_GATEWAY_BASE_URL = ''
  process.env.SHRUBBERY_EXTENSIONS = ''
  const ui = join(work, 'ui')
  const services = join(work, 'services')
  mkdirSync(services)
  await build({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'error', build: { outDir: ui, emptyOutDir: true } })
  const cell = await spawnGardend({ readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui, GARDEN_SERVICES_DIR: services } })
  closers.push(() => cell.kill())
  const seed = readFileSync(resolve(dirname(createRequire(import.meta.url).resolve('@shrubbery/nucleus')), 'workspace/__generated__/garden-default.ux.nt'), 'utf8')
  await createGraphAndSeedUxConfig(cell, GRAPH, seed)
  await createGraphAndSeedUxConfig(cell, OLDER, seed)
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  await mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'notes', title: 'Morse notes' })
  await mcp.toolsCall('write_document', { graphId: GRAPH, documentId: 'notes', title: 'Morse notes', content: '<paragraph>K and M first.</paragraph>', format: 'xml', awaitDurable: true })
  const call: KochJourney['cell']['call'] = async (name, args) => {
    const answer = await mcp.toolsCall(name, args) as { isError?: boolean; structuredContent?: unknown; content?: readonly { text?: string }[] }
    if (answer.isError) throw new Error(answer.content?.[0]?.text ?? name)
    return answer.structuredContent ?? JSON.parse(answer.content?.[0]?.text ?? 'null')
  }

  const browser = await (process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium).launch()
  closers.push(() => browser.close())
  const errors: string[] = []
  const at = (path: string): string => `${cell.apiUrl}${path}#key=${cell.token}`
  const newPage = async (width = 1440, height = 900): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    return page
  }
  const page = await newPage()
  const journey: KochJourney = {
    cell: { call }, page, check, shot,
    open: async (graph) => { await page.goto('about:blank'); await page.goto(at(`/koch?graph=${graph}`)) },
  }
  const HEADER = '[data-extension-header="koch"]'

  await openingWritesNothing(journey, GRAPH)
  check('the row under the bar says which lesson this is', await shown(page, HEADER, 'Lesson 2') && (await page.locator(HEADER).innerText()).includes('K M'))
  check('there is one bar, and Koch is in its list', await page.locator('mn-top-bar').count() === 1
    && await page.locator('mn-top-bar .app-switcher-btn[data-app-id="koch"]').count() === 1)
  await spaceStaysAtHome(journey)
  await oneRun(journey, GRAPH)
  await seedOlderKoch(journey.cell, OLDER)
  await olderRecordsAreShownThenConverted(journey, OLDER)

  // ── By night, in Japanese, on a phone ──
  await journey.open(GRAPH)
  await shown(page, HEADER, 'Lesson 3')
  await page.locator('mn-top-bar [data-action="theme"]').first().click()
  await page.waitForTimeout(400)
  await shot(page, 'koch-night')
  const japanese = await newPage()
  await japanese.addInitScript(() => localStorage.setItem('shrubbery.locale', 'ja'))
  await japanese.goto(at(`/koch?graph=${GRAPH}`))
  check('in Japanese it speaks Japanese', await shown(japanese, HEADER, 'レッスン3') && await shown(japanese, 'koch-course .koch-practice', '受信'), await japanese.locator('koch-course').innerText().catch(() => ''))
  await shot(japanese, 'koch-japanese')
  const phone = await newPage(390, 844)
  await phone.goto(at(`/koch?graph=${GRAPH}`))
  await shown(phone, 'koch-course .koch-practice')
  check('on a phone it is no wider than the window', await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot(phone, 'koch-phone')

  // ── No graph named ──
  await page.goto(at(`/?graph=${GRAPH}&doc=notes`))
  await shown(page, '.ProseMirror', 'K and M first.')
  await page.goto('about:blank')
  await page.goto(at('/koch'))
  await shown(page, HEADER, 'Lesson')
  const opened = await page.locator('koch-course').evaluate((course) => (course as unknown as { place: { graphId: string } }).place.graphId).catch(() => null)
  check('with no graph named it opens the workspace that was open', opened === GRAPH, opened)

  // ── The two faces that need nothing but a graph ──
  const before = await call('sparql_query', { graphId: GRAPH, query: 'SELECT (COUNT(*) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o } }' })
  for (const [face, text] of [['characters', 'Characters'], ['record', '100%']] as const) {
    const alone = await newPage(520, 760)
    await alone.goto(at(`/leaf.html?face=koch.${face}&resource=document&graph=${GRAPH}&document=notes`))
    check(`koch.${face} stands alone beside nothing`, await shown(alone, 'koch-beside', text), (await alone.locator('body').innerText()).slice(0, 300))
    await shot(alone, `face-${face}`)
    await alone.context().close()
  }
  const after = await call('sparql_query', { graphId: GRAPH, query: 'SELECT (COUNT(*) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o } }' })
  check('and looking at them writes nothing', JSON.stringify((before as { results?: unknown }).results ?? before) === JSON.stringify((after as { results?: unknown }).results ?? after), { before, after })

  // ── Beside a document, asked for by name ──
  for (const [face, name, text] of [['characters', 'Morse characters beside this document', 'Characters'], ['record', 'Morse practice beside this document', '100%']] as const) {
    const desk = await newPage()
    await desk.goto(at(`/?graph=${GRAPH}&doc=notes`))
    await shown(desk, '.ProseMirror', 'K and M first.')
    await desk.keyboard.press('ControlOrMeta+k')
    await desk.keyboard.type(name, { delay: 15 })
    await shown(desk, 'mn-command-palette', name)
    await desk.keyboard.press('Enter')
    check(`“${name}” puts it there`, await shown(desk, 'koch-beside', text) && await desk.locator('.ProseMirror').first().isVisible())
    await shot(desk, `beside-${face}`)
    await desk.context().close()
  }
  check('no page errors', errors.length === 0, errors)
} finally {
  for (const close of closers.reverse()) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
if (failed) { console.error(`${failed} failed`); process.exit(1) }
