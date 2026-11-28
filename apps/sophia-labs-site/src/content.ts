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

export const SITE_NAME = 'Sophia Labs'
export const PAGE_TITLE = 'Sophia Labs: a local knowledge graph for you and your agents'
export const PAGE_DESCRIPTION = 'Install sophia with one command: a local-first knowledge graph engine, its app in your browser, and MCP tools for your agents, all on your own machine.'
