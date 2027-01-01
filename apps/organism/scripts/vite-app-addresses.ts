import type { Plugin } from 'vite'
import { APP_ADDRESSES_FILE, appAddresses } from '../src/cell/served-apps.js'

/** The hosted build writes the addresses its switcher opens, for the deploy check (see src/cell/served-apps.ts). */
export function appAddressesFile(): Plugin {
  let env: Record<string, unknown> = {}
  return {
    name: 'shrubbery-app-addresses',
    apply: 'build',
    configResolved(config) { env = config.env },
    generateBundle() {
      const hosted = String(env.VITE_AUTH ?? '').trim().toLowerCase() === 'session' && String(env.VITE_GATEWAY_BASE_URL ?? '').trim() !== ''
      if (!hosted) return
      this.emitFile({ type: 'asset', fileName: APP_ADDRESSES_FILE, source: `${JSON.stringify(appAddresses(env), null, 2)}\n` })
    },
  }
}
