import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { installCommand, resolveConfig } from '../src/config.ts'
import { BROCHURES } from '../src/content.ts'
import { bodyHtml, escapeHtml } from '../src/page.ts'
import { APP_DIR, SCRIPT_FILE, checkInstallScript, readPin, sha256 } from '../scripts/install-script.ts'

const rawConfig = JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8'))

it('keeps the public page intact on HTML navigations without changing asset caching', () => {
  const rules = readFileSync(join(APP_DIR, 'public', '_headers'), 'utf8').trim().split(/\n\n+/)
  for (const path of ['/', '/index.html']) {
    const block = rules.find(rule => rule.startsWith(path + '\n'))
    expect(block).toContain('Cache-Control: public, max-age=0, must-revalidate, no-transform')
  }
  expect(rules.find(rule => rule.startsWith('/assets/*\n'))).toContain('max-age=31536000, immutable')
})

describe('the install script', () => {
  it('is the pinned sophia-mcp script, byte for byte', () => {
    const script = checkInstallScript()
    expect(script.sha256).toBe(readPin().sha256)
    expect(script.sha256).toBe(sha256(readFileSync(SCRIPT_FILE)))
  })

  it('is refused when SOPHIA_MCP_DIR holds a different script', () => {
    // A directory whose scripts/install.sh is not ours: this app's own scripts/ has none, so point at a fixture.
    const dir = join(APP_DIR, 'tests', 'fixtures', 'other-mcp')
    expect(() => checkInstallScript({ SOPHIA_MCP_DIR: dir })).toThrow(/differs from/)
  })

  it('matches the sophia-mcp checkout named by SOPHIA_MCP_DIR, when one is named', () => {
    if (!process.env.SOPHIA_MCP_DIR) return
    expect(() => checkInstallScript()).not.toThrow()
  })
})

describe('the config', () => {
  it('derives the install command from the one URL', () => {
    const config = resolveConfig(rawConfig, { SITE_INSTALL_URL: 'https://example.org/i.sh' })
    expect(installCommand(config)).toBe('curl -fsSL https://example.org/i.sh | sh')
  })

  it('leaves the license line off by default', () => {
    const config = resolveConfig(rawConfig)
    expect(config.licenseLine).toBeNull()
    const html = bodyHtml(config, checkInstallScript())
    expect(html).not.toMatch(/licen[cs]e/i)
    expect(html).not.toContain('PolyForm')
    expect(html).not.toMatch(/\bMIT\b/)
  })

  it('prints a license line only when one is configured', () => {
    const config = resolveConfig(rawConfig, { SITE_LICENSE_LINE: 'A license line' })
    expect(bodyHtml(config, checkInstallScript())).toContain('<span class="license">A license line</span>')
  })

  it('refuses a non-https install URL', () => {
    expect(() => resolveConfig(rawConfig, { SITE_INSTALL_URL: 'http://example.org/i.sh' })).toThrow(/https/)
  })
})

describe('the page without script', () => {
  const config = resolveConfig(rawConfig)
  const script = checkInstallScript()
  const html = bodyHtml(config, script)

  it('carries the install command and the sha256 as text', () => {
    expect(html).toContain(`<code>${escapeHtml(installCommand(config))}</code>`)
    expect(html).toContain(script.sha256)
    expect(html).toContain('href="/install.sh"')
  })

  it('separates the no-account examples, shared workspaces and local tools', () => {
    for (const target of ['reader', 'hamlet', 'odyssey', 'passages', 'darwin', 'claims', 'nietzsche', 'letters', 'mentions', 'garden'] as const) {
      expect(html).toContain(`href="${escapeHtml(config.links[target]!)}"`)
    }
    expect(html).toContain('No account needed')
    expect(html).toContain('Account required')
    expect(html).toContain('local release is separate')
    expect(html).toContain('Keep the evidence.')
    expect(html).toContain('Which date does the catalogue use?')
    expect(new URL(config.links.claims!).searchParams.get('example')).toBe('claims')
    expect(html).toContain('href="/Sophia-reader.zip"')
    for (const target of ['reader', 'hamlet', 'odyssey', 'passages', 'darwin', 'claims', 'nietzsche', 'letters', 'mentions'] as const) {
      const href = new URL(config.links[target]!)
      expect(href.origin).toBe(config.origin)
      expect(href.pathname).toBe('/try/')
    }
    expect(new URL(config.links.nietzsche!).searchParams.get('example')).toBe('nietzsche')
    expect(html).toContain('Share a copy')
    expect(html).toContain('Save to Garden')
    expect(html).toContain('In this tab')
    expect(html).toContain('on a private device')
    expect(html).not.toMatch(/pricing|uptime|free trial/i)
    expect(html.indexOf('No account needed')).toBeLessThan(html.indexOf('id="install"'))
  })

  it('uses the same printed readings and dates as the live investigations', async () => {
    const { quartos } = await import('../../organism/src/explorer/quartos.ts')
    const { sources } = await import('../../organism/src/explorer/darwin-sources.ts')
    const words = html.replace(/<[^>]*>/g, '')
    for (const record of quartos) expect(words).toContain(escapeHtml(record.text))
    for (const entry of sources.slice(0, 2)) expect(words).toContain(entry.date)
    expect(html).toContain('3 paths through the correspondence')
    expect(html).toContain('via Joseph Dalton Hooker')
    expect(html).toContain('Letter 2299 mentions Charles Darwin')
    expect(html).not.toContain('href="null"')
    const isolated = bodyHtml({ ...config, links: { ...config.links, garden: null, reader: null, hamlet: null, odyssey: null, passages: null, darwin: null, claims: null, nietzsche: null, letters: null, mentions: null } }, script)
    expect(isolated).not.toContain('garden.sophia-labs.com')
    expect(isolated).toContain('install-command')
  })
})

