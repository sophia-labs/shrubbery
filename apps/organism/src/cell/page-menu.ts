/**
 * The right-click menu of Sophia.app wherever no surface shows one of its own: text, fields, links, images and the
 * empty page, on the same <mn-context-menu> as every other menu.
 *
 * Only in the native window, and only when its shell says it can do what the menu offers (`__SOPHIA_SHELL__`, put into
 * the main frame by gardend's shell/src-tauri/src/main.rs). A web page cannot open the inspector or paste without
 * asking, so in a browser, and in an older shell, the browser's own menu stays.
 */
import type { MnContextMenu } from '@shrubbery/components'
import { t, type MenuEntry, type MenuSelectDetail } from '@shrubbery/nucleus'

type ShellCommand = 'cut' | 'copy' | 'paste' | 'paste-plain' | 'select-all' | 'inspect'

interface PageMenuTarget {
  readonly link: string | null
  readonly image: HTMLImageElement | null
  readonly editable: boolean
  readonly selected: boolean
}

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number'])

function shellBridge() {
  return (globalThis as { __SOPHIA_SHELL__?: { readonly key?: unknown; readonly windows?: boolean } }).__SOPHIA_SHELL__
}

/** The shell's key. It goes with each command, so that a framed document cannot send one. */
function shellKey(): string | null {
  const shell = shellBridge()
  return typeof shell?.key === 'string' && shell.key ? shell.key : null
}

/** The shell reads the command from a navigation it then refuses, so the page stays where it is. */
function tellShell(command: ShellCommand): void {
  const key = shellKey()
  if (!key) return
  if (shellBridge()?.windows) {
    if (command === 'inspect') {
      window.open(`sophia-shell:inspect?${key}`, '_blank', 'noopener')
    } else if (command !== 'paste' && command !== 'paste-plain') {
      document.execCommand(command === 'select-all' ? 'selectAll' : command)
    }
    return
  }
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = `sophia-shell:${command}?${key}`
  document.body.appendChild(frame)
  setTimeout(() => frame.remove(), 1000)
}

function isTextField(node: EventTarget): node is HTMLInputElement | HTMLTextAreaElement {
  return node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && TEXT_INPUTS.has(node.type))
}

function focusedElement(): Element | null {
  let element = document.activeElement
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement
  return element
}

/** WebView2 has no AppKit responder chain. Use the editor's normal paste
 * handler for rich content, and the browser's undoable text insertion for
 * ordinary fields. Never paste into a new destination after a permission prompt. */
async function pasteIntoSelection(plain: boolean): Promise<void> {
  const element = focusedElement()
  if (!element || !(isTextField(element) || (element instanceof HTMLElement && element.isContentEditable))) return
  const data = new DataTransfer()
  if (plain || isTextField(element) || !navigator.clipboard.read) {
    data.setData('text/plain', await navigator.clipboard.readText())
  } else {
    for (const item of await navigator.clipboard.read()) {
      for (const type of item.types) {
        if (type === 'image/png') {
          data.items.add(new File([await item.getType(type)], 'image.png', { type }))
        } else if (type === 'text/plain' || type === 'text/html') {
          data.setData(type, await (await item.getType(type)).text())
        }
      }
    }
  }
  if (focusedElement() !== element || !document.hasFocus()) return
  const paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, composed: true, cancelable: true })
  const text = data.getData('text/plain')
  if (element.dispatchEvent(paste) && text && focusedElement() === element) document.execCommand('insertText', false, text)
}

function hasSelection(path: readonly EventTarget[]): boolean {
  const field = path.find(isTextField)
  // A number or email field does not say what is selected in it.
  if (field) return field.selectionStart === null ? field.value !== '' : field.selectionStart !== field.selectionEnd
  const roots = [document, ...path.filter((node): node is ShadowRoot => node instanceof ShadowRoot)]
  return roots.some(root => {
    const read = (root as { getSelection?: () => Selection | null }).getSelection
    return Boolean(read?.call(root)?.toString())
  })
}

export function pageMenuTarget(path: readonly EventTarget[]): PageMenuTarget {
  const anchor = path.find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement && Boolean(node.href))
  const field = path.find(isTextField)
  return {
    link: anchor?.href ?? null,
    image: path.find((node): node is HTMLImageElement => node instanceof HTMLImageElement) ?? null,
    editable: field ? !field.readOnly && !field.disabled : path.some(node => node instanceof HTMLElement && node.isContentEditable),
    selected: hasSelection(path),
  }
}

