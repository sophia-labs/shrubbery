import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
let vite: ViteDevServer | undefined

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}=["']([^"']+)["']`, 'i'))
  return match?.[1] ?? null
}

afterEach(async () => {
  await vite?.close()
  vite = undefined
})

describe('organism app-shell assets', () => {
  it('serves the tab, touch, and launch icons even from the settings route', async () => {
    // The Organism suite intentionally shares one fork. Some controller tests
    // stub global fetch; this network-level assertion must always use Node's
    // real fetch rather than inherit a prior file's response shim.
    vi.unstubAllGlobals()
    vite = await createServer({
      root: appDir,
      configFile: resolve(appDir, 'vite.config.ts'),
      server: { host: '127.0.0.1', port: 0 },
      logLevel: 'silent',
    })
    await vite.listen()

    const address = vite.httpServer?.address()
    if (!address || typeof address === 'string') throw new Error('Vite did not bind a TCP port')
    const routeUrl = `http://127.0.0.1:${address.port}/settings?source=cell&graph=favicon-test`
    const route = await fetch(routeUrl)

    expect(route.status).toBe(200)
    expect(route.headers.get('content-type')).toContain('text/html')
    const html = await route.text()
    const icons = html.match(/<link\b[^>]*\brel=["'][^"']*\bicon\b[^"']*["'][^>]*>/gi) ?? []
    expect(icons.map(tag => ['rel', 'type', 'sizes', 'href'].map(name => attribute(tag, name)))).toEqual([
      ['icon', 'image/png', '32x32', '/favicon-32.png'],
      ['icon', 'image/svg+xml', null, '/favicon.svg'],
      ['apple-touch-icon', null, '180x180', '/apple-touch-icon.png'],
    ])
    expect(html).toContain('src="/sophialabslogo.png"')
    for (const [href, pixels] of [
      ['/favicon-32.png', 32],
      ['/apple-touch-icon.png', 180],
      ['/sophialabslogo.png', 64],
    ] as const) {
      const icon = await fetch(new URL(href, routeUrl))
      expect(icon.status).toBe(200)
      expect(icon.headers.get('content-type')).toContain('image/png')
      const header = new DataView(await icon.arrayBuffer())
      expect(header.getUint32(0)).toBe(0x89504e47)
      expect([header.getUint32(16), header.getUint32(20)]).toEqual([pixels, pixels])
    }
    const scalable = await fetch(new URL('/favicon.svg', routeUrl))
    expect(scalable.status).toBe(200)
    expect(scalable.headers.get('content-type')).toContain('image/svg+xml')
    expect(await scalable.text()).toContain('<svg')
  })
})
