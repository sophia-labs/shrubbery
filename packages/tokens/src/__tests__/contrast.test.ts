/**
 * Contrast of the semantic text-on-surface pairs, for every skin in every theme,
 * resolved from the shipped CSS (no table of hexes). Body, muted and status text
 * need 4.5:1; large text and focus rings 3:1. A scrim must stay translucent.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { ALL_SKIN_THEMES, compositeOver, contrast, effectiveTokens, paintedColour, resolveToken, type Rgba } from './token-cascade.js'
import { REPO_ROOT, stripComments, tokenLayerFiles } from './token-reference-scan.js'

type Tokens = ReadonlyMap<string, string>

/**
 * The colours a token can show: itself when solid, each stop of each layer when
 * it is painted with gradients (text has to read over every one of them).
 */
function paints(tokens: Tokens, name: string): Rgba[] {
  const value = resolveToken(tokens, name)
  const stops = value.includes('linear-gradient(')
    ? (value.match(/rgba?\([^()]*\)|#[0-9a-f]{3,8}\b/gi) ?? [])
    : [value]
  return stops.map((stop) => {
    const painted = paintedColour(stop)
    if (!painted) throw new Error(`${name}: not a colour this cascade reads: ${value}`)
    return painted
  })
}

const color = (tokens: Tokens, name: string): Rgba => paints(tokens, name)[0]!

const SURFACES = [
  'canvas', 'base', 'editor', 'panel', 'chrome', 'raised', 'elevated', 'overlay', 'subtle', 'warm', 'sunken',
].map((s) => `--mn-color-surface-${s}`)
const PAPERS = ['editor', 'panel', 'raised'].map((s) => `--mn-color-surface-${s}`)

interface Pair {
  fg: string
  bg: string
  floor: number
  /** What a translucent background is laid over. */
  under: string
}

const pair = (fg: string, bg: string, floor = 4.5, under = '--mn-color-surface-base'): Pair => ({
  fg: `--mn-${fg}`,
  bg: bg.startsWith('--') ? bg : `--mn-${bg}`,
  floor,
  under,
})

const PAIRS: Pair[] = [
  ...['primary', 'secondary', 'tertiary', 'muted', 'quiet', 'title'].flatMap((role) =>
    SURFACES.map((bg) => pair(`color-text-${role}`, bg)),
  ),
  ...['primary', 'secondary', 'muted'].flatMap((role) =>
    ['interactive-hover', 'interactive-selected', 'surface-accent', 'surface-accent-strong'].map((wash) =>
      pair(`color-text-${role}`, `color-${wash}`, 4.5, '--mn-color-surface-panel'),
    ),
  ),
  ...['link', 'accent', 'danger', 'warning', 'success'].flatMap((role) =>
    PAPERS.map((bg) => pair(`color-text-${role}`, bg)),
  ),
  ...['danger', 'warning', 'success', 'info'].map((s) => pair(`color-${s}`, `color-${s}-surface`)),
  pair('color-text-on-accent', 'color-accent'),
  // Filled danger buttons and warning banners write on the status colour itself.
  pair('color-text-on-accent', 'color-danger'),
  pair('color-text-on-accent', 'color-warning'),
  pair('color-on-danger', 'color-action-danger'),
  pair('color-on-warning', 'color-action-warning'),
  ...['top-bar', 'bottom-bar'].flatMap((bar) => [
    pair(`${bar}-text`, `${bar}-bg`),
    pair(`${bar}-text-muted`, `${bar}-bg`),
  ]),
  ...[...SURFACES, '--mn-top-bar-bg', '--mn-bottom-bar-bg'].map((bg) => pair('focus-ring-color', bg, 3)),
]

/**
 * Pairs that fail today, keyed "skin/theme fg on bg", with the measured ratio.
 * The list may only shrink: a pair that starts passing must be removed, and a
 * pair may not get worse than it is recorded.
 */
const KNOWN: Record<string, number> = {
  // 98 fails by design: period chrome, teal desktop, title-bar gradient.
  '98/light text-primary on surface-canvas': 4.40,
  '98/light text-secondary on surface-canvas': 3.41,
  '98/light text-tertiary on surface-canvas': 2.46,
  '98/light text-muted on surface-canvas': 2.04,
  '98/light text-quiet on surface-canvas': 2.46,
  '98/light text-title on surface-canvas': 4.40,
  '98/light text-muted on interactive-selected': 4.02,
  '98/light text-danger on surface-panel': 3.45,
  '98/light text-danger on surface-raised': 3.45,
  '98/light text-warning on surface-panel': 2.76,
  '98/light text-warning on surface-raised': 2.76,
  '98/light text-success on surface-panel': 3.77,
  '98/light text-success on surface-raised': 3.77,
  '98/light success on success-surface': 4.14,
  '98/light top-bar-text on top-bar-bg': 4.01,
  '98/light top-bar-text-muted on top-bar-bg': 4.01,
  '98/light focus-ring-color on top-bar-bg': 1.31,
  '98/dark text-on-accent on danger': 2.43,
  '98/dark text-on-accent on warning': 1.07,
  // Hot Dog Stand by design: its black ring is for the yellow and silver, not the black caption.
  'hotdog-stand/light focus-ring-color on top-bar-bg': 1.00,
  'hotdog-stand/dark focus-ring-color on top-bar-bg': 1.00,
  // Glass: the canvas is the blue desktop behind the panes; one ring colour cannot serve it and the paper.
  'glass/light text-primary on surface-canvas': 4.32,
  'glass/light text-secondary on surface-canvas': 2.63,
  'glass/light text-tertiary on surface-canvas': 1.75,
  'glass/light text-muted on surface-canvas': 2.42,
  'glass/light text-quiet on surface-canvas': 1.80,
  'glass/light focus-ring-color on surface-canvas': 1.41,
  'glass/light focus-ring-color on top-bar-bg': 1.64,
  // Nidra: one ring colour for light paper and the royal masthead; needs a per-bar ring in the component.
  'nidra/light focus-ring-color on top-bar-bg': 2.59,
}

function measure(tokens: Tokens, { fg, bg, under }: Pair): number {
  const canvas = color(tokens, '--mn-color-surface-canvas')
  const base = compositeOver(color(tokens, under), compositeOver(canvas, [255, 255, 255, 1]))
  const ink = color(tokens, fg)
  return Math.min(
    ...paints(tokens, bg).map((paint) => {
      const background = compositeOver(paint, base)
      return contrast(compositeOver(ink, background), background)
    }),
  )
}

const short = (name: string) => name.replace(/^--mn-(color-)?/, '')

describe.each(ALL_SKIN_THEMES)('$skin / $theme', ({ skin, theme }) => {
  const tokens = effectiveTokens({ skin, theme })

  it('keeps every text and focus pair above its floor', () => {
    const failures: string[] = []
    for (const p of PAIRS) {
      const key = `${skin}/${theme} ${short(p.fg)} on ${short(p.bg)}`
      const ratio = measure(tokens, p)
      const known = KNOWN[key]
      if (known !== undefined) {
        if (ratio >= p.floor) failures.push(`${key}: now ${ratio.toFixed(2)}, remove it from KNOWN`)
        else if (ratio < known - 0.005) failures.push(`${key}: ${ratio.toFixed(2)}, worse than the recorded ${known}`)
      } else if (ratio < p.floor) {
        failures.push(`${key}: ${ratio.toFixed(2)} < ${p.floor}`)
      }
    }
    expect(failures).toEqual([])
  })

  it('speaks interface text in the chrome face', () => {
    expect(resolveToken(tokens, '--mn-font-ui')).toBe(resolveToken(tokens, '--mn-font-chrome'))
  })

  it('has a translucent scrim', () => {
    const scrim = color(tokens, '--mn-color-backdrop')
    expect(scrim[3]).toBeGreaterThan(0)
    expect(scrim[3]).toBeLessThan(1)
  })
})

it('holds no known exception for a pair it does not measure', () => {
  const measured = new Set(
    ALL_SKIN_THEMES.flatMap(({ skin, theme }) =>
      PAIRS.map((p) => `${skin}/${theme} ${short(p.fg)} on ${short(p.bg)}`),
    ),
  )
  expect(Object.keys(KNOWN).filter((key) => !measured.has(key))).toEqual([])
})

it('draws the default focus ring at 2px', () => {
  const ring = effectiveTokens({ skin: 'garden', theme: 'light' }).get('--mn-focus-ring')
  expect(ring).toMatch(/^0 0 0 2px var\(--mn-focus-ring-color\)/)
})

it('takes every duration from the motion tokens, so reduced motion reaches it', () => {
  // editor-material.css is owned elsewhere and not held to this yet.
  const offenders = tokenLayerFiles(REPO_ROOT)
    .filter((f) => !f.endsWith('editor-material.css'))
    .flatMap((f) =>
      stripComments(readFileSync(join(REPO_ROOT, f), 'utf8'))
        .split(';')
        .filter((line) => /(^|[\s{])(transition|animation)(-duration|-delay)?\s*:[^;]*\b[\d.]+m?s\b/.test(line))
        .map((line) => `${f}: ${line.trim().split('\n').pop()}`),
    )
  expect(offenders).toEqual([])
})
