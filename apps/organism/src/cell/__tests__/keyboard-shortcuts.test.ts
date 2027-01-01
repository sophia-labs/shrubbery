import { CommandRegistryImpl, type CommandContext } from '@shrubbery/nucleus'
import { afterEach, describe, expect, it } from 'vitest'
import {
  handleLandmarkCycleShortcut,
  handleRegistryDocumentShortcut,
} from '../keyboard-shortcuts.js'

const ctx: CommandContext = {
  selection: { kind: 'document', graphId: 'graph-a', documentId: 'doc-a', title: 'Document A' },
  graphId: 'graph-a',
  documentId: 'doc-a',
  rightPanelMode: 'chat',
  posture: 'application',
}

function dispatchKey(
  target: HTMLElement,
  init: KeyboardEventInit,
  handler: (event: KeyboardEvent) => void,
): KeyboardEvent {
  const listener = (event: Event) => handler(event as KeyboardEvent)
  document.addEventListener('keydown', listener, { capture: true, once: true })
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, ...init })
  target.dispatchEvent(event)
  return event
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('registry document keyboard parity', () => {
  it('executes document.new from Mod+Alt+N using e.code despite an Option-composed key', () => {
    const registry = new CommandRegistryImpl()
    const calls: string[] = []
    registry.register({
      id: 'document.new', label: 'New Document', category: 'Document', shortcut: 'Mod+Alt+N',
      surfaces: ['palette', 'shortcut'], run: () => { calls.push('new') },
    })
    const target = document.body
    const event = dispatchKey(target, {
      key: '˜', code: 'KeyN', metaKey: true, altKey: true,
    }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBe('document.new')
    })

    expect(event.defaultPrevented).toBe(true)
    expect(calls).toEqual(['new'])
  })

  it('executes document.rename from unmodified F2 through the registry', () => {
    const registry = new CommandRegistryImpl()
    const calls: string[] = []
    registry.register({
      id: 'document.rename', label: 'Rename Document', category: 'Document', shortcut: 'F2',
      surfaces: ['context', 'shortcut'], appliesTo: selection => selection?.kind === 'document',
      run: commandCtx => { calls.push(String(commandCtx.documentId)) },
    })
    const event = dispatchKey(document.body, { key: 'F2', code: 'F2' }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBe('document.rename')
    })

    expect(event.defaultPrevented).toBe(true)
    expect(calls).toEqual(['doc-a'])
  })

  it('executes view.zen from Mod+\\ , including from inside the editor, and nothing else while typing', () => {
    const registry = new CommandRegistryImpl()
    const calls: string[] = []
    registry.register({
      id: 'view.zen', label: 'Zen Mode', category: 'View', shortcut: 'Mod+\\',
      surfaces: ['palette', 'shortcut'], run: () => { calls.push('zen') },
    })
    registry.register({
      id: 'document.new', label: 'New Document', category: 'Document', shortcut: 'Mod+Alt+N',
      surfaces: ['palette', 'shortcut'], run: () => { calls.push('new') },
    })
    const editor = document.body.appendChild(document.createElement('input'))
    dispatchKey(document.body, { key: '\\', code: 'Backslash', metaKey: true }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBe('view.zen')
    })
    dispatchKey(editor, { key: '\\', code: 'Backslash', ctrlKey: true }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBe('view.zen')
    })
    dispatchKey(editor, { key: '˜', code: 'KeyN', metaKey: true, altKey: true }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBeNull()
    })
    expect(calls).toEqual(['zen', 'zen'])
  })

  it('opens Version history from Mod+Shift+H, also from inside the editor, ahead of the editor\'s own binding', () => {
    const registry = new CommandRegistryImpl()
    const calls: string[] = []
    registry.register({
      id: 'document.history', label: 'Open Version History', category: 'Document', shortcut: 'Mod+Shift+H',
      surfaces: ['palette', 'context', 'shortcut'], run: () => { calls.push('history') },
    })
    const editor = document.body.appendChild(document.createElement('div'))
    editor.contentEditable = 'true'
    const event = dispatchKey(editor, { key: 'H', code: 'KeyH', ctrlKey: true, shiftKey: true }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBe('document.history')
    })
    // Consumed in the capture phase: the editor never sees the chord (its highlight toggle does not run).
    expect(event.defaultPrevented).toBe(true)
    expect(calls).toEqual(['history'])
  })

  it('does not consume unavailable, repeated, text-entry, contenteditable, or modal shortcuts', () => {
    const registry = new CommandRegistryImpl()
    const calls: string[] = []
    registry.register({
      id: 'document.rename', label: 'Rename Document', category: 'Document', shortcut: 'F2',
      surfaces: ['shortcut'], when: () => false, run: () => { calls.push('rename') },
    })

    const targets = [
      document.body,
      document.body.appendChild(document.createElement('input')),
      document.body.appendChild(Object.assign(document.createElement('div'), { contentEditable: 'true' })),
      document.body.appendChild(document.createElement('section')),
    ]
    targets[3].setAttribute('role', 'dialog')
    for (const [index, target] of targets.entries()) {
      const event = dispatchKey(target, { key: 'F2', code: 'F2', repeat: index === 0 }, key => {
        expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBeNull()
      })
      expect(event.defaultPrevented).toBe(false)
    }
    expect(calls).toEqual([])
  })

  it('does not let a strong create chord stack another prompt over a text input', () => {
    const registry = new CommandRegistryImpl()
    const calls: string[] = []
    registry.register({
      id: 'document.new', label: 'New Document', category: 'Document', shortcut: 'Mod+Alt+N',
      surfaces: ['shortcut'], run: () => { calls.push('new') },
    })
    const input = document.body.appendChild(document.createElement('input'))
    const event = dispatchKey(input, { key: '˜', code: 'KeyN', metaKey: true, altKey: true }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBeNull()
    })
    expect(event.defaultPrevented).toBe(false)
    expect(calls).toEqual([])
  })
})

