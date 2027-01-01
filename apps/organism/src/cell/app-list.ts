import { isEnabled, localFeatureOptIns, type FeatureId } from '@shrubbery/source/features'
import type { ChromeAppLink, ChromeAppTab } from '@shrubbery/components'
import { listApps, type AppRow } from '@shrubbery/components/app-registry'
import { deriveAppTabs, t, type WorkspaceConfig } from '@shrubbery/nucleus'
import { withFlowWorkspace, flowAppEnabled } from './flow-workspace.js'
import { withGrapevineWorkspace } from './grapevine-workspace.js'
import { servedApps } from './served-apps.js'
import { shellExtensionRoutes } from './shell-extensions.js'

/**
 * The app registry (components/app-registry.ts) asked from this shell. Every bar here, the command palette and the
 * address ask through `shellApps`, so the same person on the same graph has the same apps in the same order on the
 * desk, on an app's own page and in Settings.
 */
export interface ShellAppsInput {
  readonly deploymentMode: 'hosted' | 'playground'
  /** The signed-in account ('' or null when anonymous). */
  readonly userId: string | null | undefined
  readonly env: Readonly<Record<string, unknown>> | undefined
  /** Vite dev server: Hoja's own dev server is the target. */
  readonly dev: boolean
  /** A self-host whose gardend has a Sophia Compute (running or not). */
  readonly computeConfigured?: boolean
  readonly graphId: string | null | undefined
  /** The graph's owner when it is not the reader: every link keeps it. */
  readonly owner?: string | null
  /** What `appsOfWorkspace` says of the graph's layout; the desk alone where that is not known. */
  readonly declared?: readonly string[]
  /** The desk, which draws the declared apps in place. */
  readonly inShell?: boolean
  /** The app on screen; null on a page that is no app. */
  readonly current: string | null
}

export function shellApps(input: ShellAppsInput): AppRow[] {
  const session = {
    mode: input.deploymentMode === 'hosted' ? 'hosted' as const : 'local' as const,
    userId: input.userId ?? null,
    localOptIns: localFeatureOptIns(input.env),
  }
  return listApps({
    mode: session.mode,
    allows: feature => isEnabled(feature as FeatureId, session),
    // The reading room (read.html) is a page of this very build; any other app's files are put beside it.
    served: ['reader', ...servedApps(input.env)],
    compute: session.mode === 'local' && input.computeConfigured === true,
    routes: shellExtensionRoutes(),
    dev: input.dev,
    declared: input.declared ?? [],
    inShell: input.inShell ?? false,
    current: input.current,
    graphId: input.graphId,
    owner: input.owner,
    ...(input.dev ? { addresses: { hoja: 'http://127.0.0.1:5190/' } } : {}),
    // The conversations are the hosted service's (grapevine-feature.ts). A graph may still declare the app here.
    ...(session.mode === 'local' ? { unavailable: { grapevine: t('This needs Sophia on the web. It does not work in a Sophia on your own computer.') } } : {}),
  })
}

/** The rows as a bar takes them: what it switches to in place, and what it links to. */
export interface BarApps {
  readonly apps: readonly ChromeAppTab[]
  readonly appLinks: readonly ChromeAppLink[]
}

export function barApps(rows: readonly AppRow[]): BarApps {
  return {
    apps: rows.filter(row => row.inPlace),
    appLinks: rows.filter(row => !row.inPlace),
  }
}

/** The layout the desk draws: the graph's own, with the apps this host joins to it. Never saved. */
export function withHostApps(config: WorkspaceConfig, host: { readonly selfHost: boolean; readonly env: Readonly<Record<string, unknown>> }): WorkspaceConfig {
  // Grapevine (Sophia Chat) needs the hosted gateway: it does not join a self-host's list.
  const joined = host.selfHost ? config : withGrapevineWorkspace(config)
  // AFTER Grapevine: it attaches only to a config that already declared
  // an app dimension, and must not appear because Flow added one.
  return withFlowWorkspace(joined, flowAppEnabled(host.env))
}

/** The apps a graph's layout declares, as the desk shows them. */
export function appsOfWorkspace(config: WorkspaceConfig, host: Parameters<typeof withHostApps>[1]): readonly string[] {
  return deriveAppTabs(withHostApps(config, host))
}
