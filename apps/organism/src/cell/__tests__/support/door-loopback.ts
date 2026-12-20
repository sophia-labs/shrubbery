/**
 * A real HTTP and WebSocket server that speaks the cloud-4 front door's sign-in and socket contract, so the SPA's
 * real `SessionAuth`, sign-in page and `GatewayCrdtBackend` can be driven end to end without a fetch double.
 *
 * The contract is read from `platform-next/cloudflare/door` (`src/login/handlers.mjs`, README "Login"):
 *   POST /auth/email {email}            -> 202 always; one mail (a link token and a six-digit code) when eligible
 *   POST /auth/code {email, code}       -> 200 {ok, newAccount} + Set-Cookie, or 400 {error, code: 'invalid_code'}
 *   POST /auth/token                    -> cookie in; 200 {token, expiresAt(ms), email} or 401 {code: 'unauthorized'} + clearing cookie
 *   POST /auth/logout                   -> 204, the session revoked, the cookie cleared
 *   GET  /me/profile                    -> the public profile {sub, handle, displayName, blurb, visibility, version, ...}: no address
 *                                          (`src/control/account.mjs` profileView; the address comes with the token)
 * Cookie-authenticated routes need `Origin` equal to this server, or `Sec-Fetch-Site: same-origin`, else 403.
 *
 * WebSockets accept `bearer.<token>` as a subprotocol and echo it (a browser rejects a 101 that does not), refuse a
 * token this server did not mint with 401, and can be told to close the next socket with a code (4408, 4503).
 *
 * Node's fetch has no cookie jar, and a browser does. {@link cookieJarFetch} is that jar and the same-origin headers
 * a browser adds: a stand-in for the browser, not for the server under test.
 *
 * For a real browser, `start({ tls })` serves HTTPS and WSS, as the door does: a browser keeps the `Secure`,
 * `__Host-` session cookie only from a secure origin (WebKit refuses it on plain-http loopback). `pages` are HTML
 * documents this server answers on its own origin, as the door serves the app on the host it signs in on.
 */

import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'

export interface SentMail {
  readonly email: string
  readonly code: string
  readonly token: string
}

export interface DoorSocket {
  readonly url: string
  readonly protocols: readonly string[]
  readonly socket: WebSocket
  closeCode?: number
}

const b64url = (value: unknown): string => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')

export class DoorLoopback {
  base = ''
  readonly mails: SentMail[] = []
  readonly calls: { readonly method: string; readonly path: string }[] = []
  readonly sockets: DoorSocket[] = []
  /** How long a bearer lives. Tests shorten it to watch a refresh. */
  tokenTtlMs = 10 * 60_000
  /** Accounts that may sign in (a made-up address; `example.invalid`). Others are made on first proof when `signups`. */
  signups = true
  starterEnabled?: boolean
  email = 'person@example.invalid'
  /** Close the next socket(s) with this code right after the upgrade, then clear. */
  closeNextWith: number[] = []
  /** What `/auth/token` has issued, newest last. */
  readonly issued: string[] = []
  /** HTML documents answered on this server's own origin by path (`GET`), for a real browser's page. */
  readonly pages = new Map<string, string>()
  private readonly sessions = new Map<string, { sub: string; sid: string; revoked: boolean }>()
  private readonly live = new Set<string>()
  private server: Server | undefined
  private wss: WebSocketServer | undefined

