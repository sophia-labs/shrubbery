import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { installCommand, resolveConfig } from '../src/config.ts'
import { HERO_VARIANTS } from '../src/content.ts'
import { bodyHtml, escapeHtml } from '../src/page.ts'
import { APP_DIR, SCRIPT_FILE, checkInstallScript, readPin, sha256 } from '../scripts/install-script.ts'

const rawConfig = JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8'))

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
    expect(html).not.toContain('MIT')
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

  it('says nothing of a hosted service', () => {
    const text = `${html} ${JSON.stringify(HERO_VARIANTS)}`
    for (const word of [/sign[ -]?up/i, /pricing/i, /\bplans?\b/i, /uptime/i, /\bcloud\b/i, /hosted/i, /free trial/i, /log ?in/i]) {
      expect(text).not.toMatch(word)
    }
  })
})
