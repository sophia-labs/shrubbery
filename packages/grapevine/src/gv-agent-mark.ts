/**
 * gv-agent-mark: an agent's face. Its self-image (an `agt:SelfImage`, the image the agent made of
 * itself) when it has one, its mode variant when the agent made one for the mode it runs in, and
 * otherwise the generated mark: the nucleus agent mark's botanical colour and arrangement, with the
 * agent's initial, so every agent looks like someone.
 *
 * People use `mn-avatar` (round); agents use this (a rounded square), so the two never blur.
 */

import { LitElement, css, html, nothing, svg, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from '@shrubbery/components/skin-aware'
import { markShape } from './model/mark.js'
import type { GvAgent } from './model/types.js'

export type GvMarkSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const PX: Readonly<Record<GvMarkSize, number>> = { xs: 20, sm: 28, md: 36, lg: 52, xl: 112 }

@customElement('gv-agent-mark')
export class GvAgentMark extends SkinAware(LitElement) {
  @property({ attribute: false }) agent: GvAgent | null = null
  /** The mode the agent runs in: its variant of the self-image is shown when it has one. */
  @property({ type: String, attribute: 'mode-iri' }) modeIri = ''
  @property({ type: String, reflect: true }) size: GvMarkSize = 'md'
  /** Draw the generated mark even when a self-image exists (the profile shows both). */
  @property({ type: Boolean, attribute: 'generated-only' }) generatedOnly = false

  static styles = css`
    :host { display: inline-block; flex: none; line-height: 0; }
    .tile {
      position: relative; display: grid; place-items: center; overflow: hidden;
      width: var(--gv-mark-px); height: var(--gv-mark-px);
      border-radius: calc(var(--gv-mark-px) * 0.28);
      border: 1px solid color-mix(in srgb, var(--agent-color) 45%, transparent);
      background: color-mix(in srgb, var(--agent-color) 20%, var(--mn-color-surface-raised, #fff));
      color: color-mix(in srgb, var(--agent-color) 70%, var(--mn-color-text-primary, #1c2420));
    }
    svg.motif { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0.5; }
    .initials {
      position: relative;
      font: 650 calc(var(--gv-mark-px) * 0.46) / 1 var(--mn-font-display, Georgia, serif);
      letter-spacing: -0.02em;
      text-shadow: 0 0 calc(var(--gv-mark-px) * 0.08) var(--mn-color-surface-raised, #fff);
    }
    .initials.two { font-size: calc(var(--gv-mark-px) * 0.36); }
    img { width: 100%; height: 100%; object-fit: cover; display: block; }
  `

  private image() {
    const agent = this.agent
    if (!agent || this.generatedOnly) return null
    return (this.modeIri && agent.selfImageByMode?.[this.modeIri]) || agent.selfImage
  }

  render(): TemplateResult {
    const agent = this.agent
    const px = PX[this.size] ?? PX.md
    const shape = markShape(agent?.agentId ?? '', agent?.displayName ?? '?')
    const image = this.image()
    const name = agent?.displayName ?? 'Agent'
    const label = image ? `${name}, as ${name} drew itself` : `${name}: generated mark, ${shape.mark.colorName}`
    return html`<span class="tile" role="img" aria-label=${label} style=${`--gv-mark-px:${px}px;--agent-color:${shape.mark.color}`}>
      ${image
        ? html`<img src=${image.src} alt="" />`
        : html`${px >= 28 ? svg`<svg class="motif" viewBox="0 0 40 40" aria-hidden="true">
              <path d=${shape.stems} fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
              ${shape.leaves.map(([cx, cy, rx, ry, rot]) => svg`<ellipse cx=${cx} cy=${cy} rx=${rx} ry=${ry} transform=${`rotate(${rot} ${cx} ${cy})`} fill="currentColor"></ellipse>`)}
            </svg>` : nothing}
            <span class="initials ${shape.initials.length > 1 ? 'two' : ''}" aria-hidden="true">${shape.initials}</span>`}
    </span>`
  }
}

declare global { interface HTMLElementTagNameMap { 'gv-agent-mark': GvAgentMark } }
