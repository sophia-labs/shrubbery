import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gardendReader } from '../scripts/vite-gardend-reader.js'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gardend browser-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('leaves ordinary builds alone and refuses an incomplete or mixed build', () => {
  expect(gardendReader(dir)).toBeUndefined()
  expect(() => gardendReader(dir, dir)).toThrow()
  writeFileSync(join(dir, 'gardend_browser_bg.wasm'), 'module')
  writeFileSync(join(dir, 'NOTICE.txt'), 'Gardend browser RDF engine\nnotices')
  writeFileSync(join(dir, 'gardend_browser.js'), 'export class Index {}')
  expect(() => gardendReader(dir, dir)).toThrow(/result pages/)
  writeFileSync(join(dir, 'gardend_browser.js'), 'export class Pages {}')
  expect(gardendReader(dir, dir)?.apply).toBe('build')
  writeFileSync(join(dir, 'NOTICE.txt'), '')
  expect(() => gardendReader(dir, dir)).toThrow(/notices/)
})

it('checks for private paths before the web build starts', () => {
  writeFileSync(join(dir, 'NOTICE.txt'), 'Gardend browser RDF engine\nnotices')
  writeFileSync(join(dir, 'gardend_browser.js'), 'export class Pages {}')
  for (const path of ['/Users/a/build', '/home/a/build', 'C:\\Users\\a\\build']) {
    writeFileSync(join(dir, 'gardend_browser_bg.wasm'), 'wasm' + path)
    expect(() => gardendReader(dir, dir)).toThrow(/Private build path/)
  }
})
