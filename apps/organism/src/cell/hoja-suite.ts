import { isEnabled, localFeatureOptIns } from '@shrubbery/source/features'
import { sophiaAppHref } from '@shrubbery/components/sophia-suite'
import { APP_ADDRESSES, servedApps } from './served-apps.js'
import { shellExtensionRoutes } from './shell-extensions.js'

/**
 * The Garden app picker's link to the standalone Hoja notes app (/hoja/).
 * Two questions: may this session see it (the `hoja-v2` feature, features.ts:
 * every hosted session; playground/desktop only when the build sets
 * `VITE_SHRUBBERY_FEATURES=hoja-v2`), and is it there (served-apps.ts: a hosted
 * build must name it in `VITE_SHRUBBERY_SERVED_APPS`, and none does until Hoja
 * returns as its own app). An empty string hides the picker entry.
 */
export interface HojaSuiteHrefInput {
  readonly deploymentMode: 'hosted' | 'playground'
  /** Cognito sub of the current hosted session ('' when anonymous). */
  readonly userId: string | null | undefined
  readonly env: Readonly<Record<string, unknown>> | undefined
  /** Vite dev server: Hoja's own dev server is the target. */
  readonly dev: boolean
  /** A self-host whose gardend has a Sophia Compute (running or not): its page is then listed without an opt-in. */
  readonly choreographConfigured?: boolean
}

export function hojaSuiteHref(input: HojaSuiteHrefInput): string {
  const enabled = isEnabled('hoja-v2', {
    mode: input.deploymentMode === 'hosted' ? 'hosted' : 'local',
    userId: input.userId ?? null,
    localOptIns: localFeatureOptIns(input.env),
  })
  if (!enabled) return ''
  if (input.dev) return 'http://127.0.0.1:5190/'
  if (input.deploymentMode === 'hosted' && !servedApps(input.env).includes('hoja')) return ''
  return APP_ADDRESSES.hoja as string
}

/** One suite app the Sophia top bar opens by navigation (mn-top-bar ChromeAppLink). */
export interface SuiteAppLink {
  readonly id: string
  readonly label: string
  readonly icon: string
  readonly href: string
  readonly description?: string
  readonly stage?: string
}

export interface SuiteAppLinksInput extends HojaSuiteHrefInput {
  /** Preserve the workspace identity when a member opens another owner's graph. */
  readonly owner?: string | null
  /** The workspace the user is in; every link lands in the same one (`?graph=`). */
  readonly graphId: string | null | undefined
  /** Apps this shell already renders as in-shell tabs (they need no link). */
  readonly shellApps?: readonly string[]
}

function workspaceHref(path: string, input: SuiteAppLinksInput): string {
  const base = sophiaAppHref(path, input.graphId)
  if (!input.owner || !input.graphId) return base
  const url = new URL(base, 'https://sophia.invalid')
  url.searchParams.set('owner', input.owner)
  return url.pathname + url.search + url.hash
}

function featureSession(input: HojaSuiteHrefInput) {
  return {
    mode: input.deploymentMode === 'hosted' ? 'hosted' as const : 'local' as const,
    userId: input.userId ?? null,
    localOptIns: localFeatureOptIns(input.env),
  }
}

/** The Choreograph route (`/choreograph`): the operator's on the hosted service, a self-host's when it has one; '' otherwise. */
export function choreographSuiteHref(input: HojaSuiteHrefInput): string {
  const here = input.deploymentMode !== 'hosted' && input.choreographConfigured === true
  return here || isEnabled('choreograph', featureSession(input)) ? '/choreograph' : ''
}

/**
 * The organism's cross-app links, gated here and pointed at the current
 * workspace: Hoja (`hoja-v2`) and — when the workspace config itself has no
 * Choreograph app — the Choreograph route (`choreograph`). Garden-only users
 * get none, so their picker lists Garden alone.
 */
export function suiteAppLinks(input: SuiteAppLinksInput): SuiteAppLink[] {
  const shell = new Set(input.shellApps ?? [])
  const links: SuiteAppLink[] = []
  const choreograph = choreographSuiteHref(input)
  if (choreograph && !shell.has('choreograph')) {
    links.push({ id: 'choreograph', label: 'Choreograph', icon: 'workflow', href: sophiaAppHref(choreograph, input.graphId) })
  }
  const hoja = hojaSuiteHref(input)
  if (hoja && !shell.has('hoja')) {
    links.push({ id: 'hoja', label: 'Hoja', icon: 'leaf', href: sophiaAppHref(hoja, input.graphId) })
  }
  // Extension apps need no gate here: a build carries one only when it chose to (shell-extensions.ts).
  for (const extension of shellExtensionRoutes()) {
    if (shell.has(extension.id)) continue
    links.push({
      id: extension.id,
      label: extension.label,
      icon: extension.icon,
      href: workspaceHref(`/${extension.id}`, input),
      ...(extension.description ? { description: extension.description } : {}),
      ...(extension.stage ? { stage: extension.stage } : {}),
    })
  }
  return links
}

/** An extension route's links: Garden (back into the same workspace) and the suite's other apps. */
export function extensionRouteAppLinks(input: SuiteAppLinksInput, id: string): SuiteAppLink[] {
  return [
    { id: 'garden', label: 'Garden', icon: 'sprout', href: workspaceHref('/', input) },
    ...suiteAppLinks({ ...input, shellApps: ['garden', id] }),
  ]
}

/**
 * The /choreograph route's links: Garden (always — the route is reached from
 * Garden and must lead back to the same workspace) and Hoja when permitted.
 */
export function choreographRouteAppLinks(input: SuiteAppLinksInput): SuiteAppLink[] {
  return [
    { id: 'garden', label: 'Garden', icon: 'sprout', href: workspaceHref('/', input) },
    ...suiteAppLinks({ ...input, shellApps: ['garden', 'choreograph'] }),
  ]
}
