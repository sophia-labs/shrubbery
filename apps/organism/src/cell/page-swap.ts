/**
 * page-swap.ts: leaving for another page of this site without the crossfade between pages (index.html,
 * `@view-transition`). Chromium can leave the incoming page frozen behind the last picture of this one when the whole
 * workspace is replaced: the page runs, and draws no frame. Opt out before such a navigation; a cached Back gets the
 * crossfade again.
 */
export function swapWithoutCrossfade(): void {
  const swap = document.createElement('style')
  swap.textContent = '@view-transition { navigation: none; }'
  document.head.append(swap)
  window.addEventListener('pageshow', () => swap.remove(), { once: true })
}

/** The bar's links to other apps, wherever a bar is: each replaces the page. */
export function swapAppLinksWithoutCrossfade(root: Document = document): void {
  root.addEventListener('click', event => {
    const link = event.composedPath().find(node => node instanceof HTMLAnchorElement && node.hasAttribute('data-app-link')) as HTMLAnchorElement | undefined
    if (link && link.target !== '_blank' && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) swapWithoutCrossfade()
  }, { capture: true })
}
