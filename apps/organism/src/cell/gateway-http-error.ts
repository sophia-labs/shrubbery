export class GatewayHttpError extends Error {
  constructor(
    readonly method: string,
    readonly url: string,
    readonly status: number,
    readonly responseBody: string,
  ) {
    super(`Gateway ${method} ${url} failed with HTTP ${status}: ${responseBody.slice(0, 500)}`)
    this.name = 'GatewayHttpError'
  }
}

/**
 * The cell can decline a background check without opening the graph.
 * Never treat a refused grant, a malformed reply or another 503 as sleep.
 */
export function graphAsleep(error: unknown): boolean {
  if (!(error instanceof GatewayHttpError) || error.status !== 503) return false
  try {
    return JSON.parse(error.responseBody)?.code === 'graph_asleep'
  } catch {
    return false
  }
}
