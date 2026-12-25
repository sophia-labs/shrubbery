/**
 * REAL test, NO MOCKS: the code block's ground, resolved through the shipped CSS for every skin and theme the
 * app can apply. `--mn-color-surface-code` had no value in the token layer, so the editor's light fallback
 * (#f3f1ec) painted under every dark skin's pale code.
 */
import { describe, expect, it } from 'vitest'
import {
  ALL_SKIN_THEMES, compositeOver, contrast, effectiveTokens, paintedColour, type Rgba, resolveToken,
} from './token-cascade.js'

const WHITE: Rgba = [255, 255, 255, 1]

describe('--mn-color-surface-code: code is readable in every skin, day and night', () => {
  for (const root of ALL_SKIN_THEMES) {
    it(`${root.skin} ${root.theme}`, () => {
      const tokens = effectiveTokens(root)
      const colour = (name: string): Rgba => {
        const painted = paintedColour(resolveToken(tokens, name))
        if (!painted) throw new Error(`${name} is not a colour: ${resolveToken(tokens, name)}`)
        return painted
      }
      // The app paints the canvas under the sheet, and the sheet under the block.
      const canvas = compositeOver(colour('--mn-color-surface-canvas'), root.theme === 'dark' ? [0, 0, 0, 1] : WHITE)
      const sheet = compositeOver(colour('--mn-color-surface-editor'), canvas)
      const ground = compositeOver(colour('--mn-color-surface-code'), sheet)
      const ink = compositeOver(colour('--mn-color-text-primary'), ground)
      const former = contrast(compositeOver(colour('--mn-color-text-primary'), [243, 241, 236, 1]), [243, 241, 236, 1])
      if (process.env.CODE_SURFACE_REPORT) console.log(`CODE ${root.skin} ${root.theme} was ${former.toFixed(2)} is ${contrast(ink, ground).toFixed(2)}`)
      expect(contrast(ink, ground)).toBeGreaterThanOrEqual(4.5)
    })
  }
})
