/**
 * Whether anyone is looking at this page, for the hosted app (cloud-4 edge.md section 5, fixes B1 and B2).
 *
 * A hosted graph's container stays awake while any socket of it is open and any request arrives, and awake
 * hours are what it costs. A tab nobody looks at must therefore hold nothing open: the page is ASLEEP when it
 * has been hidden for `hiddenGraceMs` (two minutes), or when it is visible but has had no pointer, key or
 * touch input for `idleMs` (fifteen minutes). Anything that holds a socket or runs a poll asks this module
 * and listens to it; this module itself touches nothing but the document and its own timers.
 *
 * Disabled (the default), the page is never asleep and nothing here runs: Sophia.app, the self-host and
 * the playground behave exactly as before. Only the hosted boot calls {@link PageActivity.enable}.
 */

export type PageActivityState = 'awake' | 'asleep'

export interface PageActivityOptions {
  /** Hidden for this long makes the page asleep. Default two minutes (edge.md B1). */
  readonly hiddenGraceMs?: number
  /** Visible with no input for this long makes the page asleep. Default fifteen minutes (edge.md B2). */
  readonly idleMs?: number
  /** Input events closer together than this count once. Default 1 s. */
  readonly inputThrottleMs?: number
  readonly document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>
  readonly window?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  readonly now?: () => number
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown
  readonly clearTimer?: (timer: unknown) => void
}

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

export class PageActivity {
  private readonly hiddenGraceMs: number
  private readonly idleMs: number
  private readonly inputThrottleMs: number
  private readonly doc: PageActivityOptions['document'] | undefined
  private readonly win: PageActivityOptions['window'] | undefined
  private readonly now: () => number
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown
  private readonly clearTimer: (timer: unknown) => void
  private readonly stateListeners = new Set<(state: PageActivityState) => void>()
  private readonly activityListeners = new Set<() => void>()
  private current: PageActivityState = 'awake'
  private on = false
  private hiddenTimer: unknown = null
  private idleTimer: unknown = null
  private lastInputAt = 0
  private teardown: (() => void) | null = null

  constructor(options: PageActivityOptions = {}) {
    this.hiddenGraceMs = options.hiddenGraceMs ?? 120_000
    this.idleMs = options.idleMs ?? 15 * 60_000
    this.inputThrottleMs = options.inputThrottleMs ?? 1_000
    this.doc = options.document ?? (typeof document === 'undefined' ? undefined : document)
    this.win = options.window ?? (typeof window === 'undefined' ? undefined : window)
    this.now = options.now ?? Date.now
    this.setTimer = options.setTimer ?? ((callback, delayMs) => globalThis.setTimeout(callback, delayMs))
    this.clearTimer = options.clearTimer ?? (timer => globalThis.clearTimeout(timer as ReturnType<typeof setTimeout>))
  }

  /** Whether the page is asleep now. Always false until {@link enable}. */
  isAsleep(): boolean {
    return this.on && this.current === 'asleep'
  }

  state(): PageActivityState {
    return this.on ? this.current : 'awake'
  }

  /** How long since the person last did something on this page (0 until {@link enable}). */
  idleForMs(): number {
    return this.on ? Math.max(0, this.now() - this.lastInputAt) : 0
  }

  isEnabled(): boolean {
    return this.on
  }

  /** The state changed (awake to asleep, asleep to awake). Returns the way to stop. */
  onChange(listener: (state: PageActivityState) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  /**
   * The person did something (or the page became visible), whatever the state was. A socket that was
   * closed as idle (close code 4408) reopens on this. Throttled to one call per `inputThrottleMs`.
   */
  onActivity(listener: () => void): () => void {
    this.activityListeners.add(listener)
    return () => this.activityListeners.delete(listener)
  }

  enable(): () => void {
    if (this.on) return () => this.disable()
    this.on = true
    this.lastInputAt = this.now()
    this.current = 'awake'
    const doc = this.doc
    const win = this.win
    const onVisibility = (): void => this.visibilityChanged()
    const onInput = (): void => this.input()
    doc?.addEventListener('visibilitychange', onVisibility)
    win?.addEventListener('focus', onInput)
    win?.addEventListener('pageshow', onInput)
    for (const name of INPUT_EVENTS) win?.addEventListener(name, onInput, { passive: true } as AddEventListenerOptions)
    this.teardown = () => {
      doc?.removeEventListener('visibilitychange', onVisibility)
      win?.removeEventListener('focus', onInput)
      win?.removeEventListener('pageshow', onInput)
      for (const name of INPUT_EVENTS) win?.removeEventListener(name, onInput)
    }
    if (doc?.visibilityState === 'hidden') this.armHidden()
    this.armIdle()
    return () => this.disable()
  }

  disable(): void {
    if (!this.on) return
    this.teardown?.()
    this.teardown = null
    this.cancel('hidden')
    this.cancel('idle')
    this.on = false
    const was = this.current
    this.current = 'awake'
    if (was === 'asleep') this.emitState('awake')
  }

  private visibilityChanged(): void {
    if (this.doc?.visibilityState === 'hidden') {
      this.armHidden()
      return
    }
    this.cancel('hidden')
    // Visible again: that is an arrival, so it counts as input.
    this.lastInputAt = this.now()
    this.armIdle()
    this.wake()
    this.emitActivity()
  }

  private input(): void {
    if (this.doc?.visibilityState === 'hidden') return
    const at = this.now()
    if (this.current === 'awake' && at - this.lastInputAt < this.inputThrottleMs) return
    this.lastInputAt = at
    this.armIdle()
    this.wake()
    this.emitActivity()
  }

  private armHidden(): void {
    this.cancel('hidden')
    this.hiddenTimer = this.setTimer(() => {
      this.hiddenTimer = null
      if (this.doc?.visibilityState === 'hidden') this.sleep()
    }, this.hiddenGraceMs)
  }

  private armIdle(): void {
    this.cancel('idle')
    this.idleTimer = this.setTimer(() => {
      this.idleTimer = null
      this.sleep()
    }, this.idleMs)
  }

  private cancel(which: 'hidden' | 'idle'): void {
    const timer = which === 'hidden' ? this.hiddenTimer : this.idleTimer
    if (timer !== null) this.clearTimer(timer)
    if (which === 'hidden') this.hiddenTimer = null
    else this.idleTimer = null
  }

  private sleep(): void {
    if (!this.on || this.current === 'asleep') return
    this.current = 'asleep'
    this.emitState('asleep')
  }

  private wake(): void {
    if (!this.on || this.current === 'awake') return
    this.current = 'awake'
    this.emitState('awake')
  }

  private emitState(state: PageActivityState): void {
    for (const listener of [...this.stateListeners]) {
      try { listener(state) } catch { /* a listener's fault is its own */ }
    }
  }

  private emitActivity(): void {
    for (const listener of [...this.activityListeners]) {
      try { listener() } catch { /* a listener's fault is its own */ }
    }
  }
}

/** The page's one instance. Disabled until the hosted boot enables it. */
export const pageActivity = new PageActivity()
