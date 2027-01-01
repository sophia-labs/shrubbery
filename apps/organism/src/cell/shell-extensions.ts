/**
 * Shell extensions: code compiled into one build from outside this repository.
 *
 * A build names extension packages in `SHRUBBERY_EXTENSIONS`
 * (scripts/vite-shell-extensions.ts compiles them in like any module), and each
 * registers here at boot, before the first route is detected. An extension is
 * code in the build, never data: no document or agent can add one (LAY-004), and
 * a build that names none has none, so a public build carries no private work.
 *
 * What an extension may register: an app route, `/<id>`, which the shell mounts
 * in the standard route frame (the Sophia top bar with the app checked, the
 * banners) and hands the cell contract and the workspace. Its app is listed in
 * every picker that lists the suite's apps. The shell's own routes always win:
 * extension routes are detected last.
 */

import type { ShrubberyContract } from '@shrubbery/nucleus'

/** What the shell hands a mounted extension route. */
export interface ShellExtensionRouteContext {
  readonly url: URL
  readonly notebookWorkspace?: import('./notebook-links.js').NotebookWorkspace
  /** The route's `?graph=`, else the shell's current workspace ('' when there is none). */
  readonly graphId: string
  /** The cell contract the shell booted with; null where the shell has none (a signed-out hosted page). */
  readonly contract: ShrubberyContract | null
}

export interface ShellExtensionRoute {
  /** The route's path segment and its app id: the route is `/<id>` and `/<id>/…`. */
  readonly id: string
  readonly label: string
  /** An icons.ts glyph name. */
  readonly icon: string
  /** One line for the app launcher. */
  readonly description?: string
  /** Release stage tag for the launcher ('experimental', …). */
  readonly stage?: string
  /** What the app opens on: the reader's graph (the default), a graph of its own, or none. Its links then name no graph. */
  readonly subject?: 'graph' | 'own' | 'none'
  /** Mount the surface into `host`, which the shell has already framed. Resolves to its teardown. */
  mount(host: HTMLElement, context: ShellExtensionRouteContext): (() => void) | Promise<() => void>
}

export interface ShellExtensionHost {
  addRoute(route: ShellExtensionRoute): void
}

/** An extension package's entry module. */
export interface ShellExtension {
  register(host: ShellExtensionHost): void
}

const ROUTE_ID = /^[a-z][a-z0-9-]{0,31}$/
const routes = new Map<string, ShellExtensionRoute>()

const host: ShellExtensionHost = {
  addRoute(route) {
    if (!ROUTE_ID.test(route.id)) throw new Error(`Shell extension route id "${route.id}" must match ${ROUTE_ID}`)
    if (routes.has(route.id)) throw new Error(`Shell extension route "${route.id}" is registered twice`)
    routes.set(route.id, route)
  },
}

/** Register the build's extensions. A module without `register` is refused loudly, never skipped. */
export function registerShellExtensions(extensions: readonly unknown[]): void {
  for (const extension of extensions) {
    const register = (extension as Partial<ShellExtension> | null)?.register
    if (typeof register !== 'function') throw new Error('A shell extension module must export register(host)')
    register(host)
  }
}

export function shellExtensionRoute(id: string): ShellExtensionRoute | undefined {
  return routes.get(id)
}

export function shellExtensionRoutes(): readonly ShellExtensionRoute[] {
  return [...routes.values()]
}

/** Forget every registration (tests only: a build registers once, at boot). */
export function resetShellExtensions(): void {
  routes.clear()
}
