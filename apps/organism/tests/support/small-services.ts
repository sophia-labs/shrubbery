/**
 * Small real programs for a scratch gardend to run as its services, each with the manifest gardend reads. Every one is a
 * node process gardend starts, supervises and stops; none reaches beyond this computer.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PROGRAM = `
import { createServer } from 'node:http'
console.log('hello from ' + process.env.GARDEN_SERVICE_ID)
if (process.argv[2] === 'needs-owner') { console.error('needs-owner: It needs a model key.'); process.exit(78) }
createServer((request, response) => { response.writeHead(process.argv[2] === 'silent' ? 503 : 200); response.end('{}') })
  .listen(Number(process.env.PORT), '127.0.0.1')
process.on('SIGTERM', () => process.exit(0))
`

/** vehicle: on and healthy. choreograph: off, and asks for graphs. orchard: needs its owner. tides: cannot run here. */
export function writeSmallServices(dir: string): void {
  const write = (id: string, manifest: Record<string, unknown>, mode = 'healthy'): void => {
    mkdirSync(join(dir, id), { recursive: true })
    writeFileSync(join(dir, id, 'program.mjs'), PROGRAM)
    writeFileSync(join(dir, id, 'service.json'), JSON.stringify({ serviceId: id, command: process.execPath, args: ['program.mjs', mode], workingDir: '.', healthPath: '/health', ...manifest }))
  }
  write('vehicle', {})
  write('choreograph', { autostart: false, requestsGrant: 'compute' })
  write('orchard', {}, 'needs-owner')
  write('tides', { displayName: 'Tides', requires: { node: '99.0' }, command: 'node' })
}

/** A token of a member of this profile: reads everything, administers nothing. */
export function memberToken(bin: string, profileDir: string): string {
  const said = JSON.parse(execFileSync(bin, ['token', 'create', '--label', 'a member', '--grant', 'member', '--profile', profileDir, '--json'], { encoding: 'utf8' })) as { token?: string; secret?: string }
  const token = said.token ?? said.secret
  if (!token) throw new Error(`gardend token create answered ${Object.keys(said).join(', ')}`)
  return token
}
