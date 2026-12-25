/**
 * REAL test, NO MOCKS: the code block's ground, resolved through the shipped CSS for every skin and theme the
 * app can apply. `--mn-color-surface-code` had no value in the token layer, so the editor's light fallback
 * (#f3f1ec) painted under every dark skin's pale code.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ALL_SKIN_THEMES, compositeOver, contrast, effectiveTokens, layerDeclarations, paintedColour, type Rgba, resolveToken,
} from './token-cascade.js'
import { REPO_ROOT, stripComments } from './token-reference-scan.js'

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

/**
 * The Paper and Classic Word pages are light sheets in every theme. The editor re-scopes the roles on the sheet, so what
 * holds on the root says nothing there: whatever the sheet does not restate is inherited from the root, already resolved.
 */
describe('--mn-color-surface-code: code is readable on a physical page, day and night', () => {
  const host = stripComments(readFileSync(join(REPO_ROOT, 'packages/runtime/src/editor-host.ts'), 'utf8'))
  for (const material of ['paper', 'classic-word']) {
    const at = host.search(new RegExp(`:host\\(\\[editor-material='${material}'\\]\\) \\.editor-mount \\.ProseMirror(?:,|\\s*\\{)[^{}]*\\{?\\s*color-scheme: light`))
    if (at < 0) throw new Error(`no sheet block for ${material} in editor-host.ts`)
    const open = host.indexOf('{', at)
    const sheetRoles = [...host.slice(open, host.indexOf('}', open)).matchAll(/(--mn-[\w-]+)\s*:\s*([^;]+);/g)]
    const pageRoles = layerDeclarations().filter(d => d.selector === `[data-editor-material="${material}"]`)
    if (!pageRoles.length) throw new Error(`no root block for ${material} in the token layer`)
    for (const root of ALL_SKIN_THEMES) {
      it(`${material}, ${root.skin} ${root.theme}`, () => {
        // The page's own colours are on the root too, by the attribute the reader's choice stamps there.
        const above = new Map(effectiveTokens(root))
        for (const d of pageRoles) above.set(d.name, d.value)
        const tokens = new Map<string, string>()
        for (const name of above.keys()) { try { tokens.set(name, resolveToken(above, name)) } catch { /* a role that needs a component's own scope */ } }
        for (const [, name, value] of sheetRoles) tokens.set(name!, value!.trim())
        const colour = (name: string): Rgba => {
          const painted = paintedColour(resolveToken(tokens, name))
          if (!painted) throw new Error(`${name} is not a colour: ${resolveToken(tokens, name)}`)
          return painted
        }
        const sheet = compositeOver(colour('--mn-color-surface-editor'), WHITE)
        const ground = compositeOver(colour('--mn-color-surface-code'), sheet)
        expect(contrast(compositeOver(colour('--mn-color-text-primary'), ground), ground)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})
