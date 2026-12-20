/**
 * The cloud-4 session: a cookie that only the browser holds, exchanged for a 10-minute bearer.
 *
 * The front door (`platform-next/cloudflare/door`, README "Login") signs people in by an emailed link or a six-digit
 * code and sets `__Host-sophia-session` (HttpOnly, so this module never sees it). `POST /auth/token` with that
 * cookie answers `{token, expiresAt}`: an HS256 JWT (`iss sophia-edge`, `aud sophia-api`, `sub`, `sid`, `exp`) good
 * for ten minutes. This module keeps that bearer in memory only (nothing in localStorage), refreshes it a minute
 * before it expires, and presents the `AuthProvider` shape every transport already reads per request.
 *
 * The routes are on the page's own origin (the web host); the API host never sees the cookie. `base` is empty for
 * that. Local mode, the self-host and the Sirin/Cognito deployment never construct this class.
 */

import type { AuthProfile, AuthProvider } from '@shrubbery/nucleus/contract'

export interface SessionSnapshot {
  readonly status: 'restoring' | 'anonymous' | 'authenticated'
  readonly userId: string
  /** The signed-in email, when known (the address typed here, else `GET /me/profile`). */
  readonly identity: string
}

export interface SessionAuthOptions {
  /** Origin of the web host's `/auth/*` routes. Default '' (this page's origin). */
  readonly base?: string
  /** Where `GET /me/profile` lives, to learn the account's email after a restore. Absent: not asked. */
  readonly apiBase?: string
  readonly fetch?: typeof fetch
  readonly now?: () => number
  /** Refresh this long before `expiresAt`. Default 60 s (edge.md 4.4). */
  readonly refreshSkewMs?: number
  readonly document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>
}

export interface SessionAutoRefreshOptions {
  readonly retryMs?: number
  readonly onError?: (error: unknown) => void
  readonly setTimer?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  readonly clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

/** A refusal or failure in words a person can read. `code` is the door's own (`invalid_code`, `bad_request`, ...). */
export class SessionAuthError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0) {
    super(message)
    this.name = 'SessionAuthError'
  }
}

const TIMEOUT_MS = 15_000

const MESSAGES: Readonly<Record<string, string>> = {
  bad_request: 'Enter a valid email address.',
  invalid_code: 'That code is wrong or has expired. Check it, or ask for a new one.',
  forbidden: 'The sign-in page could not confirm where this request came from. Reload the page and try again.',
  not_configured: 'Sign-in is not available right now. Try again in a little while.',
  unsupported_media_type: 'Sign-in could not read this request. Reload the page and try again.',
}

interface Claims {
  readonly sub?: unknown
  readonly sid?: unknown
  readonly exp?: unknown
}

function decodeClaims(token: string): Claims {
  const body = token.split('.')[1]
  if (!body) return {}
  try {
    const normalized = body.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0)))) as Claims
  } catch {
    return {}
  }
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

interface DoorBearer {
  readonly token: string
  readonly expiresAt: number
  readonly sid: string
  readonly starterEnabled: boolean
}

export class SessionAuth implements AuthProvider {
  private readonly fetchImpl: typeof fetch
  private readonly base: string
  private readonly apiBase: string
  private readonly now: () => number
  private readonly refreshSkewMs: number
  private readonly doc: SessionAuthOptions['document'] | undefined
  private readonly listeners = new Set<() => void>()
  private readonly restorePromise: Promise<void>
  private bearer: DoorBearer | null = null
  private snapshotValue: SessionSnapshot = { status: 'restoring', userId: '', identity: '' }
  private typedEmail = ''
  private inFlight: Promise<void> | null = null

  constructor(options: SessionAuthOptions = {}) {
    const f = options.fetch ?? globalThis.fetch
    if (typeof f !== 'function') throw new Error('SessionAuth requires fetch')
    this.fetchImpl = f.bind(globalThis) as typeof fetch
    this.base = (options.base ?? '').replace(/\/+$/, '')
    this.apiBase = (options.apiBase ?? '').replace(/\/+$/, '')
    this.now = options.now ?? Date.now
    this.refreshSkewMs = options.refreshSkewMs ?? 60_000
    this.doc = options.document ?? (typeof document === 'undefined' ? undefined : document)
    this.restorePromise = this.restore()
  }

  // ── AuthProvider ──

