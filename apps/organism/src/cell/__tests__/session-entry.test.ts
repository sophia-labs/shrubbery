import { describe, expect, it } from 'vitest'
import { sessionEntry } from '../session-entry.js'

const root = 'https://garden.test'
const read = (path: string) => sessionEntry(new URL(path, root))

describe('anonymous session entry', () => {
  it.each(['/', '/home', '/#share=example', '/home#note'])('reloads %s after sign-in', path => {
    expect(read(path)).toEqual({ email: '', href: root + path, reload: true })
  })
  it('resumes a document, retains the owner, and keeps all URL fields out of the email', () => {
    const target = '/?graph=letters&owner=user%3Aeditor#page-3'
    expect(read('/signin?identity=%20reader%40example.org%20&returnTo=' + encodeURIComponent(target)))
      .toEqual({ email: 'reader@example.org', href: root + target, reload: false })
    expect(read('/signin?email=fallback%40example.org').email).toBe('fallback@example.org')
    expect(read('/home?email=other%40example.org').email).toBe('')
  })
  it.each(['/signin', '/signin?email=someone', '/signin#again', '//other.test', '/a/..//other.test', 'https://other.test'])
  ('ends the login flow at the local app for %s', target => {
    expect(read('/signin?returnTo=' + encodeURIComponent(target))).toEqual({ email: '', href: root + '/', reload: false })
  })
  it('opens the app from a direct visit to the entry document', () => {
    expect(read('/enter/')).toEqual({ email: '', href: root + '/', reload: false })
  })
})
