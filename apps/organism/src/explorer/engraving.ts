/** A fixed piece of line work, with no filters, animation or per-frame layout. */
export function folio() {
  const paths = Array.from({ length: 32 }, (_, i) => {
    const d = i / 31
    return (
      '<path d="M 0 ' +
      (220 - i * 3) +
      ' C ' +
      (160 + 70 * d) +
      ' ' +
      (170 - i * 4) +
      ' ' +
      (200 - 41 * d) +
      ' ' +
      (60 + i * 9) +
      ' 350 ' +
      (126 - 38 * d) +
      ' S 506 ' +
      (-4 + i * 9) +
      ' 704 ' +
      (29 + i * 7) +
      '"/>'
    )
  }).join('')
  return (
    '<svg class="folio" viewBox="0 0 705 304" aria-hidden="true" fill="none"><g stroke="currentColor" stroke-width=".76">' +
    paths +
    '</g><path d="M86 260C156 119 282 23 445 55S674 53 702 8" stroke="currentColor" stroke-width="1"/><circle cx="403" cy="49" r="4.3" fill="currentColor"/><circle cx="403" cy="49" r="11" stroke="currentColor"/></svg>'
  )
}
