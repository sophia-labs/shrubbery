/**
 * The visible way out of zen: a quiet button that shows while the pointer is
 * moving (and whenever it has keyboard focus), beside the Mod+\ shortcut.
 */
import { formatShortcutLabel, t } from '@shrubbery/nucleus'

const REST_MS = 2500

/** Put the button on the page; the returned function takes it away. */
export function installZenExit(doc: Document, onExit: () => void): () => void {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'zen-exit'
  button.textContent = `${t('Exit zen mode')}  ${formatShortcutLabel('Mod+\\')}`
  button.setAttribute('aria-label', t('Exit zen mode'))
  button.addEventListener('click', onExit)

  let rest: ReturnType<typeof setTimeout> | undefined
  const show = (): void => {
    button.setAttribute('data-visible', '')
    clearTimeout(rest)
    rest = setTimeout(() => button.removeAttribute('data-visible'), REST_MS)
  }
  doc.addEventListener('pointermove', show)
  doc.body.append(button)

  return () => {
    clearTimeout(rest)
    doc.removeEventListener('pointermove', show)
    button.remove()
  }
}
