/**
 * Exercise an actual hosted app build. All browser requests are intercepted.
 * A disposable local Gardend makes the only source reply. The graph directory
 * has two owners of "beta" to make bare-slug mixups visible.
 *
 * GARDEN_BIN=... pnpm test:saved-workspace /absolute/path/to/web-staging
 */
import assert from 'node:assert/strict'
import { stat, readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { chromium, webkit, type Browser } from 'playwright'
import { spawnGardend } from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'

const engine = process.env.SHRUBBERY_BROWSER_ENGINE || 'chromium'
assert.ok(engine === 'chromium' || engine === 'webkit')
if (!process.argv[2]) throw Error('Supply the hosted session build directory.')
const root = resolve(process.argv[2])
const web = 'https://garden.invalid'
const graphId = 'beta'
const graphs = [
  ['alpha', 'owner', 'alice'], [graphId, 'owner', 'alice'], ['gamma', 'owner', 'alice'],
  [graphId, 'editor', 'bob'], ['delta', 'viewer', 'cara'],
].map(([id, role, user]) => ({
  graphId: id, title: id, owner: 'user:' + user, generation: 1, role,
  cellState: 'stopped', lifecycleState: 'active',
}))
const cell = await spawnGardend({ readyTimeoutMs: 60_000 })
let browser: Browser | undefined
try {
  const mcp = new LoopbackMcpClient({
    mcpUrl: cell.mcpUrl, healthUrl: cell.apiUrl + '/health', token: cell.token, origin: 'http://127.0.0.1',
  })
  await mcp.callTool('create_graph', { graph_id: graphId, title: 'Two volumes' })
  for (const title of ['Early', 'Late']) {
    await mcp.callTool('rdf_load', {
      graphId, format: 'ntriples', data: '<urn:item> <urn:title> "' + title + '" .\n',
      targetGraphIri: 'urn:edition:' + title,
    })
  }
  const result = await mcp.toolsCall('source_pull', { graphId })
  assert.ok(!result.isError)
  browser = await (engine === 'webkit' ? webkit : chromium).launch()
  const context = await browser.newContext({
    viewport: { width: engine === 'webkit' ? 390 : 1280, height: 842 }, serviceWorkers: 'block',
    colorScheme: engine === 'webkit' ? 'dark' : 'light', reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  const unexpected: string[] = []
  const calls: string[] = []
  const sockets: string[] = []
  page.on('pageerror', error => unexpected.push(error.name))
  await context.routeWebSocket('**/*', socket => {
    sockets.push(new URL(socket.url()).pathname)
    void socket.close({ code: 4408 })
  })
  await context.route('**/*', async route => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    const path = decodeURIComponent(pathname)
    const file = resolve(root, '.' + (path === '/home' ? '/index.html' : path))
    if (origin === web && request.method() === 'GET' && file.startsWith(root + sep) &&
        await stat(file).then(f => f.isFile(), () => false)) {
      return route.fulfill({ path: file })
    }
    const headers = {
      'access-control-allow-origin': web, 'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] || '*',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (path === '/auth/token') {
      const claim = Buffer.from(JSON.stringify({ sub: 'alice', sid: 'test' })).toString('base64url')
      return route.fulfill({ headers, json: {
        token: 'local.' + claim + '.synthetic', email: 'alice@example.invalid', expiresAt: Date.now() + 600_000,
      } })
    }
    if (path === '/graphs') return route.fulfill({ headers, json: graphs })
    if (path === '/me/starter-workspace') return route.fulfill({ headers, status: 503, json: { code: 'starter_disabled' } })
    if (path.startsWith('/o/')) {
      const body = request.postDataJSON()
      calls.push([path, body?.params?.name, request.headers()['x-sophia-graph-generation']].join(' '))
      if (calls.length === 1 && body?.params?.name === 'source_pull') {
        return route.fulfill({ headers, json: { jsonrpc: '2.0', id: body.id, result } })
      }
      unexpected.push('graph ' + path)
    }
    if (!['/favicon.ico', '/me'].includes(path)) unexpected.push(path)
    return route.fulfill({ status: 404, headers, json: { error: 'unknown request' } })
  })
  const mine = page.locator('article[data-workspace-key="beta"] button.device-copy')
  const shared = page.locator('article[data-graph-id=beta]:not([data-workspace-key=beta]) button.device-copy')
  const dialog = page.locator('dialog[data-saved-graph]')
  const dismiss = () => dialog.locator('#dismiss').click()
  async function openHome() {
    await page.goto(web + '/home', { waitUntil: 'domcontentloaded' })
    await mine.waitFor()
    assert.equal(await page.locator('article[data-graph-id]').count(), 5)
    assert.equal(await page.locator('button.device-copy').count(), 4)
    assert.equal(await page.locator('[data-graph-id=delta] button.device-copy').count(), 0)
  }
  async function noCopy(trigger: typeof mine) {
    await trigger.click()
    await dialog.getByText('No verified copy', { exact: false }).waitFor()
    assert.ok(!await dialog.locator('#open').isVisible())
    assert.ok(!await dialog.locator('#export').isVisible())
  }
  await openHome()
  await noCopy(mine)
  assert.deepEqual(calls, [])
  await dialog.locator('#sync').click()
  await dialog.getByText('Saved revision', { exact: false }).waitFor()
  const download = page.waitForEvent('download')
  await dialog.locator('#export').click()
  const content = await readFile(await (await download).path(), 'utf8')
  assert.match(content, /urn:edition:Early/)
  assert.match(content, /urn:edition:Late/)
  await dismiss()
  await openHome()
  await mine.click()
  await dialog.locator('#open').click()
  await dialog.locator('#search').waitFor()
  const tab = dialog.locator('[data-act=view][data-id=query]').first()
  await tab.evaluate((node: HTMLElement) => node.click())
  await dialog.locator('#query').fill('SELECT ?title WHERE { GRAPH ?g { <urn:item> <urn:title> ?title } }')
  await dialog.locator('[data-act=run]').first().click()
  const table = dialog.locator('#results table')
  await table.waitFor()
  assert.match(await table.innerText(), /Early/)
  assert.match(await table.innerText(), /Late/)
  await dismiss()
  await noCopy(shared)
  await dismiss()
  graphs[1]!.generation++
  await openHome()
  await noCopy(mine)
  await dismiss()
  assert.deepEqual(calls, ['/o/user:alice/g/beta/mcp source_pull 1'])
  assert.deepEqual(sockets, [])
  assert.deepEqual(unexpected, [])
  console.log(engine, 'home, explicit pull, local query, download and isolation by owner and generation passed')
} finally {
  await browser?.close()
  await cell.kill()
}
