/**
 * CommandRegistry: one addressable namespace for shell/editor capabilities.
 *
 * Pure module: no component imports. Surfaces such as context menus, palettes,
 * keyboard shortcuts, chrome rails, and inspectors query the same registry.
 */

import type { Disposer } from './context-channels.js'
import type { MenuEntry, MenuItemEntry, MenuSelectModifiers } from './menu-model.js'
import type { SelectedObject } from './selection.js'
import type { PanelId } from './workspace/types.js'

export type Surface = 'palette' | 'context' | 'toolbar' | 'rail' | 'inspector' | 'shortcut'

export type CommandRightPanelMode = PanelId | 'none'

export type Posture = 'manuscript' | 'comfortable' | 'application'

export interface CommandContext {
  /** Inspected object on the current tab or surface, if any. */
  readonly selection: SelectedObject | null
  readonly graphId: string | null
  readonly documentId: string | null
  readonly rightPanelMode: CommandRightPanelMode
  readonly posture: Posture
  /** The active leaf, whose own commands are offered beside the shell's. */
  readonly leafId?: string | null
  readonly modifiers?: MenuSelectModifiers
  readonly [key: string]: unknown
}

export interface Command extends MenuItemEntry {
  readonly category: string
  readonly keywords?: readonly string[]
  readonly when?: (ctx: CommandContext) => boolean
  readonly appliesTo?: (selection: SelectedObject | null) => boolean
  readonly surfaces: readonly Surface[]
  /** The leaf this command belongs to. Absent: the shell. */
  readonly scope?: string
  readonly run: (ctx: CommandContext) => void | Promise<void>
}

export interface CommandRegistry {
  /** Replaces a command with the same id and scope. The disposer removes only what this call added. */
  register(command: Command): Disposer
  register(commands: readonly Command[]): Disposer
  /** The shell's command, or with a `scope` that leaf's own. */
  get(id: string, scope?: string): Command | undefined
  /** Every scope's commands. `available` is the list to show someone. */
  getAll(): Command[]
  /** The shell's commands, and the active leaf's (`ctx.leafId`), which hide a shell command of the same id. */
  available(ctx: CommandContext, surface?: Surface): Command[]
  search(query: string, ctx: CommandContext, surface?: Surface): Command[]
  toMenuEntries(ctx: CommandContext, surface?: Surface): MenuEntry[]
  exec(id: string, ctx: CommandContext): Promise<void>
  /** Called after commands are added or removed. What a command's `when` says can change without it. */
  subscribe(listener: () => void): Disposer
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

function isAvailable(command: Command, ctx: CommandContext): boolean {
  if (command.when && !command.when(ctx)) return false
  if (command.appliesTo && !command.appliesTo(ctx.selection)) return false
  return true
}

function entryKey(id: string, scope: string | undefined): string {
  return JSON.stringify([scope ?? null, id])
}

function isCommandList(value: Command | readonly Command[]): value is readonly Command[] {
  return Array.isArray(value)
}

export class CommandRegistryImpl implements CommandRegistry {
  /** By scope and id. An entry is its own object, so a disposer can tell its entry from a later one. */
  private readonly entries = new Map<string, { readonly command: Command }>()

  private readonly listeners = new Set<() => void>()

  subscribe(listener: () => void): Disposer {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener()
  }

  register(commandOrCommands: Command | readonly Command[]): Disposer {
    const added = (isCommandList(commandOrCommands) ? commandOrCommands : [commandOrCommands]).map((command) => {
      const key = entryKey(command.id, command.scope)
      const entry = { command }
      this.entries.set(key, entry)
      return [key, entry] as const
    })
    this.tell()
    return () => {
      const before = this.entries.size
      for (const [key, entry] of added) {
        if (this.entries.get(key) === entry) this.entries.delete(key)
      }
      if (this.entries.size !== before) this.tell()
    }
  }

  get(id: string, scope?: string): Command | undefined {
    return this.entries.get(entryKey(id, scope))?.command
  }

  getAll(): Command[] {
    return Array.from(this.entries.values(), ({ command }) => command)
  }

  available(ctx: CommandContext, surface?: Surface): Command[] {
    const results: Command[] = []
    const leafId = ctx.leafId ?? undefined
    for (const { command } of this.entries.values()) {
      if (command.scope !== undefined && command.scope !== leafId) continue
      if (command.scope === undefined && leafId !== undefined && this.get(command.id, leafId)) continue
      if (surface !== undefined && !command.surfaces.includes(surface)) continue
      if (!isAvailable(command, ctx)) continue
      results.push(command)
    }
    return results
  }

  search(query: string, ctx: CommandContext, surface?: Surface): Command[] {
    const normalizedQuery = normalize(query)
    if (!normalizedQuery) return this.available(ctx, surface)

    const scored: Array<{ readonly command: Command; readonly score: number }> = []
    for (const command of this.available(ctx, surface)) {
      const label = normalize(command.label)
      let score = 0
      if (label.startsWith(normalizedQuery)) {
        score = 3
      } else if (label.includes(normalizedQuery)) {
        score = 2
      } else if (command.keywords?.some((keyword) => normalize(keyword).includes(normalizedQuery))) {
        score = 1
      }
      if (score > 0) scored.push({ command, score })
    }

    scored.sort((left, right) => right.score - left.score)
    return scored.map(({ command }) => command)
  }

  toMenuEntries(ctx: CommandContext, surface?: Surface): MenuEntry[] {
    const entries: MenuEntry[] = []
    let lastCategory: string | undefined

    for (const command of this.available(ctx, surface)) {
      if (command.category !== lastCategory) {
        if (lastCategory !== undefined) entries.push({ type: 'divider' })
        entries.push({ type: 'header', content: command.category })
        lastCategory = command.category
      }
      const item: MenuItemEntry = {
        id: command.id,
        label: command.label,
        ...(command.icon !== undefined && { icon: command.icon }),
        ...(command.shortcut !== undefined && { shortcut: command.shortcut }),
        ...(command.checked !== undefined && { checked: command.checked }),
        ...(command.disabled !== undefined && { disabled: command.disabled }),
        ...(command.variant !== undefined && { variant: command.variant }),
        ...(command.submenu !== undefined && { submenu: command.submenu }),
      }
      entries.push(item)
    }

    return entries
  }

  async exec(id: string, ctx: CommandContext): Promise<void> {
    const command = (ctx.leafId ? this.get(id, ctx.leafId) : undefined) ?? this.get(id)
    if (!command) return
    if (!isAvailable(command, ctx)) return
    await command.run(ctx)
  }
}

export const registry: CommandRegistry = new CommandRegistryImpl()
