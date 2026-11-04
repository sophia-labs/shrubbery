/**
 * waitlist.ts — the waitlist's one request: POST /api/waitlist on the same
 * origin (the nidra Worker keeps the address in KV). No cookies, no third
 * party; the reply is a verdict, and an error says what went wrong.
 */

export interface WaitlistEntry {
  readonly email: string
  readonly note: string
  /** The form's honeypot: people leave it empty. */
  readonly website: string
}

export type WaitlistResult = { readonly ok: true } | { readonly ok: false; readonly error: string }

/** The same check the Worker makes, so an obvious typo is caught before the request. */
export function emailProblem(email: string): string | null {
  if (!email) return 'Enter your email address.'
  if (email.length > 254 || !/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(email)) return 'That does not look like an email address.'
  return null
}

export async function sendWaitlist(entry: WaitlistEntry, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)): Promise<WaitlistResult> {
  const problem = emailProblem(entry.email)
  if (problem) return { ok: false, error: problem }
  let response: Response
  try {
    response = await fetchImpl('/api/waitlist', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ email: entry.email, note: entry.note.trim().slice(0, 500), website: entry.website }),
      credentials: 'omit',
    })
  } catch {
    return { ok: false, error: 'The waitlist could not be reached. Try again, or write to vera@sophia-labs.com.' }
  }
  let body: { ok?: unknown; error?: unknown } = {}
  try {
    body = (await response.json()) as typeof body
  } catch {
    // A reply that is not JSON is answered below by its status.
  }
  if (response.ok && body.ok === true) return { ok: true }
  if (typeof body.error === 'string' && body.error) return { ok: false, error: body.error }
  return { ok: false, error: response.status === 429 ? 'Too many tries from here. Wait a few minutes and try again.' : `The waitlist answered ${response.status}. Try again, or write to vera@sophia-labs.com.` }
}
