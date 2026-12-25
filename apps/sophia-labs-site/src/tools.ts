/** /tools/: everything for people who run the software themselves. */
import { installCommand, type SiteConfig } from './config.js'
import { BROCHURES, DESKTOP_RUN, DESKTOP_VERSION, ENGINE_VERSION, INSTALL_NOTES, NEXT_STEPS, SERVICES_INTRO, type Brochure } from './content.js'
import { arrow, e, footer, header, prose } from './furniture.js'
import type { InstallScript } from './page.js'

/**
 * A command as the design system's <mn-code-block> (caption, `$` prompt, copy
 * button), with the same caption and command in plain HTML inside it.
 * Without script the element is unknown and the browser shows those; once it is
 * defined, its shadow root (which has no slot) draws the block and hides them.
 */
function codeBlock(text: string, id: string, label: string): string {
  return `<mn-code-block id="${e(id)}" class="code" prompt wrap label="${e(label)}" code="${e(text)}"><span class="cite">${e(label)}</span><pre class="fallback"><code>${e(text)}</code></pre></mn-code-block>`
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
            <p class="what">${prose(w.what)}</p>${w.use ? `
            <p class="use">${prose(w.use)}</p>` : ''}${b.command ? `
            ${codeBlock(b.command, `${b.id}-command`, b.commandNote ?? b.name)}` : ''}
            <dl class="facts">${w.bring ? `
              <dt>You bring</dt><dd class="bring">${e(w.bring)}</dd>` : ''}${config.requirements[b.id] ? `
              <dt>Needs</dt><dd class="needs">${e(config.requirements[b.id])}</dd>` : ''}
              <dt>State</dt><dd class="state">${e(w.state)}</dd>${href ? `
              <dt>Source</dt><dd><a href="${e(href)}">${e(b.linkLabel)}</a></dd>` : ''}
            </dl>
          </article>`
}

export function toolsHtml(config: SiteConfig, script: InstallScript): string {
  const { links } = config
  const command = installCommand(config)
  const verify = `curl -fsSL ${config.installScriptUrl} | shasum -a 256`
  const desktop = BROCHURES.find(({ id }) => id === 'desktop')!
  const part = (id: string, title: string, body: string) => `
      <section class="part" id="${id}" aria-labelledby="${id}-title">
        <header class="head"><h2 id="${id}-title">${e(title)}</h2></header>
        <div class="matter">${body}
        </div>
      </section>`
  const list = (group: Brochure['group']) =>
    BROCHURES.filter((b) => b.group === group && b !== desktop).map((b) => brochureHtml(b, config)).join('')
  const census = "sophia query --graph notes 'SELECT ?g (COUNT(*) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o } } GROUP BY ?g ORDER BY DESC(?n) LIMIT 3'"

  return `${header(config, 'tools')}
    <main id="main">
      <div class="title">
        <h1>Tools</h1>
        <p class="lede">The desktop app, the command line and the engine, for people who run software themselves, with the state of each. The reader needs none of this.</p>
      </div>${part('desktop', 'The desktop app', `
          <p>${prose(desktop.what)}</p>
          <p>${e(desktop.use!)}</p>
          <dl class="facts">${DESKTOP_RUN.map(([system, words]) => `
            <dt>${e(system)}</dt><dd>${words}</dd>`).join('')}
            <dt>State</dt><dd class="state">${e(brochureWords(desktop, config).state)}</dd>
          </dl>${links.desktop ? `
          <a class="turn" href="${e(links.desktop)}">Download Sophia ${e(DESKTOP_VERSION)}${arrow}</a>` : ''}`)}${part('install', 'The command line', `
          <p>One script installs two programs: <code>sophia</code>, for a person at a terminal, and <code>sophia-mcp</code>, for an agent. ${e(INSTALL_NOTES.platforms)}</p>
          ${codeBlock(command, 'install-command', 'Install command')}
          <p class="cite">${e(INSTALL_NOTES.verify)}</p>
          <p class="cite sha"><a href="${e(script.path)}">install.sh</a> sha256 <code class="hash" id="install-sha256">${e(script.sha256)}</code></p>
          <details class="verify">
            <summary>Check the script before you run it</summary>
            <p>Read it at <a href="${e(script.path)}">${e(script.path)}</a> (${script.bytes} bytes), or compare its checksum with the one above:</p>
            ${codeBlock(verify, 'verify-command', 'Prints its checksum')}
          </details>
          <p>These tools work on their own data, apart from Garden. The app they serve does not include the reader on the front page.</p>
          <p class="caution">Keep backups. Engine ${e(ENGINE_VERSION)}, the one these tools fetch, can overwrite an existing document when it retries a failed creation. ${links.repair ? `<a href="${e(links.repair)}">The fix is in the source</a>` : 'The fix is in the source'} but not yet in an engine release. <code>sophia doctor --wiped --all-graphs</code> lists the documents it appears to have emptied, with a command that reads the lost text and one that restores it. Engine ${e(ENGINE_VERSION)} can empty a restored document again, so save the text in a file of your own as well.</p>`)}${part('next', 'A local project', `
          <p>These steps use an empty folder and a home of their own, so that a trial touches nothing else you keep in Sophia.</p>
          ${codeBlock('export SOPHIA_HOME="$HOME/.sophia-preview"', 'profile-command', 'In an empty folder')}
          <p class="cite">This home stays on disk, and what is in it is private to you. <code>sophia down</code> stops this engine.</p>
          <ol class="steps">${NEXT_STEPS.map((step, i) => `
            <li>
              <h3>${e(step.title)}</h3>
              ${codeBlock(step.command, `step-${i + 1}`, 'In the same terminal')}
              <p>${prose(step.body)}</p>
            </li>`).join('')}
          </ol>
          <h3>A first query</h3>
          <p>This one lists the three named graphs with the most statements.</p>
          ${codeBlock(census, 'sample-query', 'In the same terminal')}`)}${part('components', 'Components', `
          <div class="brochures">${list('core')}
          </div>`)}${part('services', SERVICES_INTRO.title, `
          <p>${e(SERVICES_INTRO.body)}</p>
          <div class="brochures">${list('service')}
          </div>`)}
    </main>
    ${footer(config)}`
}
