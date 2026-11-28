/**
 * REAL component test — mn-code-block. NO MOCKS: the real custom element in
 * happy-dom; the copy path goes through happy-dom's own Clipboard (a real
 * implementation of the API), and the refused path through a page where the
 * clipboard is genuinely absent.
 */
import { afterEach, describe, expect, it } from 'vitest'
import '../mn-code-block.js'
import { codeLines, type MnCodeBlock, type MnCodeCopyDetail } from '../mn-code-block.js'

async function mount(setup: (el: MnCodeBlock) => void, skin?: string): Promise<MnCodeBlock> {
  const host = document.createElement('div')
  if (skin) host.setAttribute('data-skin', skin)
  document.body.appendChild(host)
  const el = document.createElement('mn-code-block') as MnCodeBlock
  setup(el)
  host.appendChild(el)
  await el.updateComplete
  return el
}

const sr = (el: MnCodeBlock) => el.shadowRoot!
const SHELL = 'docker load -i nidra-gardend-20261103.tar\n# then the source\ntar -xzf nidra-local-20261103.tar.gz \\\n  -C nidra\ncurl -s http://127.0.0.1:3001/api/health\n'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('codeLines', () => {
  it('marks command lines; comments, blanks and continuations get no prompt', () => {
    expect(codeLines(SHELL)).toEqual([
      { text: 'docker load -i nidra-gardend-20261103.tar', command: true },
      { text: '# then the source', command: false },
      { text: 'tar -xzf nidra-local-20261103.tar.gz \\', command: true },
      { text: '  -C nidra', command: false },
      { text: 'curl -s http://127.0.0.1:3001/api/health', command: true },
    ])
  })
})

describe('mn-code-block — real custom element', () => {
  it('shows the label, the language tag and the code exactly', async () => {
    const el = await mount((c) => { c.label = 'Start it'; c.language = 'sh'; c.code = 'echo hi' })
    expect(sr(el).querySelector('.label')?.textContent).toBe('Start it')
    expect(sr(el).querySelector('.language')?.textContent).toBe('sh')
    expect(sr(el).querySelector('code')?.textContent).toBe('echo hi')
    expect(sr(el).querySelector('pre')?.getAttribute('tabindex')).toBe('0')
  })

  it('with prompt, draws a prompt before each command line, and the text stays the code', async () => {
    const el = await mount((c) => { c.code = SHELL; c.prompt = true })
    const lines = [...sr(el).querySelectorAll('.line')]
    expect(lines.map((l) => l.classList.contains('command'))).toEqual([true, false, true, false, true])
    expect(lines[1]!.classList.contains('comment')).toBe(true)
    // The prompt is CSS (::before, user-select none), so the DOM text is the code itself.
    expect(sr(el).querySelector('code')?.textContent).toBe(SHELL)
    const css = (customElements.get('mn-code-block') as unknown as { styles: { cssText: string } }).styles.cssText.replace(/\s+/g, ' ')
    expect(css).toContain(".line.command::before { content: '$ ';")
    expect(css).toContain('user-select: none')
  })

  it('copies the code through the Clipboard API, announces it and emits mn-code-copy', async () => {
    const el = await mount((c) => { c.label = 'Start it'; c.code = SHELL; c.prompt = true })
    let detail: MnCodeCopyDetail | null = null
    el.addEventListener('mn-code-copy', (e) => { detail = (e as CustomEvent<MnCodeCopyDetail>).detail })
    const copied = await el.copy()
    await el.updateComplete
    expect(copied).toBe(true)
    expect(await navigator.clipboard.readText()).toBe(SHELL)
    expect(detail).toEqual({ code: SHELL, copied: true })
    expect(sr(el).querySelector('.copy')?.getAttribute('data-state')).toBe('copied')
    expect(sr(el).querySelector('[role="status"]')?.textContent).toBe('Copied')
  })

  it('when the clipboard is refused, selects the code for the reader and says so', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard') ?? Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    try {
      const el = await mount((c) => { c.code = 'echo hi' })
      const copied = await el.copy()
      await el.updateComplete
      expect(copied).toBe(false)
      expect(sr(el).querySelector('.copy')?.getAttribute('data-state')).toBe('selected')
      expect(sr(el).querySelector('[role="status"]')?.textContent).toMatch(/Ctrl\+C/)
    } finally {
      delete (navigator as unknown as Record<string, unknown>).clipboard
      if (descriptor && !Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard')) Object.defineProperty(navigator, 'clipboard', descriptor)
    }
  })

  it('never widens its host: a long line scrolls inside the block (contain: inline-size)', () => {
    const css = (customElements.get('mn-code-block') as unknown as { styles: { cssText: string } }).styles.cssText.replace(/\s+/g, ' ')
    expect(css).toMatch(/:host \{[^}]*contain: inline-size;/)
    expect(css).toMatch(/pre \{[^}]*overflow-x: auto;/)
  })

  it('is skin-aware: mirrors the ambient skin onto its host', async () => {
    const el = await mount((c) => { c.code = 'x' }, 'nidra')
    expect(el.getAttribute('data-skin')).toBe('nidra')
  })
})
