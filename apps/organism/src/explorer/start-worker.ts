// Imports and query tabs have separate cancellation and memory lifetimes.
// A file-only build replaces this factory with a self-contained module.
export function startWorker(): Worker {
  return new Worker(new URL('./local-worker.js', import.meta.url), { type: 'module' })
}
