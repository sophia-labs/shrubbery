/**
 * The shell, end to end in happy-dom: a real loopback HTTP server serves the
 * committed graph fossils, the real static-nt adapter reads them, the real
 * LayoutInterpreter surface lays the page out with the site's faces, and the
 * real Shrubbery components draw it. NO MOCKS.
 */
import { createServer, type Server } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import '@shrubbery/components/site'
import '../src/nidra-site.js'
import type { NidraSite } from '../src/nidra-site.js'
import { routeFor } from '../src/nidra-site.js'
import { readSite } from '../src/source.js'
import { emailProblem } from '../src/waitlist.js'
import { LEGAL_LINE } from '../src/content.js'

const PUBLIC = join(__dirname, '..', 'public')
let server: Server
let base = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!)).replace(/^(\.\.[/\\])+/, '')
    readFile(join(PUBLIC, path))
      .then((body) => { res.writeHead(200, { 'content-type': 'application/n-triples; charset=utf-8' }); res.end(body) })
      .catch(() => { res.writeHead(404); res.end('not found') })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  // The page and its graph share an origin, as they do on the host.
  ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(`${base}/`)
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

async function settle(site: NidraSite): Promise<ShadowRoot> {
  for (let i = 0; i < 200; i++) {
    await site.updateComplete
    const surface = site.shadowRoot!.querySelector('nidra-surface') as (HTMLElement & { whenReady(): Promise<void> }) | null
    if (surface) {
      await surface.whenReady()
      await site.updateComplete
      return site.shadowRoot!
    }
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('the site never laid out its page')
}

async function mount(path: string): Promise<NidraSite> {
  ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(`${base}${path}`)
  document.body.innerHTML = ''
  const site = document.createElement('nidra-site') as NidraSite
  document.body.appendChild(site)
  return site
}

describe('reading the site graph over HTTP', () => {
  it('reads both fossils through the static-nt adapter and testifies with the capture time', async () => {
    const read = await readSite(base, fetch)
    expect(read.sourceKind).toBe('static-nt')
    expect(read.model.pages.length).toBe(4)
    expect(Object.values(read.layouts.sources)).toEqual(['graph', 'graph', 'graph', 'graph'])
    expect(new Date(read.capturedAt).toISOString()).toBe('2026-11-03T18:00:00.000Z')
  })

  it('routes the four paths, with or without a trailing slash, and nothing else', async () => {
    const read = await readSite(base, fetch)
    expect(['/', '/how-it-works', '/run-locally/', '/download', '/nope'].map((p) => routeFor(p, read))).toEqual(['home', 'how-it-works', 'run-locally', 'download', null])
  })
})

describe('nidra-site', () => {
  it('home: the hero sends you to one command; the run block, the graph explained, the waitlist, the bar and the legal footer', async () => {
    const root = await settle(await mount('/'))
    const hero = root.querySelector('[data-face="hero"]')!
    expect(hero.querySelector('.wordmark')?.textContent?.trim()).toBe('Nidra')
    expect(hero.querySelector('.pitch')?.textContent).toBe('We made Auto Ontology nice, and truly a graph.')
    // One call to action: Run Nidra, which scrolls to the run block.
    expect([...hero.querySelectorAll('mn-button')].map((b) => [b.getAttribute('href'), (b as unknown as { label: string }).label])).toEqual([['/#run', 'Run Nidra']])
    expect(hero.querySelector('.platform-note')?.textContent).toBe('One command on macOS, Linux or Windows, with Docker Desktop.')
    const faces = [...root.querySelectorAll('[data-face]')].map((f) => f.getAttribute('data-face'))
    expect(faces.slice(0, 5)).toEqual(['hero', 'run', 'cards', 'prose', 'about'])
    // The run block: three ways, one command each, the notes under them; no two-file download on the home page.
    const run = root.querySelector('#run')!
    const tabs = [...run.querySelectorAll('[role="tab"]')] as HTMLButtonElement[]
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['macOS and Linux', 'Windows', 'Docker only'])
    const code = () => (run.querySelector('[role="tabpanel"] mn-code-block') as unknown as { code: string; prompt: boolean })
    expect(code().code).toBe('curl -fsSL https://nidra.computer/install.sh | sh')
    tabs[1]!.click()
    await settle(root.host as NidraSite)
    expect(root.querySelector('#run [role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('Windows')
    expect((root.querySelector('#run [role="tabpanel"] mn-code-block') as unknown as { code: string; prompt: boolean }).code).toBe('irm https://nidra.computer/install.ps1 | iex')
    ;(root.querySelectorAll('#run [role="tab"]')[2] as HTMLButtonElement).click()
    await settle(root.host as NidraSite)
    const docker = (root.querySelector('#run [role="tabpanel"] mn-code-block') as unknown as { code: string }).code
    expect(docker).toContain('docker run -d --name nidra --restart unless-stopped')
    expect(docker).toContain('-e OPENROUTER_API_KEY=sk-or-... ghcr.io/sophia-labs/nidra')
    expect(docker.split('\n').at(-1)).toBe('docker exec nidra nidra url')
    const notes = [...root.querySelectorAll('#run .run-notes li')].map((li) => li.textContent ?? '')
    expect(notes.some((n) => /Docker Desktop \(macOS, Linux or Windows\)/.test(n))).toBe(true)
    expect(notes.some((n) => /deepseek-v4-pro/.test(n))).toBe(true)
    expect(notes.some((n) => /730 MB.*x86-64.*Apple Silicon/.test(n))).toBe(true)
    expect([...root.querySelectorAll('#run .run-notes a')].map((a) => a.getAttribute('href'))).toEqual(expect.arrayContaining(['https://www.apache.org/licenses/LICENSE-2.0', 'https://polyformproject.org/licenses/noncommercial/1.0.0/', '/download']))
    expect(root.querySelector('[data-face="downloads"]')).toBeNull()
    // The graph explained, Neo4j → Postgres → gardend; gardend linked to its repository.
    const graph = root.querySelector('[data-face="cards"]')!
    expect(graph.querySelector('h2')?.textContent).toBe('What the graph is, for people who do not care about graphs')
    expect([...graph.querySelectorAll('.card-title')].map((t) => t.textContent?.trim())).toEqual(['First: Neo4j', 'Then: Postgres', 'Now: gardend'])
    expect([...graph.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain('https://github.com/sophia-labs/gardend')
    const about = root.querySelector('[data-face="about"]')!
    expect(about.textContent).toContain('Connect a SQL warehouse and Nidra profiles its tables and columns')
    expect(about.textContent).toContain('Hosted Nidra is coming soon')
    expect(about.querySelector('.license-note a')?.getAttribute('href')).toBe('https://github.com/sophia-labs/nidra')
    expect(root.querySelector('footer a.foot-source')?.getAttribute('href')).toBe('https://github.com/sophia-labs/nidra')
    const form = root.querySelector('#waitlist form') as HTMLFormElement
    expect(form.getAttribute('action')).toBe('/api/waitlist')
    expect(form.querySelector('input[name="email"]')).not.toBeNull()
    expect(root.querySelector('footer .legal')?.textContent).toBe(LEGAL_LINE)
    const bar = root.querySelector('mn-app-bar')!
    await (bar as unknown as { updateComplete: Promise<unknown> }).updateComplete
    expect(bar.shadowRoot!.querySelector('a.masthead')?.getAttribute('href')).toBe('/')
    expect([...bar.shadowRoot!.querySelectorAll('[data-action]')].map((n) => n.getAttribute('data-action'))).toEqual(['theme'])
    expect(root.querySelector('.site-nav a.nav-cta')?.getAttribute('href')).toBe('/#run')
    expect(document.documentElement.getAttribute('data-skin')).toBe('nidra')
    expect(root.querySelector('nidra-surface')?.hasAttribute('fit-content')).toBe(true)
  })

  it('how it works: the page head and the four stages, the nav marks the page', async () => {
    const root = await settle(await mount('/how-it-works'))
    expect(root.querySelector('[data-face="page-head"] h1')?.textContent).toBe('How it works')
    expect([...root.querySelectorAll('.stage-title')].map((n) => n.textContent?.trim())).toEqual(['Catalog', 'Glossary', 'Agent', 'MCP'])
    expect(root.querySelector('.site-nav a[aria-current="page"]')?.getAttribute('href')).toBe('/how-it-works')
    expect(root.querySelector('footer .legal')?.textContent).toBe(LEGAL_LINE)
  })

  it('run it locally: the one command, then its settings, stop/start and the API, each command copyable', async () => {
    const root = await settle(await mount('/run-locally'))
    expect(root.querySelector('#run [role="tabpanel"] mn-code-block')).not.toBeNull()
    const blocks = [...root.querySelectorAll('[data-face="commands"] mn-code-block')] as Array<HTMLElement & { code: string; prompt: boolean }>
    expect(blocks.map((b) => b.code.split('\n')[0])).toEqual(['docker stop nidra', 'curl -s -X POST http://127.0.0.1:3001/api/chat/completions \\'])
    expect(blocks.every((b) => b.prompt)).toBe(true)
    expect(root.textContent).not.toContain('docker load')
  })

  it('a site link routes in place; an unknown path says not found and still prints the legal line', async () => {
    const site = await mount('/run-locally')
    const root = await settle(site)
    const link = root.querySelector('footer a[href="/download"]') as HTMLAnchorElement
    expect(link.textContent).toBe('Advanced')
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, button: 0 }))
    await settle(site)
    expect(location.pathname).toBe('/download')
    expect(root.querySelector('[data-face="page-head"] h1')?.textContent).toBe('Advanced')
    // The one command first; the two files and the Compose steps below it.
    const faces = [...root.querySelectorAll('[data-face]')].map((f) => f.getAttribute('data-face'))
    expect(faces.slice(0, 4)).toEqual(['page-head', 'run', 'downloads', 'commands'])
    const files = [...root.querySelectorAll('[data-face="downloads"] .file')]
    expect(files.map((f) => f.querySelector('.sha-value')?.textContent)).toEqual([
      'b086192493cdea083400bd80668f92d3c879ee3473f7f98221538948b90b8287',
      'b22ca56c718de6e789cb749a0ac11cf29f950df7f466aeec4a12350e28509dd2',
    ])
    expect([...root.querySelectorAll('[data-face="commands"] mn-code-block')].map((b) => (b as unknown as { code: string }).code)[0]).toBe('docker load -i nidra-gardend-20261103.tar.gz')
    expect([...root.querySelectorAll('[data-face="downloads"] .prose a')].map((a) => a.getAttribute('href'))).toContain('https://github.com/sophia-labs/nidra')
    expect(root.querySelector('footer a.foot-source')?.getAttribute('href')).toBe('https://github.com/sophia-labs/nidra')
    const lost = await mount('/no-such-page')
    await lost.updateComplete
    await new Promise((r) => setTimeout(r, 50))
    expect(lost.shadowRoot!.querySelector('h1')?.textContent).toBe('Not found')
    expect(lost.shadowRoot!.querySelector('footer .legal')?.textContent).toBe(LEGAL_LINE)
  })

  it('the waitlist checks an address before it sends it', () => {
    expect(emailProblem('')).toMatch(/Enter/)
    expect(emailProblem('not-an-address')).toMatch(/does not look/)
    expect(emailProblem('ada@example.org')).toBeNull()
  })
})
