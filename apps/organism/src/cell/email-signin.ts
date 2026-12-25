/**
 * The cloud-4 sign-in page: an email address, then "check your mail", then the six digits (or the link in the
 * mail, which the front door serves itself). No password, no separate sign-up: an unknown address becomes an
 * account when its mail is proved, and the page says so once.
 *
 * Controlled by its host: it owns what is typed and what to show, and calls `onRequest` and `onCode` (the shell's
 * `SessionAuth`). It never stores the address or the code.
 */

import { LitElement, css, html, nothing, type PropertyValues } from 'lit'

export type EmailSigninStep = 'email' | 'code'

export interface EmailSigninHandlers {
  /** Ask for the mail. Rejects with an Error whose message is for the person. */
  onRequest(email: string): Promise<void>
  /** Prove the code. Rejects with an Error whose message is for the person. Resolves when signed in. */
  onCode(email: string, code: string): Promise<void>
  /** Called after the code is accepted, once. */
  onSignedIn(): void
}

const EMAIL_SHAPE = /^[^\s@<>(),;:\\"]+@[^\s@<>(),;:\\"]+\.[^\s@<>(),;:\\"]+$/

export function looksLikeEmail(value: string): boolean {
  const e = value.trim()
  return e.length >= 3 && e.length <= 254 && EMAIL_SHAPE.test(e)
}

/** What the person typed as a code: digits only, at most six. */
export function codeDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6)
}

export class SophiaEmailSignin extends LitElement {
  static properties = {
    step: { state: true },
    email: { state: true },
    code: { state: true },
    busy: { state: true },
    error: { state: true },
    notice: { state: true },
    resendIn: { state: true },
    handlers: { attribute: false },
    initialEmail: { attribute: false },
  }

  static styles = css`
    :host { display: block; color: var(--mn-color-text-primary, #111827); font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: var(--mn-text-sm, 13px); }
    main { max-width: 26rem; margin: 0 auto; padding: var(--signin-space, 4rem) var(--mn-space-4, 16px) var(--signin-space, 3rem); }
    h1 { letter-spacing: -.026em; margin: 0 0 var(--mn-space-2, 8px); font: 650 var(--mn-text-xl, 20px)/1.2 var(--mn-font-serif, Georgia, serif); }
    p { margin: 0 0 var(--mn-space-3, 12px); color: var(--mn-color-text-secondary, #4b5563); line-height: 1.45; }
    form { display: flex; flex-direction: column; gap: var(--mn-space-3, 12px); margin: 0; }
    label { font-weight: 600; }
    input { box-sizing: border-box; width: 100%; padding: 9px 10px; font: inherit; font-size: 16px; color: inherit;
      background: var(--mn-color-surface-base, #fff); border: 1px solid var(--mn-color-border-subtle, #d1d5db); border-radius: var(--mn-radius-lg, 8px); }
    input:focus-visible { outline: 2px solid var(--mn-color-focus, #2563eb); outline-offset: 1px; }
    input[inputmode='numeric'] { letter-spacing: .3em; font-size: 20px; text-align: center; font-variant-numeric: tabular-nums; }
    button { font: inherit; font-weight: 600; padding: 9px 14px; border-radius: var(--mn-radius-lg, 8px); cursor: pointer;
      color: var(--mn-color-text-on-accent, #fff); background: var(--mn-color-accent, #1f2937); border: 1px solid transparent; }
    button:not(.link):not([disabled]):hover { filter: brightness(.92); }
    button:focus-visible { outline: 2px solid var(--mn-color-focus, currentColor); outline-offset: 3px; }
    button[disabled] { opacity: .55; cursor: default; }
    button.link { padding: 0; color: var(--mn-color-text-secondary, #4b5563); background: none; border: none; font-weight: 500; text-decoration: underline; }
    .row { display: flex; gap: var(--mn-space-3, 12px); align-items: center; flex-wrap: wrap; }
    .banner { padding: var(--signin-banner-padding, 9px 12px); border-radius: var(--signin-banner-radius, var(--mn-radius-lg, 8px)); border: solid var(--mn-color-border-subtle, #d1d5db); border-width: var(--signin-banner-border, 1px); background: var(--mn-color-surface-sunken, #f8fafc); line-height: 1.4; }
    .banner.error { border-color: var(--mn-color-danger-border, #fecaca); background: var(--mn-color-danger-surface, #fef2f2); color: var(--mn-color-danger-text, #991b1b); }
    .fine { font-size: 12px; }
  `

  declare step: EmailSigninStep
  declare email: string
  declare code: string
  declare busy: boolean
  declare error: string
  declare notice: string
  declare resendIn: number
  declare handlers: EmailSigninHandlers | null
  declare initialEmail: string

  private resendTimer: ReturnType<typeof setInterval> | null = null

