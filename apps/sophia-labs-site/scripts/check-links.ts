/**
 * check-links.ts — every link and asset the built page names, resolved.
 *
 *   pnpm check:links            # offline: same-page anchors and files in dist/
 *   pnpm check:links --online   # also fetch each external link (HEAD, then GET)
 *   pnpm check:links --published  # verify pages, reader, offline download and installer on both public domains
 *
 * An external link must be a value in site.config.json (so it is configuration,
 * changeable at deploy time) or the address of a source the reader's own
 * examples cite (src/sources.ts); anything else fails. Exit 1 on any failure.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveConfig } from '../src/config.ts'
import { SOURCE_URLS } from '../src/sources.ts'
import { APP_DIR } from './install-script.ts'

const DIST = join(APP_DIR, 'dist')
/** The whole policy the two pages must be served with, kept apart from _headers so that a source added there fails here. */
const siteCsp = readFileSync(join(APP_DIR, 'scripts/csp.txt'), 'utf8').trim()
const online = process.argv.includes('--online')
const config = resolveConfig(JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8')), process.env)
const configured = new Set<string>([config.installScriptUrl, `${config.origin}/`, `${config.origin}/tools/`, ...Object.values(config.links).filter((v): v is string => v !== null)])

const unescape = (v: string): string => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const files = new Map([['/', 'index.html'], ['/tools/', 'tools/index.html']])
const built = new Map([...files].map(([path, file]) => {
  const html = readFileSync(join(DIST, file), 'utf8')
  return [path, {
    refs: [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => unescape(m[1])),
    ids: new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])),
  }]
}))
const refs = new Map([...built].flatMap(([path, { refs }]) => refs.map((url) => [url.startsWith('#') ? path + url : url, true])))
let failed = 0
const report = (ok: boolean, kind: string, url: string, note = ''): void => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${kind.padEnd(13)} ${url}${note ? `  ${note}` : ''}`)
}

const sources = new Set(SOURCE_URLS)
for (const url of refs.keys()) {
  const [path, anchor] = url.split('#')
  if (built.has(path)) report(!anchor || built.get(path)!.ids.has(anchor), 'anchor', url)
  else if (url.startsWith('/')) report(existsSync(join(DIST, url.split(/[?#]/)[0])), 'file', url)
  else if (url.startsWith('mailto:')) report(true, 'configuration', url, '(contactEmail)')
  else if (/^https:/.test(url)) {
    if (!configured.has(url) && !sources.has(url)) { report(false, 'external', url, 'neither a site.config.json value nor a source of the examples'); continue }
    if (!online) { report(true, sources.has(url) ? 'source' : 'configuration', url, '(not fetched; --online fetches)'); continue }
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
const assets = readdirSync(join(DIST, 'try/assets')).map(name => '/try/assets/' + name)
const reader = readFileSync(join(DIST, 'try/index.html'), 'utf8')
const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(reader)?.[1]
report(Boolean(policy) && assets.filter(path => path.endsWith('.wasm')).length === 1, 'reader', '/try/')
if (process.argv.includes('--published')) {
  const pages = new Map([
    ['/', 'index.html'], ['/?view=reader', 'index.html'], ['/index.html', 'index.html'],
    ['/tools/', 'tools/index.html'],
    ['/try/', 'try/index.html'], ['/try/?example=nietzsche', 'try/index.html'],
  ])
  for (const host of ['sophia-labs.com', 'www.sophia-labs.com']) {
    for (const path of [...pages.keys(), '/install.sh', '/Sophia-reader.zip', '/try/NOTICE.txt', ...assets]) {
      const url = new URL(path, 'https://' + host)
      const page = pages.get(path)
      const response = await fetch(url, {
        headers: { Accept: page ? 'text/html,application/xhtml+xml,*/*;q=0.8' : '*/*' },
        signal: AbortSignal.timeout(30000),
      })
      const bytes = Buffer.from(await response.arrayBuffer())
      const expected = readFileSync(join(DIST, page ?? url.pathname))
      const unmodified = /\bno-transform\b/i.test(response.headers.get('cache-control') ?? '')
      const csp = response.headers.get('content-security-policy') ?? ''
      const type = response.headers.get('content-type') ?? ''
      const correct = response.status === 200 && new URL(response.url).origin === url.origin &&
        bytes.equals(expected) && (!page || unmodified) &&
        (page !== 'try/index.html' || (csp === policy + "; frame-ancestors 'none'" &&
          response.headers.get('referrer-policy') === 'no-referrer')) &&
        (!page || page === 'try/index.html' || csp === siteCsp) &&
        (!path.endsWith('.wasm') || type.startsWith('application/wasm')) &&
        (!path.endsWith('.zip') || (unmodified && type.startsWith('application/zip') &&
          response.headers.get('content-disposition')?.startsWith('attachment') === true))
      report(correct, 'published', url.toString(),
        'HTTP ' + response.status + ', identical bytes ' + bytes.equals(expected) +
        (page ? ', no-transform ' + unmodified : '') + (!correct ? ', ' + type + ', ' + csp : ''))
    }
  }
}
// The install command's URL is text, not a link: report it as configuration too.
report(true, 'configuration', config.installScriptUrl, '(the install command; served from dist/install.sh at deploy)')
console.log(failed ? `${failed} failed` : `all ${refs.size + 1} resolved or configuration`)
process.exit(failed ? 1 : 0)
