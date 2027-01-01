/**
 * pencil.ts: a Pencil drawn across words marks them, as on paper. A finger scrolls and selects; a Pencil does neither.
 * The browser is not asked for the place in the text under a point, because not every engine answers that inside a
 * shadow root: the letter is found by where the letters are.
 */
export interface Caret { readonly node: Text; readonly offset: number }

function distance(rect: DOMRect, x: number, y: number): number {
  const dx = Math.max(rect.left - x, 0, x - rect.right)
  const dy = Math.max(rect.top - y, 0, y - rect.bottom)
  return Math.hypot(dx, dy * 2)
}

/** The place between two letters nearest to a point, within `reach` of it. */
export function caretAt(root: ShadowRoot | Document, scope: string, x: number, y: number, reach = 24): Caret | null {
  const under = root.elementFromPoint(x, y)
  const within = under?.closest(scope)
  if (!under || !within) return null
  // The smallest element around the point with words near it: a line, a paragraph, at the widest the page.
  for (let element: Element | null = under; element && within.contains(element); element = element.parentElement) {
    let best: { node: Text; gap: number } | null = null
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (!node.data.trim()) continue
      range.selectNodeContents(node)
      for (const rect of Array.from(range.getClientRects())) {
        const gap = distance(rect, x, y)
        if (gap <= reach && (!best || gap < best.gap)) best = { node, gap }
      }
    }
    if (best) return { node: best.node, offset: offsetIn(best.node, x, y) }
  }
  return null
}

/** Letters run along a line and then down to the next, so the place is found by halving. */
function offsetIn(node: Text, x: number, y: number): number {
  const range = document.createRange()
  let low = 0
  let high = node.length
  while (low < high) {
    const middle = (low + high) >> 1
    range.setStart(node, middle)
    range.setEnd(node, middle + 1)
    const rect = range.getBoundingClientRect()
    const before = rect.width === 0 && rect.height === 0 ? true
      : rect.bottom <= y ? true
      : rect.top > y ? false
      : rect.left + rect.width / 2 <= x
    if (before) low = middle + 1
    else high = middle
  }
  return low
}

/** From one place to another, whichever was touched first, grown to whole words. */
export function wordsBetween(a: Caret, b: Caret, language: string): Range | null {
  const range = document.createRange()
  range.setStart(a.node, a.offset)
  range.setEnd(a.node, a.offset)
  if (range.comparePoint(b.node, b.offset) < 0) range.setStart(b.node, b.offset)
  else range.setEnd(b.node, b.offset)
  const start = range.startContainer as Text
  const end = range.endContainer as Text
  const words = (text: string): { from: number; to: number }[] =>
    Array.from(new Intl.Segmenter(language || undefined, { granularity: 'word' }).segment(text))
      .filter(({ isWordLike }) => isWordLike)
      .map(({ index, segment }) => ({ from: index, to: index + segment.length }))
  const first = words(start.data).find(({ from, to }) => range.startOffset > from && range.startOffset < to)
  if (first) range.setStart(start, first.from)
  const last = words(end.data).find(({ from, to }) => range.endOffset > from && range.endOffset < to)
  if (last) range.setEnd(end, last.to)
  return range.toString().trim() ? range : null
}

export interface PencilHost {
  /** Words that can be marked: a selector of what holds them. */
  readonly scope: () => string
  readonly root: () => ShadowRoot | null
  readonly enabled: () => boolean
  drawing(range: Range | null): void
  mark(range: Range): void
  tap(x: number, y: number): void
}

const STROKE = 7

type PencilTouch = Touch & { readonly touchType?: string }

export function installPencil(target: HTMLElement, host: PencilHost): () => void {
  let from: { x: number; y: number; caret: Caret | null; moved: boolean } | null = null
  let range: Range | null = null
  const pencil = (event: TouchEvent): PencilTouch | null =>
    Array.from(event.changedTouches as unknown as ArrayLike<PencilTouch>).find((touch) => touch.touchType === 'stylus') ?? null

  const start = (event: TouchEvent): void => {
    const touch = pencil(event)
    const root = host.root()
    if (!touch || !root || !host.enabled()) return
    // A link, a word of the margin: the Pencil is a finger there.
    const under = root.elementFromPoint(touch.clientX, touch.clientY)
    if (!under?.closest(host.scope()) || under.closest('a, button, textarea, input')) return
    event.preventDefault()
    from = { x: touch.clientX, y: touch.clientY, caret: caretAt(root, host.scope(), touch.clientX, touch.clientY), moved: false }
    range = null
  }
  const move = (event: TouchEvent): void => {
    const touch = pencil(event)
    const root = host.root()
    if (!touch || !from || !root) return
    event.preventDefault()
    if (Math.hypot(touch.clientX - from.x, touch.clientY - from.y) > STROKE) from.moved = true
    if (!from.moved || !from.caret) return
    const to = caretAt(root, host.scope(), touch.clientX, touch.clientY)
    if (to) range = wordsBetween(from.caret, to, from.caret.node.parentElement?.closest('[lang]')?.getAttribute('lang') ?? '')
    host.drawing(range)
  }
  const end = (event: TouchEvent): void => {
    if (!pencil(event) || !from) return
    event.preventDefault()
    const { x, y, moved } = from
    from = null
    host.drawing(null)
    if (!moved) host.tap(x, y)
    else if (range) host.mark(range)
    range = null
  }
  const cancel = (event: TouchEvent): void => {
    if (!pencil(event)) return
    from = null
    range = null
    host.drawing(null)
  }
  target.addEventListener('touchstart', start, { passive: false })
  target.addEventListener('touchmove', move, { passive: false })
  target.addEventListener('touchend', end, { passive: false })
  target.addEventListener('touchcancel', cancel)
  return () => {
    target.removeEventListener('touchstart', start)
    target.removeEventListener('touchmove', move)
    target.removeEventListener('touchend', end)
    target.removeEventListener('touchcancel', cancel)
  }
}

/** Two fingers on a page of a PDF: nearer or farther, about the point between them. */
export function installPinch(target: HTMLElement, host: { scale(): number; zoomAt(factor: number, x: number, y: number): void }): () => void {
  let from: { gap: number; scale: number } | null = null
  const two = (event: TouchEvent): { gap: number; x: number; y: number } | null => {
    if (event.touches.length !== 2) return null
    const [a, b] = [event.touches[0]!, event.touches[1]!]
    return { gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
  }
  const start = (event: TouchEvent): void => {
    const fingers = two(event)
    if (!fingers) return
    event.preventDefault()
    from = { gap: Math.max(1, fingers.gap), scale: host.scale() }
  }
  const move = (event: TouchEvent): void => {
    const fingers = two(event)
    if (!fingers || !from) return
    event.preventDefault()
    host.zoomAt(from.scale * (fingers.gap / from.gap) / host.scale(), fingers.x, fingers.y)
  }
  const end = (event: TouchEvent): void => { if (event.touches.length < 2) from = null }
  // Safari would zoom the whole window with the same two fingers.
  const still = (event: Event): void => event.preventDefault()
  target.addEventListener('touchstart', start, { passive: false })
  target.addEventListener('touchmove', move, { passive: false })
  target.addEventListener('touchend', end)
  target.addEventListener('touchcancel', end)
  target.addEventListener('gesturestart', still)
  return () => {
    target.removeEventListener('touchstart', start)
    target.removeEventListener('touchmove', move)
    target.removeEventListener('touchend', end)
    target.removeEventListener('touchcancel', end)
    target.removeEventListener('gesturestart', still)
  }
}
