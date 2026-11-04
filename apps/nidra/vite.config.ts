import { defineConfig } from 'vite'

/**
 * NIDRA is a plain Vite shell over workspace packages consumed as source.
 *
 * The build is static and CSP-clean (own-origin scripts only, no inline script,
 * no data: URIs): `assetsInlineLimit: 0`, and index.html carries no script but
 * the module entry. Asset URLs are root-absolute (`base: '/'`), so /how-it-works
 * and /download load them as / does. scripts/postbuild.mts then writes one HTML
 * file per page (its title, description and the page drawn without script),
 * 404.html and llms.txt, from the graph in public/graph.
 * Port 5193 (5180-5192 are the other shells).
 */
export default defineConfig({
  root: '.',
  base: '/',
  server: { port: 5193 },
  preview: { port: 5194 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'es2022',
  },
})
