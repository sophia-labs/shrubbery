/**
 * emporium-gardend-browser.mts: the vocabularies in Sophia: the self-host build, served by a real gardend. A graph's own
 * vocabulary stands beside the built-in ones; one is read when it is opened; the page keeps its place in the address;
 * the list and a vocabulary stand beside a document.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:emporium     (SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=dir)
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Locator, type Page } from 'playwright'
import { build } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { createGraphAndSeedUxConfig, spawnGardend } from '../src/cell/spawn-gardend.js'

const GRAPH = 'orchard-proof'
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const shotsDir = process.env.SHOTS_DIR
const work = mkdtempSync(join(tmpdir(), 'emporium-in-sophia.'))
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
/** A click where the thing is: WebKit's own takes an element inside three shadow roots for one that its host covers. */
const press = async (target: Locator): Promise<void> => {
  await target.waitFor({ state: 'visible', timeout: 20_000 })
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  await target.page().mouse.click(box.x + box.width / 2, box.y + Math.min(box.height / 2, 20))
}
const path = (page: Page): string => new URL(page.url()).pathname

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
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  const call = async (name: string, args: Record<string, unknown>): Promise<void> => {
    const answer = await mcp.toolsCall(name, args) as { isError?: boolean; content?: readonly { text?: string }[] }
    if (answer.isError) throw new Error(answer.content?.[0]?.text ?? name)
  }
  await call('create_document', { graphId: GRAPH, documentId: 'notes', title: 'The old orchard' })
  await call('write_document', { graphId: GRAPH, documentId: 'notes', title: 'The old orchard', content: '<paragraph>Six trees by the wall.</paragraph>', format: 'xml', awaitDurable: true })
  await call('propose_domain_ontology', {
    graphId: GRAPH, vocab: 'orchard', title: 'The orchard', rationale: 'Trees and what they bear.',
    classes: [
      { name: 'Tree', label: 'Tree', description: 'One tree, where it stands.', fields: [
        { key: 'planted', datatype: 'integer', required: true },
        { key: 'state', datatype: 'string', oneOf: ['young', 'bearing', 'resting'] },
        { key: 'bears', datatype: 'link', to: ['Fruit'], multi: true },
      ] },
      { name: 'Fruit', label: 'Fruit', fields: [{ key: 'weight', datatype: 'double' }] },
    ],
  })

  const browser = await (process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium).launch()
  closers.push(() => browser.close())
  const errors: string[] = []
  const at = (address: string): string => `${cell.apiUrl}${address}#key=${cell.token}`
  const newPage = async (width = 1440, height = 900): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    return page
  }
  const page = await newPage()
  /** What was asked of the vocabularies: the name of each that was opened, and '' for the list. */
  const asked: string[] = []
  page.on('request', (request) => {
    const body = request.postData() ?? ''
    if (!body.includes('"emporium_vocab"')) return
    asked.push((JSON.parse(body) as { params: { arguments: { name?: string } } }).params.arguments.name ?? '')
  })
  const HEADER = '[data-extension-header="emporium"]'
  const PAGE = 'emporium-vocabularies'

  // ── The list ──
  await page.goto(at(`/emporium?graph=${GRAPH}`))
  check("the graph's own vocabulary is listed", await shown(page, `${PAGE} [data-vocabs="own"] .vocab-card[data-vocab="orchard"]`, 'The orchard'), (await page.locator('body').innerText()).slice(0, 400))
  check('beside the built-in ones', await shown(page, `${PAGE} [data-vocabs="built-in"] .vocab-card[data-vocab="workflow"]`))
  check('and none has been opened', JSON.stringify(asked) === '[""]', asked)
  check('there is one bar, and Emporium is in its list', await page.locator('mn-top-bar').count() === 1
    && await page.locator('mn-top-bar .app-switcher-btn[data-app-id="emporium"]').count() === 1)
  await shot(page, 'emporium-list')

  // ── The search ──
  const search = page.locator(`${HEADER} mn-search-input input`)
  await press(search)
  await page.keyboard.type('orchard', { delay: 20 })
  check('the search takes every letter', await search.inputValue() === 'orchard', await search.inputValue())
  check('and leaves what matches', await page.locator(`${PAGE} .vocab-card`).count() === 1)
  await search.fill('')
  await shown(page, `${PAGE} .vocab-card[data-vocab="workflow"]`)

  // ── One of them ──
  await press(page.locator(`${PAGE} .vocab-card[data-vocab="orchard"]`))
  check('a vocabulary opens beside the list', await shown(page, 'emporium-vocabulary .vocab-class[data-class="Tree"]', 'One tree, where it stands.') && await page.locator(`${PAGE} .vocab-card[data-vocab="workflow"]`).isVisible())
  check('only that one was read', JSON.stringify(asked) === '["","orchard"]', asked)
  check('its place is in the address', path(page) === '/emporium/orchard', page.url())
  check('the values it allows are shown', await shown(page, 'emporium-vocabulary [data-class="Tree"] mn-chip[label="resting"]'))
  await shot(page, 'emporium-vocabulary')
  await press(page.locator('emporium-vocabulary button.vocab-class__name', { hasText: 'Fruit' }))
  check('a class has an address too', path(page) === '/emporium/orchard/Fruit', page.url())
  check('the row above says where one is', (await page.locator(`${HEADER} nav`).innerText()).replace(/\s+/g, ' ') === 'Vocabularies / orchard / Fruit', await page.locator(`${HEADER} nav`).innerText())
  await press(page.locator(`${PAGE} .vocab-card[data-vocab="workflow"]`))
  await shown(page, 'emporium-vocabulary .vocab-class[data-class="AgentNode"]')
  await page.goBack()
  await page.goBack()
  check('Back goes back', path(page) === '/emporium/orchard' && await shown(page, 'emporium-vocabulary .vocab-class[data-class="Tree"]'), page.url())
  check('and reads nothing twice', JSON.stringify(asked) === '["","orchard","workflow"]', asked)
  await page.reload()
  check('a reload stays there', path(page) === '/emporium/orchard' && await shown(page, 'emporium-vocabulary .vocab-class[data-class="Tree"]'), page.url())
  await page.goto(at(`/emporium/no-such-thing?graph=${GRAPH}`))
  check('a name that is not there is said to be not there', await shown(page, 'emporium-vocabulary [data-state="not-found"]', 'no-such-thing'))

  // ── An address of the page Emporium used to have ──
  await page.goto('about:blank')
  await page.goto(`${cell.apiUrl}/emporium?graph=${GRAPH}#/emporium/workflow/AgentNode`)
  check('an older address is turned into a path', await shown(page, 'emporium-vocabulary .vocab-class[data-class="AgentNode"]') && path(page) === '/emporium/workflow/AgentNode' && !page.url().includes('#'), page.url())
  const top = await page.locator('emporium-vocabulary').evaluate((host) => {
    const card = host.shadowRoot!.querySelector('[data-class="AgentNode"]')!
    return card.getBoundingClientRect().top - host.getBoundingClientRect().top
  })
  check('and the class is in view', top > -40 && top < 400, top)

  // ── When it cannot be read ──
  const broken = await newPage()
  await broken.goto(at(`/emporium?graph=${GRAPH}`))
  await shown(broken, `${PAGE} .vocab-card[data-vocab="orchard"]`)
  await broken.context().setOffline(true)
  await press(broken.locator(`${PAGE} .vocab-card[data-vocab="orchard"]`))
  check('a vocabulary that cannot be read says so', await shown(broken, 'emporium-vocabulary [data-state="error"]', 'could not be read'))
  await broken.context().setOffline(false)
  await press(broken.locator('emporium-vocabulary mn-button', { hasText: 'Try again' }))
  check('and trying again reads it', await shown(broken, 'emporium-vocabulary .vocab-class[data-class="Tree"]'))
  await broken.context().close()

  // ── By night, in Japanese, on a phone ──
  await page.goto(at(`/emporium/orchard?graph=${GRAPH}`))
  await shown(page, 'emporium-vocabulary .vocab-class[data-class="Tree"]')
  await press(page.locator('mn-top-bar [data-action="theme"]').first())
  await page.waitForTimeout(400)
  await shot(page, 'emporium-night')
  const japanese = await newPage()
  await japanese.addInitScript(() => localStorage.setItem('shrubbery.locale', 'ja'))
  await japanese.goto(at(`/emporium/orchard?graph=${GRAPH}`))
  await shown(japanese, 'emporium-vocabulary .vocab-class[data-class="Tree"]')
  const inJapanese = await japanese.locator('emporium-vocabulary').innerText()
  check('in Japanese it speaks Japanese', await shown(japanese, `${PAGE} h2`, 'このワークスペース') && await shown(japanese, 'emporium-vocabulary mn-chip', 'クラス2件')
    && !/\b(classes|predicates|relationships|required|optional|links)\b/.test(inJapanese), inJapanese)
  await shot(japanese, 'emporium-japanese')
  const phone = await newPage(390, 844)
  await phone.goto(at(`/emporium?graph=${GRAPH}`))
  await shown(phone, `${PAGE} .vocab-card[data-vocab="orchard"]`)
  check('on a phone it is no wider than the window', await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot(phone, 'emporium-phone-list')
  await press(phone.locator(`${PAGE} .vocab-card[data-vocab="orchard"]`))
  check('there a vocabulary takes the place of the list', await shown(phone, 'emporium-vocabulary .vocab-class[data-class="Tree"]') && await phone.locator('emporium-catalogue').count() === 0)
  await shot(phone, 'emporium-phone')
  await press(phone.locator('emporium-vocabulary mn-button', { hasText: 'Vocabularies' }))
  check('with a way back to it', await shown(phone, 'emporium-catalogue .vocab-card[data-vocab="orchard"]') && path(phone) === '/emporium', phone.url())

  // ── Beside a document ──
  const desk = await newPage()
  await desk.goto(at(`/?graph=${GRAPH}&doc=notes`))
  await shown(desk, '.ProseMirror', 'Six trees')
  await desk.keyboard.press('ControlOrMeta+k')
  await desk.keyboard.type('Vocabularies beside', { delay: 15 })
  await shown(desk, 'mn-command-palette', 'Vocabularies beside this document')
  await desk.keyboard.press('Enter')
  check('the list stands beside the document', await shown(desk, 'emporium-catalogue .vocab-card[data-vocab="orchard"]') && await desk.locator('.ProseMirror').first().isVisible())
  await shot(desk, 'emporium-beside-list')
  await press(desk.locator('emporium-catalogue .vocab-card[data-vocab="orchard"]'))
  check('and so does the vocabulary chosen in it', await shown(desk, 'emporium-vocabulary .vocab-class[data-class="Tree"]') && await desk.locator('.ProseMirror').first().isVisible())
  await shot(desk, 'emporium-beside')
  const alone = await newPage(520, 760)
  await alone.goto(at(`/leaf.html?face=emporium.vocabulary&resource=document&graph=${GRAPH}&document=notes&params=${encodeURIComponent(JSON.stringify({ name: 'orchard' }))}`))
  check('a vocabulary stands alone', await shown(alone, 'emporium-vocabulary .vocab-class[data-class="Tree"]'), (await alone.locator('body').innerText()).slice(0, 300))
  await press(alone.locator('emporium-vocabulary mn-button', { hasText: 'Vocabularies' }))
  check('and leads to the list in the same place', await shown(alone, 'emporium-catalogue .vocab-card[data-vocab="workflow"]'))
  check('no page errors', errors.length === 0, errors)
} finally {
  for (const close of closers.reverse()) await close().catch(() => undefined)
  rmSync(work, { recursive: true, force: true })
}
if (failed) { console.error(`${failed} failed`); process.exit(1) }
