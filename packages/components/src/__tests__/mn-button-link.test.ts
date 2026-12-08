/**
 * REAL component test — mn-button as a link (`href`). NO MOCKS: the real
 * custom element in happy-dom. A public page's calls to action are links; with
 * `href` the button renders an <a> that wears the same classes (so the same
 * variant, size and skin rules), and without it nothing changes.
 */
import { afterEach, describe, expect, it } from 'vitest'
import '../mn-button.js'
import { MnButton } from '../mn-button.js'

async function mount(setup: (el: MnButton) => void): Promise<MnButton> {
  const el = document.createElement('mn-button') as MnButton
  setup(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

const control = (el: MnButton) => el.shadowRoot!.querySelector('.control') as HTMLElement

afterEach(() => {
  document.body.innerHTML = ''
})

describe('mn-button — link mode', () => {
  it('without href it is still a <button> of the given type', async () => {
    const el = await mount((b) => { b.label = 'Save'; b.type = 'submit' })
    expect(control(el).tagName).toBe('BUTTON')
    expect(control(el).getAttribute('type')).toBe('submit')
    expect(el.shadowRoot!.querySelector('a')).toBeNull()
  })

  it('with href it renders an <a> with the same variant and size classes', async () => {
    const el = await mount((b) => { b.label = 'Download'; b.href = '/download'; b.variant = 'secondary'; b.size = 'lg'; b.icon = 'download' })
    const a = control(el)
    expect(a.tagName).toBe('A')
    expect(a.getAttribute('href')).toBe('/download')
    expect([...a.classList]).toEqual(expect.arrayContaining(['control', 'variant-secondary', 'size-lg']))
    expect(a.textContent?.trim()).toBe('Download')
    expect(a.querySelector('.button-icon svg')).not.toBeNull()
    expect(el.shadowRoot!.querySelector('button')).toBeNull()
  })

  it('an external _blank link gets rel="noopener noreferrer" unless rel is given', async () => {
    const a = control(await mount((b) => { b.href = 'https://example.org/'; b.target = '_blank' }))
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    const b2 = control(await mount((b) => { b.href = 'https://example.org/'; b.target = '_blank'; b.rel = 'me' }))
    expect(b2.getAttribute('rel')).toBe('me')
    const same = control(await mount((b) => { b.href = '/how-it-works' }))
    expect(same.hasAttribute('rel')).toBe(false)
    expect(same.hasAttribute('target')).toBe(false)
  })

  it('a disabled or loading link cannot be followed: no href, aria-disabled, role=link', async () => {
    for (const setup of [(b: MnButton) => { b.disabled = true }, (b: MnButton) => { b.loading = true }]) {
      const a = control(await mount((b) => { b.href = '/download'; setup(b) }))
      expect(a.tagName).toBe('A')
      expect(a.hasAttribute('href')).toBe(false)
      expect(a.getAttribute('aria-disabled')).toBe('true')
      expect(a.getAttribute('role')).toBe('link')
    }
  })

  it('styles are keyed on .control, so the <a> and the <button> wear one rule set', () => {
    const css = (MnButton.styles as unknown as { cssText: string }).cssText
    expect(css).toMatch(/\.control\s*\{/)
    expect(css).toMatch(/\.control\[aria-disabled='true'\]/)
    expect(css).not.toMatch(/(^|[\s)])button\s*\{/)
  })
})
