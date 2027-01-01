/** A page's way to ask the person's own gardend for something: a request on this origin, and a control-plane tool. */
import { t } from '@shrubbery/nucleus'

export type Json = Record<string, unknown>
export const record = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {})
export const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

export interface SelfHostAccess {
  readonly origin: string
  /** The key this browser holds; none under Cloudflare Access, whose cookie travels by itself. */
  readonly token?: string
}

/** The engine said no. `code` is its reason where it gave one. */
export class ControlRefused extends Error {
  constructor(readonly code: string | number | null, message: string) {
    super(message)
    this.name = 'ControlRefused'
  }
}

/** The refusal says that this engine was built without the tool, not that this person may not use it. */
export const notHere = (error: unknown): boolean => error instanceof ControlRefused && (error.code === -32601 || error.code === 404)

export class SelfHostControl {
  private readonly fetchImpl: typeof fetch

  constructor(private readonly access: SelfHostAccess, fetchImpl: typeof fetch = globalThis.fetch) {
    this.fetchImpl = fetchImpl.bind(globalThis) as typeof fetch
  }

  async tool(name: string, args: Json, timeout: number, signal?: AbortSignal): Promise<Json> {
    const response = await this.request('/control/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } }),
      signal,
    }, timeout)
    const body = record(await response.json().catch(() => null))
    const error = record(body.error)
    if (Object.keys(error).length || !response.ok) {
      throw new ControlRefused(
        text(record(error.data).reason) || (typeof error.code === 'number' ? error.code : response.status),
        text(error.message) || text(body.error) || t('Sophia did not answer (HTTP {status}).', { status: response.status }),
      )
    }
    const result = record(body.result)
    if (result.structuredContent) return record(result.structuredContent)
    const said = text(record((Array.isArray(result.content) ? result.content : [])[0]).text)
    if (result.isError) throw new ControlRefused(null, said)
    try { return record(JSON.parse(said)) } catch { return {} }
  }

  request(path: string, init: RequestInit, timeout: number): Promise<Response> {
    const ends = AbortSignal.timeout(timeout)
    return this.fetchImpl(`${this.access.origin}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers, ...(this.access.token ? { Authorization: `Bearer ${this.access.token}` } : {}) },
      cache: 'no-store',
      credentials: 'same-origin',
      signal: init.signal ? AbortSignal.any([init.signal, ends]) : ends,
    })
  }
}
