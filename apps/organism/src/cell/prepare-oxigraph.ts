import * as Oxigraph from 'oxigraph'
import { readyOnce } from '../ready-once.js'

/** One copy per JS realm. Workspaces belonging to several owners can open
 * concurrently on Home. They must not initialize the same wasm-bindgen
 * module twice, replacing the memory under a store created by the first.
 * Node has a synchronous entry point. A failed load remains retryable. */
export const prepareOxigraph = readyOnce(async () => {
  const init = (Oxigraph as unknown as { readonly default?: unknown }).default
  if (typeof init === 'function') await (init as () => Promise<unknown>)()
})