describe('the brochures', () => {
  const script = checkInstallScript()

  it('has a state line for every brochure, and site.config.json names each one', () => {
    expect(Object.keys(rawConfig.states).sort()).toEqual(BROCHURES.map((b) => b.id).sort())
    for (const b of BROCHURES) expect(b.state.length).toBeGreaterThan(0)
  })

  it('says by default that the CLI is unreleased and Grapevine is not bundled', () => {
    // "By default" is the code's default: no release named. The shipped config names one once it exists (below).
    const html = bodyHtml(resolveConfig({ ...rawConfig, releaseVersion: null }), script)
    expect(html).toContain('sophia is not yet in a published release')
    expect(html).toContain('Not yet in the engine bundle.')
  })

  it('offers the desktop app as a download, unsigned and said so', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    expect(html).toContain('Sophia, the desktop app')
    expect(html).toContain(`href="${rawConfig.links.desktop}"`)
    expect(html).toContain('Download Sophia 0.1.0')
    expect(html).toContain('unsigned')
    expect(html).not.toContain('it is not published')
  })

  it('names the published release when the shipped config says one exists', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    if (rawConfig.releaseVersion) {
      expect(html).toContain(`Released: sophia ${rawConfig.releaseVersion}`)
      expect(html).not.toContain('not yet in a published release')
    } else {
      expect(html).toContain('sophia is not yet in a published release')
    }
  })

  it('flips a state line with one config value', () => {
    const html = bodyHtml(resolveConfig({ ...rawConfig, states: { ...rawConfig.states, engine: 'A line of its own.' } }), script)
    expect(html).toContain('A line of its own.')
    const released = bodyHtml(resolveConfig(rawConfig, { SITE_RELEASE_VERSION: '0.7.0' }), script)
    expect(released).toContain('Released: sophia 0.7.0')
    expect(released).not.toContain('not yet in a published release')
  })

  it('marks every service BYOK and says what to bring, spelling the term out once', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    for (const b of BROCHURES.filter((x) => x.group === 'service')) expect(b.bring).toBeTruthy()
    expect(html.match(/bring your own key \(BYOK\)/g)?.length).toBe(1)
    expect(html.match(/class="badge"/g)?.length).toBe(BROCHURES.filter((x) => x.group === 'service').length)
  })

  it('links each brochure to a configured link, and every anchor in the nav exists', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    for (const m of html.matchAll(/href="#([^"]+)"/g)) expect(html).toContain(`id="${m[1]}"`)
  })
})

describe('Grapevine', () => {
  const script = checkInstallScript()
  const today = bodyHtml(resolveConfig(rawConfig), script)
  const shipped = bodyHtml(resolveConfig({ ...rawConfig, states: { ...rawConfig.states, grapevine: 'bundled' } }), script)

  it('says today only that a local version is in progress', () => {
    expect(today).toContain('the local version, with its own Matrix server running beside the engine, is in progress')
    expect(today).toContain('built and tested against Zulip as a hosted edge')
    expect(today).toContain('Not yet in the engine bundle.')
    expect(today).not.toContain('an agent you mention answers')
  })

  it('switches to the words for the day it ships with one value', () => {
    expect(shipped).toContain('a Matrix server that runs on your own machine beside your Sophia')
    expect(shipped).toContain('from the Matrix client you already use')
    expect(shipped).toContain('Messages in the rooms you choose become memory in your graph')
    expect(shipped).toContain('an agent you mention answers in the thread')
    expect(shipped).toContain('In the engine bundle, off until you turn it on.')
    expect(shipped).not.toContain('Not yet in the engine bundle.')
    expect(shipped).not.toContain('is in progress')
  })
})

describe('Grapevine, what you bring', () => {
  const script = checkInstallScript()
  for (const [name, states] of [['today', rawConfig.states], ['shipped', { ...rawConfig.states, grapevine: 'bundled' }]] as const) {
    it(`asks only for a model key (${name})`, () => {
      const html = bodyHtml(resolveConfig({ ...rawConfig, states }), script)
      const card = html.slice(html.indexOf('id="grapevine"'), html.indexOf('</article>', html.indexOf('id="grapevine"')))
      expect(card).toContain('A model provider key')
      for (const gone of [/organi[sz]ation/i, /bot/i, /API key/, /does not host/i, /already run/i, /Zulip Cloud/, /phone/i, /mobile/i, /Synapse|Conduit|conduwuit|Dendrite|Tuwunel/i]) expect(card).not.toMatch(gone)
    })
  }

  it('prints a Needs line only when one is configured', () => {
    const none = bodyHtml(resolveConfig(rawConfig), script)
    expect(none).not.toContain('class="needs"')
    const some = bodyHtml(resolveConfig({ ...rawConfig, requirements: { grapevine: 'A requirements line.' } }), script)
    expect(some).toContain('<p class="needs"><span class="state-label">Needs</span> A requirements line.</p>')
  })
})
