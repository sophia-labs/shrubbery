// node scripts/screens.mjs <out-dir> <name> [--top] [--plates <dir>]     (after pnpm build)
//
// Full-page pictures of the built pages for design review: <name>-1440.png, <name>-390.png and the same with
// -dark, then <name>-tools-…, at one device pixel per CSS pixel. It serves dist/ on a free loopback port and checks nothing;
// browser-check.mjs is the check.
//   --top           only the first screenful (1440 x 960, 390 x 844)
//   --plates <dir>  draw plates from <dir>/<plate>.webp where the file exists, for proofs of plates not yet printed;
//                   by night (dark), <dir>/night/<plate>.webp replaces a plate that has no night drawing in the build
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const args = process.argv.slice(2)
const top = args.includes('--top')
const at = args.indexOf('--plates')
let dark = false
const plates = at < 0 ? null : resolve(args[at + 1])
const [out, name] = args
mkdirSync(out, { recursive: true })
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon',
}
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '')
  const proof = plates && path.startsWith('plates/')
    ? [dark && join(plates, 'night', basename(path)), join(plates, basename(path))].find((file) => file && existsSync(file)) : ''
  let file = proof || join(DIST, path)
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  if (!existsSync(file)) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const browser = await chromium.launch()
try {
  for (const [suffix, address] of [['', ''], ['-tools', 'tools/']]) for (const colorScheme of ['light', 'dark']) {
    dark = colorScheme === 'dark'
    for (const [width, height] of [[1440, 960], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, colorScheme })
      await page.goto(`http://127.0.0.1:${server.address().port}/${address}`, { waitUntil: 'networkidle' })
      // The plates below the fold load lazily.
      await page.evaluate(async () => {
        const images = [...document.images]
        for (const image of images) if (image.offsetParent) image.loading = 'eager'
        await Promise.all(images.filter((image) => image.offsetParent).map((image) => image.decode().catch(() => {})))
        await document.fonts.ready
      })
      const file = join(out, `${name}${suffix}-${width}${colorScheme === 'dark' ? '-dark' : ''}.png`)
      await page.screenshot({ path: file, fullPage: !top })
      console.log(file, await page.evaluate(() => document.documentElement.scrollHeight))
      await page.close()
    }
  }
} finally {
  await browser.close()
  server.close()
}
