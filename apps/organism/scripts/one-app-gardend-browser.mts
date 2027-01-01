/**
 * one-app-gardend-browser.mts: what a person could do only in the old Garden desktop app, in their own Sophia (the
 * self-host build, served by a real gardend) on scratch profiles: the example graph, the model keys, the old chats.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:one-app
 *   SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=…, SERVICES_DIR=<gardend's services/> for the real chat service
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Locator, type Page } from 'playwright'
import { build } from 'vite'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { OLD_CHAT_TITLE, oldAppEnv, writeOldApp } from '../tests/support/old-app.js'
import { memberToken, writeSmallServices } from '../tests/support/small-services.js'

const KEY = 'sk-fake-typed-by-a-person'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const SHOTS = process.env.SHOTS_DIR
const work = mkdtempSync(join(tmpdir(), 'one-app-browser.'))
const ui = join(work, 'ui')
const profileDir = join(work, 'profile')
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
  if (!process.env.SERVICES_DIR) writeSmallServices(join(work, 'services'))
  const oldChat = writeOldApp(join(work, 'old-app'))
  const oldChatBytes = readFileSync(oldChat)
  if (SHOTS) mkdirSync(SHOTS, { recursive: true })
  const browser = await engine.launch()
  closers.push(() => browser.close())
  const cell: GardendCell = await spawnGardend({ profileDir, readyTimeoutMs: 45_000, env: { ...oldAppEnv(join(work, 'old-app')), GARDEN_UI_DIR: ui, GARDEN_SERVICES_DIR: process.env.SERVICES_DIR ?? join(work, 'services') } })
  closers.unshift(() => cell.kill())

  const errors: string[] = []
  const answers: string[] = []
  const open = async (path: string, options: { key?: string; width?: number; height?: number; locale?: string } = {}): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: options.width ?? 1280, height: options.height ?? 900 }, reducedMotion: 'reduce' })).newPage()
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      if (new URL(response.url()).pathname === '/control/mcp') void response.text().then(said => answers.push(said), () => undefined)
    })
    if (options.locale) await page.addInitScript(locale => localStorage.setItem('shrubbery.locale', locale), options.locale)
    await page.goto(`${cell.apiUrl}${path}#key=${options.key ?? cell.token}`)
    await page.waitForFunction(() => ['route', 'local-cell', 'error'].includes(document.body.dataset.organismMode ?? ''), undefined, { timeout: 60_000 })
    return page
  }
  const seen = (target: Locator, timeout = 20_000): Promise<boolean> => target.first().waitFor({ timeout }).then(() => true, () => false)
  // WebKit finds these buttons two shadow roots down and still calls them covered: pressed where they are drawn.
  const press = async (target: Locator): Promise<void> => {
    await target.first().waitFor({ timeout: 20_000 })
    await target.first().scrollIntoViewIfNeeded()
    const box = (await target.first().boundingBox())!
    await target.page().mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }) }
  const night = async (page: Page): Promise<void> => { await press(page.locator('mn-top-bar [data-action="theme"]')); await page.waitForTimeout(400) }
  const fits = (target: Locator): Promise<boolean> => target.first().evaluate(element => element.getBoundingClientRect().right <= innerWidth && element.scrollWidth <= element.clientWidth)

  // ── A new, empty Sophia ──
  const example = join(profileDir, 'graphs', 'onboarding')
  const home = await open('/')
  const offer = home.locator('mn-home-view').getByRole('button', { name: 'Make the example graph' })
  check('a new, empty Sophia offers the example', await seen(offer), await home.locator('mn-home-view').innerText().catch(String))
  check('and has not made it', !existsSync(example))
  await shot(home, 'example-offer')
  await night(home)
  await shot(home, 'example-offer-night')
  const phoneHome = await open('/', { width: 390, height: 844, locale: 'ja' })
  check('on a phone, in Japanese, it is offered too', await seen(phoneHome.getByRole('button', { name: '見本のグラフを作る' })) && await fits(phoneHome.locator('.organism-mobile-home mn-home-view')))
  await shot(phoneHome, 'example-offer-phone-japanese')
  await phoneHome.context().close()
  await press(offer)
  await home.waitForURL(url => url.searchParams.get('graph') === 'onboarding', { timeout: 60_000 })
  check('asked for, it is made and opened', existsSync(example) && await seen(home.getByText('Garden 101', { exact: false }), 30_000), home.url())
  await home.waitForTimeout(1_500)
  await shot(home, 'example-open')
  await home.context().close()
  const again = await open('/?graph=garden')
  await again.locator('mn-home-view').first().waitFor({ timeout: 20_000 })
  await again.waitForTimeout(1_500)
  check('it is not offered a second time', await again.getByRole('button', { name: 'Make the example graph' }).count() === 0)

  // ── The old chats ──
  const host = again.locator('sh-chat-host')
  if (!await seen(host, 3_000)) await press(again.locator('mn-top-bar').getByRole('button', { name: /chat/i }))
  await press(again.locator('button.super-bar-identity'))
  const old = again.locator('[data-chat-history-kind="imported"]')
  check('the old app’s chats are in the history', await seen(old) && (await old.first().innerText()).includes(OLD_CHAT_TITLE), await again.locator('[data-chat-history-drawer]').innerText().catch(String))
  await shot(again, 'old-chats')
  await press(old.locator('button.history-select'))
  check('and can be read', await seen(again.getByText('pick them in October', { exact: false })))
  await again.waitForTimeout(500)
  await shot(again, 'old-chat-open')
  await again.context().close()
  check('and are left as they were', readFileSync(oldChat).equals(oldChatBytes))

  // ── Model keys ──
  const KEYS = '/settings?settings=model-keys'
  const page = await open('/settings')
  const entry = page.locator('mn-settings-page button.nav-item', { hasText: /^\s*Model keys\s*$/ })
  check('Settings lists Model keys', await seen(entry, 15_000))
  await press(entry)
  const row = (on: Page): Locator => on.locator('shrubbery-model-keys [data-provider="openrouter"]')
  const isNow = (on: Page, source: string): Promise<boolean> => seen(on.locator(`shrubbery-model-keys [data-provider="openrouter"][data-source="${source}"]`))
  check('there is no key yet, and the old app has one', await isNow(page, 'none') && (await row(page).innerText()).includes('The old Garden app has a key for OpenRouter.'), await row(page).innerText().catch(String))
  await shot(page, 'model-keys-none')
  await press(row(page).getByRole('button', { name: 'Use the key from the old app' }))
  check('that one can be used', await isNow(page, 'settings'))
  await press(row(page).getByRole('button', { name: 'Replace' }))
  const field = row(page).locator('input')
  check('a new one is typed unseen, with the keyboard there', await field.getAttribute('type') === 'password' && await field.evaluate(element => element === (element.getRootNode() as ShadowRoot).activeElement))
  await page.keyboard.type(KEY)
  await shot(page, 'model-keys-typing')
  await page.keyboard.press('Enter')
  check('and saved', await seen(row(page).getByText('Saved.')) && readFileSync(join(profileDir, 'services.env'), 'utf8').includes(`OPENROUTER_API_KEY=${KEY}`))
  await shot(page, 'model-keys-set')
  await page.goto(`${cell.apiUrl}${KEYS}`)
  check('when the page is opened again it is still set', await isNow(page, 'settings'))
  // As text: the loader gives a named function a helper that the page does not have.
  const html = await page.evaluate(`(function all(root) {
    return [...root.querySelectorAll('*')].map(each => (each.value || '') + (each.shadowRoot ? all(each.shadowRoot) : '')).join('') + (root.innerHTML || document.body.innerHTML)
  })(document) + JSON.stringify({ ...localStorage, ...sessionStorage })`) as string
  check('the page does not have it, and was never told it', !html.includes('sk-fake') && answers.length > 0 && !answers.join('').includes('sk-fake'))
  await night(page)
  await shot(page, 'model-keys-night')
  await page.context().close()

  const phone = await open(KEYS, { width: 390, height: 844, locale: 'ja' })
  check('on a phone, in Japanese, it fits and speaks Japanese', await seen(row(phone).getByText('設定済み')) && await fits(phone.locator('shrubbery-model-keys')))
  await shot(phone, 'model-keys-phone-japanese')
  await phone.context().close()

  const last = await open(KEYS)
  await press(row(last).getByRole('button', { name: 'Remove' }))
  check('removing it asks first', await seen(row(last).getByText('Remove the key for OpenRouter?')) && await isNow(last, 'settings'))
  await shot(last, 'model-keys-remove')
  await press(row(last).getByRole('button', { name: 'Remove it' }))
  check('then it is gone', await isNow(last, 'none') && !readFileSync(join(profileDir, 'services.env'), 'utf8').includes('sk-fake'))
  await last.context().close()

  // ── A member ──
  const member = await open(KEYS, { key: memberToken(resolveGardendBin(), profileDir) })
  await seen(member.locator('mn-settings-page button.nav-item', { hasText: 'Services' }))
  check('a member has no Model keys', await member.locator('mn-settings-page button.nav-item', { hasText: 'Model keys' }).count() === 0 && await member.locator('shrubbery-model-keys').count() === 0)
  await member.context().close()
  check('nothing was thrown', errors.length === 0, errors)
} catch (error) {
  check('the suite reached its end', false, error instanceof Error ? error.message : String(error))
} finally {
  for (const close of closers) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
