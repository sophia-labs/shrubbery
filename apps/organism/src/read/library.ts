/**
 * library.ts: everything there is to read, in every graph this person can open: what they were reading, and the rest by
 * name. A list, with a line to write a name on.
 */
import { formatDate, t } from '@shrubbery/nucleus'
import { html, nothing, render, type TemplateResult } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import { appHref, readHref } from './address.js'
import type { ReadEngine, ReadGraph } from './engine.js'
import { readGraph, type ReadItem } from './subjects.js'

const SHOWN = 120

/** What was open here, newest first: in this browser only, until the engine keeps reading places. */
export interface RecentItem extends ReadItem { readonly where: string; readonly fraction: number; readonly seen: number }

const recentKey = (userId: string): string => `mn-read:v1:recent/${encodeURIComponent(userId)}`
export function recentItems(userId: string): readonly RecentItem[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(recentKey(userId)) ?? '[]')
    return Array.isArray(value) ? value as RecentItem[] : []
  } catch { return [] }
}
const same = (a: ReadItem, b: ReadItem): boolean => a.graphId === b.graphId && a.owner === b.owner
  && (a.documentId ? a.documentId === b.documentId : a.artifactId !== null && a.artifactId === b.artifactId)

export function rememberRecent(userId: string, item: RecentItem, was?: ReadItem): void {
  const others = recentItems(userId).filter((other) => !same(other, item) && !(was && same(other, was)))
  try { localStorage.setItem(recentKey(userId), JSON.stringify([item, ...others].slice(0, 40))) } catch { /* the list is a convenience */ }
}

interface Shelf { readonly graph: ReadGraph; items: readonly ReadItem[] | null; problem: string; asked: boolean }

export async function showLibrary(host: HTMLElement, engine: ReadEngine, path: string): Promise<void> {
  const graphs = await engine.graphs()
  const shelves = graphs.map((graph): Shelf => ({ graph, items: null, problem: '', asked: false }))
  const open = new URL(window.location.href).searchParams.get('graph')
  let chosen: Shelf | null = shelves.find(({ graph }) => graph.graphId === open) ?? null
  let words = ''

  const look = async (shelf: Shelf): Promise<void> => {
    if (shelf.asked && !shelf.problem) return
    shelf.asked = true
    shelf.problem = ''
    draw()
    try { shelf.items = await readGraph(engine.door(shelf.graph.owner), shelf.graph) }
    catch (error) { shelf.problem = error instanceof Error ? error.message : String(error) }
    draw()
  }

  const row = (item: ReadItem, place: string, graphs: boolean): TemplateResult => html`<li><a href=${readHref(item, path)}>
    <span class="t">${item.title}</span>
    <span class="a">${[item.kind === 'pdf' ? t('read.kind.pdf') : item.kind === 'epub' ? t('read.kind.epub') : t('read.kind.document'),
      graphs ? shelves.find(({ graph }) => graph.graphId === item.graphId && graph.owner === item.owner)?.graph.title ?? '' : '',
      item.documentId ? '' : t('read.kind.file')].filter(Boolean).join(', ')}</span>
    <span class="w">${place}</span></a></li>`

  const draw = (): void => {
    const among = chosen ? [chosen] : shelves
    const wanted = words.trim().toLocaleLowerCase()
    const match = (item: ReadItem): boolean => !wanted || item.title.toLocaleLowerCase().includes(wanted)
    const items = among.flatMap(({ items: list }) => list ?? []).filter(match).sort((a, b) => b.at - a.at || a.title.localeCompare(b.title))
    const asleep = among.filter((shelf) => !shelf.asked)
    const looking = among.some((shelf) => shelf.asked && !shelf.items && !shelf.problem)
    const held = new Set(shelves.map(({ graph }) => `${graph.owner ?? ''}/${graph.graphId}`))
    const reading = recentItems(engine.userId).filter((item) => held.has(`${item.owner ?? ''}/${item.graphId}`)
      && (!chosen || (item.graphId === chosen.graph.graphId && item.owner === chosen.graph.owner)) && match(item)).slice(0, wanted ? 40 : 6)
    const name = (shelf: Shelf | null, label: string): TemplateResult => html`<button type="button" aria-pressed=${chosen === shelf ? 'true' : 'false'}
      @click=${() => { chosen = shelf; if (shelf) void look(shelf); draw() }}>${label}</button>`
    render(html`<div class="col">
      <div class="top"><h1>${t('read.library')}</h1><a href=${appHref(chosen?.graph.graphId ?? graphs[0]?.graphId ?? '', null, chosen?.graph.owner ?? null)}>${t('read.theApp')}</a></div>
      ${shelves.length > 1 ? html`<div class="graphs" role="group" aria-label=${t('read.graphs')}>${name(null, t('read.everything'))}${shelves.map((shelf) => name(shelf, shelf.graph.title))}</div>` : nothing}
      <input class="find" type="search" autocomplete="off" spellcheck="false" aria-label=${t('read.findByName')} placeholder=${t('read.findByName')} .value=${words}
        @input=${(event: Event) => { words = (event.target as HTMLInputElement).value; draw() }}>
      ${reading.length ? html`<h2>${t('read.reading')}</h2><ul data-list="reading">${repeat(reading, (item) => `${item.graphId}/${item.documentId ?? item.artifactId}`, (item) =>
        row(item, [item.where, `${Math.round(item.fraction * 100)}%`].filter(Boolean).join(', '), !chosen && shelves.length > 1))}</ul>` : nothing}
      <h2>${t('read.toRead')}</h2>
      ${items.length ? html`<ul data-list="all">${repeat(items.slice(0, SHOWN), (item) => `${item.owner ?? ''}/${item.graphId}/${item.documentId ?? `file:${item.artifactId}`}`, (item) =>
        row(item, item.at ? formatDate(item.at, { year: 'numeric', month: 'short', day: 'numeric' }) : '', !chosen && shelves.length > 1))}</ul>`
        : looking ? html`<p class="state" role="status">${t('read.looking')}</p>`
        : html`<p class="state">${wanted ? t('read.noneNamed') : t('read.nothingYet')}</p>`}
      ${items.length > SHOWN ? html`<p class="state">${t('read.manyMore', { count: items.length - SHOWN })}</p>` : nothing}
      ${asleep.length && !chosen ? html`<p class="state">${t('read.asleep')} ${asleep.map((shelf) => html`<button type="button" @click=${() => void look(shelf)}>${shelf.graph.title}</button> `)}</p>` : nothing}
      ${among.filter(({ problem }) => problem).map((shelf) => html`<p class="state" role="alert">${t('read.graphFailed', { name: shelf.graph.title, reason: shelf.problem })}
        <button type="button" @click=${() => void look(shelf)}>${t('Try again')}</button></p>`)}
    </div>`, host)
  }

  draw()
  // A graph that is asleep is started by reading it: only when somebody asks for it by name.
  await Promise.all(shelves.filter((shelf) => shelf.graph.awake || shelf === chosen || shelves.length === 1).map(look))
}
