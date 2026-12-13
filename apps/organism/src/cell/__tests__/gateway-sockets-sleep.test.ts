// @vitest-environment node
// (the door loopback is another origin, and happy-dom's fetch enforces CORS and drops `authorization` on credentialed
// cross-origin requests; cookieJarFetch stands in for the browser's jar over Node's own fetch, as it was written to)
/**
 * Sockets that sleep, over real WebSockets (no mocks): the real GatewayCrdtBackend and y-websocket provider against
 * the door loopback, with the real SessionAuth minting the bearer. Holds (edge.md B1, B2, G2, 5.2):
 *   - the bearer travels as the `bearer.<token>` subprotocol and never in the URL;
 *   - a hidden tab closes its sockets after the grace, and showing it opens them again;
 *   - a 4408 (idle) close is not retried until the person does something;
 *   - a 4503 (journal lag) close is retried by the provider's own backoff and tells the waking line.
 * Run: pnpm --filter @shrubbery/organism exec vitest run src/cell/__tests__/gateway-sockets-sleep.test.ts
 */
import { Window } from 'happy-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import * as Y from 'yjs'
import { GatewayCrdtBackend } from '../gateway-crdt-backend.js'
import { PageActivity } from '../page-activity.js'
import { SessionAuth } from '../session-auth.js'
import type { WakeReason } from '../wake-line.js'
import { cookieJarFetch, DoorLoopback } from './support/door-loopback.js'

let door: DoorLoopback
let page: Window
beforeEach(async () => { door = new DoorLoopback(); await door.start(); page = new Window({ url: `${door.base}/` }) })
afterEach(async () => { await page.happyDOM.close(); await door.stop() })

async function until(predicate: () => boolean, what: string, ms = 6_000): Promise<void> {
  const deadline = Date.now() + ms
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise(r => setTimeout(r, 10))
  }
}

async function harness() {
  const auth = new SessionAuth({ base: door.base, fetch: cookieJarFetch() })
  await auth.requestLink('person@example.invalid')
  await auth.verifyCode('person@example.invalid', door.lastMail().code)
  // the page: happy-dom's own Window (a real DOM), handed to PageActivity as the SPA's document and window
  const doc = page.document.implementation.createHTMLDocument()
  let visibility: DocumentVisibilityState = 'visible'
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility })
  const activity = new PageActivity({
    document: doc as unknown as Document,
    window: page as unknown as Window & typeof globalThis,
    hiddenGraceMs: 120, idleMs: 60_000, inputThrottleMs: 0,
  })
  activity.enable()
  const wakes: string[] = []
  const backend = new GatewayCrdtBackend({
    gatewayBaseUrl: door.base,
    graphBaseUrl: id => `${door.base}/o/user%3Aabc/g/${encodeURIComponent(id)}`,
    auth,
    WebSocketPolyfill: WebSocket as unknown as ConstructorParameters<typeof GatewayCrdtBackend>[0]['WebSocketPolyfill'],
    socketAuth: 'subprotocol',
    activity,
    onWake: (reason: WakeReason, waiting: boolean) => { wakes.push(`${reason}:${waiting}`) },
  })
  const show = (visible: boolean) => { visibility = visible ? 'visible' : 'hidden'; doc.dispatchEvent(new page.Event('visibilitychange')) }
  return { auth, activity, backend, wakes, show }
}

describe('sockets over the door', () => {
  it('presents the bearer as a subprotocol and keeps it out of the URL', async () => {
    const h = await harness()
    const handle = h.backend.open({ kind: 'workspace', graphId: 'notes' }, new Y.Doc())
    try {
      await until(() => door.openSockets().length === 1, 'a socket')
      const socket = door.openSockets()[0]!
      expect(socket.protocols).toContain(`bearer.${h.auth.token()}`)
      expect(socket.url).not.toContain('token=')
    } finally { handle.destroy(); h.activity.disable() }
  })

  it('closes sockets when the tab has been hidden for a while, and reopens them when it shows', async () => {
    const h = await harness()
    const handle = h.backend.open({ kind: 'workspace', graphId: 'notes' }, new Y.Doc())
    try {
      await until(() => door.openSockets().length === 1, 'a socket')
      h.show(false)
      await until(() => door.openSockets().length === 0, 'the socket to close while hidden')
      const opened = door.sockets.length
      await new Promise(r => setTimeout(r, 300))
      expect(door.sockets.length).toBe(opened) // nothing retried while asleep
      h.show(true)
      await until(() => door.openSockets().length === 1, 'the socket to reopen')
    } finally { handle.destroy(); h.activity.disable() }
  })

  it('does not retry a 4408 idle close, and does not call it a waking', async () => {
    door.closeNextWith = [4408]
    const h = await harness()
    const handle = h.backend.open({ kind: 'workspace', graphId: 'notes' }, new Y.Doc())
    try {
      await until(() => door.sockets.length === 1 && door.sockets[0]!.closeCode === 4408, 'the idle close')
      await new Promise(r => setTimeout(r, 500))
      expect(door.sockets.length).toBe(1)
      expect(h.wakes).not.toContain('journal:true')
    } finally { handle.destroy(); h.activity.disable() }
  })

  // runaway-hazards.md C2: the cell closes relayed sockets with 1001 when the graph goes to sleep and 1012 when its engine stops.
  // y-websocket reconnected within seconds, and the upgrade is activity to the engine: the graph woke again (with a fresh hydrate)
  // for a page nobody was using. Like 4408, these wait for the person.
  for (const code of [1001, 1012]) {
    it(`does not retry a ${code} close (the cell put the graph to sleep) until the person does something`, async () => {
      door.closeNextWith = [code]
      const h = await harness()
      const handle = h.backend.open({ kind: 'workspace', graphId: 'notes' }, new Y.Doc())
      try {
        await until(() => door.sockets.length === 1 && door.sockets[0]!.closeCode === code, `the ${code} close`)
        await new Promise(r => setTimeout(r, 3_000)) // y-websocket's own backoff would have reconnected by now
        expect(door.sockets.length).toBe(1)
        expect(h.wakes).not.toContain('journal:true')
        page.dispatchEvent(new page.Event('keydown')) // the person types: the room opens again
        await until(() => door.openSockets().length === 1, 'the socket to reopen on input')
        expect(door.sockets.length).toBe(2)
      } finally { handle.destroy(); h.activity.disable() }
    }, 15_000)
  }

  it('reconnects after a 4503 and says "waking" while it does', async () => {
    door.closeNextWith = [4503]
    const h = await harness()
    const handle = h.backend.open({ kind: 'workspace', graphId: 'notes' }, new Y.Doc())
    try {
      await until(() => door.sockets.length >= 2, 'a second socket after the 4503', 10_000)
      expect(h.wakes).toContain('journal:true')
      await until(() => h.wakes.includes('journal:false'), 'the waking line to clear')
    } finally { handle.destroy(); h.activity.disable() }
  })
})