  /** The current bearer; undefined while signed out. Read afresh per request by every transport. */
  token(): string | undefined {
    return this.bearer?.token
  }

  /** Negative capability only. Older doors still get the ordinary request. */
  get starterEnabled(): boolean {
    return this.bearer?.starterEnabled !== false
  }

  accessToken(): string | undefined {
    return this.token()
  }

  userId(): string {
    return this.snapshotValue.userId
  }

  profile(): AuthProfile | null {
    if (!this.isAuthenticated()) return null
    return {
      userId: this.snapshotValue.userId,
      username: '',
      name: '',
      email: this.snapshotValue.identity,
      emailVerified: this.snapshotValue.identity ? true : null,
    }
  }

  isAuthenticated(): boolean {
    return this.snapshotValue.status === 'authenticated' && this.bearer !== null
  }

  whenReady(): Promise<void> {
    return this.restorePromise
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  // ── what the shell adds ──

  snapshot(): SessionSnapshot {
    return this.snapshotValue
  }

  /**
   * Names the session (the `sid` claim), which does not change when the bearer is renewed. Work that
   * must be dropped when the person signs out or changes, but not every ten minutes, compares this and the
   * user id and not the token.
   */
  epoch(): string {
    return this.bearer?.sid ?? ''
  }

  /** `POST /auth/email`: always the same answer; the person is told to look at their mail. */
  async requestLink(email: string): Promise<void> {
    await this.whenReady()
    const address = email.trim()
    await this.post('/auth/email', { email: address })
    this.typedEmail = address.toLowerCase()
  }

  /** `POST /auth/code`: the six digits, typed in the tab that asked. Opens the session. */
  async verifyCode(email: string, code: string): Promise<{ readonly newAccount: boolean }> {
    await this.whenReady()
    const address = email.trim()
    const body = await this.post('/auth/code', { email: address, code: code.replace(/\s/g, '') })
    this.typedEmail = address.toLowerCase()
    await this.refresh()
    return { newAccount: body.newAccount === true }
  }

  /** `POST /auth/token`: the cookie in, a fresh ten-minute bearer out. A 401 means the session is gone. */
  refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight
    const run = this.exchange().finally(() => { this.inFlight = null })
    this.inFlight = run
    return run
  }

  /** `POST /auth/logout`, then forget the bearer whatever the answer was. */
  async signOut(): Promise<void> {
    await this.whenReady()
    try {
      await this.fetchWithTimeout('/auth/logout', { method: 'POST', credentials: 'include' })
    } catch {
      // The cookie may still be live; the next load asks again. The page must not stay signed in meanwhile.
    }
    this.clear()
  }

  /**
   * Keep the bearer live: refresh at `expiresAt - skew`, retry after `retryMs` when the network fails, and
   * refresh at once when a hidden tab becomes visible with a bearer near or past its end (timers in a hidden tab
   * are throttled). Returns the teardown.
   */
  startAutoRefresh(options: SessionAutoRefreshOptions = {}): () => void {
    const retryMs = Math.max(1_000, options.retryMs ?? 30_000)
    const setTimer = options.setTimer ?? ((callback, delay) => globalThis.setTimeout(callback, delay))
    const clearTimer = options.clearTimer ?? (timer => globalThis.clearTimeout(timer))
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false

    const cancel = (): void => {
      if (timer !== null) clearTimer(timer)
      timer = null
    }
    const schedule = (delayMs: number): void => {
      cancel()
      if (stopped) return
      timer = setTimer(() => { timer = null; void tick() }, Math.max(0, delayMs))
      ;(timer as unknown as { unref?: () => void }).unref?.()
    }
    const arm = (): void => {
      const bearer = this.bearer
      cancel()
      if (stopped || !bearer) return
      schedule(bearer.expiresAt - this.now() - this.refreshSkewMs)
    }
    const tick = async (): Promise<void> => {
      if (stopped || !this.bearer) return
      try {
        await this.refresh()
      } catch (error) {
        if (stopped) return
        options.onError?.(error)
        const current = this.bearer
        // A 401 has already cleared the session. Anything else is the network: try again while the old bearer lasts.
        if (current) schedule(Math.min(retryMs, Math.max(1_000, current.expiresAt - this.now())))
      }
    }
    const onVisible = (): void => {
      if (stopped || this.doc?.visibilityState === 'hidden' || !this.bearer) return
      if (this.bearer.expiresAt - this.now() <= this.refreshSkewMs) void tick()
    }

    const unsubscribe = this.onChange(arm)
    this.doc?.addEventListener('visibilitychange', onVisible)
    void this.whenReady().then(arm)
    return () => {
      if (stopped) return
      stopped = true
      cancel()
      unsubscribe()
      this.doc?.removeEventListener('visibilitychange', onVisible)
    }
  }

