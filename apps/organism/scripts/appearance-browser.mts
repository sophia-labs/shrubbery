/**
 * What the skin must do beyond text contrast, on the real app with a real gardend on a fresh temp profile:
 *   the first paint already wears the stored skin and theme; the top bar over Settings shows them;
 *   keyboard focus shows on the filled button of each dialog; control edges reach 3:1; red marks only the open row;
 *   selected is more than a wash; a lost connection looks lost; "more contrast" brings the edges back.
 *   SHRUBBERY_BROWSER_ENGINE=chromium|webkit · SHOTS_DIR=<dir> keeps pictures.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { spawnGardend } from '../src/cell/spawn-gardend.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const G = 'appearance-probe'
const KEY = 'shrubbery.organism.settings.v1'
const shots = process.env.SHOTS_DIR
if (shots) mkdirSync(shots, { recursive: true })
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const failures: string[] = []
function check(ok: boolean, what: string, seen?: unknown): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(seen)}`}`)
  if (!ok) failures.push(what)
}

type Settings = Record<string, unknown> | null
let base = ''
let browser: Browser | undefined
let server: ViteDevServer | undefined

async function newPage(settings: Settings, scheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  await page.addInitScript('window.__name = (f) => f')
  if (settings) await page.addInitScript(([key, value]) => { if (localStorage.getItem(key!) === null) localStorage.setItem(key!, value!) }, [KEY, JSON.stringify(settings)])
  return page
}
async function open(settings: Settings, scheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const page = await newPage(settings, scheme)
  await page.goto(`${base}/g/${G}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-sidebar-panel [data-node-id="notes"]').waitFor()
  await page.waitForTimeout(1500)
  return page
}
const worn = (page: Page) => page.evaluate(() => `${document.documentElement.dataset.skin ?? 'garden'} ${document.documentElement.dataset.theme}`)

/** The contrast of one painted property of an element against the ground it stands on, through shadow roots. */
const edge = (target: Locator, property: 'borderTopColor' | 'backgroundColor') => target.evaluate((el, prop) => {
  type C = [number, number, number, number]
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const read = (css: string): C => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = css; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!, d[3]! / 255] }
  const over = (a: C, b: C): C => [a[0] * a[3] + b[0] * (1 - a[3]), a[1] * a[3] + b[1] * (1 - a[3]), a[2] * a[3] + b[2] * (1 - a[3]), 1]
  const lum = (c: C) => { const f = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
  const chain: Element[] = []
  for (let at: Element | null = el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null; at; at = at.assignedSlot ?? at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null) chain.push(at)
  const ground = chain.reverse().reduce<C>((under, at) => over(read(getComputedStyle(at).backgroundColor), under), [255, 255, 255, 1])
  const [a, b] = [lum(over(read(getComputedStyle(el)[prop]), ground)), lum(ground)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}, property)
const style = (target: Locator, property: string) => target.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).trim(), property)
/** A colour or role as the browser paints it on this element. */
const painted = (target: Locator, value: string) => target.evaluate((el, css) => {
  const probe = document.createElement('i'); probe.style.color = css; (el.shadowRoot ?? el).append(probe)
  const seen = getComputedStyle(probe).color; probe.remove(); return seen
}, value)

async function openSettings(page: Page): Promise<void> {
  await page.locator('mn-top-bar button.settings-action').click()
  await page.locator('mn-settings-page button.nav-item[data-section-id="appearance"]').click()
  await page.locator('mn-settings-page select').first().waitFor()
  await page.waitForTimeout(500)
}

