/** Small formatting helpers shared by the panes. Deterministic when given a time zone. */

export interface GvClock {
  /** BCP 47 locale for times and numbers; default `en-GB`. */
  readonly locale?: string
  /** IANA time zone; default the viewer's. Fixtures pass `UTC` so screenshots are stable. */
  readonly timeZone?: string
}

/** "14:02" */
export function formatClock(ms: number, clock: GvClock = {}): string {
  return new Intl.DateTimeFormat(clock.locale ?? 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: clock.timeZone }).format(ms)
}

/** "28 Nov, 14:02" */
export function formatWhen(ms: number, clock: GvClock = {}): string {
  return new Intl.DateTimeFormat(clock.locale ?? 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: clock.timeZone }).format(ms)
}

/** "just now", "4 min ago", "3 h ago", "2 days ago", from `now`. */
export function formatAgo(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return `${d} ${d === 1 ? 'day' : 'days'} ago`
}

/** 12345 → "12,345" */
export function formatCount(n: number, clock: GvClock = {}): string {
  return new Intl.NumberFormat(clock.locale ?? 'en-GB').format(n)
}
