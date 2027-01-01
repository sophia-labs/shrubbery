/**
 * Whether this page can read a Zotero library, and if not, why, in words and with the one thing to do.
 *
 * The way there is: this page, the engine, the engine's Zotero service, the Zotero app, its library. Each can be
 * missing, and each is a different thing to do for the person, so each has its own state here.
 */
import type { CitationNotice } from '@shrubbery/runtime'
import type { MessageKey, ShrubberyContract } from '@shrubbery/nucleus'
import { cellAuthHeaders } from './cell-auth-headers.js'

export type ZoteroState =
  | 'ready' | 'empty'
  /** The Zotero app, as the service on its computer finds it. */
  | 'not-installed' | 'not-running' | 'api-off' | 'too-old' | 'too-slow' | 'error' | 'open-failed' | 'needs-mac'
  /** The service, as the engine has it. */
  | 'service-missing' | 'service-stopped' | 'service-starting' | 'service-failed'
  | 'owner-only' | 'unreachable' | 'hosted'
  /** The library can be read and this item is not in it. */
  | 'not-found'

export interface ZoteroConnection {
  readonly state: ZoteroState
  readonly version?: string
  /** How many sources the library has. */
  readonly total?: number
}

type ZoteroContract = Pick<ShrubberyContract, 'auth' | 'runtime'>
export type ZoteroAction = 'check' | 'launch' | 'start'

interface Words {
  readonly title: MessageKey
  readonly description: MessageKey
  readonly action?: readonly [id: ZoteroAction, label: MessageKey]
}

const CHECK = ['check', 'Check again'] as const

const WORDS: Readonly<Record<Exclude<ZoteroState, 'ready'>, Words>> = {
  empty: {
    title: 'Your Zotero library is empty',
    description: 'Add a source in Zotero, then check again.',
    action: CHECK,
  },
  'not-installed': {
    title: 'Zotero is not on this Mac',
    description: 'Sophia looked in the Applications folder. Install Zotero from zotero.org, then check again.',
    action: CHECK,
  },
  'not-running': {
    title: 'Zotero is not open',
    description: 'Sophia reads your library from the Zotero app, and only while it is open.',
    action: ['launch', 'Open Zotero'],
  },
  'api-off': {
    title: 'Zotero does not let Sophia read it yet',
    description: 'In Zotero, open Settings, then Advanced, and turn on “Allow other applications on this computer to communicate with Zotero”.',
    action: CHECK,
  },
  'too-old': {
    title: 'This Zotero is too old',
    description: 'Sophia needs Zotero 7 or newer. Update Zotero, then check again.',
    action: CHECK,
  },
  'too-slow': {
    title: 'Zotero took too long to answer',
    description: 'It may still be loading your library. Wait a moment, then check again.',
    action: CHECK,
  },
  error: {
    title: 'Zotero gave an answer Sophia could not read',
    description: 'Close Zotero, open it again, then check again.',
    action: CHECK,
  },
  'open-failed': {
    title: 'Sophia could not open Zotero',
    description: 'Open Zotero yourself, then check again.',
    action: CHECK,
  },
  'needs-mac': {
    title: 'Sophia can open Zotero only on a Mac',
    description: 'Open Zotero yourself on the computer Sophia runs on, then check again.',
    action: CHECK,
  },
  'service-missing': {
    title: 'This Sophia has no Zotero connection',
    description: 'It was built without one. A newer Sophia.app has it.',
  },
  'service-stopped': {
    title: 'The Zotero connection is turned off',
    description: 'This Sophia has it, and it is not running.',
    action: ['start', 'Turn it on'],
  },
  'service-starting': {
    title: 'The Zotero connection is starting',
    description: 'This takes a few seconds.',
    action: CHECK,
  },
  'service-failed': {
    title: 'The Zotero connection could not start',
    description: 'Try again. If it keeps failing, close Sophia and open it again.',
    action: ['start', 'Try again'],
  },
  'owner-only': {
    title: 'Only the owner can read this Zotero library',
    description: 'It is on the computer this Sophia runs on. What they cited in the graph is here for you to read.',
  },
  unreachable: {
    title: 'Sophia could not check Zotero',
    description: 'Its engine did not answer.',
    action: CHECK,
  },
  hosted: {
    title: 'Zotero is read only by Sophia on your own computer',
    description: 'This Sophia runs on the web and cannot reach the Zotero app. Sources already cited in this graph are still here.',
  },
  'not-found': {
    title: 'This source is not in your Zotero library',
    description: 'It was deleted there, or it was cited from another library.',
    action: CHECK,
  },
}

/** The words for a connection that cannot be used; null for one that can. */
export function zoteroNotice({ state }: ZoteroConnection): CitationNotice | null {
  if (state === 'ready') return null
  const { title, description, action } = WORDS[state]
  return { title, description, ...(action ? { action: { id: action[0], label: action[1] } } : {}) }
}

/** False where no Zotero can be reached from this page, or nobody has looked yet: it then has no buttons or commands for it. */
export function zoteroPossible(connection: ZoteroConnection | null): boolean {
  return connection !== null && !(['hosted', 'service-missing', 'owner-only'] as ZoteroState[]).includes(connection.state)
}

