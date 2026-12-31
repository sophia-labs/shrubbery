/** Shared vector impressions, usable by the runtime, components and portable reader. */
import { signPaths } from './sign-paths.ts'

const aliases = {
  'close': 'x',
  'clear': 'x',
  'garden': 'sprout',
  'graph': 'network',
  'computer': 'monitor',
  'maximize-2': 'maximize',
  'fullscreen': 'maximize',
  'minimize-2': 'minimize',
  'add': 'plus',
  'house': 'home',
  'file-text': 'file',
  'document': 'file',
  'tag': 'hash',
  'insert-image': 'image-plus',
  'more': 'more-horizontal',
  'refresh': 'refresh-cw',
  'error': 'alert-circle',
  'warning': 'alert-triangle',
  'help-circle': 'help',
  'share-2': 'share',
  'comment': 'message-square',
  'copy': 'clipboard',
  'square': 'stop',
  'rotate-ccw': 'undo',
  'trash-2': 'trash',
  'branch': 'git-branch',
  'footnote': 'superscript',
  'strike': 'strikethrough',
  'highlight': 'highlighter',
  'bullet-list': 'list',
  'ordered-list': 'list-ordered',
  'task-list': 'list-checks',
  'blockquote': 'quote',
  'heading1': 'heading-1',
  'heading2': 'heading-2',
  'heading3': 'heading-3',
  'merge': 'git-merge',
  'sliders-horizontal': 'sliders',
} as const satisfies Record<string, keyof typeof signPaths>

export type SignName = keyof typeof signPaths | keyof typeof aliases
export const signNames = Object.freeze([...Object.keys(signPaths), ...Object.keys(aliases)])

export function signPath(name: string): string {
  const key = Object.hasOwn(aliases, name) ? aliases[name as keyof typeof aliases] : name
  return Object.hasOwn(signPaths, key) ? signPaths[key as keyof typeof signPaths] : ''
}

/** Only generated path data crosses into markup. The caller supplies the SVG
 * envelope and its inherited ink colour. No external references or IDs. */
export function signInk(name: string): string {
  const d = signPath(name)
  return d ? `<path transform="scale(.1)" fill-rule="evenodd" fill="currentColor" stroke="none" d="${d}"/>` : ''
}

/** The DOM-only surfaces share an inert fragment. No label or user data enters it. */
export function signSvg(name: SignName, size = 15): string {
  const edge = Number.isFinite(size) && size > 0 ? size : 15
  return `<svg width="${edge}" height="${edge}" viewBox="0 0 24 24" style="vertical-align:middle;pointer-events:none" aria-hidden="true" focusable="false">${signInk(name)}</svg>`
}
