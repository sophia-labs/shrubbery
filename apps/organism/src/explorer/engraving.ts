import fox from '../engraving/thread.webp'
import foxNight from '../engraving/thread-night.webp'

const plate = (when: 'day' | 'night', src: string) =>
  '<img class="folio folio-' + when + '" src="' + src + '" width="320" height="125" alt="" loading="lazy" draggable="false">'

/** Vite gives the hosted print a content hash. The library build embeds it
 * in Sophia.html so an offline copy never needs a companion file.
 * The sheet is drawn once for each theme and glass.css shows one, on the same
 * data-dark the page follows; lazy, so a hosted page fetches only the one shown. */
export function folio() {
  return plate('day', fox) + plate('night', foxNight)
}
