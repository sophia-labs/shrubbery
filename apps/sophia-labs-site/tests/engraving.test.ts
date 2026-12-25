import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_DIR, checkInstallScript } from '../scripts/install-script.ts'
import { resolveConfig } from '../src/config.ts'
import { bodyHtml, headHtml } from '../src/page.ts'
import { NIGHT_PLATES, PLATES, plate } from '../src/plates.ts'

const repo = resolve(APP_DIR, '../..')
const read = (rel: string) => readFileSync(join(repo, rel))
const site = 'apps/sophia-labs-site/public'
const config = resolveConfig(JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8')))
const body = bodyHtml(config, checkInstallScript())
const register: Record<string, { sheet: [number, number], files: Record<string, string> }> =
  JSON.parse(read('design/engraving/register.json').toString())

describe('The engraved edition', () => {
  it('uses the same optical masters for the publisher and workspace', () => {
    for (const name of ['favicon.svg', 'favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'sophialabslogo.png']) {
      const image = read(`${site}/${name}`)
      expect(image.byteLength).toBeGreaterThan(0)
      expect(image.equals(read(`apps/organism/public/${name}`)), name).toBe(true)
    }
  })

  it('can trace each published impression to a sheet in the Goo register', () => {
    for (const [name, { files }] of Object.entries(register)) {
      expect(Object.keys(files).length, name).toBeGreaterThan(0)
      for (const [relative, hash] of Object.entries(files)) {
        expect(createHash('sha256').update(read(relative)).digest('hex'), relative).toBe(hash)
      }
    }
  })

  it('reserves the exact dimensions of each plate without script and prioritizes only the frontispiece', () => {
    const images = body.match(/<img\b[^>]+src="\/plates\/[^"]+\.webp"[^>]*>/g) ?? []
    expect(images).toHaveLength(PLATES.length + NIGHT_PLATES.length)
    for (const tag of images) {
      const name = /src="\/plates\/([^"]+)\.webp"/.exec(tag)![1]
      const [w, h] = register[name].sheet
      expect(tag, name).toContain(`width="${w}" height="${h}"`)
      expect(tag).toContain('alt=""')
      expect(tag.includes('fetchpriority="high"'), name).toBe(name === 'keeper')
      expect(tag.includes('loading="lazy"'), name).toBe(name !== 'keeper')
    }
    expect(bodyHtml(config, checkInstallScript(), 'tools')).not.toContain('/plates/')
  })

  it('has one list of night drawings, and it matches the files', () => {
    const files = readdirSync(join(repo, site, 'plates')).filter(name => name.endsWith('-night.webp')).map(name => name.replace('-night.webp', ''))
    for (const name of NIGHT_PLATES) expect(files).toContain(name)
    // A night drawing of a plate the site prints has to be in the list, or nobody sees it.
    for (const name of files) if ((PLATES as string[]).includes(name)) expect(NIGHT_PLATES).toContain(name)
  })

  it('prints a plate with a night drawing twice, lazily, and lets the page theme choose one', () => {
    for (const name of PLATES) {
      const both = plate(name, [name])
      expect(both.match(/<img class="[^"]+"/g)).toEqual([`<img class="plate ${name} by-day"`, `<img class="plate ${name} by-night"`])
      expect(both.slice(both.indexOf('by-night'))).toContain(`src="/plates/${name}-night.webp"`)
      expect(both.slice(both.indexOf('by-night'))).toContain('loading="lazy"')
      expect(plate(name, [])).not.toContain('by-')
    }
    const css = read('apps/sophia-labs-site/src/site.css').toString()
    expect(css).toContain('[data-theme="dark"] .by-day, .by-night { display: none; }')
    expect(css).toContain('[data-theme="dark"] .by-night { display: block; }')
  })

  it('reverses the ink with one recipe wherever a plate meets a dark ground', () => {
    const recipes = ['apps/sophia-labs-site/src/site.css', 'apps/organism/enter/index.html', 'apps/organism/src/explorer/glass.css', 'packages/components/src/mn-garden-home.ts']
      .map(path => read(path).toString().match(/filter: (invert\([^;]+);/)?.[1])
    expect(recipes[0]).toBeTruthy()
    expect(new Set(recipes).size).toBe(1)
  })

  it('keeps the preview out of the page download', () => {
    const head = headHtml(config)
    expect(head).toContain(`property="og:image" content="${config.origin}/plates/keeper.png"`)
    expect(body).not.toContain('keeper.png')
    const png = read(`${site}/plates/keeper.png`)
    expect(png.toString('ascii', 1, 4)).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
  })
})
