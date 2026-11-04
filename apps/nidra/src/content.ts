/**
 * content.ts — the words of nidra.computer, as the source the `nidra-site`
 * graph is built from (scripts/build-graph.mts writes public/graph/*.nt).
 *
 * The site never reads this module: it reads the graph. This is where a person
 * edits the words (or a graph editor edits the triples and this file follows).
 * Kept literal: what Nidra is and does today, nothing it does not.
 *
 * Copy that must survive from the launch page, exactly: the name, the
 * description paragraph, "Coming soon", the contact line and the legal line.
 * tests/graph.test.ts holds them to it.
 */

/** When these words were last changed (the graph fossils' capture time). */
export const CONTENT_REVISION = '2026-11-03T18:00:00.000Z'

/** The legal line, exactly as the launch page carried it. Code-owned: every page prints it. */
export const LEGAL_LINE = 'Nidra is built on NVIDIA Auto Ontology (Apache-2.0). Sophia Labs is not affiliated with NVIDIA.'

export interface ProductContent {
  readonly title: string
  /** The home page's opening line, beside the one Download button. */
  readonly pitch: string
  /** The hero button's label, and where it goes. */
  readonly cta: string
  readonly ctaHref: string
  /** Under the button: where it runs. */
  readonly platformNote: string
  readonly tagline: string
  readonly description: string
  readonly status: string
  readonly statusNote: string
  readonly contactLabel: string
  readonly contactEmail: string
  readonly contactSubject: string
  readonly legal: string
  readonly copyright: string
  /** The engine's public source (the fork). */
  readonly source: string
  /** The "What Nidra is" block's one line about licensing (inline format). */
  readonly licenseNote: string
}

export interface PageContent {
  readonly slug: string
  readonly path: string
  readonly title: string
  readonly navLabel: string
  readonly description: string
  readonly kicker?: string
  readonly lede?: string
}

export interface ItemContent {
  readonly title?: string
  readonly body?: string
  readonly icon?: string
  readonly code?: string
  readonly codeLabel?: string
  readonly language?: string
  readonly href?: string
  readonly hrefLabel?: string
}

export interface SectionContent {
  readonly slug: string
  readonly page: string
  readonly kicker?: string
  readonly title?: string
  readonly body?: string
  readonly items?: readonly ItemContent[]
}

export interface DownloadContent {
  readonly fileName: string
  readonly description: string
  /** What the file is and under which license, with the license text linked (inline format). */
  readonly license: string
  readonly bytes: number
  readonly sha256: string
}

export const PRODUCT: ProductContent = {
  title: 'Nidra',
  pitch: 'We made Auto Ontology nice, and truly a graph.',
  cta: 'Run Nidra',
  ctaHref: '/#run',
  platformNote: 'One command on macOS, Linux or Windows, with Docker Desktop.',
  tagline: 'The semantic layer for your warehouse.',
  description:
    'Connect a SQL warehouse and Nidra profiles its tables and columns, then compiles a semantic layer over them: a glossary of your business terms, what each column means, the joins that matter and named SQL for your metrics. Every customer gets an isolated knowledge graph that people and agents can read, correct and extend. Ask a question in plain language and you get the answer with the SQL behind it, and your Claude, Cursor or in-house agents can sign in to the same layer over MCP.',
  status: 'Coming soon',
  statusNote: 'The local edition runs on your own machine today, with one command. Hosted Nidra is coming soon.',
  contactLabel: 'Early access and questions:',
  contactEmail: 'vera@sophia-labs.com',
  contactSubject: 'Nidra',
  legal: LEGAL_LINE,
  copyright: '© 2026 Sophia Labs',
  source: 'https://github.com/sophia-labs/nidra',
  licenseNote: 'The Nidra engine is open source under the Apache License 2.0; its source is on GitHub: [sophia-labs/nidra](https://github.com/sophia-labs/nidra).',
}

