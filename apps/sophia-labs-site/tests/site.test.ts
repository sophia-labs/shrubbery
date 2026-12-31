import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { installCommand, resolveConfig } from '../src/config.ts'
import { BROCHURES, CITATION, DESKTOP_VERSION, ENGINE_VERSION, HERO, PAGES } from '../src/content.ts'
import { MOVED, SECTIONS } from '../src/front.ts'
import { bodyHtml as render, escapeHtml, headHtml } from '../src/page.ts'
import { SOURCE_URLS } from '../src/sources.ts'
import { APP_DIR, SCRIPT_FILE, checkInstallScript, readPin, sha256 } from '../scripts/install-script.ts'

/** Most of what follows is about the software, which is on /tools/. */
const bodyHtml = (config: Parameters<typeof render>[0], script: Parameters<typeof render>[1]) => render(config, script, 'tools')
const rawConfig = JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8'))

it('keeps the public page intact on HTML navigations without changing asset caching', () => {
  const rules = readFileSync(join(APP_DIR, 'public', '_headers'), 'utf8').trim().split(/\n\n+/)
  for (const path of ['/', '/index.html', '/tools/', '/tools/index.html']) {
    const block = rules.find(rule => rule.startsWith(path + '\n'))
    expect(block).toContain('Cache-Control: public, max-age=0, must-revalidate, no-transform')
  }
  expect(rules.find(rule => rule.startsWith('/*\n'))).toContain('Content-Security-Policy: ' + readFileSync(join(APP_DIR, 'scripts/csp.txt'), 'utf8').trim() + '\n')
  expect(rules.find(rule => rule.startsWith('/assets/*\n'))).toContain('max-age=31536000, immutable')
})

describe('the install script', () => {
  it('is the pinned sophia-mcp script, byte for byte', () => {
    const script = checkInstallScript()
    expect(script.sha256).toBe(readPin().sha256)
    expect(script.sha256).toBe(sha256(readFileSync(SCRIPT_FILE)))
  })

  it('is refused when SOPHIA_MCP_DIR holds a different script', () => {
    // A directory whose scripts/install.sh is not ours: this app's own scripts/ has none, so point at a fixture.
    const dir = join(APP_DIR, 'tests', 'fixtures', 'other-mcp')
    expect(() => checkInstallScript({ SOPHIA_MCP_DIR: dir })).toThrow(/differs from/)
  })

  it('matches the sophia-mcp checkout named by SOPHIA_MCP_DIR, when one is named', () => {
    if (!process.env.SOPHIA_MCP_DIR) return
    expect(() => checkInstallScript()).not.toThrow()
  })
})

describe('the config', () => {
  it('derives the install command from the one URL', () => {
    const config = resolveConfig(rawConfig, { SITE_INSTALL_URL: 'https://example.org/i.sh' })
    expect(installCommand(config)).toBe('curl -fsSL https://example.org/i.sh | sh')
  })

  it('names the licenses the repositories carry, in the colophon and not in the footer', () => {
    const config = resolveConfig(rawConfig)
    expect(config.licenseLine).toBeNull()
    const front = render(config, checkInstallScript())
    expect(readFileSync(join(APP_DIR, '../../LICENSE'), 'utf8')).toContain('# PolyForm Noncommercial License 1.0.0')
    expect(front).toContain(`<a href="${config.links.license}">PolyForm Noncommercial 1.0.0</a>`)
    // The copyright holder is named in the license files; neither page repeats the name.
    const [, holder] = readFileSync(join(APP_DIR, '../../NOTICE.md'), 'utf8').match(/Copyright ([A-Z]\w+ [A-Z]\w+)/)!
    expect(front).toContain('<dd>Sophia Labs.</dd>')
    for (const page of ['front', 'tools'] as const) {
      for (const name of holder.split(' ')) expect(headHtml(config, page) + render(config, checkInstallScript(), page)).not.toContain(name)
    }
    expect(front).not.toContain('class="license"')
  })

  it('prints a contact only when one is configured', () => {
    expect(render(resolveConfig(rawConfig), checkInstallScript())).not.toContain('mailto:')
    expect(render(resolveConfig(rawConfig, { SITE_CONTACT_EMAIL: 'desk@example.org' }), checkInstallScript())).toContain('mailto:desk@example.org')
  })

  it('prints a license line only when one is configured', () => {
    const config = resolveConfig(rawConfig, { SITE_LICENSE_LINE: 'A license line' })
    expect(bodyHtml(config, checkInstallScript())).toContain('<span class="license">A license line</span>')
  })

  it('refuses a non-https install URL', () => {
    expect(() => resolveConfig(rawConfig, { SITE_INSTALL_URL: 'http://example.org/i.sh' })).toThrow(/https/)
  })
})

