/** The words of both pages that are not in front.ts and tools.ts. The examples
 * exercise the reader in this repository. Claims about the downloads refer to
 * the published releases in site.config.json: see DEPLOY.md for their checks. */
export const SITE_NAME = 'Sophia Labs'

/** The day the words were last revised, and the published versions they describe. */
export const REVISED = '25 December 2026'
/** links.desktop in site.config.json names the same version (the tests hold them together). */
export const DESKTOP_VERSION = '0.1.0'
export const ENGINE_VERSION = '0.1.4'

/** The director's interim form. The owner asked for a line to cite; its form is hers to change. */
export const CITATION = `Sophia Labs. Sophia (desktop app, version ${DESKTOP_VERSION}). December 2026. https://sophia-labs.com/`

export const HERO = {
  kicker: 'A workspace for historians and editors',
  headline: 'Footnotes',
  continuation: 'you can query.',
  lede: 'Sophia’s reader keeps a passage together with its citation, as data: the edition, and the page or line where the source gives one. It compares two passages word by word, and follows a correspondent through a set of letters. A colleague who loads the same files can check a finding against them. The reader runs in your browser and uploads nothing.',
  small: `The desktop app is a separate program: a local editor, graph and chat. Version ${DESKTOP_VERSION}, for macOS, Windows and Linux, is a preview, not yet signed, and does not include the reader. Its files are kept in a folder on your computer. Chat, once you give it a model key, sends what you ask, and what the model reads to answer, to the model provider.`,
} as const

export const PAGES = {
  front: {
    path: '/',
    title: 'Sophia Labs: footnotes you can query',
    description: 'For historians and editors. Compare two passages, follow a correspondence, and pass on a finding with its sources. Runs in the browser, or offline from one file.',
  },
  tools: {
    path: '/tools/',
    title: 'Tools: Sophia Labs',
    description: 'The Sophia desktop app, command-line tools and engine: versions, installation, first run and known faults.',
  },
} as const
export type PageName = keyof typeof PAGES

/** Under the command: what the platform list in install.sh supports, and what it refuses. */
export const INSTALL_NOTES = {
  platforms: 'They run on Linux and macOS, on x86_64 and arm64.',
  verify: 'The script checks the download against the release’s SHA256SUMS before unpacking it, and installs nothing on a mismatch. It installs into ~/.local/bin, without sudo.',
} as const

/** The first run of an unsigned build, from the release notes of app-v0.1.0. HTML. */
export const DESKTOP_RUN: readonly (readonly [string, string])[] = [
  ['macOS', 'Version 11 or later, Apple silicon or Intel. The first time, right-click Sophia, choose Open, then Open again. On macOS 15 and later, if it is refused: System Settings, Privacy &amp; Security, Open Anyway. If macOS says that Sophia “is damaged”, run this once in Terminal: <code>xattr -dr com.apple.quarantine /Applications/Sophia.app</code>'],
  ['Windows', 'x86_64. At the SmartScreen warning choose More info, then Run anyway. Quitting on Windows ends the engine at once, without its final save to disk.'],
  ['Linux', 'x86_64 and arm64, with glibc 2.35 or newer, WebKitGTK 4.1 and OpenSSL 3 (Ubuntu 22.04, Debian 12, Fedora 36, or later). Make the AppImage executable, or install the .deb.'],
  ['Checksums', 'The release page lists every file in SHA256SUMS.'],
]

export interface Step {
  readonly title: string
  readonly command: string
  readonly body: string
}

/** What happens next, in three steps. */
export const NEXT_STEPS: readonly Step[] = [
  {
    title: 'The engine',
    command: 'sophia up',
    body: 'Starts the engine for this home and prints a link that opens it in a browser. The first time, it fetches the engine and checks it against the release’s checksums.',
  },
  {
    title: 'A graph for experiments',
    command: 'sophia graph new notes --title Notes',
    body: 'A graph holds documents and RDF statements. `sophia graph use notes` makes this one the default.',
  },
  {
    title: 'An agent, if you want one',
    command: 'sophia connect claude --skill --tools daily --days 1',
    body: 'Gives the agent editor access to the whole of this home for one day, and writes the MCP configuration, with its token, and a skill into this folder. Keep the folder private. The shorter tool list is not a permission: it does not limit what the token allows.',
  },
]

