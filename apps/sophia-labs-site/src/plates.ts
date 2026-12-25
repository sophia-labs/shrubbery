/**
 * plates.ts — the engraved plates the pages print, and which of them have a
 * drawing of their own for the night.
 *
 * To add a night drawing: put `<plate>-night.webp` (same sheet) beside the day
 * file in public/plates/ and add the name to NIGHT_PLATES. Nothing else
 * changes. A plate that is not in the list is reversed by the filter in
 * site.css when the page is dark.
 */
const sheets = {
  keeper: [1400, 1120], yorick: [560, 560], swift: [788, 370], shelves: [480, 288],
} as const

export type Plate = keyof typeof sheets

/** The one list: plates with a night file. */
export const NIGHT_PLATES: readonly Plate[] = ['yorick']

export const PLATES = Object.keys(sheets) as Plate[]

/**
 * The cuts are ornamental, so `alt` is empty. With a night drawing the plate is
 * printed twice and the page's theme shows one (theme.js sets it, not the
 * system, so with script off the page is light and shows the day). The night
 * image is lazy and not displayed by day, so a reader by day never fetches it.
 */
export function plate(name: Plate, night: readonly Plate[] = NIGHT_PLATES): string {
  const [width, height] = sheets[name]
  const lazy = 'loading="lazy" decoding="async"'
  const img = (file: string, classes: string, priority: string) =>
    `<img class="plate ${classes}" alt="" src="/plates/${file}.webp" width="${width}" height="${height}" ${priority}>`
  const has = night.includes(name)
  const day = img(name, has ? `${name} by-day` : name, name === 'keeper' ? 'fetchpriority="high"' : lazy)
  return has ? day + img(`${name}-night`, `${name} by-night`, lazy) : day
}
