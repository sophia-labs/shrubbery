/**
 * Settings > Graph Ops against the real gardend named in the address (`?api=&token=&graph=`), from another origin,
 * as the packaged app reaches its engine. The controllers, the dialogs and the save are the app's own, made by its own
 * Settings feature. `&mode=hosted` opens the page as hosted Sophia does.
 */
import '@shrubbery/tokens/tokens.css'
import '@shrubbery/components'

import { html } from 'lit'
import { applySkin, applyTheme, isVisualIdentitySkin } from '@shrubbery/tokens'
import type { ShrubberyContract } from '@shrubbery/nucleus'
import { mountOrganismAppRoute } from '../cell/app-routes.js'
import { createShellContext } from '../cell/shell-context.js'
import { createOrganismShellFeatureHost } from '../cell/shell-features.js'

const params = new URLSearchParams(window.location.search)
const api = params.get('api')!
const graph = params.get('graph')!
const hosted = params.get('mode') === 'hosted'

const contract: Pick<ShrubberyContract, 'auth' | 'runtime' | 'ui'> = {
  auth: {
    token: () => params.get('token')!,
    userId: () => 'settings-graph-archive-user',
    isAuthenticated: () => true,
    whenReady: () => Promise.resolve(),
    onChange: () => () => undefined,
  },
  runtime: { mode: () => hosted ? 'hosted' : 'local', isGateway: () => hosted, graphBaseUrl: () => api },
  ui: { confirm: async () => true, icon: name => html`<span>${name}</span>`, presenceColors: ['#2563eb'] },
}

function look(skin: string, theme: 'light' | 'dark'): void {
  for (const target of [document.documentElement, document.body]) {
    applySkin({ skin: isVisualIdentitySkin(skin) ? skin : 'garden', target })
    applyTheme({ theme, target })
  }
}
look('emporium', 'light')

let root = document.querySelector<HTMLElement>('#settings-harness-root')!
const features = createOrganismShellFeatureHost()
const location = new URL('/settings#graph-ops', window.location.href)
let mount: ReturnType<typeof mountOrganismAppRoute> = null

/** Settings, opened as the app opens it: with options made for this visit. */
async function visit(): Promise<void> {
  mount = mountOrganismAppRoute(root, features.routeOptions(createShellContext({
    host: root, graphId: graph, documentId: null, app: 'garden', source: 'CELL_LIVE',
    deploymentMode: hosted ? 'hosted' : 'playground', contract, location, rerender: () => undefined,
  }), { location, onClose: () => undefined }))
  await mount!.ready
  look('emporium', 'light')
}
function leave(): void {
  mount?.destroy()
  const next = root.cloneNode(false) as HTMLElement
  root.replaceWith(next)
  root = next
}
Object.assign(window, { __look: look, __visit: visit, __leave: leave })
await visit()
