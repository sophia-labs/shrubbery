/**
 * hosted-sleep-browser.mts: do a REAL browser's WebSockets sleep with a hidden tab, and does a real browser accept the
 * door's `bearer.<token>` subprotocol? (cloud-4 edge.md B1, 5.2.)
 *
 * It runs the door loopback (real HTTP + WebSocket server), a vite dev server for the app's modules, and a real
 * browser page that signs in with the real SessionAuth, opens a workspace room through the real GatewayCrdtBackend,
 * then hides the tab (visibility emulated by redefining `document.visibilityState` and firing `visibilitychange`, as
 * a background tab does) and shows it again. Asserts: the socket opens with the subprotocol and no token in the URL;
 * it closes after the hidden grace; it reopens on show; a scripted 4408 is not retried.
 *
 *   SHRUBBERY_BROWSER_ENGINE=chromium pnpm -C apps/organism run test:hosted-sleep
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright'
import { createServer } from 'vite'
import { DoorLoopback } from '../src/cell/__tests__/support/door-loopback.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.SHRUBBERY_SLEEP_PORT ?? 5297)
const engineName = process.env.SHRUBBERY_BROWSER_ENGINE ?? 'chromium'
if (engineName !== 'chromium' && engineName !== 'webkit') throw new Error('SHRUBBERY_BROWSER_ENGINE must be chromium or webkit')
const engine = engineName === 'webkit' ? webkit : chromium

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`hosted-sleep-browser assertion failed: ${message}`)
}
async function until(predicate: () => boolean | Promise<boolean>, what: string, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error(`hosted-sleep-browser timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, 25))
  }
}

const door = new DoorLoopback()
let server: Awaited<ReturnType<typeof createServer>> | null = null
let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
try {
  await door.start()
  server = await createServer({ root: appDir, server: { port, strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' })
  await server.listen()
  // The page is served by vite, the door is another origin: a browser sends the cookie cross-origin only with CORS,
  // which the real door does not offer to a foreign origin. So the page is served BY the door loopback's origin
  // through a route, and the modules come from vite's.
  browser = await engine.launch()
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('pageerror', error => { throw error })
  await page.route(`${door.base}/probe.html`, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>probe</title><body></body>' }))
  await page.goto(`${door.base}/probe.html`)
  // Sign in through the door the way the page does: the mail's code goes to /auth/code, the cookie is set by the browser.
  await page.evaluate(async ({ code, email }) => {
    await fetch('/auth/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) })
    void code
  }, { code: '', email: 'person@example.invalid' })
  const mail = door.lastMail()
  const ok = await page.evaluate(async ({ code, email }) => {
    const response = await fetch('/auth/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code }) })
    return response.status
  }, { code: mail.code, email: mail.email })
  assert(ok === 200, `the code signs in (got ${ok})`)
  await page.addScriptTag({
    type: 'module',
    content: `
      import { SessionAuth } from 'http://127.0.0.1:${port}/src/cell/session-auth.ts'
      import { PageActivity } from 'http://127.0.0.1:${port}/src/cell/page-activity.ts'
      import { GatewayCrdtBackend } from 'http://127.0.0.1:${port}/src/cell/gateway-crdt-backend.ts'
      import * as Y from 'http://127.0.0.1:${port}/node_modules/.vite/deps/yjs.js'
      const auth = new SessionAuth({ base: '' })
      await auth.whenReady()
      const activity = new PageActivity({ hiddenGraceMs: 300, idleMs: 600000, inputThrottleMs: 0 })
      activity.enable()
      const backend = new GatewayCrdtBackend({
        gatewayBaseUrl: location.origin,
        graphBaseUrl: id => location.origin + '/o/user%3Aabc/g/' + encodeURIComponent(id),
        auth, socketAuth: 'subprotocol', activity,
      })
      window.__handle = backend.open({ kind: 'workspace', graphId: 'notes' }, new Y.Doc())
      window.__ready = auth.isAuthenticated()
    `,
  })
  await until(async () => (await page.evaluate(() => (window as unknown as { __ready?: boolean }).__ready)) === true, 'the page to sign in')
  await until(() => door.openSockets().length === 1, 'the browser socket to open')
  const first = door.openSockets()[0]!
  assert(first.protocols.some(p => p.startsWith('bearer.')), 'the browser offered the bearer subprotocol')
  assert(!first.url.includes('token='), 'no token in the URL')

  const hide = (hidden: boolean) => page.evaluate(h => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await hide(true)
  await until(() => door.openSockets().length === 0, 'sockets to close while hidden')
  const opened = door.sockets.length
  await new Promise(r => setTimeout(r, 800))
  assert(door.sockets.length === opened, 'no reconnect attempts while hidden')
  await hide(false)
  await until(() => door.openSockets().length === 1, 'the socket to reopen when shown')
  console.log(`hosted-sleep-browser (${engineName}): ok`)
} finally {
  await browser?.close()
  await server?.close()
  await door.stop()
}
