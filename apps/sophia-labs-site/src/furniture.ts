/** What both pages share: escaping, the header and the footer. */
import { signSvg } from '@shrubbery/nucleus/signs'
import { SITE_NAME } from './content.js'
import type { SiteConfig } from './config.js'

export function e(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Words with `commands` in them, escaped, the commands set as code. */
export const prose = (words: string): string => e(words).replace(/`([^`]+)`/g, '<code>$1</code>')

export const arrow = signSvg('arrow-right', 19)

export function header({ links }: SiteConfig, page: 'front' | 'tools'): string {
  const front = page === 'front' ? '' : '/'
  return `<a class="skip" href="#main">Skip to the text</a>
    <header class="bar" id="top">
      <a class="wordmark" href="/">${signSvg('sprout', 38)}${e(SITE_NAME)}</a>
      <nav aria-label="Site">
        <a href="${front}#examples">Examples</a>
        <a href="${front}#collections">Material</a>
        <a href="${front}#limits">Limits</a>
        <a href="${front}#colophon">Colophon</a>
        <a href="/tools/"${page === 'tools' ? ' aria-current="page"' : ''}>Tools</a>
      </nav>
      ${links.garden ? `<a href="${e(links.garden)}" class="garden">Open Garden${signSvg('arrow-up-right', 17)}</a>` : ''}
    </header>`
}

export function footer({ licenseLine }: SiteConfig): string {
  return `<footer class="foot">
      ${signSvg('sprout', 30)}
      <span>${e(SITE_NAME)}</span>${licenseLine ? `
      <span class="license">${e(licenseLine)}</span>` : ''}
      <a href="#top">Back to top ${signSvg('arrow-up', 17)}</a>
    </footer>`
}
