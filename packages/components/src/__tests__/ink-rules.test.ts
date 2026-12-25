/**
 * Sophia's flat manner over the stylesheets the components really ship. NO MOCKS: every registered element's own
 * `styles` are read. Three promises:
 *   1. the shared rules (ink-rules.ts) are keyed on the Sophia skin, so no other skin sees one;
 *   2. a flat role is always written with its old value as the fallback, so an unset role paints as before;
 *   3. tracked capitals, and shadows under what floats, are read from the flat roles.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { CSSResultGroup } from 'lit'
import { inkChosen, inkField, inkFocus, inkRows, inkScrim, inkText } from '../ink-rules.js'
import { MnAdvancedWireMenu } from '../mn-advanced-wire-menu.js'
import { MnCommentPopover } from '../mn-comment-popover.js'
import { MnCommentsPanel } from '../mn-comments-panel.js'
import { MnConfirmationDialog } from '../mn-confirmation-dialog.js'
import { MnContextMenu } from '../mn-context-menu.js'
import { MnDialog } from '../mn-dialog.js'
import { MnDocumentSwitcher } from '../mn-document-switcher.js'
import { MnDropdownButton } from '../mn-dropdown-button.js'
import '../mn-error-boundary.js'
import { MnExportDialog } from '../mn-export-dialog.js'
import { MnFolderPickerDialog } from '../mn-folder-picker-dialog.js'
import { MnGardenHome } from '../mn-garden-home.js'
import { MnGraphPanel } from '../mn-graph-panel.js'
import { MnInputDialog } from '../mn-input-dialog.js'
import { MnMonthPopover } from '../mn-month-popover.js'
import { MnRestoreOverlay } from '../mn-restore-overlay.js'
import { MnShortcutsDialog } from '../mn-shortcuts-dialog.js'
import { MnWikiLinkPicker } from '../mn-wikilink-picker.js'
import { MnWirePicker } from '../mn-wire-picker.js'

const raw = (styles: CSSResultGroup | undefined): string =>
  !styles ? '' : Array.isArray(styles) ? styles.map(s => raw(s as CSSResultGroup)).join('\n') : (styles as unknown as { cssText: string }).cssText
const cssOf = (styles: CSSResultGroup | undefined) => raw(styles).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
const S = ":host([data-skin='emporium'])"

const FLOATING = {
  MnAdvancedWireMenu, MnCommentPopover, MnConfirmationDialog, MnContextMenu, MnDialog, MnDocumentSwitcher, MnDropdownButton,
  MnExportDialog, MnFolderPickerDialog, MnInputDialog, MnMonthPopover, MnShortcutsDialog, MnWikiLinkPicker, MnWirePicker,
}
const ALL = { ...FLOATING, MnCommentsPanel, MnGardenHome, MnGraphPanel, MnRestoreOverlay }

describe('the shared ink rules', () => {
  it('speak only to the Sophia skin', () => {
    for (const rule of [inkFocus('a'), inkText('a'), inkChosen('a'), inkField('a'), inkRows('a'), inkScrim('a')]) {
      const body = rule.cssText.replace(/@media[^{]*\{([\s\S]*)\}\s*$/, '$1').trim()
      expect(body.startsWith(S), rule.cssText).toBe(true)
      expect(body.match(/\{/g), 'one rule each').toHaveLength(1)
    }
  })

  it('keep a control\'s frame for a reader who asks for more contrast', () => {
    expect(inkText('.x').cssText).toContain('@media not (prefers-contrast: more)')
  })

  it('draw focus as a 2px ink outline clear of a filled button', () => {
    expect(inkFocus('.x').cssText).toMatch(/:focus-visible \{ outline: 2px solid [^;]+; outline-offset: 2px; box-shadow: none; \}/)
    expect(inkFocus('.row', -2).cssText).toContain('outline-offset: -2px')
  })
})

describe('the flat roles in the components', () => {
  it.each(Object.entries(ALL))('%s writes every flat role with its old value beside it', (_name, component) => {
    const css = cssOf(component.styles)
    // Sophia's own rules may read a role alone; everyone else's must carry a fallback.
    const shared = css.replace(/:host\(\[data-skin='emporium'\]\)[^{}]*\{[^{}]*\}/g, '')
    expect(shared).toContain('--mn-flat-')
    expect(shared.match(/var\(--mn-flat-[\w-]+\)/g) ?? []).toEqual([])
  })

  it.each(Object.entries(ALL))('%s has no tracked capitals of its own', (_name, component) => {
    expect(cssOf(component.styles)).not.toMatch(/text-transform: uppercase/)
  })

  it.each(Object.entries(FLOATING))('%s floats on the one shadow and the control corner', (_name, component) => {
    const css = cssOf(component.styles)
    expect(css).toContain('box-shadow: var(--mn-flat-float-shadow, ')
    expect(css).toContain('border-radius: var(--mn-flat-control-radius, ')
  })

  it('a filled button keeps its focus outline off its own ink', () => {
    for (const component of [MnConfirmationDialog, MnInputDialog, MnFolderPickerDialog]) {
      expect(cssOf(component.styles)).toMatch(/\.confirm-button:focus-visible \{ outline: 2px solid [^}]*outline-offset: 2px/)
    }
  })
})

describe('an element that mirrors Sophia alone', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-skin')
    document.documentElement.removeAttribute('data-theme')
  })

  it('takes the attribute in Sophia and stays bare in every other skin', async () => {
    const boundary = document.createElement('mn-error-boundary')
    document.documentElement.setAttribute('data-theme', 'dark')
    document.documentElement.setAttribute('data-skin', 'glass')
    document.body.append(boundary)
    expect(boundary.hasAttribute('data-skin')).toBe(false)
    expect(boundary.hasAttribute('data-theme')).toBe(false)
    document.documentElement.setAttribute('data-skin', 'emporium')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(boundary.getAttribute('data-skin')).toBe('emporium')
    expect(boundary.getAttribute('data-theme')).toBe('dark')
    boundary.remove()
  })
})

describe('Garden home in Sophia', () => {
  it('marks its one action, and only that one, as the solid button', async () => {
    const home = document.createElement('mn-garden-home') as MnGardenHome
    home.status = 'ready'
    home.onboardingAvailable = true
    document.body.append(home)
    await home.updateComplete
    const solid = home.shadowRoot!.querySelectorAll('.create-graph')
    expect(solid).toHaveLength(1)
    expect(solid[0]!.textContent).toContain('Create graph')
    expect(home.shadowRoot!.querySelectorAll('.create-toggle')).toHaveLength(2)
    expect(cssOf(MnGardenHome.styles)).toContain(`${S} .create-graph { border-color: var(--mn-color-accent); background: var(--mn-color-accent); color: var(--mn-color-text-on-accent); }`)
    home.remove()
  })
})