describe('the page without script', () => {
  const config = resolveConfig(rawConfig)
  const script = checkInstallScript()
  const html = bodyHtml(config, script)

  it('carries the install command and the sha256 as text', () => {
    expect(html).toContain(`<code>${escapeHtml(installCommand(config))}</code>`)
    expect(html).toContain(script.sha256)
    expect(html).toContain('href="/install.sh"')
  })

  it('has its commands on the tools page and none on the front page', () => {
    const front = render(config, script)
    expect(front).not.toContain('mn-code-block')
    expect(front).not.toContain(escapeHtml(installCommand(config)))
  })
})

describe('the front page', () => {
  const config = resolveConfig(rawConfig)
  const script = checkInstallScript()
  const html = render(config, script)
  const words = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ')

  it('opens with the approved headline, the two ways in and the state of the download', () => {
    const hero = html.slice(html.indexOf('class="hero"'), html.indexOf('</section>'))
    expect(hero).toContain('>Footnotes <em>you can query.</em></h1>')
    expect(hero).toContain(escapeHtml(HERO.lede))
    expect(hero).toContain(`<a href="${config.links.reader}" class="primary">Open the reader`)
    expect(hero).toContain(`<a href="${config.links.desktop}" class="secondary">Download the desktop app</a>`)
    expect(hero).toContain(escapeHtml(HERO.small))
    for (const said of ['a separate program', 'not yet signed', 'does not include the reader']) expect(HERO.small).toContain(said)
    expect(hero).toContain('<a href="#offline" aria-label="Work offline: download the reader">Work offline</a>')
  })

  it('numbers its sections and lists the same headings in the contents', () => {
    const contents = html.slice(html.indexOf('aria-label="Contents"'), html.indexOf('</nav>', html.indexOf('aria-label="Contents"')))
    for (const [i, [id, title]] of SECTIONS.entries()) {
      expect(html).toContain(`<h2 id="${id}-title">${title}</h2>`)
      const entry = contents.split(`<a href="#${id}">`)[1]?.split('</a>')[0]
      expect(entry).toContain(`<span class="number">§ ${i + 1}`)
      expect(entry).toContain(title)
    }
  })

  it('links every example in the reader, the offline copy and Garden', () => {
    for (const target of ['reader', 'hamlet', 'odyssey', 'passages', 'darwin', 'claims', 'nietzsche', 'letters', 'mentions'] as const) {
      expect(html).toContain(`href="${escapeHtml(config.links[target]!)}"`)
      const href = new URL(config.links[target]!)
      expect(href.origin + href.pathname).toBe(config.origin + '/try/')
    }
    expect(html).toContain(`href="${config.links.garden}"`)
    expect(html).toContain('href="/Sophia-reader.zip"')
    expect(html).not.toContain('href="null"')
    const isolated = render({ ...config, links: Object.fromEntries(Object.keys(config.links).map((key) => [key, null])) as unknown as typeof config.links }, script)
    expect(isolated).not.toContain('garden.sophia-labs.com')
    expect(isolated).not.toContain('href="null"')
  })

  it('prints the readings, dates and paths of the reader’s own records', async () => {
    const { quartos } = await import('../../organism/src/explorer/quartos.ts')
    const { sources } = await import('../../organism/src/explorer/darwin-sources.ts')
    const { titleStudy } = await import('../../organism/src/explorer/title-study.ts')
    const { odyssey } = await import('../../organism/src/explorer/odyssey.ts')
    for (const record of quartos) {
      expect(words).toContain(escapeHtml(record.text))
      expect(words).toContain(record.locator)
    }
    for (const entry of sources.slice(0, 2)) expect(words).toContain(entry.date)
    expect(sources[2].citation).toContain('5 September [1857]')
    expect(words).toContain('5 September [1857]')
    // The cover and the inner heading have the words; the title page between them does not.
    const titles = titleStudy().terms.map(([, text]) => text).filter((text) => text.startsWith('Die Geburt'))
    expect(titles).toEqual(['Die Geburt der Tragödie aus dem Geiste der Musik', 'Die Geburt der Tragödie. Oder: Griechenthum und Pessimismus'])
    const years = (JSON.parse(odyssey) as { publisher: string, issued: { 'date-parts': number[][] } }[]).map((book) => `${book.publisher}, ${book.issued['date-parts'][0][0]}`)
    for (const edition of years) expect(words).toContain(edition)
    for (const url of SOURCE_URLS) expect(html).toContain(`href="${escapeHtml(url)}"`)
  })

  it('counts the letters, paths and statements that the example data gives', async () => {
    const { correspondence } = await import('../../organism/src/explorer/correspondence.ts')
    const { shortest } = await import('../../organism/src/explorer/routes.ts')
    const { rows, terms, graphs, correspondence: ends } = correspondence()
    const ids = rows.map((_, i) => i)
    const paths = (...relations: string[]) => shortest({
      rows, literal: (i: number) => terms[i][0] === 'l',
      allowed: (p: number) => relations.includes(terms[p][1].replace('https://schema.org/', '')),
      out: (s: number) => ids.filter((i) => rows[i][0] === s),
      inc: (o: number) => ids.filter((i) => rows[i][2] === o),
    }, ends!.start, ends!.end).paths
    const letter = (row: number) => graphs[rows[row][3]][0].replace('Letter ', '')
    const lettersOf = (path: readonly (readonly number[])[]) => [...new Set(path.map(([row]) => letter(row)))]
    const label = (id: number) => terms[rows.find(([s, p]) => s === id && terms[p][1].endsWith('#label'))![2]][1]
    const number = ['none', 'one', 'two', 'three', 'four', 'five']

    const sent = paths('sender', 'recipient')
    const mentioned = paths('sender', 'recipient', 'mentions')
    const linking = new Set([...sent, ...mentioned].flatMap(lettersOf))
    expect(words).toContain(`Among ${number[graphs.length]} letters of 1857 and 1858, ${number[linking.size]} link Darwin to the Linnean Society`)
    expect(words).toContain(`there are ${number[sent.length]} shortest paths, each through two letters`)
    for (const path of sent) expect(lettersOf(path)).toHaveLength(2)
    const by = (name: string) => sent.filter((path) => label(path[1][1]) === name).length
    expect(words).toContain(`${number[by('Joseph Dalton Hooker')]} by way of Hooker, ${number[by('Charles Lyell')]} by way of Lyell`)
    expect(html.match(/via Joseph Dalton Hooker/g)).toHaveLength(by('Joseph Dalton Hooker'))
    expect(html.match(/via Charles Lyell/g)).toHaveLength(by('Charles Lyell'))
    expect(html).toContain(`${sent.length} paths through the correspondence`)

    expect(mentioned).toHaveLength(1)
    const [only] = lettersOf(mentioned[0])
    expect(words).toContain(`there is one path, and it is shorter: letter ${only}, from Lyell and Hooker`)
    expect(words).toContain(`Letter ${only} mentions Charles Darwin`)
    expect(words).toContain(`It rests on ${number[mentioned[0].length]} statements. Each path without mentions rests on ${number[sent[0].length]}.`)
    const unused = graphs.map(([name]) => name.replace('Letter ', '')).filter((id) => !linking.has(id))
    expect(unused).toHaveLength(1)
    expect(words).toContain(`The fifth letter, ${unused[0]} to Asa Gray, is on no path.`)
  })

  it('states the limits the reader enforces', async () => {
    const { limit, importCollection } = await import('../../organism/src/explorer/collection.ts')
    const source = (name: string) => readFileSync(join(APP_DIR, '../organism/src/explorer', name), 'utf8')
    const number = (value: string | number) => Number(value).toLocaleString('en-US')
    const only = (file: string, pattern: RegExp) => {
      const found = [...source(file).matchAll(pattern)].map((m) => m[1])
      expect(new Set(found).size, `${file} ${pattern}`).toBe(1)
      return found[0]
    }
    expect(source('inputs.ts')).toContain('Choose one or two files.')
    const records = only('collection.ts', /data\.length > (\d+)/g)
    for (const stated of [
      `One or two at a time, up to ${Number(only('inputs.ts', /file\.size > (\d+)/g)) / 1e6} MB each`,
      `${number(limit)} in total`,
      `${number(records)} records at most`,
      `${number(only('collection.ts', /text\.length > (\d+)/g))} characters a side`,
      `up to ${number(only('variants.ts', /left\.length > (\d+)/g))} words, spaces and marks`,
      `Stopped after ${only('view.js', /Query stopped after (\d+) seconds/g)} seconds`,
    ]) expect(words).toContain(stated)

    // An article as Zotero writes it in CSL JSON: the statements it becomes, and how many of them fit.
    const article = (i: number) => ({
      id: `http://zotero.org/users/1/items/${i}`, type: 'article-journal', title: `An article ${i}`,
      'container-title': 'A journal', page: '45-62', volume: '3', issue: '9', DOI: `10.1000/${i}`, URL: `https://example.org/${i}`,
      abstract: `What article ${i} says.`, author: [{ family: 'One', given: 'A.' }, { family: 'Two', given: 'B.' }], issued: { 'date-parts': [[1858, 8, 20]] },
    })
    const imported = (items: object[]) => importCollection(JSON.stringify(items), 'json')
    const each = (imported([1, 2, 3].map(article)).rows.length - imported([1, 2].map(article)).rows.length)
    expect(each).toBe(12)
    expect(words).toContain(`An ordinary article makes about twelve, so about ${number(limit / each)} articles`)
    // What is dropped is dropped: the year stays, the rest of the date and the volume do not.
    const [kept] = imported([article(1)]).collection!.records
    expect(kept.year).toBe('1858')
    expect(JSON.stringify(imported([{ ...article(1), 'publisher-place': 'Dropped town', recipient: [{ family: 'Dropped', given: 'R.' }], note: 'Dropped extra', call_number: 'Dropped', archive_location: 'Dropped box', 'collection-number': 'Dropped 7' }]))).not.toContain('Dropped')
  })

  it('keeps the admission about the engine in its plain words, on both pages', () => {
    for (const page of [html, render(config, script, 'tools')]) {
      expect(page).toContain('can overwrite an existing document when it retries a failed creation')
      expect(page).toContain(`href="${config.links.repair}"`)
    }
    expect(render(config, script, 'tools')).toContain('<code>sophia doctor --wiped --all-graphs</code>')
  })

  it('names the versions of the config and the release links, and no others', () => {
    expect(config.links.desktop!.endsWith('app-v' + DESKTOP_VERSION)).toBe(true)
    expect(words).toContain(`Desktop app ${DESKTOP_VERSION}, command-line tools ${config.releaseVersion}, engine ${ENGINE_VERSION}.`)
    expect(CITATION).toContain(`version ${DESKTOP_VERSION})`)
    const known = new Set([DESKTOP_VERSION, ENGINE_VERSION, config.releaseVersion, '0.1.2', /* the first engine to serve the app */ '1.0.0' /* the license */])
    for (const page of [html, render(config, script, 'tools')]) {
      for (const [version] of page.replace(/<[^>]*>/g, ' ').matchAll(/(?<![\d.])\d+\.\d+\.\d+(?![\d.]*\d)/g)) expect(known).toContain(version)
    }
  })

  it('prints no command that the documented install does not provide', () => {
    const tools = render(config, script, 'tools')
    const commands = [...tools.matchAll(/ code="([^"]*)"/g)].map((m) => m[1])
    expect(commands.length).toBeGreaterThan(6)
    for (const command of commands) expect(command).toMatch(/^(sophia |curl |export SOPHIA_HOME=)/)
    // These need the `vehicle` client, which the install does not include.
    for (const command of commands) expect(command).not.toMatch(/^sophia (chat|ride)\b/)
  })

  it('still resolves every anchor it had before the tools moved', () => {
    const tools = render(config, script, 'tools')
    const before = ['main', 'cases', 'collections', 'offline', 'install', 'next', 'components', 'services', ...BROCHURES.map(({ id }) => id)]
    for (const id of before) expect(html.split(`id="${id}"`), id).toHaveLength(2)
    for (const id of MOVED) {
      expect(html, id).toContain(`href="/tools/#${id}"`)
      expect(tools.split(`id="${id}"`), id).toHaveLength(2)
    }
  })

  it('gives each page its own title, description and canonical address', () => {
    for (const page of ['front', 'tools'] as const) {
      const head = headHtml(config, page)
      expect(head).toContain(`<title>${PAGES[page].title}</title>`)
      expect(head).toContain(`rel="canonical" href="${config.origin}${PAGES[page].path}"`)
    }
  })

  it('has no empty or repeated id and no broken fragment on either page', () => {
    for (const page of ['front', 'tools'] as const) {
      const body = render(config, script, page)
      const ids = [...body.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1])
      expect(new Set(ids).size).toBe(ids.length)
      for (const m of body.matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(m[1])
    }
  })
})

