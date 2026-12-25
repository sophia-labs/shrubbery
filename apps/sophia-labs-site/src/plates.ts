/**
 * plates.ts — the engraved plates the site publishes, and which of them have a
 * drawing of their own for the night.
 *
 * To add a night drawing: put `<plate>-night.webp` (same sheet) beside the day
 * file in public/plates/ and add the name to NIGHT_PLATES. Nothing else
 * changes. A plate that is not in the list is reversed by the filter in
 * site.css when the page is dark.
 */
const sheets = {
  keeper: [1400, 1120], yorick: [560, 560], swift: [788, 370], shelves: [480, 288],
  post: [720, 572], quill: [480, 288], meridian: [480, 288], lyre: [540, 430], gate: [960, 592],
} as const

export type Plate = keyof typeof sheets

/** The one list: plates with a night file. */
export const NIGHT_PLATES: readonly Plate[] = ['keeper', 'yorick', 'swift', 'shelves', 'post', 'quill', 'lyre', 'gate']

export const PLATES = Object.keys(sheets) as Plate[]

/**
 * The cuts are ornamental, so `alt` is empty. A plate with a night drawing is
 * followed by a box of the same shape that names the night file in a custom
 * property. site.css shows one of the two by the page's theme, and only the
 * dark theme uses the property, so by day the night file is never fetched.
 * (A hidden lazy <img> would do, but with script off browsers load it.)
 * theme.js sets the theme, not the system: with script off the page is light
 * and shows the day. Every day plate is lazy, the frontispiece too:
 * a hidden lazy image is not fetched, so the night page skips its day file.
 * By day the frontispiece waits for the stylesheet, then goes first.
 */
export function plate(name: Plate, night: readonly Plate[] = NIGHT_PLATES): string {
  const [width, height] = sheets[name]
  const priority = name === 'keeper' ? 'loading="lazy" fetchpriority="high"' : 'loading="lazy" decoding="async"'
  const has = night.includes(name)
  const day = `<img class="plate ${name}${has ? ' by-day' : ''}" alt="" src="/plates/${name}.webp" width="${width}" height="${height}" ${priority}>`
  return has ? `${day}<span class="plate ${name} by-night" style="aspect-ratio: ${width} / ${height}; --site-night: url(/plates/${name}-night.webp)"></span>` : day
}
