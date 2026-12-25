/**
 * mn-code-block — a labelled block of code or commands, with a copy button.
 *
 * A GENERAL, skin-aware, backend-free primitive for what documentation and
 * public pages keep hand-rolling: a <pre> of commands ("run it locally"), its
 * caption, and a way to copy it exactly. Shrubbery had none (mn-public-shell
 * draws code blocks inside its own document renderer; nothing was reusable).
 *
 *   code      the text, copied byte for byte (never the prompts)
 *   label     an optional caption above the code ("Start it")
 *   language  an optional tag shown beside the caption ("sh", "yaml")
 *   prompt    for shell commands: a `$` before each command line, drawn by
 *             CSS (not selectable, not copied); comment lines (`#`) and the
 *             continuation lines of a command (after a trailing `\`) get none
 *
 * Copying uses the async Clipboard API when the page may; when it may not (an
 * insecure origin, a denied permission) the code is selected instead, so the
 * reader's own copy works, and the status line says so. Either way the block
 * emits `mn-code-copy` { code, copied } and the result is announced politely.
 *
 * SKIN-AWARE via the SkinAware mixin; colours flow through the role tokens
 * (sunken surface, mono font, the skin's radius), with the bevelled skins'
 * sunken well and the Sophia skin's square shoulders as structural rules.
 *
 * The block never widens its host (`contain: inline-size`): a long line
 * scrolls inside the <pre>, so the block is safe in any grid or flex column.
 *
 * Dependencies: lit ONLY (+ icons). No stores, no backend (island-guarded).
 *
 * WORDS: the block's five strings are English until a host hands it a locale
 * with `localizeCodeBlocks` (the components barrel does, with nucleus's `t`
 * and `localeSource`, so every app that imports the barrel gets them
 * translated and re-rendered on a locale change). Importing this file alone,
 * as a brochure page does through `@shrubbery/components/code-block`, bundles
 * no message catalogue.
 *
 *   wrap      wrap long lines on screen instead of scrolling them; the copied
 *             text is unchanged (a URL that cannot break at a space breaks
 *             anywhere rather than run past the box)
 */

import { LitElement, css, html, nothing, unsafeCSS } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { BEVELLED } from './bevelled-skins.js'
import { icon, iconStyles } from './icons.js'

export interface MnCodeCopyDetail {
  readonly code: string
  /** True when the Clipboard API took the text; false when the code was selected for the reader instead. */
  readonly copied: boolean
}

export interface MnCodeLine {
  readonly text: string
  /** Whether the line starts a command (and so wears a prompt). */
  readonly command: boolean
}

/** Split shell text into lines and mark which ones start a command. Pure. */
export function codeLines(code: string): MnCodeLine[] {
  const lines = code.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  let continued = false
  return lines.map((text) => {
    const trimmed = text.trim()
    const command = !continued && trimmed !== '' && !trimmed.startsWith('#')
    continued = /\\$/.test(text) && trimmed !== '' && !trimmed.startsWith('#')
    return { text, command }
  })
}

/** The strings the block shows: nucleus message keys, so a host's catalogue translates them. */
export type MnCodeBlockTextKey = 'Copy' | 'code.copied' | 'code.copyLabel' | 'code.selected' | 'code.code'

/** Their English, used until `localizeCodeBlocks` is called (a test keeps it equal to nucleus's `en`). */
export const MN_CODE_BLOCK_ENGLISH: Readonly<Record<MnCodeBlockTextKey, string>> = {
  'Copy': 'Copy',
  'code.copied': 'Copied',
  'code.copyLabel': 'Copy: {label}',
  'code.selected': 'Selected: press Ctrl+C or ⌘C to copy',
  'code.code': 'Code',
}

/** A locale for the blocks: how to say a key, and how to hear that the locale changed. */
export interface MnCodeBlockLocale {
  translate(key: MnCodeBlockTextKey, params?: Readonly<Record<string, string>>): string
  subscribe(listener: () => void): () => void
}

let blockLocale: MnCodeBlockLocale | null = null
let unsubscribeLocale: (() => void) | null = null
const connectedBlocks = new Set<MnCodeBlock>()

/** Translate every code block through `locale` from now on, and re-render the connected ones when it changes. */
export function localizeCodeBlocks(locale: MnCodeBlockLocale | null): void {
  unsubscribeLocale?.()
  blockLocale = locale
  unsubscribeLocale = locale ? locale.subscribe(() => { for (const block of connectedBlocks) block.requestUpdate() }) : null
  for (const block of connectedBlocks) block.requestUpdate()
}

function say(key: MnCodeBlockTextKey, params: Readonly<Record<string, string>> = {}): string {
  if (blockLocale) return blockLocale.translate(key, params)
  return MN_CODE_BLOCK_ENGLISH[key].replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match)
}

/** A language is a proper name: the same in every locale, so it needs no catalog. An unlisted tag shows as given. */
const LANGUAGES: Readonly<Record<string, string>> = {
  bash: 'Bash', css: 'CSS', html: 'HTML', javascript: 'JavaScript', js: 'JavaScript', json: 'JSON', python: 'Python',
  rust: 'Rust', sh: 'Shell', shell: 'Shell', sparql: 'SPARQL', sql: 'SQL', toml: 'TOML', ts: 'TypeScript',
  turtle: 'Turtle', typescript: 'TypeScript', yaml: 'YAML',
}

