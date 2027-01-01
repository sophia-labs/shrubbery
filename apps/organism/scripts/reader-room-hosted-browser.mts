/**
 * reader-room-hosted-browser.mts: the reading room as the hosted web app has it: sign in by an emailed code, a cookie
 * that only the browser holds, a bearer of ten minutes, graphs at /o/{owner}/g/{graph}, and sockets that name their
 * bearer as a subprotocol.
 *
 * The sign-in is the repository's door loopback, the engine is a real gardend, and in front of both stands what the
 * hosted door is to a browser: one HTTPS origin that lets a request with a live bearer through to the graph's engine.
 * It is not the hosted service itself.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:reader-room-hosted     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import WebSocket, { WebSocketServer } from 'ws'
import { DoorLoopback } from '../src/cell/__tests__/support/door-loopback.js'
import { GRAPH, OTHER, startReaderServer, type ReaderServer } from './reader-room-scenes.mjs'

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const SUB = '33333333-3333-4333-8333-333333333333'
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message) }

function throwawayTls(): { key: string; cert: string } {
  const dir = mkdtempSync(join(tmpdir(), 'reader-room-tls-'))
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' })
    return { key: readFileSync(join(dir, 'key.pem'), 'utf8'), cert: readFileSync(join(dir, 'cert.pem'), 'utf8') }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

const door = new DoorLoopback()
await door.start()
let server: ReaderServer | null = null
const refused: string[] = []
const routed = new Set<string>()
const live = (token: string): boolean => door.issued.includes(token)

function pass(to: string, request: IncomingMessage, response: ServerResponse, headers: Record<string, string | undefined> = {}): void {
  const url = new URL(to)
  const merged: Record<string, string | string[] | undefined> = { ...request.headers, host: url.host, ...headers }
  for (const name of Object.keys(merged)) if (merged[name] === undefined) delete merged[name]
  const onward = httpRequest(url, { method: request.method, headers: merged as Record<string, string> }, (answer) => {
    response.writeHead(answer.statusCode ?? 502, answer.headers)
    answer.pipe(response)
  })
  onward.on('error', () => { response.writeHead(502); response.end() })
  request.pipe(onward)
}
/** `/o/user:<sub>/g/<graph>/<what the engine serves>` */
const route = (path: string): { owner: string; graph: string; rest: string } | null => {
  const found = /^\/o\/([^/]+)\/g\/([^/]+)(\/.*)$/.exec(path)
  return found && { owner: decodeURIComponent(found[1]!), graph: decodeURIComponent(found[2]!), rest: found[3]! }
}

const front = createTlsServer(throwawayTls(), (request, response) => {
  const path = request.url ?? '/'
  const answer = (status: number, body: unknown): void => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)) }
  if (path.startsWith('/auth/')) { pass(`${door.base}${path}`, request, response, { origin: request.headers.origin ? door.base : undefined }); return }
  const graph = route(path)
  if (!graph && path !== '/graphs' && !path.startsWith('/me/')) { pass(`${server!.origin}${path}`, request, response); return }
  if (!live(String(request.headers.authorization ?? '').replace(/^Bearer /, ''))) { refused.push(path); answer(401, { error: 'unauthorized', code: 'unauthorized' }); return }
  if (path === '/graphs') {
    answer(200, [GRAPH, OTHER].map((graphId) => ({ graphId, title: graphId, owner: `user:${SUB}`, generation: 1, role: 'owner', cellState: 'running', lifecycleState: 'active' })))
    return
  }
  if (!graph || graph.owner !== `user:${SUB}`) { answer(404, { error: 'not found', code: 'not_found' }); return }
  routed.add(graph.graph)
  pass(`${server!.cell.apiUrl}${graph.rest}`, request, response, { authorization: `Bearer ${server!.cell.token}`, origin: undefined, cookie: undefined })
})
const sockets = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => [...protocols].find((name) => name.startsWith('bearer.')) ?? false })
front.on('upgrade', (request, socket, head) => {
  const graph = route((request.url ?? '/').split('?')[0]!)
  const bearer = String(request.headers['sec-websocket-protocol'] ?? '').split(',').map((name) => name.trim()).find((name) => name.startsWith('bearer.'))?.slice(7)
  if (!graph || !bearer || !live(bearer)) { refused.push(String(request.url)); socket.destroy(); return }
  sockets.handleUpgrade(request, socket, head, (near) => {
    const far = new WebSocket(`${server!.cell.apiUrl.replace(/^http/, 'ws')}${graph.rest}`, { headers: { Authorization: `Bearer ${server!.cell.token}` } })
    const early: { data: WebSocket.RawData; binary: boolean }[] = []
    near.on('message', (data, binary) => { if (far.readyState === WebSocket.OPEN) far.send(data, { binary }); else early.push({ data, binary }) })
    far.on('open', () => { for (const { data, binary } of early) far.send(data, { binary }) })
    far.on('message', (data, binary) => near.send(data, { binary }))
    far.on('error', () => near.terminate())
    far.on('close', () => near.close())
    near.on('close', () => far.close())
  })
})
await new Promise<void>((ready) => front.listen(0, '127.0.0.1', ready))
const origin = `https://127.0.0.1:${(front.address() as AddressInfo).port}`

