import { dirname, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { dynamicCellProxy } from '../../scripts/vite-cell-proxy.js'
import { cloud2ServiceProxy } from '../../scripts/vite-cloud2-service-proxy.js'
import { seeleCompileRoute } from './scripts/seele-compile-route.js'
import { gardendReader } from './scripts/vite-gardend-reader.js'
import { shellExtensions } from './scripts/vite-shell-extensions.js'
import { appAddressesFile } from './scripts/vite-app-addresses.js'

const __dir = dirname(fileURLToPath(import.meta.url))

/**
 * The organism is a PLAIN Vite app (no framework). It boots the real render host
 * + chrome components against real RDF. The workspace packages are consumed as
 * source (their `exports` point at `.ts`), so Vite transpiles them on the fly —
 * no pre-build step. The `?raw` import of the committed `.nt` seed (exported by
 * @shrubbery/nucleus) is handled natively by Vite.
 *
 * DEV PROXY (iteration 2 — gardend live-read):
 * When `pnpm gardend:dev` is running it writes .gardend-loopback.json with the
 * cell's random port + bearer token. Server-side middleware re-reads and
 * validates it for every request/WS upgrade, then proxies same-origin /cell/*
 * → the gardend loopback, injecting
 * `Authorization: Bearer <token>` on each forwarded request. This keeps the
 * random port + token OUT of browser JS — the browser only ever calls
 * same-origin /cell/mcp. The loopback already emits permissive CORS, so the
 * proxy's job is purely (1) hide port+token, (2) inject auth, (3) same-origin.
 * A gardend restart does not require a Vite restart. While the manifest or
 * target is unavailable, /cell returns a bounded structured 503—never fake
 * data and never an opaque proxy 500.
 *
 * SEELE COMPILE ROUTE (W7.1/W7.2a/W7.2b): `POST /seele/compile` shells to a
 * real `nature` binary (env NATURE_BIN, default the sibling nature/ checkout)
 * and relays its JSON compile-report verbatim. Dev-only by design (D17/F11):
 * this plugin — and the route it mounts — do not survive `vite build`.
 */

const LOOPBACK_FILE = process.env.GARDEND_LOOPBACK_MANIFEST
  ? resolve(process.env.GARDEND_LOOPBACK_MANIFEST)
  : resolve(__dir, '.gardend-loopback.json')

const cloud2ProxyValues = {
  gatewayBaseUrl: process.env.CLOUD2_GATEWAY_BASE_URL?.trim() ?? '',
  serviceTokenFile: process.env.CLOUD2_SERVICE_TOKEN_FILE?.trim() ?? '',
  onBehalfOf: process.env.CLOUD2_ON_BEHALF_OF?.trim() ?? '',
}
const cloud2ProxyEnabled = Object.values(cloud2ProxyValues).some(Boolean)
if (cloud2ProxyEnabled && Object.values(cloud2ProxyValues).some(value => !value)) {
  throw new Error(
    'CLOUD2_GATEWAY_BASE_URL, CLOUD2_SERVICE_TOKEN_FILE, and CLOUD2_ON_BEHALF_OF must be set together.',
  )
}

/**
 * How long the dev proxy waits on the cell before calling it unreachable.
 *
 * The plugin's 2s default is sized for the small cells the harnesses spawn. A
 * real graph is not small: `default_x1` holds ~1.27M triples, and a
 * `sparql_query` over it routinely outruns two seconds -- whereupon the proxy
 * answers 503 `cell_proxy_unavailable` and the sidebar reports the cell as "not
 * accepting connections yet". The cell was answering fine; the proxy stopped
 * listening. Raise it when pointing the dev server at a real profile.
 */
const CELL_PROXY_TIMEOUT_MS = Number(process.env.SHRUBBERY_CELL_PROXY_TIMEOUT_MS ?? 2_000)

export default defineConfig({
  root: '.',
  plugins: [
    // Code from outside this repository, compiled into this one build when
    // SHRUBBERY_EXTENSIONS names it (src/cell/shell-extensions.ts); none by default.
    shellExtensions(),
    appAddressesFile(),
    gardendReader(__dir, process.env.GARDEND_BROWSER_DIR),
    dynamicCellProxy({
      manifestPath: LOOPBACK_FILE,
      websocket: true,
      upstreamTimeoutMs: CELL_PROXY_TIMEOUT_MS,
    }),
    ...(process.env.DEVELOPMENT_WORKSPACE_URL ? [dynamicCellProxy({
      manifestPath: `${LOOPBACK_FILE}.development-service`,
      mountPath: '/development',
      // Kernel execution can exceed the cell proxy's normal two-second read bound.
      upstreamTimeoutMs: 120_000,
      fallback: () => {
        const manifest = JSON.parse(readFileSync(LOOPBACK_FILE, 'utf8')) as { token: string }
        return { apiUrl: process.env.DEVELOPMENT_WORKSPACE_URL!, token: manifest.token }
      },
    })] : []),
    ...(cloud2ProxyEnabled ? [cloud2ServiceProxy({ ...cloud2ProxyValues, websocket: true })] : []),
    seeleCompileRoute(),
  ],
  worker: { format: 'es' },
  optimizeDeps: {
    // The browser entry point resolves web_bg.wasm relative to its own module.
    // Prebundling rewrites that module into .vite/deps without copying the
    // sibling WASM, leaving Oxigraph's exported Store present but uninitialized.
    exclude: ['oxigraph'],
  },
  server: {
    port: 5180,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      // Multi-page build: a local-only research reader, the playground root (`index.html`) plus the RETIRED
      // Observatory page (`observatory.html`), which is now a tiny STATIC
      // redirect to `/?graph=observatory` — the Observatory renders inside the
      // normal Organism workspace whenever the active graph's :ux:config
      // declares a dashboard center (sh-layout-dashboard). The entry stays in
      // the production build ONLY so old /observatory.html links keep working;
      // it loads no module script. Every other page in this directory (the
      // *-harness.html proof pages) is dev-server-only, reached by direct URL,
      // deliberately NOT part of the production build.
      input: {
        main: resolve(__dir, 'index.html'),
        try: resolve(__dir, 'try/index.html'),
        // A first visit needs only the email form. Keep the additional
        // entry out of desktop, guest-only and standalone builds.
        ...(process.env.VITE_AUTH?.trim().toLowerCase() === 'session' && process.env.VITE_GATEWAY_BASE_URL?.trim()
          ? { enter: resolve(__dir, 'enter/index.html') }
          : {}),
        // The reading room (src/read/): the Reader in a window of its own, hosted and local alike.
        read: resolve(__dir, 'read.html'),
        // One leaf at an address (src/leaf/), beside a person's own Sophia. The hosted web has no sign-in for it.
        ...(process.env.VITE_SHRUBBERY_SELF_HOST?.trim() === '1' ? { leaf: resolve(__dir, 'leaf.html') } : {}),
        observatory: resolve(__dir, 'observatory.html'),
      },
    },
  },
})
