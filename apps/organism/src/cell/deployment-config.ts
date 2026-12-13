import type { GatewayGraphInfo } from './gateway-transport.js'

export interface OrganismDeploymentEnvironment {
  readonly VITE_GATEWAY_BASE_URL?: string
  readonly VITE_COGNITO_REGION?: string
  readonly VITE_COGNITO_CLIENT_ID?: string
  readonly VITE_COGNITO_USER_POOL_ID?: string
  /** Non-secret subject used only with the Vite server-side service proxy. */
  readonly VITE_CLOUD2_SERVICE_PROXY_SUBJECT?: string
  /**
   * `session`: the cloud-4 front door's cookie session and emailed sign-in (no Cognito). Anything else, or
   * unset: Cognito, as before. The cloud-4 SPA build sets this and `VITE_GATEWAY_BASE_URL`.
   */
  readonly VITE_AUTH?: string
  /** Refused when set: the `/auth/*` routes of `VITE_AUTH=session` are always on this page's own origin (the web host). */
  readonly VITE_AUTH_BASE_URL?: string
}

export interface PlaygroundDeploymentConfig {
  readonly mode: 'playground'
}

export interface HostedDeploymentConfig {
  readonly mode: 'hosted'
  readonly gatewayBaseUrl: string
  /** Cognito sign-in (the Sirin deployment). Absent when `session` is. */
  readonly cognito?: {
    readonly region: string
    readonly clientId: string
    readonly userPoolId?: string
  }
  /** The cloud-4 front door's session (emailed link or code, a cookie, a ten-minute bearer). Absent when `cognito` is. */
  readonly session?: { readonly base: string }
  readonly devServiceProxySubject?: string
}

export type OrganismDeploymentConfig = PlaygroundDeploymentConfig | HostedDeploymentConfig

function trimmed(value: string | undefined): string {
  return value?.trim() ?? ''
}

/** Resolve the shell profile once at boot; partial hosted config fails loudly. */
export function resolveOrganismDeploymentConfig(
  environment: OrganismDeploymentEnvironment,
): OrganismDeploymentConfig {
  const gatewayBaseUrl = trimmed(environment.VITE_GATEWAY_BASE_URL).replace(/\/+$/, '')
  if (!gatewayBaseUrl) return { mode: 'playground' }
  if (!/^https?:\/\//.test(gatewayBaseUrl)) {
    throw new Error('VITE_GATEWAY_BASE_URL must be an absolute http(s) URL')
  }

  if (trimmed(environment.VITE_AUTH).toLowerCase() === 'session') {
    // The sign-in routes (`/auth/email`, `/auth/code`, `/auth/token`, `/auth/logout`) are web-host routes of the front door
    // (`cloudflare/door/src/routes.mjs`, host 'web'): the API host answers them 404, they carry no CORS, and the session
    // cookie is `__Host-`, bound to the page's own host. So they are always called on this page's origin, never elsewhere.
    if (trimmed(environment.VITE_AUTH_BASE_URL)) {
      throw new Error('VITE_AUTH_BASE_URL is not supported: the sign-in routes are on the page\'s own origin (the web host), never the API host')
    }
    return { mode: 'hosted', gatewayBaseUrl, session: { base: '' } }
  }

  const region = trimmed(environment.VITE_COGNITO_REGION) || 'us-west-1'
  const clientId = trimmed(environment.VITE_COGNITO_CLIENT_ID)
  if (!clientId) {
    throw new Error(
      'Hosted Organism requires VITE_COGNITO_CLIENT_ID.',
    )
  }
  const userPoolId = trimmed(environment.VITE_COGNITO_USER_POOL_ID)
  const devServiceProxySubject = trimmed(environment.VITE_CLOUD2_SERVICE_PROXY_SUBJECT)
  return {
    mode: 'hosted',
    gatewayBaseUrl,
    cognito: {
      region,
      clientId,
      ...(userPoolId ? { userPoolId } : {}),
    },
    ...(devServiceProxySubject ? { devServiceProxySubject } : {}),
  }
}

/** URL selection wins; otherwise prefer an already-running accessible graph. */
export function selectHostedGraphId(
  location: Pick<Location, 'href'> | URL,
  graphs: readonly GatewayGraphInfo[],
): string | null {
  const url = location instanceof URL ? location : new URL(location.href)
  const requested = (url.searchParams.get('graph_id') ?? url.searchParams.get('graph') ?? '').trim()
  if (requested) {
    if (!graphs.some(graph => graph.graphId === requested)) {
      throw new Error(`Graph "${requested}" is not available to this account.`)
    }
    return requested
  }
  return graphs.find(graph => graph.cellState === 'running')?.graphId ?? graphs[0]?.graphId ?? null
}
