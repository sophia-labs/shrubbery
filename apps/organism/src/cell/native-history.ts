import { isTauriHost } from './native-host.js'

export type HistoryDirection = 'back' | 'forward'

/**
 * The first WebView history entry is the temporary engine startup page.
 * Use the active pane's document history for the local desktop workspace.
 * Other routes (and a hosted place) retain their browser navigation.
 */
export function installNativeHistory(
  target: Window,
  navigate: (direction: HistoryDirection) => void,
): () => void {
  if (!isTauriHost(target)) return () => {}
  const key = (event: KeyboardEvent): void => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.defaultPrevented || event.isComposing) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) navigate(event.key === 'ArrowLeft' ? 'back' : 'forward')
  }
  const menu = (event: Event): void => {
    const direction: unknown = (event as CustomEvent).detail
    if (direction !== 'back' && direction !== 'forward') return
    event.preventDefault()
    navigate(direction)
  }
  target.addEventListener('keydown', key, true)
  target.addEventListener('sophia-history', menu)
  return () => {
    target.removeEventListener('keydown', key, true)
    target.removeEventListener('sophia-history', menu)
  }
}
