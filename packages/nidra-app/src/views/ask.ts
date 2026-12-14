/**
 * Ask: a conversation with Nidra, the being Sophia Compute runs for this graph (`nidra-chat-v1`).
 *
 * The house chat surface (`<sh-chat-host>` over the hosted chat service, pinned to Nidra's workflow): every conversation
 * is a Compute session, so its history, its forks ("Branch from here" on a message: a new conversation that goes on
 * from the old one up to there) and reattaching after a reload are Compute's. Nidra answers by asking its engine
 * (`nidra_ask`); each such call is drawn as the question it asked (`<nidra-answer>`: the steps, the answer, the SQL,
 * the rows), read from the record the service keeps in the graph. The conversations are listed beside it.
 */
import { makeHostedChatService, type ChatPanelFace, type ChatService, type ShChatHost } from '@shrubbery/runtime'
import type { ToolCall } from '@shrubbery/chat-kernel'
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import { NIDRA_WORKFLOW, type ComputeNidra, type NidraClient } from '../api.js'
import '../answer.js'
import { NIDRA_TELL_EVENT } from '../answer.js'
import { nidraMark } from '../mark.js'
import { QUESTION_TOOLS, questionIdOfTool } from '../question.js'
import type { NidraContract } from '../shell.js'
import { problem, when } from '../ui.js'

const EXAMPLES = [
  'Which five genres have the most tracks?',
  'Who are the ten customers who spent the most?',
  'How many tracks does each media type have?',
]

interface ListedConversation {
  readonly id: string
  readonly title: string
  readonly updatedAt: string | null
  readonly forkOf: string | null
}

/** The chat service for Nidra's conversations: Compute's sessions of `nidra-chat-v1` in this graph, through gardend. */
export function nidraChatService(client: NidraClient, token: () => string | undefined, graphId: string, userId: () => string): ChatService {
  let storage: Storage | null = null
  try {
    storage = window.localStorage
  } catch {
    storage = null
  }
  return makeHostedChatService({
    graphBaseUrl: () => client.computeBase,
    graphId: () => graphId,
    // gardend binds every invocation to the caller it authenticated (actorRef user:<X-User-ID>) and the graph to its
    // owner; the page says the same, so a gardend that does not bind them is told the truth.
    userId,
    token,
    viaLocalService: true,
    storage,
    storageKeyPrefix: 'nidra:chat:v1',
    graphOwnerPrincipal: () => 'user:owner',
    pinnedWorkflow: { name: NIDRA_WORKFLOW, label: 'Nidra' },
  })
}

