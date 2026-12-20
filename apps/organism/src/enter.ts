/** The anonymous email page. Keep the editor, app router and graph
 * transports out of this entry. SessionAuth alone restores the session
 * and the same email component as the full shell handles both steps. */
import { sessionEntry } from './cell/session-entry.js'
import { resolveOrganismDeploymentConfig } from './cell/deployment-config.js'
import { SophiaEmailSignin } from './cell/email-signin.js'
import { createSessionAuth } from './cell/session-auth.js'

async function start(container: HTMLElement) {
  const config = resolveOrganismDeploymentConfig({
    VITE_AUTH: import.meta.env.VITE_AUTH,
    VITE_AUTH_BASE_URL: import.meta.env.VITE_AUTH_BASE_URL,
    VITE_GATEWAY_BASE_URL: import.meta.env.VITE_GATEWAY_BASE_URL,
  })
  if (config.mode !== 'hosted' || !config.session) throw new Error('Expected session sign-in')
  // Only the signed-in app needs the profile. Avoid a speculative
  // cross-origin /me/profile lookup during the redirect.
  const auth = createSessionAuth({ base: config.session.base })
  const entry = sessionEntry(new URL(window.location.href))
  function openWorkspace() {
    if (entry.reload) window.location.reload()
    else window.location.replace(entry.href)
  }
  await auth.whenReady()
  if (auth.isAuthenticated()) {
    // A different tab may have completed sign-in during navigation.
    openWorkspace()
    return
  }
  const form = new SophiaEmailSignin()
  form.initialEmail = entry.email
  form.handlers = {
    onRequest: address => auth.requestLink(address),
    onCode: async (address, code) => { await auth.verifyCode(address, code) },
    onSignedIn: openWorkspace,
  }
  container.replaceChildren(form)
}

const host = document.querySelector<HTMLElement>('[data-organism-route="auth"]')!
void start(host).catch(() => {
  const notice = document.createElement('p')
  notice.className = 'loading'
  notice.setAttribute('role', 'alert')
  notice.textContent = 'Sign-in could not start. Reload the page to try again.'
  host.replaceChildren(notice)
})
