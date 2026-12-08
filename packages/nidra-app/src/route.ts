/**
 * The `/nidra` route: Nidra's page in the Nidra skin, over the local `nidra` service gardend runs
 * (`/services/nidra`). The address carries the open view (`?tab=`); moving between views changes it in
 * place (history), never reloading the page.
 */
import { NidraClient } from './api.js'
import type { NidraApp } from './nidra-app.js'
import './nidra-app.js'
import { tabFrom, type TabId } from './tabs.js'
import type { ShellExtensionRouteContext } from './shell.js'
import { holdSkin } from './skin.js'
import { NIDRA_CSS } from './styles.js'

export function mountNidraRoute(host: HTMLElement, context: ShellExtensionRouteContext): () => void {
  const style = document.createElement('style')
  style.dataset.nidra = ''
  style.textContent = NIDRA_CSS
  const app = document.createElement('nidra-app') as NidraApp
  const releaseSkin = holdSkin([document.documentElement, document.body])
  const client = new NidraClient(window.location.origin, () => context.contract?.auth?.token() ?? undefined)
  app.client = client
  app.contract = context.contract
  app.tab = tabFrom(context.url.searchParams.get('tab'))
  app.onTab = (tab: TabId) => {
    const url = new URL(window.location.href)
    url.searchParams.set('tab', tab)
    window.history.pushState(window.history.state, '', url)
  }
  const onPop = () => {
    const url = new URL(window.location.href)
    if (url.pathname.replace(/\/+$/, '') !== '/nidra') return
    app.tab = tabFrom(url.searchParams.get('tab'))
  }
  window.addEventListener('popstate', onPop)

  // Attached last: the page starts looking for the engine as soon as it is in the document.
  const frame = document.createElement('div')
  frame.className = 'nidra-route-host'
  frame.append(app)
  host.replaceChildren(style, frame)

  return () => {
    window.removeEventListener('popstate', onPop)
    releaseSkin()
    host.replaceChildren()
  }
}