  /** `tls`: serve HTTPS and WSS with this key and certificate (PEM), for a real browser; plain HTTP without. */
  async start(options: { readonly tls?: { readonly key: string; readonly cert: string } } = {}): Promise<void> {
    const handler = (request: IncomingMessage, response: ServerResponse): void => { void this.handle(request, response) }
    const server: Server = options.tls ? createTlsServer({ key: options.tls.key, cert: options.tls.cert }, handler) : createServer(handler)
    const wss = new WebSocketServer({
      noServer: true,
      handleProtocols: protocols => {
        for (const p of protocols) if (p.startsWith('bearer.')) return p
        return false
      },
    })
    server.on('upgrade', (request, socket, head) => {
      const offered = String(request.headers['sec-websocket-protocol'] ?? '').split(',').map(p => p.trim()).filter(Boolean)
      const bearer = offered.find(p => p.startsWith('bearer.'))?.slice('bearer.'.length)
      const url = new URL(request.url ?? '/', this.base)
      const token = bearer ?? url.searchParams.get('token') ?? ''
      if (!this.live.has(token)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n')
        socket.destroy()
        return
      }
      wss.handleUpgrade(request, socket, head, ws => {
        const record: DoorSocket = { url: request.url ?? '', protocols: offered, socket: ws }
        this.sockets.push(record)
        ws.on('close', code => { record.closeCode = code })
        const closeWith = this.closeNextWith.shift()
        if (closeWith !== undefined) ws.close(closeWith, 'scripted')
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    this.server = server
    this.wss = wss
    this.base = `${options.tls ? 'https' : 'http'}://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  async stop(): Promise<void> {
    for (const entry of this.sockets) entry.socket.terminate()
    this.wss?.close()
    this.server?.closeAllConnections()
    await new Promise<void>(resolve => this.server?.close(() => resolve()))
  }

  /** The newest mail's code, as the person would read it. */
  lastMail(): SentMail {
    const mail = this.mails.at(-1)
    if (!mail) throw new Error('no mail was sent')
    return mail
  }

  /** Revoke every session (the person signed out elsewhere). */
  revokeAll(): void {
    for (const session of this.sessions.values()) session.revoked = true
  }

  /** Sockets that are open now. */
  openSockets(): DoorSocket[] {
    return this.sockets.filter(entry => entry.socket.readyState === entry.socket.OPEN)
  }

  private mintToken(session: { sub: string; sid: string }): { token: string; expiresAt: number } {
    const nowSeconds = Math.floor(Date.now() / 1000)
    const expiresAt = (nowSeconds * 1000) + this.tokenTtlMs
    const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
      iss: 'sophia-edge', aud: 'sophia-api', sub: session.sub, sid: session.sid, iat: nowSeconds, exp: Math.floor(expiresAt / 1000),
    })}.${randomBytes(6).toString('base64url')}`
    this.live.add(token)
    this.issued.push(token)
    return { token, expiresAt }
  }

  private json(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    response.writeHead(status, { 'content-type': 'application/json', ...headers })
    response.end(JSON.stringify(body))
  }

  private cookieOf(request: IncomingMessage): string | null {
    for (const part of String(request.headers.cookie ?? '').split(';')) {
      const [name, ...rest] = part.trim().split('=')
      if (name === '__Host-sophia-session') return rest.join('=')
    }
    return null
  }

  private originOk(request: IncomingMessage): boolean {
    const origin = request.headers.origin
    if (typeof origin === 'string') return origin === this.base
    const site = request.headers['sec-fetch-site']
    return typeof site === 'string' && site === 'same-origin'
  }

  private async readJson(request: IncomingMessage): Promise<Record<string, unknown> | null> {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
      return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null
    } catch {
      return null
    }
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', this.base)
    this.calls.push({ method: request.method ?? 'GET', path: url.pathname })
    const clearCookie = '__Host-sophia-session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'

    if (request.method === 'POST' && url.pathname === '/auth/email') {
      if (!String(request.headers['content-type'] ?? '').startsWith('application/json')) return this.json(response, 415, { error: 'content-type must be application/json', code: 'unsupported_media_type' })
      const body = await this.readJson(request)
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.json(response, 400, { error: 'a valid email address is required', code: 'bad_request' })
      if (this.signups || email === this.email) {
        const code = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000))
        this.mails.push({ email, code, token: randomBytes(16).toString('base64url') })
      }
      return this.json(response, 202, { ok: true, message: 'If that address can sign in, a message with a link and a code is on its way.' })
    }

    if (request.method === 'POST' && url.pathname === '/auth/code') {
      const body = await this.readJson(request)
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
      const code = typeof body?.code === 'string' ? body.code : ''
      const mail = [...this.mails].reverse().find(m => m.email === email)
      if (!mail || mail.code !== code) return this.json(response, 400, { error: 'that code is wrong or has expired', code: 'invalid_code' })
      this.mails.splice(this.mails.indexOf(mail), 1)
      const sid = randomBytes(32).toString('base64url')
      const hash = createHash('sha256').update(sid).digest('base64url')
      this.sessions.set(sid, { sub: '33333333-3333-4333-8333-333333333333', sid: hash, revoked: false })
      this.email = email
      return this.json(response, 200, { ok: true, newAccount: false }, { 'set-cookie': `__Host-sophia-session=${sid}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000` })
    }

    if (request.method === 'POST' && url.pathname === '/auth/token') {
      if (!this.originOk(request)) return this.json(response, 403, { error: 'forbidden: cross-origin request', code: 'forbidden' })
      const sid = this.cookieOf(request)
      const session = sid ? this.sessions.get(sid) : undefined
      if (!session || session.revoked) return this.json(response, 401, { error: 'unauthorized: not signed in', code: 'unauthorized' }, { 'set-cookie': clearCookie })
      return this.json(response, 200, { ...this.mintToken(session), starterEnabled: this.starterEnabled, email: this.email })
    }

    if (request.method === 'POST' && url.pathname === '/auth/logout') {
      if (!this.originOk(request)) return this.json(response, 403, { error: 'forbidden: cross-origin request', code: 'forbidden' })
      const sid = this.cookieOf(request)
      const session = sid ? this.sessions.get(sid) : undefined
      if (session) session.revoked = true
      response.writeHead(204, { 'set-cookie': clearCookie })
      response.end()
      return
    }

    const page = request.method === 'GET' ? this.pages.get(url.pathname) : undefined
    if (page !== undefined) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end(page)
      return
    }

    if (request.method === 'GET' && url.pathname === '/me/profile') {
      const token = String(request.headers.authorization ?? '').replace(/^Bearer /, '')
      if (!this.live.has(token)) return this.json(response, 401, { error: 'unauthorized', code: 'unauthorized' })
      return this.json(response, 200, { sub: 'made-up-sub', handle: null, displayName: '', blurb: '', visibility: 'private', version: 0, updatedAt: null, migrationState: null })
    }

    this.json(response, 404, { error: 'not found: route', code: 'not_found' })
  }
}

/**
 * What a browser does for a same-origin page: keep cookies by name, send them back, add `Sec-Fetch-Site: same-origin`.
 * `credentials: 'omit'` sends none, as a browser would.
 */
export function cookieJarFetch(): typeof fetch & { readonly cookies: Map<string, string> } {
  const cookies = new Map<string, string>()
  const jar = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers)
    headers.set('sec-fetch-site', 'same-origin')
    if (init.credentials !== 'omit' && cookies.size > 0) headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await fetch(input, { ...init, headers })
    for (const line of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';')
      const at = pair.indexOf('=')
      const name = pair.slice(0, at).trim()
      const value = pair.slice(at + 1).trim()
      const gone = attributes.some(a => /^\s*max-age=0\s*$/i.test(a)) || value === ''
      if (gone) cookies.delete(name)
      else cookies.set(name, value)
    }
    return response
  }
  return Object.assign(jar, { cookies }) as typeof fetch & { readonly cookies: Map<string, string> }
}
