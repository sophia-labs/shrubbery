/**
 * content.ts — the words on the page. Every claim here is backed by a
 * repository README, the `sophia` command manifest (`sophia commands --json`)
 * or the install script itself; the proposal lists where each comes from.
 *
 * Nothing here says or implies a hosted service: this is software a person
 * installs and runs on their own machine.
 */

export interface HeroCopy {
  readonly headline: string
  readonly lede: string
}

/** Hero variants for the owner to choose between; `HERO` is the one shown. */
export const HERO_VARIANTS = {
  a: {
    headline: 'A knowledge graph that lives on your computer.',
    lede: 'Sophia keeps your documents and the connections between them in one home on your own machine, and gives you and your agents the same tools to read and write it.',
  },
  b: {
    headline: 'Your notes, their links and your agents, in one local home.',
    lede: 'One command installs sophia. It starts a local engine that holds documents and RDF together, opens them in your browser, and serves them to agents over MCP.',
  },
  c: {
    headline: 'Install one command. Get a graph you and your agents share.',
    lede: 'Documents, links and SPARQL in a home on your own disk. No account, no server to run for anyone else.',
  },
} as const satisfies Record<string, HeroCopy>

export const HERO: HeroCopy = HERO_VARIANTS.a

/** Under the command: what the platform list in install.sh supports, and what it refuses. */
export const INSTALL_NOTES = {
  platforms: 'Pre-release. Linux and macOS, on x86_64 and arm64.',
  verify: 'The script checks the download against the release’s SHA256SUMS before unpacking it, and installs nothing on a mismatch. It installs sophia and sophia-mcp into ~/.local/bin, without sudo.',
} as const

export interface Step {
  readonly title: string
  readonly command: string
  readonly body: string
}

/** What happens next, in three steps. */
export const NEXT_STEPS: readonly Step[] = [
  {
    title: 'Start your home',
    command: 'sophia up',
    body: 'Starts the engine for your home and prints a link to open it in a browser. The first time, it fetches the engine and checks it against the release’s checksums.',
  },
  {
    title: 'Make a graph',
    command: 'sophia graph new notes --title Notes',
    body: 'A graph holds documents and the triples between them. Write with sophia doc write, search with sophia find, ask with sophia query.',
  },
  {
    title: 'Give an agent the same graph',
    command: 'sophia connect claude --skill --tools daily',
    body: 'Mints a token, writes the agent’s MCP configuration and a generated skill, and serves a small daily set of tools instead of the full list.',
  },
]

