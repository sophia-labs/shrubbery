/**
 * document-text.ts: a stored document as lines of text, for comparing two
 * versions of it. One line per paragraph, heading, list item, table row or line
 * of code. Both sides of a comparison must come through here: the engine's own
 * text and the editor's differ over an unchanged document.
 *
 * It reads the XML the engine writes (`read_document` with `format: 'xml'`,
 * `tiptapXml` of a version). Anything it does not know still shows, by name, so
 * a change to it is never reported as no change.
 */

interface Attributes { readonly [name: string]: string }

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const ENTITIES: Attributes = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? whole
    const code = Number.parseInt(hex ?? decimal, hex ? 16 : 10)
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

function attributesOf(source: string): Attributes {
  return Object.fromEntries([...source.matchAll(ATTRIBUTE)].map(([, name, double, single]) => [name, decode(double ?? single ?? '')]))
}

/** Blocks whose content is one run of text. */
const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'codeBlock'])
const MARKS: Attributes = { bold: '**', strong: '**', italic: '*', em: '*', code: '`', strike: '~~' }

/** What stands in a line for a thing that has no text of its own. */
function atom(name: string, attributes: Attributes): string {
  if (name === 'hardBreak') return '\n'
  if (name === 'horizontalRule') return '---'
  if (name === 'tagChip') return `#${attributes.name ?? ''}`
  if (name === 'wikilink') return `[[${attributes.label || attributes.targetDocId || ''}]]`
  const said = ['label', 'title', 'alt', 'name', 'latex', 'text', 'src', 'id'].map((key) => attributes[key]).find(Boolean)
  return `[${said ? `${name}: ${said}` : name}]`
}

function itemMarker({ listType, checked }: Attributes): string {
  if (listType === 'ordered') return '1. '
  if (listType === 'task' || checked !== undefined) return checked === 'true' ? '- [x] ' : '- [ ] '
  return '- '
}

export function documentTextFromXml(xml: string): string {
  const lines: string[] = []
  const open: { readonly name: string; readonly attributes: Attributes; hasContent: boolean }[] = []
  let text = ''
  let inTextBlock = 0
  /** The marker of the list item being read, until its first line takes it. */
  let marker = ''
  let row: string[] | null = null

  const indent = (): string => {
    const item = open.filter(({ name }) => name === 'listItem' || name === 'taskItem').at(-1)
    return '  '.repeat(Number(item?.attributes.indent) || 0)
  }
  const emit = (content: string): void => {
    if (row) {
      const cell = row.length - 1
      if (cell >= 0) row[cell] = [row[cell], content.replace(/\n/g, ' ')].filter(Boolean).join(' ')
      return
    }
    const quote = '> '.repeat(open.filter(({ name }) => name === 'blockquote').length)
    for (const line of content.split('\n')) {
      lines.push(indent() + quote + marker + line)
      marker = marker && ' '.repeat(marker.length)
    }
  }
  const close = ({ name, attributes, hasContent }: (typeof open)[number]): void => {
    if (TEXT_BLOCKS.has(name)) {
      inTextBlock -= 1
      if (name === 'codeBlock') emit(`\`\`\`${attributes.language ?? ''}\n${text}\n\`\`\``)
      else emit(name === 'heading' ? `${'#'.repeat(Number(attributes.level) || 1)} ${text}` : text)
      text = ''
    } else if (name in MARKS) text += MARKS[name]
    else if (name === 'link') text += `](${attributes.href ?? ''})`
    else if (name === 'listItem' || name === 'taskItem') marker = ''
    else if (name === 'tableRow') {
      const cells = row ?? []
      row = null
      emit(`| ${cells.join(' | ')} |`)
    } else if (!hasContent && name !== 'tableCell' && name !== 'tableHeader') {
      if (inTextBlock > 0) text += atom(name, attributes)
      else emit(atom(name, attributes))
    }
  }

  for (const [, closing, name, attributes, selfClosing, characters] of xml.matchAll(TOKEN)) {
    if (characters !== undefined) {
      if (inTextBlock === 0 && !characters.trim()) continue
      if (open.length > 0) open[open.length - 1].hasContent = true
      if (inTextBlock > 0) text += decode(characters)
      else emit(decode(characters).trim())
      continue
    }
    if (name === undefined) continue
    if (closing) {
      const element = open.at(-1)
      if (element?.name !== name) continue
      close(element)
      open.pop()
      continue
    }
    if (open.length > 0) open[open.length - 1].hasContent = true
    const element = { name, attributes: attributesOf(attributes ?? ''), hasContent: false }
    open.push(element)
    if (TEXT_BLOCKS.has(name)) inTextBlock += 1
    else if (name in MARKS) text += MARKS[name]
    else if (name === 'link') text += '['
    else if (name === 'listItem' || name === 'taskItem') marker = itemMarker(element.attributes)
    else if (name === 'tableRow') row = []
    else if (name === 'tableCell' || name === 'tableHeader') row?.push('')
    if (selfClosing) {
      close(element)
      open.pop()
    }
  }
  return lines.join('\n')
}
