// A notebook asks the reader for a credential. Keep the set of possible
// receivers closed even if a document, URL, saved query or title looks like
// another server. No excerpt, answer or access token enters the template.
const hosts = new Set([
  'api.garden.sophia-labs.com',
  'sophia-edge-staging.2026-10-30-aws-exit.workers.dev',
])

function trusted(origin: string) {
  return origin.startsWith('https://') && hosts.has(origin.slice(8))
}

export function rdfEndpoint(gateway: string, owner: string, graphId: string) {
  const origin = gateway.replace(/\/$/, '')
  if (
    !trusted(origin) ||
    !/^(user|organization|agent|service):[A-Za-z0-9._@:-]{1,192}$/.test(owner) ||
    owner.startsWith('service:legacy-public:') ||
    !/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(graphId)
  )
    return
  const path = '/o/' + owner + '/g/' + graphId + '/sparql'
  return origin + path
}
