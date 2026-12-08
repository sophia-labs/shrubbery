/**
 * While the route is open, the window wears the Nidra skin. organism's applier stamps `[data-skin]` on
 * <html> AND <body> (Garden removes the attribute), so both are held; whatever the shell stamps meanwhile
 * (the person picks a skin) is remembered and put back when the route closes.
 */

export const NIDRA_SKIN = 'nidra'

export function holdSkin(targets: readonly HTMLElement[], skin: string = NIDRA_SKIN): () => void {
  const shellValue = new Map<HTMLElement, string | null>()
  for (const target of targets) shellValue.set(target, target.getAttribute('data-skin'))
  const apply = (target: HTMLElement) => {
    if (target.getAttribute('data-skin') !== skin) target.setAttribute('data-skin', skin)
  }
  targets.forEach(apply)
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target as HTMLElement
      const value = target.getAttribute('data-skin')
      if (value === skin) continue
      shellValue.set(target, value)
      apply(target)
    }
  })
  for (const target of targets) observer.observe(target, { attributes: true, attributeFilter: ['data-skin'] })
  return () => {
    observer.disconnect()
    for (const [target, value] of shellValue) {
      if (value === null) target.removeAttribute('data-skin')
      else target.setAttribute('data-skin', value)
    }
  }
}