  constructor() {
    super()
    this.step = 'email'
    this.email = ''
    this.code = ''
    this.busy = false
    this.error = ''
    this.notice = ''
    this.resendIn = 0
    this.handlers = null
    this.initialEmail = ''
  }

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('initialEmail') && this.initialEmail && !this.email) this.email = this.initialEmail
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    this.stopResendClock()
  }

  private stopResendClock(): void {
    if (this.resendTimer !== null) clearInterval(this.resendTimer)
    this.resendTimer = null
  }

  private startResendClock(): void {
    this.stopResendClock()
    this.resendIn = 30
    this.resendTimer = setInterval(() => {
      this.resendIn = Math.max(0, this.resendIn - 1)
      if (this.resendIn === 0) this.stopResendClock()
    }, 1000)
  }

  private async requestMail(event?: Event): Promise<void> {
    event?.preventDefault()
    if (this.busy || !this.handlers) return
    if (!looksLikeEmail(this.email)) {
      this.error = 'Enter a valid email address.'
      return
    }
    this.busy = true
    this.error = ''
    try {
      await this.handlers.onRequest(this.email.trim())
      this.step = 'code'
      this.code = ''
      this.notice = ''
      this.startResendClock()
      await this.updateComplete
      this.renderRoot.querySelector<HTMLInputElement>('input[data-code]')?.focus()
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error)
    } finally {
      this.busy = false
    }
  }

  private async resend(): Promise<void> {
    if (this.busy || this.resendIn > 0 || !this.handlers) return
    this.busy = true
    this.error = ''
    try {
      await this.handlers.onRequest(this.email.trim())
      this.notice = 'Sent again. The newest code is the one that works.'
      this.startResendClock()
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error)
    } finally {
      this.busy = false
    }
  }

  private async submitCode(event?: Event): Promise<void> {
    event?.preventDefault()
    if (this.busy || !this.handlers) return
    if (this.code.length !== 6) {
      this.error = 'The code is six digits.'
      return
    }
    this.busy = true
    this.error = ''
    try {
      await this.handlers.onCode(this.email.trim(), this.code)
      this.handlers.onSignedIn()
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error)
      this.code = ''
    } finally {
      this.busy = false
    }
  }

  private another(): void {
    this.stopResendClock()
    this.step = 'email'
    this.code = ''
    this.error = ''
    this.notice = ''
  }

  protected render(): unknown {
    return this.step === 'email' ? this.renderEmail() : this.renderCode()
  }

  private renderEmail(): unknown {
    return html`<main data-signin-step="email">
      <h1>Sign in to Sophia</h1>
      <p>No password. We email you a link and a six-digit code. If this is your first time, the same form makes your account.</p>
      <form @submit=${(e: Event) => { void this.requestMail(e) }} novalidate>
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" required
          .value=${this.email} @input=${(e: Event) => { this.email = (e.target as HTMLInputElement).value }} />
        ${this.error ? html`<div class="banner error" role="alert">${this.error}</div>` : nothing}
        <div class="row"><button type="submit" ?disabled=${this.busy}>${this.busy ? 'Sending…' : 'Email me a link'}</button></div>
      </form>
    </main>`
  }

  private renderCode(): unknown {
    return html`<main data-signin-step="code">
      <h1>Check your mail</h1>
      <p>If <strong>${this.email.trim()}</strong> can sign in, a message with a link and a six-digit code is on its way. It works for 15 minutes. Open the link on this device, or type the code here.</p>
      <form @submit=${(e: Event) => { void this.submitCode(e) }} novalidate>
        <label for="code">Six-digit code</label>
        <input id="code" data-code name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9]*"
          .value=${this.code} @input=${(e: Event) => {
            const el = e.target as HTMLInputElement
            this.code = codeDigits(el.value)
            el.value = this.code
            if (this.code.length === 6) void this.submitCode()
          }} />
        ${this.notice ? html`<div class="banner" role="status">${this.notice}</div>` : nothing}
        ${this.error ? html`<div class="banner error" role="alert">${this.error}</div>` : nothing}
        <div class="row">
          <button type="submit" ?disabled=${this.busy || this.code.length !== 6}>${this.busy ? 'Checking…' : 'Sign in'}</button>
          <button type="button" class="link" ?disabled=${this.busy || this.resendIn > 0} @click=${() => { void this.resend() }}>${this.resendIn > 0 ? `Send again in ${this.resendIn}s` : 'Send again'}</button>
          <button type="button" class="link" @click=${() => this.another()}>Use a different email</button>
        </div>
        <p class="fine">Nothing arrived? Look in spam, and check the address above.</p>
      </form>
    </main>`
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('sophia-email-signin')) {
  customElements.define('sophia-email-signin', SophiaEmailSignin)
}