export function pageMenuEntries(target: PageMenuTarget): MenuEntry[] {
  const groups: MenuEntry[][] = []
  if (target.link) {
    groups.push([
      { id: 'open-link', label: t('Open link') },
      { id: 'copy-link', label: t('Copy link') },
    ])
  }
  if (target.image) {
    groups.push([
      { id: 'copy-image', label: t('Copy image') },
      { id: 'save-image', label: t('Save image') },
    ])
  }
  if (target.editable) {
    groups.push([
      { id: 'cut', label: t('Cut'), shortcut: 'Mod+X', disabled: !target.selected },
      { id: 'copy', label: t('Copy'), shortcut: 'Mod+C', disabled: !target.selected },
      { id: 'paste', label: t('Paste'), shortcut: 'Mod+V' },
      { id: 'paste-plain', label: t('Paste without formatting') },
      { id: 'select-all', label: t('Select all'), shortcut: 'Mod+A' },
    ])
  } else if (target.selected) {
    groups.push([{ id: 'copy', label: t('Copy'), shortcut: 'Mod+C' }])
  }
  if (groups.length === 0) {
    groups.push([
      { id: 'back', label: t('Back') },
      { id: 'forward', label: t('Forward') },
      { id: 'reload', label: t('Reload'), shortcut: 'Mod+R' },
    ])
  }
  groups.push([{ id: 'inspect', label: t('Inspect') }])
  return groups.flatMap((group, index) => index === 0 ? group : [{ type: 'divider' as const }, ...group])
}

/** The clipboard takes PNG only. */
async function pngOf(image: HTMLImageElement): Promise<Blob> {
  const drawn = document.createElement('canvas')
  drawn.width = image.naturalWidth
  drawn.height = image.naturalHeight
  const source = await createImageBitmap(await (await fetch(image.currentSrc || image.src)).blob())
  drawn.getContext('2d')?.drawImage(source, 0, 0, drawn.width, drawn.height)
  return new Promise((resolve, reject) => drawn.toBlob(blob => blob ? resolve(blob) : reject(new Error('image could not be drawn')), 'image/png'))
}

async function saveImage(image: HTMLImageElement): Promise<void> {
  const blob = await (await fetch(image.currentSrc || image.src)).blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  const extension = blob.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') ?? 'png'
  link.download = `${(image.alt || 'image').replace(/[/\\:]/g, '-')}.${extension}`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function run(id: string, target: PageMenuTarget): void {
  switch (id) {
    case 'open-link': if (target.link) window.open(target.link, '_blank', 'noopener'); return
    case 'copy-link': if (target.link) void navigator.clipboard.writeText(target.link); return
    // The promise goes in whole: WebKit allows the write only while the click is still being handled.
    case 'copy-image': if (target.image) void navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(target.image) })]); return
    case 'save-image': if (target.image) void saveImage(target.image); return
    case 'back': case 'forward':
      if (window.dispatchEvent(new CustomEvent('sophia-history', { detail: id, cancelable: true }))) history[id]()
      return
    case 'reload': location.reload(); return
    case 'cut': case 'copy': case 'paste': case 'paste-plain': case 'select-all': case 'inspect': tellShell(id); return
  }
}

export function installPageMenu(onPasteFailure: (error: unknown) => void): void {
  if (!shellKey()) return
  const menu = document.createElement('mn-context-menu') as MnContextMenu
  menu.dataset.pageMenu = ''
  document.body.appendChild(menu)
  let target: PageMenuTarget | null = null
  menu.addEventListener('mn-select', ((event: CustomEvent<MenuSelectDetail>) => {
    event.stopPropagation()
    const chosen = target
    const { id } = event.detail
    if (!chosen) return
    if (id === 'copy-link' || id === 'copy-image') { run(id, chosen); return }
    if (shellBridge()?.windows) {
      // Focus the original field synchronously, within the user's activation.
      menu.hide()
      if (id === 'paste' || id === 'paste-plain') {
        void pasteIntoSelection(id === 'paste-plain').catch(onPasteFailure)
        return
      }
      run(id, chosen)
      return
    }
    // After the menu has hidden and given the focus back: cut and paste act on what has it.
    setTimeout(() => run(id, chosen), 0)
  }) as EventListener)
  // On the window, after every surface: one that showed its own menu has prevented the default.
  window.addEventListener('contextmenu', (event) => {
    if (event.defaultPrevented) return
    event.preventDefault()
    const path = event.composedPath()
    if (path.includes(menu)) return
    target = pageMenuTarget(path)
    menu.items = pageMenuEntries(target)
    menu.show({ x: event.clientX, y: event.clientY })
  })
}