export class NidraAsk extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) graphId = 'nidra'
  @property({ attribute: false }) compute: ComputeNidra | null = null
  @property({ type: String }) userId: string | null = null

  @state() private service: ChatService | null = null
  @state() private sessionId: string | null = null
  @state() private conversations: ListedConversation[] | null = null
  @state() private listError: string | null = null
  @state() private current: string | null = null
  private unsubscribe: (() => void) | null = null
  private face: ChatPanelFace | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener(NIDRA_TELL_EVENT, this.onTell as EventListener)
    if (!this.service) this.bind()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener(NIDRA_TELL_EVENT, this.onTell as EventListener)
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  private bind(): void {
    const service = nidraChatService(this.client, () => this.contract?.auth?.token() ?? undefined, this.graphId, () => this.userId ?? 'owner')
    this.service = service
    this.unsubscribe = service.subscribe?.(() => void this.loadConversations()) ?? null
    void this.start(service)
  }

  /** The conversation this page last had open, else a fresh one (Compute begins it with the first message). */
  private async start(service: ChatService): Promise<void> {
    const slot = service.activeSlot
    const bound = service.slotSessions()[slot]
    if (bound) {
      this.sessionId = bound
    } else {
      const fresh = await service.createSession({ graphId: this.graphId, title: null })
      service.bindSlotSession(slot, fresh.id)
      this.sessionId = fresh.id
    }
    void this.loadConversations()
  }

  private async loadConversations(): Promise<void> {
    const service = this.service
    if (!service) return
    try {
      const listed = service.listConversations ? await service.listConversations() : null
      if (listed) {
        this.conversations = listed
          .filter(item => item.kind === 'live')
          .map(item => ({
            id: item.id,
            title: item.title,
            updatedAt: item.updatedAt ?? null,
            forkOf: item.continuesConversation?.title ?? (item.continuesConversation ? 'an earlier conversation' : null),
          }))
      } else {
        this.conversations = (await service.listSessions()).map(item => ({ id: item.id, title: item.title ?? 'New conversation', updatedAt: item.updated_at, forkOf: null }))
      }
      this.listError = null
      // The conversation open now, as the chat host left it (a fork binds itself to the slot).
      this.current = service.slotSessions()[service.activeSlot] ?? this.sessionId
    } catch (error) {
      this.listError = `The conversations could not be listed: ${(error as Error).message}`
    }
  }

  private host(): ShChatHost | null {
    return this.querySelector('sh-chat-host') as ShChatHost | null
  }

  private openConversation(id: string): void {
    const service = this.service
    if (!service) return
    service.bindSlotSession(service.activeSlot, id)
    this.sessionId = id
    this.current = id
  }

  private async newConversation(): Promise<void> {
    const service = this.service
    if (!service) return
    const fresh = await service.createSession({ graphId: this.graphId, title: null })
    this.openConversation(fresh.id)
    void this.loadConversations()
  }

  /** "Tell Nidra" from a correction: the words go to Nidra as the person's next message in this conversation. */
  private readonly onTell = (event: CustomEvent<{ text: string }>) => {
    const store = this.host()?.store
    if (store && event.detail?.text) store.send(event.detail.text)
  }

  private panelFace(): ChatPanelFace {
    if (this.face) return this.face
    this.face = {
      assistantLabel: 'Nidra',
      emptyIcon: '☾',
      emptyTitle: 'Ask Nidra about your data',
      emptyDescription: 'Nidra reads the catalog in this garden, has its engine write and run the SQL, and shows you what it did. Ask in plain words.',
      emptySuggestions: EXAMPLES.map(text => ({ label: text, prompt: text })),
      composerPlaceholder: 'Ask about your data in plain words…',
      toolsExpandedByDefault: true,
      accessNote: {
        mode: 'write',
        label: 'Nidra reads your catalog and its glossary, and asks its engine.',
        detail: 'It changes only what you ask it to: a certification in the glossary (kept with who and when), and its own memory.',
      },
      renderToolFace: (tool: ToolCall) => {
        if (!QUESTION_TOOLS.has(tool.tool)) return null
        return html`<nidra-answer .client=${this.client} .contract=${this.contract} .graphId=${this.graphId}
          .questionId=${questionIdOfTool(tool)} .follow=${tool.status === 'running' || tool.status === 'pending'}
          .being=${this.compute?.being ?? null} .userId=${this.userId} compact ?stepsOpen=${tool.status === 'running'}></nidra-answer>`
      },
    }
    return this.face
  }

  private renderConversations() {
    const being = this.compute?.being
    return html`
      <aside class="nidra-conversations" aria-label="Conversations with Nidra">
        <div class="nidra-being-line">
          ${nidraMark(22)}
          <div>
            <strong>${being?.label ?? 'Nidra'}</strong>
            <span class="nidra-quiet">${this.compute ? html`${this.compute.routing.model} · ${this.compute.routing.provider}` : 'a being of Sophia Compute'}</span>
          </div>
        </div>
        <mn-button variant="secondary" size="sm" icon="plus" @click=${() => void this.newConversation()}>New conversation</mn-button>
        ${problem(this.listError, () => void this.loadConversations())}
        <ul>
          ${(this.conversations ?? []).map(item => html`
            <li>
              <button type="button" class="nidra-history-item" aria-current=${item.id === (this.current ?? this.sessionId) ? 'true' : 'false'} @click=${() => this.openConversation(item.id)}>
                <span class="nidra-history-q">${item.title || 'New conversation'}</span>
                <span class="nidra-quiet nidra-history-meta">
                  ${item.forkOf ? html`<span class="nidra-fork" title="A fork: it goes on from another conversation">⑂ fork of ${item.forkOf}</span> · ` : nothing}
                  ${item.updatedAt ? when(item.updatedAt) : 'not begun'}
                </span>
              </button>
            </li>`)}
        </ul>
        <p class="nidra-quiet nidra-small">Each conversation is a session of Nidra in Sophia Compute. Branch from any of your messages to fork one.</p>
      </aside>`
  }

  render() {
    if (!this.service) return nothing
    return html`
      <div class="nidra-ask nidra-ask-chat">
        ${this.renderConversations()}
        <div class="nidra-chat-column">
          ${this.sessionId
            ? html`<sh-chat-host class="nidra-chat-host" .service=${this.service} .sessionId=${this.sessionId} .presentation=${'rail'}
                .panelFace=${this.panelFace()}></sh-chat-host>`
            : nothing}
        </div>
      </div>`
  }
}

if (!customElements.get('nidra-ask')) customElements.define('nidra-ask', NidraAsk)
