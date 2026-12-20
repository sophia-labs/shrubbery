/**
 * check-links.ts — every link and asset the built page names, resolved.
 *
 *   pnpm check:links            # offline: same-page anchors and files in dist/
 *   pnpm check:links --online   # also fetch each external link (HEAD, then GET)
 *   pnpm check:links --published  # compare deployed HTML and installer on both public domains
 *
 * An external link must be a value in site.config.json (so it is configuration,
 * changeable at deploy time); anything else fails. Exit 1 on any failure.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveConfig } from '../src/config.ts'
import { APP_DIR } from './install-script.ts'

const DIST = join(APP_DIR, 'dist')
const online = process.argv.includes('--online')
const html = readFileSync(join(DIST, 'index.html'), 'utf8')
const config = resolveConfig(JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8')), process.env)
const configured = new Set<string>([config.installScriptUrl, `${config.origin}/`, ...Object.values(config.links).filter((v): v is string => v !== null)])

const unescape = (v: string): string => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const refs = [...html.matchAll(/\s(href|src)="([^"]+)"/g)].map((m) => ({ attr: m[1], url: unescape(m[2]) }))
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
let failed = 0
const report = (ok: boolean, kind: string, url: string, note = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${kind.padEnd(13)} ${url}${note ? `  ${note}` : ''}`)
}

for (const { url } of refs) {
  if (url.startsWith('#')) report(ids.has(url.slice(1)), 'anchor', url)
  else if (url.startsWith('/')) report(existsSync(join(DIST, url === '/' ? 'index.html' : url.split(/[?#]/)[0])), 'file', url)
  else if (url.startsWith('mailto:')) report(true, 'configuration', url, '(contactEmail)')
  else if (/^https:/.test(url)) {
    if (!configured.has(url)) { report(false, 'external', url, 'not a site.config.json value'); continue }
    if (!online) { report(true, 'configuration', url, '(not fetched; --online fetches)'); continue }
    let status = 0
    try {
      status = (await fetch(url, { method: 'HEAD', redirect: 'follow' })).status
      if (status >= 400) status = (await fetch(url, { redirect: 'follow' })).status
    } catch (error) {
      report(false, 'configuration', url, String(error))
      continue
    }
    report(status < 400, 'configuration', url, `HTTP ${status}`)
  } else report(false, 'unknown', url)
}
// A default fetch advertises */*. The edge can serve that request the
// original bytes while appending a script to an HTML navigation.
if (process.argv.includes('--published')) {
  const installer = readFileSync(join(DIST, 'install.sh'))
  for (const host of ['sophia-labs.com', 'www.sophia-labs.com']) {
    for (const path of ['/', '/?view=reader', '/index.html', '/install.sh']) {
      const url = new URL(path, 'https://' + host)
      const page = path !== '/install.sh'
      const response = await fetch(url, {
        headers: { Accept: page ? 'text/html,application/xhtml+xml,*/*;q=0.8' : '*/*' },
        signal: AbortSignal.timeout(30000),
      })
      const bytes = Buffer.from(await response.arrayBuffer())
      const expected = page ? Buffer.from(html) : installer
      const unmodified = /\bno-transform\b/i.test(response.headers.get('cache-control') ?? '')
      const correct = response.status === 200 && new URL(response.url).origin === url.origin &&
        bytes.equals(expected) && (!page || unmodified)
      report(correct, 'published', url.toString(),
        'HTTP ' + response.status + ', identical bytes ' + bytes.equals(expected) +
        (page ? ', no-transform ' + unmodified : ''))
    }
  }
}
// The install command's URL is text, not a link: report it as configuration too.
report(true, 'configuration', config.installScriptUrl, '(the install command; served from dist/install.sh at deploy)')
console.log(failed ? `${failed} failed` : `all ${refs.length + 1} resolved or configuration`)
process.exit(failed ? 1 : 0)
