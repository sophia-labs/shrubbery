import configuredModule from './reader-module.js'
import { moduleSupplier } from './share-module.js'

// Only compile on the first explicit import, spelling check or query.
// WebKit can fetch the same immutable asset again in each worker.
const moduleUrl = configuredModule
const supply = moduleUrl && typeof globalThis.WebAssembly?.compileStreaming === 'function'
  ? moduleSupplier(() => WebAssembly.compileStreaming(fetch(moduleUrl)))
  : undefined

// Imports and query tabs have separate cancellation and memory lifetimes.
// A file-only build replaces this factory with a self-contained module.
export function startWorker(needsIndex = true): Worker {
  const worker = new Worker(new URL('./local-worker.js', import.meta.url), { type: 'module' })
  if (needsIndex && supply && typeof MessageChannel !== 'undefined') {
    const { port1, port2 } = new MessageChannel()
    worker.postMessage({ modulePort: port2 }, [port2])
    void supply(port1)
  }
  return worker
}
