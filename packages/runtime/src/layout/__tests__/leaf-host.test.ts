import { describe, expect, it } from 'vitest'
import {
  CommandRegistryImpl,
  createContextChannels,
  createShellNavigation,
  type CommandContext,
  type NavigationRequest,
  type ShellServices,
} from '@shrubbery/nucleus'
import { createDetachedLeafHost, createLeafHosts, type LeafHosts, type ManagedLeafHost } from '../leaf-host.js'

const doc = (documentId: string) => ({ kind: 'document', graphId: 'g', documentId }) as const
const tag = (tagName: string) => ({ kind: 'tag', graphId: 'g', tagName }) as const

function page() {
  const opened: NavigationRequest[] = []
  const shell: ShellServices = {
    context: createContextChannels(),
    commands: new CommandRegistryImpl(),
    navigation: createShellNavigation({
      document: (request) => {
        opened.push(request)
        return { status: 'opened', leafId: null }
      },
    }),
  }
  const hosts = createLeafHosts({ shell })
  const active = () => shell.context.get('active-document')?.documentId ?? null
  const heard: (string | null)[] = []
  shell.context.subscribe('active-document', (value) => heard.push(value?.documentId ?? null))
  return { shell, hosts, opened, active, heard }
}

const open = (hosts: LeafHosts, leafId: string): ManagedLeafHost => hosts.hostFor(leafId, { viewStateChanged() {} })

describe('who owns a channel', () => {
  it('the first leaf to speak on a silent channel is heard, and a background one is remembered', () => {
    const { hosts, active, heard } = page()
    const left = open(hosts, 'left')
    const right = open(hosts, 'right')
    left.publish({ document: doc('a') })
    right.publish({ document: doc('b') })
    expect(active()).toBe('a')
    right.publish({ document: doc('b2') })
    left.publish({ document: doc('a2') })
    expect(active()).toBe('a2')
    right.activate()
    expect(active()).toBe('b2')
    expect(heard).toEqual(['a', 'a2', 'b2'])
  })

  it('activating a leaf that publishes no document leaves the active document alone', () => {
    const { shell, hosts, active } = page()
    const editor = open(hosts, 'editor')
    editor.activate()
    editor.publish({ document: doc('a') })
    const comments = open(hosts, 'comments')
    comments.activate()
    comments.publish({ selection: tag('marsh') })
    expect(active()).toBe('a')
    expect(shell.context.get('selection')).toEqual(tag('marsh'))
    expect(hosts.activeLeafId()).toBe('comments')
  })

  it('speaking first on one channel does not win another', () => {
    const { hosts, active } = page()
    open(hosts, 'editor').publish({ document: doc('a') })
    const other = open(hosts, 'other')
    other.publish({ document: doc('b') })
    other.publish({ selection: tag('marsh') })
    expect(active()).toBe('a')
  })

  it('closing the owner hands over to the next most recent publisher, then to nobody', () => {
    const { hosts, active } = page()
    const leaves = ['one', 'two', 'three'].map((id) => {
      const host = open(hosts, id)
      host.publish({ document: doc(id) })
      host.activate()
      return host
    })
    leaves[0].activate()
    for (const [closing, next] of [['one', 'three'], ['three', 'two'], ['two', null]] as const) {
      leaves[['one', 'two', 'three'].indexOf(closing)].dispose()
      hosts.close(closing)
      expect(active()).toBe(next)
    }
    expect(hosts.activeLeafId()).toBeNull()
  })

  it('null withdraws one key', () => {
    const { shell, hosts, active } = page()
    const host = open(hosts, 'one')
    host.publish({ document: doc('a'), selection: tag('marsh') })
    host.publish({ document: null })
    expect(active()).toBeNull()
    expect(shell.context.get('selection')).toEqual(tag('marsh'))
  })

  it('whoever writes the channel directly is one more publisher, activated by the write', () => {
    const { shell, hosts, active } = page()
    const leaf = open(hosts, 'leaf')
    leaf.publish({ document: doc('leaf') })
    shell.context.set('active-document', doc('shell'))
    leaf.publish({ document: doc('leaf-2') })
    expect(active()).toBe('shell')
    leaf.activate()
    expect(active()).toBe('leaf-2')
    leaf.dispose()
    hosts.close('leaf')
    expect(active()).toBe('shell')
  })

  it('a remounted owner stays the owner, and the channel does not flicker in between', () => {
    const { hosts, active, heard } = page()
    open(hosts, 'other').publish({ document: doc('other') })
    const first = open(hosts, 'editor')
    first.activate()
    first.publish({ document: doc('a') })
    first.dispose()
    open(hosts, 'editor').publish({ document: doc('b') })
    hosts.settle('editor')
    expect(active()).toBe('b')
    expect(heard).toEqual(['other', 'a', 'b'])
    expect(hosts.activeLeafId()).toBe('editor')
  })

  it('what a remounted leaf no longer publishes is forgotten once its mount has settled', () => {
    const { hosts, active } = page()
    const first = open(hosts, 'one')
    first.publish({ document: doc('a') })
    first.dispose()
    open(hosts, 'one')
    expect(active()).toBe('a')
    hosts.settle('one')
    expect(active()).toBeNull()
  })
})