process.env.VITE_GATEWAY_BASE_URL = origin
process.env.VITE_AUTH = 'session'
const browser = await engine.launch()
let failed = false
try {
  server = await startReaderServer()
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1210, height: 834 }, hasTouch: true })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => {
    const said = error.stack ?? error.message
    // pdf.js's own selection listener compares with a selection it remembers from elsewhere. The app's Reader has it too.
    if (!(/compareBoundaryPoints/.test(said) && /pdf_viewer/.test(said))) errors.push(said)
  })
  await page.addInitScript('window.__name = (f) => f')

  const address = `/read.html?graph=${GRAPH}&file=walden-pdf`
  await page.goto(origin + address)
  await page.locator('[data-read-sign-in]').waitFor({ timeout: 60_000 })
  await page.locator('[data-read-sign-in]').click()
  // The app's own sign-in page.
  await page.locator('input[type="email"]').first().fill('person@example.invalid', { timeout: 60_000 })
  await page.keyboard.press('Enter')
  for (let i = 0; i < 100 && !door.mails.length; i += 1) await page.waitForTimeout(100)
  const { code } = door.lastMail()
  const field = page.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first()
  await field.fill(code)
  await page.keyboard.press('Enter')
  await page.waitForURL((url) => url.pathname === '/read.html', { timeout: 60_000 })
  assert(new URL(page.url()).searchParams.get('file') === 'walden-pdf', page.url())
  await page.locator('mn-reading-room .textLayer span').first().waitFor({ timeout: 60_000 })
  console.log('ok   signed out, it sends to the sign-in of the app, and comes back to the same file')

  await page.waitForTimeout(500)
  await page.touchscreen.tap(300, 400)
  await page.evaluate(() => {
    const root = document.querySelector('mn-reading-room')!.shadowRoot!
    const walker = document.createTreeWalker(root.querySelector('.textLayer')!, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      const at = node.data.indexOf('cheerful invitation')
      if (at >= 0) { getSelection()!.setBaseAndExtent(node, at, node, at + 19); break }
    }
  })
  await page.locator('mn-reading-room .ink[data-color="green"]').first().tap()
  await page.waitForURL(/doc=/, { timeout: 30_000 })
  const id = new URL(page.url()).searchParams.get('doc')!
  for (let i = 0; i < 100 && !(await server.comments(id).catch(() => [])).length; i += 1) await page.waitForTimeout(100)
  const comments = await server.comments(id)
  assert(comments.length === 1 && comments[0]!.color === 'green', JSON.stringify(comments))
  await page.reload()
  await page.locator('mn-reading-room .textLayer span').first().waitFor({ timeout: 60_000 })
  for (let i = 0; i < 100 && !await page.evaluate(() => [...(CSS as unknown as { highlights: Map<string, { size: number }> }).highlights].some(([key, { size }]) => key.endsWith('-green') && size)); i += 1) await page.waitForTimeout(100)
  assert(await page.evaluate(() => [...(CSS as unknown as { highlights: Map<string, { size: number }> }).highlights].some(([key, { size }]) => key.endsWith('-green') && size)), 'the mark is there after a reload')
  assert(routed.has(GRAPH) && !refused.some((path) => path.includes('/g/')), `refused: ${refused}`)
  console.log('ok   signed in, a first mark makes the document through the graph’s own address, and stays')

  await page.goto(`${origin}/read.html`)
  await page.locator('#library [data-list="all"] li').nth(4).waitFor({ timeout: 30_000 })
  door.revokeAll()
  await page.goto(`${origin}/read.html`)
  await page.locator('[data-read-sign-in]').waitFor({ timeout: 30_000 })
  assert(!errors.length, errors.join('\n'))
  console.log('ok   the library lists the account’s graphs; signed out elsewhere, it asks again')
} catch (error) {
  failed = true
  console.error((error as Error).stack)
  const page = browser.contexts()[0]?.pages()[0]
  console.error(page?.url(), (await page?.evaluate(() => document.body.innerText).catch(() => ''))?.slice(0, 600), refused.slice(0, 5))
  if (process.env.READER_ROOM_SHOTS) await page?.screenshot({ path: `${process.env.READER_ROOM_SHOTS}/hosted.png` }).catch(() => {})
} finally {
  await browser.close()
  await server?.close()
  sockets.close()
  front.closeAllConnections()
  front.close()
  await door.stop()
}
process.exit(failed ? 1 : 0)
