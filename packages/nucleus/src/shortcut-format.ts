/**
 * The one place a shortcut string (`Mod+Shift+F`) becomes what a person reads.
 *
 * Tables declare chords with `Mod`, `Shift`, `Alt` and `Ctrl`; every surface
 * that prints one goes through here: `⇧⌘F` on a Mac (Apple's order, control,
 * option, shift, command), `Ctrl+Shift+F` elsewhere. Text that is already
 * formatted passes through unchanged.
 */

export type ShortcutPlatform = 'auto' | 'mac' | 'windows' | 'linux' | 'other'

export function currentShortcutPlatform(): Exclude<ShortcutPlatform, 'auto'> {
  if (typeof navigator === 'undefined') return 'other'
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    ?? navigator.platform
    ?? ''
  const text = platform.toLowerCase()
  if (text.includes('mac') || text.includes('iphone') || text.includes('ipad')) return 'mac'
  if (text.includes('win')) return 'windows'
  if (text.includes('linux')) return 'linux'
  return 'other'
}

const MAC_MODIFIERS: Readonly<Record<string, readonly [order: number, glyph: string]>> = {
  ctrl: [0, '⌃'], control: [0, '⌃'],
  alt: [1, '⌥'], option: [1, '⌥'], opt: [1, '⌥'],
  shift: [2, '⇧'],
  mod: [3, '⌘'], cmd: [3, '⌘'], meta: [3, '⌘'],
}

const OTHER_MODIFIERS: Readonly<Record<string, string>> = {
  mod: 'Ctrl', cmd: 'Ctrl', meta: 'Ctrl', ctrl: 'Ctrl', control: 'Ctrl',
  alt: 'Alt', option: 'Alt', opt: 'Alt', shift: 'Shift',
}

const ARROWS: Readonly<Record<string, string>> = {
  arrowup: '↑', up: '↑', arrowdown: '↓', down: '↓',
  arrowleft: '←', left: '←', arrowright: '→', right: '→',
}

function parts(shortcut: string): string[] {
  return shortcut.split('+').map(part => part.trim()).filter(Boolean)
}

export function formatShortcutLabel(shortcut: string, platform: ShortcutPlatform = 'auto'): string {
  const actual = platform === 'auto' ? currentShortcutPlatform() : platform
  if (actual !== 'mac') {
    return parts(shortcut)
      .map(part => OTHER_MODIFIERS[part.toLowerCase()] ?? ARROWS[part.toLowerCase()] ?? part)
      .join('+')
  }
  const modifiers: Array<readonly [number, string]> = []
  const keys: string[] = []
  for (const part of parts(shortcut)) {
    const key = part.toLowerCase()
    const modifier = MAC_MODIFIERS[key]
    if (modifier) modifiers.push(modifier)
    else if (key === 'enter' || key === 'return') keys.push('↵')
    else keys.push(ARROWS[key] ?? (part.length === 1 ? part.toUpperCase() : part))
  }
  return [...modifiers].sort((a, b) => a[0] - b[0]).map(([, glyph]) => glyph).join('') + keys.join('')
}

/** The value `aria-keyshortcuts` wants: `Meta+Shift+F` or `Control+Shift+F`, never `Mod`. */
export function ariaKeyShortcuts(shortcut: string, platform: ShortcutPlatform = 'auto'): string {
  const actual = platform === 'auto' ? currentShortcutPlatform() : platform
  return parts(shortcut)
    .map((part) => {
      const key = part.toLowerCase()
      if (key === 'mod') return actual === 'mac' ? 'Meta' : 'Control'
      if (key === 'ctrl') return 'Control'
      return part
    })
    .join('+')
}

/**
 * For a whole translated sentence that carries Mac glyphs (`Find (⌘F)`):
 * unchanged on a Mac, `Ctrl+` and `Shift+` elsewhere.
 */
export function localizeShortcutGlyphs(text: string, platform: ShortcutPlatform = 'auto'): string {
  const actual = platform === 'auto' ? currentShortcutPlatform() : platform
  if (actual === 'mac') return text
  return text.replace(/⌘⇧/g, 'Ctrl+Shift+').replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+')
}
