/**
 * Shell extensions: code compiled into one build from outside this repository.
 *
 * A build names extension packages in `SHRUBBERY_EXTENSIONS`
 * (scripts/vite-shell-extensions.ts compiles them in like any module), and each
 * registers here at boot, before the first route is detected. An extension is
 * code in the build, never data: no document or agent can add one (LAY-004), and
 * a build that names none has none, so a public build carries no private work.
 *
 * What an extension may register, each once, inside `register(host)` and never after it:
 *
 * - `addRoute`: an app, `/<id>`, which the shell mounts in the standard route frame (the Sophia top bar with the app
 *   current, then the route's own header row if it has one, then the banners) and hands the cell contract and the
 *   workspace. Its app is in every list of apps. The shell's own routes always win: extension routes are detected last.
 * - `addFace`: something a leaf can show. It is opened through `navigation.open` with `view: { faceId }` on a document,
 *   and stands beside that document. With `catalogue` it also opens alone, at `/leaf.html?face=<id>`. A layout or a
 *   dashboard that someone wrote into a graph cannot place it.
 * - `addCommands`: rows of the command palette, with a key if the key is free.
 * - `addSettingsSection`: a page of Settings, in a group that is there or one of its own.
 *
 * Names. Everything but a route is named under its extension: `<extension id>.<name>`. The extension's id is what its
 * module exports as `id`, or else the id of the first route it adds (so add the route first).
 *
 * Words. An extension brings its own, in English and Japanese, and never adds to the shell's catalogue, whose keys are
 * closed. Keep the two side by side, choose with `localeSource.get()` from `@shrubbery/nucleus`, and give every `label`, `title`
 * and `description` as a getter, so that it follows a change of language:
 *
 *   const say = (en: string, ja: string): string => localeSource.get() === 'ja' ? ja : en
 *   host.addCommands([{ id: 'tides.open', get label() { return say('Open Tides', '潮汐を開く') }, … }])
 *
 * Skins. The reader chooses one for the whole window and an extension wears it: colours, rules and type come from the
 * `--mn-*` tokens, and nothing stamps `data-skin`.
 */

import type { Command, CommandContext, CommandRegistry, CrdtBackend, RestClient, ShellServices, ShrubberyContract } from '@shrubbery/nucleus'
import type { FaceRegistration, ResourceAdapter } from '@shrubbery/runtime/layout/types'
import type {
  MnSettingsActionDetail,
  MnSettingsSection,
  MnSettingsSelectChangeDetail,
  MnSettingsToggleChangeDetail,
} from '@shrubbery/components'

/** What the shell hands a mounted extension route. */
export interface ShellExtensionRouteContext {
  readonly url: URL
  readonly notebookWorkspace?: import('./notebook-links.js').NotebookWorkspace
  /** The route's `?graph=`, else the shell's current workspace ('' when there is none). */
  readonly graphId: string
  /** The cell contract the shell booted with; null where the shell has none (a signed-out hosted page). */
  readonly contract: ShrubberyContract | null
  /** The page's own services: open something (`navigation`), follow or say what is open (`context`), add commands while
   *  the page is open (`commands`, each with a `scope`; dispose them on teardown). */
  readonly shell?: ShellServices
}

export interface ShellExtensionRoute {
  /** The route's path segment and its app id: the route is `/<id>` and `/<id>/…`. */
  readonly id: string
  readonly label: string
  /** An icons.ts glyph name. */
  readonly icon: string
  /** One line for the app launcher. */
  readonly description?: string
  /** Release stage tag for the launcher ('experimental', …). */
  readonly stage?: string
  /** What the app opens on: the reader's graph (the default), a graph of its own, or none. Its links then name no graph. */
  readonly subject?: 'graph' | 'own' | 'none'
  /**
   * One row under the bar: tabs, a search field, the page's own tools. The shell gives it its height and its rule and
   * lets it scroll sideways in a narrow window. Drawn before `mount`; returns its teardown.
   */
  header?(host: HTMLElement, context: ShellExtensionRouteContext): void | (() => void)
  /** Mount the surface into `host`, which the shell has already framed. Resolves to its teardown. */
  mount(host: HTMLElement, context: ShellExtensionRouteContext): (() => void) | Promise<() => void>
}

