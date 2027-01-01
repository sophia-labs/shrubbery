/**
 * shell-navigation.ts: the one verb for showing something. A caller says what,
 * and the page's handler for that kind of thing decides how.
 *
 * Pure module: no component imports, and no knowledge of where anything sits.
 */

import type { ErrorReporter } from './context-channels.js'
import type { ResourceLocator } from './layout/types.js'

export type NavigationTarget =
  | Exclude<ResourceLocator, { kind: 'channel' }>
  /** A place in the shell that is not a resource. */
  | {
      readonly kind: 'place'
      readonly place: 'home' | 'files' | 'contested' | 'parked-work'
      readonly graphId: string
      readonly folderId?: string | null
      readonly itemId?: string
    }

export interface NavigationRequest {
  readonly target: NavigationTarget
  /**
   * Where within it. On something already open, this is a reveal: the keyboard and the caret stay where they are.
   * `caret` asks for both at the block, where an editor already shows it.
   */
  readonly at?: { readonly blockId?: string; readonly commentId?: string; readonly caret?: boolean }
  /** A hint. The host may use another place, and says which. */
  readonly placement?: { readonly in: 'active' | 'split' } | { readonly in: 'leaf'; readonly leafId: string }
  /** Ask for one face rather than the one the resolver would choose. */
  readonly view?: { readonly faceId: string; readonly params?: Readonly<Record<string, unknown>> }
  /** The way back, for a page that shows one. */
  readonly back?: { readonly label: string; onBack(): void } | null
  /** Where it was asked from, such as 'sidebar tag': words for the log and for a refusal, where a handler uses them. Never a branch. */
  readonly origin?: string
}

export type NavigationOutcome =
  | { readonly status: 'opened'; readonly leafId: string | null }
  | { readonly status: 'refused'; readonly reason: 'unsupported' | 'not-connected' | 'not-found' | 'invalid' }

export interface ShellNavigation {
  /**
   * Never rejects. The handler runs before this returns, so a caller may rely
   * on focus and state on the next line.
   */
  open(request: NavigationRequest): Promise<NavigationOutcome>
}

export type NavigationHandlers = {
  readonly [K in NavigationTarget['kind']]?: (
    request: NavigationRequest & { readonly target: Extract<NavigationTarget, { kind: K }> },
  ) => NavigationOutcome | Promise<NavigationOutcome>
}

export function createShellNavigation(
  handlers: NavigationHandlers,
  report: ErrorReporter = (message, error) => console.error(message, error),
): ShellNavigation {
  return {
    // Nothing may be awaited before the handler is called.
    async open(request) {
      const { kind } = request.target
      const handler = Object.hasOwn(handlers, kind)
        ? (handlers[kind] as ((request: NavigationRequest) => NavigationOutcome | Promise<NavigationOutcome>) | undefined)
        : undefined
      if (!handler) return { status: 'refused', reason: 'unsupported' }
      try {
        return await handler(request)
      } catch (error) {
        report(`[navigation] the "${kind}" handler threw`, error)
        return { status: 'refused', reason: 'invalid' }
      }
    },
  }
}
