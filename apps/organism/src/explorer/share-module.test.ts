// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { moduleSupplier, receiveModule } from './share-module.js'

const tinyModule = async () => WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))
function read(supply: ReturnType<typeof moduleSupplier>) {
  const { port1, port2 } = new MessageChannel()
  const received = receiveModule(port2)
  void supply(port1)
  return received
}

it('compiles once, even for overlapping loads, but keeps separate instances', async () => {
  const load = vi.fn(tinyModule)
  const supply = moduleSupplier(load)
  const [a, b] = await Promise.all([read(supply), read(supply)])
  expect(a).toBeInstanceOf(WebAssembly.Module)
  expect(b).toBeInstanceOf(WebAssembly.Module)
  expect(new WebAssembly.Instance(a!)).not.toBe(new WebAssembly.Instance(b!))
  expect(await read(supply)).toBeInstanceOf(WebAssembly.Module)
  expect(load).toHaveBeenCalledOnce()
})

it('can still load after a worker is cancelled', async () => {
  const load = vi.fn(tinyModule)
  const supply = moduleSupplier(load)
  const { port1, port2 } = new MessageChannel()
  const attempt = supply(port1)
  port2.close()
  await attempt
  expect(await read(supply)).toBeInstanceOf(WebAssembly.Module)
  expect(load).toHaveBeenCalledOnce()
})

it('uses the worker loader after a failed download and retries the next time', async () => {
  const load = vi.fn(tinyModule).mockRejectedValueOnce(Error('connection interrupted'))
  const supply = moduleSupplier(load)
  expect(await Promise.all([read(supply), read(supply)])).toEqual([null, null])
  expect(await read(supply)).toBeInstanceOf(WebAssembly.Module)
  expect(load).toHaveBeenCalledTimes(2)
})

it('falls back when a browser cannot clone the module', async () => {
  const postMessage = vi.fn().mockImplementationOnce(() => { throw Error('DataCloneError') })
  const close = vi.fn()
  const supply = moduleSupplier(tinyModule)
  await supply({ postMessage, close } as unknown as MessagePort)
  expect(postMessage).toHaveBeenLastCalledWith(null)
  expect(close).toHaveBeenCalledOnce()
})

it('falls back when a worker cannot deserialize the module', async () => {
  const close = vi.fn()
  const port = { close } as unknown as MessagePort
  const ready = receiveModule(port)
  port.onmessageerror?.({} as MessageEvent)
  expect(await ready).toBeNull()
  expect(close).toHaveBeenCalledOnce()
})
