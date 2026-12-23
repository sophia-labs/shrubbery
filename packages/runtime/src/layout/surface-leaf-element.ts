/**
 * surface-leaf-element.ts: one leaf inside what another leaf draws.
 *
 * The right pane is one leaf that draws its own tab strip and keeps the live
 * chat mounted behind whatever tab is shown. A panel in it that is a leaf of its
 * own cannot be a sibling of that leaf, because the strip and the chat are not
 * nodes of the layout. This element puts such a leaf there. It has everything
 * from the Surface around it: faces, resources, session and hosts.
 */
import type { ViewDescriptor } from '@shrubbery/nucleus/layout'
import type { Disposer } from './leaf-host.js'

export interface SurfaceLeaf {
  /** Unlike the id of any other leaf on the Surface. */
  readonly id: string
  readonly descriptor: ViewDescriptor
}

/** What the element asks of the Surface it stands in. */
export interface SurfaceLeafParent {
  mountLeafInto(target: HTMLElement, leaf: SurfaceLeaf): Disposer
}

export const SURFACE_LEAF_TAG = 'sh-surface-leaf'

const isParent = (element: Element | null): element is Element & SurfaceLeafParent =>
  typeof (element as Partial<SurfaceLeafParent> | null)?.mountLeafInto === 'function'

export interface SurfaceLeafElement extends HTMLElement {
  leaf: SurfaceLeaf | null
}

/** The class is made here, because this module is also loaded where there is no DOM. */
export function defineSurfaceLeafElement(): void {
  if (customElements.get(SURFACE_LEAF_TAG)) return

  class ShSurfaceLeaf extends HTMLElement implements SurfaceLeafElement {
    private wanted: SurfaceLeaf | null = null
    private signature = ''
    private unmount: Disposer | null = null

    get leaf(): SurfaceLeaf | null {
      return this.wanted
    }

    set leaf(next: SurfaceLeaf | null) {
      const signature = next ? JSON.stringify([next.id, next.descriptor]) : ''
      if (signature === this.signature) return
      this.wanted = next
      this.signature = signature
      this.drop()
      if (this.isConnected) this.take()
    }

    connectedCallback(): void {
      this.style.cssText = 'display:block;flex:1 1 auto;width:100%;height:100%;min-width:0;min-height:0;'
      this.take()
    }

    disconnectedCallback(): void {
      // Moved within the page, it is connected again by then, and keeps its view.
      queueMicrotask(() => {
        if (!this.isConnected) this.drop()
      })
    }

    private take(): void {
      if (this.unmount || !this.wanted) return
      const surface = this.closest('[data-workspace-surface]')
      if (isParent(surface)) this.unmount = surface.mountLeafInto(this, this.wanted)
    }

    private drop(): void {
      this.unmount?.()
      this.unmount = null
    }
  }

  customElements.define(SURFACE_LEAF_TAG, ShSurfaceLeaf)
}