/** What a face's adapters read through: the cell of the page they are on, a shell or a leaf alone. */
export interface ShellFaceEngine {
  readonly rest: RestClient
  readonly crdt: CrdtBackend
  readonly mcp: { toolsCall(name: string, args: Record<string, unknown>): Promise<unknown> }
}

export interface ShellExtensionFace {
  /** `faceId` and `resourceAdapterId` start with the extension's id. */
  readonly registration: FaceRegistration
  /** Called once for a page. Ask `engine()` at each load: the workspace, and so the cell, can change under the page. */
  adapters(engine: () => ShellFaceEngine): readonly ResourceAdapter[]
  /** Given, the face also opens alone and the leaf page lists it. Its example link names a document. */
  readonly catalogue?: { readonly title: string; readonly about: string }
}

/** A command of the palette. It is told where it was run from, and given the services of that page to answer with. */
export interface ShellExtensionCommand extends Omit<Command, 'run' | 'scope'> {
  run(context: CommandContext, shell: ShellServices): void | Promise<void>
}

/** What a section says when it is read. Its id, title and place come from the registration. */
export type ShellExtensionSettingsContent = Omit<MnSettingsSection, 'id' | 'title' | 'group' | 'icon' | 'contentSlot'>

export interface ShellExtensionSettingsSection {
  readonly id: string
  readonly title: string
  /** An icons.ts glyph name. */
  readonly icon: string
  /** A group of Settings by its id (`integrations`, `workspace`, `agents`, …), or the label of a new one. */
  readonly group?: string
  load(): ShellExtensionSettingsContent | Promise<ShellExtensionSettingsContent>
  action?(detail: MnSettingsActionDetail): void | Promise<void>
  toggle?(detail: MnSettingsToggleChangeDetail): void | Promise<void>
  select?(detail: MnSettingsSelectChangeDetail): void | Promise<void>
  /** Call back when `load` would answer something else. */
  subscribe?(changed: () => void): () => void
  /** Draws what the page's rows cannot say, under them, while the section is open. Returns its teardown. */
  mount?(host: HTMLElement): void | (() => void)
}

export interface ShellExtensionHost {
  addRoute(route: ShellExtensionRoute): void
  addFace(face: ShellExtensionFace): void
  addCommands(commands: readonly ShellExtensionCommand[]): void
  addSettingsSection(section: ShellExtensionSettingsSection): void
}

/** An extension package's entry module. */
export interface ShellExtension {
  /** Names it, and what it adds. Without it the first route does. */
  readonly id?: string
  register(host: ShellExtensionHost): void
}

const ROUTE_ID = /^[a-z][a-z0-9-]{0,31}$/
const routes = new Map<string, ShellExtensionRoute>()
const faces = new Map<string, ShellExtensionFace>()
const commands = new Map<string, { readonly extension: string; readonly command: ShellExtensionCommand }>()
const sections = new Map<string, ShellExtensionSettingsSection>()

