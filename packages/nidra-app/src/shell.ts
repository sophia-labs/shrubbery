/**
 * The shell's side of the seam, as organism declares it (apps/organism/src/cell/shell-extensions.ts).
 * Repeated here, structurally, because an extension is compiled into the shell, not installed beside it:
 * only the parts this extension uses are named.
 */

/** The parts of the shell's cell contract Nidra uses (organism hands its ShrubberyContract). */
export interface NidraContract {
  readonly auth?: {
    /** The self-host key in key mode; undefined under Cloudflare Access (its cookie travels same-origin). */
    token(): string | undefined
  }
  readonly rest?: {
    /** gardend's `sparql_query`: `{ rows: [{ var: "<N-Triples term>" }] }`. */
    query(graphId: string, sparql: string): Promise<unknown>
  }
}

export interface ShellExtensionRouteContext {
  readonly url: URL
  /** The shell's current workspace. Nidra does not use it: its catalog lives in the service's own graph. */
  readonly graphId: string
  readonly contract: NidraContract | null
}

export interface ShellExtensionRoute {
  readonly id: string
  readonly label: string
  readonly icon: string
  readonly description?: string
  readonly stage?: string
  /** What the app opens on. Nidra has a graph of its own. */
  readonly subject?: 'graph' | 'own' | 'none'
  mount(host: HTMLElement, context: ShellExtensionRouteContext): (() => void) | Promise<() => void>
}

export interface ShellExtensionHost {
  addRoute(route: ShellExtensionRoute): void
}
