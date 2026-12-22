import { beforeEach, describe, expect, it } from 'vitest'
import { installZenExit } from '../zen-exit.js'

describe('installZenExit', () => {
  beforeEach(() => document.body.replaceChildren())

  it('adds a named button that stays hidden until the pointer moves, and leaves no trace', () => {
    let exits = 0
    const remove = installZenExit(document, () => { exits += 1 })
    const button = document.querySelector<HTMLButtonElement>('button.zen-exit')!
    expect(button.getAttribute('aria-label')).toBe('Exit zen mode')
    // A native button left in the tab order.
    expect(button.hasAttribute('tabindex')).toBe(false)
    expect(button.hasAttribute('data-visible')).toBe(false)

    document.dispatchEvent(new Event('pointermove'))
    expect(button.hasAttribute('data-visible')).toBe(true)

    button.click()
    expect(exits).toBe(1)

    remove()
    expect(document.querySelector('.zen-exit')).toBeNull()
  })
})
