/** Small monochrome signs printed with Goo Classic. Render each SVG as one
 * parsed fragment so its children survive happy-dom and the portable reader.
 * Presentation values are escaped. Only the internal plates supply path data. */
import { html, type TemplateResult } from 'lit'
import { unsafeHTML } from 'lit/directives/unsafe-html.js'
import { signInk, signNames, signPath } from '@shrubbery/nucleus/signs'

export type IconName = string

export interface IconOptions {
  size?: number
  /** Legacy line icons accepted a width. Each engraved silhouette has its own weight. */
  strokeWidth?: number
  class?: string
  color?: string
}

/**
 * What `icon()` returns: an `unsafeHTML` directive result (the inline <svg>) for a
 * known glyph, or a TemplateResult placeholder span for an unknown one. Both are
 * valid Lit child values, so a caller always writes `${icon('x')}` unchanged.
 *
 * NB the directive is returned DIRECTLY (not wrapped in html`${…}`): under happy-dom
 * a `html`${unsafeHTML(svg)}`` wrapper nested as a child renders the broken `<?>`
 * text — returning the bare directive renders the real <svg> with its path children.
 */
export type IconResult = TemplateResult | ReturnType<typeof unsafeHTML>

// Memo cache so identical icon() calls return the SAME instance across renders.
// Without this, the SVG DOM is re-created on every parent re-render (resetting any
// CSS animation like mn-icon-spin to frame 0). Cache size is bounded by the small,
// stable (name × size × strokeWidth × class × color) product; no eviction needed.
const iconTemplateCache = new Map<string, IconResult>()

/** Escape a value for safe inclusion in a double-quoted SVG/HTML attribute. */
function attr(v: string): string {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function icon(name: IconName | string, options: IconOptions = {}): IconResult {
  const { size = 16, strokeWidth = 2, class: className = '', color } = options

  const cacheKey = `${name}|${size}|${strokeWidth}|${className}|${color ?? ''}`
  const cached = iconTemplateCache.get(cacheKey)
  if (cached) return cached

  const children = signInk(name)

  if (!children) {
    console.warn(`[icons] Unknown icon: "${name}"`)
    // Return an empty, sized placeholder rather than nothing (keeps layout stable).
    const placeholder = html`<span
      class="mn-icon icon-placeholder"
      style="width: ${size}px; height: ${size}px; display: inline-block;"
    ></span>`
    iconTemplateCache.set(cacheKey, placeholder)
    return placeholder
  }

  const cls = className ? `mn-icon ${className}` : 'mn-icon'
  const tint = color ? ` color="${attr(color)}"` : ''
  const svgString =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${attr(String(size))}" height="${attr(String(size))}"` +
    ` viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="${attr(cls)}"${tint}` +
    ` style="display:inline-block;vertical-align:middle;flex-shrink:0;pointer-events:none">${children}</svg>`
  const result = unsafeHTML(svgString)
  iconTemplateCache.set(cacheKey, result)
  return result
}

const glyphNames = new Map<string, string>([
  ['◆','diamond'], ['↑','arrow-up'], ['⏸','pause'], ['⚠','alert-triangle'], ['—','minus'],
  ['?','help'], ['✓','check'], ['!','alert-circle'], ['#','hash'], ['←','arrow-left'],
  ['→','arrow-right'], ['◫','split'], ['⌖','target'], ['↻','refresh'], ['⌂','home'],
  ['✦','star'], ['▤','layers'], ['◷','clock'],
])

/** Badge and chip models can also supply literal text, such as a version prefix. */
export function statusGlyph(glyph: string, size = 12): IconResult | string {
  const name = glyphNames.get(glyph)
  return name ? icon(name, { size }) : glyph
}

/** The filled paths inherit the ink from their own shadow tree. */
export const iconStyles = `
  .mn-icon {
    display: inline-block;
    vertical-align: middle;
    flex-shrink: 0;
    fill: currentColor;
  }

  .mn-icon-spin {
    animation: mn-icon-spin 1s linear infinite;
  }

  @keyframes mn-icon-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
`

/** Get the list of all available icon names. */
export function getAvailableIcons(): string[] {
  return [...signNames]
}

/** Check whether an icon exists in the registry. */
export function hasIcon(name: string): boolean {
  return Boolean(signPath(name))
}
