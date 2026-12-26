/** The --mn-flat-* roles over the shipped CSS: Sophia sets all ten, in both themes, and nothing else sets any. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALL_SKIN_THEMES, compositeOver, contrast, effectiveTokens, paintedColour, type Rgba, resolveToken } from './token-cascade.js'
import { REPO_ROOT, stripComments, TOKEN_CSS_DIR } from './token-reference-scan.js'

const FLAT = {
  '--mn-flat-region-radius': '0',
  '--mn-flat-region-shadow': 'none',
  '--mn-flat-region-border': '0 solid transparent',
  '--mn-flat-region-image': 'none',
  '--mn-flat-control-radius': '3px',
  '--mn-flat-label-case': 'none',
  '--mn-flat-label-caps': 'normal',
  '--mn-flat-label-tracking': '0',
}
const CSS = join(REPO_ROOT, TOKEN_CSS_DIR)
const ALL = [...Object.keys(FLAT), '--mn-flat-float-shadow', '--mn-flat-quiet'].sort()
const WHITE: Rgba = [255, 255, 255, 1]

describe('The flat roles', () => {
  it('are set by the Sophia skin alone', () => {
    for (const file of readdirSync(CSS).filter(name => name.endsWith('.css'))) {
      const set = [...stripComments(readFileSync(join(CSS, file), 'utf8')).matchAll(/(--mn-flat-[\w-]+)\s*:/g)].map(m => m[1]!)
      expect([...new Set(set)].sort(), file).toEqual(file === 'skin-emporium.css' ? ALL : [])
    }
    for (const root of ALL_SKIN_THEMES.filter(one => one.skin !== 'emporium')) {
      expect(Object.keys(effectiveTokens(root)).filter(name => name.startsWith('--mn-flat-')), `${root.skin} ${root.theme}`).toEqual([])
    }
  })

  for (const theme of ['light', 'dark'] as const) {
    it(`have Sophia's values, ${theme}`, () => {
      const tokens = effectiveTokens({ skin: 'emporium', theme })
      for (const [name, value] of Object.entries(FLAT)) expect(resolveToken(tokens, name), name).toBe(value)
      expect(resolveToken(tokens, '--mn-flat-float-shadow')).toBe(theme === 'dark' ? 'none' : '0 6px 20px rgb(33 52 56 / 0.20)')
      const colour = (name: string) => paintedColour(resolveToken(tokens, name))!
      for (const ground of ['--mn-color-surface-base', '--mn-color-surface-panel', '--mn-color-surface-chrome', '--mn-color-surface-raised']) {
        expect(contrast(colour('--mn-flat-quiet'), compositeOver(colour(ground), WHITE)), ground).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
