/** What both pages share: escaping, the header and the footer. */
import { SITE_NAME } from './content.js'
import type { SiteConfig } from './config.js'

export function e(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Words with `commands` in them, escaped, the commands set as code. */
export const prose = (words: string): string => e(words).replace(/`([^`]+)`/g, '<code>$1</code>')

export const arrow = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>`

export function header({ links }: SiteConfig, page: 'front' | 'tools'): string {
  const front = page === 'front' ? '' : '/'
  return `<a class="skip" href="#main">Skip to the text</a>
    <header class="bar">
      <a class="wordmark" href="/"><img src="/sophialabslogo.png" alt="" width="44" height="44">${e(SITE_NAME)}</a>
      <nav aria-label="Site">
        <a href="${front}#cases">Examples</a>
        <a href="${front}#collections">Material</a>
        <a href="${front}#limits">Limits</a>
        <a href="${front}#colophon">Colophon</a>
        <a href="/tools/"${page === 'tools' ? ' aria-current="page"' : ''}>Tools</a>
      </nav>
      ${links.garden ? `<a href="${e(links.garden)}" class="garden">Open Garden${arrow}</a>` : ''}
    </header>`
}

export function footer({ licenseLine }: SiteConfig): string {
  return `<footer class="foot">
      <img src="/sophialabslogo.png" alt="" width="32" height="32" loading="lazy">
      <span>${e(SITE_NAME)}</span>${licenseLine ? `
      <span class="license">${e(licenseLine)}</span>` : ''}
    </footer>`
}
