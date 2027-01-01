/**
 * leaf.mts: one leaf at a time, on a real engine with a seeded notebook, with
 * live reload, until Ctrl-C.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism leaf      (LEAF_PORT, default 5360)
 */
import { LEAF_SCENES } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

const server = await startLeafServer({ port: Number(process.env.LEAF_PORT ?? 5360), liveReload: true })
for (const { about, url } of LEAF_SCENES) console.log(`${about}\n  ${server.origin}${url}`)
console.log('Ctrl-C stops the engine and removes its profile.')
await new Promise<void>((stop) => {
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
})
await server.close()
process.exit(0)
