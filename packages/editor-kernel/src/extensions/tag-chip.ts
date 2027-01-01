/**
 * TipTap inline atom for a tag chip.
 *
 * Garden renders this through a Lit node view. Shrubbery keeps the kernel pure:
 * no Lit import, no store, no navigation. The node renders a plain inline atom
 * and surfaces clicks through an optional host callback.
 */
import { Node, mergeAttributes } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'

export interface TagChipAttrs {
  name: string
  date?: string | null
}

export type TagChipClickHandler = (attrs: TagChipAttrs) => void

/** The names whose number of carrying blocks changed, by any edit: chip, block, paste, undo or remote. */
export type BlockTagsChangedHandler = (names: readonly string[]) => void

export interface TagChipOptions {
  HTMLAttributes: Record<string, unknown>
  onTagClick?: TagChipClickHandler
  onBlockTagsChanged?: BlockTagsChangedHandler
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tagChip: {
      insertTagChip: (attrs: TagChipAttrs) => ReturnType
    }
  }
}

/** Read existing data-tags JSON-array from block attrs. */
export function parseBlockTags(rawAttr: unknown): string[] {
  if (typeof rawAttr !== 'string') return []
  try {
    const parsed = JSON.parse(rawAttr)
    if (Array.isArray(parsed)) {
      return parsed.filter((tag): tag is string => typeof tag === 'string' && tag.length > 0)
    }
  } catch {
    // fall through
  }
  return []
}

/** Read existing data-tag-expirations JSON-object from block attrs. */
export function parseBlockExpirations(rawAttr: unknown): Record<string, string> {
  if (typeof rawAttr !== 'string') return {}
  try {
    const parsed = JSON.parse(rawAttr)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {}
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string') out[key.toLowerCase()] = value
      }
      return out
    }
  } catch {
    // fall through
  }
  return {}
}

function normalizeTagName(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/^#/, '').toLowerCase() : ''
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function pushUnique(values: string[], value: string): void {
  if (value && !values.includes(value)) values.push(value)
}

/**
 * Walk a block node's content, collecting (name, date) pairs from tagChip atoms.
 * Multiple chips with the same name and different dates: the last date wins.
 */
export function collectChipsFromBlock(blockNode: ProseMirrorNode): {
  tags: string[]
  expirations: Record<string, string>
} {
  const tags: string[] = []
  const expirations: Record<string, string> = {}
  blockNode.descendants((child) => {
    if (child.type.name !== 'tagChip') return
    const name = normalizeTagName(child.attrs.name)
    const date = normalizeDate(child.attrs.date)
    if (!name) return
    pushUnique(tags, name)
    if (date) expirations[name] = date
  })
  return { tags, expirations }
}

const tagChipSyncKey = new PluginKey('tagChipSync')

function blockIdentity(node: ProseMirrorNode, index: number): string {
  const id = node.attrs['data-block-id']
  return typeof id === 'string' && id.length > 0 ? `id:${id}` : `index:${index}`
}

/**
 * The blocks that carry a chip's `data-tags`: the outermost node on each branch whose schema has the attribute.
 * A list item or quote owns the chips inside it; a table has no such attribute, so the paragraph in its cell does.
 */
function forEachTagOwner(
  doc: ProseMirrorNode,
  visit: (node: ProseMirrorNode, pos: number, identity: string) => void,
): void {
  let index = 0
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false
    if (!('data-tags' in node.attrs)) return true
    visit(node, pos, blockIdentity(node, index++))
    return false
  })
}

function oldChipNamesByBlock(state: EditorState): Map<string, Set<string>> {
  const byBlock = new Map<string, Set<string>>()
  forEachTagOwner(state.doc, (node, _pos, identity) => {
    byBlock.set(identity, new Set(collectChipsFromBlock(node).tags))
  })
  return byBlock
}

const tagCountsByDoc = new WeakMap<ProseMirrorNode, ReadonlyMap<string, number>>()