export const PAGES: readonly PageContent[] = [
  {
    slug: 'home',
    path: '/',
    title: 'Nidra',
    navLabel: 'Nidra',
    description: 'Nidra: the semantic layer for your SQL warehouse. Run the local edition with one command today; hosted Nidra is coming soon.',
  },
  {
    slug: 'how-it-works',
    path: '/how-it-works',
    title: 'How it works',
    navLabel: 'How it works',
    description: 'How Nidra works: catalog, glossary, agent and MCP, over one Sophia graph.',
    kicker: 'How it works',
    lede: 'Four stages, one graph. Each stage reads what the one before it wrote, and everything it writes stays in the graph.',
  },
  {
    slug: 'run-locally',
    path: '/run-locally',
    title: 'Run it locally',
    navLabel: 'Run it locally',
    description: 'Run Nidra on your own machine with one command: one container with gardend, the engine and the Sophia UI.',
    kicker: 'Run it locally',
    lede: 'One container: gardend holds the graph and serves the Sophia UI, the engine answers on port 3001, and the ingestion service catalogues your warehouse. It needs Docker and a model key.',
  },
  {
    slug: 'download',
    path: '/download',
    title: 'Advanced',
    navLabel: 'Advanced',
    description: 'Run Nidra with Docker Compose from two files: the engine source with its compose file, and the gardend image.',
    kicker: 'Advanced',
    lede: 'The one command is the whole install. If you would rather run the parts yourself, here is the same Nidra as a Docker Compose project, from two files under two licenses.',
  },
]

export const DOWNLOADS: readonly DownloadContent[] = [
  {
    fileName: 'nidra-local-20261103.tar.gz',
    description: 'The engine source and compose.nidra.yaml: the semantic layer, the text-to-SQL agent, the ingestion service and the Chinook sample.',
    license: 'The Nidra engine, [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), built on NVIDIA Auto Ontology (Sophia Labs is not affiliated with NVIDIA).',
    bytes: 11581371,
    sha256: 'b086192493cdea083400bd80668f92d3c879ee3473f7f98221538948b90b8287',
  },
  {
    fileName: 'nidra-gardend-20261103.tar.gz',
    description: 'The gardend image for docker load: the Sophia engine with ONNX Runtime and the multilingual-e5-small embedding model built in. Includes the embedding model; works offline.',
    license: 'The Sophia engine (gardend) image, [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/); commercial use by arrangement with Sophia Labs. It includes ONNX Runtime ([MIT](https://github.com/microsoft/onnxruntime/blob/main/LICENSE)) and the multilingual-e5-small embedding model ([MIT](https://huggingface.co/intfloat/multilingual-e5-small), intfloat).',
    bytes: 365117235,
    sha256: 'b22ca56c718de6e789cb749a0ac11cf29f950df7f466aeec4a12350e28509dd2',
  },
]

/** The checksum file beside the downloads (it is itself a download). */
export const CHECKSUMS_FILE = 'SHA256SUMS-20261103.txt'

const ENV_STEP = [
  'cp .env.example .env',
  '# In .env, set DEFAULT_MODELS_ENDPOINT, DEFAULT_MODELS_API_KEY and DEFAULT_MODELS_MODEL',
  '# to any OpenAI-compatible chat model (OpenRouter works; no embedding endpoint is needed),',
  '# and GARDEND_TOKEN to a long random string (for example: openssl rand -hex 32).',
].join('\n')

const START_STEP = [
  '# builds the engine image on first run',
  'docker compose -f compose.nidra.yaml up -d',
  'curl -s http://127.0.0.1:3001/api/health',
].join('\n')

const UNPACK_STEP = 'tar xzf nidra-local-20261103.tar.gz && cd nidra-local-20261103'

/** The one container, by hand (what install.sh and install.ps1 run). */
const DOCKER_RUN = [
  'docker run -d --name nidra --restart unless-stopped \\',
  '  -p 127.0.0.1:8086:8086 -p 127.0.0.1:3001:3001 -v nidra:/data \\',
  '  -e OPENROUTER_API_KEY=sk-or-... ghcr.io/sophia-labs/nidra',
  'docker exec nidra nidra url',
].join('\n')