/** Measured, not estimated (the proposal names the measurement). */
export const MEASURED = 'Measured on a machine with nothing installed: 2.3 seconds from install to a first graph with an engine already present, about 9 seconds when the engine is fetched.'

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
  /** What the command does, or the one fact shown when there is no command. */
  readonly commandNote?: string
  /** core: part of what the install gives you; service: a service of the engine you turn on, on your own keys. */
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
    what: 'One command for your Sophia: it starts the engine for your home, works with graphs and documents, and connects agents.',
    use: 'Write, read and search documents from the shell, run SPARQL, and pipe one note into another. Back a graph up whole and restore it in another home, bring back an earlier version of a note with sophia doc history and sophia doc restore, and ask sophia doctor what is wrong with a setup. Every verb answers in JSON with --json.',
    command: 'sophia find heron',
    commandNote: 'Searches the text of your documents; --semantic adds the engine’s semantic index.',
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
    what: 'Everything in one app of its own: the engine, the editor, chat and Sophia Compute, in a window on your desktop, with your data in ~/sophia on your machine.',
    use: 'Download it for macOS, Windows or Linux and open it. It is not signed yet, so the first time you open it: on macOS, right-click it and choose Open; on Windows, choose More info, then Run anyway; on Linux, make the AppImage executable, or install the .deb.',
    commandNote: 'macOS for Apple silicon and Intel, Windows on x86_64, Linux on x86_64 and arm64; each download is listed with its SHA-256.',
    state: 'Preview: Sophia 0.1.0, unsigned, for macOS, Windows and Linux.',
    link: 'desktop',
    linkLabel: 'Download Sophia 0.1.0',
  },
  {
    id: 'engine',
    group: 'core',
    name: 'Garden, the engine',
    navLabel: 'Engine',
    what: 'Garden is a local-first knowledge graph engine: notes, documents, files, RDF triples and a SPARQL store, in a profile directory on your own machine.',
    use: 'You seldom start it yourself: sophia up runs it for your home. It serves the Sophia app to your browser, a REST API and an MCP endpoint on 127.0.0.1, and a semantic index of your blocks computed on your machine.',
    command: 'gardend --version --json',
    commandNote: 'Prints its name, version and storage format as JSON.',
    state: 'Pre-release: version 0.1.4 is published for Linux and macOS (x86_64 and arm64). Its archives carry the app and its services beside the engine.',
    link: 'engine',
    linkLabel: 'sophia-labs/gardend',
  },
  {
    id: 'app',
    group: 'core',
    name: 'The Sophia app',
    navLabel: 'App',
    what: 'The app is your Sophia in a browser: an editor for your documents, the graph of how they link, and whiteboards.',
    use: 'sophia up prints a link; open it and your graphs are there. The link carries your home’s key, so the page answers only to you; sophia up shows the key only on a terminal, unless you ask for it.',
    command: 'sophia open',
    commandNote: 'Brings the engine up and opens the link in your browser.',
    state: 'Served by the engine from version 0.1.2, and inside the desktop app.',
    link: 'app',
    linkLabel: 'sophia-labs/shrubbery',
  },
  {
    id: 'mcp',
    group: 'core',
    name: 'MCP for agents',
    navLabel: 'MCP',
    what: 'sophia mcp serves your graph to an agent over MCP, on stdio.',
    use: 'sophia connect writes an agent’s MCP configuration with a token of its own, and can add a skill generated from the command list. With --tools daily the agent sees about ten tools instead of about 134. A token can be held to one graph, one role and a lifetime.',
    command: 'sophia token new --label agent --role editor --graph notes --expires 12h',
    commandNote: 'A token for one agent: editor on one graph, for twelve hours, shown once.',
    state: 'The standalone sophia-mcp server has published releases (0.6.2 is the latest). sophia mcp, the daily profile and sophia connect come with the CLI’s first release.',
    link: 'cli',
    linkLabel: 'sophia-labs/sophia-mcp',
  },
  {
    id: 'vehicle',
    group: 'service',
    name: 'Vehicle',
    navLabel: 'Vehicle',
    what: 'Vehicle is how people and agents talk to a Sophia agent through one surface: the chat panel, a terminal room, Neovim, or another agent.',
    use: 'A session has one driver at a time. Anyone else on the graph can send a chime, which the room lets in, holds for the driver, or refuses. Sessions outlive any process, can be forked or cloned, and each conversation is written to a document in its graph, where it can be read, searched and linked.',
    command: 'sophia chat sessions',
    commandNote: 'The chat sessions on the graph, through the vehicle client.',
    state: 'Ships with the engine as a service, off until you turn it on.',
    bring: 'Your own model provider key (an OpenRouter key, kept by the engine) and Node.js 22.19 or later.',
    link: 'vehicle',
    linkLabel: 'sophia-labs/vehicle',
  },
  {
    id: 'compute',
    group: 'service',
    name: 'Sophia Compute',
    navLabel: 'Compute',
    what: 'Sophia Compute runs workflows whose steps are programs and agents, against a Sophia graph.',
    use: 'A workflow is a small script: its phases and inputs, then its steps. Agent steps read and write the graph through the engine’s tools, and never hold a model key: every model call goes through the host. Start a workflow from the engine’s MCP tools or its local API, and follow it as it runs.',
    command: 'gardend service enable choreograph',
    commandNote: 'Starts Sophia Compute with the engine from now on.',
    state: 'Ships with the engine from 0.1.4 as a service, off until you turn it on.',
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
  title: 'Services you turn on',
  body: 'These run beside the engine and stay off until you turn them on. Each works with keys you supply yourself: bring your own key (BYOK).',
  badge: 'BYOK',
} as const

export const SITE_NAME = 'Sophia Labs'
export const PAGE_TITLE = 'Sophia Labs: a local knowledge graph for you and your agents'
export const PAGE_DESCRIPTION = 'Install sophia with one command: a local-first knowledge graph engine, its app in your browser, and MCP tools for your agents, all on your own machine.'
