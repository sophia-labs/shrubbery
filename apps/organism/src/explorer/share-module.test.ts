// @vitest-environment node
import { expect, it } from 'vitest'
import { moduleSupplier, receiveModule } from './share-module.js'

const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
function read(supply: ReturnType<typeof moduleSupplier>) {
  const { port1, port2 } = new MessageChannel()
  const received = receiveModule(port2)
  void supply(port1)
  return received
}

it('compiles once, even for overlapping loads, and keeps separate instances', async () => {
  const response = new Response(bytes)
  const supply = moduleSupplier(async () => WebAssembly.compile(await response.arrayBuffer()))
  const [a, b] = await Promise.all([read(supply), read(supply)])
  expect(a).toBeInstanceOf(WebAssembly.Module)
  expect(b).toBeInstanceOf(WebAssembly.Module)
  expect(new WebAssembly.Instance(a!)).not.toBe(new WebAssembly.Instance(b!))
  // A second load would try to consume the same response twice.
  expect(response.bodyUsed).toBe(true)
  expect(await read(supply)).toBeInstanceOf(WebAssembly.Module)
})

it('can still load after a worker is cancelled', async () => {
  const response = new Response(bytes)
  const supply = moduleSupplier(async () => WebAssembly.compile(await response.arrayBuffer()))
  const { port1, port2 } = new MessageChannel()
  const attempt = supply(port1)
  port2.close()
  await attempt
  expect(response.bodyUsed).toBe(true)
  expect(await read(supply)).toBeInstanceOf(WebAssembly.Module)
})

it('uses the worker loader after a truncated download and retries the next time', async () => {
  const responses = [new Response(bytes.subarray(0, 4)), new Response(bytes)]
  const supply = moduleSupplier(async () => WebAssembly.compile(await responses.shift()!.arrayBuffer()))
  expect(await Promise.all([read(supply), read(supply)])).toEqual([null, null])
  expect(responses).toHaveLength(1)
  expect(await read(supply)).toBeInstanceOf(WebAssembly.Module)
  expect(responses).toHaveLength(0)
})

it('falls back on a real DataCloneError and closes the channel', async () => {
  const { port1, port2 } = new MessageChannel()
  const proxy = new Proxy(await WebAssembly.compile(bytes), {})
  expect(() => structuredClone(proxy)).toThrow()
  const closed = new Promise<void>(resolve => port1.addEventListener('close', () => resolve()))
  const value = receiveModule(port2)
  await moduleSupplier(async () => proxy)(port1)
  expect(await value).toBeNull()
  await closed
})

it('falls back when a worker cannot deserialize a message', async () => {
  const { port1, port2 } = new MessageChannel()
  const closed = new Promise<void>(resolve => port2.addEventListener('close', () => resolve()))
  const result = receiveModule(port2)
  port2.dispatchEvent(new MessageEvent('messageerror'))
  expect(await result).toBeNull()
  await closed
  port1.close()
})
