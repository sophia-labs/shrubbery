import { beforeEach, describe, expect, it } from 'vitest'
import '../mn-zotero-source-workbench.js'
import type {
  MnZoteroSourceAnnotation,
  MnZoteroSourceIncomingWire,
  MnZoteroSourceItem,
  MnZoteroSourceOpenDocumentDetail,
  MnZoteroSourceOpenTagDetail,
  MnZoteroSourceOpenZoteroDetail,
  MnZoteroSourcePromoteAnnotationDetail,
  MnZoteroSourceWorkbench,
} from '../mn-zotero-source-workbench.js'

const item: MnZoteroSourceItem = {
  key: 'A1',
  title: 'Situated Cognition',
  creatorSummary: 'Brown et al.',
  year: '1989',
  itemType: 'journalArticle',
  abstractNote: 'Learning and cognition are fundamentally situated.',
  tags: ['Cognition', 'Practice', 'cognition'],
}

const annotations: readonly MnZoteroSourceAnnotation[] = [
  {
    key: 'ann-1',
    kind: 'highlight',
    text: 'Knowledge is situated.',
    comment: 'Core claim.',
    color: '#facc15',
    page: '42',
  },
]

const incomingWires: readonly MnZoteroSourceIncomingWire[] = [
  {
    id: 'wire-1',
    predicateLabel: 'quotes from',
    otherDocumentId: 'doc-reading',
    otherTitle: 'Reading Notes',
    otherSnippet: 'This note grounds a learning claim.',
  },
]

function sr(el: HTMLElement): ShadowRoot {
  return el.shadowRoot!
}

