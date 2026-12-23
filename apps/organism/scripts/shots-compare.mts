/**
 * shots-compare.mts — do two sets of screenshots of the shell differ by more than the screen differs from itself?
 * (LEAF-CONTRACT.md §4.5). The folders hold same-named PNGs written by design-council-shots.mts.
 *
 *   tsx scripts/shots-compare.mts mask <run1> <run2> <masks> [<run3>...]     runs of the same code: what differs is noise
 *   tsx scripts/shots-compare.mts check <baseline> <run> <masks> [<rerun>...] a later run against <baseline> (run1)
 *
 * A scene's mask is every pixel that differed between run1 and any other of the noise runs, grown by 2 px (two runs
 * can happen to agree on what is not stable, such as the order of a list; a third run widens the mask). A scene that
 * differs passes if a rerun of the same code clears it (§4.5). `<masks>` holds one black and white
 * PNG per scene (white is ignored) and noise.json. A scene whose name matches NEVER_STILL (the animated 3D graph, the
 * public site, which this code does not serve) is not covered whatever its mask says. A scene with more than MOSTLY_NOISE of its pixels masked (default
 * 0.10), or whose noise runs differ in size, is NOT COVERED: it is listed by name and never counts as passing.
 * `check` exits 1 when a covered scene differs, is missing from the run, or is new and has no mask. Pixels are compared
 * exactly; DIFF_DIR=<dir> writes, for each differing scene, the run with its differing pixels painted red.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'

const MOSTLY_NOISE = Number(process.env.MOSTLY_NOISE ?? 0.10)
const GROW = 2
const NEVER_STILL = /rail-graph|right-min-graph|hosted-sign-in/

const scenes = (dir: string): string[] => readdirSync(dir).filter(name => name.endsWith('.png')).sort()
const read = (path: string): PNG => PNG.sync.read(readFileSync(path))
const sameSize = (a: PNG, b: PNG): boolean => a.width === b.width && a.height === b.height

/** 1 where the two pictures differ in any channel. */
function differing(a: PNG, b: PNG): Uint8Array {
  const out = new Uint8Array(a.width * a.height)
  for (let i = 0; i < out.length; i++) out[i] = a.data.readUInt32LE(i * 4) === b.data.readUInt32LE(i * 4) ? 0 : 1
  return out
}

function grown(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!mask[y * width + x]) continue
    for (let v = Math.max(0, y - GROW); v <= Math.min(height - 1, y + GROW); v++) {
      out.fill(1, v * width + Math.max(0, x - GROW), v * width + Math.min(width - 1, x + GROW) + 1)
    }
  }
  return out
}

const percent = (share: number): string => `${(share * 100).toFixed(2)}%`

interface Noise { masked: number; covered: boolean; reason?: string }
interface NoiseFile { mostlyNoise: number; grownByPx: number; scenes: Record<string, Noise> }

