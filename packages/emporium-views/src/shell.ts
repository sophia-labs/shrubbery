/**
 * The shell's side of the seam, as organism declares it (apps/organism/src/cell/shell-extensions.ts). Repeated here,
 * structurally, because organism compiles this package in and not the other way round: only what is used is named.
 */
import type { FaceRegistration, ResourceAdapter } from '@shrubbery/runtime/layout/types'

export interface EmporiumRouteContext {
  readonly url: URL
  readonly graphId: string
  readonly contract: unknown
}

export interface EmporiumFaceEngine {
  readonly mcp: { toolsCall(name: string, args: Record<string, unknown>): Promise<unknown> }
}

interface Navigation {
  open(request: {
    readonly target: { readonly kind: 'document'; readonly graphId: string; readonly documentId: string }
    readonly view: { readonly faceId: string }
  }): Promise<unknown>
}

export interface EmporiumShellHost {
  addRoute(route: {
    readonly id: string
    readonly label: string
    readonly icon: string
    readonly description?: string
    header?(host: HTMLElement, context: EmporiumRouteContext): void | (() => void)
    mount(host: HTMLElement, context: EmporiumRouteContext): Promise<() => void>
  }): void
  addFace(face: {
    readonly registration: FaceRegistration
    adapters(engine: () => EmporiumFaceEngine): readonly ResourceAdapter[]
    readonly catalogue?: { readonly title: string; readonly about: string }
  }): void
  addCommands(commands: readonly {
    readonly id: string
    readonly label: string
    readonly category: 'Go'
    readonly icon: string
    readonly keywords: readonly string[]
    readonly surfaces: readonly ['palette']
    when(context: { readonly documentId: string | null }): boolean
    run(context: { readonly graphId: string | null; readonly documentId: string | null }, shell: { readonly navigation: Navigation }): void
  }[]): void
}