@customElement('mn-code-block')
export class MnCodeBlock extends SkinAware(LitElement) {

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
      /* A long command line must scroll inside the block, never widen its host:
         without this a grid or flex parent sizes the block to its longest line
         and the copy button falls off the edge of a phone. */
      contain: inline-size;
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
    }
    .block {
      border: 1px solid var(--mn-color-border-default, #e5e7eb);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 8px));
      background: var(--mn-color-surface-sunken, #f3f4f6);
      overflow: hidden;
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      min-height: 36px;
      padding: 0 var(--mn-space-1, 4px) 0 var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #eceff2);
      background: var(--mn-color-surface-panel, #f7f9fb);
    }
    .label {
      flex: 1 1 auto;
      min-width: 0;
      font-size: var(--mn-text-sm, 13px);
      font-weight: var(--mn-font-weight-medium, 500);
      color: var(--mn-color-text-secondary, #4b5563);
      overflow-wrap: anywhere;
    }
    .language {
      flex: 0 0 auto;
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-2xs, 10px);
      letter-spacing: var(--mn-flat-label-tracking, var(--mn-tracking-label, 0.06em));
      text-transform: var(--mn-flat-label-case, uppercase);
      color: var(--mn-color-text-quiet, #6b7280);
    }
    .copy {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px;
      border: 1px solid transparent;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      cursor: pointer;
    }
    .copy:hover {
      background: var(--mn-color-surface-hover, rgb(0 0 0 / 0.05));
      color: var(--mn-color-text-primary, #111);
    }
    .copy:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, var(--mn-color-border-focus, #2563eb));
      outline-offset: 1px;
    }
    .copy[data-state='copied'] {
      color: var(--mn-color-text-success, #15803d);
    }
    pre {
      margin: 0;
      padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px);
      overflow-x: auto;
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.6;
      color: var(--mn-color-text-primary, #111);
      tab-size: 2;
    }
    pre:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, var(--mn-color-border-focus, #2563eb));
      outline-offset: -2px;
    }
    code {
      font: inherit;
      white-space: pre;
    }
    :host([wrap]) pre {
      overflow-x: visible;
    }
    :host([wrap]) code {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .line {
      display: block;
    }
    .line.command::before {
      content: '$ ';
      color: var(--mn-color-text-quiet, #6b7280);
      user-select: none;
      -webkit-user-select: none;
    }
    .line.comment {
      color: var(--mn-color-text-tertiary, #6b7280);
    }
    .status {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    :host([data-skin='emporium']) .block {
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-control, 4px));
    }
    :host(${BEVELLED}) .block {
      border: 0;
      border-radius: 0;
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) .head {
      border-bottom: 0;
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
    }
    :host(${BEVELLED}) .copy {
      border-radius: 0;
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-raised);
    }
  `

  /** The code, copied exactly as given. */
  @property({ type: String }) code = ''
  /** An optional caption above the code. */
  @property({ type: String }) label = ''
  /** An optional language tag shown in the head ("sh", "yaml"). */
  @property({ type: String }) language = ''
  /** Shell prompts before each command line (drawn, never copied). */
  @property({ type: Boolean, reflect: true }) prompt = false
  /** Wrap long lines on screen instead of scrolling them (the copied text is unchanged). */
  @property({ type: Boolean, reflect: true }) wrap = false

  @state() private copyState: 'idle' | 'copied' | 'selected' = 'idle'
  private resetTimer: ReturnType<typeof setTimeout> | null = null

  connectedCallback(): void {
    super.connectedCallback()
    connectedBlocks.add(this)
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    connectedBlocks.delete(this)
    if (this.resetTimer) clearTimeout(this.resetTimer)
  }

  /** Copy the code (or select it for the reader); resolves with whether the clipboard took it. */
  async copy(): Promise<boolean> {
    let copied = false
    try {
      const clipboard = globalThis.navigator?.clipboard
      if (clipboard?.writeText) {
        await clipboard.writeText(this.code)
        copied = true
      }
    } catch {
      copied = false
    }
    if (!copied) this.selectCode()
    this.copyState = copied ? 'copied' : 'selected'
    if (this.resetTimer) clearTimeout(this.resetTimer)
    this.resetTimer = setTimeout(() => {
      this.copyState = 'idle'
    }, 2000)
    this.dispatchEvent(new CustomEvent<MnCodeCopyDetail>('mn-code-copy', {
      detail: { code: this.code, copied },
      bubbles: true,
      composed: true,
    }))
    return copied
  }

  private selectCode(): void {
    const code = this.renderRoot.querySelector('code')
    const selection = globalThis.getSelection?.()
    if (!code || !selection) return
    const range = document.createRange()
    range.selectNodeContents(code)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  private body() {
    if (!this.prompt) return this.code.replace(/\n$/, '')
    return codeLines(this.code).map((line) => {
      const comment = line.text.trim().startsWith('#')
      return html`<span class="line ${line.command ? 'command' : ''} ${comment ? 'comment' : ''}">${line.text}\n</span>`
    })
  }

  render() {
    const status = this.copyState === 'copied' ? say('code.copied') : this.copyState === 'selected' ? say('code.selected') : ''
    return html`<div class="block" part="block">
      <div class="head">
        <span class="label">${this.label}</span>
        ${this.language ? html`<span class="language">${LANGUAGES[this.language] ?? this.language}</span>` : nothing}
        <button
          class="copy"
          type="button"
          data-state=${this.copyState}
          aria-label=${this.label ? say('code.copyLabel', { label: this.label }) : say('Copy')}
          @click=${() => void this.copy()}
        >
          ${icon(this.copyState === 'copied' ? 'check' : 'copy', { size: 14 })}
          <span>${this.copyState === 'copied' ? say('code.copied') : say('Copy')}</span>
        </button>
      </div>
      <pre tabindex="0" aria-label=${this.label || say('code.code')}><code>${this.body()}</code></pre>
      <span class="status" role="status" aria-live="polite">${status}</span>
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-code-block': MnCodeBlock
  }
}
