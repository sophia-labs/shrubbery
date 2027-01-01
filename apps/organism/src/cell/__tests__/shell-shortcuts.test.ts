/**
 * Every shortcut the UI prints has exactly one handler, and every bound chord is
 * printed. Read from the real tables and the real predicates the app's listeners
 * call; main.ts and the toolbar are read as source so a key typed by hand there
 * fails here.
 */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CommandRegistryImpl, EDITOR_SHORTCUTS, type CommandContext } from '@shrubbery/nucleus'
import { describe, expect, it } from 'vitest'
import { handleLandmarkCycleShortcut, registryDocumentShortcutId } from '../keyboard-shortcuts.js'
import {
  APP_KEY_SHORTCUTS,
  COMMAND_SHORTCUTS,
  readAloudKey,
  shortcutHelpRows,
  shouldOpenDocumentSwitcher,
  shouldOpenShortcutsDialog,
} from '../shell-shortcuts.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const source = (path: string): string => readFileSync(resolve(HERE, path), 'utf8')

const ctx: CommandContext = {
  selection: null, graphId: 'graph-a', documentId: 'doc-a', rightPanelMode: 'chat', posture: 'application',
}

const registry = new CommandRegistryImpl()
registry.register(Object.entries(COMMAND_SHORTCUTS).map(([id, shortcut]) => ({
  id, label: id, category: 'View', shortcut, surfaces: ['shortcut'] as const, run: () => undefined,
})))

/** The keystroke a declared chord describes (Mod is Command here; Control takes the same path). */
function press(chord: string): KeyboardEvent {
  const tokens = chord.split('+')
  const key = tokens.at(-1)!
  const has = (name: string): boolean => tokens.slice(0, -1).includes(name)
  return new KeyboardEvent('keydown', {
    key: /^[a-z]$/i.test(key) && !has('Shift') ? key.toLowerCase() : key,
    code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === '\\' ? 'Backslash' : key === '.' ? 'Period' : key,
    metaKey: has('Mod'), shiftKey: has('Shift'), altKey: has('Alt'), cancelable: true,
  })
}

/** Which of the app's document-level listeners would take this keystroke. */
function claimants(chord: string): string[] {
  const found: string[] = []
  const id = registryDocumentShortcutId(press(chord), registry, ctx)
  if (id) found.push(id)
  const scope = shouldOpenDocumentSwitcher(press(chord))
  if (scope) found.push(scope === 'all' ? 'keys.switcher' : 'keys.palette')
  if (shouldOpenShortcutsDialog(press(chord))) found.push('view.shortcuts')
  const readAloud = readAloudKey(press(chord))
  if (readAloud) found.push(`keys.tts-${readAloud}`)
  const empty = document.createElement('div')
  const landmark = press(chord)
  handleLandmarkCycleShortcut(landmark, empty, document)
  if (landmark.defaultPrevented) found.push('keys.landmarks')
  return found
}

const PRINTED = [
  ...Object.entries(COMMAND_SHORTCUTS).map(([id, shortcut]) => ({ id, shortcut })),
  ...APP_KEY_SHORTCUTS.map(({ id, shortcut }) => ({ id, shortcut })),
]

describe('printed shortcuts and their handlers', () => {
  it.each(PRINTED)('$shortcut has exactly one handler: $id', ({ id, shortcut }) => {
    expect(claimants(shortcut)).toEqual([id])
  })

  it('leaves the editor its chords, save History taking the highlight chord', () => {
    const taken = EDITOR_SHORTCUTS
      .filter(entry => entry.shortcut.startsWith('Mod+'))
      .filter(entry => claimants(entry.shortcut).length > 0)
      .map(entry => entry.id)
    expect(taken).toEqual(['editor.highlight'])
  })

  it('lists every bound chord on the shortcuts page, each once', () => {
    const rows = shortcutHelpRows(Object.entries(COMMAND_SHORTCUTS).map(([id, shortcut]) => (
      { id, shortcut, label: id, category: 'View' }
    )))
    const chords = rows.map(row => row.shortcut.toLowerCase())
    expect(chords.filter((chord, index) => chords.indexOf(chord) !== index)).toEqual([])
    for (const { shortcut } of PRINTED) expect(chords).toContain(shortcut.toLowerCase())
    // ⇧⌘H opens History, so Highlight must not claim it.
    expect(rows.map(row => row.id)).not.toContain('editor.highlight')
    // The chords the panels gave up show what they really do.
    expect(rows.map(row => row.id)).toEqual(expect.arrayContaining(['editor.citation', 'editor.comment']))
  })

  it('has every command key in main.ts come from the table', () => {
    const main = source('../../main.ts')
    expect(main.match(/shortcut: ['"`].*/g) ?? []).toEqual([])
    for (const id of Object.keys(COMMAND_SHORTCUTS)) {
      expect(main, `${id} is in the table but no command prints it`).toContain(`COMMAND_SHORTCUTS['${id}']`)
    }
  })

  it('prints no toolbar or outline key that nothing handles', () => {
    const known = new Set([...PRINTED, ...EDITOR_SHORTCUTS].map(entry => entry.shortcut.replace('Arrow', '')))
    for (const file of ['mn-editor-toolbar.ts', 'mn-document-outline.ts']) {
      const text = source(`../../../../../packages/components/src/${file}`)
      const chords = [...text.matchAll(/shortcut(?:=\$\{|: )([^\n}]*)/g)]
        .flatMap(match => [...match[1]!.matchAll(/'(Mod\+[^']+|Alt\+[^']+)'/g)].map(chord => chord[1]!))
      expect(chords.filter(chord => !known.has(chord)), file).toEqual([])
    }
  })
})
