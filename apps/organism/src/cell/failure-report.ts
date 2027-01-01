/**
 * How the shell says that something failed.
 *
 * A report cannot be made without three things: what happened, whether the person's work is safe (or that this is not
 * known), and what they can do next. The exact underlying error rides along and is always shown under those sentences,
 * never instead of them.
 *
 * The notice is a fixed stack over the page, so nothing moves when it appears. It has one live region, takes no focus,
 * and each report stays until the person dismisses it (button, or Escape while focus is in the report).
 */

/** Say the work is safe only with the sentence that says why; otherwise it is not known. Never guess. */
export type WorkSafety = { readonly safe: string } | 'not-known'

export interface FailureReport {
  /** What happened, as one plain sentence. */
  readonly what: string
  readonly work: WorkSafety
  /** What the person can do now. */
  readonly next: string
  /** The exact underlying error (or refusal). Shown complete. */
  readonly error: unknown
  /** The prefix of the `#status` log line. */
  readonly log?: string
}

export const NOTHING_CHANGED: WorkSafety = { safe: 'Nothing was changed.' }
const NOT_KNOWN_SENTENCE = 'Not known whether your work was changed.'

export function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function safetySentence(work: WorkSafety): string {
  return work === 'not-known' ? NOT_KNOWN_SENTENCE : work.safe
}

export function failureLogLine(failure: FailureReport): string {
  const detail = errorDetail(failure.error)
  return failure.log ? `${failure.log}:\n${detail}` : detail
}

export interface FailureNotice {
  report(failure: FailureReport): void
  /** Withdraw the reports with this `what`, when the thing they describe has since succeeded. */
  resolve(what: string): void
  readonly element: HTMLElement
}

const STYLE = `
.failure-notice { position: fixed; right: var(--mn-space-4, 16px); bottom: calc(var(--mn-space-10, 40px) + env(safe-area-inset-bottom, 0px));
  z-index: 2147483001; display: flex; flex-direction: column; gap: var(--mn-space-2, 8px); box-sizing: border-box;
  width: min(420px, calc(100vw - 2 * var(--mn-space-4, 16px))); max-height: 70vh; overflow: auto;
  font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: var(--mn-text-sm, small); }
.failure-notice:empty { display: none; }
.failure-notice section { padding: var(--mn-space-3, 12px); border-radius: var(--mn-radius-surface, 8px);
  border: 1px solid var(--mn-color-border-default, ButtonBorder); border-left: 3px solid var(--mn-color-text-danger, CanvasText);
  background: var(--mn-color-surface-raised, Canvas); color: var(--mn-color-text-primary, CanvasText);
  box-shadow: var(--mn-shadow-modal, none); flex: 0 0 auto; }
.failure-notice p { margin: 0 0 var(--mn-space-1, 4px); line-height: 1.45; }
.failure-notice [data-failure-what] { font-weight: 600; }
.failure-notice pre { margin: var(--mn-space-2, 8px) 0; max-height: 9em; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
  user-select: text; font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-xs, smaller);
  color: var(--mn-color-text-secondary, CanvasText); }
.failure-notice button { font: inherit; cursor: pointer; padding: 4px 12px; min-height: var(--mn-control-height, 28px);
  color: var(--mn-color-text-primary, CanvasText); background: var(--mn-color-surface-raised, Canvas);
  border: 1px solid var(--mn-color-border-default, ButtonBorder); border-radius: var(--mn-radius-control, 6px); }
.failure-notice button:focus-visible, .failure-notice pre:focus-visible { outline: none; box-shadow: var(--mn-focus-ring, 0 0 0 2px Highlight); }
`

function line(tag: 'p' | 'pre', part: string, text: string): HTMLElement {
  const element = document.createElement(tag)
  element.setAttribute(`data-failure-${part}`, '')
  element.textContent = text
  return element
}

export function mountFailureNotice(parent: HTMLElement, writeLog: (line: string) => void): FailureNotice {
  const style = document.createElement('style')
  style.textContent = STYLE
  const root = document.createElement('div')
  root.className = 'failure-notice'
  root.setAttribute('role', 'region')
  root.setAttribute('aria-label', 'Problems')
  root.setAttribute('aria-live', 'assertive')
  root.setAttribute('aria-relevant', 'additions text')
  parent.append(style, root)

  const cards = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('section')]

  return {
    element: root,
    report(failure) {
      // The log first: whatever else goes wrong, the error is written down.
      writeLog(failureLogLine(failure))
      const safe = failure.work === 'not-known' || failure.work?.safe?.trim()
      if (!failure.what?.trim() || !failure.next?.trim() || !safe) {
        throw new TypeError('A failure report needs what happened, whether the work is safe, and what to do next.')
      }
      const detail = errorDetail(failure.error)
      const key = `${failure.what}\n${detail}`
      // The same failure again (a retry loop) counts on the card it already has.
      const existing = cards().find(card => card.dataset.failureKey === key)
      if (existing) {
        const count = Number(existing.dataset.failureCount) + 1
        existing.dataset.failureCount = String(count)
        const repeat = existing.querySelector<HTMLElement>('[data-failure-repeat]')!
        repeat.textContent = `This has happened ${count} times.`
        repeat.hidden = false
        return
      }
      const card = document.createElement('section')
      card.dataset.failureKey = key
      card.dataset.failureWhat = failure.what
      card.dataset.failureCount = '1'
      const repeat = line('p', 'repeat', '')
      repeat.hidden = true
      const pre = line('pre', 'detail', detail)
      pre.tabIndex = 0
      pre.setAttribute('aria-label', 'Exact error')
      const dismiss = document.createElement('button')
      dismiss.type = 'button'
      dismiss.textContent = 'Dismiss'
      dismiss.addEventListener('click', () => card.remove())
      card.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        card.remove()
      })
      card.append(
        line('p', 'what', failure.what),
        line('p', 'work', safetySentence(failure.work)),
        line('p', 'next', failure.next),
        repeat,
        pre,
        dismiss,
      )
      root.append(card)
    },
    resolve(what) {
      for (const card of cards()) if (card.dataset.failureWhat === what) card.remove()
    },
  }
}
