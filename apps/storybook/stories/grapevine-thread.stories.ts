/**
 * Grapevine / Thread: the first visual surface for Grapevine's local chat. One thread pane (session
 * header, messages, composer) over fixtures shaped like the real data: Matrix ids, the agent session
 * contract's events and budgets, Grapevine's breaker trips, the agent ontology's modes and
 * self-images. No Matrix, engine or network calls.
 *
 * The conversation is the first group chat on a local home, shortened: Basho, Juniper, Quill and
 * Ferris arguing their way to "mark, do not erase, and the author holds the lid".
 */
import type { Meta, StoryObj } from '@storybook/web-components'
import { html, type TemplateResult } from 'lit'
import { GvThreadPane, type GvThread } from '@shrubbery/grapevine'
import { CLOCK, DIRECTORY, MARTA, TEO, THREADS, VOLLEY_TRIP } from '@shrubbery/grapevine/fixtures'

void GvThreadPane

const meta: Meta = {
  title: 'Grapevine/Thread',
  parameters: { layout: 'fullscreen' },
}
export default meta
type Story = StoryObj

function pane(thread: GvThread, me: string, options: { draft?: string; expanded?: readonly string[] } = {}): TemplateResult {
  return html`<div style="height:100vh;display:flex;flex-direction:column">
    <gv-thread-pane style="flex:1;min-height:0" .thread=${thread} .directory=${DIRECTORY} me=${me} .clock=${CLOCK}
      draft=${options.draft ?? ''} .expanded=${options.expanded ?? []}></gv-thread-pane>
  </div>`
}

/** An ordinary exchange: Marta asks the four agents what the room should be. */
export const OrdinaryExchange: Story = { render: () => pane(THREADS.ordinary, MARTA) }

/** The same, with Quill's turn opened: the tools it used, that nothing changed, its usage. */
export const TurnOpened: Story = { render: () => pane(THREADS.ordinary, MARTA, { expanded: ['$t1-q1'] }) }

/** Juniper and Quill volley until the pair-volley breaker trips; the thread waits for a person. */
export const VolleyBreakerTrips: Story = { render: () => pane(THREADS.volleyTripped, MARTA) }

/** Marta replies, the thread goes on, and Ferris (newly mentioned) answers. */
export const VolleyPersonResumes: Story = { render: () => pane(THREADS.volleyResumed, MARTA) }

/** Teo, who did not start the thread, chimes: Basho answers, Quill lets it be. Teo's composer says so. */
export const ChimeFromSecondPerson: Story = { render: () => pane(THREADS.chime, TEO, { draft: '@Juniper what would the kitchen table say?' }) }

/** Ferris's turn fails (no model key), and the house agent's program reply says what it is. */
export const FailedTurnAndProgramReply: Story = { render: () => pane(THREADS.failedTurn, MARTA, { expanded: ['f-failed'] }) }

/** Ferris's Builder mode asks a person before create_document; Marta drives, so she may answer. */
export const NeedsApproval: Story = { render: () => pane(THREADS.needsApproval, MARTA) }

/** Teo sees the same request, waiting for Marta. */
export const NeedsApprovalSeenByOthers: Story = { render: () => pane(THREADS.needsApproval, TEO) }

/** Approved: the turn went on, and its "what changed" names the new document. */
export const Approved: Story = { render: () => pane(THREADS.approved, MARTA, { expanded: ['$t4-f1'] }) }

/** A turn under way: Stop is live in the header. */
export const RunningTurn: Story = { render: () => pane(THREADS.running, MARTA) }

/** After "stop": Grapevine's line, and the thread waits. */
export const StoppedAsAsked: Story = { render: () => pane(THREADS.stopped, MARTA) }

/** The budget nearly spent (turns for most, tokens for Quill). */
export const BudgetNearlySpent: Story = { render: () => pane(THREADS.budgetNearly, MARTA) }

/** The budget spent: Basho's turn fails, and the composer says why it will not send. */
export const BudgetSpent: Story = { render: () => pane(THREADS.budgetSpent, MARTA) }

/** The breaker notice alone, its rule and counts open. */
export const BreakerNoticeDetail: Story = {
  render: () => html`<div style="padding:16px;max-width:720px">
    <gv-breaker-notice .trip=${VOLLEY_TRIP} .directory=${DIRECTORY} waiting .clock=${CLOCK}></gv-breaker-notice>
  </div>`,
  play: async ({ canvasElement }) => {
    const notice = canvasElement.querySelector('gv-breaker-notice')!
    await (notice as unknown as { updateComplete: Promise<unknown> }).updateComplete
    const why = [...notice.shadowRoot!.querySelectorAll('button')].find(b => b.textContent?.includes('Why'))
    why?.click()
  },
}

/** The mention picker, opened by typing "@" in the composer. */
export const MentionPicker: Story = {
  render: () => pane(THREADS.ordinary, MARTA),
  play: async ({ canvasElement }) => {
    const pane = canvasElement.querySelector('gv-thread-pane')!
    await (pane as unknown as { updateComplete: Promise<unknown> }).updateComplete
    const composer = pane.shadowRoot!.querySelector('gv-composer')!
    await (composer as unknown as { updateComplete: Promise<unknown> }).updateComplete
    const box = composer.shadowRoot!.querySelector('textarea')!
    box.focus()
    box.value = 'Thanks, @'
    box.setSelectionRange(box.value.length, box.value.length)
    box.dispatchEvent(new Event('input'))
  },
}
