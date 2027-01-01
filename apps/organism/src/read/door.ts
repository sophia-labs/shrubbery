/**
 * door.ts: what the app's own page needs of the reading room. A script of its own, so that the app knows nothing of it.
 *
 * It opens the document of the app's Reader in the room, when that is asked for. It hands on a question that was asked
 * in the room, by the event the Reader in the app already sends. And on a Sophia served by its own engine, which answers
 * every address it does not know with the app, `/read` is the reading room.
 */
import { READ_PATH, readHref } from './address.js'
import { takeAsk } from './ask.js'

const GIVE_UP_MS = 60_000

// The app's page fades into the page that follows it (index.html), and Chromium can leave that page frozen behind the
// picture of this one: nothing in it is ever drawn. main.ts opts out when it changes graphs; this does for the room,
// by whatever link, button or return from a sign-in a person comes to it.
type Navigate = Event & { readonly destination: { readonly url: string } }
;(window as unknown as { navigation?: EventTarget }).navigation?.addEventListener('navigate', (event) => {
  if (new URL((event as Navigate).destination.url).pathname !== READ_PATH) return
  const plain = document.createElement('style')
  plain.textContent = '@view-transition { navigation: none; }'
  document.head.append(plain)
  // Read before the page is replaced: a `location.replace`, as after signing in, does not wait for the style.
  void document.documentElement.offsetWidth
  window.addEventListener('pageshow', () => plain.remove(), { once: true })
})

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
