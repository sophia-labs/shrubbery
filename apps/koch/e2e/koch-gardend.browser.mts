/** Koch on its own page, in a real browser, against a real disposable gardend (SHRUBBERY_BROWSER_ENGINE=webkit, SHOTS_DIR=dir). */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Browser, type BrowserContext, type Page } from 'playwright'
import { createServer as createViteServer, type ViteDevServer } from 'vite'
import { McpClient } from '@shrubbery/source'
import { spawnGardend, type GardendCell } from '@shrubbery/source/node'
import { olderRecordsAreShownThenConverted, oneRun, openingWritesNothing, seedOlderKoch, spaceStaysAtHome, type KochJourney } from './journey.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`koch-browser assertion failed: ${message}`)
}

async function freePort(): Promise<number> {
  const socket = createNetServer()
  await new Promise<void>((accept, reject) => {
    socket.once('error', reject)
    socket.listen(0, '127.0.0.1', accept)
  })
  const address = socket.address()
  assert(address && typeof address === 'object', 'could not reserve a Vite port')
  await new Promise<void>((accept, reject) => socket.close(error => error ? reject(error) : accept()))
  return address.port
}

function chromeExecutable(): string | undefined {
  const configured = process.env.SHRUBBERY_CHROME_EXECUTABLE
    ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (configured) assert(existsSync(configured), `configured Chromium does not exist: ${configured}`)
  return configured
}

async function main(): Promise<void> {
  const graphId = `morse-e2e-${randomUUID().slice(0, 8)}`
  let cell: GardendCell | undefined
  let vite: ViteDevServer | undefined
  let browser: Browser | undefined
  let context: BrowserContext | undefined
  let page: Page | undefined
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  try {
    process.stdout.write('[koch-browser] spawning real Gardend\n')
    cell = await spawnGardend()
    const mcp = new McpClient({ mcpUrl: cell.mcpUrl, token: cell.token, origin: 'http://127.0.0.1' })
    await mcp.callTool('create_graph', { graph_id: graphId, title: 'Morse E2E' })
    const older = `${graphId}-older`
    await mcp.callTool('create_graph', { graph_id: older, title: 'Older Koch' })

    const previousManifest = process.env.GARDEND_LOOPBACK_MANIFEST
    process.env.GARDEND_LOOPBACK_MANIFEST = resolve(cell.profileDir, 'loopback.json')
    const port = await freePort()
    vite = await createViteServer({
      root: appDir,
      configFile: resolve(appDir, 'vite.config.ts'),
      server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
      logLevel: 'warn',
    })
    await vite.listen()
    if (previousManifest === undefined) delete process.env.GARDEND_LOOPBACK_MANIFEST
    else process.env.GARDEND_LOOPBACK_MANIFEST = previousManifest

    browser = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit'
      ? await webkit.launch()
      : await chromium.launch(chromeExecutable() ? { executablePath: chromeExecutable() } : {})
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    page = await context.newPage()
    page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
    page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    let failed = 0
    const journey: KochJourney = {
      cell: { call: (name, args) => mcp.callTool(name, args) },
      page,
      check: (name, ok, detail) => {
        if (!ok) failed += 1
        process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}\n`)
      },
      shot: async (shown, name) => {
        if (!process.env.SHOTS_DIR) return
        mkdirSync(process.env.SHOTS_DIR, { recursive: true })
        await shown.screenshot({ path: join(process.env.SHOTS_DIR, `own-page-${name}.png`) })
      },
      open: (graph) => page!.goto(`http://127.0.0.1:${port}/?graph=${graph}`, { waitUntil: 'commit', timeout: 30_000 }),
    }
    await openingWritesNothing(journey, graphId)
    await spaceStaysAtHome(journey)
    await oneRun(journey, graphId)
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 30_000 })
    await page.locator(`[data-graph-id="${graphId}"]`).waitFor({ timeout: 60_000 })
    journey.check('with no graph named, Koch lists them and opens none', await page.locator('koch-course').count() === 0)
    await seedOlderKoch(journey.cell, older)
    await olderRecordsAreShownThenConverted(journey, older)
    journey.check('no errors on the page', pageErrors.length + consoleErrors.length === 0, { pageErrors, consoleErrors })
    assert(failed === 0, `${failed} failed`)
  } catch (error) {
    throw new Error([
      error instanceof Error ? error.stack ?? error.message : String(error),
      consoleErrors.length ? `console errors: ${JSON.stringify(consoleErrors)}` : '',
      pageErrors.length ? `page errors: ${JSON.stringify(pageErrors)}` : '',
    ].filter(Boolean).join('\n\n'))
  } finally {
    await context?.close().catch(() => undefined)
    await browser?.close().catch(() => undefined)
    await vite?.close().catch(() => undefined)
    await cell?.kill().catch(() => undefined)
  }
}

await main()
