import { Store } from 'oxigraph'
import { expect, it } from 'vitest'
import { prepareOxigraph } from '../prepare-oxigraph.js'
import { readyOnce } from '../../ready-once.js'

it('joins concurrent workspace and room loads and preserves a store across later opens', async () => {
  const first = prepareOxigraph()
  expect(prepareOxigraph()).toBe(first)
  await first
  const store = new Store()
  store.update('INSERT DATA { <urn:book> <urn:title> "Plays" }')
  expect(prepareOxigraph()).toBe(first)
  await prepareOxigraph()
  expect(store.query('ASK { <urn:book> <urn:title> "Plays" }')).toBe(true)
})

it('retries a failed WebAssembly compilation on the next load', async () => {
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
  let body = bytes.subarray(0, 3)
  const load = readyOnce(() => WebAssembly.compile(body))
  const first = load()
  expect(load()).toBe(first)
  await expect(first).rejects.toThrow()
  body = bytes
  const second = load()
  expect(load()).toBe(second)
  await expect(second).resolves.toBeInstanceOf(WebAssembly.Module)
  expect(load()).toBe(second)
})
