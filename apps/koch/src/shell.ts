/**
 * The shell's side of the seam, as organism declares it (apps/organism/src/cell/shell-extensions.ts). Repeated here,
 * structurally, because organism compiles Koch in and not the other way round: only what Koch uses is named.
 */
import type { FaceRegistration, ResourceAdapter } from '@shrubbery/runtime/layout/types'

type Caller = { callTool(name: string, args: Record<string, unknown>): Promise<unknown> }

export interface KochShellContract {
  readonly auth: { userId(): string }
  readonly runtime: { mode(): 'local' | 'hosted' }
  readonly rest: { graphs?(): Promise<unknown> }
  readonly rawMcp?: Caller
}

export interface KochRouteContext {
  readonly url: URL
  readonly graphId: string
  readonly contract: unknown
  /** The open workspace as a signed-in person has it, where the shell knows that. */
  readonly notebookWorkspace?: { readonly graphId: string; readonly writable: boolean }
}

/** What a face reads through. Whose page it is on is known in the shell, and not on a page with one face alone. */
export interface KochFaceEngine {
  readonly mcp: { toolsCall(name: string, args: Record<string, unknown>): Promise<unknown> }
  readonly auth?: { userId(): string }
}

export interface KochShellHost {
  addRoute(route: {
    readonly id: string
    readonly label: string
    readonly icon: string
    readonly description?: string
    readonly stage?: string
    header?(host: HTMLElement, context: KochRouteContext): void | (() => void)
    mount(host: HTMLElement, context: KochRouteContext): Promise<() => void>
  }): void
  addFace(face: {
    readonly registration: FaceRegistration
    adapters(engine: () => KochFaceEngine): readonly ResourceAdapter[]
    readonly catalogue?: { readonly title: string; readonly about: string }
  }): void
}
