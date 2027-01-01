/**
 * koch-app.ts: Koch on a page of its own, for a build that is not Sophia's: a bar, the graphs that can be opened, who may
 * open them, and the course (koch-course.ts) in the one that is chosen.
 */
import { LitElement, css, html, nothing } from 'lit'
import { customElement, query, state } from 'lit/decorators.js'
import type { HojaComposerDetail, HojaEditor } from '@shrubbery/hoja'
import type {
  MnAccessAddDetail,
  MnAccessManagerModel,
  MnAccessRemoveDetail,
  MnAccessRoleChangeDetail,
  MnConfirmationDialog,
  MnWorkspaceDetail,
  MnWorkspaceSummary,
} from '@shrubbery/components'
import { listApps } from '@shrubbery/components/app-registry'
import { LocaleController, t } from '@shrubbery/nucleus'
import { applySkinTheme, isVisualIdentitySkin, type Theme, type VisualIdentitySkin } from '@shrubbery/tokens'
import { persistAppearance, readAppearance } from './appearance.js'
import { createKochBackend, type KochRoom, type KochRoomAccessGrant } from './backend.js'
import type { KochActor } from './actor.js'
import { KOCH_STATUS_EVENT, type KochCourse, type KochPlace, type KochStatus } from './koch-course.js'
import './koch-course.js'
import { assertGraphId } from './vocabulary.js'

/** The graph that the address or the build names. Koch picks none itself. */
function namedGraphId(): string {
  const graphId = new URL(window.location.href).searchParams.get('graph')?.trim() || import.meta.env.VITE_KOCH_GRAPH_ID?.trim() || ''
  if (graphId) assertGraphId(graphId)
  return graphId
}

function browserStorage(): Storage | null {
  try { return window.localStorage } catch { return null }
}

const words = (error: unknown): string => error instanceof Error ? error.message : String(error)
const APPEARANCE = readAppearance(browserStorage())

@customElement('koch-app')
export class KochApp extends LitElement {
  protected readonly _locale = new LocaleController(this)
  private readonly graphId = namedGraphId()
  private readonly deployment = createKochBackend(this.graphId)
  @state() private status: KochStatus | null = null
  @state() private error = ''
  @state() private notice = ''
  @state() private actor: KochActor | null = null
  @state() private room: KochRoom | null = null
  @state() private rooms: readonly KochRoom[] = []
  @state() private roomsStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
  @state() private createRoomDraft = ''
  @state() private createRoomRequested = false
  @state() private busy = false
  @state() private accessGrants: readonly KochRoomAccessGrant[] = []
  @state() private accessModel: MnAccessManagerModel | null = null
  @state() private removing: MnAccessRemoveDetail | null = null
  @state() private activeSkin: VisualIdentitySkin = APPEARANCE.skin
  @state() private theme: Theme = APPEARANCE.theme
  @query('koch-course') private course?: KochCourse
  private place: KochPlace | null = null

  static styles = css`
    :host {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      height: 100dvh;
      color: var(--mn-color-text-primary);
      background: var(--mn-color-surface-base);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
    }
    * { box-sizing: border-box; }
    mn-top-bar { min-width: 0; }
    .choose { max-width: 44rem; width: 100%; margin: 0 auto; padding: var(--mn-space-6, 24px) var(--mn-space-4, 16px); overflow: auto; }
    .choose h1 { margin: 0 0 var(--mn-space-4, 16px); font-size: var(--mn-text-xl, 22px); font-weight: 500; }
    .choose ul { margin: 0 0 var(--mn-space-5, 20px); padding: 0; list-style: none; border-top: 1px solid var(--mn-color-border-default); }
    .choose li { border-bottom: 1px solid var(--mn-color-border-default); }
    .choose a { display: block; padding: var(--mn-space-3, 12px) 0; color: inherit; text-decoration: none; }
    .choose a:hover, .choose a:focus-visible { text-decoration: underline; }
    .error { color: var(--mn-color-danger-strong, #8e2f2b); }
    .notice { position: fixed; right: var(--mn-space-5, 20px); bottom: var(--mn-space-5, 20px); z-index: 6; display: flex; gap: var(--mn-space-3, 12px); align-items: center; padding: var(--mn-space-3, 12px); border: 1px solid var(--mn-color-border-default); background: var(--mn-color-surface-base); font-size: var(--mn-text-sm, 13px); }
    .create-room-backdrop { position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; padding: var(--mn-space-5, 20px); background: var(--mn-color-backdrop, rgb(16 28 22 / 0.36)); }
    .create-room-dialog { width: min(480px, 100%); }
    .create-room-dialog-header, .create-room-dialog-actions { display: flex; align-items: center; justify-content: space-between; gap: var(--mn-space-2, 8px); }
    .create-room-dialog-actions { justify-content: flex-end; }
    .create-room-dialog label > span { display: block; margin-bottom: 5px; font-size: var(--mn-text-2xs, 11px); }
  `

