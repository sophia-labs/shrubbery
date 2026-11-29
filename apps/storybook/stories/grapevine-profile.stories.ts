/**
 * Grapevine / Agent profile: the agent chip, the profile card it opens, and the full profile page
 * that extends the technical dossier (choreo-agent-profile). The avatar is the agent's self-image
 * (agt:SelfImage) when it drew one, otherwise the generated mark from its identity.
 */
import type { Meta, StoryObj } from '@storybook/web-components'
import { html } from 'lit'
import { GvAgentProfilePage, GvThreadPane, type GvAgent } from '@shrubbery/grapevine'
import { AGENTS, BASHO, CATALOGUE, CLOCK, DIRECTORY, FERRIS, JUNIPER, MARTA, MODES, NOW, PROFILES, SOPHIA, THREADS } from '@shrubbery/grapevine/fixtures'

void GvAgentProfilePage
void GvThreadPane

const meta: Meta = { title: 'Grapevine/Agent profile', parameters: { layout: 'fullscreen' } }
export default meta
type Story = StoryObj

const modeOf = (a: GvAgent) => MODES.find(m => m.iri === a.defaultModeIri) ?? null

/** Chips at every size, with their mode: self-images for Basho and Juniper, generated marks for the rest. */
export const AgentChips: Story = {
  render: () => html`<div style="padding:20px;display:grid;gap:18px">
    ${(['xs', 'sm', 'md', 'lg'] as const).map(size => html`<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:center">
      ${AGENTS.map(a => html`<gv-agent-chip .agent=${a} .mode=${modeOf(a)} size=${size} interactive></gv-agent-chip>`)}
    </div>`)}
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center">
      ${AGENTS.map(a => html`<gv-agent-mark .agent=${a} size="xl"></gv-agent-mark>`)}
      ${AGENTS.map(a => html`<gv-agent-mark .agent=${a} size="xl" generated-only></gv-agent-mark>`)}
    </div>
  </div>`,
}

/** The profile cards, side by side. */
export const ProfileCards: Story = {
  render: () => html`<div style="padding:20px;display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">
    ${[BASHO, JUNIPER, FERRIS, SOPHIA].map(a => html`<gv-agent-card .agent=${a} .profile=${PROFILES[a.agentUri]} .mode=${modeOf(a)} .now=${NOW}></gv-agent-card>`)}
  </div>`,
}

/** In a thread: tapping Quill's chip opens its card over the pane. */
export const CardInThread: Story = {
  render: () => html`<div style="height:100vh;display:flex"><gv-thread-pane style="flex:1;min-width:0" .thread=${THREADS.ordinary} .directory=${DIRECTORY} me=${MARTA}
    .clock=${CLOCK} .profiles=${PROFILES} .now=${NOW}></gv-thread-pane></div>`,
  play: async ({ canvasElement }) => {
    const pane = canvasElement.querySelector('gv-thread-pane') as GvThreadPane
    await pane.updateComplete
    const header = pane.shadowRoot!.querySelector('gv-session-header')!
    await (header as unknown as { updateComplete: Promise<unknown> }).updateComplete
    const chips = [...header.shadowRoot!.querySelectorAll('gv-agent-chip')]
    const quill = chips.find(c => (c as unknown as { agent: GvAgent }).agent?.displayName === 'Quill')
    quill?.shadowRoot?.querySelector('button')?.click()
  },
}

const page = (a: GvAgent) => html`<gv-agent-profile .agent=${a} .profile=${PROFILES[a.agentUri]} .modes=${MODES} .catalogue=${CATALOGUE} graph-id="grapevine" .now=${NOW} .clock=${CLOCK}></gv-agent-profile>`

/** Basho: its own ink-circle self-image, a haiku bio, stricter conduct of its own. */
export const ProfileBasho: Story = { render: () => page(BASHO) }
/** Juniper: a self-image with a variant for its Host mode. */
export const ProfileJuniper: Story = { render: () => page(JUNIPER) }
/** Ferris: no self-image yet (the generated mark stands in), no bio of its own, a write mode with approval gates. */
export const ProfileFerris: Story = { render: () => page(FERRIS) }
/** The house agent the first run puts in the room. */
export const ProfileHouseAgent: Story = { render: () => page(SOPHIA) }