/** Which config link a brochure points at (see SiteLinks in config.ts). */
export type LinkKey = 'cli' | 'engine' | 'app' | 'desktop' | 'vehicle' | 'compute' | 'grapevine'

export interface Brochure {
  /** The section's anchor. */
  readonly id: string
  /** The name the public README uses. */
  readonly name: string
  /** A short name for the navigation. */
  readonly navLabel: string
  /** What it is, in one sentence. */
  readonly what: string
  /** What you do with it, in two or three (none where nothing is usable yet). */
  readonly use?: string
  /** One real command, shown with a copy button (none where no command is true today). */
  readonly command?: string
  /** What the command does: the caption of its box, so one line on a 320 px phone. */
  readonly commandNote?: string
  /** core: part of what the install gives you; service: a service beside the engine, on your own keys. */
  readonly group: 'core' | 'service'
  /** What you bring for it (services only), e.g. a model provider key. */
  readonly bring?: string
  /** The state line, true today. site.config.json `states.<id>` replaces it; for the CLI, `releasedState` does once `releaseVersion` is set. */
  readonly state: string
  readonly releasedState?: (version: string) => string
  /**
   * The words for the day it ships, true then and not before. site.config.json
   * `states.<id>: "bundled"` switches to them (and to their state line).
   */
  readonly bundled?: Pick<Brochure, 'what' | 'use' | 'bring' | 'state'>
  readonly link: LinkKey
  /** The link's words. */
  readonly linkLabel: string
}

/**
 * The components, in the order a person meets them. Sources: the READMEs of
 * sophia-mcp, gardend, shrubbery, vehicle and choreograph, the `sophia`
 * command manifest (`sophia commands --json`), and the release manifests.
 */
