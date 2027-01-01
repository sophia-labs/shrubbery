/**
 * main.ts: the reading room's page. It reads the address, finds the document, and gives it the whole window; what is
 * read there, and what is written on it, is reading.ts.
 *
 * It must not load the shell's main module or a root barrel (closure.test.ts).
 */
import '@shrubbery/runtime/locale'
import '@shrubbery/tokens/tokens.css'
import { localeSource, resolveLocale, t } from '@shrubbery/nucleus'
import { html, render, type TemplateResult } from 'lit'
import type { ReaderAskDetail } from '../cell/reader/mn-reader.js'
import { appHref, readAddress, readHref, type ReadAddress } from './address.js'
import { carryAsk } from './ask.js'
import { openReadEngine, signInHref, SignInNeeded, type ReadEngine, type ReadGraph } from './engine.js'
import { showLibrary } from './library.js'
import { Reading, type ReadingHost } from './reading.js'
import type { MnReadingRoom, RoomTheme } from './room.js'
import { findSubject, NothingThere, type Subject } from './subjects.js'

const library = document.querySelector<HTMLElement>('#library')!
const message = document.querySelector<HTMLElement>('#say')!
const path = window.location.pathname
const setState = (state: 'loading' | 'library' | 'reading' | 'error'): void => { document.body.dataset.read = state }

function say(title: string, body: TemplateResult): void {
  document.querySelector('mn-reading-room')?.remove()
  library.hidden = true
  message.hidden = false
  render(html`<h1>${title}</h1>${body}`, message)
  setState('error')
}

// --- day and night: the one record the whole app keeps (settings-service.ts owns it, first-paint.js reads it) -----------

const APPEARANCE = 'shrubbery.organism.settings.v1'
const darkAround = window.matchMedia('(prefers-color-scheme: dark)')
function appearance(): { theme?: unknown; skin?: unknown } {
  try { return (JSON.parse(localStorage.getItem(APPEARANCE) ?? 'null') ?? {}) as { theme?: unknown; skin?: unknown } } catch { return {} }
}
const themeNow = (): RoomTheme => { const { theme } = appearance(); return theme === 'light' || theme === 'dark' ? theme : 'system' }
function light(room: MnReadingRoom | null, asked: RoomTheme = themeNow()): void {
  // One skin has a single light.
  const dark = (asked === 'dark' || (asked === 'system' && darkAround.matches)) && appearance().skin !== 'mithras'
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
  const paper = getComputedStyle(document.body).backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper)
  if (room) { room.theme = asked; room.dark = dark }
}
function chooseLight(theme: RoomTheme): void {
  try { localStorage.setItem(APPEARANCE, JSON.stringify({ ...appearance(), theme })) } catch { /* for this page */ }
  light(document.querySelector('mn-reading-room'), theme)
}

// --- one document -------------------------------------------------------------------------------------------------------

/** The mark to go to, carried from one page to the next. */
const REVEAL = 'mn-read:v1:reveal'

/** A window of its own: what leads away from the page is another address. */
function windowHost(graph: ReadGraph, subject: Subject): ReadingHost {
  const { graphId, owner } = graph
  const go = (href: string): void => window.location.assign(href)
  return {
    place(room) {
      room.libraryHref = readHref(null, path)
      room.appHref = subject.documentId ? appHref(graphId, subject.documentId, owner) : null
      room.addEventListener('room-theme', (event) => chooseLight((event as CustomEvent<{ theme: RoomTheme }>).detail.theme))
      document.body.append(room)
      light(room)
      document.title = subject.title
      try {
        const id = sessionStorage.getItem(REVEAL)
        if (id) { sessionStorage.removeItem(REVEAL); window.setTimeout(() => document.dispatchEvent(new CustomEvent('reader-reveal', { detail: { id } })), 600) }
      } catch { /* nothing was asked for */ }
    },
    open: (to, documentId) => go(readHref({ graphId: to, owner, documentId }, path)),
    view(to, documentId, mark) {
      try { if (mark) sessionStorage.setItem(REVEAL, mark) } catch { /* it opens at its place */ }
      go(readHref({ graphId, owner, documentId, view: to }, path))
    },
    ask(detail: ReaderAskDetail, documentId) {
      carryAsk(detail)
      go(appHref(graphId, documentId, owner))
    },
    became(documentId) {
      history.replaceState(history.state, '', readHref({ graphId, owner, documentId }, path))
      const room = document.querySelector('mn-reading-room')
      if (room) room.appHref = appHref(graphId, documentId, owner)
    },
  }
}

// --- the page -----------------------------------------------------------------------------------------------------------

async function openItem(engine: ReadEngine, address: Extract<ReadAddress, { kind: 'item' }>): Promise<void> {
  const graphs = await engine.graphs()
  const graph = graphs.find(({ graphId, owner }) => graphId === address.graphId && (address.owner ? owner === address.owner || (owner === null && engine.viewerIds().includes(address.owner)) : true))
  if (!graph) { say(t('read.noGraph'), html`<p>${t('read.noGraphWhy', { name: address.graphId })}</p>${toLibrary()}`); return }
  const door = engine.door(graph.owner)
  const subject = await findSubject(door, graph.graphId, address)
  const reading = new Reading(engine, door, graph, subject, address.view === 'text', windowHost(graph, subject))
  await reading.open()
  setState('reading')
}

const toLibrary = (): TemplateResult => html`<p><a href=${readHref(null, path)}>${t('read.library')}</a></p>`

async function begin(): Promise<void> {
  const url = new URL(window.location.href)
  const language = url.searchParams.get('lang')
  if (language) localeSource.set(resolveLocale(language))
  document.title = t('read.reader')
  light(null)
  const again = (): void => light(document.querySelector('mn-reading-room'))
  darkAround.addEventListener('change', again)
  window.addEventListener('storage', (event) => { if (event.key === APPEARANCE) again() })

  const address = readAddress(url)
  try {
    const engine = await openReadEngine()
    if (address.kind === 'item') { await openItem(engine, address); return }
    library.hidden = false
    setState('library')
    await showLibrary(library, engine, path)
  } catch (error) {
    if (error instanceof SignInNeeded) {
      say(t('read.signIn'), html`<p>${t('read.signInWhy')}</p><p><a data-read-sign-in href=${signInHref(`${window.location.pathname}${window.location.search}`)}>${t('read.signIn')}</a></p>`)
      return
    }
    if (error instanceof NothingThere) { say(t('read.notHere'), html`<p>${t('read.notHereWhy')}</p>${toLibrary()}`); return }
    say(t('read.noAnswer'), html`<p>${t('read.noAnswerWhy', { reason: error instanceof Error ? error.message : String(error) })}</p>
      <p><button type="button" @click=${() => window.location.reload()}>${t('Try again')}</button></p>`)
  }
}

void begin()
