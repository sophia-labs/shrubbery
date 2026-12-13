/** The quiet "waking" line: silent for a short wake, one line for a long one, gone when the last reason is. */
import { describe, expect, it } from 'vitest'
import { createWakeLine, WAKE_TEXT } from '../wake-line.js'

describe('wake line', () => {
  it('shows after its delay, not before, and goes with the last reason', async () => {
    const line = createWakeLine({ showAfterMs: 30 })
    try {
      line.set('socket', true)
      expect(line.visible()).toBe(false)
      await new Promise(r => setTimeout(r, 60))
      expect(line.visible()).toBe(true)
      expect(document.querySelector('[data-wake-line]')?.textContent).toBe(WAKE_TEXT)
      line.set('journal', true); line.set('socket', false)
      expect(line.visible()).toBe(true)
      line.set('journal', false)
      expect(line.visible()).toBe(false)
      expect(document.querySelector('[data-wake-line]')).toBeNull()
    } finally { line.destroy() }
  })

  it('a wake that ends quickly shows nothing', async () => {
    const line = createWakeLine({ showAfterMs: 50 })
    line.set('activation', true); line.set('activation', false)
    await new Promise(r => setTimeout(r, 80))
    expect(document.querySelector('[data-wake-line]')).toBeNull()
    line.destroy()
  })
})
