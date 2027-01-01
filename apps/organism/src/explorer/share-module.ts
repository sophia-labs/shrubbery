import { readyOnce } from '../ready-once.js'

/** Share code, never a WebAssembly instance. The worker still owns all
 * memory, its graph and the immutable result of the current query. */
export function moduleSupplier(load: () => Promise<WebAssembly.Module>) {
  const module = readyOnce(load)
  return async (port: MessagePort) => {
    try {
      port.postMessage(await module())
    } catch {
      // Older browsers can also refuse to clone a compiled module. Fall
      // back to the worker's normal loader, including its error reporting.
      port.postMessage(null)
    } finally {
      port.close()
    }
  }
}

export function receiveModule(port: MessagePort): Promise<WebAssembly.Module | null> {
  return new Promise(resolve => {
    function done(module: WebAssembly.Module | null) {
      port.close()
      resolve(module)
    }
    port.onmessage = event => done(event.data)
    port.onmessageerror = () => done(null)
  })
}
