/**
 * @shrubbery/grapevine: Grapevine's chat surface as backend-free Lit panes. Importing this module
 * registers the elements. Data in (the shapes in ./model), intents out (DOM events); no Matrix,
 * engine or network calls.
 */
export * from './model/index.js'
export { GvAgentMark, type GvMarkSize } from './gv-agent-mark.js'
export { GvAgentChip, GvModePill, type GvAgentOpenDetail } from './gv-agent-chip.js'
export { GvBudgetMeter } from './gv-budget-meter.js'
export { GvSessionHeader, type GvStopDetail } from './gv-session-header.js'
export { GvBreakerNotice, type GvContinueDetail } from './gv-breaker-notice.js'
export { GvTurnDetail } from './gv-turn-detail.js'
export { GvApprovalCard, type GvApprovalDetail } from './gv-approval-card.js'
export { GvThreadView, itemKey } from './gv-thread-view.js'
export { GvComposer, type GvSendDetail } from './gv-composer.js'
export { GvThreadPane, threadTitle } from './gv-thread-pane.js'
export { GvAgentCard, type GvProfileOpenDetail } from './gv-agent-card.js'
export { GvAgentProfilePage, dossierAgent, dossierModes } from './gv-agent-profile.js'
export { GvThreadCard, GvRoomLobby, GvRoomList, type GvThreadOpenDetail, type GvRoomOpenDetail } from './gv-room.js'
export { GvStatusStrip, GvFirstRun, GvWhatIsKept, type GvFirstRunStep, type GvFirstRunDetail } from './gv-status.js'
export { GvShell, type GvShellView } from './gv-shell.js'