const ASK_STEP = [
  "curl -s -X POST http://127.0.0.1:3001/api/chat/completions \\",
  "  -H 'content-type: application/json' -H 'x-auto-ontology-user-id: me' \\",
  `  -d '{"question": "How many tracks did each artist sell last year?"}'`,
].join('\n')

export const SECTIONS: readonly SectionContent[] = [
  // ── Home ───────────────────────────────────────────────────────────────────
  {
    slug: 'home-gardend',
    page: 'home',
    kicker: 'The graph',
    title: 'What the graph is, for people who do not care about graphs',
    body: [
      'Auto Ontology started with Neo4j and ported to Postgres; we keep it inside something richer than Neo4j, and even richer than most RDF graphs.',
      'The catalog was always a graph: databases contain schemas, schemas contain tables, tables contain columns, columns point at each other through foreign keys and joins, and a glossary term points at the columns that represent it and the SQL that computes it. What changed is where it is kept.',
    ].join('\n\n'),
    items: [
      {
        icon: 'network',
        title: 'First: Neo4j',
        body: 'Where Auto Ontology began. Its catalog is a labeled property graph: nodes for databases, schemas, tables, columns, SQL statements and analyses; edges for contains, foreign key, join, union and has-sql.',
      },
      {
        icon: 'table',
        title: 'Then: Postgres',
        body: 'Where NVIDIA moved it. The same graph became Postgres tables, and NVIDIA kept a golden file that captures every read of that graph, to check the port.',
      },
      {
        icon: 'nidra',
        title: 'Now: gardend',
        body: 'Where Nidra keeps it. The same graph, row for row, as RDF in [gardend](https://github.com/sophia-labs/gardend), the Sophia engine: a direct mapping of the 33 tables, where a row is a resource, a column is a property and a foreign key is a link. NVIDIA’s own golden captures pass identically against it: 1,068 reads. The glossary, the SQL attributes and the vector index are in the same graph; there is no Postgres.',
      },
    ],
  },
  {
    slug: 'home-gardend-more',
    page: 'home',
    title: 'What gardend is',
    body: '[gardend](https://github.com/sophia-labs/gardend) is an RDF graph store: Oxigraph inside, SPARQL 1.1, named graphs. It runs as one process per graph, local-first, and the graph lives in a folder you can copy. On top of the RDF it holds things most RDF stores do not:',
    items: [
      { title: '`find`', body: 'Search over every entity by meaning and by words, in any language, with the model inside. No API.' },
      { title: 'Shared documents', body: 'Several people and agents can edit the same document at once (a CRDT).' },
      { title: 'Emporium', body: 'A correction is recorded with who said it and when, and its lineage. A disagreement is two heads, not a lost update.' },
      { title: 'Wires, comments and valuations', body: 'On any object. They survive a re-ingest.' },
      { title: 'Restore points', body: 'For documents.' },
      { title: 'Memory', body: 'Agents can recall from a paraphrase.' },
      { title: 'MCP', body: 'Claude or any agent reads and writes the same graph.' },
    ],
  },
  {
    slug: 'home-run',
    page: 'home',
    kicker: 'Run Nidra',
    title: 'One command',
    body: [
      'Needs Docker Desktop (macOS, Linux or Windows).',
      'Any OpenAI-compatible key works. `OPENROUTER_API_KEY` is the one-variable case. For DeepSeek, pass `DEFAULT_MODELS_ENDPOINT=https://api.deepseek.com/v1`, `DEFAULT_MODELS_API_KEY` and `DEFAULT_MODELS_MODEL=deepseek-v4-pro`.',
      'The first start catalogues the Chinook sample and compiles its glossary: a few minutes.',
      'The image is about 730 MB to pull, x86-64; on Apple Silicon, Docker Desktop runs it through emulation.',
      'It includes the Sophia UI with the Nidra screens and the embedding model. After the pull, only the model calls need the network.',
      'The image bundles the engine ([Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)), gardend ([PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/)), ONNX Runtime ([MIT](https://github.com/microsoft/onnxruntime/blob/main/LICENSE)) and multilingual-e5-small ([MIT](https://huggingface.co/intfloat/multilingual-e5-small)).',
      'Prefer Docker Compose and two files? See [Advanced](/download).',
    ].join('\n\n'),
    items: [
      {
        title: 'macOS and Linux',
        body: 'It asks for your OpenRouter key, starts Nidra and opens it in your browser. Run it again to update; your data stays.',
        codeLabel: 'Terminal',
        language: 'sh',
        code: 'curl -fsSL https://nidra.computer/install.sh | sh',
      },
      {
        title: 'Windows',
        body: 'It asks for your OpenRouter key, starts Nidra and opens it in your browser. Run it again to update; your data stays.',
        codeLabel: 'PowerShell',
        language: 'powershell',
        code: 'irm https://nidra.computer/install.ps1 | iex',
      },
      {
        title: 'Docker only',
        body: 'Then open the link the last command prints (`http://localhost:8086/nidra#key=…`). It carries your key, so keep it to yourself.',
        codeLabel: 'Terminal',
        language: 'sh',
        code: DOCKER_RUN,
      },
    ],
  },
  {
    slug: 'home-agent',
    page: 'home',
    kicker: 'The agent',
    title: 'Ask in plain language, get the SQL',
    body: [
      'The agent is Auto Ontology’s text-to-SQL agent, kept as it is. It finds the terms and columns a question is about, writes SQL in your warehouse’s dialect, runs it, and repairs the query when it fails. You get the answer, the rows and the SQL behind them.',
      'Its catalog reads go to the graph. Every one of them is graded against upstream’s own recorded answers for the same reads, so the agent sees the catalog it would have seen in Postgres.',
    ].join('\n\n'),
  },
  {
    slug: 'home-capabilities',
    page: 'home',
    kicker: 'What it does',
    title: 'What you get',
    items: [
      {
        icon: 'database',
        title: 'A catalog of any SQL warehouse',
        body: 'Postgres, Snowflake, Databricks, DuckDB, MySQL, Trino, ClickHouse or SQLite. The ingestion service profiles every table and column and sweeps again every `INGEST_INTERVAL_HOURS`.',
      },
      {
        icon: 'book-open',
        title: 'A glossary compiled from it',
        body: 'Business terms, what each column means, the joins that matter between tables, and SQL attributes: named SQL for your metrics, filed under the term they compute.',
      },
      {
        icon: 'terminal',
        title: 'Answers with their SQL',
        body: '`POST /api/chat/completions` streams the agent’s steps, then the answer, the rows and the SQL, so every number can be checked against your warehouse.',
      },
      {
        icon: 'network',
        title: 'One graph for people and agents',
        body: 'The catalog and glossary are RDF in gardend: query them with SPARQL, or attach the engine to your own Sophia app and keep them in a graph of yours.',
      },
    ],
  },
  {
    slug: 'home-waitlist',
    page: 'home',
    kicker: 'Hosted Nidra',
    title: 'Hosted Nidra is coming soon',
    body: 'A hosted semantic layer for your warehouse: a login, an isolated graph per customer, an MCP endpoint for your agents, backups and upgrades. Leave your email and we will tell you when it opens. We use this list for that and nothing else.',
  },

  // ── How it works ───────────────────────────────────────────────────────────
  {
    slug: 'how-pipeline',
    page: 'how-it-works',
    title: 'Catalog, glossary, agent, MCP',
    items: [
      {
        icon: 'database',
        title: 'Catalog',
        body: 'The ingestion service connects to your warehouse and profiles every table and column. It writes databases, schemas, tables, columns, keys and joins to the graph, and sweeps again on a schedule.',
      },
      {
        icon: 'book-open',
        title: 'Glossary',
        body: 'Semantic compilation reads the catalog with a chat model and writes the semantic layer: terms, what each column means, semantic foreign keys between tables, and SQL attributes, named SQL expressions under a term.',
      },
      {
        icon: 'terminal',
        title: 'Agent',
        body: 'A question in plain language goes to the text-to-SQL agent. It finds the terms and columns, writes SQL in your warehouse’s dialect, runs it, repairs it when it fails, and returns the answer, the rows and the SQL.',
      },
      {
        icon: 'plug',
        title: 'MCP',
        body: 'Hosted Nidra serves the same layer to your agents over MCP: `ask_question`, `check_answerable`, `search_terms`, `get_term`, `describe_table` and the rest of upstream’s read-only tools. The local edition serves the engine’s HTTP API on port 3001.',
      },
    ],
  },
  {
    slug: 'how-graph',
    page: 'how-it-works',
    kicker: 'Behind every stage',
    title: 'The Sophia graph',
    body: [
      'Every stage reads and writes one graph in gardend, the Sophia engine: one process owns the graph, keeps it in an embedded Oxigraph store, answers SPARQL, and keeps the vector index the agent searches (gardend’s `find`, with a local embedding model, so no embedding endpoint is needed).',
      'The RDF is a W3C Direct Mapping of Auto Ontology’s own catalog schema: a row becomes a resource, a column a property, a foreign key a link to the row it names. Because the mapping is derived from upstream’s schema, a column added upstream exports without a code change.',
    ].join('\n\n'),
  },
  {
    slug: 'how-proof',
    page: 'how-it-works',
    kicker: 'How we know it holds',
    title: 'Graded by upstream’s own captures',
    items: [
      {
        title: 'The reads',
        body: 'Every catalog read is ported to SPARQL and replayed against upstream’s golden captures (`auto_ontology/dal/tests/golden/`), the same file NVIDIA used when it moved this catalog from Neo4j to Postgres.',
      },
      {
        title: 'The writes',
        body: 'Every write is ported too, and compared row for row with what Postgres would hold (`dev_tools/fixtures/write_diff.py`).',
      },
      {
        title: 'No Postgres',
        body: '`nidra/closure.sh` seeds the fixture with Postgres unreachable and replays the golden: nothing of the engine’s state is in Postgres.',
      },
    ],
  },

  // ── Run it locally ─────────────────────────────────────────────────────────
  {
    slug: 'local-settings',
    page: 'run-locally',
    title: 'Settings',
    body: 'All optional. For the script, set them first (in PowerShell as `$env:NAME`); for `docker run`, the model settings go in as `-e NAME=value` and the ports on the left of each `-p`.',
    items: [
      { title: '`NIDRA_MODEL`', body: 'An OpenRouter model id. The default is Claude Sonnet, with Haiku for the small calls.' },
      { title: '`DEFAULT_MODELS_ENDPOINT`, `_API_KEY`, `_MODEL`', body: 'Any OpenAI-compatible endpoint instead of OpenRouter (with `docker run`).' },
      { title: '`NIDRA_PORT`', body: 'The page, 8086 by default.' },
      { title: '`NIDRA_API_PORT`', body: 'The engine API, 3001 by default.' },
      { title: '`NIDRA_NO_OPEN=1`', body: 'The script prints the link instead of opening a browser.' },
    ],
  },
  {
    slug: 'local-lifecycle',
    page: 'run-locally',
    title: 'Stop, start, update',
    body: 'Your data stays in the Docker volume `nidra`. Running the script again updates Nidra and keeps it.',
    items: [
      {
        codeLabel: 'Stop, start, the link again',
        language: 'sh',
        code: 'docker stop nidra\ndocker start nidra\ndocker exec nidra nidra url',
      },
    ],
  },
  {
    slug: 'local-warehouse',
    page: 'run-locally',
    kicker: 'Your data',
    title: 'Point it at your warehouse',
    body: 'Nidra starts on the Chinook sample (a music store, in SQLite). To catalogue your own warehouse (Postgres, Snowflake, Databricks, DuckDB, MySQL, Trino, ClickHouse or SQLite), add `-e CONNECTION_STRINGS=<your connection string>` to the `docker run` command. The ingestion service catalogues it at startup.',
  },
  {
    slug: 'local-ask',
    page: 'run-locally',
    title: 'Ask from the command line',
    body: 'The page is the easy way. The engine API answers on port 3001 too:',
    items: [
      {
        codeLabel: 'Ask',
        language: 'sh',
        code: ASK_STEP,
      },
    ],
  },
  {
    slug: 'local-built',
    page: 'run-locally',
    kicker: 'In the source',
    title: 'How it is built',
    items: [
      { title: '`auto_ontology/rdf/`', body: 'The Direct Mapping of upstream’s catalog schema, the gardend client, the write primitive and the backend switch.' },
      { title: '`auto_ontology/dal_rdf/`', body: 'Every catalog read and write, ported to SPARQL and graded by upstream’s golden captures.' },
      { title: '`auto_ontology/vdb/gardend.py`', body: 'The vector store, on gardend’s `find`.' },
      { title: '`nidra/gardend/`', body: 'The gardend release image plus ONNX Runtime.' },
      { title: '`nidra/closure.sh`', body: 'The proof that nothing of the engine’s state is in Postgres.' },
    ],
  },

  // ── Advanced (/download) ─────────────────────────────────────────────────────
  {
    slug: 'download-files',
    page: 'download',
    kicker: 'The two files',
    title: 'The local edition, 3 November 2026',
    body: 'Both files are needed. Verify them with `shasum -a 256 -c SHA256SUMS-20261103.txt` in the folder you downloaded them to. The engine’s source is on GitHub: [sophia-labs/nidra](https://github.com/sophia-labs/nidra).',
  },
  {
    slug: 'local-steps',
    page: 'download',
    kicker: 'Docker Compose',
    title: 'Five steps',
    body: 'You need Docker with Compose and an API key for an OpenAI-compatible chat model. Download the two files above into one folder first.',
    items: [
      {
        title: '1. Load the gardend image',
        body: 'About 365 MB. The image carries its embedding model, so the search index builds with no network.',
        codeLabel: 'Load gardend',
        language: 'sh',
        code: 'docker load -i nidra-gardend-20261103.tar.gz',
      },
      {
        title: '2. Unpack the source',
        codeLabel: 'Unpack',
        language: 'sh',
        code: UNPACK_STEP,
      },
      {
        title: '3. Choose a model',
        body: 'Any OpenAI-compatible chat model works for both compiling the glossary and answering; OpenRouter works. No embedding endpoint is needed: gardend embeds locally. Use the same model for ingest and for questions.',
        codeLabel: 'Configure',
        language: 'sh',
        code: ENV_STEP,
      },
      {
        title: '4. Start it',
        body: 'The first run builds the engine image from the source (a few minutes) and starts gardend from the image you loaded. The health check answers once the engine is up.',
        codeLabel: 'Start Nidra',
        language: 'sh',
        code: START_STEP,
      },
      {
        title: '5. Ask a question',
        body: 'The first ingest of the Chinook sample runs at startup. Then:',
        codeLabel: 'Ask',
        language: 'sh',
        code: ASK_STEP,
      },
    ],
  },
  {
    slug: 'local-ports',
    page: 'download',
    title: 'If a port is taken (Compose)',
    body: 'Set `NIDRA_PORT` (the engine, 3001 by default) or `GARDEND_PORT` (gardend, 7691 by default) in `.env` and start it again; then use that port in the `curl` commands.',
  },
  {
    slug: 'local-sophia',
    page: 'download',
    kicker: 'Optional: your Sophia app',
    title: 'Or keep the catalog in a graph of yours',
    body: 'The Compose project above runs its own gardend, as the one command does. If you have the Sophia app, you can use one of its graphs instead. Run without the bundled gardend (`--scale gardend=0`) and point the engine at your Sophia app: `GARDEND_URL` to the app’s loopback API (`http://host.docker.internal:7674`), `GARDEND_TOKEN` to a token from `gardend token create --grant session-all`, and `GARDEND_GRAPH_ID` to the graph you want the catalog in. Turn `find` on for that graph with `gardend index --graph <id>`.',
  },
]
