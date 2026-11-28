/**
 * page.ts — the page as plain HTML, rendered at build time.
 *
 * The whole page is in the HTML the server sends, so it reads with JavaScript
 * off: the install command is text in a <pre>. main.ts only defines the
 * elements that need script (the copy buttons). Pure: no DOM, no Node, so the
 * build (vite.config.ts) and the tests call the same function.
 */

import { installCommand, type SiteConfig } from './config.js'
import { HERO, INSTALL_NOTES, MEASURED, NEXT_STEPS, PAGE_DESCRIPTION, PAGE_TITLE, SITE_NAME } from './content.js'

export interface InstallScript {
  /** Path the build serves the script at. */
  readonly path: '/install.sh'
  readonly sha256: string
  readonly bytes: number
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const e = escapeHtml

/**
 * A command as the design system's <mn-code-block> (caption, `$` prompt, copy
 * button), with the same command as a plain <pre> inside it. Without script
 * the element is unknown and the browser shows the <pre>; once it is defined,
 * its shadow root (which has no slot) draws the block and the <pre> is hidden.
 */
function codeBlock(text: string, id: string, label: string, caption = true): string {
  const captionAttr = caption ? ` label="${e(label)}"` : ''
  return `<mn-code-block id="${e(id)}" class="code" prompt${captionAttr} code="${e(text)}"><pre class="fallback" aria-label="${e(label)}"><code>${e(text)}</code></pre></mn-code-block>`
}

/** The lines that go in <head>. */
export function headHtml(config: SiteConfig): string {
  return [
    `<title>${e(PAGE_TITLE)}</title>`,
    `<meta name="description" content="${e(PAGE_DESCRIPTION)}" />`,
    `<link rel="canonical" href="${e(config.origin)}/" />`,
    `<meta property="og:site_name" content="${e(SITE_NAME)}" />`,
    `<meta property="og:title" content="${e(PAGE_TITLE)}" />`,
    `<meta property="og:description" content="${e(PAGE_DESCRIPTION)}" />`,
    `<meta property="og:url" content="${e(config.origin)}/" />`,
    `<meta property="og:type" content="website" />`,
  ].join('\n    ')
}

/** The page body. */
export function bodyHtml(config: SiteConfig, script: InstallScript): string {
  const command = installCommand(config)
  const verify = `curl -fsSL ${config.installScriptUrl} | shasum -a 256`
  const version = config.releaseVersion ? ` <span class="version">sophia ${e(config.releaseVersion)}</span>` : ''
  const steps = NEXT_STEPS.map((step, i) => `
        <li class="step">
          <h3><span class="step-n">${i + 1}</span> ${e(step.title)}</h3>
          ${codeBlock(step.command, `step-${i + 1}`, step.title, false)}
          <p>${e(step.body)}</p>
        </li>`).join('')
  const footer: string[] = [`<span>${e(SITE_NAME)}</span>`]
  if (config.licenseLine) footer.push(`<span class="license">${e(config.licenseLine)}</span>`)
  if (config.contactEmail) footer.push(`<a href="mailto:${e(config.contactEmail)}">${e(config.contactEmail)}</a>`)
  if (config.links.cli) footer.push(`<a href="${e(config.links.cli)}">Source of sophia</a>`)

  return `<a class="skip" href="#main">Skip to the install command</a>
    <header class="bar">
      <a class="wordmark" href="/">${e(SITE_NAME)}</a>
      <nav aria-label="Page">
        <a href="#install">Install</a>
        <a href="#next">Next</a>
      </nav>
    </header>
    <main id="main">
      <section class="hero" id="install" aria-labelledby="hero-title">
        <h1 id="hero-title">${e(HERO.headline)}</h1>
        <p class="lede">${e(HERO.lede)}</p>
        <div class="install">
          <p class="install-label">Install the CLI${version}</p>
          ${codeBlock(command, 'install-command', 'Install command')}
          <p class="sha">
            <a href="${e(script.path)}">install.sh</a> sha256
            <code class="hash" id="install-sha256">${e(script.sha256)}</code>
          </p>
          <details class="verify">
            <summary>Check the script before you run it</summary>
            <p>Read it at <a href="${e(script.path)}">${e(script.path)}</a> (${script.bytes} bytes), or compare its checksum with the one above:</p>
            ${codeBlock(verify, 'verify-command', 'Checksum command', false)}
          </details>
          <p class="note">${e(INSTALL_NOTES.platforms)} ${e(INSTALL_NOTES.verify)}</p>
        </div>
      </section>
      <section class="next" id="next" aria-labelledby="next-title">
        <h2 id="next-title">What happens next</h2>
        <ol class="steps">${steps}
        </ol>
        <p class="note">${e(MEASURED)}</p>
      </section>
    </main>
    <footer class="foot">
      ${footer.join('\n      ')}
    </footer>`
}
