/** The sign-in page's two steps, driven in a real DOM against its handlers (the shell wires them to SessionAuth). */
import { afterEach, describe, expect, it } from 'vitest'
import { codeDigits, looksLikeEmail, SophiaEmailSignin, type EmailSigninHandlers } from '../email-signin.js'

const mounted: SophiaEmailSignin[] = []
afterEach(() => { for (const el of mounted.splice(0)) el.remove() })

function mount(handlers: EmailSigninHandlers): SophiaEmailSignin {
  const el = new SophiaEmailSignin()
  el.handlers = handlers
  document.body.append(el)
  mounted.push(el)
  return el
}
const q = <T extends Element>(el: SophiaEmailSignin, sel: string) => el.shadowRoot!.querySelector<T>(sel)

describe('email sign-in', () => {
  it('reads an address and a code the way a person types them', () => {
    expect(looksLikeEmail('person@example.invalid')).toBe(true)
    expect(looksLikeEmail('nope')).toBe(false)
    expect(codeDigits('12 34-56789')).toBe('123456')
  })

  it('asks for the mail, shows "check your mail", and signs in on six digits', async () => {
    const calls: string[] = []
    const el = mount({
      onRequest: async email => { calls.push(`request ${email}`) },
      onCode: async (email, code) => { calls.push(`code ${email} ${code}`) },
      onSignedIn: () => { calls.push('in') },
    })
    await el.updateComplete
    expect(q(el, '[data-signin-step="email"]')).not.toBeNull()
    const input = q<HTMLInputElement>(el, '#email')!
    input.value = 'person@example.invalid'; input.dispatchEvent(new Event('input'))
    q<HTMLFormElement>(el, 'form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await new Promise(r => setTimeout(r, 20)); await el.updateComplete
    expect(q(el, '[data-signin-step="code"]')?.textContent).toContain('Check your mail')
    const code = q<HTMLInputElement>(el, 'input[data-code]')!
    code.value = '123456'; code.dispatchEvent(new Event('input'))
    await new Promise(r => setTimeout(r, 20))
    expect(calls).toEqual(['request person@example.invalid', 'code person@example.invalid 123456', 'in'])
  })

  it('shows the words of a refusal and clears the code', async () => {
    const el = mount({ onRequest: async () => undefined, onCode: async () => { throw new Error('That code is wrong or has expired.') }, onSignedIn: () => undefined })
    el.email = 'person@example.invalid'
    await el.updateComplete
    q<HTMLFormElement>(el, 'form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await new Promise(r => setTimeout(r, 20)); await el.updateComplete
    const code = q<HTMLInputElement>(el, 'input[data-code]')!
    code.value = '000000'; code.dispatchEvent(new Event('input'))
    await new Promise(r => setTimeout(r, 20)); await el.updateComplete
    expect(q(el, '[role="alert"]')?.textContent).toContain('wrong or has expired')
    expect(el.code).toBe('')
  })
})
