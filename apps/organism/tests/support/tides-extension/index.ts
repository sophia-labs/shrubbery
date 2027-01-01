/**
 * Tides: a small shell extension that registers one of each thing the door takes (src/cell/shell-extensions.ts).
 * scripts/shell-extensions-gardend-browser.mts compiles it into a real build. No other build has it.
 */
import { localeSource } from '@shrubbery/nucleus'
import { noFaceParams } from '@shrubbery/runtime/layout/types'
import type { ShellExtensionHost, ShellExtensionRouteContext, ShellFaceEngine } from '../../../src/cell/shell-extensions.js'

const say = (en: string, ja: string): string => localeSource.get() === 'ja' ? ja : en
const FACE = 'tides.reading'

function button(label: string, press: () => void): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = label
  element.addEventListener('click', press)
  return element
}

export function register(host: ShellExtensionHost): void {
  let readings = 0
  const changed = new Set<() => void>()

  host.addRoute({
    id: 'tides',
    get label() { return say('Tides', '潮汐') },
    icon: 'audio-lines',
    get description() { return say('What a document says, read aloud by the sea', '海が読むドキュメント') },
    stage: 'experimental',
    header(row) {
      const names = [say('Today', '今日'), say('This week', '今週')]
      row.append(...names.map((name, index) => {
        const tab = button(name, () => {
          for (const other of row.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === tab))
        })
        tab.setAttribute('aria-pressed', String(index === 0))
        return tab
      }))
      return () => { row.dataset.closed = '' }
    },
    mount(place: HTMLElement, context: ShellExtensionRouteContext) {
      place.append(button(say('Read the first document', '最初のドキュメントを読む'), () => {
        void context.shell?.navigation.open({
          target: { kind: 'document', graphId: context.graphId, documentId: 'first' }, view: { faceId: FACE },
        })
      }))
      return () => place.replaceChildren()
    },
  })

  host.addFace({
    registration: {
      faceId: FACE,
      persistence: 'persistent-relocatable',
      resourceAdapterId: 'tides.document',
      accepts: locator => locator.kind === 'document',
      paramsSchema: noFaceParams,
      constraints: () => ({ minWidth: 120, minHeight: 80, overflow: 'clip' }),
      mount({ target, descriptor, lease, host: leaf }) {
        leaf.setHeader({ title: say('Tides', '潮汐'), icon: 'audio-lines', status: '' })
        const text = document.createElement('pre')
        text.dataset.tides = ''
        text.style.cssText = 'margin:0;padding:var(--mn-space-4);white-space:pre-wrap;overflow:auto;height:100%;box-sizing:border-box;font:inherit'
        text.textContent = lease.value as string
        target.replaceChildren(text)
        return { focus: () => false, blur() {}, resize() {}, serialize: () => descriptor, dispose: () => text.remove() }
      },
    },
    adapters: (engine: () => ShellFaceEngine) => [{
      adapterId: 'tides.document',
      shape: 'durable',
      accepts: locator => locator.kind === 'document',
      resourceKey: locator => JSON.stringify(locator),
      async load(locator) {
        if (locator.kind !== 'document') throw new Error('tides.reading shows a document')
        const { graphId, documentId } = locator
        const read = await engine().mcp.toolsCall('read_document', { graphId, documentId, format: 'markdown' })
        readings++
        for (const listener of changed) listener()
        return JSON.stringify(read)
      },
      dispose() {},
    }],
    catalogue: {
      get title() { return say('Tides', '潮汐') },
      get about() { return say('What a document says.', 'ドキュメントの内容。') },
    },
  })

  host.addCommands([{
    id: 'tides.read',
    get label() { return say('Read with Tides', '潮汐で読む') },
    category: 'Go',
    icon: 'audio-lines',
    shortcut: 'Mod+Alt+J',
    keywords: ['tide'],
    surfaces: ['palette', 'shortcut'],
    when: context => context.documentId !== null,
    run({ graphId, documentId }, shell) {
      if (graphId && documentId) void shell.navigation.open({ target: { kind: 'document', graphId, documentId }, view: { faceId: FACE } })
    },
  }])

  host.addSettingsSection({
    id: 'tides.readings',
    get title() { return say('Tides', '潮汐') },
    icon: 'audio-lines',
    group: 'integrations',
    load: () => ({
      description: say('How often Tides has read.', '潮汐が読んだ回数。'),
      metrics: [{ id: 'readings', label: say('Readings', '回数'), value: String(readings) }],
      actions: [{ id: 'count', label: say('Count one more', 'ひとつ増やす') }],
    }),
    action() { readings++ },
    subscribe(listener) { changed.add(listener); return () => changed.delete(listener) },
    mount(place) { place.textContent = say('Drawn by Tides itself.', '潮汐が自分で描いたもの。') },
  })
}
