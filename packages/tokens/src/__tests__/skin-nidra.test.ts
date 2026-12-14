/**
 * REAL test of the Nidra skin ([data-skin=nidra]) — NO MOCKS. It resolves the
 * shipped token CSS through the root-element cascade (token-cascade.ts) exactly
 * as the browser would for <html data-skin=nidra data-theme=…>, then measures
 * what the skin paints. The Sophia skin's test is the model (skin-sophia.test.ts).
 *
 *   1. the primary is Nidra Royal, #3D1484, in the CSS and in the TS constants,
 *      and the TS ramp agrees with reference.css step for step;
 *   2. it is royal purple: the accent, the masthead and the band keep the hue;
 *   3. WCAG AA: every text role on every surface it can sit on (washes
 *      composited), ink on every fill, the masthead and the brand band, and the
 *      non-text marks at 3:1, in light AND dark;
 *   4. dark is designed, not inherited: every colour the light block sets is
 *      restated for dark, and every role theme-dark.css sets is answered.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NIDRA_ACCENT, NIDRA_ROYAL, NIDRA_ROYAL_RAMP, SKIN_APPLICATIONS, SKIN_LABELS, VISUAL_IDENTITY_SKINS } from '../index.js'
import {
  compositeOver, contrast, effectiveTokens, layerDeclarations, paintedColour, type Rgba,
  type RootAttributes, resolveToken,
} from './token-cascade.js'
import { REPO_ROOT, stripComments, TOKEN_CSS_DIR } from './token-reference-scan.js'

type Theme = 'light' | 'dark'
const root = (theme: Theme): RootAttributes => ({ skin: 'nidra', theme })
const WHITE: Rgba = [255, 255, 255, 1]

function colour(theme: Theme, name: string): Rgba {
  const resolved = resolveToken(effectiveTokens(root(theme)), name)
  const painted = paintedColour(resolved)
  if (!painted) throw new Error(`${theme} ${name} is not a readable colour: ${resolved}`)
  return painted
}

const hex = (c: Rgba) => `#${c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** Opaque surfaces, and translucent ones composited over what they sit on. */
function surfaces(theme: Theme): Record<string, Rgba> {
  const solid = (name: string, under: Rgba = WHITE) => compositeOver(colour(theme, name), under)
  const base = solid('--mn-color-surface-base')
  const panel = solid('--mn-color-surface-panel')
  return {
    canvas: solid('--mn-color-surface-canvas'),
    panel,
    chrome: solid('--mn-color-surface-chrome'),
    base,
    editor: solid('--mn-color-surface-editor'),
    subtle: solid('--mn-color-surface-subtle'),
    sunken: solid('--mn-color-surface-sunken'),
    raised: solid('--mn-color-surface-raised'),
    elevated: solid('--mn-color-surface-elevated'),
    overlay: solid('--mn-color-surface-overlay'),
    warm: solid('--mn-color-surface-warm', base),
    'hover (on the panel)': solid('--mn-color-surface-hover', panel),
    'active (on the panel)': solid('--mn-color-surface-active', panel),
    'accent (on the panel)': solid('--mn-color-surface-accent', panel),
    'accent-strong, the selected row (on the panel)': solid('--mn-color-surface-accent-strong', panel),
    'interactive-selected (on the base)': solid('--mn-color-interactive-selected', base),
  }
}

const TEXT_ROLES = [
  '--mn-color-text-title', '--mn-color-text-primary', '--mn-color-text-secondary', '--mn-color-text-tertiary',
  '--mn-color-text-muted', '--mn-color-text-quiet', '--mn-color-text-accent', '--mn-color-text-accent-strong',
  '--mn-color-text-link', '--mn-color-text-link-hover', '--mn-color-text-danger', '--mn-color-text-warning',
  '--mn-color-text-success',
] as const

