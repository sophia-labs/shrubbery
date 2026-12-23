/**
 * leaf-built-gardend-browser.mts: the leaf page as a person's own Sophia has it:
 * the self-host build, served by gardend at its own origin, opened with the key.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:leaf-built     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright'
import { build } from 'vite'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend } from '../src/cell/spawn-gardend.js'
import { GRAPH, LEAF_SCENES, seedMarshHistory } from './leaf-scenes.mjs'
import { openScene, pageText } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const ui = mkdtempSync(join(tmpdir(), 'leaf-built.'))
const scene = (name: string) => LEAF_SCENES.find((candidate) => candidate.name === name)!
const closers: (() => Promise<unknown>)[] = []
let failed = false

try {
  process.env.VITE_SHRUBBERY_SELF_HOST = '1'
  process.env.VITE_GATEWAY_BASE_URL = ''
  await build({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'error', build: { outDir: ui, emptyOutDir: true } })
  assert(existsSync(join(ui, 'leaf.html')), 'the self-host build has the page')

  const cell = await spawnGardend({ bin: resolveGardendBin(), readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui } })
  closers.push(() => cell.kill())
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  const browser = await engine.launch()
  closers.unshift(() => browser.close())
  const graphs = async (): Promise<string> => mcpText(await mcp.toolsCall('list_graphs', {}))

  // The shell makes a first graph in an empty profile. Looking at a leaf must not.
  const before = await graphs()
  const empty = await openScene(browser, cell.apiUrl, { ...scene('history-unknown-graph'), url: `${scene('history').url}#key=${cell.token}` })
  assert(/There is no graph/.test(await pageText(empty.page)), await pageText(empty.page))
  assert(await graphs() === before, `opening the page wrote to the engine: ${await graphs()}`)
  await empty.page.context().close()
  console.log('ok   an empty Sophia is still empty after a leaf was asked for')

  await seedMarshHistory({ cell, mcp })
  const { page, errors } = await openScene(browser, cell.apiUrl, { ...scene('history'), url: `${scene('history').url}#key=${cell.token}` })
  assert(!page.url().includes(cell.token), `the key is left in the address: ${page.url()}`)
  const drawn = await page.locator('mn-doc-history-panel .diff-line').count()
  assert(drawn > 0, 'the comparison is drawn')
  assert(errors.length === 0, errors.join('\n'))
  await page.reload()
  await page.locator('body[data-leaf="ready"]').waitFor()
  await page.context().close()
  console.log('ok   the built page opens with the key, forgets it from the address, and opens again without it')

  const wrong = await openScene(browser, cell.apiUrl, { ...scene('bad-address'), url: `${scene('history').url.replace('doc.history', 'weather.map')}#key=${cell.token}` })
  assert(/weather\.map/.test(await pageText(wrong.page)), await pageText(wrong.page))
  assert(!wrong.page.url().includes(cell.token), 'the key is left in a mistaken address')
  await wrong.page.context().close()
  console.log('ok   a mistaken address loses its key too')

  const stranger = await openScene(browser, cell.apiUrl, { ...scene('history'), settles: 'error', act: undefined })
  assert(await stranger.page.locator('#message a[href="/"]').count() === 1, await pageText(stranger.page))
  await stranger.page.context().close()
  console.log('ok   with no key it says where to sign in')
} catch (error) {
  failed = true
  console.log(`FAIL ${(error as Error).stack}`)
} finally {
  for (const close of closers) await close()
  rmSync(ui, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
