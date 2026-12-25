import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { resolveConfig } from './src/config.ts'
import { bodyHtml, headHtml } from './src/page.ts'
import { APP_DIR, checkInstallScript } from './scripts/install-script.ts'

/**
 * The Sophia Labs homepage: a plain Vite shell over two workspace packages,
 * @shrubbery/tokens (the Sophia skin) and @shrubbery/components (only
 * mn-code-block, through its own subpath). It needs no other app's
 * dependencies.
 *
 * Two pages, index.html and tools/index.html, are rendered at build time
 * (src/page.ts), so they read without script; the module of the second only
 * defines mn-code-block. The install
 * script is checked against its pin before anything is built and served
 * byte for byte from public/. Static and CSP-clean: no inline script, no
 * data: URIs (`assetsInlineLimit: 0`), root-absolute asset URLs.
 * Port 5195 (5193-5194 are the Nidra site's).
 */
function page(): Plugin {
  return {
    name: 'sophia-labs-page',
    transformIndexHtml(html, { path }) {
      const name = path.startsWith('/tools/') ? 'tools' : 'front'
      const script = checkInstallScript()
      const config = resolveConfig(JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8')), process.env)
      for (const marker of ['<!--site:head-->', '<!--site:body-->']) {
        if (!html.includes(marker)) throw new Error(`${path} lost its ${marker} marker`)
      }
      return html.replace('<!--site:head-->', headHtml(config, name)).replace('<!--site:body-->', bodyHtml(config, script, name))
    },
  }
}

export default defineConfig({
  root: '.',
  base: '/',
  plugins: [page()],
  server: { port: 5195 },
  preview: { port: 5196 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'es2022',
    rollupOptions: { input: { index: join(APP_DIR, 'index.html'), tools: join(APP_DIR, 'tools/index.html') } },
  },
})
