// @vitest-environment node
// (the door loopback is another origin, and happy-dom's fetch enforces CORS and drops `authorization` on credentialed
// cross-origin requests; cookieJarFetch stands in for the browser's jar over Node's own fetch, as it was written to)
/**
 * The cloud-4 cookie session against a real loopback door (no fetch double; the jar stands in for the browser).
 * Holds: the code signs in and the cookie, not the page, keeps the session; a bearer is minted from the cookie and
 * refreshed before it expires; a wrong code says so in words; a revoked session reads as signed out; sign-out clears.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionAuth, SessionAuthError } from '../session-auth.js'
import { cookieJarFetch, DoorLoopback } from './support/door-loopback.js'

let door: DoorLoopback
beforeEach(async () => { door = new DoorLoopback(); await door.start() })
afterEach(async () => { await door.stop() })

const EMAIL = 'person@example.invalid'

async function signedIn(jar = cookieJarFetch()): Promise<{ auth: SessionAuth; jar: ReturnType<typeof cookieJarFetch> }> {
  const auth = new SessionAuth({ base: door.base, apiBase: door.base, fetch: jar })
  await auth.requestLink(EMAIL)
  await auth.verifyCode(EMAIL, door.lastMail().code)
  return { auth, jar }
}

describe('SessionAuth against the door', () => {
  it('uses the current response to skip disabled starter setup, with a fallback for older doors', async () => {
    door.starterEnabled = false
    const { auth } = await signedIn()
    expect(auth.starterEnabled).toBe(false)
    door.starterEnabled = true
    await auth.refresh()
    expect(auth.starterEnabled).toBe(true)
    door.starterEnabled = false
    await auth.refresh()
    expect(auth.starterEnabled).toBe(false)
    delete door.starterEnabled
    await auth.refresh()
    expect(auth.starterEnabled).toBe(true)
  })

  it('is anonymous with no cookie, and signed in after the code', async () => {
    const auth = new SessionAuth({ base: door.base, apiBase: door.base, fetch: cookieJarFetch() })
    await auth.whenReady()
    expect(auth.isAuthenticated()).toBe(false)
    expect(auth.token()).toBeUndefined()
    await auth.requestLink(EMAIL)
    const result = await auth.verifyCode(EMAIL, door.lastMail().code)
    expect(result.newAccount).toBe(false)
    expect(auth.isAuthenticated()).toBe(true)
    expect(auth.token()).toBe(door.issued.at(-1))
    expect(auth.userId()).toBe('33333333-3333-4333-8333-333333333333')
  })

  it('says a wrong code in words, and stays signed out', async () => {
    const auth = new SessionAuth({ base: door.base, fetch: cookieJarFetch() })
    await auth.requestLink(EMAIL)
    const error = await auth.verifyCode(EMAIL, '000000').then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(SessionAuthError)
    expect((error as SessionAuthError).code).toBe('invalid_code')
    expect((error as Error).message).toMatch(/wrong or has expired/)
    expect(auth.isAuthenticated()).toBe(false)
  })

  it('restores from the cookie alone on a new page, and reads the email from the profile', async () => {
    const { jar } = await signedIn()
    const reload = new SessionAuth({ base: door.base, apiBase: door.base, fetch: jar })
    await reload.whenReady()
    expect(reload.isAuthenticated()).toBe(true)
    expect(reload.snapshot().identity).toBe(EMAIL)
  })

  it('refreshes the bearer without calling it a new sign-in (the epoch holds)', async () => {
    const { auth } = await signedIn()
    const first = auth.token()
    const epoch = auth.epoch()
    await auth.refresh()
    expect(auth.token()).not.toBe(first)
    expect(auth.epoch()).toBe(epoch)
  })

  it('refreshes on its own before the bearer expires', async () => {
    door.tokenTtlMs = 1_500
    const jar = cookieJarFetch()
    const auth = new SessionAuth({ base: door.base, fetch: jar, refreshSkewMs: 1_000 })
    await auth.requestLink(EMAIL)
    await auth.verifyCode(EMAIL, door.lastMail().code)
    const stop = auth.startAutoRefresh()
    try {
      const before = door.issued.length
      const deadline = Date.now() + 5_000
      while (door.issued.length <= before && Date.now() < deadline) await new Promise(r => setTimeout(r, 25))
      expect(door.issued.length).toBeGreaterThan(before)
    } finally { stop() }
  })

  it('reads a session revoked elsewhere as signed out', async () => {
    const { auth } = await signedIn()
    door.revokeAll()
    await auth.refresh().catch(() => undefined)
    expect(auth.isAuthenticated()).toBe(false)
    expect(auth.token()).toBeUndefined()
  })

  it('signs out: the door drops the session and the cookie goes', async () => {
    const { auth, jar } = await signedIn()
    await auth.signOut()
    expect(auth.isAuthenticated()).toBe(false)
    expect(jar.cookies.size).toBe(0)
    expect(door.calls.some(c => c.method === 'POST' && c.path === '/auth/logout')).toBe(true)
  })
})