describe('the brochures', () => {
  const script = checkInstallScript()

  it('has a state line for every brochure, and site.config.json names each one', () => {
    expect(Object.keys(rawConfig.states).sort()).toEqual(BROCHURES.map((b) => b.id).sort())
    for (const b of BROCHURES) expect(b.state.length).toBeGreaterThan(0)
  })

  it('says by default that the CLI is unreleased and Grapevine is not bundled', () => {
    // "By default" is the code's default: no release named. The shipped config names one once it exists (below).
    const html = bodyHtml(resolveConfig({ ...rawConfig, releaseVersion: null }), script)
    expect(html).toContain('sophia is not yet in a published release')
    expect(html).toContain('Not yet in the engine bundle.')
  })

  it('offers the desktop app as a download, unsigned and said so', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    expect(html).toContain(`href="${rawConfig.links.desktop}"`)
    expect(html).toContain('Download Sophia ' + DESKTOP_VERSION)
    expect(html).toContain('unsigned')
    expect(html).not.toContain('it is not published')
  })

  it('names the published release when the shipped config says one exists', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    if (rawConfig.releaseVersion) {
      expect(html).toContain(`Released: sophia ${rawConfig.releaseVersion}`)
      expect(html).not.toContain('not yet in a published release')
    } else {
      expect(html).toContain('sophia is not yet in a published release')
    }
  })

  it('flips a state line with one config value', () => {
    const html = bodyHtml(resolveConfig({ ...rawConfig, states: { ...rawConfig.states, engine: 'A line of its own.' } }), script)
    expect(html).toContain('A line of its own.')
    const released = bodyHtml(resolveConfig(rawConfig, { SITE_RELEASE_VERSION: '0.7.0' }), script)
    expect(released).toContain('Released: sophia 0.7.0')
    expect(released).not.toContain('not yet in a published release')
  })

  it('marks every service BYOK and says what to bring, spelling the term out once', () => {
    const html = bodyHtml(resolveConfig(rawConfig), script)
    for (const b of BROCHURES.filter((x) => x.group === 'service')) expect(b.bring).toBeTruthy()
    expect(html.match(/bring your own key \(BYOK\)/g)?.length).toBe(1)
    expect(html.match(/class="badge"/g)?.length).toBe(BROCHURES.filter((x) => x.group === 'service').length)
  })

})

