import { expect, it, vi } from 'vitest'
import { prepareOxigraph } from '../prepare-oxigraph.js'
const init = vi.hoisted(() => vi.fn())
vi.mock('oxigraph', () => ({ default: init }))

it('joins concurrent workspace and room loads, retries one failure and keeps the ready WASM', async () => {
  init.mockRejectedValueOnce(new Error('offline'))
  const first = prepareOxigraph()
  expect(prepareOxigraph()).toBe(first)
  await expect(first).rejects.toThrow('offline')
  const second = prepareOxigraph()
  expect(prepareOxigraph()).toBe(second)
  await second
  expect(prepareOxigraph()).toBe(second)
  expect(init).toHaveBeenCalledTimes(2)
})
