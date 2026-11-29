import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_DIR } from '../scripts/install-script.ts'

/** The page's own stylesheet uses the design system's tokens and nothing else for colour and type. */
describe('site.css', () => {
  const css = readFileSync(join(APP_DIR, 'src', 'site.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  it('has no colour literals', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\(/i)
    expect(css).not.toMatch(/:\s*(white|black|red|blue|green|gray|grey)\b/i)
  })

  it('names fonts only through tokens', () => {
    for (const m of css.matchAll(/font-family\s*:\s*([^;]+);/g)) expect(m[1].trim()).toMatch(/^var\(--mn-font-[a-z-]+\)$/)
  })

  it('takes every custom property from the design system', () => {
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(m[1]).toMatch(/^--mn-/)
  })
})
