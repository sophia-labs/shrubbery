/**
 * The app's chords, in one table. A surface prints a key from here and a
 * handler reads the same entry, so a printed key cannot be left unbound
 * (shell-shortcuts.test.ts holds the two together). Editor chords live in
 * nucleus's EDITOR_SHORTCUTS.
 */

import { EDITOR_SHORTCUTS, t as msg } from '@shrubbery/nucleus'
import type { MnDocumentSwitcherScope, MnShortcutCommand } from '@shrubbery/components'

/**
 * Registry commands with a key. Chat, Wires and Comments have none: ⇧⌘C is the
 * editor's citation, ⇧⌘. adds a comment, and ⇧⌘W closes a browser window.
 */
export const COMMAND_SHORTCUTS = {
  'app.switcher': 'Mod+Shift+O',
  'panel.toggle.graph': 'Mod+Shift+G',
  'panel.toggle.inspector': 'Mod+Shift+I',
  'view.zen': 'Mod+\\',
  'view.shortcuts': 'Mod+/',
  'document.new': 'Mod+Alt+N',
  'document.history': 'Mod+Shift+H',
  'document.rename': 'F2',
} as const

/** The key a focused tree row answers to; a hint beside "Open", not a global chord. */
export const OPEN_ROW_SHORTCUT = 'Enter'

/** App keys that no registry command carries. */
export const APP_KEY_SHORTCUTS: readonly MnShortcutCommand[] = [
  { id: 'keys.palette', get label() { return msg('Command palette') }, category: 'Go', shortcut: 'Mod+K' },
  { id: 'keys.switcher', get label() { return msg('Search graph') }, category: 'Go', shortcut: 'Mod+O' },
  { id: 'keys.landmarks', get label() { return msg('Move focus between areas') }, category: 'Go', shortcut: 'F6' },
  { id: 'keys.tts-toggle', get label() { return msg('Read aloud: play or pause') }, category: 'Read aloud', shortcut: 'Mod+L' },
  { id: 'keys.tts-start', get label() { return msg('Read aloud from the beginning') }, category: 'Read aloud', shortcut: 'Mod+Shift+L' },
  { id: 'keys.tts-stop', get label() { return msg('Stop reading aloud') }, category: 'Read aloud', shortcut: 'Mod+Alt+L' },
]

type Keys = Pick<KeyboardEvent, 'altKey' | 'code' | 'ctrlKey' | 'defaultPrevented' | 'key' | 'metaKey' | 'repeat' | 'shiftKey'>

export function shouldOpenDocumentSwitcher(event: Keys): MnDocumentSwitcherScope | null {
  if (event.defaultPrevented || event.repeat) return null
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return null
  const key = event.key.toLowerCase()
  if (key === 'o') return 'all'
  if (key === 'k') return 'actions'
  return null
}

export function shouldOpenShortcutsDialog(event: Keys): boolean {
  if (event.defaultPrevented) return false
  return (event.metaKey || event.ctrlKey) && event.key === '/'
}

export function readAloudKey(event: Keys): 'toggle' | 'start' | 'stop' | null {
  if (!(event.metaKey || event.ctrlKey)) return null
  if (event.code !== 'KeyL' && event.key.toLowerCase() !== 'l') return null
  if (event.altKey) return 'stop'
  return event.shiftKey ? 'start' : 'toggle'
}

/**
 * Every row of the Keyboard Shortcuts page: the registry's keys, then the
 * editor's and the app's. A key already shown for a registry command is not
 * listed again (the app's handler runs first and wins it).
 */
export function shortcutHelpRows(fromRegistry: readonly MnShortcutCommand[]): MnShortcutCommand[] {
  const shown = new Set(fromRegistry.map(command => command.shortcut.toLowerCase()))
  const extra = [...EDITOR_SHORTCUTS, ...APP_KEY_SHORTCUTS]
    .filter(entry => !shown.has(entry.shortcut.toLowerCase()))
    .map(entry => ({ id: entry.id, label: entry.label, category: entry.category, shortcut: entry.shortcut }))
  return [...fromRegistry, ...extra]
}