/** Ink on its own fill or band: [ink, ground, ground painted over]. */
const PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ['--mn-color-text-on-accent', '--mn-color-accent', '--mn-color-surface-base'],
  ['--mn-color-text-on-accent', '--mn-color-accent-hover', '--mn-color-surface-base'],
  ['--mn-color-text-on-accent', '--mn-color-accent-active', '--mn-color-surface-base'],
  ['--mn-color-on-danger', '--mn-color-action-danger', '--mn-color-surface-base'],
  ['--mn-color-on-warning', '--mn-color-action-warning', '--mn-color-surface-base'],
  ['--mn-top-bar-text', '--mn-top-bar-bg', '--mn-color-surface-base'],
  ['--mn-top-bar-text-muted', '--mn-top-bar-bg', '--mn-color-surface-base'],
  ['--mn-bottom-bar-text', '--mn-bottom-bar-bg', '--mn-color-surface-base'],
  ['--mn-bottom-bar-text-muted', '--mn-bottom-bar-bg', '--mn-color-surface-base'],
  ['--mn-band-text', '--mn-band-bg', '--mn-color-surface-canvas'],
  ['--mn-band-text-muted', '--mn-band-bg', '--mn-color-surface-canvas'],
  ['--mn-band-accent', '--mn-band-bg', '--mn-color-surface-canvas'],
  ['--mn-color-text-accent', '--mn-color-surface-accent', '--mn-color-surface-base'],
  ['--mn-color-danger', '--mn-color-danger-surface', '--mn-color-surface-base'],
  ['--mn-color-warning', '--mn-color-warning-surface', '--mn-color-surface-base'],
  ['--mn-color-success', '--mn-color-success-surface', '--mn-color-surface-base'],
  ['--mn-color-info', '--mn-color-info-surface', '--mn-color-surface-base'],
  ['--mn-color-text-primary', '--mn-color-danger-surface', '--mn-color-surface-base'],
  ['--mn-color-text-primary', '--mn-color-warning-surface', '--mn-color-surface-base'],
  ['--mn-color-text-primary', '--mn-color-success-surface', '--mn-color-surface-base'],
]

/** Non-text marks (WCAG 1.4.11): [mark, ground] at 3:1. */
const MARKS: ReadonlyArray<readonly [string, string]> = [
  ['--mn-color-accent', '--mn-color-surface-base'],
  ['--mn-color-accent', '--mn-color-surface-panel'],
  ['--mn-color-accent', '--mn-color-surface-raised'],
  ['--mn-focus-ring-color', '--mn-color-surface-base'],
  ['--mn-focus-ring-color', '--mn-color-surface-panel'],
  ['--mn-focus-ring-color', '--mn-color-surface-elevated'],
  ['--mn-color-border-focus', '--mn-color-surface-raised'],
  ['--mn-color-border-accent', '--mn-color-surface-panel'],
  ['--mn-color-danger', '--mn-color-surface-base'],
  ['--mn-color-warning', '--mn-color-surface-base'],
  ['--mn-color-success', '--mn-color-surface-base'],
]

interface ContrastRow { readonly theme: Theme; readonly fg: string; readonly bg: string; readonly ratio: number; readonly floor: number }

/** Every measured pair, for the report and for the assertions below. */
function nidraContrastTable(theme: Theme): ContrastRow[] {
  const rows: ContrastRow[] = []
  const grounds = surfaces(theme)
  for (const fg of TEXT_ROLES) {
    for (const [bg, ground] of Object.entries(grounds)) {
      rows.push({ theme, fg, bg, ratio: contrast(compositeOver(colour(theme, fg), ground), ground), floor: 4.5 })
    }
  }
  for (const [fg, bg, under] of PAIRS) {
    const ground = compositeOver(colour(theme, bg), compositeOver(colour(theme, under), WHITE))
    rows.push({ theme, fg, bg, ratio: contrast(compositeOver(colour(theme, fg), ground), ground), floor: 4.5 })
  }
  for (const [mark, bg] of MARKS) {
    const ground = compositeOver(colour(theme, bg), WHITE)
    rows.push({ theme, fg: mark, bg, ratio: contrast(compositeOver(colour(theme, mark), ground), ground), floor: 3 })
  }
  return rows
}

const failures = (theme: Theme) => nidraContrastTable(theme)
  .filter(row => row.ratio < row.floor)
  .map(row => `${row.fg} on ${row.bg}: ${row.ratio.toFixed(2)} < ${row.floor}`)