describe('F6 landmark cycling', () => {
  it('cycles navigation → main → complementary and reverses with Shift+F6', () => {
    const nav = document.body.appendChild(document.createElement('nav'))
    nav.setAttribute('role', 'navigation')
    const navButton = nav.appendChild(document.createElement('button'))
    const main = document.body.appendChild(document.createElement('main'))
    main.setAttribute('role', 'main')
    const aside = document.body.appendChild(document.createElement('aside'))
    aside.setAttribute('role', 'complementary')
    const nestedAside = aside.appendChild(document.createElement('aside'))
    nestedAside.setAttribute('role', 'complementary')
    const asideButton = nestedAside.appendChild(document.createElement('button'))
    const options = { isVisible: () => true }

    let event = dispatchKey(document.body, { key: 'F6', code: 'F6' }, key => {
      expect(handleLandmarkCycleShortcut(key, document.body, document, options)).toBe(nav)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(navButton)

    event = dispatchKey(navButton, { key: 'F6', code: 'F6' }, key => {
      expect(handleLandmarkCycleShortcut(key, document.body, document, options)).toBe(main)
    })
    expect(document.activeElement).toBe(main)
    expect(main.getAttribute('tabindex')).toBe('-1')

    dispatchKey(main, { key: 'F6', code: 'F6' }, key => {
      expect(handleLandmarkCycleShortcut(key, document.body, document, options)).toBe(aside)
    })
    expect(document.activeElement).toBe(asideButton)
    expect(main.hasAttribute('tabindex')).toBe(false)

    dispatchKey(asideButton, { key: 'F6', code: 'F6', shiftKey: true }, key => {
      expect(handleLandmarkCycleShortcut(key, document.body, document, options)).toBe(main)
    })
    expect(document.activeElement).toBe(main)
  })

  it('does not escape an active modal or consume modified/repeated F6', () => {
    const main = document.body.appendChild(document.createElement('main'))
    main.setAttribute('role', 'main')
    const dialog = document.body.appendChild(document.createElement('section'))
    dialog.setAttribute('role', 'dialog')
    const input = dialog.appendChild(document.createElement('input'))
    const cases: KeyboardEventInit[] = [
      { key: 'F6', code: 'F6' },
      { key: 'F6', code: 'F6', metaKey: true },
      { key: 'F6', code: 'F6', altKey: true },
      { key: 'F6', code: 'F6', repeat: true },
    ]
    for (const init of cases) {
      const target = init.metaKey || init.altKey || init.repeat ? document.body : input
      const event = dispatchKey(target, init, key => {
        expect(handleLandmarkCycleShortcut(key, document.body, document, { isVisible: () => true })).toBeNull()
      })
      expect(event.defaultPrevented).toBe(false)
    }
  })
})

describe('keys the surface under the keyboard owns', () => {
  const registry = new CommandRegistryImpl()
  registry.register([
    { id: 'document.rename', label: 'Rename', category: 'Document', shortcut: 'F2', surfaces: ['shortcut'], run: () => undefined },
    { id: 'panel.toggle.graph', label: 'Graph', category: 'View', shortcut: 'Mod+Shift+G', surfaces: ['shortcut'], run: () => undefined },
  ])

  it('leaves F2 to a focused tree row, so the row is renamed and not the open document', () => {
    const row = document.body.appendChild(document.createElement('div'))
    row.setAttribute('role', 'treeitem')
    const event = dispatchKey(row, { key: 'F2', code: 'F2' }, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBeNull()
    })
    expect(event.defaultPrevented).toBe(false)
  })

  it('opens the graph panel while typing, but leaves ⇧⌘G to a whiteboard', () => {
    const chord = { key: 'G', code: 'KeyG', metaKey: true, shiftKey: true }
    dispatchKey(document.body.appendChild(document.createElement('input')), chord, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBe('panel.toggle.graph')
    })
    dispatchKey(document.body.appendChild(document.createElement('sh-whiteboard')), chord, key => {
      expect(handleRegistryDocumentShortcut(key, registry, ctx)).toBeNull()
    })
  })
})
