/**
 * settings-services-gardend-browser.mts: Settings, Services, in a person's own Sophia (the self-host build, served by a
 * real gardend) on a scratch profile with small real services.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:settings-services     (SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=…)
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Locator, type Page } from 'playwright'
import { build } from 'vite'
import { createGraphAndSeedUxConfig, resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { memberToken, writeSmallServices } from '../tests/support/small-services.js'

const GRAPH = 'orchard-notes'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const SHOTS = process.env.SHOTS_DIR
const work = mkdtempSync(join(tmpdir(), 'settings-services.'))
const ui = join(work, 'ui')
const profileDir = join(work, 'profile')
const consent = join(profileDir, 'services', 'choreograph.grant.json')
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
  writeSmallServices(join(work, 'services'))
  if (SHOTS) mkdirSync(SHOTS, { recursive: true })
  const browser = await engine.launch()
  closers.push(() => browser.close())
  let cell: GardendCell
  closers.unshift(() => cell.kill())
  const serve = async (): Promise<void> => {
    cell = await spawnGardend({ bin: resolveGardendBin(), profileDir, readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui, GARDEN_SERVICES_DIR: join(work, 'services') } })
  }
  await serve()
  await createGraphAndSeedUxConfig(cell!, GRAPH, seed)

  const errors: string[] = []
  const open = async (path: string, options: { key?: string; width?: number; height?: number; locale?: string } = {}): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: options.width ?? 1280, height: options.height ?? 900 }, reducedMotion: 'reduce' })).newPage()
    page.on('pageerror', error => errors.push(error.message))
    if (options.locale) await page.addInitScript(locale => localStorage.setItem('shrubbery.locale', locale), options.locale)
    await page.goto(`${cell.apiUrl}${path}#key=${options.key ?? cell.token}`)
    await page.waitForFunction(() => ['route', 'local-cell', 'error'].includes(document.body.dataset.organismMode ?? ''), undefined, { timeout: 60_000 })
    return page
  }
  const SETTINGS = '/settings?settings=services'
  const row = (page: Page, id: string): Locator => page.locator(`shrubbery-services [data-service="${id}"]`)
  const toggle = (page: Page, id: string): Locator => row(page, id).getByRole('switch')
  const seen = (target: Locator, timeout = 20_000): Promise<boolean> => target.first().waitFor({ timeout }).then(() => true, () => false)
  const isIn = (page: Page, id: string, state: string): Promise<boolean> => seen(page.locator(`shrubbery-services [data-service="${id}"][data-state="${state}"]`))
  // WebKit finds these buttons two shadow roots down and still calls them covered: pressed where they are drawn.
  const press = async (target: Locator): Promise<void> => {
    await target.waitFor({ timeout: 20_000 })
    await target.scrollIntoViewIfNeeded()
    const box = (await target.boundingBox())!
    await target.page().mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }

  // ── The owner ──
  const page = await open('/settings')
  const entry = page.locator('mn-settings-page button.nav-item', { hasText: /^\s*Services\s*$/ })
  const listed = await seen(entry, 15_000)
  check('Settings lists Services', listed)
  if (!listed) { await shot(page, 'no-services'); throw new Error('there is no Services section, so nothing more can be tried') }
  await press(entry)
  check('Chat is running', await isIn(page, 'vehicle', 'running'), await page.locator('shrubbery-services').innerText().catch(String))
  check('a service that waits for its owner says why', await isIn(page, 'orchard', 'needs_owner') && (await row(page, 'orchard').innerText()).includes('It needs a model key.'))
  check('one that cannot run here says why', await isIn(page, 'tides', 'unavailable') && (await row(page, 'tides').innerText()).includes('Node.js 99'), await row(page, 'tides').innerText())
  check('Sophia Compute is off', await isIn(page, 'choreograph', 'stopped') && await toggle(page, 'choreograph').getAttribute('aria-checked') === 'false')
  await shot(page, 'services')

  await press(row(page, 'vehicle').getByRole('button', { name: 'Show the log of Chat' }))
  check('its log is shown as it was written', await seen(page.locator('shrubbery-services pre.log', { hasText: 'hello from vehicle' })))
  await shot(page, 'services-log')

  // ── On, with graphs ──
  await press(toggle(page, 'choreograph'))
  const question = row(page, 'choreograph').locator('.question')
  check('turning Compute on asks which graphs first', await seen(question) && (await question.innerText()).includes('Which graphs may Sophia Compute use?'))
  check('the question has the keyboard', await question.evaluate(element => element === (element.getRootNode() as ShadowRoot).activeElement))
  check('it is not given until a graph is chosen', await question.getByRole('button', { name: 'Turn on with these graphs' }).isDisabled() && !existsSync(consent))
  await shot(page, 'services-question')
  await page.keyboard.press('Escape')
  check('Escape leaves it off, and gives the keyboard back', await question.count() === 0 && await toggle(page, 'choreograph').evaluate(element => element === (element.getRootNode() as ShadowRoot).activeElement) && await isIn(page, 'choreograph', 'stopped'))
  await press(toggle(page, 'choreograph'))
  await press(question.getByRole('checkbox').first())
  await press(question.getByRole('button', { name: 'Turn on with these graphs' }))
  check('then it runs', await isIn(page, 'choreograph', 'running') && await toggle(page, 'choreograph').getAttribute('aria-checked') === 'true')
  check('with the graph that was named', existsSync(consent) && readFileSync(consent, 'utf8').includes(GRAPH))

  // ── It is read only while it is on the page ──
  let reads = 0
  page.on('request', request => { if (new URL(request.url()).pathname === '/self-host.json') reads++ })
  await page.waitForTimeout(4_000)
  check('the section keeps itself up to date', reads > 0, reads)
  await press(page.locator('mn-settings-page button.nav-item', { hasText: /^\s*Account\s*$/ }))
  await page.waitForTimeout(500)
  reads = 0
  await page.waitForTimeout(4_000)
  check('and asks for nothing once it is left', reads === 0, reads)
  await page.context().close()

  // ── gardend starts again ──
  await cell!.kill()
  await serve()
  const again = await open(SETTINGS)
  check('after gardend starts again, Compute is still on', await isIn(again, 'choreograph', 'running') && await toggle(again, 'choreograph').getAttribute('aria-checked') === 'true')
  await press(toggle(again, 'choreograph'))
  const withdraw = row(again, 'choreograph').locator('.question')
  check('turning it off says what is withdrawn, and asks', await seen(withdraw) && (await withdraw.innerText()).includes(`Turning this off also withdraws its permission to use: ${GRAPH}.`), await withdraw.innerText().catch(String))
  check('until then nothing has changed', existsSync(consent) && await isIn(again, 'choreograph', 'running'))
  await shot(again, 'services-withdraw')
  await press(withdraw.getByRole('button', { name: 'Turn off and withdraw' }))
  check('then it is off, and the permission gone', await isIn(again, 'choreograph', 'stopped') && !existsSync(consent))
  await press(toggle(again, 'vehicle'))
  check('a service with no permission turns off at once', await isIn(again, 'vehicle', 'stopped'))
  await press(again.locator('mn-top-bar [data-action="theme"]').first())
  await again.waitForTimeout(400)
  await shot(again, 'services-night')
  await again.context().close()

  await cell!.kill()
  await serve()
  const third = await open(SETTINGS)
  check('after another start both stay off', await isIn(third, 'vehicle', 'stopped') && await isIn(third, 'choreograph', 'stopped'))
  await third.context().close()

  // ── What Compute says while it is off leads here ──
  const modes = await open(`/choreograph?graph=${GRAPH}`)
  const link = modes.locator('choreo-modes-surface a', { hasText: 'Open Services' })
  check('the runs of a Compute that is off lead to Services', await seen(link))
  await press(link.first())
  await modes.waitForURL(url => url.pathname === '/settings')
  check('and that opens there', await isIn(modes, 'choreograph', 'stopped'), modes.url())
  await modes.context().close()

  // ── A member ──
  const member = await open(SETTINGS, { key: memberToken(resolveGardendBin(), profileDir) })
  check('a member sees the states', await isIn(member, 'orchard', 'needs_owner') && await isIn(member, 'vehicle', 'stopped'), await member.locator('body').innerText())
  const locked = toggle(member, 'vehicle')
  const reason = await locked.evaluate(element => (element.getRootNode() as ShadowRoot).getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent ?? '')
  check('and a switch that is dimmed, with the reason', await locked.isDisabled() && reason === 'Only the owner of this Sophia can turn services on or off.', reason)
  await shot(member, 'services-member')
  await member.context().close()

  // ── In Japanese, on a phone ──
  const phone = await open(SETTINGS, { width: 390, height: 844, locale: 'ja' })
  check('in Japanese it speaks Japanese', await isIn(phone, 'vehicle', 'stopped') && await seen(row(phone, 'vehicle').getByText('停止中')))
  const wide = await phone.locator('shrubbery-services').evaluate(element => element.getBoundingClientRect().right <= innerWidth && element.scrollWidth <= element.clientWidth)
  check('on a phone it is no wider than the window', wide)
  await shot(phone, 'services-phone-japanese')
  await phone.context().close()
  check('nothing was thrown', errors.length === 0, errors)
} catch (error) {
  check('the suite reached its end', false, error instanceof Error ? error.message : String(error))
} finally {
  for (const close of closers) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
