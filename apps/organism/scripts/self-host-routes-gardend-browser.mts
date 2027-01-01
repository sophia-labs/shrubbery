/**
 * self-host-routes-gardend-browser.mts: a person's own Sophia (the self-host build, served by gardend), with a Sophia
 * Compute that is installed and off, and without one.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:self-host-routes     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Page } from 'playwright'
import { build } from 'vite'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'
import { createGraphAndSeedUxConfig, resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GRAPH = 'self-host-routes-proof'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const work = mkdtempSync(join(tmpdir(), 'self-host-routes.'))
const ui = join(work, 'ui')
const seed = readFileSync(resolve(dirname(createRequire(import.meta.url).resolve('@shrubbery/nucleus')), 'workspace/__generated__/garden-default.ux.nt'), 'utf8')
const closers: (() => Promise<unknown>)[] = []
let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`)
}

/** A workflow that compiles: the plan whose digest graph-plan.test.ts pins, in the definition graph of a new document. */
async function seedWorkflow(mcp: LoopbackMcpClient): Promise<void> {
  const made = JSON.parse(mcpText(await mcp.toolsCall('workflow_plan_create', { graphId: GRAPH, title: 'Dreams, read closely' }))) as Record<string, string>
  if (!made.documentId) throw new Error(`workflow_plan_create said: ${JSON.stringify(made)}`)
  const definition = `urn:sophia:wf:${made.documentId}:draft`
  type Term = { type: string; value: string }
  const fixture = JSON.parse(readFileSync(join(appDir, 'src/cell/__tests__/fixtures/graph-plan-freud-ch1.sparql.json'), 'utf8')) as { results: { bindings: { s: Term; p: Term; o: Term }[] } }
  const term = (value: Term): string => (value.type === 'uri' ? `<${value.value}>` : JSON.stringify(value.value))
  const triples = fixture.results.bindings.map(({ s, p, o }) => `${term(s)} ${term(p)} ${term(o)} .`).join('\n')
  await mcp.toolsCall('sparql_update', { graphId: GRAPH, update: `DELETE WHERE { GRAPH <${definition}> { ?s ?p ?o } }` })
  await mcp.toolsCall('sparql_update', { graphId: GRAPH, update: `INSERT DATA { GRAPH <${definition}> { ${triples} } }` })
}

