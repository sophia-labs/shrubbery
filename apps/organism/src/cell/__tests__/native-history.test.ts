// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { installNativeHistory, type HistoryDirection } from '../native-history.js'

function fixture(hostname = '127.0.0.1') {
  const root = Object.assign(new EventTarget(), { __TAURI_INTERNALS__: {}, location: { hostname } })
  const moves: HistoryDirection[] = []
  const stop = installNativeHistory(root as unknown as Window, direction => moves.push(direction))
  const send = (key: string, init: KeyboardEventInit = {}) =>
    root.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, cancelable: true, ...init }))
  const menu = (detail: string) => root.dispatchEvent(new CustomEvent('sophia-history', { detail, cancelable: true }))
  return { moves, stop, send, menu }
}

describe('Windows document history', () => {
  it('consumes native back and forward, including at the beginning of a pane', () => {
    const { moves, send, menu, stop } = fixture()
    expect(send('ArrowLeft')).toBe(false)
    expect(send('ArrowRight')).toBe(false)
    expect(menu('back')).toBe(false)
    expect(menu('forward')).toBe(false)
    expect(menu('unknown')).toBe(true)
    expect(send('ArrowLeft', { repeat: true })).toBe(false)
    expect(send('ArrowLeft', { ctrlKey: true })).toBe(true)
    expect(send('ArrowLeft', { altKey: false })).toBe(true)
    expect(send('ArrowLeft', { isComposing: true })).toBe(true)
    expect(send('ArrowUp')).toBe(true)
    stop()
    expect(menu('back')).toBe(true)
    expect(send('ArrowRight')).toBe(true)
    expect(moves).toEqual(['back', 'forward', 'back', 'forward'])
  })

  it('leaves hosted history alone, including in a native window', () => {
    const { send, menu, moves } = fixture('garden.sophia-labs.com')
    expect(send('ArrowLeft')).toBe(true)
    expect(menu('back')).toBe(true)
    expect(moves).toEqual([])
  })
})
