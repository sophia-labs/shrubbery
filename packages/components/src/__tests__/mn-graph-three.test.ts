// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, afterEach } from 'vitest'
import { PerspectiveCamera } from 'three'
import '../mn-graph-three.js'
import {
  layoutGardenDocument,
  layoutGardenWorkspace,
  parseCssColor,
  wireCategoryForPredicate,
  type MnGraphThree,
  type MnGraphThreeEdge,
  type MnGraphThreeNode,
} from '../mn-graph-three.js'

type Skin = 'garden' | 'emporium'

const NODES: MnGraphThreeNode[] = [
  { id: 'graph:g', label: 'Garden', kind: 'graph' },
  { id: 'folder:a', label: 'Ideas', kind: 'folder', parentId: 'graph:g' },
  { id: 'doc:a', label: 'A', kind: 'document', parentId: 'folder:a' },
]

const EDGES: MnGraphThreeEdge[] = [
  { id: 'contains:1', from: 'graph:g', to: 'folder:a', predicate: 'contains', kind: 'predicate' },
  { id: 'contains:2', from: 'folder:a', to: 'doc:a', predicate: 'contains', kind: 'predicate' },
]

async function mount(skin: Skin, props: Partial<MnGraphThree> = {}): Promise<MnGraphThree> {
  const host = document.createElement('div')
  if (skin !== 'garden') host.setAttribute('data-skin', skin)
  document.body.appendChild(host)
  const el = document.createElement('mn-graph-three') as MnGraphThree
  Object.assign(el, props)
  host.appendChild(el)
  for (let index = 0; index < 4; index += 1) {
    await el.updateComplete
    await Promise.resolve()
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  return el
}

function styleText(el: HTMLElement): string {
  const styles = (el.constructor as { styles?: unknown }).styles
  const list = Array.isArray(styles) ? styles : styles ? [styles] : []
  return list.map((style) => (style as { cssText?: string }).cssText ?? '').join('\n')
}

afterEach(() => {
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-skin')
})

describe('mn-graph-three — controlled Garden renderer', () => {
  it('registers a real custom element and accepts the rich controlled scene contract', async () => {
    expect(customElements.get('mn-graph-three')).toBeDefined()
    const el = await mount('garden', {
      nodes: NODES,
      edges: EDGES,
      interactive: true,
      viewMode: 'workspace',
      selectedNodeId: 'doc:a',
    })
    expect(el.nodes).toEqual(NODES)
    expect(el.edges).toEqual(EDGES)
    expect(el.viewMode).toBe('workspace')
    expect(el.selectedNodeId).toBe('doc:a')
    expect(el.shadowRoot?.querySelector('.stage')?.getAttribute('role')).toBe('img')
  })

  it('renders an honest WebGL fallback in happy-dom instead of faking a canvas', async () => {
    const el = await mount('garden', { nodes: NODES, edges: EDGES })
    expect(el.shadowRoot?.querySelector('canvas')).toBeNull()
    expect(el.shadowRoot?.querySelector('.headless')?.textContent).toContain('waiting for WebGL')
  })

  it('reuses a stationary drawing buffer across workspace changes and tracks display scale', () => {
    const canvas = document.createElement('canvas')
    const sizes: number[][] = []
    const frames: number[][] = []
    let projections = 0
    class Camera extends PerspectiveCamera {
      override updateProjectionMatrix() {
        super.updateProjectionMatrix()
        projections++
      }
    }
    const stage = { clientWidth: 500, clientHeight: 250 }
    const camera = new Camera()
    projections = 0
    const view = document.createElement('mn-graph-three') as unknown as { _resize: (paint?: boolean) => void }
    Object.assign(view, {
      _stage: stage, _camera: camera,
      _renderFrame() { frames.push([canvas.width, canvas.height]) },
      _renderer: {
        setDrawingBufferSize(width: number, height: number, ratio: number) {
          canvas.width = width * ratio
          canvas.height = height * ratio
          sizes.push([width, height, ratio])
        },
      },
    })
    const scale = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
    const setScale = (value: number) => Object.defineProperty(window, 'devicePixelRatio', { value, configurable: true })
    try {
      setScale(1)
      view._resize(false)
      expect(camera.aspect).toBe(2)
      expect(frames).toHaveLength(0)
      for (let n = 0; n < 100; n++) view._resize()
      expect(sizes).toHaveLength(1)
      expect(projections).toBe(1)
      stage.clientWidth = 750
      view._resize()
      expect(camera.aspect).toBe(3)
      setScale(2)
      view._resize()
      setScale(3)
      view._resize()
      expect(sizes).toEqual([[500, 250, 1], [750, 250, 1], [750, 250, 2]])
      expect(frames).toEqual([[750, 250], [1500, 500]])
      expect(projections).toBe(3)
    } finally {
      if (scale) Object.defineProperty(window, 'devicePixelRatio', scale)
      else Reflect.deleteProperty(window, 'devicePixelRatio')
    }
  })

  it('mirrors ambient skin and keeps the full-screen control opt-in', async () => {
    const emp = await mount('emporium', { nodes: NODES, edges: EDGES, fullscreenable: true })
    const garden = await mount('garden', { nodes: NODES, edges: EDGES })
    expect(emp.getAttribute('data-skin')).toBe('emporium')
    expect(emp.shadowRoot?.querySelector('.graph-tool')).not.toBeNull()
    expect(garden.hasAttribute('data-skin')).toBe(false)
    expect(garden.shadowRoot?.querySelector('.graph-tool')).toBeNull()
  })
})

describe('Garden scene model — deterministic behavior', () => {
  it('lays a hierarchy into stable weighted radial rings', () => {
    const first = layoutGardenWorkspace(NODES, EDGES)
    const second = layoutGardenWorkspace(NODES, EDGES)
    expect([...first]).toEqual([...second])
    expect(first.get('graph:g')).toEqual({ x: 0, y: 1.15, z: 0 })
    expect(first.get('doc:a')?.y).toBeLessThan(first.get('folder:a')?.y ?? 0)
  })

  it('spreads a flat collection across the map without changing file order', () => {
    const pages = Array.from({ length: 240 }, (_, index) => ({
      id: 'doc:' + index, kind: 'document' as const, parentId: 'graph:g',
    }))
    const nodes = [{ id: 'graph:g', kind: 'graph' as const }, ...pages]
    const first = layoutGardenWorkspace(nodes, [])
    const second = layoutGardenWorkspace(nodes, [])
    expect([...first]).toEqual([...second])
    expect([...first.keys()]).toEqual(nodes.map(node => node.id))
    const radii = [...first.values()].slice(1).map(p => Math.hypot(p.x, p.z))
    const outside = Math.max(...radii)
    expect(radii.filter(r => r < outside / 2).length).toBeGreaterThan(48)
    expect(radii.filter(r => r > outside * .9).length).toBeGreaterThan(32)
  })

  it('honors both contains and inverse partOf hierarchy predicates', () => {
    const inverse = layoutGardenWorkspace(NODES, [
      { from: 'folder:a', to: 'graph:g', predicate: 'partOf' },
      { from: 'doc:a', to: 'folder:a', predicate: 'partOf' },
    ])
    expect(inverse.get('doc:a')?.y).toBeLessThan(inverse.get('folder:a')?.y ?? 0)
  })

  it('lays document blocks on the twelve-block helix and fans portals outside it', () => {
    const nodes: MnGraphThreeNode[] = [
      { id: 'b1', kind: 'heading', order: 0 },
      { id: 'b2', kind: 'paragraph', order: 1 },
      { id: 'p1', kind: 'portal', parentId: 'b2' },
    ]
    const positions = layoutGardenDocument(nodes)
    expect(positions.get('b1')).toEqual({ x: 3.8, y: 0, z: 0 })
    expect(positions.get('b2')?.y).toBeCloseTo(-0.28)
    expect(Math.hypot(positions.get('b2')!.x, positions.get('b2')!.z)).toBeCloseTo(3.8)
    expect(Math.hypot(positions.get('p1')!.x, positions.get('p1')!.z)).toBeCloseTo(7.3)
  })

  it('keeps Garden semantic-wire categories separate from labels', () => {
    expect(wireCategoryForPredicate('http://mnemosyne.ai/vocab#supports')).toBe('quality')
    expect(wireCategoryForPredicate('urn:test:unknown')).toBe('default')
  })
})

describe('parseCssColor — the forms a browser computes a colour to', () => {
  it('reads hex in three, four, six and eight digits', () => {
    expect(parseCssColor('#fff')).toEqual([255, 255, 255, 1])
    expect(parseCssColor('#EEE6DA')).toEqual([238, 230, 218, 1])
    expect(parseCssColor('#10191b80')?.[3]).toBeCloseTo(0.5, 2)
    expect(parseCssColor('#0008')?.[3]).toBeCloseTo(0.533, 2)
  })

  it('reads rgb and rgba with commas, with spaces and with a slash before the alpha', () => {
    expect(parseCssColor('rgb(238, 230, 218)')).toEqual([238, 230, 218, 1])
    expect(parseCssColor('rgba(0, 0, 0, 0.26)')).toEqual([0, 0, 0, 0.26])
    expect(parseCssColor('rgb(30 69 48 / 0.055)')).toEqual([30, 69, 48, 0.055])
    expect(parseCssColor('rgb(30 69 48 / 50%)')).toEqual([30, 69, 48, 0.5])
  })

  it('reads color(srgb …), which is what color-mix() computes to', () => {
    const mixed = parseCssColor('color(srgb 0.5 0.25 1 / 0.4)')!
    expect(mixed.map((n) => Math.round(n * 100) / 100)).toEqual([127.5, 63.75, 255, 0.4])
    expect(parseCssColor('color(srgb 1 1 1)')).toEqual([255, 255, 255, 1])
  })

  it('answers null for what it cannot read, so the caller keeps its own colour', () => {
    for (const value of ['', 'var(--mn-graph-stage)', 'color-mix(in srgb, red, blue)', 'color(display-p3 1 0 0)', 'rebeccapurple']) {
      expect(parseCssColor(value), value).toBeNull()
    }
  })
})

describe('mn-graph-three — implementation and skin contract', () => {
  const source = readFileSync(join(process.cwd(), 'src/mn-graph-three.ts'), 'utf8')
  const css = styleText(document.createElement('mn-graph-three'))

  it('uses the Garden perspective/orbit/raycast scene rather than the generic sphere graph', () => {
    expect(source).toContain('new THREE.WebGLRenderer')
    expect(source).toContain('new THREE.PerspectiveCamera')
    expect(source).toContain('new OrbitControls')
    expect(source).toContain('new THREE.Raycaster')
    expect(source).toContain('new THREE.MeshToonMaterial')
    expect(source).toContain('layoutGardenWorkspace')
    expect(source).toContain('layoutGardenDocument')
    expect(source).toContain('mn-graph-node-select')
    expect(source).toContain('mn-graph-node-activate')
    expect(source).not.toContain('sphereLayout')
  })

  it('keeps chrome skin-aware and draws the stage in the theme\'s own colours', () => {
    expect(css).toMatch(/--mn-color-accent/)
    expect(css).toMatch(/--mn-color-border-subtle/)
    expect(css).toMatch(/:host\(\[data-skin=['"]emporium['"]\]\)/)
    expect(css).toContain('var(--mn-graph-stage')
    // The old fixed garden greens are gone from the styles and from the scene.
    for (const old of ['#2a3328', '#d4e4be', '#b8d192', '#f8faf5']) expect(css).not.toContain(old)
    for (const old of ['0x2a3328', '0xe8eddf', '0x9cbd6a', '0xd4e4be', '0xb8d192']) expect(source).not.toContain(old)
  })

  it('reads only graph tokens that the token sheets define, in light and with a dark value where the ink must change', () => {
    const tokens = [...new Set(source.match(/--mn-graph-[a-z-]+/g) ?? [])]
    expect(tokens.length).toBeGreaterThan(25)
    const sheet = (name: string): string =>
      readFileSync(join(process.cwd(), '..', 'tokens', 'css', name), 'utf8')
    const light = sheet('semantic.css')
    const dark = sheet('theme-dark.css')
    for (const token of tokens) expect(light, token).toMatch(new RegExp(`\\n\\s*${token}:`))
    // The stage and the root follow other roles; the page and the hover ink are named in both sheets.
    for (const token of ['--mn-graph-page', '--mn-graph-lit', '--mn-graph-outline', '--mn-graph-edge']) {
      expect(dark, token).toMatch(new RegExp(`\\n\\s*${token}:`))
    }
  })
})
