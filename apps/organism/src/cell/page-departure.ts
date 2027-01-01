// The editor can finish opening after the browser has already begun
// leaving it. In WebKit the next sidebar read can then fail between
// beforeunload and pagehide. Do not send new reads from a departing
// page. Never interrupt a write, a receipt, or a fetch already sent.
const pageReads = new Set(['sparql_query', 'rdf_dump', 'get_backlinks', 'source_pull'])
let departure: Promise<boolean> | undefined

export function pageReadDuringExit(tool?: string): Promise<boolean> | undefined {
  return tool && pageReads.has(tool) ? departure : undefined
}

/** Called by the shell's existing beforeunload handler. No new listener on a normal page. */
export function deferDepartingReads(page: EventTarget): void {
  if (departure) return
  let decide!: (remains: boolean) => void
  departure = new Promise<boolean>(resolve => { decide = resolve })

  // beforeunload is cancellable. A navigation can also become a download.
  // Bound the delay if there is no pagehide. Restoring a page from the
  // back/forward cache allows fresh reads, never the abandoned requests.
  function resume(): void {
    clearTimeout(timer)
    page.removeEventListener('pagehide', leave)
    page.removeEventListener('pageshow', resume)
    departure = undefined
    decide(true)
  }
  function leave(): void {
    clearTimeout(timer)
    decide(false)
  }
  const timer = setTimeout(resume, 1_500)
  page.addEventListener('pagehide', leave, { once: true })
  page.addEventListener('pageshow', resume, { once: true })
}
