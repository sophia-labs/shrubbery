import { folio } from '@shrubbery/nucleus/folio'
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

  it('prints the carbon frontispiece inline and reserves the exact dimensions of the lazy day/night plates', () => {
    expect(body).toContain('class="plate folio" aria-hidden="true" viewBox="0 0 1200 960" width="1200" height="960"')
    expect(body).toContain(`fill="currentColor" fill-rule="evenodd" d="${folio}"`)
    const images = [...body.matchAll(/<img\b[^>]+src="\/plates\/([^"]+)\.webp"[^>]*>(<span class="plate [^>]*><\/span>)?/g)]
    expect(images.map(([, name]) => name)).toEqual(['yorick', 'swift', 'shelves'])
    for (const [tag, name, swap] of images) {
      const [w, h] = register[name].sheet
      expect(tag, name).toContain(`width="${w}" height="${h}"`)
      expect(tag).toContain('alt=""')
      expect(tag).not.toContain('fetchpriority="high"')
      expect(tag, name).toContain('loading="lazy"')
      // The register is the witness, not the list in plates.ts: a printed night drawing must be offered, at the day's shape.
      const night = register[name + '-night']
      if (night) {
        expect(night.sheet, name).toEqual([w, h])
        expect(swap, name).toContain(`style="aspect-ratio: ${w} / ${h}; --site-night: url(/plates/${name}-night.webp)"`)
      } else expect(swap, name).toBeUndefined()
    }
    expect(bodyHtml(config, checkInstallScript(), 'tools')).not.toContain('/plates/')
  })

  it('has one list of night drawings, and it is the list of files', () => {
    const files = readdirSync(join(repo, site, 'plates')).filter(name => name.endsWith('-night.webp')).map(name => name.replace('-night.webp', ''))
    expect([...NIGHT_PLATES].sort()).toEqual(files.sort())
  })

  it('lets the page theme choose between day and night, and names the night file nowhere a light page would fetch it', () => {
    for (const name of PLATES) {
      const both = plate(name, [name])
      expect(both.match(/<\w+ class="[^"]+"/g)).toEqual([`<img class="plate ${name} by-day"`, `<span class="plate ${name} by-night"`])
      expect(both).not.toMatch(/(src|srcset|background[^"]*)[=:][^"]*"?[^"]*-night/)
      expect(plate(name, [])).not.toContain('by-')
    }
    const css = read('apps/sophia-labs-site/src/site.css').toString()
    expect(css).toContain('[data-theme="dark"] .by-day, .by-night { display: none; }')
    expect(css.match(/^.*var\(--site-night\).*$/gm)).toEqual([expect.stringMatching(/^\[data-theme="dark"\] \.by-night \{ display: block;/)])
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