/** The host one extension is given. It is closed when that extension's `register` returns. */
function openHost(declared: string | undefined): { readonly host: ShellExtensionHost; close(): void } {
  let id = declared
  let open = true
  const named = (): string => id ? `Shell extension "${id}"` : 'A shell extension'
  const only = (what: string): void => {
    if (!open) throw new Error(`${named()}: ${what} was added after boot; add it inside register(host)`)
  }
  const claim = (what: string, name: string, taken: ReadonlyMap<string, unknown>): void => {
    only(`${what} "${name}"`)
    if (!id) throw new Error(`A shell extension must export its id, or add its route, before ${what} "${name}"`)
    if (!name.startsWith(`${id}.`) || name.length === id.length + 1) throw new Error(`${named()}: ${what} "${name}" must start "${id}."`)
    if (taken.has(name)) throw new Error(`${named()}: ${what} "${name}" is registered twice`)
  }
  return {
    close() { open = false },
    host: {
      addRoute(route) {
        only(`route "${route.id}"`)
        if (!ROUTE_ID.test(route.id)) throw new Error(`Shell extension route id "${route.id}" must match ${ROUTE_ID}`)
        if (routes.has(route.id)) throw new Error(`Shell extension route "${route.id}" is registered twice`)
        id ??= route.id
        routes.set(route.id, route)
      },
      addFace(face) {
        const { faceId, resourceAdapterId } = face.registration
        claim('face', faceId, faces)
        if (!resourceAdapterId.startsWith(`${id}.`)) {
          throw new Error(`${named()}: face "${faceId}" reads through "${resourceAdapterId}", which must start "${id}."`)
        }
        faces.set(faceId, face)
      },
      addCommands(added) {
        for (const command of added) {
          claim('command', command.id, commands)
          commands.set(command.id, { extension: id!, command })
        }
      },
      addSettingsSection(section) {
        claim('settings section', section.id, sections)
        sections.set(section.id, section)
      },
    },
  }
}

/** Register the build's extensions. A module without `register` is refused loudly, never skipped. */
export function registerShellExtensions(extensions: readonly unknown[]): void {
  for (const extension of extensions) {
    const { register, id } = (extension ?? {}) as Partial<ShellExtension>
    if (typeof register !== 'function') throw new Error('A shell extension module must export register(host)')
    if (id !== undefined && !ROUTE_ID.test(id)) throw new Error(`Shell extension id "${id}" must match ${ROUTE_ID}`)
    const { host, close } = openHost(id)
    try { register(host) } finally { close() }
  }
}

export function shellExtensionRoute(id: string): ShellExtensionRoute | undefined {
  return routes.get(id)
}

export function shellExtensionRoutes(): readonly ShellExtensionRoute[] {
  return [...routes.values()]
}

export function shellExtensionFace(faceId: string): ShellExtensionFace | undefined {
  return faces.get(faceId)
}

export function shellExtensionFaces(): readonly ShellExtensionFace[] {
  return [...faces.values()]
}

export function shellExtensionSettingsSections(): readonly ShellExtensionSettingsSection[] {
  return [...sections.values()]
}

export function isShellExtensionCommand(id: string): boolean {
  return commands.has(id)
}

/** Two writings of one chord compare equal: `Shift+Mod+y` and `Mod+Shift+Y`. */
const chord = (shortcut: string): string => shortcut.toLowerCase().split('+').sort().join('+')

/**
 * Put the extensions' commands in the shell's registry, after the shell's own. `services` is asked when one is run, for
 * the page that is open then. `keys`: chords that no command carries.
 */
export function addShellExtensionCommands(registry: CommandRegistry, services: () => ShellServices, keys: readonly string[] = []): void {
  const held = new Map<string, string>(keys.map(key => [chord(key), 'the shell']))
  for (const { id, shortcut } of registry.getAll()) if (shortcut) held.set(chord(shortcut), `"${id}"`)
  for (const { extension, command } of commands.values()) {
    if (registry.get(command.id)) throw new Error(`Shell extension "${extension}": command "${command.id}" is the shell's already`)
    const holder = command.shortcut && held.get(chord(command.shortcut))
    if (holder) throw new Error(`Shell extension "${extension}": the key ${command.shortcut} of "${command.id}" belongs to ${holder}`)
    if (command.shortcut) held.set(chord(command.shortcut), `"${command.id}"`)
    // Its words are getters, which follow the language: they are copied as they are.
    registry.register(Object.defineProperties({}, {
      ...Object.getOwnPropertyDescriptors(command),
      run: { value: (context: CommandContext) => command.run(context, services()), enumerable: true },
    }) as Command)
  }
}

/** Forget every registration (tests only: a build registers once, at boot). */
export function resetShellExtensions(): void {
  routes.clear()
  faces.clear()
  commands.clear()
  sections.clear()
}