function makeMasks(first: string, second: string, masks: string, more: readonly string[]): number {
  mkdirSync(masks, { recursive: true })
  const names = scenes(first)
  const runs = [second, ...more]
  const present = runs.map(dir => new Set(scenes(dir)))
  if (names.length === 0) throw new Error(`no PNGs in ${first}`)
  const noise: NoiseFile = { mostlyNoise: MOSTLY_NOISE, grownByPx: GROW, scenes: {} }
  for (const name of [...new Set([...names, ...present.flatMap(set => [...set])])].sort()) {
    if (!names.includes(name) || !present.every(set => set.has(name))) {
      noise.scenes[name] = { masked: 1, covered: false, reason: 'not every noise run has it' }
      continue
    }
    const a = read(join(first, name))
    const others = runs.map(dir => read(join(dir, name)))
    const odd = others.find(b => !sameSize(a, b))
    if (odd) {
      noise.scenes[name] = { masked: 1, covered: false, reason: `the noise runs differ in size (${a.width}x${a.height}, ${odd.width}x${odd.height})` }
      continue
    }
    const union = new Uint8Array(a.width * a.height)
    for (const b of others) differing(a, b).forEach((on, i) => { if (on) union[i] = 1 })
    const mask = grown(union, a.width, a.height)
    const share = mask.reduce((sum, on) => sum + on, 0) / mask.length
    const reason = NEVER_STILL.test(name) ? 'animated, or not served by this code' : share > MOSTLY_NOISE ? 'mostly noise' : null
    noise.scenes[name] = { masked: share, covered: !reason, ...(reason ? { reason } : {}) }
    const png = new PNG({ width: a.width, height: a.height })
    for (let i = 0; i < mask.length; i++) png.data.fill(mask[i] ? 255 : 0, i * 4, i * 4 + 3), png.data[i * 4 + 3] = 255
    writeFileSync(join(masks, name), PNG.sync.write(png))
  }
  writeFileSync(join(masks, 'noise.json'), `${JSON.stringify(noise, null, 2)}\n`)
  for (const [name, scene] of Object.entries(noise.scenes)) console.log(`${scene.covered ? 'covered    ' : 'NOT COVERED'} ${name} masked ${percent(scene.masked)}${scene.reason ? ` (${scene.reason})` : ''}`)
  const uncovered = Object.values(noise.scenes).filter(scene => !scene.covered).length
  console.log(`${Object.keys(noise.scenes).length} scenes, ${uncovered} not covered (threshold: more than ${percent(MOSTLY_NOISE)} of pixels masked)`)
  return 0
}

function check(baseline: string, run: string, masks: string, reruns: readonly string[]): number {
  const noise = JSON.parse(readFileSync(join(masks, 'noise.json'), 'utf8')) as NoiseFile
  const present = new Set(scenes(run))
  const diffDir = process.env.DIFF_DIR
  if (diffDir) mkdirSync(diffDir, { recursive: true })
  const failed: string[] = []
  const uncovered: string[] = []
  let passed = 0
  for (const name of [...new Set([...Object.keys(noise.scenes), ...present])].sort()) {
    const scene = noise.scenes[name]
    if (!scene) { failed.push(name); console.log(`FAIL ${name}: no mask (a new scene)`); continue }
    if (!scene.covered) { uncovered.push(`${name} (${scene.reason})`); continue }
    if (!present.has(name)) { failed.push(name); console.log(`FAIL ${name}: the run has no such picture`); continue }
    const a = read(join(baseline, name))
    const mask = read(join(masks, name))
    let why = ''
    let painted: PNG | null = null
    const cleared = [run, ...reruns].findIndex((dir, index) => {
      if (index > 0 && !scenes(dir).includes(name)) return false
      const b = read(join(dir, name))
      if (!sameSize(a, b)) { why ||= `size ${a.width}x${a.height} became ${b.width}x${b.height}`; return false }
      const changed = differing(a, b)
      let count = 0
      for (let i = 0; i < changed.length; i++) {
        if (!changed[i] || mask.data[i * 4]) continue
        count++
        b.data.set([255, 0, 0, 255], i * 4)
      }
      if (count) { why ||= `${count} pixels differ outside the mask`; painted ??= b }
      return count === 0
    })
    if (cleared >= 0) { passed++; console.log(`ok   ${name}${cleared ? ` (cleared by rerun ${cleared}; first run: ${why})` : ''}`); continue }
    failed.push(name)
    console.log(`FAIL ${name}: ${why}`)
    if (diffDir && painted) writeFileSync(join(diffDir, name), PNG.sync.write(painted))
  }
  if (uncovered.length) console.log(`NOT COVERED by pictures:\n  ${uncovered.join('\n  ')}`)
  console.log(`${passed} same, ${failed.length} differ, ${uncovered.length} not covered`)
  return failed.length || passed === 0 ? 1 : 0
}

const [mode, one, two, masks, ...more] = process.argv.slice(2)
if ((mode !== 'mask' && mode !== 'check') || !one || !two || !masks) {
  console.log('usage: shots-compare.mts mask <run1> <run2> <masks> [<run3>...] | check <baseline> <run> <masks> [<rerun>...]')
  process.exit(2)
}
process.exit((mode === 'mask' ? makeMasks : check)(one, two, masks, more))
