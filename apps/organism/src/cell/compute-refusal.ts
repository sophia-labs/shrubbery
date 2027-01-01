/**
 * What gardend and Sophia Compute say when they refuse, in words for the person.
 *
 * Two voices answer under `/services/choreograph`. gardend, when it cannot reach the service, answers
 * `{ ok: false, error: "<words>", code: "<code>" }`; Compute itself answers `{ error: { message } }` or
 * `{ error: "<words>" }`. Compute's words are about the run and are shown as they are. gardend's codes are
 * about the computer, and get a sentence here.
 */
import { t } from '@shrubbery/nucleus'

export interface ServiceFailure {
  readonly code: string | null
  readonly message: string
}

/** A refused call to a service, carrying the code it was refused with. */
export class ServiceRefusal extends Error {
  readonly code: string | null
  constructor(act: string, failure: ServiceFailure) {
    super(`${act}: ${failure.message}`)
    this.name = 'ServiceRefusal'
    this.code = failure.code
    this.said = failure.message
  }
  /** The refusal alone, without what was being done. */
  readonly said: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

export function serviceFailure(response: Pick<Response, 'status'>, body: unknown): ServiceFailure {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const inner = record.error && typeof record.error === 'object' ? (record.error as Record<string, unknown>) : {}
  return {
    code: text(record.code) || text(inner.code) || null,
    message: text(record.error) || text(inner.message) || `HTTP ${response.status}`,
  }
}

interface ServiceStatus {
  readonly state: string
  readonly enabled: boolean | null
  readonly reason: string
}

const STATUS_TIMEOUT_MS = 5_000

async function readStatus(service: { readonly origin: string; readonly token: string | undefined }): Promise<ServiceStatus | null> {
  try {
    const response = await fetch(`${service.origin}/api/services/choreograph/status`, {
      headers: { Accept: 'application/json', ...(service.token ? { Authorization: `Bearer ${service.token}` } : {}) },
      cache: 'no-store',
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const body = (await response.json()) as Record<string, unknown>
    return { state: text(body.state), enabled: typeof body.enabled === 'boolean' ? body.enabled : null, reason: text(body.reason) }
  } catch {
    return null
  }
}

/**
 * The sentence for a refusal. A gardend that has no code for "turned off" answers `service_not_ready` for it, so that
 * one asks for the service's status before it says "starting".
 */
export async function refusalWords(
  error: unknown,
  service: { readonly origin: string; readonly token: string | undefined },
  act: 'start' | 'other' = 'other',
): Promise<string> {
  return (await refusal(error, service, act)).words
}

/** The same, saying also whether Sophia Compute is turned off: then Settings, Services is where to go. */
export async function refusal(
  error: unknown,
  service: { readonly origin: string; readonly token: string | undefined },
  act: 'start' | 'other' = 'other',
): Promise<{ readonly words: string; readonly off: boolean }> {
  const said = (words: string): { words: string; off: boolean } => ({ words, off: false })
  if (!(error instanceof ServiceRefusal)) return said(error instanceof Error ? error.message : String(error))
  const off = (): { words: string; off: boolean } => ({ off: true, words: [
    act === 'start'
      ? t('Sophia Compute is turned off on this computer, so the workflow did not start.')
      : t('Sophia Compute is turned off on this computer.'),
    t('To turn it on, open Settings and choose Services.'),
  ].join(' ') })
  switch (error.code) {
    case 'service_not_enabled': return off()
    case 'service_not_installed': return said(t('Sophia Compute is not installed here.'))
    case 'service_unavailable': return said(error.said)
    case 'service_not_ready': {
      const status = await readStatus(service)
      if (status?.enabled === false && status.state === 'stopped') return off()
      return said(status?.reason || t('Sophia Compute is starting. Try again in a moment.'))
    }
    default: return said(error.message)
  }
}