/** How many blocks carry each name, counting every `data-tags` the engine will index. */
function blockTagCounts(doc: ProseMirrorNode): ReadonlyMap<string, number> {
  const held = tagCountsByDoc.get(doc)
  if (held) return held
  const counts = new Map<string, number>()
  doc.descendants((node) => {
    for (const name of new Set(parseBlockTags(node.attrs['data-tags']))) {
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return node.isBlock && !node.isTextblock
  })
  tagCountsByDoc.set(doc, counts)
  return counts
}

function changedTagNames(before: ProseMirrorNode, after: ProseMirrorNode): string[] {
  const was = blockTagCounts(before)
  const is = blockTagCounts(after)
  return [...new Set([...was.keys(), ...is.keys()])].filter((name) => was.get(name) !== is.get(name))
}

export const TagChip = Node.create<TagChipOptions>({
  name: 'tagChip',

  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return {
      HTMLAttributes: {},
      onTagClick: undefined,
      onBlockTagsChanged: undefined,
    }
  },

  addAttributes() {
    return {
      name: {
        default: '',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('name') ?? element.getAttribute('data-name') ?? '',
        renderHTML: (attrs: TagChipAttrs) => {
          const name = normalizeTagName(attrs.name)
          return name ? { 'data-name': name } : {}
        },
      },
      date: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('date') ?? element.getAttribute('data-date') ?? null,
        renderHTML: (attrs: TagChipAttrs) => {
          const date = normalizeDate(attrs.date)
          return date ? { 'data-date': date } : {}
        },
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-tag-chip]' }, { tag: 'mn-tag-chip' }]
  },

  renderHTML({ HTMLAttributes }) {
    const name = normalizeTagName(HTMLAttributes['data-name'] ?? HTMLAttributes.name)
    const date = normalizeDate(HTMLAttributes['data-date'] ?? HTMLAttributes.date)
    const label = date ? `#${name}:${date}` : `#${name}`
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'tag-chip',
        'data-tag-chip': '',
        role: 'button',
        tabindex: '0',
      }),
      label,
    ]
  },

  addCommands() {
    return {
      insertTagChip:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              name: normalizeTagName(attrs.name),
              date: normalizeDate(attrs.date),
            },
          }),
    }
  },

  addProseMirrorPlugins() {
    const extension = this
    return [
      new Plugin({
        key: tagChipSyncKey,

        // Once per state update, after every appendTransaction, so the attributes are as they will be sent.
        view: () => ({
          update(view, previous) {
            const changed = extension.options.onBlockTagsChanged
            if (!changed || previous.doc === view.state.doc) return
            // A blank document filling up is its content arriving (a room's first sync), not an edit of its tags.
            if (previous.doc.content.size <= 2) return
            const names = changedTagNames(previous.doc, view.state.doc)
            if (names.length > 0) changed(names)
          },
        }),

        props: {
          handleDOMEvents: {
            click: (view, event) => {
              const target = (event.target as HTMLElement | null)?.closest?.(
                '[data-tag-chip]',
              ) as HTMLElement | null
              if (!target || !view.dom.contains(target)) return false
              const name = normalizeTagName(target.getAttribute('data-name'))
              if (!name) return false
              event.preventDefault()
              event.stopPropagation()
              extension.options.onTagClick?.({
                name,
                date: normalizeDate(target.getAttribute('data-date')),
              })
              return true
            },
          },
        },

        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((transaction) => transaction.docChanged)) return null

          const previousChipNames = oldChipNamesByBlock(oldState)
          let tr = newState.tr
          let modified = false

          forEachTagOwner(newState.doc, (node, pos, identity) => {
            const { tags, expirations } = collectChipsFromBlock(node)
            const chipNames = new Set(tags)
            const existingTags = parseBlockTags(node.attrs['data-tags'])
            const existingExp = parseBlockExpirations(node.attrs['data-tag-expirations'])
            const oldChipNames = previousChipNames.get(identity) ?? new Set()

            const finalTags: string[] = []
            const finalExp: Record<string, string> = {}

            for (const tag of tags) {
              pushUnique(finalTags, tag)
              if (expirations[tag]) finalExp[tag] = expirations[tag]
            }

            for (const tag of existingTags) {
              if (chipNames.has(tag)) continue
              if (oldChipNames.has(tag)) continue
              pushUnique(finalTags, tag)
              if (existingExp[tag]) finalExp[tag] = existingExp[tag]
            }

            const finalTagsJson = finalTags.length > 0 ? JSON.stringify(finalTags) : null
            const finalExpJson =
              Object.keys(finalExp).length > 0 ? JSON.stringify(finalExp) : null

            if (
              (node.attrs['data-tags'] || null) === finalTagsJson &&
              (node.attrs['data-tag-expirations'] || null) === finalExpJson
            ) {
              return
            }

            tr = tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              'data-tags': finalTagsJson,
              'data-tag-expirations': finalExpJson,
            })
            modified = true
          })

          return modified ? tr : null
        },
      }),
    ]
  },
})

export const tagChipStyles = `
  .tag-chip {
    display: inline-flex;
    align-items: center;
    border-radius: var(--mn-flat-control-radius, 999px);
    padding: 0 0.35em;
    background: var(--mn-color-surface-accent);
    color: var(--mn-color-text-accent);
    font-size: 0.9em;
    line-height: 1.5;
    cursor: pointer;
    white-space: nowrap;
  }

  .tag-chip.ProseMirror-selectednode {
    outline: 2px solid var(--mn-color-border-accent);
    outline-offset: 1px;
  }
`

export default TagChip
