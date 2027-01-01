/**
 * leaf-built-gardend-browser.mts: the leaf page as a person's own Sophia has it:
 * the self-host build, served by gardend at its own origin, opened with the key.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:leaf-built     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright'
import WebSocket from 'ws'
import type * as Y from 'yjs'
import { LoopbackCrdtBackend } from '../src/cell/loopback-crdt-backend.js'
import { build } from 'vite'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend } from '../src/cell/spawn-gardend.js'
import { GRAPH, LEAF_SCENES, seedMarshComments, seedMarshGuide, seedMarshHistory } from './leaf-scenes.mjs'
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

  // The reading room is another page of the same build: the same key, and `/read` for short.
  const reader = await (await browser.newContext({ viewport: { width: 1210, height: 834 } })).newPage()
  const readerErrors: string[] = []
  reader.on('pageerror', (error) => readerErrors.push(error.message))
  await reader.goto(`${cell.apiUrl}/read.html`)
  await reader.locator('[data-read-sign-in][href="/"]').waitFor()
  await reader.goto(`${cell.apiUrl}/read?graph=${GRAPH}&doc=year#key=${cell.token}`)
  await reader.waitForURL(/\/read\.html\?graph=/)
  await reader.locator('mn-reading-room .chapter p').first().waitFor()
  assert(!reader.url().includes(cell.token), `the key is left in the address: ${reader.url()}`)
  assert(readerErrors.length === 0, readerErrors.join('\n'))
  await reader.context().close()
  console.log('ok   the reading room opens with the key, at /read too')

  // A public Sophia, read by someone who brings no key: gardend serves the app and admits them to look.
  const publicConfig = join(ui, 'public-config.json')
  writeFileSync(publicConfig, JSON.stringify({ graphs: [GRAPH], rateLimit: { perMinute: 60_000, burst: 10_000 } }))
  const open = await spawnGardend({ bin: resolveGardendBin(), readyTimeoutMs: 45_000, env: { GARDEN_UI_DIR: ui, GARDEN_PUBLIC_CONFIG: publicConfig } })
  closers.push(() => open.kill())
  const owner = new LoopbackMcpClient({ mcpUrl: open.mcpUrl, healthUrl: `${open.apiUrl}/health`, token: open.token, origin: 'http://127.0.0.1' })
  await seedMarshHistory({ cell: open, mcp: owner })
  await seedMarshComments({ cell: open, mcp: owner })
  await seedMarshGuide({ cell: open, mcp: owner })
  const visit = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  await visit.goto(`${open.apiUrl}/g/${GRAPH}`)
  await visit.locator('body[data-self-host-visitor="anonymous"][data-organism-mode="local-cell"]').waitFor({ timeout: 60_000 })
  await visit.locator('mn-sidebar-panel [role="treeitem"][data-node-id="salt-pannes"]').click()
  await visit.locator('sh-pane-tabs[data-pane="right"] [data-tab="comments"]').click()
  const said = visit.locator('mn-comments-panel [data-comment-id]')
  await said.nth(2).waitFor({ timeout: 30_000 })
  await visit.locator('mn-comments-panel [data-comment-id="c-water"] .comment-text').click()
  const writes = () => visit.locator('mn-comments-panel').locator('button, textarea').count()
  assert(await writes() === 0, `a visitor is offered ${await writes()} ways to write in the panel`)
  await visit.evaluate(() => document.querySelector('sh-pane-tabs[data-pane="right"]')!
    .dispatchEvent(new CustomEvent('mn-panel-toggle', { detail: { panel: 'inspector' }, bubbles: true, composed: true })))
  await visit.getByText('Comment by Field reader', { exact: false }).first().waitFor({ timeout: 15_000 })
  for (const name of ['Resolve comment', 'Reopen comment', 'Delete comment']) {
    assert(await visit.getByText(name).count() === 0, `a visitor is offered "${name}" in the inspector`)
  }
  // The Inspector there is the leaf, and its handler refuses what its panel does not offer.
  const inspector = visit.locator('mn-inspector')
  const leafId = await inspector.evaluate((element) => element.closest('[data-layout-node-id]')?.getAttribute('data-layout-node-id'))
  assert(leafId === 'workspace-panel:right:inspector', `the inspector a visitor sees is in the leaf "${leafId}"`)
  const room = new LoopbackCrdtBackend({ mcpUrl: open.mcpUrl, token: open.token, WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket })
    .open({ kind: 'doc', graphId: GRAPH, docId: 'salt-pannes' }, undefined)
  closers.unshift(async () => room.destroy())
  await room.whenSynced
  const kept = (): unknown => (room.doc as Y.Doc).getMap<Record<string, unknown>>('comments').get('c-water')
  assert(kept() && (kept() as { resolved?: boolean }).resolved !== true, `the comment to begin with: ${JSON.stringify(kept())}`)
  await inspector.evaluate((element) => {
    for (const id of ['comment.resolve', 'comment.delete']) {
      element.dispatchEvent(new CustomEvent('mn-inspector-action', { detail: { id, action: { id, label: id }, modifiers: {} }, bubbles: true, composed: true }))
    }
  })
  await visit.waitForTimeout(1_500)
  const shown = await inspector.evaluate((element) => [...element.shadowRoot!.querySelectorAll('.identity-type, .chip-value')].map((part) => part.textContent!.trim()))
  assert(shown.some((part) => part.startsWith('Comment by Field reader')) && shown.includes('open') && !shown.includes('resolved'),
    `after a visitor asked to resolve and delete it, the inspector shows: ${shown.join(' | ')}`)
  assert(kept() && (kept() as { resolved?: boolean }).resolved !== true, `after a visitor asked to resolve and delete it, the owner has: ${JSON.stringify(kept())}`)
  console.log('ok   a visitor to a public Sophia reads the comments, and is offered nothing that writes, in the panel or in the inspector, whose handler refuses too')
  await visit.locator('mn-sidebar-panel [role="treeitem"][data-node-id="guide"]').click()
  await visit.locator('sh-pane-tabs[data-pane="left"] [data-tab="outline"]').click()
  await visit.locator('mn-document-outline [data-heading-id]').nth(5).waitFor({ timeout: 30_000 })
  await visit.locator('mn-document-outline [data-outline-command="zoomIn"]').waitFor()
  const offered = await visit.locator('mn-document-outline [data-outline-command]').evaluateAll((all) => all.map((button) => button.getAttribute('data-outline-command')))
  assert(offered.join() === 'selectParent,selectAll,zoomIn,zoomOut', `a visitor is offered: ${offered.join()}`)
  await visit.context().close()
  console.log('ok   a visitor to a public Sophia reads the outline, and is offered nothing that writes')
} catch (error) {
  failed = true
  console.log(`FAIL ${(error as Error).stack}`)
} finally {
  for (const close of closers) await close()
  rmSync(ui, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
