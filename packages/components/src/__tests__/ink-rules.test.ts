/**
 * Sophia's flat manner over the stylesheets the components really ship. NO MOCKS: every registered element's own
 * `styles` are read. Three promises:
 *   1. the shared rules (ink-rules.ts) are keyed on the Sophia skin, so no other skin sees one;
 *   2. a flat role is always written with its old value as the fallback, so an unset role paints as before;
 *   3. tracked capitals, and shadows under what floats, are read from the flat roles.
 * The first two are checked over every component; the old values are recorded in `flat-fallbacks.txt`.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { CSSResultGroup } from 'lit'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import '../index.js'
import { inkChosen, inkContrast, inkField, inkFocus, inkRegion, inkRows, inkScrim, inkSegment, inkText } from '../ink-rules.js'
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

interface Rule { readonly media: string; readonly selectors: readonly string[]; readonly body: string }

/** Split at the commas outside every bracket and quote. */
function parts(text: string, at = ','): string[] {
  const out: string[] = []
  let depth = 0, quote = '', from = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) { if (c === quote) quote = ''; continue }
    if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === at && depth === 0) { out.push(text.slice(from, i)); from = i + 1 }
  }
  return [...out, text.slice(from)].map(part => part.trim()).filter(Boolean)
}

/** The style rules of a sheet, at-rules opened (keyframes keep their steps as selectors, which no check here minds). */
function rules(css: string, media = ''): Rule[] {
  const out: Rule[] = []
  let at = 0
  for (let open = css.indexOf('{', at); open >= 0; open = css.indexOf('{', at)) {
    const prelude = css.slice(at, open).trim()
    let depth = 1, end = open + 1
    for (; depth > 0 && end < css.length; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0
    const body = css.slice(open + 1, end - 1).trim()
    if (prelude.startsWith('@') && body.includes('{')) out.push(...rules(body, `${media} ${prelude}`.trim()))
    else out.push({ media, selectors: parts(prelude), body })
    at = end
  }
  return out
}

/** Selectors of a rule that names Sophia and yet reaches another skin: `:host([data-skin='emporium']) .a, .b`. */
const leaks = (rule: Rule): string[] =>
  rule.selectors.some(selector => selector.includes("[data-skin='emporium'"))
    ? rule.selectors.filter(selector => !/^:host\(\[data-skin='emporium'\]/.test(selector))
    : []

/** `var(--mn-flat-x, old)` with every flat role unset, which is what each other skin sees. */
function unset(value: string): string {
  for (let i = value.indexOf('var(--mn-flat-'); i >= 0; i = value.indexOf('var(--mn-flat-')) {
    let depth = 0, end = i + 3
    do { depth += value[end] === '(' ? 1 : value[end] === ')' ? -1 : 0; end++ } while (depth > 0)
    const [, ...fallback] = parts(value.slice(i + 4, end - 1))
    value = value.slice(0, i) + (fallback.join(', ') || '(none)') + value.slice(end)
  }
  return value
}

/** Every element this package registers, by its source. */
const src = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FILES = readdirSync(src).filter(name => name.endsWith('.ts'))
const TAGS = FILES.flatMap(name => [...readFileSync(resolve(src, name), 'utf8').matchAll(/^@customElement\('([\w-]+)'\)/gm)].map(m => ({ name, tag: m[1]! })))
async function everyElement(): Promise<string[]> {
  for (const { name, tag } of TAGS) if (!customElements.get(tag)) await import(/* @vite-ignore */ `../${name.replace(/\.ts$/, '.js')}`)
  return TAGS.map(({ tag }) => tag).sort()
}

const FLOATING = {
  MnAdvancedWireMenu, MnCommentPopover, MnConfirmationDialog, MnContextMenu, MnDialog, MnDocumentSwitcher, MnDropdownButton,
  MnExportDialog, MnFolderPickerDialog, MnInputDialog, MnMonthPopover, MnShortcutsDialog, MnWikiLinkPicker, MnWirePicker,
}
const ALL = { ...FLOATING, MnCommentsPanel, MnGardenHome, MnGraphPanel, MnRestoreOverlay }

const IN_GLASS: readonly string[] = [
  'garden-landing', 'mn-access-manager', 'mn-advanced-wire-menu', 'mn-api-key-manager', 'mn-app-bar',
  'mn-artifact-history', 'mn-artifact-view', 'mn-audio-player', 'mn-auth-page', 'mn-avatar', 'mn-badge',
  'mn-bottom-bar', 'mn-button', 'mn-calendar-event-specimen', 'mn-card', 'mn-chip', 'mn-citation-picker',
  'mn-cloud-mode-panel', 'mn-cloud-mode-pill', 'mn-code-block', 'mn-comment-popover', 'mn-comments-panel',
  'mn-confirmation-dialog', 'mn-consent-banner', 'mn-context-menu', 'mn-continuity-status', 'mn-daily-note-header',
  'mn-daily-note-row', 'mn-dialog', 'mn-doc-history-panel', 'mn-document-outline', 'mn-document-switcher',
  'mn-dropdown-button', 'mn-editor-toolbar', 'mn-empty-state', 'mn-energy-ledger', 'mn-excalidraw-canvas',
  'mn-export-dialog', 'mn-feedback-form', 'mn-file-info', 'mn-folder-picker-dialog', 'mn-garden-home', 'mn-graph',
  'mn-graph-panel', 'mn-graph-three', 'mn-home-view', 'mn-icon-button', 'mn-inline-edit', 'mn-input',
  'mn-input-dialog', 'mn-inspector', 'mn-lifetime-banner', 'mn-loading', 'mn-modal', 'mn-month-popover',
  'mn-mus-take-player', 'mn-mus-verdict', 'mn-node-link-picker', 'mn-ops-health-page', 'mn-original-viewer',
  'mn-panel-header', 'mn-public-shell', 'mn-quick-clip', 'mn-relations', 'mn-research-run-trace',
  'mn-research-source-card', 'mn-research-source-chip', 'mn-research-workspace', 'mn-restore-overlay', 'mn-ribbon',
  'mn-search-input', 'mn-settings-page', 'mn-shortcuts-dialog', 'mn-sidebar-panel', 'mn-sign-in-form',
  'mn-sign-up-form', 'mn-skin-picker', 'mn-snapshot-diff', 'mn-sparkline', 'mn-spinner', 'mn-storage-banner',
  'mn-tag-autocomplete-popover', 'mn-tag-chip-specimen', 'mn-tag-view', 'mn-textarea', 'mn-timeline-rail',
  'mn-toast', 'mn-toolbar', 'mn-toolbar-group', 'mn-toolbar-overflow', 'mn-tooltip', 'mn-top-bar', 'mn-tts-player',
  'mn-upgrade-banner', 'mn-verify-email-form', 'mn-wikilink-picker', 'mn-wire-menu-dropdown', 'mn-wire-picker',
  'mn-workspace-selector', 'mn-zotero-library-panel', 'mn-zotero-source-workbench', 'sophia-labs-landing',
  'wf-agent-status-view', 'wf-choreograph-view', 'wf-development-ide', 'wf-development-workspace',
  'wf-mission-control', 'wf-studio-shell',
]

describe('the shared ink rules', () => {
  const HELPERS = { inkFocus, inkText, inkChosen, inkSegment, inkField, inkRows, inkRegion, inkContrast, inkScrim }

  it.each(Object.entries(HELPERS))('%s speaks only to the Sophia skin', (_name, helper) => {
    const written = rules(helper('.a, .b').cssText.replace(/\s+/g, ' '))
    expect(written.length).toBeGreaterThan(0)
    for (const rule of written) for (const selector of rule.selectors) expect(selector.startsWith(`${S} :`), selector).toBe(true)
  })

  it('see a rule that leaks after a comma', () => {
    expect(leaks(rules(`${S} .a, .b { color: red }`)[0]!)).toEqual(['.b'])
    expect(leaks(rules(`@media print { ${S} .a, ${S} :is(.b, .c) { color: red } }`)[0]!)).toEqual([])
  })

  it('answer the pointer where the frame is gone, at every contrast', () => {
    const answers = rules(inkText('.x').cssText).filter(rule => rule.body.includes('background'))
    expect(answers.map(rule => rule.media)).toEqual(['', ''])
    expect(answers[0]!.selectors).toEqual([`${S} :where(.x):hover:not(:disabled)`])
  })

  it('give a field in error a red edge, never a fainter one than at rest', () => {
    expect(inkField('.x').cssText).toContain(":is(.error-state, .error, [aria-invalid='true']) { border-color: var(--mn-color-danger); }")
  })

  it('outline what is chosen where shadows and grounds are dropped', () => {
    for (const helper of [inkChosen, inkSegment]) expect(helper('.x').cssText).toContain('@media (forced-colors: active)')
  })

  it('keep a control\'s frame for a reader who asks for more contrast', () => {
    expect(inkText('.x').cssText).toContain('@media not (prefers-contrast: more)')
  })

  it('draw focus as a 2px ink outline clear of a filled button', () => {
    expect(inkFocus('.x').cssText).toMatch(/:focus-visible \{ outline: 2px solid [^;]+; outline-offset: 2px; box-shadow: none; \}/)
    expect(inkFocus('.row', -2).cssText).toContain('outline-offset: -2px')
  })
})

describe('every component', () => {
  it('keeps each Sophia rule to Sophia', async () => {
    const found: string[] = []
    for (const tag of await everyElement()) {
      const css = cssOf((customElements.get(tag) as unknown as { styles?: CSSResultGroup }).styles)
      for (const rule of rules(css)) for (const selector of leaks(rule)) found.push(`${tag}: ${selector}`)
    }
    expect(found).toEqual([])
  })

  /** A new line here is a new flat role; a changed one is a changed look in every skin that is not Sophia. */
  it('falls back to its recorded old value where a flat role is unset', async () => {
    const lines: string[] = []
    for (const tag of await everyElement()) {
      const css = cssOf((customElements.get(tag) as unknown as { styles?: CSSResultGroup }).styles)
      for (const rule of rules(css)) {
        if (rule.selectors.every(selector => selector.startsWith(":host([data-skin='emporium']"))) continue
        for (const declaration of parts(rule.body, ';')) {
          if (declaration.includes('var(--mn-flat-')) lines.push(`${tag} | ${rule.media ? `${rule.media} | ` : ''}${rule.selectors.join(', ')} | ${unset(declaration)}`)
        }
      }
    }
    expect(lines.filter(line => line.includes('(none)'))).toEqual([])
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./flat-fallbacks.txt')
  })

  /**
   * A token sheet matches `[data-skin='glass']` on any element, so an element that starts to mirror the skin starts to
   * take Glass's root declarations, its font among them. A new element here needs `SkinAware(Base, 'emporium')`.
   */
  it('takes the skin attribute in Glass only if it is on this list', async () => {
    document.documentElement.setAttribute('data-skin', 'glass')
    const taking: string[] = []
    for (const tag of await everyElement()) {
      const element = document.createElement(tag)
      document.body.append(element)
      if (element.hasAttribute('data-skin')) taking.push(tag)
      element.remove()
    }
    document.documentElement.removeAttribute('data-skin')
    expect(taking).toEqual(IN_GLASS)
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
    document.documentElement.setAttribute('data-skin', 'glass')
    await new Promise(resolve => setTimeout(resolve, 0))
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
