/**
 * self-host-session.ts: how a page served by a person's own gardend finds it and
 * signs in (self-host.ts says why it works this way). Apart from self-host.ts,
 * which goes on to open a workspace and so loads the shell's whole contract.
 */
import type { LoopbackTransport } from './loopback-mcp.js'
import type { PublicVisitorFolder } from './visitor-mode.js'

export const SELF_HOST_DESCRIPTOR_PATH = '/self-host.json'
export const SELF_HOST_KEY_STORAGE_KEY = 'sophia.self-host.key'
export const CLOUDFLARE_ACCESS_LOGOUT_PATH = '/cdn-cgi/access/logout'
const DESCRIPTOR_KIND = 'gardend-self-host'

export type SelfHostAuthMode = 'cloudflare-access' | 'key'

/** What gardend says of one local service it knows (`/self-host.json` `services`). */
export interface SelfHostServiceState {
  /** gardend has a manifest for it. */
  readonly configured: boolean
  /** `unconfigured`, `stopped`, `starting`, `running`, `restarting`, `error` or `unavailable`. */
  readonly state: string
  /** Whether gardend starts it when it boots. Absent from an older gardend, and for a service that is not configured. */
  readonly enabled?: boolean
  /** With `unavailable`: what this computer lacks, in gardend's words (such as Node.js for chat). */
  readonly reason?: string
}

/**
 * A public Sophia (gardend public mode): the workspaces anyone may read, how a person signs in with a Sophia
 * account, and the folder signed-in visitors write in.
 */
export interface SelfHostPublic {
  readonly graphs: readonly string[]
  readonly accounts: {
    readonly domain: string | null
    readonly clientId: string | null
    readonly callbackUrl: string | null
    /** Where the site's sign-in keeps the tokens in this browser (session or local storage). */
    readonly tokenStorageKey: string | null
  } | null
  readonly visitorFolders: readonly PublicVisitorFolder[]
}

/** `GET /self-host.json` (gardend serves it, public, no auth). */
export interface SelfHostDescriptor {
  readonly kind: typeof DESCRIPTOR_KIND
  readonly version: string
  readonly auth: SelfHostAuthMode
  /** Filled when a valid Access JWT came with the request. */
  readonly user: { readonly email: string } | null
  /** The local services gardend knows of, by id (empty from a gardend older than its supervision). */
  readonly services: Readonly<Record<string, SelfHostServiceState>>
  /** Present when this gardend is a public Sophia (anyone reads; a signed-in visitor may write in one folder). */
  readonly public?: SelfHostPublic | null
}

function parsePublic(value: unknown): SelfHostPublic | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const text = (source: Record<string, unknown> | null | undefined, key: string): string | null => {
    const raw = source?.[key]
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null
  }
  const graphs = Array.isArray(record.graphs)
    ? record.graphs.filter((graph): graph is string => typeof graph === 'string' && graph.trim() !== '')
    : []
  const rawAccounts = record.accounts && typeof record.accounts === 'object' && !Array.isArray(record.accounts)
    ? record.accounts as Record<string, unknown>
    : null
  const visitorFolders: PublicVisitorFolder[] = Array.isArray(record.visitorFolders)
    ? record.visitorFolders.flatMap(raw => {
        if (!raw || typeof raw !== 'object') return []
        const entry = raw as Record<string, unknown>
        const graphId = text(entry, 'graphId')
        const folderId = text(entry, 'folderId')
        return graphId && folderId ? [{ graphId, folderId, open: entry.open !== false }] : []
      })
    : []
  return {
    graphs,
    accounts: rawAccounts
      ? {
          domain: text(rawAccounts, 'domain'),
          clientId: text(rawAccounts, 'clientId'),
          callbackUrl: text(rawAccounts, 'callbackUrl'),
          tokenStorageKey: text(rawAccounts, 'tokenStorageKey'),
        }
      : null,
    visitorFolders,
  }
}

/** The page is on this computer's loopback, where no Cloudflare edge can add an Access pass. */
export function isLoopbackOrigin(origin: string): boolean {
  let hostname: string
  try {
    hostname = new URL(origin).hostname
  } catch {
    return false
  }
  return hostname === '127.0.0.1' || hostname === 'localhost'
}

/**
 * How this page signs in: gardend's mode, except on a loopback origin, where the key is the only
 * credential that can reach gardend (Access attaches its pass at the Cloudflare edge, not here).
 */
export function selfHostSignIn(descriptor: Pick<SelfHostDescriptor, 'auth'>, origin: string): SelfHostAuthMode {
  return descriptor.auth === 'cloudflare-access' && isLoopbackOrigin(origin) ? 'key' : descriptor.auth
}

/** The self-host build flag, read the same way as `VITE_SHRUBBERY_FLOW_APP`. */
export function selfHostBuild(env: Readonly<Record<string, unknown>> | undefined): boolean {
  const value = env?.VITE_SHRUBBERY_SELF_HOST
  return typeof value === 'string' && value.trim() === '1'
}