  // ── internals ──

  private async restore(): Promise<void> {
    try {
      await this.exchange()
    } catch {
      // Anonymous: 401, or the door unreachable. The sign-in page is the answer to both.
      if (this.snapshotValue.status === 'restoring') this.setSnapshot({ status: 'anonymous', userId: '', identity: '' }, null)
    }
  }

  private async exchange(): Promise<void> {
    const response = await this.fetchWithTimeout('/auth/token', { method: 'POST', credentials: 'include' })
    if (response.status === 401) {
      this.clear()
      throw new SessionAuthError('unauthorized', 'You are signed out.', 401)
    }
    if (!response.ok) throw new SessionAuthError(`http_${response.status}`, `Sign-in answered HTTP ${response.status}.`, response.status)
    const body = await response.json().catch(() => null) as { token?: unknown; expiresAt?: unknown; email?: unknown; starterEnabled?: unknown } | null
    const token = str(body?.token)
    const claims = decodeClaims(token)
    const sub = str(claims.sub)
    if (!token || !sub || typeof body?.expiresAt !== 'number') {
      throw new SessionAuthError('invalid_token', 'The sign-in answer was not a token.', response.status)
    }
    const previous = this.snapshotValue
    // The door's token answer names the account's own address (`cloudflare/door/src/login/handlers.mjs` issueToken); its
    // `/me/profile` is the public profile and has none.
    const identity = str(body?.email) || (previous.userId === sub && previous.identity ? previous.identity : this.typedEmail)
    this.setSnapshot({ status: 'authenticated', userId: sub, identity }, {
      token, expiresAt: body.expiresAt, sid: str(claims.sid), starterEnabled: body.starterEnabled !== false,
    })
    if (!identity && this.apiBase) void this.learnEmail(sub)
  }

  /** The account's email, for the Home greeting. Best effort: nothing breaks without it. */
  private async learnEmail(sub: string): Promise<void> {
    const token = this.bearer?.token
    if (!token) return
    try {
      const response = await this.fetchImpl(`${this.apiBase}/me/profile`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, credentials: 'omit', cache: 'no-store',
      })
      if (!response.ok) return
      const row = await response.json() as Record<string, unknown>
      const email = str(row.email) || str((row.profile as Record<string, unknown> | undefined)?.email)
      if (email && this.snapshotValue.userId === sub) {
        this.snapshotValue = { ...this.snapshotValue, identity: email }
        // Not a token change: listeners that only care about identity read the snapshot on their next render.
      }
    } catch { /* identity stays blank */ }
  }

  private async post(path: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    let response: Response
    try {
      response = await this.fetchWithTimeout(path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new SessionAuthError('timeout', 'The request timed out. Check your connection and try again.')
      }
      throw new SessionAuthError('network', 'Sophia could not be reached. Check your connection and try again.')
    }
    const body = await response.json().catch(() => ({})) as Record<string, unknown>
    if (!response.ok) {
      const code = str(body.code) || `http_${response.status}`
      throw new SessionAuthError(code, MESSAGES[code] ?? (response.status === 429
        ? 'Too many attempts. Please wait a little and try again.'
        : (str(body.error) || `Sign-in answered HTTP ${response.status}.`)), response.status)
    }
    return body
  }

  private async fetchWithTimeout(path: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      return await this.fetchImpl(`${this.base}${path}`, { ...init, cache: 'no-store', signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  private clear(): void {
    this.setSnapshot({ status: 'anonymous', userId: '', identity: '' }, null)
  }

  private setSnapshot(snapshot: SessionSnapshot, bearer: DoorBearer | null): void {
    this.snapshotValue = snapshot
    this.bearer = bearer
    for (const listener of [...this.listeners]) listener()
  }
}

export function createSessionAuth(options: SessionAuthOptions = {}): SessionAuth {
  return new SessionAuth(options)
}
