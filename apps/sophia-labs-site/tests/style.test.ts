import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_DIR } from '../scripts/install-script.ts'

const read = (name: string) => readFileSync(join(APP_DIR, 'src', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The pages' stylesheet uses the design system's tokens and nothing else for colour and type. */
describe('site.css', () => {
  const css = read('site.css')

  it('has no colour literals', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])/i)
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\(/i)
    expect(css).not.toMatch(/:\s*(white|black|red|blue|green|gray|grey)\b/i)
  })

  it('names fonts only through tokens', () => {
    for (const m of css.matchAll(/font-family\s*:\s*([^;]+);/g)) expect(m[1].trim()).toMatch(/^var\(--mn-font-[a-z-]+\)$/)
    expect(css).not.toMatch(/[\s;{]font\s*:/)
  })

  it('takes every custom property from the design system or from its own five for the night', () => {
    const own = [...css.matchAll(/(--site-[a-z-]+)\s*:/g)].map((m) => m[1])
    expect(new Set(own).size).toBe(5)
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(m[1].startsWith('--mn-') || own.includes(m[1]) || m[1] === '--site-night', m[1]).toBe(true)
  })

  it('gives every weight, tracking and display leading its share of the night', () => {
    for (const m of css.matchAll(/font-weight\s*:\s*([^;]+);/g)) expect(m[1]).toMatch(/^calc\(\d+ \* var\(--site-ink\)\)$/)
    for (const m of css.matchAll(/letter-spacing\s*:\s*([^;]+);/g)) expect(m[1]).toMatch(/^(0|var\(--site-air\)|calc\(-?\.\d+em \+ var\(--site-air\)\))$/)
    // Leading is fixed only on one-line controls.
    for (const m of css.matchAll(/line-height\s*:\s*([^;]+);/g)) expect(m[1]).toMatch(/^(1\.1|1\.3|1\.4|calc\([\d.]+ \* var\(--site-lead\)\))$/)
  })
})

describe('night.css', () => {
  it('holds the ground, three inks and the red, and nothing that should outlive the tokens', () => {
    const css = read('night.css')
    const names = [...css.matchAll(/([a-z-]+)\s*:\s*(#[0-9a-f]{6});/g)].map((m) => m[1])
    expect(names).toEqual(['--mn-color-surface-base', '--mn-color-text-title', '--mn-color-text-primary', '--mn-color-text-link', '--mn-emporium-plate-rubric', 'background'])
    expect(css.match(/;/g)).toHaveLength(names.length)
  })
})