/** A request that failed for a reason the person can do something about. */
export class ZoteroProblem extends Error {
  constructor(readonly connection: ZoteroConnection) {
    super(connection.state === 'ready' ? 'Zotero' : WORDS[connection.state].title)
  }
}

/** Refusals by code: the service's own (`services/zotero/main.mjs`) and the engine's for a service it cannot reach. */
const BY_CODE: Readonly<Record<string, ZoteroState>> = {
  'not-installed': 'not-installed', 'not-running': 'not-running', 'api-off': 'api-off', 'too-old': 'too-old',
  'too-slow': 'too-slow', 'too-large': 'error', error: 'error', 'not-found': 'not-found', 'owner-only': 'owner-only',
  'open-failed': 'open-failed', 'needs-mac': 'needs-mac',
  service_not_installed: 'service-missing', service_not_ready: 'service-starting',
  service_unavailable: 'service-failed', service_transport_failed: 'service-failed',
}

const TIMEOUT_MS = 25_000

async function engine(contract: ZoteroContract, graphId: string, path: string, method: 'GET' | 'POST'): Promise<Response> {
  const base = contract.runtime.graphBaseUrl(graphId).replace(/\/+$/, '')
  try {
    return await fetch(base + path, { method, headers: cellAuthHeaders(contract), cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new ZoteroProblem({ state: 'unreachable' })
  }
}

const isLocal = (contract: ZoteroContract): boolean => contract.runtime.mode() === 'local'

/** One request to the Zotero service of this computer. Never made from a hosted page, where there is none. */
export async function zoteroRequest<T>(contract: ZoteroContract, graphId: string, path: string, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  if (!isLocal(contract)) throw new ZoteroProblem({ state: 'hosted' })
  const response = await engine(contract, graphId, `/services/zotero${path}`, method)
  const body = await response.json().catch(() => null) as unknown
  if (response.ok && body !== null) return body as T
  const code = (body as { code?: unknown } | null)?.code
  throw new ZoteroProblem({
    state: (typeof code === 'string' ? BY_CODE[code] : undefined) ?? (response.status === 403 ? 'owner-only' : 'service-failed'),
  })
}

interface ServiceStatus {
  readonly state?: string
  readonly health?: { readonly ok?: boolean } | null
}

/** How the engine has the service, or `running`. */
async function serviceState(contract: ZoteroContract, graphId: string): Promise<'running' | ZoteroState> {
  const response = await engine(contract, graphId, '/api/services/zotero/status', 'GET')
  if (response.status === 403) return 'owner-only'
  if (!response.ok) return response.status === 404 ? 'service-missing' : 'unreachable'
  const { state, health } = await response.json().catch(() => ({})) as ServiceStatus
  switch (state) {
    case 'running': return health && health.ok === false ? 'service-starting' : 'running'
    case 'restarting': return 'service-starting'
    case 'stopped': return 'service-stopped'
    case 'unconfigured': return 'service-missing'
    default: return 'service-failed'
  }
}

/** Ask once how things are. Never throws. */
export async function checkZotero(contract: ZoteroContract, graphId: string): Promise<ZoteroConnection> {
  if (!isLocal(contract)) return { state: 'hosted' }
  try {
    const service = await serviceState(contract, graphId)
    if (service !== 'running') return { state: service }
    const found = await zoteroRequest<{ state?: string; version?: string; total?: number }>(contract, graphId, '/status')
    const state = found.state === 'ready' || found.state === 'empty' ? found.state : BY_CODE[found.state ?? ''] ?? 'error'
    return {
      state,
      ...(typeof found.version === 'string' ? { version: found.version } : {}),
      ...(typeof found.total === 'number' ? { total: found.total } : {}),
    }
  } catch (error) {
    return error instanceof ZoteroProblem ? error.connection : { state: 'unreachable' }
  }
}

const WAIT_MS = 30_000

/** Do what a notice's button says, and answer when it has come to something: the app is open, the service is up. */
export async function actOnZotero(contract: ZoteroContract, graphId: string, action: string): Promise<ZoteroConnection> {
  let passing: readonly ZoteroState[] = []
  try {
    if (action === 'launch') {
      await zoteroRequest(contract, graphId, '/launch', 'POST')
      // It answers before its library is loaded, or not at all while it starts.
      passing = ['not-running', 'too-slow', 'error']
    } else if (action === 'start') {
      const response = await engine(contract, graphId, '/api/services/zotero/start', 'POST')
      if (!response.ok) return { state: response.status === 403 ? 'owner-only' : 'service-failed' }
      passing = ['service-starting', 'service-stopped']
    }
  } catch (error) {
    return error instanceof ZoteroProblem ? error.connection : { state: 'unreachable' }
  }
  for (const until = Date.now() + WAIT_MS; ;) {
    const connection = await checkZotero(contract, graphId)
    if (!passing.includes(connection.state) || Date.now() > until) return connection
    await new Promise(resolve => setTimeout(resolve, 500))
  }
}
