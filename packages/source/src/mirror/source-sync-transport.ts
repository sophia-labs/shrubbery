import type {
  SourceAuthority,
  SourceBundle,
  SourceOperation,
  SourcePushResult,
  SourceSyncTransport,
} from './source-mirror.js'

/**
 * The narrow MCP capability source sync needs. Both local-loopback and hosted
 * gateway shells can provide this without exposing credentials to the mirror.
 */
export interface SourceSyncToolCaller {
  callTool(name: string, args: Readonly<Record<string, unknown>>, options?: {
    readonly authority?: SourceAuthority
    readonly background?: boolean
  }): Promise<unknown>
}

function objectPayload(value: unknown, tool: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`SourceSyncTransport: ${tool} returned a non-object payload`)
  }
  return value as Record<string, unknown>
}

/**
 * Source-aware protocol adapter over an already-authenticated MCP caller.
 * Parsing JSON-RPC/content envelopes belongs to the caller; this adapter owns
 * only the stable source_pull/source_push contract.
 */
export class McpSourceSyncTransport implements SourceSyncTransport {
  constructor(private readonly caller: SourceSyncToolCaller) {}

  async pull(graphId: string, graphIncarnation?: string, authority?: SourceAuthority): Promise<SourceBundle> {
    const args = { graphId, ...(graphIncarnation ? { graphIncarnation } : {}) }
    const payload = objectPayload(authority
      ? await this.caller.callTool('source_pull', args, { authority })
      : await this.caller.callTool('source_pull', args), 'source_pull')
    return payload as unknown as SourceBundle
  }

  async pullWithKnownParts(
    graphId: string, graphIncarnation: string, authority: SourceAuthority, knownSourceParts: readonly string[],
  ): Promise<unknown> {
    return this.caller.callTool('source_pull', { graphId, graphIncarnation, knownSourceParts }, { authority })
  }

  async push(
    graphId: string,
    graphIncarnation: string,
    operations: readonly SourceOperation[],
  ): Promise<SourcePushResult> {
    const payload = objectPayload(await this.caller.callTool('source_push', {
      graphId,
      graphIncarnation,
      operations,
    }), 'source_push')
    return payload as unknown as SourcePushResult
  }
}
