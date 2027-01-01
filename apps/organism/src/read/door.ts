/**
 * door.ts: what the app's own page needs of the reading room. A script of its own, so that the app knows nothing of it.
 *
 * It opens the document of the app's Reader in the room, when that is asked for. It hands on a question that was asked in the room, by the event the Reader in the app already sends. And on a Sophia
 * served by its own engine, which answers every address it does not know with the app, `/read` is the reading room.
 */
import { READ_PATH, readHref } from './address.js'
import { takeAsk } from './ask.js'

const GIVE_UP_MS = 60_000

if (window.location.pathname === '/read') window.location.replace(`${READ_PATH}${window.location.search}${window.location.hash}`)
else {
  document.addEventListener('reader-window', (event) => {
    const { key = '' } = (event as CustomEvent<{ key?: string }>).detail ?? {}
    const at = key.indexOf(':')
    if (at < 1) return
    const owner = new URL(window.location.href).searchParams.get('owner')
    window.location.assign(readHref({ graphId: key.slice(0, at), owner, documentId: key.slice(at + 1) }))
  })
  const ask = takeAsk()
  if (ask) {
    const until = Date.now() + GIVE_UP_MS
    let taken = false
    // The app offers the words to its chat for as long as the chat takes to open. Until they are taken, ask again.
    let offered = 0
    const heard = (event: Event): void => {
      offered = Date.now()
      queueMicrotask(() => { if ((event as CustomEvent<{ handled?: boolean }>).detail?.handled) { taken = true; document.removeEventListener('mn-chat-compose', heard) } })
    }
    document.addEventListener('mn-chat-compose', heard)
    const offer = (): void => {
      if (taken || Date.now() > until) { document.removeEventListener('mn-chat-compose', heard); return }
      if (Date.now() - offered > 1000) document.querySelector('#host')?.dispatchEvent(new CustomEvent('reader-ask-sophia', { detail: ask }))
      window.setTimeout(offer, 500)
    }
    offer()
  }
}
