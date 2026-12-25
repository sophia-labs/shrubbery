/**
 * Settings > Graph Ops against the real gardend named in the address (`?api=&token=&graph=`), from another origin,
 * as the packaged app reaches its engine. The controllers, the dialogs and the save are the app's own defaults.
 */
import '@shrubbery/tokens/tokens.css'
import '@shrubbery/components'

import { html } from 'lit'
import { applySkin, applyTheme, isVisualIdentitySkin } from '@shrubbery/tokens'
import type { ShrubberyContract } from '@shrubbery/nucleus'
import { mountOrganismAppRoute } from '../cell/app-routes.js'
import { createDefaultSettingsService } from '../cell/settings-service.js'
import { GardendSettingsOperations } from '../cell/settings-operations.js'

const params = new URLSearchParams(window.location.search)
const api = params.get('api')!
const graph = params.get('graph')!

const contract: Pick<ShrubberyContract, 'auth' | 'runtime' | 'ui'> = {
  auth: {
    token: () => params.get('token')!,
    userId: () => 'settings-graph-archive-user',
    isAuthenticated: () => true,
    whenReady: () => Promise.resolve(),
    onChange: () => () => undefined,
  },
  runtime: { mode: () => 'local', isGateway: () => false, graphBaseUrl: () => api },
  ui: { confirm: async () => true, icon: name => html`<span>${name}</span>`, presenceColors: ['#2563eb'] },
}

function look(skin: string, theme: 'light' | 'dark'): void {
  for (const target of [document.documentElement, document.body]) {
    applySkin({ skin: isVisualIdentitySkin(skin) ? skin : 'garden', target })
    applyTheme({ theme, target })
  }
}
Object.assign(window, { __look: look })
look('emporium', 'light')

const mount = mountOrganismAppRoute(document.querySelector<HTMLElement>('#settings-harness-root')!, {
  location: new URL('/settings#graph-ops', window.location.href),
  settingsService: createDefaultSettingsService({
    runtimeMode: 'local',
    userName: 'Browser user',
    userEmail: 'browser@example.test',
    apiBaseUrl: api,
    operations: new GardendSettingsOperations(contract, graph, null, 'local', { pollIntervalMs: 100 }),
  }),
  onClose: () => undefined,
})
await mount!.ready
