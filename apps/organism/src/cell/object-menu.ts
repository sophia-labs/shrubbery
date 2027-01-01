/**
 * The context menu of a thing (document, folder, file): its own verbs, in the
 * order a person looks for them. Open first; anything that destroys is last,
 * behind a divider. No category headings, and nothing about the window.
 */

import type { CommandContext, CommandRegistry, MenuEntry, MenuItemEntry } from '@shrubbery/nucleus'

const GROUPS: readonly (readonly string[])[] = [
  ['document.open', 'document.open-split', 'document.pin', 'document.unpin',
    'folder.open', 'folder.expand', 'files.open-folder', 'artifact.open'],
  ['folder.new-document', 'folder.new-folder', 'document.rename', 'folder.rename', 'document.move', 'folder.move',
    'artifact.import-document', 'document.export'],
  ['document.history', 'document.inspect', 'artifact.inspect', 'files.show-info'],
]

export function objectMenuEntries(registry: Pick<CommandRegistry, 'toMenuEntries'>, ctx: CommandContext): MenuEntry[] {
  const items = registry.toMenuEntries(ctx, 'context').filter((entry): entry is MenuItemEntry => !('type' in entry))
  const known = new Set(GROUPS.flat())
  const safe = items.filter(item => item.variant !== 'danger')
  const groups = GROUPS.map(ids => ids.flatMap(id => safe.filter(item => item.id === id)))
  groups.push(safe.filter(item => !known.has(item.id)), items.filter(item => item.variant === 'danger'))
  return groups.filter(group => group.length > 0)
    .flatMap((group, index): MenuEntry[] => index === 0 ? group : [{ type: 'divider' }, ...group])
}
