/**
 * Hosted chat on the ride client (cloud-4 choreograph-port.md section 2.2).
 *
 * The ride client composes `${base}/g/${graph}/sessions...`. On the front door the base is owner-scoped,
 * `https://api.<host>/o/{owner}`, so a graph's chat lives under the same owner path as every other graph route. The
 * shell already knows that owner through the graph's own base URL (`/o/{owner}/g/{graph}`); the chat's base is that with
 * its `/g/{graph}` tail taken off.
 */

/** `https://api.example.test/o/user%3Aabc/g/notes` and `notes` give `https://api.example.test/o/user%3Aabc`. */
export function rideBaseFromGraphBase(graphBaseUrl: string, graphId: string): string {
  const tail = `/g/${encodeURIComponent(graphId)}`
  const base = graphBaseUrl.replace(/\/+$/, '')
  if (!base.endsWith(tail)) {
    throw new Error(`Hosted chat: ${graphBaseUrl} is not the owner-scoped base of graph ${graphId}`)
  }
  return base.slice(0, base.length - tail.length)
}
