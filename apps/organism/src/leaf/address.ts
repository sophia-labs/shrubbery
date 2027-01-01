/**
 * address.ts: what a leaf page's URL says. Pure, so that a script, a test and
 * the page read one address the same way.
 */
import type { ChannelId } from '@shrubbery/nucleus'
import {
  isPlainJsonValue,
  isWellShapedResourceLocator,
  type ConcreteResourceLocator,
  type ResourceLocator,
} from '@shrubbery/nucleus/layout'
import { SKIN_LABELS, type Skin, type Theme } from '@shrubbery/tokens'

export interface LeafAppearance {
  readonly skin: Skin
  readonly theme: Theme
  /** A fixed box in CSS pixels. Null fills the window. */
  readonly width: number | null
  readonly height: number | null
}

/** What `state` carries: a view, and the `locatorKey` of the subject it was taken over. */
export interface AddressedViewState {
  readonly subjectKey: string
  readonly state: unknown
}

export type LeafAddress = { readonly appearance: LeafAppearance } & (
  /** No face was named: the page lists what it has. */
  | { readonly kind: 'list' }
  | {
      readonly kind: 'leaf'
      readonly faceId: string
      /** A channel locator when the leaf follows one. */
      readonly subject: ResourceLocator
      /** What the followed channel holds when the page opens. Null for a fixed leaf, or nothing. */
      readonly first: ConcreteResourceLocator | null
      readonly params: Readonly<Record<string, unknown>>
      readonly viewState: AddressedViewState | null
    }
  | { readonly kind: 'bad'; readonly parameter: string; readonly problem: string }
)

/** The locator's own field names, in order. The last of a kind may be marked optional with `?`. */
const FIELDS = {
  document: ['graphId', 'documentId'],
  graph: ['graphId', 'subjectIri?'],
  query: ['graphId', 'queryId', 'revision?', 'focus?'],
  chat: ['graphId', 'sessionId'],
  iri: ['iri'],
  artifact: ['graphId', 'artifactId'],
  tag: ['graphId', 'tagName'],
  wire: ['graphId', 'wireId'],
  comment: ['graphId', 'documentId', 'commentId'],
  block: ['graphId', 'documentId', 'blockId'],
  folder: ['graphId', 'folderId'],
} as const satisfies Record<ConcreteResourceLocator['kind'], readonly string[]>

/** `graphId` is `graph`, `subjectIri` is `subject-iri`. */
const parameterFor = (field: string): string =>
  field.replace(/\?$/, '').replace(/Id$/, '').replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

const PARAMETERS = new Set([
  'face', 'resource', 'follow', 'params', 'state', 'skin', 'theme', 'width', 'height',
  ...Object.values(FIELDS).flat().map(parameterFor),
])

const DEFAULT_APPEARANCE: LeafAppearance = { skin: 'emporium', theme: 'light', width: null, height: null }

class BadParameter extends Error {
  constructor(readonly parameter: string, problem: string) {
    super(problem)
  }
}

const oneOf = (words: readonly string[]): string => words.map((word) => `“${word}”`).join(', ')

function appearanceOf(query: URLSearchParams): LeafAppearance {
  const skin = query.get('skin') ?? DEFAULT_APPEARANCE.skin
  if (!Object.hasOwn(SKIN_LABELS, skin)) throw new BadParameter('skin', `There is no skin “${skin}”. It can be ${oneOf(Object.keys(SKIN_LABELS))}.`)
  const theme = query.get('theme') ?? DEFAULT_APPEARANCE.theme
  if (theme !== 'light' && theme !== 'dark') throw new BadParameter('theme', `“${theme}” is not a theme. It can be ${oneOf(['light', 'dark'])}.`)
  const length = (name: 'width' | 'height'): number | null => {
    const text = query.get(name)
    if (text === null) return null
    const pixels = Number(text)
    if (!/^\d+$/.test(text) || pixels < 1 || pixels > 10_000) {
      throw new BadParameter(name, `“${text}” is not a number of pixels from 1 to 10000.`)
    }
    return pixels
  }
  return { skin: skin as Skin, theme, width: length('width'), height: length('height') }
}

function resourceOf(query: URLSearchParams): ConcreteResourceLocator | null {
  const kind = query.get('resource')
  if (kind === null) return null
  if (!Object.hasOwn(FIELDS, kind)) {
    throw new BadParameter('resource', `“${kind}” is not a kind of resource. It can be ${oneOf(Object.keys(FIELDS))}.`)
  }
  const locator: Record<string, string> = { kind }
  for (const field of FIELDS[kind as keyof typeof FIELDS]) {
    const name = parameterFor(field)
    const value = query.get(name)
    if (value) locator[field.replace(/\?$/, '')] = value
    else if (!field.endsWith('?')) throw new BadParameter(name, `The address of a ${kind} needs “${name}”, and this one has none.`)
  }
  if (!isWellShapedResourceLocator(locator)) throw new BadParameter('resource', `This does not name a ${kind}.`)
  return locator as unknown as ConcreteResourceLocator
}

function jsonObject(name: string, text: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new BadParameter(name, `It is not JSON (${(error as Error).message}).`)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) || !isPlainJsonValue(value)) {
    throw new BadParameter(name, 'It must be a JSON object.')
  }
  return value as Record<string, unknown>
}

export function encodeViewState(state: AddressedViewState): string {
  const bytes = new TextEncoder().encode(JSON.stringify(state))
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function viewStateOf(query: URLSearchParams): AddressedViewState | null {
  const text = query.get('state')
  if (text === null) return null
  let json: string
  try {
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
    json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new BadParameter('state', 'It cannot be read. Remove it to open the leaf afresh.')
  }
  const { subjectKey, state } = jsonObject('state', json)
  if (typeof subjectKey !== 'string' || state === undefined) {
    throw new BadParameter('state', 'It is not a view of a leaf. Remove it to open the leaf afresh.')
  }
  return { subjectKey, state }
}

/** `active-document`, or an independent one such as `active-document/left`. */
function channelOf(query: URLSearchParams): ChannelId | null {
  const channel = query.get('follow')
  if (channel === null) return null
  if (!isWellShapedResourceLocator({ kind: 'channel', channel })) {
    throw new BadParameter('follow', `“${channel}” is not a channel. It can be ${oneOf(['active-document', 'selection'])}.`)
  }
  return channel as ChannelId
}

export function leafAddress(url: URL): LeafAddress {
  const query = url.searchParams
  let appearance = DEFAULT_APPEARANCE
  try {
    appearance = appearanceOf(query)
    for (const name of query.keys()) {
      if (!PARAMETERS.has(name)) throw new BadParameter(name, 'A leaf’s address has no such parameter.')
      if (query.getAll(name).length > 1) throw new BadParameter(name, 'It is given more than once.')
    }
    const faceId = query.get('face')
    if (!faceId) return { kind: 'list', appearance }
    const channel = channelOf(query)
    const resource = resourceOf(query)
    if (!channel && !resource) {
      throw new BadParameter('resource', `The address does not say what to show. Give “resource”, one of ${oneOf(Object.keys(FIELDS))}, or “follow”.`)
    }
    const params = query.get('params')
    return {
      kind: 'leaf',
      appearance,
      faceId,
      subject: channel ? { kind: 'channel', channel } : resource!,
      first: channel ? resource : null,
      params: params === null ? {} : jsonObject('params', params),
      viewState: viewStateOf(query),
    }
  } catch (error) {
    if (!(error instanceof BadParameter)) throw error
    return { kind: 'bad', appearance, parameter: error.parameter, problem: error.message }
  }
}
