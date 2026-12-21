/** Join concurrent loads. A failure clears only this attempt. Keep successful
 * modules and their memory alive while the workspace holds references. */
export function readyOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let ready: Promise<T> | undefined
  return () => ready ??= Promise.resolve().then(load).catch(error => {
    ready = undefined
    throw error
  })
}