  connectedCallback(): void {
    super.connectedCallback()
    this.applyAppearance()
    void this.boot()
  }

  disconnectedCallback(): void {
    void this.deployment.close()
    super.disconnectedCallback()
  }

  private async boot(): Promise<void> {
    this.error = ''
    this.roomsStatus = 'loading'
    try {
      this.actor = await this.deployment.ready()
      this.rooms = await this.deployment.listRooms()
      this.roomsStatus = 'ready'
      if (!this.graphId) return
      this.room = this.rooms.find((candidate) => candidate.graphId === this.graphId) ?? null
      if (!this.room) {
        this.error = t('You cannot open the graph {graph}. Choose another, or ask its owner for access.', { graph: this.graphId })
        return
      }
      this.place = {
        graphId: this.graphId,
        title: this.room.title,
        role: this.room.role,
        actor: this.actor,
        source: this.deployment.source!,
        writer: this.deployment.writer,
        link: this.addressOf(this.graphId),
        pollMs: Math.max(5_000, this.deployment.source!.description.suggestedPollMs ?? 5_000),
      }
      this.requestUpdate()
      await this.refreshAccess()
    } catch (error) {
      this.roomsStatus = this.roomsStatus === 'loading' ? 'error' : this.roomsStatus
      this.error = words(error)
    }
  }

  private addressOf(graphId: string): string {
    const url = new URL(window.location.href)
    for (const name of ['room', 'actor', 'name']) url.searchParams.delete(name)
    url.searchParams.set('graph', graphId)
    return url.toString()
  }

  private openRoom(graphId: string): void {
    if (graphId === this.graphId) return
    const url = new URL(window.location.href)
    url.searchParams.set('graph', graphId)
    url.searchParams.delete('room')
    window.location.assign(url.toString())
  }

  private async refreshRooms(): Promise<void> {
    this.roomsStatus = 'loading'
    try {
      this.rooms = await this.deployment.listRooms()
      this.roomsStatus = 'ready'
    } catch (error) {
      this.roomsStatus = 'error'
      this.error = words(error)
    }
  }

  private openCreateRoom(): void {
    this.createRoomRequested = true
    requestAnimationFrame(() => this.renderRoot.querySelector<HojaEditor>('hoja-editor.create-room-editor')?.focus())
  }

  private async createRoom(): Promise<void> {
    this.busy = true
    try {
      const created = await this.deployment.createRoom(this.createRoomDraft)
      this.openRoom(created.graphId)
    } catch (error) {
      this.notice = t('The graph was not created: {error}', { error: words(error) })
    } finally {
      this.busy = false
    }
  }

  private async refreshAccess(notice = ''): Promise<void> {
    const service = this.deployment.roomAccess
    if (!service || !this.room) {
      this.accessGrants = []
      this.accessModel = null
      return
    }
    this.accessModel = {
      graphId: this.graphId,
      graphTitle: this.room!.title,
      currentRole: this.room!.role,
      status: 'loading',
      grants: this.accessGrants,
      busyAction: 'refresh',
    }
    try {
      this.accessGrants = await service.list()
      this.accessModel = {
        graphId: this.graphId,
        graphTitle: this.room!.title,
        currentRole: this.room!.role,
        status: 'ready',
        grants: this.accessGrants,
        notice: notice || null,
      }
    } catch (error) {
      this.accessModel = {
        graphId: this.graphId,
        graphTitle: this.room!.title,
        currentRole: this.room!.role,
        status: 'error',
        grants: this.accessGrants,
        error: words(error),
      }
    }
  }

  private async mutateAccess(
    action: 'add' | 'role' | 'remove',
    userId: string,
    operation: () => Promise<void>,
    notice: string,
  ): Promise<void> {
    if (!this.accessModel || !this.deployment.roomAccess || this.accessModel.busyAction) return
    this.accessModel = {
      ...this.accessModel,
      busyAction: action,
      busyUserId: userId,
      error: null,
      notice: null,
    }
    try {
      await operation()
      await this.refreshAccess(notice)
    } catch (error) {
      this.accessModel = {
        ...this.accessModel,
        status: this.accessGrants.length > 0 ? 'ready' : 'error',
        busyAction: null,
        busyUserId: null,
        error: words(error),
      }
    }
  }