describe('a leaf and its page', () => {
  it('its commands and header are its own, and go with it', () => {
    const { shell, hosts } = page()
    const context = (leafId: string | null): CommandContext =>
      ({ selection: null, graphId: null, documentId: null, rightPanelMode: 'none', posture: 'comfortable', leafId })
    const told: string[] = []
    hosts.subscribeHeaders((leafId) => told.push(leafId))
    const host = open(hosts, 'one')
    host.registerCommands([{ id: 'save', label: 'Save', category: 'History', surfaces: ['palette'], run() {} }])
    expect(shell.commands.available(context('one')).map(({ id, scope }) => [id, scope])).toEqual([['save', 'one']])
    expect(shell.commands.available(context(null))).toEqual([])

    host.setHeader({ status: '3 versions' })
    expect(hosts.header('one')).toBeNull()
    host.setHeader({ title: 'History' })
    host.setHeader({ title: 'History' })
    expect(hosts.header('one')).toEqual({ title: 'History', status: '3 versions' })
    expect(told).toEqual(['one', 'one'])

    host.dispose()
    expect(shell.commands.getAll()).toEqual([])
    expect(hosts.header('one')).toBeNull()
  })

  it('asks the page\'s dialogs, and drops an answer that comes after it has gone', async () => {
    const { shell } = page()
    const answers: ((value: boolean) => void)[] = []
    const hosts = createLeafHosts({
      shell,
      ui: () => ({ confirm: () => new Promise<boolean>((resolve) => answers.push(resolve)), prompt: async () => 'typed' }),
    })
    const host = open(hosts, 'one')
    const kept = host.confirm({ message: 'Sure?' })
    answers[0](true)
    expect(await kept).toBe(true)
    expect(await host.prompt({})).toBe('typed')
    const late = host.confirm({ message: 'Sure?' })
    host.dispose()
    answers[1](true)
    expect(await late).toBe(false)
  })

  it('a disposed host refuses everything', async () => {
    const { shell, hosts, opened, active } = page()
    const host = open(hosts, 'one')
    const heard: unknown[] = []
    host.context.subscribe('active-document', (value) => heard.push(value))
    host.dispose()
    hosts.close('one')
    host.publish({ document: doc('a') })
    host.activate()
    host.setHeader({ title: 'Ghost' })
    host.registerCommands([{ id: 'ghost', label: 'Ghost', category: 'x', surfaces: ['palette'], run() {} }])
    shell.context.set('active-document', doc('shell'))
    expect(heard).toEqual([])
    expect(active()).toBe('shell')
    expect(hosts.header('one')).toBeNull()
    expect(hosts.activeLeafId()).toBeNull()
    expect(shell.commands.getAll()).toEqual([])
    expect(await host.navigation.open({ target: doc('a') })).toEqual({ status: 'refused', reason: 'not-connected' })
    expect(opened).toEqual([])
    expect(await host.confirm({ message: 'Sure?' })).toBe(false)
    expect(await host.prompt({})).toBeNull()
    expect(await host.pick({ kind: 'document', title: 'Pick' })).toBeNull()
  })

  it('a detached host refuses, and keeps the header and commands it is given', async () => {
    const host = createDetachedLeafHost('alone')
    const off = host.registerCommands([{ id: 'save', label: 'Save', category: 'x', surfaces: ['palette'], run() {} }])
    host.setHeader({ title: 'History' })
    host.setHeader({ status: 'none' })
    expect(host.header).toEqual({ title: 'History', status: 'none' })
    expect(host.commands.map(({ id }) => id)).toEqual(['save'])
    off()
    expect(host.commands).toEqual([])
    expect(host.context.get('active-document')).toBeNull()
    expect(await host.navigation.open({ target: doc('a') })).toEqual({ status: 'refused', reason: 'not-connected' })
    expect(await host.confirm({ message: 'Sure?' })).toBe(false)
  })
})