describe('Grapevine', () => {
  const script = checkInstallScript()
  const today = bodyHtml(resolveConfig(rawConfig), script)
  const shipped = bodyHtml(resolveConfig({ ...rawConfig, states: { ...rawConfig.states, grapevine: 'bundled' } }), script)

  it('says today only that a local version is in progress', () => {
    expect(today).toContain('the local version, with its own Matrix server running beside the engine, is in progress')
    expect(today).toContain('built and tested against Zulip as a hosted edge')
    expect(today).toContain('Not yet in the engine bundle.')
    expect(today).not.toContain('an agent you mention answers')
  })

  it('switches to the words for the day it ships with one value', () => {
    expect(shipped).toContain('a Matrix server that runs on your own machine beside your Sophia')
    expect(shipped).toContain('from the Matrix client you already use')
    expect(shipped).toContain('Messages in the rooms you choose become memory in your graph')
    expect(shipped).toContain('an agent you mention answers in the thread')
    expect(shipped).toContain('In the engine bundle, off until you turn it on.')
    expect(shipped).not.toContain('Not yet in the engine bundle.')
    expect(shipped).not.toContain('is in progress')
  })
})

describe('Grapevine, what you bring', () => {
  const script = checkInstallScript()
  for (const [name, states] of [['today', rawConfig.states], ['shipped', { ...rawConfig.states, grapevine: 'bundled' }]] as const) {
    it(`asks only for a model key (${name})`, () => {
      const html = bodyHtml(resolveConfig({ ...rawConfig, states }), script)
      const card = html.slice(html.indexOf('id="grapevine"'), html.indexOf('</article>', html.indexOf('id="grapevine"')))
      expect(card).toContain('A model provider key')
      for (const gone of [/organi[sz]ation/i, /bot/i, /API key/, /does not host/i, /already run/i, /Zulip Cloud/, /phone/i, /mobile/i, /Synapse|Conduit|conduwuit|Dendrite|Tuwunel/i]) expect(card).not.toMatch(gone)
    })
  }

  it('prints a Needs line only when one is configured', () => {
    const none = bodyHtml(resolveConfig(rawConfig), script)
    expect(none).not.toContain('class="needs"')
    const some = bodyHtml(resolveConfig({ ...rawConfig, requirements: { grapevine: 'A requirements line.' } }), script)
    expect(some).toContain('<dt>Needs</dt><dd class="needs">A requirements line.</dd>')
  })
})
