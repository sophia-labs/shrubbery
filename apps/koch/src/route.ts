/** route.ts: the course on its page in Sophia, whose frame has the bar, the workspace, the members and the skin. */
import '@shrubbery/components'
import '@shrubbery/hoja'
import { SOPHIA_APPS, appHref } from '@shrubbery/components/app-registry'
import { localeSource, t } from '@shrubbery/nucleus'
import { actorOfUser } from './actor.js'
import type { KochRoomRole } from './backend.js'
import { KOCH_STATUS_EVENT, type KochCourse, type KochStatus } from './koch-course.js'
import './koch-course.js'
import type { KochRouteContext, KochShellContract } from './shell.js'
import { kochSource } from './source.js'

interface ListedGraph { readonly graphId?: string; readonly title?: string; readonly role?: string }

async function listedGraph(contract: KochShellContract, graphId: string): Promise<ListedGraph | undefined> {
  const answer = await contract.rest.graphs?.()
  const graphs = (Array.isArray(answer) ? answer : (answer as { graphs?: unknown } | undefined)?.graphs ?? []) as readonly ListedGraph[]
  return graphs.find((graph) => graph.graphId === graphId)
}

export async function mountKoch(
  host: HTMLElement,
  context: KochRouteContext,
  says: (status: KochStatus) => void,
): Promise<() => void> {
  const contract = context.contract as KochShellContract | null
  const { graphId } = context
  if (!contract?.rawMcp || !graphId) {
    const note = document.createElement('p')
    note.style.cssText = 'margin:0;padding:var(--mn-space-5)'
    const say = (): void => { note.textContent = t('Open a workspace first. Koch practises in the one that is open.') }
    say()
    host.replaceChildren(note)
    const stop = localeSource.subscribe(say)
    return () => { stop(); note.remove() }
  }
  const graph = await listedGraph(contract, graphId)
  const known = context.notebookWorkspace?.graphId === graphId ? context.notebookWorkspace : undefined
  // Somebody else's graph may have the id of one of the reader's own: what the shell knows of the open one is used first.
  const role: KochRoomRole = known ? (known.writable ? 'editor' : 'viewer') : graph?.role === 'viewer' ? 'viewer' : 'editor'
  const course: KochCourse = document.createElement('koch-course')
  course.place = {
    graphId,
    title: graph?.title?.trim() || graphId,
    role: graph?.role === 'owner' && role === 'editor' ? 'owner' : role,
    actor: actorOfUser(contract.auth.userId()),
    source: kochSource(contract.rawMcp, graphId),
    writer: contract.rawMcp,
    link: new URL(appHref(SOPHIA_APPS.koch!, { graphId, owner: context.url.searchParams.get('owner') }), context.url).href,
  }
  course.addEventListener(KOCH_STATUS_EVENT, (event) => says((event as CustomEvent<KochStatus>).detail))
  host.replaceChildren(course)
  return () => course.remove()
}