try {
  process.env.VITE_SHRUBBERY_SELF_HOST = '1'
  process.env.VITE_GATEWAY_BASE_URL = ''
  await build({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'error', build: { outDir: ui, emptyOutDir: true } })

  // Sophia Compute as gardend finds it on disk, off by its own manifest. Nothing here turns it on.
  const services = join(work, 'services')
  mkdirSync(join(services, 'choreograph'), { recursive: true })
  writeFileSync(join(services, 'choreograph', 'service.json'), JSON.stringify({ serviceId: 'choreograph', command: process.execPath, args: ['--version'], autostart: false }))

  const browser = await engine.launch()
  closers.push(() => browser.close())
  const start = async (bin: string, servicesDir: string): Promise<GardendCell> => {
    const cell = await spawnGardend({ bin, readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui, GARDEN_SERVICES_DIR: servicesDir } })
    closers.unshift(() => cell.kill())
    await createGraphAndSeedUxConfig(cell, GRAPH, seed)
    return cell
  }
  const errors: string[] = []
  const open = async (cell: GardendCell, path: string): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${cell.apiUrl}${path}#key=${cell.token}`)
    return page
  }
  const settled = (page: Page) => page.waitForFunction(() => ['route', 'local-cell', 'error'].includes(document.body.dataset.organismMode ?? ''), undefined, { timeout: 60_000 })
  const address = (page: Page): string => new URL(page.url()).pathname + new URL(page.url()).search

  // ── With Sophia Compute installed, and off ──
  const withCompute = await start(resolveGardendBin(), services)
  const mcp = new LoopbackMcpClient({ mcpUrl: withCompute.mcpUrl, healthUrl: `${withCompute.apiUrl}/health`, token: withCompute.token, origin: 'http://127.0.0.1' })
  await seedWorkflow(mcp)

  const modes = await open(withCompute, `/choreograph?graph=${GRAPH}`)
  await settled(modes)
  check('with Compute, /choreograph opens its own page', await modes.evaluate(() => document.body.dataset.organismRoute) === 'choreograph', address(modes))
  check('on the graph in the address', address(modes) === `/choreograph?graph=${GRAPH}`, address(modes))
  const surface = modes.locator('choreo-modes-surface')
  await surface.locator('[data-role="graph"]').waitFor({ timeout: 30_000 }).catch(() => undefined)
  check('the modes are this graph\'s', await surface.locator('[data-role="graph"]').textContent().catch(() => '') === GRAPH)
  const runs = surface.locator('[aria-label="Recent workflow runs"]')
  await runs.getByText('Sophia Compute is turned off on this computer.', { exact: false }).waitFor({ timeout: 15_000 }).catch(() => undefined)
  const runWords = await runs.textContent().catch(() => '')
  check('its runs say that Compute is turned off', /Sophia Compute is turned off on this computer\. To turn it on, run: gardend service enable choreograph/.test(runWords ?? ''), runWords)
  await modes.reload()
  await settled(modes)
  check('a reload stays there', address(modes) === `/choreograph?graph=${GRAPH}` && await modes.evaluate(() => document.body.dataset.organismRoute) === 'choreograph', address(modes))
  await modes.context().close()

  const desk = await open(withCompute, `/?graph=${GRAPH}`)
  await settled(desk)
  const row = desk.locator('mn-sidebar-panel [role=treeitem]', { hasText: 'Dreams, read closely' }).first()
  await row.waitFor({ timeout: 60_000 })
  const listed = await desk.evaluate(() => {
    const bar = document.querySelector('mn-top-bar') as (HTMLElement & { apps: readonly { id: string }[]; appLinks: readonly { id: string }[] }) | null
    return [...(bar?.apps ?? []), ...(bar?.appLinks ?? [])].map(app => app.id)
  })
  check('the switcher lists it once', listed.filter(id => id === 'choreograph').length === 1, listed)
  await row.click()
  const pill = desk.locator('.wfp-pill')
  await pill.locator('button', { hasText: /^Run$/ }).waitFor({ timeout: 30_000 })
  await pill.locator('button:not([disabled])', { hasText: /^Run$/ }).waitFor({ timeout: 30_000 })
  await pill.locator('button', { hasText: /^Run$/ }).click()
  await pill.locator('button', { hasText: 'Run again' }).waitFor({ timeout: 15_000 }).catch(() => undefined)
  const said = (await pill.locator('.words').textContent())?.trim()
  check('Run, with Compute off, says so and how to turn it on', said === 'Sophia Compute is turned off on this computer, so the workflow did not start. To turn it on, run: gardend service enable choreograph', said)
  if (process.env.SHOTS_DIR) await desk.screenshot({ path: join(process.env.SHOTS_DIR, `self-host-run-off-${engine.name()}.png`) })
  const whole = await pill.locator('.words').evaluate(element => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight + 1)
  check('and it can be read whole', whole)
  await desk.context().close()

  // ── Without it ──
  // gardend also looks beside its own binary (an app carries its services there): alone in a folder, it finds none.
  const alone = join(work, 'alone')
  mkdirSync(alone)
  copyFileSync(resolveGardendBin(), join(alone, 'gardend'), constants.COPYFILE_FICLONE)
  const without = await start(join(alone, 'gardend'), alone)
  const home = await open(without, `/choreograph?graph=${GRAPH}`)
  await settled(home)
  check('with no Compute, /choreograph is Home, as before', new URL(home.url()).pathname === '/' && await home.evaluate(() => document.body.dataset.organismRoute ?? '') !== 'choreograph', address(home))
  await home.context().close()
  const keyless = await (await browser.newContext()).newPage()
  await keyless.goto(`${withCompute.apiUrl}/choreograph`)
  await keyless.locator('body[data-organism-mode="self-host-key"]').waitFor({ timeout: 30_000 }).catch(() => undefined)
  check('without a key, the key screen', await keyless.evaluate(() => document.body.dataset.organismMode) === 'self-host-key')

  check('no page errors', errors.length === 0, errors)
} catch (error) {
  failed++
  console.log(`FAIL ${(error as Error).stack ?? error}`)
} finally {
  for (const close of closers) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
