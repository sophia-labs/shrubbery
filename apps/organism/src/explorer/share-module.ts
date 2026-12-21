/** Share code, never a WebAssembly instance. The worker still owns all
 * memory, its graph and the immutable result of the current query. */
export function moduleSupplier(load: () => Promise<WebAssembly.Module>) {
  let code: Promise<WebAssembly.Module> | undefined
  return async (port: MessagePort) => {
    try {
      // A failed fetch must not poison the next import for this tab.
      code ??= load().catch(error => {
        code = undefined
        throw error
      })
      port.postMessage(await code)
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