export function parseSelfHostDescriptor(value: unknown): SelfHostDescriptor {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${SELF_HOST_DESCRIPTOR_PATH} is not a JSON object`)
  }
  const record = value as Record<string, unknown>
  if (record.kind !== DESCRIPTOR_KIND) {
    throw new Error(`${SELF_HOST_DESCRIPTOR_PATH} is not a gardend self-host descriptor (kind ${JSON.stringify(record.kind)})`)
  }
  if (record.auth !== 'cloudflare-access' && record.auth !== 'key') {
    throw new Error(`${SELF_HOST_DESCRIPTOR_PATH} names an unknown auth mode ${JSON.stringify(record.auth)}`)
  }
  const rawUser = record.user
  const email = rawUser && typeof rawUser === 'object' && !Array.isArray(rawUser)
    ? (rawUser as Record<string, unknown>).email
    : undefined
  const services: Record<string, SelfHostServiceState> = {}
  const rawServices = record.services
  if (rawServices && typeof rawServices === 'object' && !Array.isArray(rawServices)) {
    for (const [id, raw] of Object.entries(rawServices as Record<string, unknown>)) {
      if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue
      const service = raw as Record<string, unknown>
      services[id] = {
        configured: service.configured === true,
        state: typeof service.state === 'string' ? service.state : '',
        ...(typeof service.enabled === 'boolean' ? { enabled: service.enabled } : {}),
        ...(typeof service.reason === 'string' && service.reason.trim() ? { reason: service.reason.trim() } : {}),
      }
    }
  }
  return {
    kind: DESCRIPTOR_KIND,
    version: typeof record.version === 'string' ? record.version : '',
    auth: record.auth,
    user: typeof email === 'string' && email.trim() ? { email: email.trim() } : null,
    services,
    ...(parsePublic(record.public) ? { public: parsePublic(record.public) } : {}),
  }
}

export async function readSelfHostDescriptor(
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<SelfHostDescriptor> {
  const response = await fetchImpl(SELF_HOST_DESCRIPTOR_PATH, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new Error(`${SELF_HOST_DESCRIPTOR_PATH} answered HTTP ${response.status}. Is this page served by gardend?`)
  }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error(`${SELF_HOST_DESCRIPTOR_PATH} did not answer JSON. Is this page served by gardend?`)
  }
  return parseSelfHostDescriptor(body)
}

export type KeyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** The `key` part of a fragment such as `#key=abc` or `#key=abc&evidence=x`; the token is taken verbatim. */
export function keyFromFragment(hash: string): { readonly key: string | null; readonly rest: string } {
  const parts = hash.replace(/^#/, '').split('&').filter(Boolean)
  let key: string | null = null
  const rest: string[] = []
  for (const part of parts) {
    if (part.startsWith('key=')) {
      let value = part.slice(4)
      try { value = decodeURIComponent(value) } catch { /* keep it as typed */ }
      key = value.trim() || null
    } else {
      rest.push(part)
    }
  }
  return { key, rest: rest.join('&') }
}

/** Pull a key out of whatever the person pasted: the whole open-URL, a `#key=…` fragment, or the bare key. */
export function keyFromPastedText(text: string): string | null {
  const value = text.trim()
  if (!value) return null
  const hashAt = value.indexOf('#')
  if (hashAt >= 0) return keyFromFragment(value.slice(hashAt)).key
  if (value.startsWith('key=')) return keyFromFragment(value).key
  // A bare key is one token-shaped word; an address without a fragment is not a key.
  return /^[A-Za-z0-9._~+=-]+$/.test(value) ? value : null
}

/**
 * Take `#key=<token>` from the address on first load: store it, strip it from the address (other
 * fragment parts stay), and return the key in effect, the URL's first, else the one already stored.
 */
export function claimSelfHostKey(
  url: URL,
  storage: KeyStorage | null,
  replaceUrl: (url: string) => void,
): string | null {
  const { key, rest } = keyFromFragment(url.hash)
  if (/(^#|&)key=/.test(url.hash)) {
    replaceUrl(`${url.pathname}${url.search}${rest ? `#${rest}` : ''}`)
  }
  if (key) {
    try { storage?.setItem(SELF_HOST_KEY_STORAGE_KEY, key) } catch { /* the key still works for this load */ }
    return key
  }
  try { return storage?.getItem(SELF_HOST_KEY_STORAGE_KEY)?.trim() || null } catch { return null }
}

export function forgetSelfHostKey(storage: KeyStorage | null): void {
  try { storage?.removeItem(SELF_HOST_KEY_STORAGE_KEY) } catch { /* nothing stored */ }
}

/** The same-origin transport: gardend's API at the root, absolute so every REST base is non-empty. */
export function selfHostTransport(origin: string, token: string | undefined): LoopbackTransport {
  const root = origin.replace(/\/+$/, '')
  return {
    mcpUrl: `${root}/mcp`,
    healthUrl: `${root}/health`,
    ...(token ? { token } : {}),
    transport: 'fetch',
  }
}
