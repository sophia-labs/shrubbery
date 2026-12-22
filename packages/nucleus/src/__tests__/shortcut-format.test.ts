import { describe, expect, it } from 'vitest'
import { ariaKeyShortcuts, formatShortcutLabel, localizeShortcutGlyphs } from '../shortcut-format.js'

describe('printed shortcuts', () => {
  it('uses Apple glyphs in Apple order on a Mac and words elsewhere', () => {
    expect(formatShortcutLabel('Mod+Shift+C', 'mac')).toBe('⇧⌘C')
    expect(formatShortcutLabel('Ctrl+Alt+Shift+C', 'mac')).toBe('⌃⌥⇧C')
    expect(formatShortcutLabel('Mod+Shift+C', 'windows')).toBe('Ctrl+Shift+C')
    expect(formatShortcutLabel('Alt+Shift+Up', 'mac')).toBe('⌥⇧↑')
    expect(formatShortcutLabel('Cmd+Opt+L', 'mac')).toBe('⌥⌘L')
    expect(formatShortcutLabel('Cmd+Opt+L', 'windows')).toBe('Ctrl+Alt+L')
  })

  it('passes already formatted text through', () => {
    expect(formatShortcutLabel('⌘I', 'mac')).toBe('⌘I')
    expect(formatShortcutLabel('Ctrl+I', 'linux')).toBe('Ctrl+I')
  })

  it('gives assistive technology key names, never Mod', () => {
    expect(ariaKeyShortcuts('Mod+B', 'mac')).toBe('Meta+B')
    expect(ariaKeyShortcuts('Mod+B', 'windows')).toBe('Control+B')
  })

  it('rewrites Mac glyphs inside a sentence on other platforms', () => {
    expect(localizeShortcutGlyphs('New folder (⌘⇧N)', 'windows')).toBe('New folder (Ctrl+Shift+N)')
    expect(localizeShortcutGlyphs('Find (⌘F)', 'mac')).toBe('Find (⌘F)')
  })
})
