/**
 * page.ts — the two pages as plain HTML, rendered at build time.
 *
 * Each page is whole in the HTML the server sends, so it reads with JavaScript
 * off. Pure: no DOM, no Node, so the build (vite.config.ts) and the tests call
 * the same functions.
 */
import type { SiteConfig } from './config.js'
import { HERO, PAGES, SITE_NAME, type PageName } from './content.js'
import { frontHtml } from './front.js'
import { e } from './furniture.js'
import { toolsHtml } from './tools.js'

export interface InstallScript {
  /** Path the build serves the script at. */
  readonly path: '/install.sh'
  readonly sha256: string
  readonly bytes: number
}

export { e as escapeHtml }

/** The lines that go in <head>. */
export function headHtml(config: SiteConfig, page: PageName = 'front'): string {
  const { title, description, path } = PAGES[page]
  const url = config.origin + path
  return [
    `<title>${e(title)}</title>`,
    `<meta name="description" content="${e(description)}" />`,
    `<link rel="canonical" href="${e(url)}" />`,
    `<meta property="og:site_name" content="${e(SITE_NAME)}" />`,
    `<meta property="og:title" content="${e(title)}" />`,
    `<meta property="og:description" content="${e(description)}" />`,
    `<meta property="og:url" content="${e(url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:image" content="${e(config.origin)}/plates/keeper.png" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${e(SITE_NAME)}. ${e(HERO.headline)} ${e(HERO.continuation)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ')
}

export function bodyHtml(config: SiteConfig, script: InstallScript, page: PageName = 'front'): string {
  return page === 'front' ? frontHtml(config) : toolsHtml(config, script)
}
