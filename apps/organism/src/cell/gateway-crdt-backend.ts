/**
 * Hosted gateway Yjs backend.
 *
 * Browser → gateway route shapes preserve the owner-scoped graph prefix:
 *   /o/{owner}/g/{graph}/hocuspocus/docs/{graph}/{doc}
 *   /o/{owner}/g/{graph}/hocuspocus/workspace/{graph}
 * The gateway strips the authoritative owner/graph prefix and swaps the caller
 * token for its cell-service token before bridging to gardend.
 *
 * Gateway auth deliberately uses the query carrier only. Garden's production
 * oracle suppresses `bearer.<token>` for gateway graph URLs: the ALB may strip the
 * offered subprotocol, and browsers then reject a 101 that does not echo it.
 * AuthProvider.onChange rewrites `?token=` and forces a reconnect, so Cognito
 * refresh never leaves y-websocket retrying forever with captured credentials.
 */

import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import type {
  AuthProvider,
  CrdtBackend,
  CrdtDoc,
  CrdtRoom,
  ProviderHandle,
} from '@shrubbery/nucleus/contract'
import { normalizeGatewayBaseUrl } from './gateway-transport.js'
import {
  clearLocalPresence,
  installLocalPresence,
  PresenceIdentityController,
  presenceRoomLocation,
  type PresenceIdentityControllerOptions,
} from './crdt-presence.js'
import { createCrdtProviderLifecycle } from './crdt-provider-lifecycle.js'
import {
  DocumentActivationManager,
  type VisibleDocumentActivation,
} from './document-activation.js'
import type { PageActivity } from './page-activity.js'
import type { WakeReason } from './wake-line.js'

/** The graph's cell closed this socket as idle: no document update for the idle period (gardend fix G2, edge.md 5.1). */
export const CLOSE_IDLE = 4408
/** The graph's cell closed this socket because its journal lags: the cell is busy or waking, not broken. */
export const CLOSE_JOURNAL_LAG = 4503
/**
 * The hosted cell closes relayed sockets with 1001 when it puts the graph to sleep, and with 1012 when the graph's
 * engine stops (door src/graphcell/cell.mjs). Reconnecting on its own would wake the graph again for a page nobody is
 * using (the upgrade is activity to the engine; runaway-hazards.md C2), so these wait for the person, like 4408.
 */
export const CLOSE_GRAPH_SLEEP = 1001
export const CLOSE_ENGINE_STOPPED = 1012
const CLOSES_THAT_WAIT_FOR_THE_PERSON = new Set<number>([CLOSE_IDLE, CLOSE_GRAPH_SLEEP, CLOSE_ENGINE_STOPPED])

export type GatewayWebSocketCtor = new (
  url: string | URL,
  protocols?: string | string[],
) => unknown

export interface GatewayCrdtOptions {
  readonly gatewayBaseUrl: string
  /** Canonical HTTP graph base resolved from the authenticated graph catalog. */
  readonly graphBaseUrl?: (graphId: string) => string
  readonly auth: AuthProvider
  /** Required in Node; browser defaults to global WebSocket. */
  readonly WebSocketPolyfill?: GatewayWebSocketCtor
  /** Garden's production keepalive uses 20 seconds. */
  readonly resyncInterval?: number
  /** Optional deterministic device/tab identity for tests and embedded hosts. */
  readonly presenceIdentity?: PresenceIdentityControllerOptions
  readonly documentActivation?: DocumentActivationManager
  /**
   * How the bearer travels on the upgrade. `query` (default, the Sirin gateway): `?token=`, rewritten and reconnected
   * on every token change. `subprotocol` (the cloud-4 front door): `bearer.<token>` in `Sec-WebSocket-Protocol`,
   * nothing in the URL, read when the socket is made; a renewed bearer does not reconnect an open socket, because
   * the door authorizes at upgrade only.
   */
  readonly socketAuth?: 'query' | 'subprotocol'
  /**
   * Sockets that sleep (edge.md B1, B2): while the page is asleep every socket is closed; when it wakes, or on
   * input after a 4408, they reopen. Absent: sockets live as long as the room, as before.
   */
  readonly activity?: PageActivity
  /** A socket is waking the graph (4503, or a reopening) or has stopped. Drives the quiet "Waking your garden" line. */
  readonly onWake?: (reason: WakeReason, waiting: boolean) => void
  /** Identity-fenced workspace snapshot preflight used before every first open. */
  readonly fetchWorkspaceSnapshot?: (
    graphId: string,
  ) => Promise<{ readonly update: Uint8Array; readonly incarnation: string }>
}