export const BROCHURES: readonly Brochure[] = [
  {
    id: 'cli',
    group: 'core',
    name: 'sophia',
    navLabel: 'CLI',
    what: 'The command line: it starts the engine, works with graphs and documents, and connects agents.',
    use: 'It reads, writes and searches documents and runs SPARQL. It backs up a graph and restores it in another home (with engine 0.1.4, stop the engine first: `sophia down`), and returns to an earlier version of a document with `sophia doc history` and `sophia doc restore`. `sophia doctor` lists what is wrong with a setup. Every command takes `--json` except `sophia mcp` and `sophia mcp update`. `sophia find` searches the text of your documents; with `--semantic` it adds the engine’s semantic index.',
    command: 'sophia find heron',
    commandNote: 'Searches your documents',
    state: 'Pre-release: sophia is not yet in a published release. The install command above works from its first release.',
    releasedState: (version) => `Released: sophia ${version}, for Linux and macOS.`,
    link: 'cli',
    linkLabel: 'sophia-labs/sophia-mcp',
  },
  {
    id: 'desktop',
    group: 'core',
    name: 'Sophia, the desktop app',
    navLabel: 'Desktop',
    what: 'The app holds the engine, the editor, chat and Sophia Compute in one window. It does not include the reader. Your data is in `~/sophia`, or in the `sophia` folder of your user folder on Windows, unless the engine already uses another Sophia folder on this computer. It needs no account.',
    use: 'It is not signed yet, so macOS and Windows will warn you the first time you open it. Chat needs a model key of your own, and sends what you ask, and what the model reads, to the provider of that key. Reading scans needs Tesseract on your computer.',
    state: `Preview: Sophia ${DESKTOP_VERSION}, unsigned, for macOS, Windows and Linux.`,
    link: 'desktop',
    linkLabel: `Download Sophia ${DESKTOP_VERSION}`,
  },
  {
    id: 'engine',
    group: 'core',
    name: 'Garden, the engine',
    navLabel: 'Engine',
    what: 'The engine keeps documents, files and RDF statements in a folder on your machine and answers SPARQL over them.',
    use: '`sophia up` starts it. It is kept in `~/.local/share/sophia-cli/engines`, on a Mac in `~/Library/Application Support/sophia-cli/engines`, and is not on your PATH. It serves the app, a REST API and an MCP endpoint on 127.0.0.1. Its semantic index is computed on your machine, by a model it downloads when you ask for it. It looks for a newer release at most once a day, unless `GARDEN_NO_UPDATE_CHECK=1` is set.',
    command: 'sophia status',
    commandNote: 'Names the engine in use',
    state: `Released: version ${ENGINE_VERSION}, for Linux and macOS (x86_64 and arm64). Its archives carry the app and its services beside the engine.`,
    link: 'engine',
    linkLabel: 'sophia-labs/gardend',
  },
  {
    id: 'app',
    group: 'core',
    name: 'The Sophia app',
    navLabel: 'App',
    what: 'An editor for documents, a graph of how they link, and whiteboards, in a browser.',
    use: '`sophia up` prints a link to it. The link carries the key to your data, so anyone who has the whole link can open it. The key is printed only to a terminal, unless you ask for it.',
    command: 'sophia open',
    commandNote: 'Opens it in your browser',
    state: 'Served by the engine from version 0.1.2, and inside the desktop app.',
    link: 'app',
    linkLabel: 'sophia-labs/shrubbery',
  },
  {
    id: 'mcp',
    group: 'core',
    name: 'MCP for agents',
    navLabel: 'MCP',
    what: '`sophia mcp` serves a graph to an agent over MCP, on stdio.',
    use: '`sophia connect` writes an agent’s MCP configuration with a token of its own, and can add a skill generated from the command list. With `--tools daily` the agent sees about ten tools instead of about 134. A token can be held to one graph, one role and a lifetime; it is shown once.',
    command: 'sophia token new --label agent --role editor --graph notes --expires 12h',
    commandNote: 'One graph, for twelve hours',
    state: 'In the same download as the CLI.',
    link: 'cli',
    linkLabel: 'sophia-labs/sophia-mcp',
  },
  {
    id: 'vehicle',
    group: 'service',
    name: 'Vehicle',
    navLabel: 'Vehicle',
    what: 'Vehicle carries conversations with a Sophia agent: from the chat panel, or from a terminal, Neovim or another agent with the `vehicle` command, which is installed separately.',
    use: 'One person or agent drives a session at a time; messages from others are let in, held or refused. Each conversation is written to a document in its graph, where it can be read, searched and linked.',
    state: 'Ships with the engine, and starts with it when Node.js is on the PATH. It cannot answer until it has a model key.',
    bring: 'Your own model provider key (an OpenRouter key, kept by the engine) and Node.js 22.19 or later.',
    link: 'vehicle',
    linkLabel: 'sophia-labs/vehicle',
  },
  {
    id: 'compute',
    group: 'service',
    name: 'Sophia Compute',
    navLabel: 'Compute',
    what: 'Sophia Compute runs workflows whose steps are programs and agents, over a graph.',
    use: 'A workflow is a script. Its agent steps read and write the graph through the engine’s tools and never hold a model key. Workflows start from the engine’s MCP tools or its local API. To turn it on, run `gardend service enable choreograph --profile` and the path of your home. `gardend` is the engine’s own program, in the folder named under Garden above.',
    state: 'Ships with the engine from 0.1.4. It does not start with the engine until you enable it.',
    bring: 'Your own model provider key (an OpenRouter key, the same one chat uses) and Node.js 22.19 or later.',
    link: 'compute',
    linkLabel: 'sophia-labs/choreograph',
  },
  {
    id: 'grapevine',
    group: 'service',
    name: 'Grapevine',
    navLabel: 'Grapevine',
    what: 'Grapevine, Sophia’s chat edge, is built and tested against Zulip as a hosted edge; the local version, with its own Matrix server running beside the engine, is in progress.',
    bring: 'A model provider key: the agent that answers runs in Sophia Compute, on Compute’s key.',
    state: 'Not yet in the engine bundle.',
    bundled: {
      what: 'Grapevine is a place to chat with your agents: a Matrix server that runs on your own machine beside your Sophia, so you can talk to them from the Matrix client you already use.',
      use: 'Messages in the rooms you choose become memory in your graph, and an agent you mention answers in the thread, thinking with your graph. Sophia runs the server and sets it up for you.',
      bring: 'A model provider key: the agent that answers runs in Sophia Compute, on Compute’s key.',
      state: 'In the engine bundle, off until you turn it on.',
    },
    link: 'grapevine',
    linkLabel: 'sophia-labs/grapevine',
  },
]

/** The services group: what it is, and what BYOK means, said once. */
export const SERVICES_INTRO = {
  title: 'Services',
  body: 'These run beside the engine. Chat starts with it; Sophia Compute waits until you enable it. Each uses a model key you supply: bring your own key (BYOK). What a model reads is sent to the provider of that key.',
  badge: 'BYOK',
} as const