async function mount(setup?: (el: MnZoteroSourceWorkbench) => void): Promise<MnZoteroSourceWorkbench> {
  const el = document.createElement('mn-zotero-source-workbench') as MnZoteroSourceWorkbench
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

describe('mn-zotero-source-workbench', () => {
  beforeEach(() => {
    document.body.replaceChildren()
  })

  it('registers and renders controlled source, annotation, wire, and rail data', async () => {
    const el = await mount(panel => {
      panel.artifactId = 'zot-A1'
      panel.graphId = 'graph-a'
      panel.item = item
      panel.annotations = annotations
      panel.incomingWires = incomingWires
    })

    expect(customElements.get('mn-zotero-source-workbench')).toBeDefined()
    expect(sr(el).querySelector('[data-zotero-source-workbench]')).not.toBeNull()
    expect(sr(el).querySelector('h1')?.textContent).toBe('Situated Cognition')
    expect(sr(el).querySelector('.byline')?.textContent?.trim()).toBe('Brown et al. · 1989 · Journal article')
    expect(sr(el).querySelector<HTMLAnchorElement>('[data-zotero-open]')?.href).toBe('zotero://select/library/items/A1')
    expect(sr(el).querySelector('[data-zotero-annotation] .quote')?.textContent).toBe('Knowledge is situated.')
    expect(sr(el).querySelector('[data-zotero-annotation] .note')?.textContent).toBe('Core claim.')
    expect(sr(el).querySelector('[data-zotero-incoming] .snip')?.textContent).toBe('This note grounds a learning claim.')
    expect(Array.from(sr(el).querySelectorAll('[data-zotero-tag]')).map(tag => tag.textContent?.trim())).toEqual([
      '#Cognition',
      '#Practice',
    ])
    expect(sr(el).querySelector('.abstract')?.textContent).toBe('Learning and cognition are fundamentally situated.')
    expect(Array.from(sr(el).querySelectorAll('h1, h2')).map(heading => heading.textContent)).toEqual([
      'Situated Cognition', 'From your reading · 1', 'In your graph', 'Abstract', 'Tags',
    ])
  })

  it('emits open, reload, tag, document, and promotion intents without owning side effects', async () => {
    const el = await mount(panel => {
      panel.artifactId = 'zot-A1'
      panel.graphId = 'graph-a'
      panel.item = item
      panel.annotations = annotations
      panel.incomingWires = incomingWires
    })
    const openedZotero: MnZoteroSourceOpenZoteroDetail[] = []
    const reloads: unknown[] = []
    const tags: MnZoteroSourceOpenTagDetail[] = []
    const documents: MnZoteroSourceOpenDocumentDetail[] = []
    const promotions: MnZoteroSourcePromoteAnnotationDetail[] = []
    el.addEventListener('mn-zotero-source-open-zotero', event => {
      openedZotero.push((event as CustomEvent<MnZoteroSourceOpenZoteroDetail>).detail)
    })
    el.addEventListener('mn-zotero-source-reload', event => {
      reloads.push((event as CustomEvent).detail)
    })
    el.addEventListener('mn-zotero-source-open-tag', event => {
      tags.push((event as CustomEvent<MnZoteroSourceOpenTagDetail>).detail)
    })
    el.addEventListener('mn-zotero-source-open-document', event => {
      documents.push((event as CustomEvent<MnZoteroSourceOpenDocumentDetail>).detail)
    })
    el.addEventListener('mn-zotero-source-promote-annotation', event => {
      promotions.push((event as CustomEvent<MnZoteroSourcePromoteAnnotationDetail>).detail)
    })

    sr(el).querySelector<HTMLAnchorElement>('[data-zotero-open]')!.click()
    sr(el).querySelectorAll<HTMLButtonElement>('[data-zotero-reload]')[0]!.click()
    sr(el).querySelector<HTMLButtonElement>('[data-zotero-tag-name="Cognition"]')!.click()
    sr(el).querySelector<HTMLButtonElement>('[data-zotero-incoming]')!.click()
    sr(el).querySelector<HTMLButtonElement>('[data-zotero-promote]')!.click()

    expect(openedZotero).toEqual([
      { artifactId: 'zot-A1', zoteroKey: 'A1', graphId: 'graph-a', url: 'zotero://select/library/items/A1' },
    ])
    expect(reloads).toEqual([{ artifactId: 'zot-A1', zoteroKey: 'A1', graphId: 'graph-a' }])
    expect(tags).toEqual([
      { artifactId: 'zot-A1', zoteroKey: 'A1', graphId: 'graph-a', tag: 'Cognition', normalizedTag: 'cognition' },
    ])
    expect(documents).toEqual([
      { artifactId: 'zot-A1', zoteroKey: 'A1', graphId: 'graph-a', documentId: 'doc-reading', wire: incomingWires[0] },
    ])
    expect(promotions).toEqual([
      {
        artifactId: 'zot-A1',
        zoteroKey: 'A1',
        graphId: 'graph-a',
        annotation: annotations[0],
        annotationKey: 'ann-1',
        citation: 'Brown et al. (1989)',
      },
    ])
  })

  it('renders error, empty, and copied states from controlled props', async () => {
    const el = await mount(panel => {
      panel.artifactId = 'zot-A1'
      panel.item = { key: 'A1', label: 'Fallback Label', itemType: 'book' }
      panel.error = 'The engine did not answer.'
      panel.annotations = annotations
      panel.promotedAnnotationKeys = new Set(['ann-1'])
    })

    expect(sr(el).querySelector('h1')?.textContent).toBe('Fallback Label')
    expect(sr(el).querySelector('[data-zotero-error]')?.textContent).toBe('The engine did not answer.')
    expect(sr(el).querySelector('[data-zotero-promote]')).toBeNull()
    expect(sr(el).querySelector('.promoted')?.textContent).toContain("Copied to today's note")
    expect(sr(el).querySelector('section:nth-of-type(2) .empty')?.textContent).toContain('Nothing cites this source yet')
  })

  it('does not say there are no notes when nobody could look', async () => {
    const el = await mount(panel => {
      panel.artifactId = 'zot-A1'
      panel.loading = true
    })
    const reading = (): string | undefined => sr(el).querySelector('section .empty')?.textContent?.trim()
    expect([sr(el).querySelector('h1')?.textContent, reading()]).toEqual(['Resolving from Zotero...', 'Resolving from Zotero...'])
    el.loading = false
    el.notice = { title: 'Zotero is not open', description: 'It is read only while it is open.', action: { id: 'launch', label: 'Open Zotero' } }
    await el.updateComplete
    expect(reading()).toBe('Your notes and highlights show here when Zotero can be read.')
    const asked: unknown[] = []
    el.addEventListener('mn-zotero-source-notice-action', event => asked.push((event as CustomEvent).detail))
    sr(el).querySelector<HTMLButtonElement>('[data-zotero-notice-action]')!.click()
    expect(asked).toEqual([{ artifactId: 'zot-A1', zoteroKey: 'A1', graphId: null, id: 'launch' }])
    el.notice = null
    await el.updateComplete
    expect(reading()).toBe('No notes or highlights on this source in Zotero.')
  })

  it('shows what came from Zotero as text, and a passage with no words offers nothing to copy', async () => {
    const el = await mount(panel => {
      panel.artifactId = 'zot-A1'
      panel.item = { key: 'A1', title: '<img src=x onerror=alert(1)>', localPdfs: [{ key: 'B2', title: '<b>PDF</b>' }] }
      panel.annotations = [{ key: 'n1', kind: 'note', text: '<script>alert(1)</script>' }, { key: 'n2', kind: 'image', page: '3' }]
    })
    expect(sr(el).querySelector('h1')?.textContent).toBe('<img src=x onerror=alert(1)>')
    expect(sr(el).querySelectorAll('img, script, b')).toHaveLength(0)
    expect(sr(el).querySelectorAll('[data-zotero-promote]')).toHaveLength(1)
  })

  it('opens Zotero by the shell or by the link, and not at all where neither can', async () => {
    const el = await mount(panel => {
      panel.artifactId = 'zot-A1'
      panel.item = { ...item, localPdfs: [{ key: 'B2', title: 'Full text' }] }
      panel.opens = 'shell'
    })
    const press = (): boolean => {
      const event = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true })
      // Keep a real link from leaving the page.
      el.addEventListener('click', late => { prevented = late.defaultPrevented; late.preventDefault() }, { once: true })
      let prevented = false
      sr(el).querySelector<HTMLAnchorElement>('[data-zotero-pdf]')!.dispatchEvent(event)
      return prevented
    }
    expect(press()).toBe(true)
    el.opens = 'link'
    await el.updateComplete
    expect(press()).toBe(false)
    el.opens = 'none'
    await el.updateComplete
    expect(sr(el).querySelectorAll('[data-zotero-open], [data-zotero-pdf]')).toHaveLength(0)
  })
})
