/**
 * inline.ts — the one text format the graph's bodies use, rendered two ways.
 *
 * Paragraphs are split by a blank line. Inside a paragraph: `code` in
 * backticks, and [a link](/path). Nothing else, and never HTML: a body is text,
 * so whatever a graph editor writes is escaped (the Lit faces render text
 * nodes; the static page escapes every character it writes).
 *
 * Links may only be site paths (`/…`), `https:` or `mailto:`; anything else
 * stays text.
 */

import { html, type TemplateResult } from 'lit'

export type InlineToken =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string }

const TOKEN = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g

export function safeHref(href: string): string | null {
  if (/^\/(?!\/)/.test(href)) return href
  if (/^https:\/\/[^\s]+$/i.test(href) || /^mailto:[^\s]+$/i.test(href)) return href
  return null
}

export function inlineTokens(text: string): InlineToken[] {
  const out: InlineToken[] = []
  let at = 0
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0
    if (start > at) out.push({ kind: 'text', text: text.slice(at, start) })
    if (match[1] !== undefined) out.push({ kind: 'code', text: match[1] })
    else {
      const href = safeHref(match[3]!)
      out.push(href ? { kind: 'link', text: match[2]!, href } : { kind: 'text', text: match[0] })
    }
    at = start + match[0].length
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) })
  return out
}

export const paragraphs = (body: string): string[] =>
  body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)

/** One paragraph's inline content as Lit parts (text stays a string, so it renders as a text node, never markup). */
export function inline(text: string): Array<string | TemplateResult> {
  return inlineTokens(text).map((t) =>
    t.kind === 'code' ? html`<code>${t.text}</code>` : t.kind === 'link' ? html`<a href=${t.href}>${t.text}</a>` : t.text,
  )
}

/** A body as <p> elements. */
export function prose(body: string, className = 'prose'): TemplateResult[] {
  return paragraphs(body).map((p) => html`<p class=${className}>${inline(p)}</p>`)
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** One paragraph's inline content as escaped HTML. */
export function inlineHtml(text: string): string {
  return inlineTokens(text)
    .map((t) => (t.kind === 'code' ? `<code>${escapeHtml(t.text)}</code>` : t.kind === 'link' ? `<a href="${escapeHtml(t.href)}">${escapeHtml(t.text)}</a>` : escapeHtml(t.text)))
    .join('')
}

/** One paragraph's inline content as markdown (for llms.txt): the source form, unchanged. */
export const inlineMarkdown = (text: string): string => text
