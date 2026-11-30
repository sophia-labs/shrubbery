/**
 * "Waking your garden...": the one quiet line a hosted page shows while a graph's container starts (cloud-4
 * edge.md section 5.2, "What a returning client sees"). Never a toast, never an error colour, never a button:
 * a graph that was asleep is the ordinary case, not a fault.
 *
 * Sources tell the line why it is wanted (`'activation'`: the first HTTP request got the `graph_activating`
 * body; `'journal'`: a socket closed 4503, the cell's journal lagged; `'socket'`: a socket is reopening after a
 * sleep). The line shows after `showAfterMs` of any source being on, so a wake that takes a moment is silent,
 * and goes when the last source is off.
 */

export type WakeReason = 'activation' | 'journal' | 'socket'

export interface WakeLineOptions {
  readonly document?: Document
  /** The line stays hidden this long after the first reason arrives. Default 700 ms. */
  readonly showAfterMs?: number
  readonly text?: string
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown
  readonly clearTimer?: (timer: unknown) => void
}

export interface WakeLine {
  /** One source says whether it is waiting. */
  set(reason: WakeReason, waiting: boolean): void
  /** Whether any source is waiting (the line may not be showing yet). */
  waiting(): boolean
  /** Whether the line is on the page. */
  visible(): boolean
  destroy(): void
}

export const WAKE_TEXT = 'Waking your garden…'

export function createWakeLine(options: WakeLineOptions = {}): WakeLine {
  const doc = options.document ?? (typeof document === 'undefined' ? null : document)
  const showAfterMs = options.showAfterMs ?? 700
  const text = options.text ?? WAKE_TEXT
  const setTimer = options.setTimer ?? ((callback, delay) => globalThis.setTimeout(callback, delay))
  const clearTimer = options.clearTimer ?? (timer => globalThis.clearTimeout(timer as ReturnType<typeof setTimeout>))
  const reasons = new Set<WakeReason>()
  let element: HTMLElement | null = null
  let timer: unknown = null

  const hide = (): void => {
    element?.remove()
    element = null
  }
  const show = (): void => {
    if (!doc || element || reasons.size === 0) return
    const line = doc.createElement('div')
    line.setAttribute('data-wake-line', '')
    line.setAttribute('role', 'status')
    line.setAttribute('aria-live', 'polite')
    line.textContent = text
    line.style.cssText = [
      'position:fixed', 'left:50%', 'bottom:12px', 'transform:translateX(-50%)', 'z-index:2147483000',
      'padding:4px 12px', 'border-radius:999px', 'pointer-events:none',
      'font:12px/1.4 var(--mn-font-chrome, system-ui, sans-serif)',
      'color:var(--mn-color-text-secondary, #4b5563)',
      'background:var(--mn-color-surface-sunken, #f8fafc)',
      'border:1px solid var(--mn-color-border-subtle, #d1d5db)',
      'opacity:.9',
    ].join(';')
    doc.body.append(line)
    element = line
  }

  return {
    set(reason, waiting) {
      if (waiting) reasons.add(reason)
      else reasons.delete(reason)
      if (reasons.size === 0) {
        if (timer !== null) clearTimer(timer)
        timer = null
        hide()
        return
      }
      if (element || timer !== null) return
      timer = setTimer(() => {
        timer = null
        show()
      }, showAfterMs)
    },
    waiting: () => reasons.size > 0,
    visible: () => element !== null,
    destroy() {
      reasons.clear()
      if (timer !== null) clearTimer(timer)
      timer = null
      hide()
    },
  }
}

/** The page's one line, created on first use. */
let shared: WakeLine | null = null
export function wakeLine(): WakeLine {
  shared ??= createWakeLine()
  return shared
}