  private addAccess(detail: MnAccessAddDetail): void {
    const service = this.deployment.roomAccess
    if (!service) return
    const userId = detail.userId.trim()
    if (!userId) return
    void this.mutateAccess(
      'add',
      userId,
      () => service.put(userId, detail),
      detail.role === 'editor'
        ? t('{name} can now practise in this graph.', { name: detail.displayName?.trim() || detail.email?.trim() || userId })
        : t('{name} can now look at this graph.', { name: detail.displayName?.trim() || detail.email?.trim() || userId }),
    )
  }

  private changeAccessRole(detail: MnAccessRoleChangeDetail): void {
    const service = this.deployment.roomAccess
    if (!service) return
    void this.mutateAccess(
      'role',
      detail.userId,
      () => service.put(detail.userId, { role: detail.role }),
      t('The role is changed.'),
    )
  }

  private confirmRemoval(detail: MnAccessRemoveDetail): void {
    const service = this.deployment.roomAccess
    this.removing = null
    if (!service) return
    void this.mutateAccess(
      'remove',
      detail.userId,
      () => service.remove(detail.userId),
      t('{name} can no longer open this graph.', { name: this.nameOf(detail) }),
    )
  }

  private nameOf({ userId }: MnAccessRemoveDetail): string {
    const grant = this.accessGrants.find((candidate) => candidate.userId === userId)
    return grant?.displayName?.trim() || grant?.email?.trim() || userId
  }

  private applyAppearance(): void {
    applySkinTheme({ skin: this.activeSkin, theme: this.theme })
    applySkinTheme({ skin: this.activeSkin, theme: this.theme, target: document.body })
  }

  private toggleTheme(): void {
    this.theme = this.theme === 'dark' ? 'light' : 'dark'
    persistAppearance(browserStorage(), { theme: this.theme })
    this.applyAppearance()
  }

  private selectSkin(event: CustomEvent<{ skin?: unknown }>): void {
    const chosen = event.detail?.skin
    if (!isVisualIdentitySkin(chosen)) return
    this.activeSkin = chosen
    persistAppearance(browserStorage(), { skin: chosen })
    this.applyAppearance()
  }

