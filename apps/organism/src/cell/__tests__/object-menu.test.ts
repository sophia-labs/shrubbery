import { CommandRegistryImpl, type Command, type CommandContext, type MenuEntry } from '@shrubbery/nucleus'
import { describe, expect, it } from 'vitest'
import { objectMenuEntries } from '../object-menu.js'

const ctx: CommandContext = {
  selection: null, graphId: 'graph-a', documentId: null, rightPanelMode: 'chat', posture: 'application',
}

const ids = (entries: readonly MenuEntry[]): string[] => entries.map(entry => 'type' in entry ? entry.type : entry.id)

function command(id: string, category: string, extra: Partial<Command> = {}): Command {
  return { id, label: id, category, surfaces: ['context'], run: () => undefined, ...extra }
}

describe('object context menu', () => {
  it('starts with Open, has no headings, and puts Delete last behind a divider', () => {
    const registry = new CommandRegistryImpl()
    // Registration order is deliberately not the menu's order.
    registry.register([
      command('panel.toggle.chat', 'View', { surfaces: ['palette'] }),
      command('document.delete', 'Document', { variant: 'danger' }),
      command('document.history', 'Document'),
      command('document.rename', 'Document'),
      command('files.show-info', 'Files'),
      command('document.open', 'Document'),
      command('document.open-split', 'Document'),
    ])
    expect(ids(objectMenuEntries(registry, ctx))).toEqual([
      'document.open', 'document.open-split', 'divider',
      'document.rename', 'divider',
      'document.history', 'files.show-info', 'divider',
      'document.delete',
    ])
  })

  it('keeps a command it has never heard of, above the destructive ones', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      command('folder.delete', 'Folder', { variant: 'danger' }),
      command('feature.extra', 'Feature'),
    ])
    expect(ids(objectMenuEntries(registry, ctx))).toEqual(['feature.extra', 'divider', 'folder.delete'])
  })
})
