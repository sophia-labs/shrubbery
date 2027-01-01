/**
 * engine.ts: the Sophia the reading room reads from, seen one way whether it is the one on this computer or the hosted
 * one. It loads neither root barrel nor the shell (closure.test.ts), so the page opens with little.
 */
import type { CrdtBackend } from '@shrubbery/nucleus'
import { commentAuthorFor, type CommentAuthorRecord } from '../cell/comment-author.js'
import { resolveOrganismDeploymentConfig, type HostedDeploymentConfig } from '../cell/deployment-config.js'
import { DocumentActivationManager, defaultDocumentActivationStorage, scopedNavigationStorage } from '../cell/document-activation.js'
import { LoopbackCrdtBackend } from '../cell/loopback-crdt-backend.js'
import { LoopbackMcpClient, type LoopbackTransport } from '../cell/loopback-mcp.js'
import { LoopbackRestClient } from '../cell/loopback-rest.js'
import { readSelfHostDescriptor, selfHostBuild, selfHostSignIn, selfHostTransport } from '../cell/self-host-session.js'
import { claimKey, SignInNeeded } from '../leaf/engine.js'

export { SignInNeeded }

/** A graph that can be read here. */
export interface ReadGraph {
  readonly graphId: string
  readonly title: string
  /** The account it belongs to, when that is not the reader's own. */
  readonly owner: string | null
  readonly canWrite: boolean
  /** Reading it starts nothing that was asleep. */
  readonly awake: boolean
}

