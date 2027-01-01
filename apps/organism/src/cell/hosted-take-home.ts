import type { MnSettingsSection } from '@shrubbery/components'
import { t, type MessageKey } from '@shrubbery/nucleus'
import type { HostedSettingsCapabilities } from './settings-capabilities.js'

/**
 * Settings → Account → "Download my gardens" (self-host, 2026-10-12).
 *
 * This downloads every garden the person owns, as the raw gardend
 * folders (`README.md` + `graphs/<graph-id>/…`), to run on their own computer with gardend.
 *
 * The gateway streams a tar that can be several GB, which `fetch` cannot hand to the browser as a blob.
 * So: `POST /me/export/garden` with the session's bearer mints a short-lived, one-time link, and the browser
 * fetches that link itself in a hidden frame and saves the file natively. Not a same-tab navigation: that
 * fires `beforeunload`, which tears the workspace down even though the page never leaves.
 *
 * A service that does not build the archive yet says so (`takeHome` in `GET /me/capabilities`): the button is then
 * disabled, with that as its reason.
 */

export const TAKE_HOME_ACTION = 'download-gardens'
export const TAKE_HOME_DESCRIPTION =
  'For running Sophia on your own computer: a copy of every garden you own, to open with gardend.' satisfies MessageKey
/** The row beside the download: the public step-by-step guide, opened in a new tab. */
export const SELF_HOST_GUIDE_ACTION = 'self-host-guide'
export const SELF_HOST_GUIDE_URL =
  'https://github.com/sophia-labs/gardend/blob/main/docs/self-host-cloudflare-tunnel.md'
export const SELF_HOST_GUIDE_DESCRIPTION =
  'Step by step: install gardend, open your gardens, and reach them from your phone and your family.' satisfies MessageKey
export const TAKE_HOME_NOT_READY = 'Downloading all your gardens is not ready on the hosted service yet.' satisfies MessageKey
const DOWNLOAD_PATH = '/me/export/garden.tar'

export const TAKE_HOME_MESSAGES = {
  dailyLimit: 'You have already downloaded your gardens 3 times today. Try again tomorrow.',
  busy: 'Someone else is downloading their gardens right now. Try again in a few minutes.',
  nothingOwned: 'You do not own any gardens yet, so there is nothing to download.',
  signIn: 'Sign in again to download your gardens.',
  unavailable: 'Your gardens could not be downloaded right now. Try again in a few minutes.',
  unreachable: 'Sophia could not be reached. Check your connection and try again.',
} as const satisfies Readonly<Record<string, MessageKey>>

type TakeHomeMessage = typeof TAKE_HOME_MESSAGES[keyof typeof TAKE_HOME_MESSAGES]

/** An outcome the person is told, kept as its key so that it follows the language. */
class TakeHomeFailure extends Error {
  constructor(readonly key: TakeHomeMessage) { super(key) }
}

const CODES: Readonly<Record<string, TakeHomeMessage>> = {
  take_home_daily_limit: TAKE_HOME_MESSAGES.dailyLimit,
  take_home_busy: TAKE_HOME_MESSAGES.busy,
  take_home_nothing_owned: TAKE_HOME_MESSAGES.nothingOwned,
  human_user_required: TAKE_HOME_MESSAGES.signIn,
}

interface TakeHomeAuth {
  userId(): string
  token(): string | null | undefined
  whenReady?(): Promise<void>
}

/** Open `url` in a new tab, with no way back into this page. */
export function openInNewTab(url: string): void {
  globalThis.open?.(url, '_blank', 'noopener,noreferrer')
}

/** Start a native download of `url` without leaving the page: a hidden frame the browser saves from. */
export function startFrameDownload(url: string, doc: Document = globalThis.document): void {
  const frame = doc.createElement('iframe')
  frame.hidden = true
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.dataset.takeHome = ''
  frame.src = url
  doc.body.append(frame)
  // Long enough for the gateway to pin the gardens and send its headers; a download that has begun belongs
  // to the browser, not to this frame.
  globalThis.setTimeout(() => frame.remove(), 10 * 60_000)
}

async function errorCode(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    const code = body && typeof body === 'object' ? (body as Record<string, unknown>).code : undefined
    return typeof code === 'string' ? code : ''
  } catch {
    return ''
  }
}

/** The account's take-home download (one gateway call, then the browser's own download) and its guide. */
export class HostedTakeHome {
  private readonly base: URL
  private readonly fetchImpl: typeof fetch
  private readonly listeners = new Set<() => void>()
  private pending = false
  /** How many gardens the download that has started holds; 0, not said. Null before one has. */
  private started: number | null = null
  private error: TakeHomeMessage | null = null

