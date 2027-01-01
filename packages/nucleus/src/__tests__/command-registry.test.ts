import { describe, expect, it, vi } from 'vitest'
import { CommandRegistryImpl } from '../command-registry.js'
import type { Command, CommandContext, Surface } from '../command-registry.js'
import type { SelectedObject } from '../selection.js'

function makeCtx(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    selection: null,
    graphId: null,
    documentId: null,
    rightPanelMode: 'none',
    posture: 'manuscript',
    ...overrides,
  }
}

function makeCommand(overrides: Partial<Command> & Pick<Command, 'id' | 'label'>): Command {
  return {
    category: 'Test',
    surfaces: ['palette'],
    run: vi.fn(),
    ...overrides,
  }
}

describe('CommandRegistryImpl', () => {
  it('registers commands and overwrites duplicate ids', () => {
    const registry = new CommandRegistryImpl()
    const first = makeCommand({ id: 'doc.create', label: 'New document' })
    const second = makeCommand({ id: 'doc.create', label: 'Create document' })

    registry.register(first)
    registry.register([second, makeCommand({ id: 'doc.open', label: 'Open document' })])

    expect(registry.get('doc.create')).toBe(second)
    expect(registry.get('doc.open')?.label).toBe('Open document')
    expect(registry.get('missing')).toBeUndefined()
    expect(registry.getAll().map((command) => command.id)).toEqual(['doc.create', 'doc.open'])
  })

  it('filters available commands by surface, when, and appliesTo', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      makeCommand({ id: 'always', label: 'Always', surfaces: ['palette', 'context'] }),
      makeCommand({
        id: 'needs-doc',
        label: 'Export document',
        surfaces: ['palette'],
        when: (ctx) => ctx.documentId !== null,
      }),
      makeCommand({
        id: 'needs-block',
        label: 'Create wire',
        surfaces: ['context'],
        appliesTo: (selection) => selection?.kind === 'block',
      }),
    ])

    expect(registry.available(makeCtx(), 'palette').map((command) => command.id)).toEqual(['always'])

    const blockSelection: SelectedObject = {
      kind: 'block',
      graphId: 'graph-1',
      documentId: 'doc-1',
      blockId: 'block-1',
    }
    expect(
      registry
        .available(makeCtx({ documentId: 'doc-1', selection: blockSelection }), 'context')
        .map((command) => command.id),
    ).toEqual(['always', 'needs-block'])
  })

  it('passes context to gates and run handlers', async () => {
    const registry = new CommandRegistryImpl()
    const when = vi.fn().mockReturnValue(true)
    const appliesTo = vi.fn().mockReturnValue(true)
    const run = vi.fn()
    const command = makeCommand({ id: 'panel.toggle.chat', label: 'Toggle chat', when, appliesTo, run })
    const selection: SelectedObject = { kind: 'graph', graphId: 'graph-1' }
    const ctx = makeCtx({ graphId: 'graph-1', selection, rightPanelMode: 'chat' })

    registry.register(command)
    await registry.exec(command.id, ctx)

    expect(when).toHaveBeenCalledWith(ctx)
    expect(appliesTo).toHaveBeenCalledWith(selection)
    expect(run).toHaveBeenCalledWith(ctx)
  })

  it('does not execute missing or unavailable commands', async () => {
    const registry = new CommandRegistryImpl()
    const run = vi.fn()
    registry.register(makeCommand({ id: 'needs-doc', label: 'Export document', when: (ctx) => !!ctx.documentId, run }))

    await registry.exec('missing', makeCtx())
    await registry.exec('needs-doc', makeCtx())

    expect(run).not.toHaveBeenCalled()
  })

  it('searches labels and keywords with Garden-compatible ranking', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      makeCommand({ id: 'keyword', label: 'Unrelated', keywords: ['document'] }),
      makeCommand({ id: 'contains', label: 'Export document' }),
      makeCommand({ id: 'starts', label: 'Document import' }),
      makeCommand({ id: 'hidden', label: 'Document hidden', when: () => false }),
    ])

    expect(registry.search('  DOCUMENT ', makeCtx()).map((command) => command.id)).toEqual([
      'starts',
      'contains',
      'keyword',
    ])
  })

  it('search delegates empty queries to available and keeps surface filters', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      makeCommand({ id: 'palette', label: 'New file', surfaces: ['palette'] }),
      makeCommand({ id: 'context', label: 'New node', surfaces: ['context'] }),
    ])

    expect(registry.search('', makeCtx(), 'context').map((command) => command.id)).toEqual(['context'])
    expect(registry.search('new', makeCtx(), 'palette').map((command) => command.id)).toEqual(['palette'])
  })

  it('projects available commands to menu entries grouped by category', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      makeCommand({ id: 'doc.new', label: 'New document', category: 'Document', shortcut: 'Mod+N' }),
      makeCommand({ id: 'doc.open', label: 'Open document', category: 'Document' }),
      makeCommand({ id: 'panel.chat', label: 'Chat', category: 'Panels', surfaces: ['toolbar'] }),
      makeCommand({ id: 'hidden', label: 'Hidden', category: 'Panels', when: () => false }),
    ])

    const entries = registry.toMenuEntries(makeCtx(), 'palette' as Surface)

    expect(entries).toMatchObject([
      { type: 'header', content: 'Document' },
      { id: 'doc.new', label: 'New document', shortcut: 'Mod+N' },
      { id: 'doc.open', label: 'Open document' },
    ])
    expect(entries.some((entry) => 'id' in entry && entry.id === 'panel.chat')).toBe(false)
    const item = entries.find((entry) => 'id' in entry && entry.id === 'doc.new')
    expect(item).toBeDefined()
    expect((item as unknown as Record<string, unknown>).category).toBeUndefined()
    expect((item as unknown as Record<string, unknown>).run).toBeUndefined()
    expect((item as unknown as Record<string, unknown>).surfaces).toBeUndefined()
  })

  it('inserts dividers between category groups', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      makeCommand({ id: 'doc.new', label: 'New document', category: 'Document' }),
      makeCommand({ id: 'view.chat', label: 'Chat', category: 'View' }),
    ])

    expect(registry.toMenuEntries(makeCtx())).toMatchObject([
      { type: 'header', content: 'Document' },
      { id: 'doc.new' },
      { type: 'divider' },
      { type: 'header', content: 'View' },
      { id: 'view.chat' },
    ])
  })

  it('keeps two leaves\' commands of one id apart, and shows only the active leaf\'s', async () => {
    const registry = new CommandRegistryImpl()
    const ran: string[] = []
    const command = (label: string, scope?: string) =>
      makeCommand({ id: 'history.restore', label, ...(scope ? { scope } : {}), run: () => void ran.push(label) })
    registry.register([command('shell'), command('left', 'leaf-1'), command('right', 'leaf-2')])
    registry.register(makeCommand({ id: 'only.left', label: 'Only left', scope: 'leaf-1' }))

    const labels = (leafId?: string | null) => registry.available(makeCtx({ leafId })).map(({ label }) => label)
    expect(labels()).toEqual(['shell'])
    expect(labels(null)).toEqual(['shell'])
    expect(labels('leaf-1')).toEqual(['left', 'Only left'])
    expect(labels('leaf-2')).toEqual(['right'])
    expect(labels('leaf-3')).toEqual(['shell'])
    expect(registry.search('only', makeCtx({ leafId: 'leaf-2' }))).toEqual([])

    await registry.exec('history.restore', makeCtx({ leafId: 'leaf-2' }))
    await registry.exec('history.restore', makeCtx())
    await registry.exec('only.left', makeCtx({ leafId: 'leaf-2' }))
    expect(ran).toEqual(['right', 'shell'])
  })

  it('a disposer removes only what its own call added', () => {
    const registry = new CommandRegistryImpl()
    const shared = makeCommand({ id: 'shared', label: 'Same object, registered twice' })
    const first = registry.register([shared, makeCommand({ id: 'mine', label: 'Mine' })])
    const second = registry.register(shared)
    registry.register(makeCommand({ id: 'shared', label: 'Scoped', scope: 'leaf-1' }))

    first()
    expect(registry.get('mine')).toBeUndefined()
    expect(registry.get('shared')).toBe(shared)
    second()
    second()
    expect(registry.get('shared')).toBeUndefined()
    expect(registry.get('shared', 'leaf-1')?.label).toBe('Scoped')
  })

  it('tells when commands come and go, once for each change', () => {
    const registry = new CommandRegistryImpl()
    let told = 0
    const stop = registry.subscribe(() => { told += 1 })
    const remove = registry.register([makeCommand({ id: 'a', label: 'A' }), makeCommand({ id: 'b', label: 'B' })])
    expect(told).toBe(1)
    remove()
    remove()
    expect(told).toBe(2)
    stop()
    registry.register(makeCommand({ id: 'c', label: 'C' }))
    expect(told).toBe(2)
  })
})
