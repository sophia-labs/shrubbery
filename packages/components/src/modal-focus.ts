/**
 * What an open modal does with the keyboard: Tab stays inside it, and closing
 * it gives focus back to whatever held it before. Walks shadow roots and slots,
 * so a dialog whose controls are custom elements is still held.
 */

const TABBABLE = 'a[href], button, input, select, textarea, iframe, [tabindex], [contenteditable="true"]'

export function deepestActiveElement(ownerDocument: Document): HTMLElement | null {
  let active: Element | null = ownerDocument.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active instanceof HTMLElement && active !== ownerDocument.body ? active : null
}

export function tabbableElements(root: ParentNode): HTMLElement[] {
  const found: HTMLElement[] = []
  const visit = (element: Element): void => {
    if (!(element instanceof HTMLElement) && !(element instanceof SVGElement)) return
    if (element.hasAttribute('hidden') || element.hasAttribute('inert')) return
    if (element instanceof HTMLElement && element.matches(TABBABLE)
      && !element.hasAttribute('disabled') && element.getAttribute('tabindex') !== '-1') {
      found.push(element)
    }
    const assigned = element instanceof HTMLSlotElement ? element.assignedElements() : []
    const children = element.shadowRoot?.children ?? (assigned.length > 0 ? assigned : element.children)
    Array.from(children).forEach(visit)
  }
  Array.from(root.children).forEach(visit)
  return found
}

/**
 * Move Tab (and Shift+Tab) ourselves, wrapping at the ends. Leaving the middle
 * of the order to the browser is not enough: WebKit skips buttons and would
 * walk out to a field behind the sheet.
 */
export function containTab(event: KeyboardEvent, root: ParentNode & HTMLElement, ownerDocument: Document): void {
  if (event.key !== 'Tab' || event.defaultPrevented) return
  event.preventDefault()
  const order = tabbableElements(root)
  if (order.length === 0) {
    root.focus()
    return
  }
  const at = order.indexOf(deepestActiveElement(ownerDocument) as HTMLElement)
  const step = event.shiftKey ? -1 : 1
  const next = at === -1 ? (event.shiftKey ? order.length - 1 : 0) : (at + step + order.length) % order.length
  order[next]!.focus()
}