  constructor(
    private readonly auth: TakeHomeAuth,
    gatewayBaseUrl: string,
    fetchImpl: typeof fetch = globalThis.fetch,
    private readonly download: (url: string) => void = url => startFrameDownload(url),
    private readonly openGuideUrl: (url: string) => void = openInNewTab,
    private readonly capabilities: Pick<HostedSettingsCapabilities, 'hostedCapability' | 'refresh' | 'subscribe'> | null = null,
  ) {
    // Native browser fetch requires the Window receiver, not this service.
    this.fetchImpl = fetchImpl.bind(globalThis) as typeof fetch
    this.base = new URL(gatewayBaseUrl)
    if (!['https:', 'http:'].includes(this.base.protocol) || this.base.username || this.base.password || this.base.search || this.base.hash) {
      throw new Error('Invalid gateway URL')
    }
  }

  subscribe(callback: () => void): () => void {
    this.listeners.add(callback)
    const release = this.capabilities?.subscribe(callback)
    if (this.capabilities?.hostedCapability('takeHome') === 'unknown') void this.capabilities.refresh()
    return () => { this.listeners.delete(callback); release?.() }
  }

  private emit(): void { for (const listener of this.listeners) listener() }

  private async failure(response: Response): Promise<TakeHomeMessage> {
    const code = await errorCode(response)
    if (code && Object.hasOwn(CODES, code)) return CODES[code] as TakeHomeMessage
    if (response.status === 401 || response.status === 403) return TAKE_HOME_MESSAGES.signIn
    if (response.status === 429) return TAKE_HOME_MESSAGES.dailyLimit
    return TAKE_HOME_MESSAGES.unavailable
  }

  /** Open the self-host guide. Called straight from the click, so the browser allows the new tab. */
  openGuide(): void {
    this.openGuideUrl(SELF_HOST_GUIDE_URL)
  }

  /** Mint the one-time link, then hand it to the browser. Never throws: the outcome is a note on Account. */
  async start(): Promise<void> {
    if (this.pending || this.capabilities?.hostedCapability('takeHome') === 'no') return
    this.pending = true; this.started = null; this.error = null; this.emit()
    try {
      try { await this.auth.whenReady?.() } catch { /* the request reports an absent session */ }
      const subject = this.auth.userId(), token = this.auth.token() ?? ''
      if (!subject || !token) throw new TakeHomeFailure(TAKE_HOME_MESSAGES.signIn)
      let response: Response
      try {
        response = await this.fetchImpl(new URL('/me/export/garden', this.base).href, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000),
        })
      } catch { throw new TakeHomeFailure(TAKE_HOME_MESSAGES.unreachable) }
      if (!response.ok) throw new TakeHomeFailure(await this.failure(response))
      let body: Record<string, unknown>
      try { body = await response.json() as Record<string, unknown> } catch { throw new TakeHomeFailure(TAKE_HOME_MESSAGES.unavailable) }
      const link = new URL(typeof body.url === 'string' ? body.url : '', this.base)
      if (link.origin !== this.base.origin || link.pathname !== DOWNLOAD_PATH || !link.searchParams.get('ticket')) {
        throw new TakeHomeFailure(TAKE_HOME_MESSAGES.unavailable)
      }
      if (subject !== this.auth.userId() || token !== this.auth.token()) throw new TakeHomeFailure(TAKE_HOME_MESSAGES.signIn)
      this.download(link.href)
      this.started = typeof body.graphs === 'number' && Number.isSafeInteger(body.graphs) && body.graphs > 0 ? body.graphs : 0
    } catch (error) {
      this.error = error instanceof TakeHomeFailure ? error.key : TAKE_HOME_MESSAGES.unavailable
    } finally {
      this.pending = false; this.emit()
    }
  }

  /** The Account section, with the download action first, the guide beside it, and the outcome as a note. */
  decorate(section: MnSettingsSection): MnSettingsSection {
    if (section.id !== 'account') return section
    const notReady = this.capabilities?.hostedCapability('takeHome') === 'no'
    return {
      ...section,
      actions: [
        {
          id: TAKE_HOME_ACTION,
          label: this.pending ? t('Preparing your download…') : t('Download my gardens'),
          description: notReady ? t(TAKE_HOME_NOT_READY) : t(TAKE_HOME_DESCRIPTION),
          icon: 'download',
          disabled: this.pending || notReady,
        },
        {
          id: SELF_HOST_GUIDE_ACTION,
          label: t('How to run it yourself'),
          description: t(SELF_HOST_GUIDE_DESCRIPTION),
          icon: 'external-link',
        },
        ...(section.actions ?? []),
      ],
      notes: [
        ...(section.notes ?? []),
        ...(this.started === null ? [] : [this.started === 0
          ? t('Your download has started (your gardens). Your browser saves it as a .tar file; the README inside says how to open it with gardend.')
          : t('takeHome.started', { count: this.started })]),
        ...(this.error ? [t(this.error)] : []),
      ],
    }
  }
}
