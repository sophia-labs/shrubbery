import { sign } from './sign.js'
import { escapeText as h, type Reference } from './notebook.js'
import { sourceURL } from './collection.js'
import { correspondenceQuestion } from './correspondence.js'
import { shortest, type Scope, type Hop } from './routes.js'

export type Request = { start: number | null; end: number | null; via: string; forward: boolean }
type Point = 'start' | 'end'
type Context = Scope & {
  text: (id: number) => string
  label: (id: number) => string
  verb: (id: number) => string
  scopeName: string
  predicates: number[]
  people: (phrase: string) => number[]
  preset?: { start: number; end: number; references: Reference[] }
  glossary: (g: number) => string
}
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s)
const button = (action: string, id: string | number, caption: string, style = 'plain', hint = '') =>
  `<button data-act="${action}" data-id="${id}" class="${style}"${hint ? ' title="' + h(hint) + '"' : ''}>${caption}</button>`
const contact = /^https?:\/\/schema\.org\/(?:sender|recipient)$/
export function routeOptions(ctx: Pick<Context, 'text' | 'label' | 'people'>, side: Point, phrase: string) {
  const matches = ctx.people(phrase)
  if (!matches.length) return '<p class="caption">No matching resources in this scope.</p>'
  return (
    matches
      .slice(0, 7)
      .map((i) =>
        button(
          'endpoint',
          side + ',' + i,
          '<strong>' + h(cut(ctx.label(i), 82)) + '</strong><small>' + h(cut(ctx.text(i), 130)) + '</small>',
          'endpoint-option',
          ctx.text(i),
        ),
      )
      .join('') +
    (matches.length > 7 ? '<p class="caption">Showing seven matches. Type more to narrow the list.</p>' : '')
  )
}
export function routePanel(ctx: Context, req: Request) {
  const { start, end, via, forward } = req
  const { rows, label, text, preset, verb } = ctx
  const fixed = preset && start === preset.start && end === preset.end
  const relations = ctx.predicates.filter((p) => ctx.allowed(p))
  const mail = relations.some((i) => contact.test(text(i)))
  const allowed = (p: number) =>
    ctx.allowed(p) && (via === 'any' || (via === 'mail' ? contact.test(text(p)) : p === Number(via)))
  const canRun = start != null && end != null && start !== end
  const { paths, more } = canRun ? shortest({ ...ctx, allowed }, start, end, forward) : { paths: [], more: false }
  const opt = (key: string, title: string, hint = '') =>
    `<option value="${key}"${key === via ? ' selected' : ''} title="${h(hint)}">${h(title)}</option>`
  const picker = (side: Point, caption: string) => {
    const id = req[side]
    return `<div class="endpoint"><span class="meta">${caption}</span>${
      id != null
        ? button(
            'changePoint',
            side,
            `<span>${h(cut(label(id), 73))}</span><span aria-hidden="true">${sign('x')}</span><span class="route-sr">Change ${caption.toLowerCase()}</span>`,
            'selected-point',
            text(id),
          )
        : `<input aria-label="${caption}" type="search" autocomplete="off" placeholder="Find by name or IRI" data-point="${side}"><div aria-live="polite" class="point-list" id="options-${side}"></div>`
    }</div>`
  }
  const route = (path: Hop[], number: number) => {
    const sources = [...new Set(path.map(([j]) => rows[j][3]))]
    const node = (id: number) => button('go', id, h(cut(label(id), 48)), 'waypoint', text(id))
    const walk = path
      .map(([j, i]) => {
        const [s, p, , g] = rows[j]
        const reverse = i === s
        const hint = 'Inspect ' + ctx.glossary(g) + ' · ' + text(p)
        return (
          button(
            'inspect',
            j,
            '<span class="arrow">' + sign(reverse ? 'arrow-left' : 'arrow-right') + '</span>' + h(cut(verb(p), 31)),
            'edge-step',
            hint,
          ) + node(i)
        )
      })
      .join('')
    const passages = sources
      .map((g) => {
        const ref = preset?.references[g]
        const link = ref && sourceURL(ref.url)
        return link
          ? `<a class="link" href="${h(link)}" title="${h(ref.citation)}" target="_blank" rel="noopener noreferrer">${h(ctx.glossary(g))} ${sign('arrow-up-right')}</a>`
          : button('inspect', path.find(([j]) => rows[j][3] === g)![0], h(cut(ctx.glossary(g), 64)), 'link')
      })
      .join(' ')
    const ids = path.map(([j]) => j).join(',')
    return `<article class="route-card">
     <div class="row wrap"><span class="meta">Path ${number + 1}</span><div class="spacer"></div><span class="route-sources">${passages}</span></div>
     <div class="walk">${node(start!)}${walk}</div>
     <div class="row wrap evidence">${button('keepRoute', ids, 'Keep path', 'plain')}${button('drawRoute', ids, 'Show on canvas', 'plain')}${button('copyRows', ids, 'Copy evidence · ' + path.length, 'plain')}</div>
    </article>`
  }
  const intro = fixed ? 'Five letters, 1857–58' : ctx.scopeName
  const answer = paths.length
    ? `<div class="route-hits"><h2>${more ? 'First ' : ''}${paths.length} shortest ${paths.length === 1 ? 'path' : 'paths'} · ${paths[0].length} ${paths[0].length === 1 ? 'step' : 'steps'}</h2>
 <p>${fixed && !forward && via === 'mail' ? 'Two paths pass through Lyell. The third passes through Hooker. Try including mentions.' : fixed && !forward && via === 'any' ? 'The covering letter names Darwin. Its signatories were Lyell and Hooker.' : 'Select a relationship to inspect the statement, or a name to open its connections.'}</p></div>${paths.map(route).join('')}`
    : `<p class="empty">${!canRun ? (start === end && start != null ? 'Choose two different resources.' : 'Choose two resources to look for a path.') : 'No path found in five steps. Try another relationship, direction or graph.'}</p>`
  return `<section class="route-panel">
   <div class="meta">${h(intro)}</div><h1>${fixed ? correspondenceQuestion : 'Find a path'}</h1>
   ${fixed ? '<p>Who wrote to whom? Start with senders and recipients. Then see what changes when being named in a letter counts as a link.</p>' : ''}
   <div class="route-choices">${picker('start', 'From')}${button('swapPoints', 0, sign('compare') + '<span class="route-sr">Swap endpoints</span>', 'plain swap', 'Swap endpoints')}${picker('end', 'To')}</div>
   <div class="route-settings">
   <label>Relationships<select id="via">${(mail || via === 'mail' ? opt('mail', 'Senders and recipients') : '') + opt('any', 'All resource links') + relations.map((i) => opt(String(i), cut(verb(i), 80), text(i))).join('')}</select></label>
   <label>Direction<select id="direction"><option value="either">Either way</option><option value="forward"${forward ? ' selected' : ''}>Follow arrows</option></select></label>
   ${fixed && mail ? button('mailScope', via === 'mail' ? 'any' : 'mail', via === 'mail' ? 'Include mentions' : 'Only senders and recipients', 'primary') : ''}
   </div>
   ${answer}
   <p class="caption">Arrows show the direction recorded in each statement. The search follows up to five links, excluding types and annotation motivations. It shows at most eight shortest paths, counting evidence in different graphs separately.</p>
   ${preset ? '<p class="caption">Selected correspondence and mentions from the Darwin Correspondence Project. Brackets mark supplied dates. The Society received letter 2299 through its secretary J. J. Bennett. Each date in a path represents a letter.</p>' : ''}
  </section>`
}