/** OKLCH hue (degrees) and chroma of an opaque colour. */
function oklch([r, g, b]: Rgba): { hue: number; chroma: number } {
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const [R, G, B] = [lin(r), lin(g), lin(b)]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { hue: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360, chroma: Math.hypot(a, bb) }
}

describe('Nidra skin: the primary is Nidra Royal', () => {
  it('is an app-owned skin on the token axis, labelled "Nidra", outside the shared picker', () => {
    expect(SKIN_LABELS.nidra).toBe('Nidra')
    expect(SKIN_APPLICATIONS.nidra).toEqual({ literalValue: 'nidra', appliesAttribute: '[data-skin=nidra]', attr: 'data-skin', value: 'nidra' })
    expect(VISUAL_IDENTITY_SKINS).not.toContain('nidra')
  })

  it('pins Nidra Royal to #3D1484 (sRGB 61, 20, 132), step 800 of its ramp', () => {
    expect(NIDRA_ROYAL).toBe('#3D1484')
    expect(paintedColour(NIDRA_ROYAL)).toEqual([61, 20, 132, 1])
    expect(NIDRA_ROYAL_RAMP[800]).toBe(NIDRA_ROYAL)
    expect(NIDRA_ACCENT.band).toBe(NIDRA_ROYAL_RAMP[950])
  })

  it('carries the same ramp in reference.css as in the TS constant, step for step', () => {
    const css = readFileSync(join(REPO_ROOT, TOKEN_CSS_DIR, 'reference.css'), 'utf8')
    for (const [step, value] of Object.entries(NIDRA_ROYAL_RAMP)) {
      const declared = new RegExp(`--mn-ref-nidra-royal-${step}:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1]
      expect(declared?.toLowerCase(), `royal-${step}`).toBe(value.toLowerCase())
    }
  })

  it('light: the accent and links are royal-700; titles, the masthead and the band are royal-950', () => {
    for (const role of ['--mn-color-accent', '--mn-color-text-accent', '--mn-color-text-link', '--mn-color-border-accent']) {
      expect(hex(colour('light', role)), role).toBe(NIDRA_ACCENT.accent)
    }
    for (const role of ['--mn-color-text-title', '--mn-top-bar-bg', '--mn-band-bg']) {
      expect(hex(colour('light', role)), role).toBe(NIDRA_ACCENT.accentStrong)
    }
    expect(hex(colour('light', '--mn-editor-paper-accent'))).toBe(NIDRA_ROYAL.toLowerCase())
  })

  it('dark: the accent is a light tint of the same hue; the masthead and the band keep the royal night', () => {
    expect(hex(colour('dark', '--mn-color-accent'))).toBe(NIDRA_ACCENT.accentDark)
    expect(hex(colour('dark', '--mn-top-bar-bg'))).toBe(NIDRA_ACCENT.band)
    expect(hex(colour('dark', '--mn-band-bg'))).toBe(NIDRA_ACCENT.band)
  })

  for (const theme of ['light', 'dark'] as const) {
    it(`${theme}: the accent, the focus ring, the masthead and the band are royal purple (OKLCH 285°-300°, chroma ≥ 0.08)`, () => {
      for (const role of ['--mn-color-accent', '--mn-focus-ring-color', '--mn-top-bar-bg', '--mn-band-bg', '--mn-band-accent']) {
        const { hue, chroma } = oklch(colour(theme, role))
        expect(hue, `${role} hue`).toBeGreaterThanOrEqual(285)
        expect(hue, `${role} hue`).toBeLessThanOrEqual(300)
        expect(chroma, `${role} chroma`).toBeGreaterThanOrEqual(0.08)
      }
    })
  }

  it('the wash channels are the steps they say they are', () => {
    expect(paintedColour(NIDRA_ROYAL_RAMP[600])!.slice(0, 3).join(' ')).toBe(NIDRA_ACCENT.accentChannel)
    expect(paintedColour(NIDRA_ROYAL_RAMP[400])!.slice(0, 3).join(' ')).toBe(NIDRA_ACCENT.accentChannelDark)
    expect(resolveToken(effectiveTokens(root('light')), '--mn-color-accent-ch')).toBe(NIDRA_ACCENT.accentChannel)
    expect(resolveToken(effectiveTokens(root('dark')), '--mn-color-accent-ch')).toBe(NIDRA_ACCENT.accentChannelDark)
  })
})

describe('Nidra skin: WCAG AA contrast, light and dark', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`${theme}: every text role clears 4.5:1 on every surface, ink clears 4.5:1 on every fill, the masthead and the band, marks clear 3:1`, () => {
      expect(failures(theme)).toEqual([])
    })

    it(`${theme}: body ink is comfortable, not merely legal (primary ≥ 12:1, secondary ≥ 6.5:1 on the reading surfaces)`, () => {
      const rows = nidraContrastTable(theme).filter(r => ['base', 'editor', 'panel'].includes(r.bg))
      const at = (fg: string) => Math.min(...rows.filter(r => r.fg === fg).map(r => r.ratio))
      expect(at('--mn-color-text-primary')).toBeGreaterThanOrEqual(12)
      expect(at('--mn-color-text-secondary')).toBeGreaterThanOrEqual(6.5)
    })
  }

  it('measures with a meter that fails a pair below the floor (royal-500 on white reads under 4.5:1)', () => {
    expect(contrast(paintedColour(NIDRA_ROYAL_RAMP[500])!, WHITE)).toBeLessThan(4.5)
    expect(contrast(paintedColour(NIDRA_ROYAL)!, WHITE)).toBeGreaterThan(12)
  })
})

describe('Nidra skin: dark is a design of its own, not an inheritance', () => {
  const DARK = '[data-theme="dark"][data-skin="nidra"]'
  const LIGHT = '[data-skin="nidra"]'
  const skinDecls = layerDeclarations().filter(d => d.file.endsWith('/skin-nidra.css') && !d.conditional)
  const lightNames = new Set(skinDecls.filter(d => d.selector === LIGHT).map(d => d.name))
  const darkNames = new Set(skinDecls.filter(d => d.selector === DARK).map(d => d.name))
  /** Roles that are theme-invariant on purpose. */
  const INVARIANT = /^--mn-(editor-paper-|font-|radius-|label-display|texture-display|tracking-|focus-ring$|material-(popover-(tint|solid|bg|filter|shadow)|specular|lift)$|shadow-card$)/

  it('restates for dark every colour the light block sets (a light value would otherwise show through)', () => {
    const missing = [...lightNames].filter(name => !INVARIANT.test(name) && !darkNames.has(name)).sort()
    expect(missing).toEqual([])
  })

  it('answers every role theme-dark.css sets, except the global dataviz and contested-stance roles', () => {
    const themeDark = layerDeclarations().filter(d => d.file.endsWith('/theme-dark.css') && d.selector === '[data-theme="dark"]')
    const GLOBAL = /^--mn-(chart-|stance-contested-|color-interactive-hover$|shadow-primary$)/
    const unanswered = [...new Set(themeDark.map(d => d.name))]
      .filter(name => !GLOBAL.test(name) && !darkNames.has(name) && !lightNames.has(name)).sort()
    expect(unanswered).toEqual([])
  })

  it('climbs with elevation: canvas < panel < base < editor < raised < elevated < overlay in lightness', () => {
    const order = ['canvas', 'panel', 'base', 'editor', 'raised', 'elevated', 'overlay'] as const
    const s = surfaces('dark')
    const lum = (c: Rgba) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    for (let i = 1; i < order.length; i++) {
      expect(lum(s[order[i]!]!), `${order[i]} above ${order[i - 1]}`).toBeGreaterThanOrEqual(lum(s[order[i - 1]!]!))
    }
  })

  it('reads every reference step it names from reference.css (no ramp of its own)', () => {
    const css = stripComments(readFileSync(join(REPO_ROOT, TOKEN_CSS_DIR, 'skin-nidra.css'), 'utf8'))
    const reference = readFileSync(join(REPO_ROOT, TOKEN_CSS_DIR, 'reference.css'), 'utf8')
    const named = [...new Set([...css.matchAll(/var\((--mn-ref-[a-z0-9-]+)\)/g)].map(m => m[1]!))]
    expect(named.length).toBeGreaterThan(20)
    expect(named.filter(name => !new RegExp(`${name}:`).test(reference))).toEqual([])
    expect(css).not.toMatch(/--mn-ref-[a-z0-9-]+\s*:/)
  })
})
