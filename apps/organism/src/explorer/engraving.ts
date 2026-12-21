import fox from '../engraving/thread.webp'

/** Vite gives the hosted print a content hash. The library build embeds it
 * in Sophia.html so an offline copy never needs a companion file. */
export function folio() {
  return '<img class="folio" src="' + fox + '" width="320" height="125" alt="" draggable="false">'
}
