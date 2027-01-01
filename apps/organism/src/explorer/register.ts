import { SOPHIA_APPS } from '@shrubbery/components/app-registry'
import type { ShellExtensionHost } from '../cell/shell-extensions.js'

export function register(host: ShellExtensionHost): void {
  const { id, icon, label, description, stage } = SOPHIA_APPS.explorer!
  host.addRoute({
    id,
    icon,
    label,
    description,
    ...(stage ? { stage } : {}),
    async mount(element, context) {
      const { mount } = await import('./mount.js')
      return mount(element, context)
    },
  })
}
