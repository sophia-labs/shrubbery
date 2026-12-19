import type { ShellExtensionHost } from '../cell/shell-extensions.js'

export function register(host: ShellExtensionHost): void {
  host.addRoute({
    id: 'explorer',
    icon: 'network',
    label: 'Explorer',
    description: 'Map relationships, trace paths and query RDF in this workspace.',
    stage: 'preview',
    async mount(element, context) {
      const { mount } = await import('./mount.js')
      return mount(element, context)
    },
  })
}
