// Only the Garden extension binds a live workspace. The public reader
// imports workspace.ts directly and has no gateway or notebook generator.
import type { ShellExtensionRouteContext } from '../cell/shell-extensions.js'
import { readSource, type Caller } from './source.js'
import { gardenDestination } from './destination.js'
import { clientAddress } from './client.js'
import { startExplorer } from './workspace.js'

export { startExplorer }

export function mount(host: HTMLElement, context: ShellExtensionRouteContext) {
  const caller = (context.contract as { rawMcp?: Caller } | null)?.rawMcp
  const title = context.graphId
  const read = caller && title ? readSource(caller, title) : undefined
  const workspace = context.notebookWorkspace
  const bound = workspace?.graphId === title ? workspace : undefined
  const destination = caller && bound?.writable ? gardenDestination(caller, bound) : undefined
  return startExplorer(host, {
    title,
    read,
    destination,
    keepSelection: read && bound?.writable ? bound.keepSelection : undefined,
    documentHref: bound?.documentHref,
    client: read ? clientAddress(bound) : undefined,
    example: context.url?.searchParams.get('example'),
    mentions: context.url?.searchParams.get('mentions') === '1',
  })
}