/**
 * A WebSocket constructor that presents the CURRENT bearer as the `bearer.<token>` subprotocol every time a socket is
 * made (a reconnect after a refresh carries the new one), and drops any `token` query parameter. The door echoes the
 * subprotocol on the 101, which browsers require.
 */
export function bearerSubprotocolSocket(
  Base: GatewayWebSocketCtor,
  currentToken: () => string | undefined,
): GatewayWebSocketCtor {
  const Wrapped = function (url: string | URL, protocols?: string | string[]): unknown {
    const next = new URL(String(url))
    next.searchParams.delete('token')
    const offered = protocols === undefined ? [] : Array.isArray(protocols) ? [...protocols] : [protocols]
    const token = currentToken()
    if (token) offered.push(`bearer.${token}`)
    return new Base(next.toString(), offered.length > 0 ? offered : undefined)
  }
  return Wrapped as unknown as GatewayWebSocketCtor
}

export function gatewayWsRoot(gatewayBaseUrl: string): string {
  return normalizeGatewayBaseUrl(gatewayBaseUrl).replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')
}

function segment(value: string, label: string): string {
  if (!value.trim()) throw new Error(`GatewayCrdtBackend: ${label} must not be empty`)
  return encodeURIComponent(value)
}

export class GatewayCrdtBackend implements CrdtBackend {
  private readonly wsRoot: string
  private readonly baseWebSocket: GatewayWebSocketCtor | undefined
  private readonly presenceIdentity: PresenceIdentityController
  private readonly destroyers = new Set<() => void>()

  constructor(private readonly options: GatewayCrdtOptions) {
    this.wsRoot = gatewayWsRoot(options.gatewayBaseUrl)
    this.presenceIdentity = new PresenceIdentityController(options.presenceIdentity)
    const base = options.WebSocketPolyfill ?? (
      typeof globalThis.WebSocket === 'function'
        ? globalThis.WebSocket as unknown as GatewayWebSocketCtor
        : undefined
    )
    this.baseWebSocket = base && options.socketAuth === 'subprotocol'
      ? bearerSubprotocolSocket(base, () => options.auth.token())
      : base
  }

