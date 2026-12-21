/**
 * page.ts — the page as plain HTML, rendered at build time.
 *
 * The whole page is in the HTML the server sends, so it reads with JavaScript
 * off: the install command is text in a <pre>. main.ts only defines the
 * elements that need script (the copy buttons). Pure: no DOM, no Node, so the
 * build (vite.config.ts) and the tests call the same function.
 */

import { installCommand, type SiteConfig } from './config.js'
import { readerHtml } from './reader.js'
import { HERO, BROCHURES, SERVICES_INTRO, INSTALL_NOTES, NEXT_STEPS, PAGE_DESCRIPTION, PAGE_TITLE, SITE_NAME, type Brochure } from './content.js'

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
  return `<mn-code-block id="${e(id)}" class="code" prompt wrap${captionAttr} code="${e(text)}"><pre class="fallback" aria-label="${e(label)}"><code>${e(text)}</code></pre></mn-code-block>`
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
    `<meta property="og:image" content="${e(config.origin)}/plates/keeper.png" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${e(PAGE_TITLE)}. ${e(HERO.headline)} ${e(HERO.continuation)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ')
}

/** The words a brochure shows under the config: its bundled variant when `states.<id>` is "bundled". */
export function brochureWords(b: Brochure, config: SiteConfig): Pick<Brochure, 'what' | 'use' | 'bring' | 'state'> {
  const override = config.states[b.id]
  if (override === 'bundled' && b.bundled) return b.bundled
  const state = override ?? (config.releaseVersion && b.releasedState ? b.releasedState(config.releaseVersion) : b.state)
  return { what: b.what, use: b.use, bring: b.bring, state }
}

function brochureHtml(b: Brochure, config: SiteConfig): string {
  const href = config.links[b.link]
  const w = brochureWords(b, config)
  const badge = b.group === 'service' ? ` <span class="badge" title="Bring your own key">${e(SERVICES_INTRO.badge)}</span>` : ''
  return `
        <article class="brochure" id="${e(b.id)}" aria-labelledby="${e(b.id)}-title">
          <h3 id="${e(b.id)}-title">${e(b.name)}${badge}</h3>
          <p class="what">${e(w.what)}</p>${w.use ? `
          <p class="use">${e(w.use)}</p>` : ''}${b.command ? `
          ${codeBlock(b.command, `${b.id}-command`, b.name, false)}` : ''}${b.commandNote ? `
          <p class="command-note">${e(b.commandNote)}</p>` : ''}${w.bring ? `
          <p class="bring"><span class="state-label">You bring</span> ${e(w.bring)}</p>` : ''}${config.requirements[b.id] ? `
          <p class="needs"><span class="state-label">Needs</span> ${e(config.requirements[b.id])}</p>` : ''}
          <p class="state"><span class="state-label">State</span> ${e(w.state)}</p>${href ? `
          <p class="source"><a href="${e(href)}">${e(b.linkLabel)}</a></p>` : ''}
        </article>`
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
  const repos = [...new Set(BROCHURES.map((b) => config.links[b.link]).filter((href): href is string => href !== null))]
  const repoRow = repos.length ? `
      <p class="repos">Repositories · ${repos.map((href) => `<a href="${e(href)}">${e(new URL(href).pathname.replace(/^\//, ''))}</a>`).join(' · ')}</p>` : ''

  const census = "sophia query --graph notes 'SELECT ?g (COUNT(*) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o } } GROUP BY ?g ORDER BY DESC(?n) LIMIT 3'"
  return `${readerHtml(config, e)}
      <section class="local" id="install" aria-labelledby="local-title">
        <div>
          <p class="kicker">Local tools · Preview</p>
          <h2 id="local-title">Run Sophia on your computer.</h2>
          <p class="summary">Work with documents and RDF on disk. Use the CLI for repeatable queries, or let an agent work with a local graph over MCP.</p>
          <p class="note">The local release is separate from Garden. Its bundled app may differ from the web examples.</p>
          <p class="note caution">Keep backups. Engine 0.1.4 can overwrite an existing document when it retries a failed creation. ${config.links.repair?`<a href="${e(config.links.repair)}">See the fix in source</a>.`:''}</p>
        </div>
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
        <h2 id="next-title">Start a local project</h2>
        <p>Start in an empty project folder. Set a separate Sophia home for this terminal before you try the preview.</p>
        ${codeBlock('export SOPHIA_HOME="$HOME/.sophia-preview"', 'profile-command', 'Example profile', false)}
        <p class="note">This home persists on disk. Keep it private. If you connect an agent, keep the project folder private too. Run <code>sophia down</code> in the same terminal to stop this engine.</p>
        <ol class="steps">${steps}
        </ol>
        <div class="query-example">
          <p>Which named graphs hold the most statements? After adding data, ask directly.</p>
          ${codeBlock(census, 'sample-query', 'Count statements by graph', false)}
        </div>
      </section>
      <section class="components" id="components" aria-labelledby="components-title">
        <h2 id="components-title">The Sophia toolkit</h2>
        <ul class="toc">
          ${BROCHURES.map((b) => `<li><a href="#${e(b.id)}">${e(b.name)}</a></li>`).join('\n          ')}
        </ul>
        <div class="brochures">${BROCHURES.filter((b) => b.group === 'core').map((b) => brochureHtml(b, config)).join('')}
        </div>
        <h2 class="services-title" id="services">${e(SERVICES_INTRO.title)}</h2>
        <p class="services-intro">${e(SERVICES_INTRO.body)}</p>
        <div class="brochures services">${BROCHURES.filter((b) => b.group === 'service').map((b) => brochureHtml(b, config)).join('')}
        </div>
      </section>
    </main>
    <footer class="foot">
      <img src="/sophialabslogo.png" alt="" width="32" height="32" loading="lazy">
      ${footer.join('\n      ')}${repoRow}
    </footer>`
}
