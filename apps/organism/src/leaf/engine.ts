/**
 * engine.ts: the cell a leaf page reads. The page opens a graph that exists and
 * never makes one, so that looking at a leaf writes nothing.
 *
 * It does not use `createGardendContract`: that file reaches both root barrels,
 * which is every face and component there is.
 */
import { documentSubject, workspaceProjectionGraphIri } from '@shrubbery/runtime/editor-services/sparql-terms'
import type { GraphCatalogEntry } from '../cell/loopback-rest.js'
import { LoopbackRestClient } from '../cell/loopback-rest.js'
import { LoopbackCrdtBackend } from '../cell/loopback-crdt-backend.js'
import { LoopbackMcpClient, type LoopbackTransport } from '../cell/loopback-mcp.js'
import {
  claimSelfHostKey,
  readSelfHostDescriptor,
  selfHostBuild,
  selfHostSignIn,
  selfHostTransport,
} from '../cell/self-host-session.js'

export interface LeafEngine {
  readonly mcp: LoopbackMcpClient
  readonly rest: LoopbackRestClient
  readonly crdt: LoopbackCrdtBackend
  /** Where the engine's own REST routes begin, and what a request to them carries. */
  readonly restBase: string
  readonly headers: Readonly<Record<string, string>>
  readonly graphs: readonly GraphCatalogEntry[]
  /** Some document of a graph, for a link that opens. */
  firstDocument(graphId: string): Promise<string | null>
}

/** This browser has no key for this Sophia. The shell at `/` is where one signs in. */
export class SignInNeeded extends Error {
  constructor() {
    super('This browser is not signed in to this Sophia.')
  }
}

let claimed: string | null | undefined

/** This browser's key, taken out of the address if it came that way. A development page has none. */
export function claimKey(): string | null {
  if (claimed !== undefined || !selfHostBuild(import.meta.env)) return claimed ?? null
  let storage: Storage | null = null
  try { storage = window.localStorage } catch { /* forbidden: the key works for this load */ }
  claimed = claimSelfHostKey(
    new URL(window.location.href),
    storage,
    (url) => window.history.replaceState(window.history.state, '', url),
  )
  return claimed
}

async function findTransport(): Promise<LoopbackTransport> {
  // Development: the proxy on this origin knows the cell's port and adds its token.
  if (!selfHostBuild(import.meta.env)) return { mcpUrl: '/cell/mcp', healthUrl: '/cell/health' }
  const key = claimKey()
  const { origin } = window.location
  if (selfHostSignIn(await readSelfHostDescriptor(), origin) !== 'key') return selfHostTransport(origin, undefined)
  if (!key) throw new SignInNeeded()
  return selfHostTransport(origin, key)
}

export async function findLeafEngine(): Promise<LeafEngine> {
  const transport = await findTransport()
  const mcp = new LoopbackMcpClient(transport)
  const rest = new LoopbackRestClient(mcp)
  let graphs: readonly GraphCatalogEntry[]
  try {
    graphs = (await rest.graphs()).graphs.filter((graph) => graph.status === 'active')
  } catch (error) {
    if ((error as { status?: unknown }).status === 401) throw new SignInNeeded()
    throw error
  }
  return {
    mcp,
    rest,
    crdt: new LoopbackCrdtBackend({
      mcpUrl: transport.mcpUrl,
      ...(transport.token ? { token: transport.token } : {}),
      // The engine lets a page into a workspace room only when it names the graph's incarnation, which this tells it.
      fetchWorkspaceSnapshot: (graphId) => mcp.workspaceSnapshot(graphId),
    }),
    restBase: transport.mcpUrl.replace(/\/mcp$/, ''),
    headers: transport.token ? { Authorization: `Bearer ${transport.token}` } : {},
    graphs,
    async firstDocument(graphId) {
      const { rows } = await rest.query(graphId, [
        'PREFIX doc: <http://mnemosyne.dev/doc#>',
        `SELECT ?doc WHERE { GRAPH <${workspaceProjectionGraphIri(graphId)}> { ?doc a doc:TipTapDocument } } ORDER BY ?doc LIMIT 1`,
      ].join('\n'))
      const subject = rows?.[0]?.doc?.replace(/^<|>$/g, '')
      return subject?.startsWith(documentSubject('')) ? decodeURIComponent(subject.slice(documentSubject('').length)) : null
    },
  }
}