/** One account's graphs, as their own engine serves them. */
export interface GraphDoor {
  readonly crdt: Pick<CrdtBackend, 'open'>
  query(graphId: string, sparql: string): Promise<unknown>
  /** A tool's answer, as the object it is. */
  call(graphId: string, tool: string, args: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>>
  base(graphId: string): string
  headers(): Record<string, string>
}

export interface ReadEngine {
  readonly kind: 'local' | 'hosted'
  /** Who reads, for what this browser keeps of theirs. */
  readonly userId: string
  graphs(): Promise<readonly ReadGraph[]>
  door(owner: string | null): GraphDoor
  author(): CommentAuthorRecord
  /** The principals a comment of this person's may be signed with. */
  viewerIds(): readonly string[]
}

interface ToolAnswer {
  readonly isError?: boolean
  readonly structuredContent?: unknown
  readonly content?: readonly { readonly type?: string; readonly text?: string }[]
}

function answerOf(tool: string, raw: unknown): Record<string, unknown> {
  const answer = raw as ToolAnswer | null
  const text = answer?.content?.find((item) => item.type === 'text')?.text
  if (answer?.isError) throw new Error(text || `${tool} was refused`)
  if (answer?.structuredContent && typeof answer.structuredContent === 'object') return answer.structuredContent as Record<string, unknown>
  try { return text ? JSON.parse(text) as Record<string, unknown> : {} } catch { return {} }
}

async function localTransport(): Promise<{ readonly transport: LoopbackTransport; readonly email: string | null }> {
  // Development: the proxy on this origin knows the cell's port and adds its token.
  if (!selfHostBuild(import.meta.env)) return { transport: { mcpUrl: '/cell/mcp', healthUrl: '/cell/health' }, email: null }
  const key = claimKey()
  const { origin } = window.location
  const descriptor = await readSelfHostDescriptor()
  if (selfHostSignIn(descriptor, origin) !== 'key') return { transport: selfHostTransport(origin, undefined), email: descriptor.user?.email ?? null }
  if (!key) throw new SignInNeeded()
  return { transport: selfHostTransport(origin, key), email: null }
}

/** The name the app gives a person without a profile: what it keeps in this browser is kept once. */
const LOCAL_USER = 'local-organism'

async function localEngine(): Promise<ReadEngine> {
  const { transport, email } = await localTransport()
  const mcp = new LoopbackMcpClient(transport)
  const rest = new LoopbackRestClient(mcp)
  const base = transport.mcpUrl.replace(/\/mcp$/, '')
  const headers = (): Record<string, string> => transport.token ? { Authorization: `Bearer ${transport.token}` } : {}
  const door: GraphDoor = {
    crdt: new LoopbackCrdtBackend({
      mcpUrl: transport.mcpUrl,
      ...(transport.token ? { token: transport.token } : {}),
      userId: LOCAL_USER,
      documentActivation: new DocumentActivationManager({
        fetchSnapshot: (graphId, documentId, request) => mcp.documentSnapshot(graphId, documentId, request),
      }),
      fetchWorkspaceSnapshot: (graphId) => mcp.workspaceSnapshot(graphId),
    }),
    query: (graphId, sparql) => rest.query(graphId, sparql),
    call: async (graphId, tool, args) => answerOf(tool, await mcp.toolsCall(tool, { graphId, ...args })),
    base: () => base,
    headers,
  }
  return {
    kind: 'local',
    userId: LOCAL_USER,
    async graphs() {
      try {
        return (await rest.graphs()).graphs.filter((graph) => graph.status === 'active').map((graph) => ({
          graphId: graph.graphId, title: graph.title || graph.graphId, owner: null, canWrite: graph.role !== 'viewer', awake: true,
        }))
      } catch (error) {
        if ((error as { status?: unknown }).status === 401) throw new SignInNeeded()
        throw error
      }
    },
    door: () => door,
    author: () => commentAuthorFor({ visitor: null, hosted: null, selfHostEmail: email }),
    viewerIds: () => [email || 'owner'],
  }
}

async function hostedEngine(config: HostedDeploymentConfig): Promise<ReadEngine> {
  if (!config.session) throw new Error('The reading room needs the sign-in of garden.sophia-labs.com. This site has another.')
  const [{ createSessionAuth }, { GatewayTransport, gatewayMcpText }, { GatewayCrdtBackend }, { pageActivity }, { graphKeySuffix }] = await Promise.all([
    import('../cell/session-auth.js'),
    import('../cell/gateway-transport.js'),
    import('../cell/gateway-crdt-backend.js'),
    import('../cell/page-activity.js'),
    import('@shrubbery/source/graph-ref'),
  ])
  const auth = createSessionAuth({ base: config.session.base, apiBase: config.gatewayBaseUrl })
  await auth.whenReady()
  if (!auth.isAuthenticated()) throw new SignInNeeded()
  const userId = auth.userId()
  auth.startAutoRefresh()
  auth.onChange(() => { if (!auth.isAuthenticated() || auth.userId() !== userId) window.location.reload() })
  // A page nobody looks at holds no socket, so the graph behind it may sleep. Scrolling is looking.
  pageActivity.enable()

  const own = new GatewayTransport({ gatewayBaseUrl: config.gatewayBaseUrl, auth, ownerlessRoutesGone: true })
  const self = `user:${userId.replace(/^user:/, '')}`
  const makeDoor = (owner: string | null): GraphDoor => {
    const gateway = owner ? own.forOwner(owner) : own
    // The names the app files another account's graphs under in this browser.
    const scope = owner ? graphKeySuffix(owner, userId) : ''
    return {
      crdt: new GatewayCrdtBackend({
        gatewayBaseUrl: gateway.gatewayBaseUrl,
        graphBaseUrl: (graphId) => gateway.graphBaseUrl(graphId),
        auth,
        socketAuth: 'subprotocol',
        activity: pageActivity,
        documentActivation: new DocumentActivationManager({
          ...(scope ? {
            storage: defaultDocumentActivationStorage(scope),
            navigationStorage: scopedNavigationStorage(browserStorage(), scope),
          } : {}),
          fetchSnapshot: (graphId, documentId, request) => gateway.documentSnapshot(graphId, documentId, request),
        }),
        fetchWorkspaceSnapshot: (graphId) => gateway.workspaceSnapshot(graphId),
      }),
      query: async (graphId, sparql) => {
        const { restSparqlEnvelope } = await import('@shrubbery/nucleus')
        return restSparqlEnvelope(JSON.parse(gatewayMcpText(await gateway.toolsCall(graphId, 'sparql_query', { graphId, query: sparql }))))
      },
      call: async (graphId, tool, args) => answerOf(tool, await gateway.toolsCall(graphId, tool, { graphId, ...args })),
      base: (graphId) => gateway.graphBaseUrl(graphId),
      headers: (): Record<string, string> => { const token = auth.token(); return token ? { Authorization: `Bearer ${token}` } : {} },
    }
  }
  const doors = new Map<string, GraphDoor>()
  return {
    kind: 'hosted',
    userId,
    async graphs() {
      return (await own.graphs()).map((graph) => ({
        graphId: graph.graphId,
        title: graph.title || graph.graphId,
        owner: graph.owner && graph.owner !== self ? graph.owner : null,
        canWrite: graph.role !== 'viewer',
        awake: graph.cellState === 'running',
      }))
    },
    door(owner) {
      const route = owner && owner !== self ? owner : null
      let door = doors.get(route ?? '')
      if (!door) doors.set(route ?? '', door = makeDoor(route))
      return door
    },
    author() {
      // The name the app signs this account's comments with: never the address itself, which every collaborator would read.
      const words = auth.snapshot().identity.trim().split('@')[0]!.replace(/[._-]+/g, ' ').trim()
      const name = words.replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase()) || null
      return commentAuthorFor({ visitor: null, hosted: { userId, name }, selfHostEmail: null })
    },
    viewerIds: () => [self, userId],
  }
}

function browserStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined {
  try { return window.localStorage } catch { return undefined }
}

/** Where the app asks who this is. Hosted, it comes back to this address. A Sophia of one's own asks for its key at its door. */
export const signInHref = (back: string): string => selfHostBuild(import.meta.env) ? '/' : `/signin?returnTo=${encodeURIComponent(back)}`

export function openReadEngine(): Promise<ReadEngine> {
  const environment = import.meta.env
  const config = resolveOrganismDeploymentConfig(selfHostBuild(environment) ? {} : {
    VITE_GATEWAY_BASE_URL: environment.VITE_GATEWAY_BASE_URL,
    VITE_COGNITO_REGION: environment.VITE_COGNITO_REGION,
    VITE_COGNITO_CLIENT_ID: environment.VITE_COGNITO_CLIENT_ID,
    VITE_COGNITO_USER_POOL_ID: environment.VITE_COGNITO_USER_POOL_ID,
    VITE_AUTH: environment.VITE_AUTH,
    VITE_AUTH_BASE_URL: environment.VITE_AUTH_BASE_URL,
  })
  return config.mode === 'hosted' ? hostedEngine(config) : localEngine()
}