  open(room: CrdtRoom, doc: CrdtDoc): ProviderHandle {
    const initialToken = this.options.auth.token()
    if (!initialToken) {
      throw new Error(
        'GatewayCrdtBackend.open(): authentication token is unavailable; await auth.whenReady() before opening a room',
      )
    }
    if (!this.baseWebSocket) {
      throw new Error('GatewayCrdtBackend.open(): no WebSocket constructor is available')
    }

    const yDoc = (doc as Y.Doc | undefined) ?? new Y.Doc()
    const endpoint = this.endpointFor(room)
    const subprotocol = this.options.socketAuth === 'subprotocol'
    const params: Record<string, string> = subprotocol
      ? { user_id: this.options.auth.userId() }
      : { token: initialToken, user_id: this.options.auth.userId() }
    const provider = new WebsocketProvider(endpoint.serverUrl, endpoint.roomName, yDoc, {
      connect: false,
      params,
      resyncInterval: this.options.resyncInterval ?? 20_000,
      // Sirin (`query`): do not wrap this with a bearer subprotocol; the query token survives the ALB and the
      // gateway swaps it for cell service auth. cloud-4 (`subprotocol`): the wrapper adds `bearer.<token>`.
      WebSocketPolyfill: this.baseWebSocket as unknown as typeof WebSocket,
    })
    let shouldConnect = true
    const activity = this.options.activity
    const notifyWake = (reason: WakeReason, waiting: boolean): void => { this.options.onWake?.(reason, waiting) }
    // Why this room is not connected right now, other than a fault: the page is asleep (hidden for a while, or
    // idle), the cell closed it as idle (4408), or a document conflict ended connecting for good.
    let asleep = activity?.isAsleep() ?? false
    let idleClosed = false
    let blocked = false
    let hadToken = Boolean(initialToken)
    const connectNow = (): void => {
      if (asleep || idleClosed || blocked) return
      provider.connect()
    }
    const lifecycle = createCrdtProviderLifecycle({
      connection: 'connecting',
      synchronized: provider.synced,
      shouldConnect,
    })
    const publishPresence = (): void => {
      installLocalPresence(
        provider.awareness,
        this.presenceIdentity.next(
          this.options.auth.userId(),
          presenceRoomLocation(room),
        ),
      )
    }
    publishPresence()
    const onStatus = ({ status }: { status: string }): void => {
      if (status === 'connected') {
        publishPresence()
        notifyWake('socket', false)
        notifyWake('journal', false)
      }
      if (status !== 'connecting' && status !== 'connected' && status !== 'disconnected') return
      const current = lifecycle.source.get()
      lifecycle.set({
        connection: status,
        synchronized: status === 'connected' ? current.synchronized : false,
        shouldConnect,
      })
    }
    const onSync = (synchronized: boolean): void => {
      lifecycle.set({ ...lifecycle.source.get(), synchronized })
    }
    const onConnectionEnd = (): void => {
      lifecycle.set({ connection: 'disconnected', synchronized: false, shouldConnect })
    }
    const onConnectionClose = (event?: { readonly code?: number } | null): void => {
      const code = event?.code
      if (code !== undefined && CLOSES_THAT_WAIT_FOR_THE_PERSON.has(code) && activity) {
        // Quiet: not an error and not a retry. The socket reopens when the person next does something.
        idleClosed = true
        shouldConnect = false
        provider.disconnect()
        clearLocalPresence(provider.awareness)
        lifecycle.set({ connection: 'disconnected', synchronized: false, shouldConnect })
        return
      }
      // 4503: the cell's journal lags. y-websocket's own backoff reconnects; the person is told only that the
      // graph is waking.
      if (code === CLOSE_JOURNAL_LAG) notifyWake('journal', true)
      onConnectionEnd()
    }
    provider.on('status', onStatus)
    provider.on('sync', onSync)
    provider.on('connection-close', onConnectionClose as unknown as () => void)
    provider.on('connection-error', onConnectionEnd)

    const whenSynced = new Promise<void>(resolve => {
      if (provider.synced) {
        resolve()
      } else {
        provider.once('sync', (isSynced: boolean) => {
          if (isSynced) resolve()
        })
      }
    })
    const activation: VisibleDocumentActivation | null =
      room.kind === 'doc' && room.docId && this.options.documentActivation
        ? this.options.documentActivation.activateVisible(
            {
              userId: this.options.auth.userId(),
              graphId: room.graphId,
              documentId: room.docId,
            },
            yDoc,
            whenSynced,
            lifecycle.source,
          )
        : null
    const whenRenderable = activation?.whenRenderable ?? whenSynced
    const whenEditable = activation?.whenEditable ?? whenSynced
    const renderSource = activation?.renderSource ?? whenSynced.then(() => 'live' as const)
    const activationState = activation?.state
    let connectionPermitted =
      activation === null
      && !(room.kind === 'workspace' && this.options.fetchWorkspaceSnapshot)
    const activationStateUnsubscribe = activationState?.subscribe(state => {
      if (state.phase !== 'conflict' || !shouldConnect) return
      blocked = true
      shouldConnect = false
      provider.disconnect()
      clearLocalPresence(provider.awareness)
      lifecycle.set({
        connection: 'disconnected',
        synchronized: false,
        shouldConnect,
      })
    }) ?? null
    // This client's own create came back under the identity it minted (the engine adopted it): re-join the room
    // under that identity. The document and its content are the same; nothing is quarantined.
    const rebindUnsubscribe = activation?.onRebind(next => {
      provider.params.document_incarnation = next
      if (destroyed || !shouldConnect) return
      provider.disconnect()
      if (this.options.auth.token()) connectNow()
    }) ?? null
    if (activation) {
      void activation.connectionPermit.then(permit => {
        if (destroyed || permit.status !== 'allowed') {
          if (permit.status === 'conflict') {
            blocked = true
            shouldConnect = false
            lifecycle.set({
              connection: 'disconnected',
              synchronized: false,
              shouldConnect,
            })
          }
          return
        }
        connectionPermitted = true
        if (permit.incarnation) {
          provider.params.document_incarnation = permit.incarnation
        }
        if (this.options.auth.token()) connectNow()
      })
    } else if (room.kind === 'workspace' && this.options.fetchWorkspaceSnapshot) {
      void this.options.fetchWorkspaceSnapshot(room.graphId).then(snapshot => {
        if (destroyed) return
        Y.applyUpdate(yDoc, snapshot.update, 'workspace-snapshot-preflight')
        provider.params.graph_incarnation = snapshot.incarnation
        connectionPermitted = true
        if (this.options.auth.token()) connectNow()
      }).catch(() => {
        if (destroyed) return
        blocked = true
        shouldConnect = false
        lifecycle.set({
          connection: 'disconnected',
          synchronized: false,
          shouldConnect,
        })
      })
    } else {
      connectNow()
    }

    let destroyed = false
    // Sleep: the page asleep closes this socket; the page awake again, or input after a 4408, opens it.
    const sleepSocket = (): void => {
      if (destroyed || asleep) return
      asleep = true
      notifyWake('socket', false)
      notifyWake('journal', false)
      if (blocked) return
      shouldConnect = false
      provider.disconnect()
      clearLocalPresence(provider.awareness)
      lifecycle.set({ connection: 'disconnected', synchronized: false, shouldConnect })
    }
    const wakeSocket = (): void => {
      if (destroyed || blocked || (!asleep && !idleClosed) || activity?.isAsleep()) return
      asleep = false
      idleClosed = false
      if (!this.options.auth.token() || !connectionPermitted) return
      shouldConnect = true
      lifecycle.set({ connection: 'connecting', synchronized: false, shouldConnect })
      notifyWake('socket', true)
      publishPresence()
      provider.connect()
    }
    const unsubscribeActivity = activity?.onChange(state => { if (state === 'asleep') sleepSocket(); else wakeSocket() }) ?? null
    const unsubscribeInput = activity?.onActivity(() => { if (idleClosed) wakeSocket() }) ?? null
    // Typing into a room the cell closed as idle is activity too, whether or not an input event reached the page.
    const onLocalUpdate = (_update: Uint8Array, origin: unknown): void => {
      if (idleClosed && origin !== provider) wakeSocket()
    }
    if (activity) yDoc.on('update', onLocalUpdate)

    const unsubscribeAuth = this.options.auth.onChange(() => {
      if (destroyed) return
      const nextToken = this.options.auth.token()
      const nextUserId = this.options.auth.userId()
      // A renewed bearer on the subprotocol carrier is read when the next socket is made; an open socket is
      // authorized and stays. Only signing in or out, or another person, restarts it.
      const tokenChanged = subprotocol ? Boolean(nextToken) !== hadToken : provider.params.token !== nextToken
      const userChanged = provider.params.user_id !== nextUserId
      hadToken = Boolean(nextToken)
      if (!tokenChanged && !userChanged) return

      // Stop the socket carrying old credentials. connect() causes both the URL
      // getter and dynamic WebSocket constructor to consume the new values.
      if (userChanged && activation) {
        // A document Y.Doc activated in one user's cache namespace must never
        // be reconnected under a different human identity. The session layer
        // clears/quarantines the old user's activation and opens a fresh room.
        shouldConnect = false
        lifecycle.set({
          connection: 'disconnected',
          synchronized: false,
          shouldConnect,
        })
        provider.disconnect()
        clearLocalPresence(provider.awareness)
        return
      }
      shouldConnect = Boolean(nextToken) && !asleep && !idleClosed
      lifecycle.set({
        connection: shouldConnect ? 'connecting' : 'disconnected',
        synchronized: false,
        shouldConnect,
      })
      provider.disconnect()
      if (!subprotocol) {
        if (nextToken) provider.params.token = nextToken
        else delete provider.params.token
      }
      provider.params.user_id = nextUserId
      if (nextToken && connectionPermitted && shouldConnect) {
        publishPresence()
        provider.connect()
      } else {
        clearLocalPresence(provider.awareness)
      }
    })

    const destroy = (): void => {
      if (destroyed) return
      destroyed = true
      shouldConnect = false
      lifecycle.set({ connection: 'disconnected', synchronized: false, shouldConnect })
      unsubscribeAuth()
      unsubscribeActivity?.()
      unsubscribeInput?.()
      if (activity) yDoc.off('update', onLocalUpdate)
      notifyWake('socket', false)
      notifyWake('journal', false)
      clearLocalPresence(provider.awareness)
      activation?.dispose()
      activationStateUnsubscribe?.()
      rebindUnsubscribe?.()
      provider.off('status', onStatus)
      provider.off('sync', onSync)
      provider.off('connection-close', onConnectionClose as unknown as () => void)
      provider.off('connection-error', onConnectionEnd)
      provider.destroy()
      lifecycle.clear()
      this.destroyers.delete(destroy)
    }
    this.destroyers.add(destroy)

    return {
      doc: yDoc,
      awareness: provider.awareness,
      lifecycle: lifecycle.source,
      whenRenderable,
      whenEditable,
      whenSynced,
      renderSource,
      activation: activationState,
      destroy,
    }
  }

  schemaVersion(): number {
    return 1
  }

  destroyAll(): void {
    for (const destroy of [...this.destroyers]) destroy()
  }

  private endpointFor(room: CrdtRoom): { serverUrl: string; roomName: string } {
    const graph = segment(room.graphId, 'graphId')
    const graphBase = this.options.graphBaseUrl
      ? gatewayWsRoot(this.options.graphBaseUrl(room.graphId))
      : `${this.wsRoot}/g/${graph}`
    if (room.kind === 'doc') {
      if (!room.docId) throw new Error('GatewayCrdtBackend: doc room requires a docId')
      return {
        serverUrl: `${graphBase}/hocuspocus/docs/${graph}`,
        roomName: segment(room.docId, 'docId'),
      }
    }
    return {
      serverUrl: `${graphBase}/hocuspocus/workspace`,
      roomName: graph,
    }
  }
}
