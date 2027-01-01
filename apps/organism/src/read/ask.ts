/**
 * ask.ts: a question asked in the reading room is carried to the app, where the chat is. The room writes it down and
 * goes there; the door (door.ts) in the app hands it on.
 */
import type { ReaderAskDetail } from '../cell/reader/mn-reader.js'

const ASK_KEY = 'mn-read:v1:ask'

export function carryAsk(detail: ReaderAskDetail): void {
  try { sessionStorage.setItem(ASK_KEY, JSON.stringify(detail)) } catch { /* the app opens without the words */ }
}

export function takeAsk(): ReaderAskDetail | null {
  try {
    const kept = sessionStorage.getItem(ASK_KEY)
    sessionStorage.removeItem(ASK_KEY)
    return kept ? JSON.parse(kept) as ReaderAskDetail : null
  } catch { return null }
}
