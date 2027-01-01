/** REAL component tests: open dialogs hold the keyboard and give it back. */

import { beforeEach, describe, expect, it } from 'vitest'
import '../mn-document-switcher.js'
import '../mn-export-dialog.js'
import '../mn-shortcuts-dialog.js'
import '../mn-modal.js'
import { deepestActiveElement, tabbableElements } from '../modal-focus.js'
import type { MnDocumentSwitcher } from '../mn-document-switcher.js'
import type { MnExportDialog } from '../mn-export-dialog.js'
import type { MnModal } from '../mn-modal.js'
import type { MnShortcutsDialog } from '../mn-shortcuts-dialog.js'

const tick = () => new Promise(resolve => window.setTimeout(resolve, 0))

function key(target: EventTarget, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

function opener(): HTMLButtonElement {
  const button = document.body.appendChild(document.createElement('button'))
  button.textContent = 'opener'
  button.focus()
  return button
}

async function mount<T extends HTMLElement & { updateComplete: Promise<unknown> }>(tag: string, setup: (el: T) => void): Promise<T> {
  const el = document.createElement(tag) as T
  setup(el)
  document.body.appendChild(el)
  await el.updateComplete
  await tick()
  return el
}

/** Tab past both ends and check focus never leaves `dialog`. */
function expectHeld(dialog: HTMLElement): void {
  const count = tabbableElements(dialog).length
  expect(count).toBeGreaterThan(0)
  for (const shiftKey of [false, true]) {
    for (let step = 0; step <= count; step += 1) {
      const event = key(deepestActiveElement(document)!, 'Tab', { shiftKey })
      expect(event.defaultPrevented).toBe(true)
      expect(tabbableElements(dialog)).toContain(deepestActiveElement(document))
    }
  }
}

describe('modal keyboard', () => {
  beforeEach(() => document.body.replaceChildren())

  it('export: traps Tab, closes on Escape, returns focus', async () => {
    const from = opener()
    const el = await mount<MnExportDialog>('mn-export-dialog', node => { node.open = true; node.htmlContent = '<p>x</p>' })
    el.addEventListener('mn-export-close', () => { el.open = false })
    expectHeld(el.shadowRoot!.querySelector<HTMLElement>('.dialog')!)
    key(deepestActiveElement(document)!, 'Escape')
    await el.updateComplete
    expect(el.open).toBe(false)
    expect(document.activeElement).toBe(from)
  })

  it('command palette: traps Tab, closes on Escape, returns focus, names its highlighted row', async () => {
    const from = opener()
    const el = await mount<MnDocumentSwitcher>('mn-document-switcher', node => {
      node.scope = 'actions'
      node.actions = [{ id: 'a', label: 'Zen Mode', category: 'View', shortcut: 'Mod+\\' }]
      node.open = true
    })
    const input = el.shadowRoot!.querySelector<HTMLInputElement>('.input')!
    expect(deepestActiveElement(document)).toBe(input)
    const active = input.getAttribute('aria-activedescendant')!
    expect(el.shadowRoot!.querySelector(`#${active}`)?.textContent).toContain('Zen Mode')
    expect(el.shadowRoot!.querySelector('.badge.shortcut')!.textContent).not.toContain('Mod')
    expectHeld(el.shadowRoot!.querySelector<HTMLElement>('.container')!)
    key(deepestActiveElement(document)!, 'Escape')
    await el.updateComplete
    expect(el.open).toBe(false)
    expect(document.activeElement).toBe(from)
  })

  it('command palette: a run command finds focus already back where it was', async () => {
    const from = opener()
    const el = await mount<MnDocumentSwitcher>('mn-document-switcher', node => {
      node.scope = 'actions'
      node.actions = [{ id: 'a', label: 'Export', category: 'Document' }]
      node.open = true
    })
    let focusedDuringRun: Element | null = null
    el.addEventListener('mn-document-switcher-run-action', () => { focusedDuringRun = document.activeElement })
    key(deepestActiveElement(document)!, 'Enter')
    expect(focusedDuringRun).toBe(from)
  })

  it('shortcuts dialog: traps Tab and returns focus', async () => {
    const from = opener()
    const el = await mount<MnShortcutsDialog>('mn-shortcuts-dialog', node => {
      node.commands = [{ id: 'a', label: 'Zen Mode', category: 'View', shortcut: 'Mod+\\' }]
      node.open = true
    })
    const dialog = el.shadowRoot!.querySelector<HTMLElement>('.dialog')!
    tabbableElements(dialog)[0]!.focus()
    expectHeld(dialog)
    key(deepestActiveElement(document)!, 'Escape')
    await el.updateComplete
    expect(el.open).toBe(false)
    expect(document.activeElement).toBe(from)
  })

  it('mn-modal: traps Tab across slotted content and returns focus', async () => {
    const from = opener()
    const el = await mount<MnModal>('mn-modal', node => {
      const field = document.createElement('input')
      node.appendChild(field)
      node.open = true
    })
    expectHeld(el.shadowRoot!.querySelector<HTMLElement>('.dialog')!)
    key(deepestActiveElement(document)!, 'Escape')
    await el.updateComplete
    expect(document.activeElement).toBe(from)
  })
})