const cell = await spawnGardend({ readyTimeoutMs: 45_000 })
try {
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  const call = async (name: string, args: Record<string, unknown>) => { const r = await mcp.toolsCall(name, args); if (r.isError) throw new Error(`${name} failed`) }
  await call('create_graph', { graph_id: G, title: 'Appearance probe' })
  await call('create_folder', { graphId: G, folderId: 'box', name: 'Box' })
  await call('create_document', { graphId: G, documentId: 'notes', title: 'Notes' })
  const manifest = join(cell.profileDir, 'appearance-loopback.json')
  writeFileSync(manifest, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId: G }), { mode: 0o600 })
  process.env.GARDEND_LOOPBACK_MANIFEST = manifest
  server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  base = `http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}`
  browser = await engine.launch()

  // ── The first paint: main.ts is held back, so <html> is what the page paints before the app runs. ──
  for (const [label, settings, scheme, want] of [
    ['no record', null, 'light', 'emporium light'],
    ['no record, dark system', null, 'dark', 'emporium dark'],
    ['an unmarked garden', { skin: 'garden', theme: 'light' }, 'light', 'emporium light'],
    ['a chosen garden, dark', { skin: 'garden', skinDefault: 2, theme: 'dark' }, 'light', 'garden dark'],
    ['98, system theme on a dark system', { skin: '98', skinDefault: 2, theme: 'system' }, 'dark', '98 dark'],
    ['Mithras, dark preference', { skin: 'mithras', skinDefault: 2, theme: 'dark' }, 'light', 'mithras light'],
  ] as const) {
    const held = await newPage(settings, scheme)
    await held.route('**/src/main.ts*', route => route.abort())
    await held.goto(`${base}/g/${G}`, { waitUntil: 'domcontentloaded' })
    const first = await worn(held)
    await held.context().close()
    const page = await open(settings, scheme)
    const after = await worn(page)
    // Mithras is light whatever is asked. The app stamps the asked theme beside it, which its rules ignore: compare the skin.
    const kept = settings?.skin === 'mithras' ? after.startsWith('mithras ') : after === want
    check(first === want && kept, `first paint, ${label}: ${want}, before the app runs and after`, { first, after })
    await page.context().close()
  }

  // ── The top bar over Settings ──
  for (const [settings, skin, dark] of [
    [null, 'emporium', false],
    [{ theme: 'dark', skinDefault: 2 }, 'emporium', true],
    [{ skin: '98', theme: 'dark', skinDefault: 2 }, '98', true],
  ] as const) {
    const page = await open(settings)
    await openSettings(page)
    const bars = await page.evaluate(() => [...document.querySelectorAll('mn-top-bar')].filter(bar => bar.checkVisibility()).map((bar) => {
      const { activeSkin, isDark } = bar as HTMLElement & { activeSkin?: string, isDark?: boolean }
      return { activeSkin, isDark }
    }))
    check(bars.length > 0 && bars.every(bar => bar.activeSkin === skin && bar.isDark === dark), `the bar over Settings shows ${skin}, ${dark ? 'moon' : 'sun'}`, bars)
    await page.context().close()
  }

  for (const theme of ['light', 'dark'] as const) {
    const page = await open({ theme, skinDefault: 2 })
    const sidebar = page.locator('mn-sidebar-panel')
    const row = sidebar.locator('[data-node-id="notes"]')

    // ── Focus on the filled button of each dialog, reached by keyboard ──
    const focusConfirm = async (tag: string): Promise<void> => {
      const button = page.locator(`${tag} .confirm-button`)
      await button.waitFor()
      for (let i = 0; i < 12 && !await button.evaluate(el => el.matches(':focus-visible')); i++) await page.keyboard.press(engine === webkit ? 'Alt+Tab' : 'Tab')
      const seen = {
        focused: await button.evaluate(el => el.matches(':focus-visible')),
        style: await style(button, 'outline-style'), width: await style(button, 'outline-width'), offset: await style(button, 'outline-offset'),
      }
      check(seen.focused && seen.style === 'solid' && parseFloat(seen.width) >= 2 && parseFloat(seen.offset) >= 2, `${tag}, ${theme}: a ring apart from the filled button`, seen)
      if (shots) await page.screenshot({ path: join(shots, `focus-${tag.replace('mn-', '')}-${theme}.png`) })
      await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    }
    await row.click({ button: 'right' })
    await page.locator('mn-context-menu button[data-menu-item-id="document.delete"]').click()
    await focusConfirm('mn-confirmation-dialog')
    await sidebar.locator('mn-dropdown-button.new-menu button.trigger').click()
    await sidebar.locator('[data-menu-item-id="new-folder"]').click()
    await page.locator('mn-input-dialog input').fill('Named')
    await focusConfirm('mn-input-dialog')
    await row.click({ button: 'right' })
    await page.locator('mn-context-menu button', { hasText: 'Move to Folder' }).click()
    await page.locator('mn-folder-picker-dialog .folder-item', { hasText: 'Box' }).click()
    await focusConfirm('mn-folder-picker-dialog')

    // ── Edges, and red only on the open row ──
    await row.click(); await page.waitForTimeout(1500)
    const search = await edge(sidebar.locator('input.search-input'), 'borderTopColor')
    check(search >= 3, `${theme}: the search field's edge is 3:1`, search)
    const mark = await style(sidebar.locator('.tree-row.active'), 'border-left-color')
    const other = await painted(sidebar, 'var(--mn-color-border-accent)')
    check(mark === await painted(sidebar, 'var(--mn-emporium-plate-rubric)') && other !== mark, `${theme}: the row's mark is red; the selection bar, drop marks and meter are not`, { mark, other })

    await sidebar.locator('[data-node-id="box"]').click({ button: 'right' }); await page.keyboard.press('Escape'); await page.waitForTimeout(300)
    const reds = await sidebar.locator('.tree-row').evaluateAll((rows, red) => rows.filter(row => getComputedStyle(row).borderLeftColor === red).length, mark)
    check(reds === 1, `${theme}: one red mark while another row is selected`, reds)

    // ── The connection dot, on the real bar in each state ──
    const dot = page.locator('mn-bottom-bar .sync-dot').first()
    const look = async (state: string) => {
      await page.locator('mn-bottom-bar').first().evaluate((bar, value) => { (bar as HTMLElement & { syncState: string }).syncState = value }, state)
      await page.waitForTimeout(100)
      return `${await style(dot, 'background-color')} ${await style(dot, 'box-shadow')}`
    }
    const [on, lost] = [await look('synced'), await look('disconnected')]
    check(on !== lost, `${theme}: a lost connection's dot differs from a live one's`, { on, lost })

    // ── Selected is more than a wash ──
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await sidebar.locator('.column-row[data-node-id="box"]').click({ button: 'right' }); await page.keyboard.press('Escape')
    const column = sidebar.locator('.column-row.selected[data-node-id="box"]')
    await column.waitFor(); await page.mouse.move(1000, 700); await page.waitForTimeout(300)
    check(await style(column, 'box-shadow') !== 'none', `${theme}: a selected row in the sidebar's columns has an edge`)
    await page.getByRole('button', { name: 'Return to normal width' }).click()
    await sidebar.locator('[data-action-id="open-files"]').click()
    const face = page.locator('.mn-files-pane .seg button[aria-checked="true"]')
    await face.waitFor(); await page.mouse.move(720, 700)
    check(await style(face, 'box-shadow') !== 'none', `${theme}: the chosen Files view has an edge`)
    await page.locator('.mn-files-pane [data-face="list"]').click()
    await page.locator('.mn-files-pane .list [role="row"][data-key]').first().click(); await page.waitForTimeout(300)
    const picked = page.locator('.mn-files-pane .list [role="row"][aria-selected="true"]').first()
    check(await style(picked, 'box-shadow') !== 'none', `${theme}: a selected file has an edge`)
    const pressed = await page.locator('.mn-files-pane .tool').first().evaluate((el) => {
      const was = el.getAttribute('aria-pressed')
      const read = () => getComputedStyle(el).borderTopColor
      el.setAttribute('aria-pressed', 'false'); const off = read()
      el.setAttribute('aria-pressed', 'true'); const on = read()
      if (was === null) el.removeAttribute('aria-pressed'); else el.setAttribute('aria-pressed', was)
      return { off, on }
    })
    check(pressed.on !== pressed.off, `${theme}: a pressed Files tool has its border`, pressed)
    if (shots) await page.screenshot({ path: join(shots, `files-selected-${theme}.png`) })

    // ── More contrast brings the edges back ──
    const quiet = await Promise.all([painted(sidebar, 'var(--mn-color-border-default)'), painted(page.locator('sh-chat-host').first(), 'var(--mn-chat-head-edge, red)')])
    const session = engine === chromium ? await page.context().newCDPSession(page) : null
    if (session) {
      await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] })
      const clear = (css: string) => /rgba\(0, 0, 0, 0\)|transparent/.test(css)
      const strong = await Promise.all([painted(sidebar, 'var(--mn-color-border-default)'), painted(page.locator('sh-chat-host').first(), 'var(--mn-chat-head-edge, red)')])
      check(quiet.every(clear) && !strong.some(clear), `${theme}: edges left out at rest return with more contrast`, { quiet, strong })
      await session.send('Emulation.setEmulatedMedia', { features: [] })
    }

    // ── The controls of Settings ──
    await openSettings(page)
    const select = await edge(page.locator('mn-settings-page select').first(), 'borderTopColor')
    check(select >= 3, `${theme}: a select's edge is 3:1`, select)
    const track = await edge(page.locator('mn-settings-page .toggle[aria-pressed="false"]').first(), 'backgroundColor')
    check(track >= 3, `${theme}: the track of a switch that is off is 3:1`, track)
    await page.context().close()
  }
  if (failures.length) throw new Error(`appearance: ${failures.length} failed:\n${failures.join('\n')}`)
  console.log('appearance: every check passed')
} finally {
  await browser?.close()
  await server?.close()
  await cell.kill()
}
