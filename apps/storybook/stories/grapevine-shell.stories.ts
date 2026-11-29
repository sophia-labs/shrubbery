/**
 * Grapevine / Room and shell: the room as a lobby of threads, the room list, the three-column shell
 * that collapses to one column on a phone, the status strip, the first run's screens and the
 * "what is kept" panel. Each column is a pane another app can host alone.
 */
import type { Meta, StoryObj } from '@storybook/web-components'
import { html } from 'lit'
import { GvShell } from '@shrubbery/grapevine'
import { CHIME, CLOCK, DIRECTORY, MARTA, NOW, PROFILES, ROOMS, SERVICES, SERVICES_COMPUTE_DOWN, SERVICES_NO_KEY } from '@shrubbery/grapevine/fixtures'

void GvShell

const meta: Meta = { title: 'Grapevine/Room and shell', parameters: { layout: 'fullscreen' } }
export default meta
type Story = StoryObj

const shell = (view: 'rooms' | 'threads' | 'thread', services = SERVICES) => html`<div style="height:100vh">
  <gv-shell .rooms=${ROOMS} .directory=${DIRECTORY} .services=${services} .profiles=${PROFILES} me=${MARTA}
    room-id=${ROOMS[0]!.roomId} thread-key=${CHIME.threadKey} view=${view} .clock=${CLOCK} .now=${NOW}></gv-shell>
</div>`

/** The shell: rooms, General's threads, the open thread. On a phone, the open thread. */
export const Shell: Story = { render: () => shell('thread') }
/** On a phone, the room's threads (Back from a thread). */
export const ShellPhoneThreads: Story = { render: () => shell('threads') }
/** On a phone, the room list. */
export const ShellPhoneRooms: Story = { render: () => shell('rooms') }
/** The first evening: no model key yet, Compute running. */
export const ShellNoModelKey: Story = { render: () => shell('thread', SERVICES_NO_KEY) }

/** The room alone, as a pane: a lobby of thread cards, the ones that want a person first. */
export const RoomLobby: Story = {
  render: () => html`<div style="height:100vh;max-width:460px"><gv-room-lobby .room=${ROOMS[0]} .directory=${DIRECTORY} me=${MARTA} selected-thread=${CHIME.threadKey} .clock=${CLOCK}></gv-room-lobby></div>`,
}

/** The status strip in its three states. */
export const StatusStrip: Story = {
  render: () => html`<div style="display:grid;gap:12px;padding:16px 0">
    <gv-status-strip .services=${SERVICES}></gv-status-strip>
    <gv-status-strip .services=${SERVICES_NO_KEY}></gv-status-strip>
    <gv-status-strip .services=${SERVICES_COMPUTE_DOWN}></gv-status-strip>
  </div>`,
}

/** First run, step 0: the server name, fixed forever at the first start. */
export const FirstRunServerName: Story = { render: () => html`<gv-first-run step="server-name" .services=${SERVICES}></gv-first-run>` }
/** First run, after the first start: the name is shown, not asked. */
export const FirstRunServerNameFixed: Story = { render: () => html`<gv-first-run step="server-name" name-fixed .services=${SERVICES}></gv-first-run>` }
/** First run: Grapevine's consent. */
export const FirstRunGrapevineConsent: Story = { render: () => html`<gv-first-run step="grapevine" .services=${SERVICES}></gv-first-run>` }
/** First run: the run-records consent. */
export const FirstRunRecordsConsent: Story = { render: () => html`<gv-first-run step="records" .services=${SERVICES}></gv-first-run>` }
/** First run: done, with no model key yet. */
export const FirstRunDone: Story = { render: () => html`<gv-first-run step="done" .services=${SERVICES_NO_KEY}></gv-first-run>` }

/** What is kept: with run records and a model key. */
export const WhatIsKept: Story = { render: () => html`<gv-what-is-kept .services=${SERVICES}></gv-what-is-kept>` }
/** What is kept: no run records, no model key. */
export const WhatIsKeptNoRecords: Story = { render: () => html`<gv-what-is-kept .services=${SERVICES_NO_KEY}></gv-what-is-kept>` }
