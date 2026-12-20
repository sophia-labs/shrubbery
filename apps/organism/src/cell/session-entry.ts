import { safeAuthReturnUrl } from './auth-navigation.js'

/** Only the sign-in route takes an explicit return address. A first visit
 * to the app lands back on the same page, including a fragment that was
 * never visible to the HTTP server. Never send that fragment to login. */
export function sessionEntry(current: URL) {
  const form = current.pathname === '/signin'
  const email = form
    ? current.searchParams.get('identity')?.trim() || current.searchParams.get('email')?.trim() || ''
    : ''
  let destination = '/'
  if (form) destination = safeAuthReturnUrl(current)
  else if (current.pathname === '/home' || current.pathname === '/') {
    destination = current.pathname + current.search + current.hash
  }
  const next = new URL(destination, current)
  if (next.origin !== current.origin || next.pathname === '/signin') {
    return { email, href: new URL('/', current).href, reload: false }
  }
  // A same-page location.replace with a fragment can leave the code
  // form on screen. Request the authenticated document in that case.
  return { email, href: next.href, reload: next.href === current.href }
}