  render() {
    const garden = import.meta.env.VITE_GARDEN_APP_URL
    const apps = listApps({
      mode: 'local', allows: () => false, served: [], compute: false, routes: [], dev: false,
      declared: [], inShell: false, current: 'koch', graphId: this.graphId, addresses: garden ? { garden } : {},
    })
    const workspaces: readonly MnWorkspaceSummary[] = this.rooms.map((room) => ({ ...room, capabilities: {} }))
    const failed = this.status?.state === 'error' || (this.error !== '' && !this.place)
    const home = (): void => window.location.assign(apps.find((app) => app.id === 'garden')?.href ?? '/')
    return html`
      <mn-top-bar
        active-app="koch"
        .apps=${apps.filter((app) => app.inPlace)}
        .appLinks=${apps.filter((app) => !app.inPlace)}
        .breadcrumbs=${[{ id: 'koch', label: 'Koch', kind: 'view', current: true }]}
        .workspaces=${workspaces}
        .workspaceStatus=${this.roomsStatus}
        .workspaceError=${this.roomsStatus === 'error' ? this.error : ''}
        .activeWorkspaceId=${this.graphId}
        .access=${this.accessModel}
        .isDark=${this.theme === 'dark'}
        .activeSkin=${this.activeSkin}
        @mn-workspace-refresh=${() => void this.refreshRooms()}
        @mn-workspace-select=${(event: CustomEvent<MnWorkspaceDetail>) => this.openRoom(event.detail.workspace.graphId)}
        @mn-workspace-create=${() => this.openCreateRoom()}
        @mn-access-open=${() => { if (this.accessModel?.status === 'idle') void this.refreshAccess() }}
        @mn-access-refresh=${() => void this.refreshAccess()}
        @mn-access-add=${(event: CustomEvent<MnAccessAddDetail>) => this.addAccess(event.detail)}
        @mn-access-role-change=${(event: CustomEvent<MnAccessRoleChangeDetail>) => this.changeAccessRole(event.detail)}
        @mn-access-remove=${(event: CustomEvent<MnAccessRemoveDetail>) => { this.removing = event.detail }}
        @mn-theme-toggle=${() => this.toggleTheme()}
        @mn-skin-select=${(event: CustomEvent<{ skin?: unknown }>) => this.selectSkin(event)}
        @mn-settings-toggle=${() => window.location.assign(new URL('/settings', garden || window.location.href).href)}
        @mn-navigate-home=${home}
      >
        ${this.actor ? html`<mn-badge slot="actions" size="sm" state="neutral" .label=${this.actor.displayName}></mn-badge>` : nothing}
        ${failed
          ? html`<mn-button slot="actions" size="xs" variant="secondary" icon="refresh" @click=${() => void (this.course ? this.course.load() : this.boot())}>${t('Try again')}</mn-button>`
          : nothing}
      </mn-top-bar>

      ${this.place
        ? html`<koch-course .place=${this.place} .accessGrants=${this.accessGrants} @koch-status=${(event: CustomEvent<KochStatus>) => { this.status = event.detail }}></koch-course>`
        : html`
            <main class="choose">
              <h1>${t('Choose a graph to practise in')}</h1>
              ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
              ${this.roomsStatus === 'ready' && this.rooms.length > 0
                ? html`<ul>${this.rooms.map((room) => html`<li><a href=${this.addressOf(room.graphId)} data-graph-id=${room.graphId}>${room.title}</a></li>`)}</ul>`
                : nothing}
              ${this.roomsStatus === 'ready' ? html`<mn-button variant="secondary" icon="plus" @click=${() => this.openCreateRoom()}>${t('New graph')}</mn-button>` : nothing}
            </main>`}

      ${this.createRoomRequested
        ? html`
            <div
              class="create-room-backdrop"
              role="presentation"
              @click=${(event: MouseEvent) => { if (event.target === event.currentTarget && !this.busy) this.createRoomRequested = false }}
              @keydown=${(event: KeyboardEvent) => { if (event.key === 'Escape' && !this.busy) this.createRoomRequested = false }}
            >
              <mn-card class="create-room-dialog" role="dialog" aria-modal="true" aria-label=${t('New graph')}>
                <div slot="header" class="create-room-dialog-header">
                  <strong>${t('New graph')}</strong>
                  <mn-button size="xs" variant="ghost" icon="x" aria-label=${t('Close')} .disabled=${this.busy} @click=${() => { this.createRoomRequested = false }}></mn-button>
                </div>
                <label>
                  <span>${t('Graph title')}</span>
                  <hoja-editor
                    class="create-room-editor"
                    posture="composer"
                    .valueKey=${'create-koch-graph'}
                    .value=${this.createRoomDraft}
                    .disabled=${this.busy}
                    .label=${t('Graph title')}
                    .placeholder=${t('Evening practice')}
                    @hoja-change=${(event: CustomEvent<HojaComposerDetail>) => { this.createRoomDraft = event.detail.value }}
                    @hoja-submit=${(event: CustomEvent<HojaComposerDetail>) => { this.createRoomDraft = event.detail.value; void this.createRoom() }}
                  ></hoja-editor>
                </label>
                <div slot="footer" class="create-room-dialog-actions">
                  <mn-button variant="ghost" .disabled=${this.busy} @click=${() => { this.createRoomRequested = false }}>${t('Cancel')}</mn-button>
                  <mn-button .loading=${this.busy} .disabled=${!this.createRoomDraft.trim()} @click=${() => void this.createRoom()}>${t('Create graph')}</mn-button>
                </div>
              </mn-card>
            </div>
          `
        : nothing}

      <mn-confirmation-dialog
        variant="danger"
        .open=${this.removing !== null}
        .message=${this.removing ? t('Remove {name} from {graph}?', { name: this.nameOf(this.removing), graph: this.room?.title ?? this.graphId }) : ''}
        @mn-confirm=${() => { if (this.removing) this.confirmRemoval(this.removing) }}
        @mn-cancel=${() => { this.removing = null }}
      ></mn-confirmation-dialog>

      ${this.notice
        ? html`<div class="notice" role="status"><span>${this.notice}</span><mn-button size="xs" variant="ghost" icon="x" aria-label=${t('Dismiss')} @click=${() => { this.notice = '' }}></mn-button></div>`
        : nothing}
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'koch-app': KochApp
  }
}
