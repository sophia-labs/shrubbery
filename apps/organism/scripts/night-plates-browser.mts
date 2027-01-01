/**
 * The three engraved plates in the app, in a real browser: by day the day sheet, at night the night sheet, and only the
 * one shown is fetched. Each follows its page's own signal:
 *   sign-in page    prefers-color-scheme (it has no other)
 *   Explorer        data-theme on <html>, else prefers-color-scheme
 *   Garden's home   the theme and skin the component mirrors from <html>
 * The home is the real component on a bare page, with no account and no graphs: its own route needs the hosted service.
 *   SHRUBBERY_BROWSER_ENGINE=chromium|webkit · SHOTS_DIR=<dir> keeps a picture of each.
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const shots = process.env.SHOTS_DIR
if (shots) mkdirSync(shots, { recursive: true })
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const RECIPE = 'invert(1) hue-rotate(180deg) brightness(0.79) saturate(0.33) contrast(4.8) brightness(0.94) sepia(0.07)'
type Scheme = 'light' | 'dark'

let server: ViteDevServer | undefined
let browser: Browser | undefined

/** The one plate with a box on the page: its file, its natural width and its filter. */
async function shown(page: Page, selector: string, file: string): Promise<{ file: string, width: number, filter: string }> {
  const plate = page.locator(`${selector}:visible`)
  await plate.first().waitFor()
  await page.waitForFunction(({ found, name }) => {
    const image = found as unknown as HTMLImageElement | null
    return !!image && image.complete && image.naturalWidth > 0 && image.currentSrc.includes(name)
  }, { found: await plate.first().elementHandle(), name: `/${file}.webp` }, { timeout: 15_000 })
  assert.equal(await plate.count(), 1, `${selector}: one plate is shown`)
  return plate.first().evaluate((el) => {
    const image = el as HTMLImageElement
    return { file: new URL(image.currentSrc).pathname.split('/').pop()!.replace('.webp', ''), width: image.naturalWidth, filter: getComputedStyle(image).filter }
  })
}

async function open(scheme: Scheme, path: string): Promise<{ page: Page, fetched: string[] }> {
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })
  const page = await context.newPage()
  const fetched: string[] = []
  page.on('request', (request) => {
    const hit = /\/((?:gate|thread|orangery)(?:-night)?)\.webp/.exec(request.url())
    if (hit && request.resourceType() === 'image') fetched.push(hit[1]!)
  })
  await page.goto(`http://127.0.0.1:${(server!.httpServer!.address() as { port: number }).port}${path}`)
  return { page, fetched }
}

async function check(page: Page, fetched: string[], selector: string, name: string, width: number, night: boolean, label: string): Promise<void> {
  const file = night ? `${name}-night` : name
  assert.deepEqual(await shown(page, selector, file), { file, width, filter: night ? RECIPE : 'none' }, label)
  await page.waitForTimeout(500)
  assert.deepEqual([...new Set(fetched)], [file], `${label}: only the sheet shown is fetched`)
  if (shots) await page.screenshot({ path: join(shots, `${label}.png`) })
  console.log(`ok ${label}: ${file}`)
}

try {
  server = await createServer({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    logLevel: 'error',
    plugins: [{
      name: 'bare-home',
      configureServer(vite) {
        vite.middlewares.use('/bare-home', (_request, response) => {
          response.setHeader('content-type', 'text/html')
          response.end('<!doctype html><html><body style="margin:0"></body></html>')
        })
      },
    }],
  })
  await server.listen()
  browser = await engine.launch()

  for (const scheme of ['light', 'dark'] as const) {
    const night = scheme === 'dark'
    const enter = await open(scheme, '/enter/index.html')
    await check(enter.page, enter.fetched, '.threshold', 'gate', 462, night, `signin-${scheme}`)
    const [plate, form] = [await enter.page.locator('.threshold').boundingBox(), await enter.page.locator('#host').boundingBox()]
    assert(plate && form && plate.x + plate.width <= form.x && plate.y < form.y + form.height && form.y < plate.y + plate.height,
      `signin-${scheme}: the plate stands left of the form, in one row`)
    await enter.page.context().close()

    const explorer = await open(scheme, '/try/index.html')
    await check(explorer.page, explorer.fetched, '.folio', 'thread', 320, night, `explorer-${scheme}`)
    // The app's own setting outranks the system's, and a change of theme brings the other sheet.
    const chosen: Scheme = night ? 'light' : 'dark'
    await explorer.page.evaluate((theme) => { document.documentElement.dataset.theme = theme }, chosen)
    const file = night ? 'thread' : 'thread-night'
    assert.equal((await shown(explorer.page, '.folio', file)).file, file, `Explorer follows the chosen ${chosen} theme over a ${scheme} system`)
    await explorer.page.context().close()
  }

  // The system asks for the opposite each time: the home must follow the app's theme and skin alone.
  for (const [skin, theme, night] of [
    ['emporium', 'light', false], ['emporium', 'dark', true], ['garden', 'dark', true],
    ['mithras', 'dark', false], ['observatory', 'light', true],
  ] as const) {
    const home = await open(theme === 'dark' ? 'light' : 'dark', '/bare-home')
    await home.page.evaluate(`(async () => {
      const [tokens] = await Promise.all([import('/@id/@shrubbery/tokens'), import('/@id/@shrubbery/tokens/tokens.css'), import('/@id/@shrubbery/components')])
      tokens.applySkinTheme({ skin: '${skin}', theme: '${theme}' })
      const home = document.createElement('mn-garden-home')
      home.workspaces = []
      home.status = 'ready'
      document.body.append(home)
    })()`)
    await check(home.page, home.fetched, 'mn-garden-home .orangery', 'orangery', 410, night, `home-${skin}-${theme}`)
    await home.page.context().close()
  }
  console.log('night plates: every placement shows and fetches the right sheet')
} finally {
  await browser?.close()
  await server?.close()
}
