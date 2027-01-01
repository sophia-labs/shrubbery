/**
 * The ORGANISM — a plain Vite app that boots the REAL render host against REAL
 * RDF, with NO mock.
 *
 * Two flavours of "real" sit side by side, chosen by the `source` selector:
 *   - GARDEN_DEFAULT / GARDEN_VARIANT / seed .nt — the REAL library literals +
 *     committed N-Triples seed, parsed via the production read path. NO backend.
 *   - gardend cell (live) — the SHELL-SIDE ShrubberyContract reads the layout
 *     from a REAL local gardend cell's :ux:config NAMED graph over the Vite dev
 *     proxy (/cell), then renders it through @shrubbery/runtime. Read status
 *     (last-read time, triple count, errors verbatim) is shown — NO faked
 *     fallback.
 *
 * What it wires together (all real, all from the workspace packages):
 *   - @shrubbery/components — registers the chrome custom elements (upgrade seam).
 *   - @shrubbery/atelier-vtuber — registers <mn-vtuber> (carved out of
 *     @shrubbery/components for its heavier @pixiv/three-vrm footprint): the
 *     CELL_LIVE :ux:config renderWorkspace reads below can dock a vtuber panel,
 *     which must upgrade the same way, not stamp inert.
 *   - @shrubbery/runtime — the real planFor → LayoutPlan → Lit DOM render host.
 *   - @shrubbery/nucleus — the real literals + parseNT + parseTriplesToConfig +
 *     the committed N-Triples seed (imported `?raw`).
 *
 * The library stays BACKEND-FREE. The gardend contract + the session-store live
 * here, in the shell (apps/organism), and the browser never sees the loopback
 * token or port — the Vite proxy injects them server-side (see vite.config.ts).
 */

import { localeSource, t as msg } from '@shrubbery/nucleus'
// 0) The REAL design tokens — the layered reference → semantic → component →
//    theme → skin CSS. One import gives the chrome its --mn-* values + the
//    [data-skin]/[data-theme] skin/theme blocks. Backend-free.
import '@shrubbery/tokens/tokens.css'
// The build's shell extensions register before any route is detected (cell/shell-extensions.ts).
import './cell/shell-extensions-boot.js'
import { type NotebookWorkspace } from './cell/notebook-links.js'
import {
  applySkinTheme,
  effectiveTheme,
  isVisualIdentitySkin,
  type Skin,
  type Theme,
  type VisualIdentitySkin,
} from '@shrubbery/tokens'

// 1) Register the chrome components (side-effect import = the upgrade seam).
import '@shrubbery/components'
// The layout interpreter emits real Shoelace split panels. Register the same
// implementation Garden uses so pointer and keyboard dividers own layout.
import '@shoelace-style/shoelace/dist/components/split-panel/split-panel.js'
// mn-vtuber (the WebGL/VRM avatar puppet) is registered by its own package —
// carved out of @shrubbery/components for its heavier @pixiv/three-vrm
// dependency. Same upgrade seam, separate side-effect import: renderWorkspace
// below can dock a live :ux:config panel onto <mn-vtuber>, and without this it
// would stamp an inert, un-upgraded element.
import '@shrubbery/atelier-vtuber'
import { artifactKindFromMime } from '@shrubbery/components'
import type {
  MnConfirmationDialog,
  MnContextMenu,
  MnDocumentSwitcher,
  MnDocumentSwitcherActionDetail,
  MnDocumentSwitcherIntentDetail,
  MnDocumentSwitcherOpenBlockDetail,
  MnDocumentSwitcherOpenDocumentDetail,
  MnDocumentSwitcherQueryDetail,
  MnDocumentSwitcherScope,
  MnDocumentSwitcherScopeDetail,
  MnDocumentSwitcherSort,
  MnDocumentSwitcherSortDetail,
  MnAdvancedWireMenu,
  MnExportDialog,
  MnFolderPickerDialog,
  MnFolderPickerOption,
  MnFolderPickerSelectDetail,
  MnInputDialog,
  MnInputDialogConfirmDetail,
  MnExcalidrawCanvas,
  MnShortcutsDialog,
  MnShortcutCommand,
  MnShortcutRunDetail,
  MnRelations,
  MnGardenHomeAccount,
  MnWorkspaceSummary as GardenHomeWorkspaceSummary,
  MnLifetimeBannerState,
  MnWorkspaceLifetimeState,
  ChromeSourceBadgeActivateDetail,
} from '@shrubbery/components'
// The PURE config.edges → MnRelation[] projection the dev edge overlay renders.
// Same source the interpreter installs behavior from — imported here, mounted below.
import { configEdgesToRelations } from './edge-overlay.js'
import { ensureActiveChatSession, startLocalChatSession } from './cell/active-chat-session.js'
import { perfCount, perfSpan } from './cell/perf-marks.js'
import { CENTRE_RIVALS, type Arrival, type Retirement } from './cell/centre-rivals.js'
import { projectDocumentStats } from './cell/chrome-controller.js'
import { createStructureRefresher } from './cell/structure-refresh.js'
import { chatContextRefs, makeChatArtifactPreviewPort, workspaceRoleOf } from './cell/chat-workspace.js'
import {
  callToolFromToolsCall,
  saveConversationToGarden,
  saveTargetsOf,
  type SaveConversationMcp,
} from './cell/save-conversation.js'

// 2) The real render host + the editor-seam wiring (assemble services, build the kernel
//    options, the reactive editor-host binding, and the shipped wikilink picker glue).
import {
  companionLeafId,
  renderWorkspace,
  workspaceSurfaceReady,
  installEdgeInterpreter,
  type FacePort,
  CenterPanesController,
  CenterPanesSessionRepository,
  createCenterPanesState,
  homeLocation,
  mountExcalidrawRuntime,
  assembleEditorServices,
  makeWikiLinkSearchService,
  buildKernelOptions,
  installWikiLinkPickerGlue,
  assembleChatServices,
  makeGrowCell,
  makeGrowTurnDriver,
  EDITOR_STRUCTURE_CHANGE_EVENT,
  createHeadingsChangeGate,
  EDITOR_HEADING_IN_VIEW_EVENT,
  type LiveHeadingOutlineEntry,
  SALIENCE_RATE_REQUEST_EVENT,
  SALIENCE_RENEW_REQUEST_EVENT,
  type SalienceRateRequestDetail,
  type SalienceRenewRequestDetail,
  OPEN_DOCUMENT_EVENT,
  rdfLoadArgs,
  WIRE_HIGHLIGHT_BLOCK_EVENT,
  WIRE_PIN_BLOCK_REQUEST_EVENT,
  WIRE_PIN_DOCUMENT_REQUEST_EVENT,
  WIRE_PIN_WIRE_REQUEST_EVENT,
  WIRE_RADIAL_CONTEXT_REQUEST_EVENT,
  WIRE_PINNED_BLOCK_CLOSE_EVENT,
  WIRE_PINNED_BLOCK_CONTEXT_REQUEST_EVENT,
  WIRE_PINNED_BLOCK_MOVE_EVENT,
  WIRE_PINNED_BLOCK_OPEN_EVENT,
  WIRE_PINNED_BLOCK_REFRESH_EVENT,
  WIRE_PINNED_DOC_CLOSE_EVENT,
  WIRE_PINNED_DOC_MOVE_EVENT,
  WIRE_PINNED_DOC_OPEN_EVENT,
  WIRE_PINNED_WIRE_CLOSE_EVENT,
  WIRE_PINNED_WIRE_CONTEXT_REQUEST_EVENT,
  WIRE_PINNED_WIRE_MOVE_EVENT,
  WIRE_PINNED_WIRE_OPEN_EVENT,
  WIRE_PINNED_WIRE_UPDATE_REQUEST_EVENT,
  type ShEditorHost,
  type CenterPaneCloseIntentDetail,
  type CenterPaneEditorHostOptions,
  type CenterPaneFocusIntentDetail,
  type CenterPaneId,
  type CenterPaneLocation,
  type CenterPaneNavigateIntentDetail,
  type CenterPaneOpenIntentDetail,
  type CenterPaneResizeIntentDetail,
  type EditorServices,
  type EditorHostBinding,
  type EditorHostState,
  type EditorImageInsert,
  type EditorImageInserter,
  type EditorKernelOptions,
  type PickerEditorHandle,
  type ChatService,
  type ChatHeaderActionDetail,
  type ChatHostCredits,
  type ChatChangeIntent,
  type ChatHostWorkspace,
  type ChatPresentation,
  type ChatSurfaceActionIntent,
  type ConversationHomePorts,
  type SaveTarget,
  type SaveToGardenRequest,
  type SaveToGardenResult,
  type HojaWikiLinkResolver,
  CitationPickerController,
  type CitationLibrary,
  type CitationNotice,
  type CitationPickerItem,
  type CitationPickerService,
  type DailyNoteCalendarAnchorDetail,
  type DailyNoteDoc,
  type DailyNoteOpenDetail,
  type DailyNotePopoverState,
  type EditorBlockFocusRequest,
  type EditorCommentInsertedDetail,
  type EditorDocumentAccess,
  type EditorStructureChangeDetail,
  type GrowCell,
  type GraphPanelNode,
  type GraphPanelNodeSelectDetail,
  type GraphPanelNodeOpenDetail,
  type GraphPanelRefreshDetail,
  type GraphPanelEdge,
  type GraphPanelEdgeSelectDetail,
  type GraphPanelViewMode,
  type GraphPanelViewModeChangeDetail,
  type OpenDocumentDetail,
  type ArtifactEditorGenerateDetail,
  type ArtifactEditorSaveDetail,
  type ArtifactHistoryRevision,
  type ArtifactHistoryRevisionDetail,
  type ArtifactHistoryStatus,
  type ArtifactViewIntentDetail,
  type ArtifactViewOpenDocumentDetail,
  type PinnedWireBlock,
  type PinnedWireBlockContextState,
  type PinnedWireDocument,
  type PinnedWireNode,
  type RenderWorkspaceOptions,
  type CompanionSlot,
  type WorkspaceCompanionsOptions,
  type ExcalidrawRuntimeHandle,
  type SidebarActionDetail,
  type SidebarNode,
  type SidebarNodeDetail,
  type SidebarNodeDropDetail,
  type SidebarSection,
  type TagLensBlock,
  type TagLensOpenBlockDetail,
  type WorkflowFocus,
  type WorkflowPlanOptions,
  type ZoteroSourceAnnotation,
  type ZoteroSourceBaseDetail,
  type ZoteroSourceIncomingWire,
  type ZoteroSourceItem,
  type ZoteroSourceOpenDocumentDetail,
  type ZoteroSourceOpenTagDetail,
  type ZoteroSourceOpenZoteroDetail,
  type ZoteroSourcePromoteAnnotationDetail,
  type WireContextBlock,
  type WireContextData,
  type WirePinBlockRequestDetail,
  type WirePinDocumentRequestDetail,
  type WirePinWireRequestDetail,
  type BlockWireCreatedDetail,
  type WireRadialContextRequestDetail,
  type WireRadialContextState,
  type WirePinnedBlockCloseDetail,
  type WirePinnedBlockContextRequestDetail,
  type WirePinnedBlockMoveDetail,
  type WirePinnedBlockOpenDetail,
  type WirePinnedBlockRefreshDetail,
  type WirePinnedDocCloseDetail,
  type WirePinnedDocMoveDetail,
  type WirePinnedDocOpenDetail,
  type WirePinnedWireCloseDetail,
  type WirePinnedWireContextRequestDetail,
  type WirePinnedWireMoveDetail,
  type WirePinnedWireOpenDetail,
  type WirePinnedWireUpdateRequestDetail,
  type WireBundle,
  type SalienceBundle,
  makeScopedSalienceBundleLoader,
  captureSalienceScore,
  withSalienceScore,
  rollbackSalienceScore,
  type WorkspaceComment,
  type WorkspaceHomeDocument,
  type WorkspacePanelRepositionDetail,
  type WorkspaceFragmentsOptions,
  type WorkspaceQuickClipRequestDetail,
  type WorkspaceQuickClipStatus,
  type WorkspaceSummary,
  type WorkspaceContestedOptions,
  type ParkedWorkOptions,
  type SubjectRowActivateDetail,
  setWorkspaceExtensionFaces,
  setWorkspaceNamedQueryRegistry,
  OBJECT_INTENT_EVENT,
  type ObjectCardIntent,
  type ObjectIntentDetail,
  makeRideChatService,
  chooseFrom,
  type ChoiceItem,
  makeObjectEmbedRenderer,
  beingDirectory,
  type BeingRef,
  OBJECT_VIEW_INTENT_EVENT,
  type ObjectViewIntent,
  type ObjectPageOptions,
  type ObjectUsage,
  objectModelOfRead,
  type WorkflowStackClassView,
  type WbBacklink,
  type WbDemoteRequest,
  type WbPickLinkRequest,
  type WbPredicateRequest,
  type WbPromoteRequest,
  type WbPromoteResult,
  type WbSidebarNode,
  type WbTarget,
  createGraphIndexes,
  type GraphIndex,
  type GraphIndexEntry,
} from '@shrubbery/runtime'
import { MNEMO_NS, normalizeWirePredicateUri, PREDICATE_GROUPS } from '@shrubbery/nucleus'
import {
  CommandRegistryImpl,
  DEFAULT_RIGHT_PANEL as SHELL_DEFAULT_RIGHT_PANEL,
  NULL_EDITOR_SCOPE,
  getWirePredicateLabel,
  rightPanelModeFromPanels,
  selectRightPanel,
  type CommandContext,
  type EditorScope,
  type FilePaneColumnPathChangeDetail,
  type FilePaneGroupingChangeDetail,
  type FilePaneOperationFeedback,
  type FilePaneSelectionDetail,
  type FilePaneSortChangeDetail,
  type MenuEntry,
  type MenuSelectDetail,
  type PanelId,
  type RightPanelMode,
  type ProviderHandle,
  createSelectionBus,
  createContextChannels,
  createShellNavigation,
  type NavigationOutcome,
  type NavigationRequest,
  type NavigationTarget,
  type ShellServices,
  type SelectionBus,
  type SelectedObject,
  type NavResource,
  type ShrubberyStore,
  type StoreState,
  type AppId,
  type BlockScore,
  showPopover,
  hidePopover,
  positionPopover,
  EDITOR_SHORTCUTS,
} from '@shrubbery/nucleus'

// 3) The real nucleus: literals + RDF codec + serializer.
import {
  GARDEN_DEFAULT,
  GARDEN_VARIANT,
  deriveAppTabs,
  parseNT,
  parseTriplesToConfig,
  serializeConfigToTriples,
  triplesToNT,
  type WorkspaceConfig,
} from '@shrubbery/nucleus'

// 4) The REAL committed seed .nt (the body the Rust ux_seed.rs inserts into a
//    cell's :ux:config graph), imported as a raw string by Vite.
import SEED_NT from '@shrubbery/nucleus/seed/garden-default.ux.nt?raw'
import { randomUUID } from '@shrubbery/nucleus/web-crypto'

// 5) SHELL-SIDE: the gardend-backed contract + the session-store factory.
import { dispatchCenterPaneIntentChange } from './cell/center-pane-intent.js'
import {
  createGardendContract,
  type GardendContract,
} from './cell/gardend-contract.js'
import type { DocumentActivationManager } from './cell/document-activation.js'
import { EditorRoomPool, type EditorRoomLease } from './cell/editor-room-pool.js'
import { ArtifactLivePreview, watchArtifactWorkspace } from './cell/artifact-live-preview.js'
import { CustomCssController, showCustomCssMenu } from './cell/custom-css.js'
import { openWorkspaceTree, treeRowsSignature, type WorkspaceTree, type WorkspaceTreeRows } from './cell/workspace-tree.js'
import {
  addGraphPanelDocumentNode,
  addGraphPanelEdge,
  addGraphPanelWireEndNode,
  projectDocumentGraph,
  projectGraphIndexToGraphPanel,
  projectSidebarNodeToGraphPanel,
  pushNodeHistory,
  upsertGraphPanelNode,
} from './cell/graph-panel-projection.js'
import { bootstrapTauriLocalCell, isTauriHost } from './cell/tauri-local-bootstrap.js'
import { installNativeHistory } from './cell/native-history.js'
import {
  acceptPastedSelfHostKey,
  activeSelfHostSession,
  bootstrapSelfHostCell,
  isLoopbackOrigin,
  isPermissionRefusal,
  readSelfHostChat,
  renderSelfHostKeyScreen,
  selfHostBuild,
  selfHostChatEndpointOption,
  selfHostGraphOwner,
  selfHostRideEndpoint,
  selfHostTransport,
  type SelfHostChat,
  type SelfHostRide,
} from './cell/self-host.js'
import {
  createSessionStore,
  loadConfigFromCell,
  rememberedWorkspaceConfig,
  workspaceConfigStore,
  type CellContract,
  type SessionStore,
  type SessionStoreState,
} from './cell/session-store.js'
import {
  clearCellErrorPanel,
  renderCellErrorPanel,
} from './cell/default-workspace-ui.js'
import { WorkspaceFragmentsController } from './cell/workspace-fragments.js'
import { folderPathOf, type PaneFolder } from './cell/pane-folder-path.js'
import { installZenExit } from './cell/zen-exit.js'
import { createSourceObjectService } from './cell/source-object-runtime.js'
import {
  decorateSidebarSectionsWithSourceState,
  documentSourceStates,
  sourceMirrorRefreshDecision,
  sourceStatusModel,
} from './cell/source-status.js'
import { createObservatoryFreshnessAttachment } from './cell/observatory-freshness-attachment.js'
import { RoomMirror, createRoomMirrorStamp, mcpRoomMirrorDumper } from './cell/room-mirror.js'
import type { QueryBlockService } from '@shrubbery/runtime'
import type { WhiteboardPageOptions } from '@shrubbery/runtime'
import { flushOpenWhiteboards } from '@shrubbery/runtime'
import { createShellNamedQueryRegistry } from './harness/shell-named-query-registry.js'
import { isEmbeddableFocusIri } from '@shrubbery/runtime/layout'
import { SYNC_QUERY } from './harness/source-sync-query-catalog.js'
import {
  contestedSelectionFrom,
  reconcileContestedSelection,
  type ContestedSurfaceState,
} from './cell/contested-surface.js'
import {
  exportParkedWork,
  loadParkedWork,
  parkedDocumentsCountFor,
  parkedExportFilename,
  parkedRecoveryKeyOf,
  parkedSidebarSection,
  type ParkedWorkModel,
} from './cell/parked-work.js'
import { createDocumentHistoryService, type DocumentHistoryService } from '@shrubbery/runtime/editor-services/document-history-service'
import { DOC_HISTORY_FACE_ID, type DocHistoryResourceOptions } from '@shrubbery/runtime/layout/faces/doc-history-face'
import type { DocCommentsResourceOptions } from '@shrubbery/runtime/layout/faces/doc-comments-face'
import type { DocOutlineResourceOptions } from '@shrubbery/runtime/layout/faces/doc-outline-face'
import type { DocWiresResourceOptions } from '@shrubbery/runtime/layout/faces/doc-wires-face'
import { createDocumentOutlines } from '@shrubbery/runtime/editor-services/document-outline'
import { createDocumentWires, type DocumentWires } from '@shrubbery/runtime/editor-services/document-wires'
import { documentIsReadOnly } from './cell/document-access.js'
import type { WorkspaceSurfaceElement } from '@shrubbery/runtime/layout/surface'
import type { ViewDescriptor } from '@shrubbery/nucleus/layout'
import { createDocumentSnapshotService } from '@shrubbery/runtime/editor-services/document-snapshot-service'
import {
  resolutionMenuModel,
  pickResolution,
  pickComposedRecord,
  showLostRaceDialog,
  type ResolutionMenuInput,
  type ResolutionMenuProposal,
} from './cell/resolution-flow.js'
import {
  ReapplyController,
  type ContestedHandoff,
  type ReapplyOutcome,
  type ReapplyView,
} from './cell/reapply-controller.js'
import {
  LEFT_PANEL_SNAP,
  PANEL_SNAP_THRESHOLD_PX,
  RIGHT_PANEL_SNAP,
  defaultPanelLayoutForApp,
  panelLayoutStorageKey,
  readPanelLayoutState,
  writePanelLayoutState,
  type OrganismPanelLayoutState,
} from './cell/panel-layout-state.js'
import { FilePaneController } from './cell/file-pane-controller.js'
import { FilesClient } from './cell/files-contract.js'
import { FilesShell } from './cell/files-shell.js'
import { mountPlaceNotice, type PlaceNotice } from './cell/place-notice.js'
import { mountFailureNotice, NOTHING_CHANGED, type FailureNotice, type FailureReport } from './cell/failure-report.js'
import { filesMenuPresenter } from './cell/files-menu.js'
import { installPageMenu } from './cell/page-menu.js'
import { PHONE_BREAKPOINT_QUERY } from './cell/phone-breakpoint.js'
import { FILES_SECTION_ACTION, FilesDiscovery, filesSidebarSections, parseEvidenceLink } from './cell/files-route.js'
import {
  focusLandmark,
  handleLandmarkCycleShortcut,
  handleRegistryDocumentShortcut,
} from './cell/keyboard-shortcuts.js'
import { objectMenuEntries } from './cell/object-menu.js'
import {
  APP_KEY_SHORTCUTS,
  COMMAND_SHORTCUTS,
  OPEN_ROW_SHORTCUT,
  shortcutHelpRows,
  shouldOpenDocumentSwitcher,
  shouldOpenShortcutsDialog,
} from './cell/shell-shortcuts.js'
import {
  loadSidebarRows,
  loadSidebarTags,
  sidebarFolderMoveExcludeIds,
  sidebarFolderOptionsFromEntries,
  TREE_SECTION_ID,
  type SidebarRows,
  type SidebarTag,
} from './cell/sidebar-documents.js'
import { graphIndexEntries, sidebarNodeOfEntry, sidebarSectionsFromEntries } from './cell/graph-index-rows.js'
import { createCoalescedRunner } from './cell/coalesced-runner.js'
import { createRenderScheduler, type RenderScheduler } from './cell/render-scheduler.js'
import { resolveSidebarDrop } from './cell/sidebar-drop.js'
import {
  ownedDocumentIds,
  visitorDocumentAccess,
  visitorDropRefusal,
  visitorSidebarRefusal,
  type VisitorState,
} from './cell/visitor-mode.js'
import { commentAuthorFor } from './cell/comment-author.js'
import { replaceWire } from './cell/replace-wire.js'
import {
  probeViewerRooms,
  viewerDocumentAccess,
  viewerDropRefusal,
  viewerRoomsMessage,
  viewerSidebarRefusal,
} from './cell/viewer-mode.js'
import {
  DOCUMENT_SWITCHER_BLOCK_LIMIT,
  DocumentSearchRecall,
  compareDocumentSwitcherBlocksByName,
  documentSwitcherActionRows,
  documentSwitcherDocumentsFromEntries,
  documentSwitcherOfflineSemanticItems,
  documentSwitcherItems,
  documentSwitcherMethod,
  findUnlinkedReferences,
  groupDocumentSwitcherResults,
  documentSwitcherSalienceNudgesFromRows,
  documentSwitcherSalienceSparql,
  loadDocumentSwitcherBlocks,
  reciprocalRankFuseDocumentSwitcherBlocks,
  withDocumentSwitcherSalienceNudge,
} from './cell/document-switcher.js'
import {
  createSidebarDocument,
  createSidebarFolder,
  createSidebarWorkflow,
  createSidebarWhiteboard,
  deleteSidebarDocument,
  deleteSidebarFolder,
  moveSidebarDocument,
  moveSidebarFolder,
  renameSidebarDocument,
  renameSidebarFolder,
  SidebarMutationRejectedError,
} from './cell/sidebar-mutations.js'
import {
  MobileFileMutationFlow,
  type MobileFileMutationIntent,
} from './cell/mobile-file-mutation-flow.js'
import { loadTagLensBlocks, loadTaskBlocks } from './cell/tag-lens.js'
import {
  findingCommentId,
  type GraphPlanAgentRun,
  type GraphPlanAuthoringEvent,
  type GraphPlanResults,
  type GraphPlanSketch,
  type GraphPlanV1,
  latestGraphPlanRun,
  loadGraphPlanAuthoring,
  loadGraphPlanResults,
  loadGraphPlanRunTyping,
  type GraphPlanRunTyping,
  loadGraphPlanSketch,
  localId as graphPlanLocalId,
  type PublishableFinding,
  publishableFindings,
  readGraphPlanRun,
  startGraphPlanRun,
  stopGraphPlanRun,
} from './cell/graph-plan.js'
import { readBeingRef } from './cell/being-reader.js'
import { makeTypedObjectReader, type ClassLookup, type TypedObjectReader } from './cell/typed-object-reader.js'
import { makeBacklinksReader, type BacklinksReader } from './cell/backlinks-reader.js'
import {
  predicateSeedFromLabel,
  readAppliedWires,
  routeWhiteboardLink,
  surfaceForDocumentKind,
  usedInWithBoards,
} from './cell/whiteboard-navigation.js'
import {
  beingFaces,
  classLabelOf,
  classPluralOf,
  humanizeKey,
  type ObjectModel,
  runOfIri,
  typedObjectModel,
  typesOf,
  WF as OBJECT_WF,
} from '@shrubbery/nucleus/object-faces'
import {
  ensureDailyNote,
  loadDailyNotes,
  todayKeyForTimeZone,
  type DailyNoteDocument,
} from './cell/daily-notes.js'
import {
  artifactIdFromZoteroKey,
  createZoteroGroundingWire,
  isZoteroSourceId,
  loadZoteroSource,
  materializeZoteroSource,
  openLocalZotero,
  QUOTES_FROM_PREDICATE,
  searchZoteroItems,
  zoteroKeyFromArtifactId,
} from './cell/zotero-source.js'
import { actOnZotero, checkZotero, ZoteroProblem, zoteroNotice, zoteroPossible, type ZoteroConnection } from './cell/zotero-connection.js'
import {
  createDocumentComments,
  type DocumentCommentData,
  type DocumentComments,
} from '@shrubbery/runtime/editor-services/document-comments'
import type { ReaderAnnotateDetail, ReaderAnnotationChangeDetail } from './cell/reader/reader-model.js'
import type { ReaderAskDetail } from './cell/reader/mn-reader.js'
import { readerAskText } from './cell/reader/ask-text.js'
import type { InspectorResourceOptions } from '@shrubbery/runtime/layout/faces/inspector-face'
import { activeDocumentSelection } from '@shrubbery/runtime/layout/faces/inspector-projection'
import {
  detectOrganismAppRoute,
  lifetimeBannerTemplate,
  mountOrganismAppRoute,
  reapplyOverlayTemplate,
  type MountOrganismAppRouteOptions,
  type OrganismAuthActions,
  type OrganismAppRoute,
  type OrganismAppRouteMount,
  type OrganismOpsHealthService,
} from './cell/app-routes.js'
import {
  gardenGraphHref,
  gardenGraphLocation,
  gardenGraphPath,
  type OrganismGardenHomeService,
  type OrganismGardenHomeSnapshot,
} from './cell/garden-home-route.js'
import {
  settingsCellGraph,
  settingsNavigationUrl,
  settingsReturnPath,
} from './cell/settings-navigation.js'
import { createSettingsOverlayTransition } from './cell/settings-overlay-transition.js'
import { connectChatCredits } from './cell/chat-credits.js'
import { createCreditsNoticeSource } from './cell/credits-notice.js'
import { hostedSignUpLocation, safeAuthReturnUrl } from './cell/auth-navigation.js'
import { resolveHostedEntry, type HostedEntry } from './cell/hosted-entry-route.js'
import {
  confirmedStarterPreference,
  readCapturedHostedDirectory,
  signInKey,
  startHostedStarter,
  type HostedStarterStartup,
  type StarterStartupPreference,
} from './cell/new-user-starter-startup.js'
import { makeStarterStartupNotice } from './cell/new-user-starter-notice.js'
import { redeemShareLinkFromLocation, showShareLinkLanding } from './cell/share-link-redemption.js'
import { withNotebookWorkspaceShell } from './cell/notebook-workspace-shell.js'
import { refusalWords } from './cell/compute-refusal.js'
import { hostedCapabilitiesOf } from './cell/settings-capabilities.js'
import { localizeLabel } from '@shrubbery/nucleus'
import { APP_ENTRIES, sophiaApp, type AppRow } from '@shrubbery/components/app-registry'
import type { MnTopBar } from '@shrubbery/components'
import { addShellExtensionCommands, shellExtensionFace, shellExtensionFaces, shellExtensionRoute } from './cell/shell-extensions.js'
import { keepBeside, readBeside, type BesideDocument } from './cell/beside-document.js'
import { appsOfWorkspace, barApps, shellApps, withHostApps, type BarApps, type ShellAppsInput } from './cell/app-list.js'
import { swapAppLinksWithoutCrossfade, swapWithoutCrossfade } from './cell/page-swap.js'
import { createShellAddress, documentOfArrival, graphOfAddress, NOWHERE, placeOfAddress, samePlace, shellTitle, type ShellPlace } from './cell/shell-address.js'
import { acceptsGrapevineNavigation } from './cell/grapevine-feature.js'
import type { MnGrapevinePane } from './cell/grapevine-pane.js'
import { mountPublicShellRoute, mountPublicViewRoute, publicShellBaseUrl } from './cell/public-shell.js'
import {
  installOrganismWireMode,
  wireModeEditorFromHost,
  type OrganismWireModeLifecycle,
} from './cell/wire-mode-lifecycle.js'
import {
  attachDocumentExportDialog,
  documentImportDirectoryParts,
  GardendDocumentTransferService,
  pickDocumentFiles,
  saveBlob,
  type DocumentExportDialogController,
} from './cell/document-transfer.js'
import { documentUploadSummary } from './cell/document-upload-summary.js'
import {
  cellRequestHeaders,
  fetchArtifactBlob,
  fetchArtifactText,
  fetchArtifactRevisionBlob,
  fetchArtifactRevisionList,
  graphCellUrl,
  normalizeArtifactRevision,
  pickImageFile,
  postArtifactRevision,
  restoreArtifactRevision,
  restoreArtifactTextRevision,
  makeStoredImageResolver,
  uploadImageForEditor,
} from './cell/rest-helpers.js'
import {
  createCognitoAuthSession,
  type CognitoAuthSession,
} from './cell/cognito-auth-session.js'
import { createHostedEvidenceService } from './cell/hosted-evidence-service.js'
import {
  EXCALIDRAW_PREDICATE_OPTIONS,
  excalidrawLinkCandidates,
  makeOrganismExcalidrawOptions,
  type ExcalidrawWorkspaceNode,
} from './cell/excalidraw-cell-service.js'
import type { SceneLinkTarget } from './cell/excalidraw-scene-links.js'
import {
  documentIdOf,
  type SourceBundle,
  type SourceMirrorState,
  type SourceOutboxRecord,
  type ResolveCurrentIntent,
} from '@shrubbery/source'
import {
  graphRefOwner,
  localGraphKey,
  parseLocalGraphKey,
  type GraphRef,
} from '@shrubbery/source/graph-ref'
import {
  createHostedGatewayContract,
  type HostedGatewayContract,
  type HostedGatewayContractOptions,
} from './cell/hosted-gateway-contract.js'
import { createDevServiceProxyAuthStorage } from './cell/dev-service-proxy-auth.js'
import { createSessionAuth, SessionAuth } from './cell/session-auth.js'
import { rideBaseFromGraphBase } from './cell/hosted-ride.js'
import { pageActivity } from './cell/page-activity.js'
import { deferDepartingReads } from './cell/page-departure.js'
import { hostedPollGate } from './cell/hosted-poll-gate.js'
import { installPollGate } from '@shrubbery/runtime'
import { wakeLine } from './cell/wake-line.js'
import {
  confirmHostedWorkspaceCreation,
  mergeHostedWorkspaceCreations,
  prepareHostedWorkspace,
  type HostedWorkspaceInfo,
} from './cell/hosted-workspace-creation.js'
import { HomeActivityStore, type HomeDocumentSource } from './cell/home-activity.js'
import {
  OpenRouterImageGenerationService,
  TauriImageProviderKeySource,
} from './cell/image-generation-service.js'
import { generateArtifactImage } from './cell/image-generation-flow.js'
import {
  resolveOrganismDeploymentConfig,
  type HostedDeploymentConfig,
} from './cell/deployment-config.js'
import {
  createShellContext,
  type OrganismSourceMode,
  type ShellContext,
} from './cell/shell-context.js'
import { createShellFeatureHost } from './cell/shell-feature-host.js'
import {
  createOrganismShellFeatureHost,
  ORGANISM_APPEARANCE_CHANGE_EVENT,
  settingsAction,
  type OrganismAppearanceChangeDetail,
} from './cell/shell-features.js'
import {
  DEFAULT_SKIN,
  persistAppearancePreferences,
  readAppearancePreferences,
  resolveThemePreference,
  readRightPanelOnLaunchPreference,
} from './cell/settings-service.js'
import { ADAPTIVE_BREAKPOINT, createOrganismMobileShellFeature } from './cell/mobile-shell-controller.js'
import {
  ORGANISM_ROUTE_VIEWPORT_FRAME_ATTRIBUTE,
  OrganismVisualViewportFrameController,
} from './cell/visual-viewport-frame-controller.js'

interface OrganismMcpClient {
  toolsCall(name: string, args: Record<string, unknown>): Promise<unknown>
  callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown>
}

/** The RAW (unwrapped) caller shape `createSourceObjectService`'s authority path needs — see `GardendContract.rawMcp`'s own doc comment. */
interface OrganismRawMcpCaller {
  callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown>
}

type OrganismCellContract = CellContract & {
  readonly mcp: OrganismMcpClient
  readonly rawMcp: OrganismRawMcpCaller
  /** A local cell's workspace, asked directly (GardendContract.workspaceSnapshot); the hosted contract has none here. */
  readonly workspaceSnapshot?: GardendContract['workspaceSnapshot']
  readonly documentActivation: DocumentActivationManager
  readonly sourceMirror: GardendContract['sourceMirror']
}
type OrganismSessionStore = SessionStore<OrganismCellContract>

// This is the only app-lifetime composition point for isolated shell features.
// Feature modules plug into the five lifecycle hooks in shell-feature-host.ts;
// the workspace, route, and provider call sites below do not need to move again.
// The workspace surface resolves `urn:sophia:query:*` refs through this
// registry. Injected HERE, at module top level, because the surface is defined
// lazily on first render and its resolver closes over whatever registry exists
// at that moment — a later call throws rather than silently not applying.
//
// Without it the Observatory's tabs layout renders every pane as
// `resource-unavailable`: its 19 queries are all named refs, and the surface's
// default registry is empty. `rawTextPolicy: 'allow-raw'` keeps inline-SPARQL
// layouts working either way, which is precisely what made the gap invisible.
//
// MO object-face integration spec, master §3 Slice 5: the shell registry now
// composes the Observatory's nineteen WITH source-sync's two
// (`sync.conflicts-open`/`sync.conflict-candidates`, §2.7) — the contested
// wayfinding surface resolves its table through this SAME sealed registry,
// not a second one.
// el Despacho W1: the SAME sealed registry also answers "does this named
// query carry {{focus}}?" for the fragments controller's focus binding.
const shellNamedQueryRegistry = createShellNamedQueryRegistry()
setWorkspaceNamedQueryRegistry(shellNamedQueryRegistry)
// What the build's extensions can show, over the cell that is open when it is asked for.
setWorkspaceExtensionFaces(shellExtensionFaces().map(({ registration, adapters }) => ({
  registration,
  createAdapters: () => adapters(() => {
    if (!store) throw new Error(`${registration.faceId}: no workspace is open`)
    return store.contract
  }),
})))

const shellFeatureHost = createOrganismShellFeatureHost<OrganismCellContract>()
const visualViewportFrameController = new OrganismVisualViewportFrameController()
const mobileShellFeatureHost = createShellFeatureHost<OrganismCellContract>([
  createOrganismMobileShellFeature<OrganismCellContract>(),
])

/**
 * The self-host build (`VITE_SHRUBBERY_SELF_HOST=1`, `pnpm build:selfhost`): this bundle served by the
 * person's own gardend at `/`, same origin, with no gateway and no Cognito. Chat is there only when that
 * gardend runs a Choreograph ({@link selfHostChat}). Decided at build time; the hosted build never asks
 * for `/self-host.json`. See cell/self-host.ts.
 */
const SELF_HOST = selfHostBuild(import.meta.env)
/**
 * The self-host's chat: set at boot when gardend's `/api/choreograph/status` says a Choreograph is
 * configured, and null until then (and always, in every other build). Without it a self-host has no chat
 * at all: no panel, no toggle, no rail button, exactly as before.
 */
let selfHostChat: SelfHostChat | null = null
/**
 * The self-host's chat on the agent core: set at boot when `/self-host.json` lists gardend's `vehicle`
 * service as configured. It wins over the Choreograph chat (which is then not asked for at all).
 */
let selfHostRide: SelfHostRide | null = null
/** Chat is hidden: a self-host whose gardend runs neither chat. Never in the hosted build. */
function chatHidden(): boolean {
  return SELF_HOST && selfHostChat === null && selfHostRide === null
}
/** Garden opens the right rail on Chat; a self-host without chat opens it on Comments. */
function defaultRightPanel(): PanelId {
  return chatHidden() ? 'comments' : SHELL_DEFAULT_RIGHT_PANEL
}

const deploymentConfig = resolveOrganismDeploymentConfig(SELF_HOST ? {} : {
  VITE_GATEWAY_BASE_URL: import.meta.env.VITE_GATEWAY_BASE_URL,
  VITE_AUTH: import.meta.env.VITE_AUTH,
  VITE_AUTH_BASE_URL: import.meta.env.VITE_AUTH_BASE_URL,
  VITE_COGNITO_REGION: import.meta.env.VITE_COGNITO_REGION,
  VITE_COGNITO_CLIENT_ID: import.meta.env.VITE_COGNITO_CLIENT_ID,
  VITE_COGNITO_USER_POOL_ID: import.meta.env.VITE_COGNITO_USER_POOL_ID,
  VITE_CLOUD2_SERVICE_PROXY_SUBJECT: import.meta.env.DEV
    ? import.meta.env.VITE_CLOUD2_SERVICE_PROXY_SUBJECT
    : undefined,
})
let deploymentContract: OrganismCellContract | null = null
let hostedGatewayContract: HostedGatewayContract | null = null
/** The hosted sign-in: the cloud-4 session (emailed link or code) or Cognito (the Sirin deployment). */
let hostedAuthSession: CognitoAuthSession | SessionAuth | null = null
/**
 * Whether this Sophia can run workflows at all. A self-host can (its Compute may be off; Run then says so). The hosted
 * service says so itself (`GET /me/capabilities`), and until it says yes nothing here offers a run.
 */
function workflowRunsOffered(): boolean {
  return deploymentConfig.mode !== 'hosted'
    || hostedCapabilitiesOf(hostedGatewayContract)?.hostedCapability('workflowRuns') === 'yes'
}
let hostedStarterStartup: HostedStarterStartup | null = null
let hostedStarterRunId = 0
let hostedEvidenceService: ReturnType<typeof createHostedEvidenceService> | null = null
let stopHostedAuthRefresh: (() => void) | null = null
let hostedGraphs: readonly HostedWorkspaceInfo[] = []
let hostedGraphsStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
let hostedGraphsError = ''
let hostedDirectoryReadId = 0
let hostedWorkspaceBusyId = ''
/**
 * The owner of the open hosted graph when it is another account's (`user:<sub>`); null for the account's own
 * graph and in every local mode. Fixed for the page's lifetime: opening a graph of another owner is a page
 * navigation, so one page never holds two graphs with the same id, and `currentGraphId` (the real id, what every
 * wire call and graph IRI uses) is unambiguous within it. Every local key goes through `graphKeyFor`.
 */
let currentGraphOwner: string | null = null
/** One contract per other owner: its graph calls route to that owner and its caches are owner-qualified. */
const hostedOwnerContracts = new Map<string, HostedGatewayContract>()

/** The signed-in hosted account (a subject or principal); '' outside hosted mode. */
function hostedSelf(): string {
  return hostedGatewayContract?.auth.userId().trim() ?? ''
}

/** The local key of a graph of the current page's owner (the bare id for the account's own graphs). */
function graphKeyFor(graphId: string, owner: string | null = currentGraphOwner): string {
  return owner ? localGraphKey({ owner, graphId }, hostedSelf()) : graphId
}

function currentGraphKey(): string {
  return graphKeyFor(currentGraphId)
}

/** A directory row as a ref: owner null when it is the account's own graph. */
function hostedGraphRef(graph: { readonly graphId: string; readonly owner?: string | null }): GraphRef {
  return { owner: graphRefOwner(graph.owner, hostedSelf()), graphId: graph.graphId }
}

function hostedGraphKey(graph: { readonly graphId: string; readonly owner?: string | null }): string {
  return localGraphKey(hostedGraphRef(graph), hostedSelf())
}

/** The open graph's directory row, by owner and id (an id alone may name two graphs). */
function currentHostedGraph(): HostedWorkspaceInfo | undefined {
  const key = currentGraphKey()
  return hostedGraphs.find(graph => hostedGraphKey(graph) === key)
}

/**
 * What the cloud-4 session adds to a hosted contract: `bearer.<token>` on sockets, sockets that sleep with the page,
 * and the quiet wake line. Empty for Cognito, so the Sirin deployment is exactly as it was.
 */
function hostedSessionContractOptions(): Pick<HostedGatewayContractOptions, 'socketAuth' | 'activity' | 'onWake' | 'ownerlessRoutesGone'> {
  if (deploymentConfig.mode !== 'hosted' || !deploymentConfig.session) return {}
  return {
    socketAuth: 'subprotocol',
    ownerlessRoutesGone: true,
    activity: pageActivity,
    onWake: (reason, waiting) => wakeLine().set(reason, waiting),
  }
}

/**
 * How often the live config is re-read. Sophia.app and the Sirin deployment: every 3 s, as ever. The cloud-4 hosted
 * app: every 60 s, only while the page is awake, because each read holds the graph's container awake and the
 * workspace socket already carries the changes that matter (edge.md B2).
 */
function liveConfigPollMs(): number {
  return deploymentConfig.mode === 'hosted' && deploymentConfig.session ? 60_000 : 3000
}

/** The account's own contract for null, else the one contract for that owner's graphs. */
function hostedContractForOwner(owner: string | null): HostedGatewayContract | null {
  const own = hostedGatewayContract
  if (!own || deploymentConfig.mode !== 'hosted') return null
  const scoped = graphRefOwner(owner, own.auth.userId())
  if (!scoped) return own
  let contract = hostedOwnerContracts.get(scoped)
  if (!contract) {
    contract = createHostedGatewayContract({
      gatewayBaseUrl: deploymentConfig.gatewayBaseUrl,
      auth: own.auth,
      routeOwner: scoped,
      ...hostedSessionContractOptions(),
    })
    contract.gateway.adoptGraphDirectory(hostedGraphs)
    hostedOwnerContracts.set(scoped, contract)
  }
  return contract
}

// 6) SHELL-SIDE: the live Emporium vocab-catalogue store + the DOM views built
//    from the GENERALIZED iter-4a components (mn-card/mn-chip/mn-badge). lit's
//    `render` mounts these TemplateResults into the same #host frame.
import { render as litRender } from 'lit'
import { createEmporiumStore, type EmporiumStore, type EmporiumStoreState } from '@shrubbery/source/emporium'
import { renderVocabCatalogue, renderVocabPack } from './cell/vocab-views.js'

// ── DOM handles ───────────────────────────────────────────────────────────────
const editor = document.getElementById('seed-editor') as HTMLTextAreaElement
const sourceSelect = document.getElementById('source-select') as HTMLSelectElement
/**
 * The active `app` dimension — REAL shell state (Slice 10,
 * `06-observatory-app-dimension-defect.md` D1/D2), client-local per LAY-008,
 * the same projection discipline `currentSkin`/`currentTheme` (a few lines
 * down) use for other chrome state. `#app-select`, the legacy hidden debug
 * `<select>` this replaced, is retired outright (bundle audit finding 13,
 * 2026-07-31) rather than kept as a second convenience writer: unlike
 * `currentSkin`/`currentTheme`'s debug selects (a closed, static enum with no
 * "invalid" value), `#app-select` hardcoded a 'garden'/'choreograph' pair —
 * exactly the closed-tab-list anti-pattern D1 eliminated from the real
 * switcher (`deriveAppTabs(config)`, no hardcoded list) — so keeping it would
 * have reintroduced a second, driftable, config-blind source of app ids right
 * next to the mechanism built to stop that. The real `mn-top-bar` switcher
 * already renders live inside `#host` for every source mode, including this
 * debug harness, so nothing is lost: clicking it is the one write path now,
 * via the `mn-app-change` listener below.
 */
let currentApp: AppId | undefined
const reparseBtn = document.getElementById('reparse-btn') as HTMLButtonElement
const statusEl = document.getElementById('status') as HTMLDivElement
const hostEl = document.getElementById('host') as HTMLDivElement
/**
 * The ordinary workspace's OWN banner/overlay mount (bundle audit findings
 * 2/3, 2026-07-31) — plain flow siblings of `#host` in `.shell-pane`, filled
 * by `reflectWorkspaceLifetimeAndReapply()` via the SAME `lifetimeBannerTemplate`/
 * `reapplyOverlayTemplate` `app-routes.ts` uses for its own frames. `#host`
 * itself stays exclusively owned by `renderWorkspace()`/`mountOrganismAppRoute()`,
 * exactly as before — these two slots are additive siblings, never touching it.
 */
const workspaceLifetimeBannerSlot = document.getElementById('workspace-lifetime-banner-slot') as HTMLDivElement
const workspaceReapplyOverlaySlot = document.getElementById('workspace-reapply-overlay-slot') as HTMLDivElement
// Settings-in-place preserves this entire surface below its modal route
// frame. It deliberately includes both shell-owned slots as well as #host:
// inverting only #host would leave fixed workspace chrome interactive.
const workspaceSurfaceEl = hostEl.closest<HTMLElement>('.shell-pane')
if (!workspaceSurfaceEl) throw new Error('Organism: #host has no workspace surface')
const cellControls = document.getElementById('cell-controls') as HTMLDivElement
const cellGraphId = document.getElementById('cell-graph-id') as HTMLInputElement
const cellDocId = document.getElementById('cell-doc-id') as HTMLInputElement
const cellRefreshBtn = document.getElementById('cell-refresh-btn') as HTMLButtonElement
const cellOpenDocBtn = document.getElementById('cell-open-doc-btn') as HTMLButtonElement
const cellPoll = document.getElementById('cell-poll') as HTMLInputElement
const skinSelect = document.getElementById('skin-select') as HTMLSelectElement
const themeSelect = document.getElementById('theme-select') as HTMLSelectElement
const commandMenuEl = document.createElement('mn-context-menu') as MnContextMenu
const documentSwitcherEl = document.createElement('mn-document-switcher') as MnDocumentSwitcher
const advancedWireMenuEl = document.createElement('mn-advanced-wire-menu') as MnAdvancedWireMenu
const exportDialogEl = document.createElement('mn-export-dialog') as MnExportDialog
const inputDialogEl = document.createElement('mn-input-dialog') as MnInputDialog
const confirmationDialogEl = document.createElement('mn-confirmation-dialog') as MnConfirmationDialog
const folderPickerDialogEl = document.createElement('mn-folder-picker-dialog') as MnFolderPickerDialog
const shortcutsDialogEl = document.createElement('mn-shortcuts-dialog') as MnShortcutsDialog
const settingsOverlayTransition = createSettingsOverlayTransition({
  host: workspaceSurfaceEl,
  history: window.history,
  mount(routeHost, location, onClose): OrganismAppRouteMount | null {
    const mounted = mountOrganismAppRoute(
      routeHost,
      organismAppRouteOptions(location, () => onClose()),
    )
    // The overlay lies outside #host, whose listeners the bar's buttons reach on any other page.
    routeHost.addEventListener('mn-theme-toggle', toggleTheme)
    routeHost.addEventListener('mn-skin-select', selectSkin)
    // Settings brings a top bar of its own; it starts from the component's defaults, not from the live skin and theme.
    if (mounted) for (const when of [Promise.resolve(), mounted.ready]) void when.then(reflectChromeState, reflectChromeState)
    return mounted
  },
  onBeforeOpen: clearWorkspaceLifetimeAndReapply,
  onAfterClose: () => {
    reflectWorkspaceLifetimeAndReapply()
    // What was opened while Settings was over the desk is named now.
    shellAddress.moved()
    reflectTitle()
  },
})
document.body.appendChild(commandMenuEl)
document.body.appendChild(documentSwitcherEl)
document.body.appendChild(advancedWireMenuEl)
document.body.appendChild(exportDialogEl)
document.body.appendChild(inputDialogEl)
document.body.appendChild(confirmationDialogEl)
document.body.appendChild(folderPickerDialogEl)
// Files (see the Files block above renderConfig): declared here, before any render can reach them.
const filesDiscovery = new FilesDiscovery(() => rerenderCurrentSource())
const filesMenuEl = document.createElement('mn-context-menu') as MnContextMenu
document.body.appendChild(filesMenuEl)
const showFilesMenu = filesMenuPresenter(filesMenuEl)
installPageMenu(error => report({
  what: "Couldn't paste from the clipboard.",
  work: 'not-known',
  next: 'Use Ctrl+V in the field you want to paste into.',
  error,
  log: 'clipboard paste error',
}))
// Files is hidden on phones in this release (Vera, 2026-10-06): the shell's own phone breakpoint decides.
const filesPhoneMedia = typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_BREAKPOINT_QUERY) : null
filesPhoneMedia?.addEventListener('change', () => rerenderCurrentSource())
let filesClient: FilesClient | null = null
let filesClientContract: OrganismCellContract | null = null
let filesShell: FilesShell | null = null
/** The right panel Show info replaced, given back when it closes; the tree keys of the node menu that is open (for Show info on several). */
let infoRestorePanel: RightPanelMode | null = null
let sidebarMenuKeys: string[] = []
/** The way back to the place a document was opened from, and the sentences for verbs the cell cannot do yet. */
let placeNotice: PlaceNotice | null = null
let placeReturn: { readonly folderId: string | null; readonly label: string } | null = null
function placeNoticeLazy(): PlaceNotice { return placeNotice ??= mountPlaceNotice(document.body) }
document.body.appendChild(shortcutsDialogEl)
const emporiumControls = document.getElementById('emporium-controls') as HTMLDivElement
const emporiumRefreshBtn = document.getElementById('emporium-refresh-btn') as HTMLButtonElement
const emporiumBackBtn = document.getElementById('emporium-back-btn') as HTMLButtonElement

// ── The N-Triples for each built-in config (real serialization, not mock) ─────
const ntFor = (config: WorkspaceConfig): string => triplesToNT(serializeConfigToTriples(config))

const PRESETS: Record<string, () => string> = {
  GARDEN_DEFAULT: () => ntFor(GARDEN_DEFAULT),
  GARDEN_VARIANT: () => ntFor(GARDEN_VARIANT),
  SEED_NT: () => SEED_NT,
}

// Independent body-owned status, never a graph-selection or retry action.
const starterStartupNotice = makeStarterStartupNotice(document, () => window.location.assign('/home'))
function stopHostedStarterStartup(): void {
  hostedStarterRunId += 1
  hostedStarterStartup?.cancel()
  hostedStarterStartup = null
  starterStartupNotice.destroy()
}
window.addEventListener('pagehide', stopHostedStarterStartup)
window.addEventListener('popstate', stopHostedStarterStartup)
window.addEventListener('hashchange', stopHostedStarterStartup)

// ── Status reporting ──────────────────────────────────────────────────────────
function ok(msg: string): void {
  statusEl.className = 'ok'
  statusEl.textContent = msg
}
/** The `#status` log line only. For a failure that another visible surface already states; otherwise use `report`. */
function logFailure(line: string): void {
  statusEl.className = 'err'
  statusEl.textContent = line
}
let failureNotice: FailureNotice | null = null
/** A failure the person must see: what happened, whether their work is safe, what to do, and the exact error. */
function report(failure: FailureReport): void {
  failureNotice ??= mountFailureNotice(document.body, logFailure)
  failureNotice.report(failure)
}
const LIVE_READ_FAILED = "Couldn't refresh from your workspace."
/** 'delete folder error' → "Couldn't delete the folder." */
function fileMutationFailure(errorLabel: string): string {
  return `Couldn't ${errorLabel.replace(/ error$/, '').replace(' ', ' the ')}.`
}

function makeEditorImageInserter(contract: OrganismCellContract, graphId: string): EditorImageInserter {
  return async (given) => {
    const file = given ?? await pickImageFile()
    if (!file) return null
    try {
      const attrs = await uploadImageForEditor(contract, graphId, file)
      ok(`uploaded image "${file.name}"`)
      return attrs
    } catch (e) {
      report({ what: `Couldn't add the image "${file.name}".`, work: { safe: "Your page was not changed." }, next: "Try adding it again.", error: e, log: 'image upload error' })
      return null
    }
  }
}

/** How Zotero was when it was last asked, for the page's buttons and commands; null until then. */
let zoteroConnection: ZoteroConnection | null = null

function rememberZotero(connection: ZoteroConnection): void {
  const before = zoteroPossible(zoteroConnection)
  zoteroConnection = connection
  if (zoteroPossible(connection) !== before) rerenderCurrentSource()
}

let zoteroAskedOf: OrganismCellContract | null = null

/** Ask once in a session, when there is a document to cite in. A public visitor has no Zotero to ask for. */
function learnZotero(contract: OrganismCellContract, graphId: string): void {
  if (zoteroAskedOf === contract || activeVisitor()) return
  zoteroAskedOf = contract
  void checkZotero(contract, graphId).then(connection => { if (zoteroAskedOf === contract) rememberZotero(connection) })
}

/** What the person can do about a failure: what Zotero's own state says, or `otherwise`. */
function zoteroNext(error: unknown, otherwise: string): string {
  return msg(((error instanceof ZoteroProblem && zoteroNotice(error.connection)?.description) || otherwise) as never)
}

function zoteroLibrary(contract: OrganismCellContract, graphId: string): CitationLibrary {
  const told = (connection: ZoteroConnection): CitationNotice | null => {
    rememberZotero(connection)
    return zoteroNotice(connection)
  }
  return {
    search: query => searchZoteroItems(contract, graphId, query),
    check: async () => told(await checkZotero(contract, graphId)),
    act: async id => told(await actOnZotero(contract, graphId, id)),
    explain: error => error instanceof ZoteroProblem ? zoteroNotice(error.connection) : null,
  }
}

function makeCitationPickerService(contract: OrganismCellContract, graphId: string): CitationPickerService {
  return {
    ...zoteroLibrary(contract, graphId),
    available: () => zoteroPossible(zoteroConnection),
    onError(error) {
      report({ what: msg("Couldn't finish inserting the citation."), work: 'not-known', next: zoteroNext(error, 'Look at your page, then cite it again.'), error })
    },
    async materialize(item: CitationPickerItem): Promise<{ artifactId: string }> {
      return { artifactId: await materializeZoteroSource(contract, graphId, item.key) }
    },
    async ground(request): Promise<void> {
      await createZoteroGroundingWire(contract, request.graphId, {
        sourceDocumentId: request.sourceDocumentId,
        sourceBlockId: request.sourceBlockId,
        targetArtifactId: request.targetArtifactId,
      })
    },
  }
}

let zoteroSourcePicker: CitationPickerController | null = null

/** Find a source in the library and open its page, without citing it anywhere. */
function pickZoteroSource(): void {
  if (!store || sourceSelect.value !== 'CELL_LIVE') return
  zoteroSourcePicker ??= new CitationPickerController(document.body)
  zoteroSourcePicker.open(zoteroLibrary(store.contract, currentGraphId), item => {
    void shellServices.navigation.open({
      target: { kind: 'artifact', graphId: currentGraphId, artifactId: artifactIdFromZoteroKey(item.key) },
      view: { faceId: NAVIGATION_FACE.zoteroSource, params: { zoteroKey: item.key } },
      origin: 'Zotero library',
    })
  }, 'open')
}

/**
 * Who opens Zotero for a source. On the computer Sophia runs on, its service does; on any other, a zotero:// link
 * reaches the Zotero of that device. 'none' where neither can find this source.
 */
function zoteroOpener(connection: ZoteroConnection | null): 'shell' | 'link' | 'none' {
  const state = connection?.state
  if (state === 'not-found' || state === 'owner-only' || state === 'not-installed' || state === 'needs-mac') return 'none'
  if (store?.contract.runtime.mode() !== 'local' || !isLoopbackOrigin(window.location.origin)) return 'link'
  return !state || state.startsWith('service-') || state === 'unreachable' ? 'none' : 'shell'
}

async function openInZotero(url: string): Promise<void> {
  if (zoteroOpener(zoteroConnection) !== 'shell' || !store) {
    window.location.assign(url)
    return
  }
  try {
    await openLocalZotero(store.contract, currentGraphId, url)
  } catch (error) {
    report({ what: msg("Couldn't open Zotero."), work: NOTHING_CHANGED, next: zoteroNext(error, 'Open Zotero yourself, then check again.'), error })
  }
}

interface PromptDialogOptions {
  readonly title: string
  readonly message?: string
  readonly value?: string
  readonly placeholder?: string
  readonly confirmText?: string
}

function promptForText(opts: PromptDialogOptions): Promise<string | null> {
  inputDialogEl.title = opts.title
  inputDialogEl.message = opts.message ?? ''
  inputDialogEl.value = opts.value ?? ''
  inputDialogEl.placeholder = opts.placeholder ?? ''
  inputDialogEl.confirmText = opts.confirmText ?? 'OK'
  inputDialogEl.cancelText = 'Cancel'
  inputDialogEl.loading = false

  const unsubscribeLocale = localeSource.subscribe(() => {
    inputDialogEl.title = opts.title
    inputDialogEl.message = opts.message ?? ''
    inputDialogEl.placeholder = opts.placeholder ?? ''
    inputDialogEl.confirmText = opts.confirmText ?? 'OK'
  })

  return new Promise((resolve) => {
    function cleanup(): void {
      unsubscribeLocale()
      inputDialogEl.removeEventListener('mn-confirm', onConfirm)
      inputDialogEl.removeEventListener('mn-cancel', onCancel)
    }
    function onConfirm(event: Event): void {
      cleanup()
      inputDialogEl.hide()
      resolve((event as CustomEvent<MnInputDialogConfirmDetail>).detail.value.trim())
    }
    function onCancel(): void {
      cleanup()
      resolve(null)
    }
    inputDialogEl.addEventListener('mn-confirm', onConfirm)
    inputDialogEl.addEventListener('mn-cancel', onCancel)
    inputDialogEl.show()
  })
}

interface ConfirmDialogOptions {
  readonly title: string
  readonly message: string
  readonly confirmText?: string
  readonly variant?: MnConfirmationDialog['variant']
}

function confirmAction(opts: ConfirmDialogOptions): Promise<boolean> {
  confirmationDialogEl.title = opts.title
  confirmationDialogEl.message = opts.message
  confirmationDialogEl.confirmText = opts.confirmText ?? 'Confirm'
  confirmationDialogEl.secondaryConfirmText = ''
  confirmationDialogEl.cancelText = 'Cancel'
  confirmationDialogEl.variant = opts.variant ?? 'default'
  confirmationDialogEl.loading = false

  const unsubscribeLocale = localeSource.subscribe(() => {
    confirmationDialogEl.title = opts.title
    confirmationDialogEl.message = opts.message
    confirmationDialogEl.confirmText = opts.confirmText ?? 'Confirm'
  })

  return new Promise((resolve) => {
    function cleanup(): void {
      unsubscribeLocale()
      confirmationDialogEl.removeEventListener('mn-confirm', onConfirm)
      confirmationDialogEl.removeEventListener('mn-cancel', onCancel)
    }
    function onConfirm(): void {
      cleanup()
      confirmationDialogEl.hide()
      resolve(true)
    }
    function onCancel(): void {
      cleanup()
      resolve(false)
    }
    confirmationDialogEl.addEventListener('mn-confirm', onConfirm)
    confirmationDialogEl.addEventListener('mn-cancel', onCancel)
    confirmationDialogEl.show()
  })
}

type DocumentImportPickerKind = 'files' | 'folder'

/** Garden exposes both file and directory transfer from the sidebar upload
 * affordance. Reuse the lifted confirmation dialog as a small two-choice
 * launcher; cancellation performs no filesystem or network work. */
function pickDocumentImportKind(): Promise<DocumentImportPickerKind | null> {
  confirmationDialogEl.title = 'Import Documents'
  confirmationDialogEl.message = 'Choose files, or preserve a folder hierarchy from your computer.'
  confirmationDialogEl.confirmText = 'Choose Files'
  confirmationDialogEl.secondaryConfirmText = 'Choose Folder'
  confirmationDialogEl.cancelText = 'Cancel'
  confirmationDialogEl.variant = 'default'
  confirmationDialogEl.loading = false

  return new Promise((resolve) => {
    function cleanup(): void {
      confirmationDialogEl.removeEventListener('mn-confirm', onFiles)
      confirmationDialogEl.removeEventListener('mn-secondary-confirm', onFolder)
      confirmationDialogEl.removeEventListener('mn-cancel', onCancel)
      confirmationDialogEl.secondaryConfirmText = ''
    }
    function finish(value: DocumentImportPickerKind | null): void {
      cleanup()
      confirmationDialogEl.hide()
      resolve(value)
    }
    function onFiles(): void {
      finish('files')
    }
    function onFolder(): void {
      finish('folder')
    }
    function onCancel(): void {
      finish(null)
    }
    confirmationDialogEl.addEventListener('mn-confirm', onFiles)
    confirmationDialogEl.addEventListener('mn-secondary-confirm', onFolder)
    confirmationDialogEl.addEventListener('mn-cancel', onCancel)
    confirmationDialogEl.show()
  })
}

interface FolderPickOptions {
  readonly title: string
  readonly currentParentId: string | null
  readonly section: 'documents' | 'artifacts'
  readonly excludeIds?: readonly string[]
}

function pickSidebarFolder(opts: FolderPickOptions): Promise<string | null | undefined> {
  folderPickerDialogEl.title = opts.title
  folderPickerDialogEl.currentParentId = opts.currentParentId
  // One tree: a folder holds anything, so every folder is a destination.
  folderPickerDialogEl.section = 'tree'
  folderPickerDialogEl.excludeIds = [...(opts.excludeIds ?? [])]
  folderPickerDialogEl.folders = sidebarFolderOptionsFromEntries(graphIndex().entries()) as MnFolderPickerOption[]

  return new Promise((resolve) => {
    function cleanup(): void {
      folderPickerDialogEl.removeEventListener('mn-select', onSelect)
      folderPickerDialogEl.removeEventListener('mn-cancel', onCancel)
    }
    function onSelect(event: Event): void {
      cleanup()
      resolve((event as CustomEvent<MnFolderPickerSelectDetail>).detail.folderId)
    }
    function onCancel(): void {
      cleanup()
      resolve(undefined)
    }
    folderPickerDialogEl.addEventListener('mn-select', onSelect)
    folderPickerDialogEl.addEventListener('mn-cancel', onCancel)
    folderPickerDialogEl.show()
  })
}

/** Label still-undefined custom elements so they read as inert placeholders. */
function labelInertPlaceholders(): void {
  const all = hostEl.querySelectorAll('*')
  for (const el of Array.from(all)) {
    const tag = el.tagName.toLowerCase()
    if (!tag.includes('-')) continue
    if (customElements.get(tag)) continue
    el.setAttribute('data-placeholder-for', tag)
  }
}

// ── EDITOR WIRING (GAP 1 close) — net-new open-document state + the editor seam ──
//
// main.ts had NO open-document concept (it reads :ux:config). The live editor mounts
// only in CELL_LIVE mode when a document is open: a real cell + graphId + documentId.
// Without a documentId the scope is NULL_EDITOR_SCOPE (home) and no editor mounts — the
// honest default. The doc_id is chosen via the #cell-doc-id override OR a first-doc-from-
// cell pick (a doc-list SELECT the contract.rest can already issue).
//
// MULTIPLEXER CONTRACT: panes own attachment leases, never sockets. The room pool opens
// one ProviderHandle per browser-session room and shares it between pane-local TipTap
// views. The host keys teardown SOLELY on ProviderHandle identity, so layout/focus renders
// re-emit stable objects and preserve each mounted view's undo history.

/** What this page offers whatever is drawn on it (nucleus/shell-services.ts). Made before boot, for the page's whole life. */
const shellServices: ShellServices = {
  context: createContextChannels(),
  navigation: createShellNavigation({
    document: navigateToDocument,
    iri: navigateToDefinition,
    graph: navigateToObject,
    artifact: navigateToArtifact,
    tag: navigateToTag,
    place: navigateToPlace,
  }),
  commands: new CommandRegistryImpl(),
}

// Four of the variables below are what the context channels publish. Each is written only by its setter
// (cell/__tests__/shell-context-writes.test.ts holds this), so a channel cannot fall behind the shell.
let openDocId: string | null = null
let currentGraphId = 'organism-dev'

/** The address of what is on screen (cell/shell-address.ts): the one writer of it while the desk is open. */
const shellAddress = createShellAddress({
  window,
  now() {
    if (settingsOverlayTransition.isOpen || !store || sourceSelect.value !== 'CELL_LIVE' || document.body.dataset.organismMode === 'route') return null
    const place = placeOnScreen()
    if (awaitedDocument) {
      // Nothing was opened meanwhile, so the address still says more than the screen does.
      if (samePlace({ ...place, app: null }, NOWHERE)) return null
      awaitedDocument = null
    }
    return { place, graphId: currentGraphId }
  },
})

/** The document the address named on arrival, until the workspace's own list has it: a link must not make a document. */
let awaitedDocument: { readonly graphId: string; readonly documentId: string } | null = null
let arrivalRead = false

/** What the centre shows, as the address says it. The places without an address of their own (a tag, a file) are nowhere. */
function placeOnScreen(): ShellPlace {
  const app = currentApp && currentApp !== 'garden' ? currentApp : null
  if (openDocId) return { ...NOWHERE, app, doc: openDocId }
  if (currentTagLens || currentZoteroSourceSurface || currentArtifactSurface) return { ...NOWHERE, app }
  return {
    app,
    doc: null,
    wb: openBoardForPanels()?.documentId ?? null,
    wf: currentWorkflowPlan ? currentWorkflowPlan.documentId ?? currentWorkflowPlan.definition : null,
    object: currentObjectPage?.iri ?? null,
  }
}

const APP_HOST = { selfHost: SELF_HOST, env: import.meta.env as Readonly<Record<string, unknown>> }

/** The app registry asked by this page: who is here, what this build and its services have, and the open graph. */
function appsHere(where: Pick<ShellAppsInput, 'graphId' | 'current' | 'inShell' | 'declared'>): AppRow[] {
  return shellApps({
    owner: currentGraphOwner,
    deploymentMode: deploymentConfig.mode,
    userId: hostedAuthSession?.userId() ?? null,
    env: APP_HOST.env,
    dev: import.meta.env.DEV,
    computeConfigured: selfHostHasCompute(),
    ...where,
  })
}

/** What each graph's layout was last seen to declare. An app's own page has no layout, and lists the same apps. */
const declaredApps = new Map<string, readonly string[]>()

let deskRows: AppRow[] = []

/** The list as the desk shows it, which the palette opens from too. */
function deskApps(declared: readonly string[]): AppRow[] {
  const live = sourceSelect.value === 'CELL_LIVE'
  if (live) declaredApps.set(currentGraphKey(), declared)
  deskRows = appsHere({ graphId: live ? currentGraphId : null, declared, inShell: true, current: currentApp ?? 'garden' })
  addAppCommands(deskRows)
  return deskRows
}

/** The list for a page that is not the desk, or that lies over it. */
function routeApps(graphId: string, current: string | null, overDesk: boolean): BarApps {
  const graph = graphId || currentGraphId
  return barApps(appsHere({ graphId: graph, declared: declaredApps.get(graphKeyFor(graph)) ?? [], inShell: overDesk, current }))
}

/** On an app's own page: read what the graph's layout declares, from this browser's copy if it has one, and list it. */
async function listDeclaredApps(contract: OrganismCellContract, graphId: string, current: string | null): Promise<void> {
  const config = await rememberedWorkspaceConfig(contract, graphId).catch(() => null)
    ?? await loadConfigFromCell(contract, graphId).then(read => read.config).catch(() => null)
  if (!config) return
  declaredApps.set(graphKeyFor(graphId), appsOfWorkspace(config, APP_HOST))
  const bar = hostEl.querySelector<MnTopBar>('.organism-route-frame > mn-top-bar')
  if (bar) Object.assign(bar, routeApps(graphId, current, false))
}

/** A person chose an app of the desk. */
function switchApp(app: string): void {
  if (app === (currentApp ?? 'garden')) return
  switchCurrentApp(app)
  rerenderCurrentSource()
}

/** Open an app from the list: in place, as a page, or beside this one. */
function openApp(row: AppRow): void {
  if (row.unavailable) return
  if (row.inPlace) switchApp(row.id)
  else if (row.external) window.open(row.href, '_blank', 'noopener')
  else {
    shellAddress.settle()
    swapWithoutCrossfade()
    window.location.assign(row.href)
  }
}

function workspaceTitle(): string {
  const summary = SELF_HOST ? selfHostWorkspaces.find(workspace => workspace.graphId === currentGraphId) : currentHostedGraph()
  return summary?.title || currentGraphId
}

/** The window is named after what is open in it. */
function reflectTitle(): void {
  if (settingsOverlayTransition.isOpen || sourceSelect.value !== 'CELL_LIVE') return
  const desk = !currentApp || currentApp === 'garden'
  const documentId = activeSurfaceDocumentId() ?? currentArtifactSurface?.artifactId ?? currentZoteroSourceSurface?.artifactId ?? null
  const open = !desk ? null
    : documentId ? graphEntry(documentId)?.title
      : currentTagLens ? `#${currentTagLens.tagName}`
        : currentObjectPage ? currentObjectPage.model?.title
          : currentWorkflowPlan?.view.title
  document.title = shellTitle({ app: sophiaApp(currentApp ?? 'garden').label, open, workspace: workspaceTitle() })
}

/** `active-document` is what the side panels speak of: the open text document, or else the open board. */
function publishActiveDocument(): void {
  const documentId = activeSurfaceDocumentId()
  shellServices.context.transact(() => {
    shellServices.context.set('active-document', documentId === null ? null : { kind: 'document', graphId: currentGraphId, documentId })
    const block = shellServices.context.get('active-block')
    if (block && (block.graphId !== currentGraphId || block.documentId !== documentId)) shellServices.context.set('active-block', null)
  })
  shellAddress.moved()
}

/** `active-block` is the heading that the active editor has scrolled to: what the outline has always marked. */
function publishActiveBlock(): void {
  const documentId = shellServices.context.get('active-document')?.documentId ?? null
  const blockId = documentId === null ? null : liveEditorOfDocument(currentGraphId, documentId)?.getCurrentHeadingId() ?? null
  shellServices.context.set('active-block', documentId === null || blockId === null ? null : { kind: 'block', graphId: currentGraphId, documentId, blockId })
}

let activeBlockPause: ReturnType<typeof setTimeout> | undefined
/** On a pause: scrolling through a document passes many headings. */
function publishActiveBlockSoon(): void {
  clearTimeout(activeBlockPause)
  activeBlockPause = setTimeout(publishActiveBlock, 100)
}

function setOpenDocument(documentId: string | null): void {
  openDocId = documentId
  publishActiveDocument()
}

function setWhiteboard(board: CurrentWhiteboard | null): void {
  currentWhiteboard = board
  publishActiveDocument()
}

/** A tag lens over a board hides it from the side panels, so this too decides the active document. */
function setTagLens(lens: CurrentTagLens | null): void {
  currentTagLens = lens
  publishActiveDocument()
}

/**
 * What is explicitly selected. Null leaves the active document as the inspector's subject. The channel is the only
 * place it is kept: a leaf says there what is chosen in it, and the page reads it back from there.
 */
function setInspectorSelection(selection: SelectedObject | null): void {
  shellServices.context.set('selection', selection)
}

/** What is selected now, whoever said so: this page or a leaf. */
function selectedNow(): SelectedObject | null {
  return shellServices.context.get('selection')
}

if (import.meta.env.DEV) {
  // For the browser checks: what the channels and the graph index hold, to read and never to write, and the way to open something.
  const { context: { get, subscribe }, navigation } = shellServices
  Object.defineProperty(window, '__shrubberyShell', {
    configurable: true,
    value: Object.freeze({ context: Object.freeze({ get, subscribe }), navigation, graphIndex: () => graphIndex() }),
  })
}

const homeActivityStore = new HomeActivityStore(browserLocalStorage())
let currentZoomBlockId: string | null = null
let currentBlockFocusRequest: EditorBlockFocusRequest | null = null
let nextBlockFocusToken = 0
let currentPinnedWireDocs: PinnedWireDocument[] = []
let currentPinnedWireNodes: PinnedWireNode[] = []
let currentPinnedWireBlocks: PinnedWireBlock[] = []
type LeftPanelMode = 'files' | 'graph' | 'outline'

const VALID_RIGHT_PANEL_IDS = new Set<PanelId>(['chat', 'comments', 'wires', 'inspector', 'graph'])
const panelLayoutStorage = browserSessionStorage()
const filePaneController = new FilePaneController(panelLayoutStorage)
const centerPanesSessionRepository = new CenterPanesSessionRepository(panelLayoutStorage)
let centerPanesSessionGraphId = currentGraphId
/** The local key the pane session is stored under (the graph's owner and id; see graphKeyFor). */
let centerPanesSessionKey = currentGraphId
const centerPanesController = new CenterPanesController({ graphId: currentGraphId })
const restoredInitialCenterPanes = centerPanesSessionRepository.load(currentGraphId)
if (restoredInitialCenterPanes) centerPanesController.replaceState(restoredInitialCenterPanes)
centerPanesController.subscribe((state) => {
  centerPanesSessionRepository.save(centerPanesSessionGraphId, state, centerPanesSessionKey)
})
let documentSwitcherTargetPaneId: CenterPaneId | null = null
let documentSwitcherPlacement: 'active' | 'split' = 'active'
const documentSearchRecall = new DocumentSearchRecall()
const GRAPH_PANEL_VIEW_MODE_KEY = 'shrubbery:graph-panel-view-mode'
let currentGraphPanelViewMode: GraphPanelViewMode =
  panelLayoutStorage?.getItem(GRAPH_PANEL_VIEW_MODE_KEY) === 'document' ? 'document' : 'workspace'
// Back/forward history of graph-node selections. Not persisted — a
// browser-history-style stack for one live session, reset naturally on
// reload same as everything else in this module.
let graphNodeHistory: string[] = []
let graphNodeHistoryIndex = -1
/**
 * Zen mode (Mod+\, view.zen): the page alone. Both side panels collapse
 * without touching their remembered layout, and the root's data-zen hides
 * the bars, the rails, the pane header and the editor toolbar (index.html,
 * editor-host). It lasts for this window only.
 */
let zenMode = false
let removeZenExit: (() => void) | null = null
let currentPanelLayout: OrganismPanelLayoutState = readPanelLayoutState(
  panelLayoutStorage,
  panelLayoutStorageKey(currentApp),
  defaultPanelLayoutForApp(currentApp),
)
const initialRightPanel = readRightPanelFromUrl()
let preExpandRightPanel: RightPanelMode = initialRightPanel
/**
 * The right rail's launch state, which is a real preference and not a default.
 *
 * `panelLayoutStorage` is SESSION storage, so the rail's collapsed state dies
 * with the window: every launch restores `DEFAULT_PANEL_LAYOUT`, and anyone who
 * does not want the rail open has to close it again every single time. The
 * settings toggle answers the one question the session state cannot survive to
 * answer.
 *
 * An explicit `?r=` in the URL still wins. A link that asks for the inspector
 * is a request about THIS navigation, and a launch preference has no business
 * overruling it.
 */
const rightPanelOnLaunch = readRightPanelOnLaunchPreference(settingsStorage())
let currentRightPanel: RightPanelMode = currentPanelLayout.rightCollapsed || currentPanelLayout.leftExpanded
  ? 'none'
  : !rightPanelOnLaunch && !rightPanelRequestedInUrl()
    ? 'none'
    : initialRightPanel
let currentLeftPanelMode: LeftPanelMode = 'files'
/**
 * What the open graph holds, by id (runtime's graph-index.ts). `publishSidebarRows` is the only writer, so that the
 * index and the sidebar change together: with each read, each change another client makes, and this page's own changes
 * as soon as they are in its outbox.
 */
const graphIndexes = createGraphIndexes()
const graphIndex = (): GraphIndex => graphIndexes.index(currentGraphId)
const graphEntry = (id: string): GraphIndexEntry | null => graphIndex().entry(id)
/** `whiteboard`, `workflow`, …; undefined for an ordinary document, and for one the index does not have. */
const documentKindOf = (id: string): string | undefined => {
  const entry = graphEntry(id)
  return entry?.kind === 'document' ? entry.documentKind ?? undefined : undefined
}
/** The read the index and the sidebar's tree come from: whose it was, and the tags counted with it. */
let sidebarRead: { readonly store: OrganismSessionStore; readonly graphId: string; readonly tags: readonly SidebarTag[] } | null = null
let currentSidebarSections: readonly SidebarSection[] = []
let currentSidebarStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
let currentSidebarError = ''
let currentSidebarSearchQuery = ''
/** The one row picked out in the sidebar (its menu, a folder, a place in Files). Whatever arrives in the centre ends it. */
let currentSidebarSelectedId: string | null = null
let currentSidebarExpandedFolders = new Set<string>()
let latestSidebarRequest = 0

type OrganismMobileFileMutationIntent = MobileFileMutationIntent & {
  readonly store: OrganismSessionStore
  readonly graphId: string
  /** Runs the gardend mutation and refreshes every dependent shell projection. */
  readonly perform: () => Promise<void>
  /** Checks the refreshed authoritative sidebar projection, never optimistic UI. */
  readonly isReflected: () => boolean
  readonly reflectedMessage: string
  readonly notReflectedMessage: string
}

let currentMobileFileOperation: FilePaneOperationFeedback | null = null
let mobileFileOperationDismissTimer: ReturnType<typeof setTimeout> | null = null

function publishMobileFileOperation(feedback: FilePaneOperationFeedback | null): void {
  currentMobileFileOperation = feedback
  if (mobileFileOperationDismissTimer !== null) {
    clearTimeout(mobileFileOperationDismissTimer)
    mobileFileOperationDismissTimer = null
  }
  if (feedback?.state === 'success') {
    const operationId = feedback.id
    mobileFileOperationDismissTimer = setTimeout(() => {
      mobileFileOperationDismissTimer = null
      mobileFileMutationFlow.clear(operationId)
    }, 1_800)
  }
  if (sourceSelect.value === 'CELL_LIVE' && store) rerenderCurrentSource()
}

const mobileFileMutationFlow = new MobileFileMutationFlow<OrganismMobileFileMutationIntent>({
  execute: async intent => {
    await intent.perform()
    if (!intent.isReflected()) {
      throw new SidebarMutationRejectedError(intent.notReflectedMessage)
    }
  },
  reconcile: async intent => {
    const stillCurrent = await refreshAfterSidebarMutation(intent.store, intent.graphId)
    if (!stillCurrent) {
      return {
        state: 'indeterminate',
        get message() { return msg('The workspace changed before Garden could check the current files.') },
      }
    }
    return intent.isReflected()
      ? { state: 'success', message: intent.reflectedMessage }
      : {
          state: 'terminal-error',
          message: intent.notReflectedMessage,
          retryable: false,
        }
  },
  onChange: feedback => publishMobileFileOperation(feedback),
})

function mobileFileMutationMessage(
  result: FilePaneOperationFeedback,
  fallback: string,
): string {
  return result.message?.trim() || fallback
}

async function runMobileFileMutation(
  intent: OrganismMobileFileMutationIntent,
  successLog: string,
  errorLabel: string,
): Promise<void> {
  try {
    if (
      currentMobileFileOperation
      && currentMobileFileOperation.graphId !== intent.graphId
      && currentMobileFileOperation.state !== 'pending'
    ) {
      mobileFileMutationFlow.clear(currentMobileFileOperation.id)
    }
    const result = await mobileFileMutationFlow.run(intent)
    if (result.state === 'success') ok(successLog)
    else report({ what: fileMutationFailure(errorLabel), work: 'not-known', next: 'Check the sidebar before you try again.', error: mobileFileMutationMessage(result, 'Garden could not complete the operation.'), log: errorLabel })
  } catch (error) {
    report({ what: fileMutationFailure(errorLabel), work: 'not-known', next: 'Check the sidebar before you try again.', error, log: errorLabel })
  }
}

async function recoverMobileFileOperation(detail: {
  readonly operationId: string
  readonly action: 'retry' | 'reconcile'
}): Promise<void> {
  const result = detail.action === 'reconcile'
    ? await mobileFileMutationFlow.reconcile(detail.operationId)
    : await mobileFileMutationFlow.retry(detail.operationId)
  if (!result) return
  if (result.state === 'success') {
    ok(mobileFileMutationMessage(result, 'The current files now confirm the operation.'))
  } else if (result.state !== 'pending') {
    report({
      what: "Couldn't confirm that file change.",
      work: 'not-known',
      next: 'Check the sidebar before you try again.',
      error: mobileFileMutationMessage(result, 'Garden still could not confirm the operation.'),
      log: `file operation ${detail.action}`,
    })
  }
}

let currentDailyNotes: DailyNoteDocument[] = []
let currentDailyNotePopover: DailyNotePopoverState | null = null
let latestDailyNotesRequest = 0

// ── Semantic edge overlay, slice 1 — selection bus + per-face select emitters ──
// The Tier-A coupling graph→editor (reveals) is lifted out of the imperative
// handlers below and installed by the edge-interpreter from `config.edges`. The
// Comments leaf publishes and navigates for itself. The bus is
// the single reactive selection hub; `inspector.reflect` is one more writer of
// the `selection` channel, beside the page's own (all through
// `setInspectorSelection`) and the leaves'. Nothing is selected when it starts.
//
// A per-face emitter is a REAL Set-of-subscribers + emit (not a mock): the
// Tier-A handlers push their raw select detail into it, and the interpreter
// subscribes it as the face's `onSelect`. This decouples the interpreter from
// the panel event wiring while keeping the exact detail payload the panes emit.
interface FaceSelectEmitter<T> {
  subscribe(cb: (raw: T) => void): () => void
  emit(raw: T): void
}
function createFaceSelectEmitter<T>(): FaceSelectEmitter<T> {
  const subscribers = new Set<(raw: T) => void>()
  return {
    subscribe: (cb) => {
      subscribers.add(cb)
      return () => {
        subscribers.delete(cb)
      }
    },
    emit: (raw) => {
      // A selection can synchronously rerender and reinstall the interpreter,
      // which removes this callback and adds its replacement. Keep the current
      // event bounded to the listeners present when it began.
      for (const cb of [...subscribers]) cb(raw)
    },
  }
}
const graphSelectEmitter = createFaceSelectEmitter<GraphPanelNodeSelectDetail>()
// Slice-2 OPEN emitters — distinct from the SELECT emitters above. A face's open
// event (graph node-OPEN, sidebar doc-open) is a separate gesture from its select
// event, so the interpreter subscribes it via `onOpen` (not `onSelect`) to drive
// navigatesTo. The split handlers push their raw open detail here; face:graph /
// face:sidebar's `onOpen` replay it and `toResource` normalizes it to a NavResource.
const graphOpenEmitter = createFaceSelectEmitter<GraphPanelNodeOpenDetail>()
const sidebarOpenEmitter = createFaceSelectEmitter<{ documentId: string }>()
const selectionBus: SelectionBus = createSelectionBus(null)
// The interpreter's disposer from the last install. Run before re-installing on
// config reload (idempotence) so bus/emitter subscriptions never leak.
let disposeEdgeInterpreter: (() => void) | null = null
type CurrentTagLens = {
  readonly taskRestore?: TagLensOpenBlockDetail['taskView']
  readonly tagName: string
  readonly tasks?: boolean
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly blocks: readonly TagLensBlock[]
  readonly error?: string
}
let currentTagLens: CurrentTagLens | null = null
let tagOrigin: ReturnType<typeof currentPlaceBack> = null
let latestTagLensRequest = 0
// A checklist is a temporary place in the active graph. Return to its filter
// only from the specific source opened by the reader, never another session.
let taskReturn: {
  graphKey: string
  paneId: CenterPaneId
  documentId: string
  origin: ReturnType<typeof currentPlaceBack>
  view: NonNullable<TagLensOpenBlockDetail['taskView']>
} | null = null

function returnToTasks(paneId: CenterPaneId): boolean {
  return !!taskReturn && taskReturn.graphKey === currentGraphKey() && taskReturn.paneId === paneId
    && taskReturn.documentId === openDocId && paneId === centerPanesController.state.activePaneId
}

// ── The workflow (graph-plan-v1, Vera 2026-10-18; the canvas, 2026-10-19) ─────────────────────────────────────────
// A workflow whose definition is a named RDF graph, drawn as the whole main pane and redrawn as an agent edits the graph;
// the right sidebar's inspector explains whatever the canvas has selected. The Run pill starts Choreograph's built-in
// graph-plan-v1 with the digest of exactly the plan on screen; the pane follows the run and reads back what each stack
// held. (?wf=<definition graph IRI>, optional ?wfinput=<JSON run input>, still opens a bare definition graph.)
type CurrentWorkflowPlan = {
  readonly definition: string
  /** The workflow document (kind `workflow`) whose draft this is; null for a bare definition IRI. */
  readonly documentId: string | null
  readonly graphId: string
  readonly inputs: Record<string, unknown>
  view: WorkflowPlanOptions
  /** What runs (when the draft compiles) and what is drawn (always). */
  plan: GraphPlanV1 | null
  sketch: GraphPlanSketch | null
  problems: readonly string[]
  digest: string | null
  /** Per node key, what it said at the last read: a change rings the node for a few seconds. */
  fingerprints: Map<string, string>
  changedAt: Map<string, number>
  /** The canvas's selection (`step:clerk`, `stack:passages`, …), which the inspector explains; null for the whole. */
  selected: string | null
  /** The part (and item) the pane shows full size instead of the canvas; null for the canvas. */
  focus: WorkflowFocus | null
  /** Every agent of the last run, from Choreograph's run events (the full view of a person lists theirs). */
  agents: readonly GraphPlanAgentRun[]
  runId: string | null
  runStatus: string | null
  /** Why the last Run did not start (Choreograph's refusal), until the next one does. */
  runRefusal: string | null
  /** Why the last Stop did not take, while the run goes on. */
  stopFailure: string | null
  /** What the last run testified: each collection's items and each check's refusals. */
  results: GraphPlanResults | null
  /** What the last run testified about its items' types (typed objects D5): typed triples, unfit sittings, beings. */
  typing: GraphPlanRunTyping | null
  /** The classes its steps and items name, as the catalogue serves them (typed objects D8.1), by class IRI. */
  classes: Map<string, ClassLookup>
  /** The run's findings a person may publish, the destination they go to, and how the last publish went. */
  findings: readonly PublishableFinding[]
  findingsDestination: string | null
  publish: { status: 'ready' | 'publishing' | 'done' | 'error'; message: string | null }
  /** The newest changes and publications, from the workflow's authoring graph. */
  authoring: readonly GraphPlanAuthoringEvent[]
  authoringFor: string
  authoringAt: number
  /** The pane looked for this workflow's last run (once per opening), so a reload keeps it in view. */
  lastRunLooked: boolean
  progress: ReadonlyMap<string, { readonly started: number; readonly done: number; readonly failed: number }>
  timer: ReturnType<typeof setInterval> | null
  inFlight: boolean
}
let currentWorkflowPlan: CurrentWorkflowPlan | null = null
const WORKFLOW_PLAN_POLL_MS = 1500
const WORKFLOW_PLAN_CHANGED_MS = 6000
const WORKFLOW_AUTHORING_POLL_MS = 10_000
const WORKFLOW_CHOREOGRAPH_MOUNT = '/services/choreograph'
/** The right pane before a workflow's canvas asked for the inspector, given back when the workflow closes. */
let workflowRestorePanel: RightPanelMode | null = null

function closeWorkflowPlan(): void {
  if (currentWorkflowPlan?.timer) clearInterval(currentWorkflowPlan.timer)
  currentWorkflowPlan = null
  if (workflowRestorePanel !== null) {
    const back = workflowRestorePanel
    workflowRestorePanel = null
    if (currentRightPanel === 'inspector') transitionRightPanel(back)
  }
}

/** The workflow's details live in the right sidebar's inspector: show it, keeping the pane it replaces for later. */
function showWorkflowInspector(): void {
  if (currentRightPanel === 'inspector') return
  if (workflowRestorePanel === null) workflowRestorePanel = currentRightPanel
  transitionRightPanel('inspector')
}

/** A whiteboard (documentKind "whiteboard") open as the whole main pane; its room is leased the way the editor leases one. */
type CurrentWhiteboard = {
  readonly graphId: string
  readonly documentId: string
  readonly key: string
  readonly lease: { readonly provider: { readonly doc: unknown; readonly awareness: unknown }; release(): void } | null
  readonly error: string | null
}
let currentWhiteboard: CurrentWhiteboard | null = null
let whiteboardLeaseSeq = 0

function whiteboardFromUrl(): string | null {
  try {
    return new URL(window.location.href).searchParams.get('wb')?.trim() || null
  } catch {
    return null
  }
}

function closeWhiteboard(): void {
  const open = currentWhiteboard
  if (!open) return
  setWhiteboard(null)
  // The last release destroys the room's provider; what the board still holds must reach the room first.
  flushOpenWhiteboards()
  try { open.lease?.release() } catch { /* the lease is already gone */ }
}

function openWhiteboardDocument(documentId: string): void {
  const graphId = currentGraphId
  retireRivals('board')
  let lease: CurrentWhiteboard['lease'] = null
  let error: string | null = null
  if (!store) {
    error = 'Open a live cell source to draw on a whiteboard.'
  } else {
    try {
      lease = roomPoolFor(store.contract.crdt).acquire(
        { kind: 'doc', graphId, docId: documentId },
        `whiteboard::${graphId}::${documentId}::${++whiteboardLeaseSeq}`,
      )
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    }
  }
  setWhiteboard({ graphId, documentId, key: `${graphId}/${documentId}`, lease, error })
  setInspectorSelection(null)
  rerenderCurrentSource()
  // The board's wires panel, inspector and graph read the same bundle a document's do.
  void refreshWireBundle()
}

/**
 * The document the side panels (wires, inspector, graph, pickers) speak of: the open document, or the open board.
 * A board is a document of the graph; it has no editor, but everything else about it is a document's.
 */
function activeSurfaceDocumentId(): string | null {
  return openDocId ?? openBoardForPanels()?.documentId ?? null
}

/**
 * The sidebar row of what is open: the document or board the channel names, or else what the centre shows in its place.
 * An object page, Contested and Parked work have no row, and what waits beneath one is marked again when it is back.
 */
function openRowId(): string | null {
  const documentId = activeSurfaceDocumentId()
  if (documentId !== null) return documentId
  if (currentContestedSurface?.graphId === currentGraphId || currentParkedWorkRoute?.graphId === currentGraphId) return null
  if (currentTagLens) return currentTagLens.tasks ? 'tasks' : `tag:${currentTagLens.tagName}`
  if (currentObjectPage) return null
  return currentZoteroSourceSurface?.artifactId ?? currentArtifactSurface?.artifactId ?? currentWorkflowPlan?.documentId ?? null
}

/**
 * The rows the sidebar draws as selected: several, when someone has selected several, and otherwise the one picked out or
 * the open one. The sidebar is always told, so it never falls back on what was clicked in it. The same rows are the same
 * array, or every render of the shell would be a change to the sidebar.
 */
let drawnSidebarSelection: readonly string[] = []
function sidebarSelectedIds(chosen: readonly string[]): readonly string[] {
  const one = currentSidebarSelectedId ?? openRowId()
  const ids = chosen.length > 1 ? chosen : one === null ? [] : [one]
  if (ids.length !== drawnSidebarSelection.length || ids.some((id, index) => id !== drawnSidebarSelection[index])) drawnSidebarSelection = ids
  return drawnSidebarSelection
}

/** The open text document, by the channel. `active-document` also names an open board, which no editor command can act on. */
function activeTextDocumentId(): string | null {
  return openBoardForPanels() ? null : shellServices.context.get('active-document')?.documentId ?? null
}

/** The board the panels speak of: open, of this graph, and not under a text document or a tag lens. */
function openBoardForPanels(): CurrentWhiteboard | null {
  if (openDocId || currentTagLens) return null
  const board = currentWhiteboard
  return board && board.graphId === currentGraphId ? board : null
}

function whiteboardPageView(open: CurrentWhiteboard): WhiteboardPageOptions {
  const readOnly = hostedViewerGraph(open.graphId)
  // A read-only board is passed no editing options: it can be looked at, followed and read, never drawn on or wired.
  const editing: Partial<WhiteboardPageOptions> = readOnly
    ? {}
    : {
        pickLink: request => pickWhiteboardLink(request),
        pickPredicate: request => pickWhiteboardPredicate(request),
        promoteArrow: request => promoteWhiteboardArrow(request),
        demoteArrow: request => demoteWhiteboardArrow(request),
      }
  return {
    graphId: open.graphId,
    documentId: open.documentId,
    title: graphEntry(open.documentId)?.title ?? 'Whiteboard',
    status: open.error ? 'error' : 'ready',
    error: open.error,
    provider: open.lease?.provider ?? null,
    ...(readOnly ? { readOnly: true } : {}),
    theme: effectiveTheme(appliedSkin(), currentTheme) === 'dark' ? 'dark' : 'light',
    onRename: title => { void renameDocumentFromSidebar(open.documentId, title) },
    onOpenLink: link => openWhiteboardLink(open.graphId, link),
    // A source, not the reader: a reader that arrives after the board opened is found when it is first needed.
    typedObjects: () => typedObjectReader(),
    loadBacklinks: target => backlinksReader()?.read(target) ?? Promise.resolve([]),
    targetOfSidebarNode: node => whiteboardTargetOfSidebarNode(open.graphId, node),
    ...editing,
  }
}

/** A shape's link was clicked: a document of this graph or a typed object opens in the shell; a web address is the canvas's own. */
function openWhiteboardLink(graphId: string, link: string): boolean {
  const route = routeWhiteboardLink(graphId, link)
  switch (route.kind) {
    case 'document':
      void shellServices.navigation.open({ target: { kind: 'document', graphId: route.graphId, documentId: route.documentId } })
      return true
    case 'object':
      void shellServices.navigation.open({ target: { kind: 'graph', graphId: route.graphId, subjectIri: route.iri }, back: currentPlaceBack() })
      return true
    case 'artifact':
      if (route.graphId !== currentGraphId) {
        report({ what: "Couldn't open that file from here.", work: NOTHING_CHANGED, next: "Open the graph that holds it, then open the file.", error: 'that file is in another graph: open that graph first' })
        return true
      }
      void shellServices.navigation.open({ target: { kind: 'artifact', graphId: route.graphId, artifactId: route.artifactId } })
      return true
    default:
      return false
  }
}

/** A dragged sidebar node as a card target: a document (a board among them), never a folder, file or tag. */
function whiteboardTargetOfSidebarNode(graphId: string, node: WbSidebarNode): WbTarget | null {
  if (node.kind !== 'document' || node.section === 'parked') return null
  return { kind: 'document', graphId, documentId: node.id, title: graphEntry(node.id)?.title ?? node.id, documentKind: documentKindOf(node.id) ?? null }
}

/** `Link to…` and `Add a card…`: choose a document of this graph (never the board itself) or a typed object. */
async function pickWhiteboardLink(request: WbPickLinkRequest): Promise<WbTarget | null> {
  const reader = typedObjectReader()
  const documents: ChoiceItem[] = request.accept === 'object'
    ? []
    : documentChoices()
        .filter(choice => choice.id !== request.excludeDocumentId)
        .map(choice => ({
          ...choice,
          id: `document:${choice.id}`,
          tag: documentKindOf(choice.id) === 'whiteboard' ? 'board' : 'document',
        }))
  const hits = request.accept === 'document' || !reader
    ? Promise.resolve([] as Awaited<ReturnType<TypedObjectReader['search']>>)
    : reader.search(request.graphId).catch(() => [] as Awaited<ReturnType<TypedObjectReader['search']>>)
  const picked = await chooseFrom(document, {
    heading: request.heading,
    placeholder: request.accept === 'object' ? 'Find by class or title' : request.accept === 'document' ? 'Find a document' : 'Find a document or an object',
    get emptyText() { return msg('Nothing to link to yet.') },
    items: hits.then(list => [
      ...documents,
      ...list.map(hit => ({ id: `object:${hit.iri}`, label: hit.title, tag: hit.classLabel, sub: hit.iri.slice(hit.iri.lastIndexOf('#') + 1) })),
    ]),
  })
  if (!picked) return null
  if (picked.startsWith('document:')) {
    const documentId = picked.slice('document:'.length)
    return { kind: 'document', graphId: request.graphId, documentId, title: graphEntry(documentId)?.title ?? documentId, documentKind: documentKindOf(documentId) ?? null }
  }
  const iri = picked.slice('object:'.length)
  const hit = (await hits).find(candidate => candidate.iri === iri)
  return hit ? { kind: 'object', graphId: request.graphId, iri: hit.iri, label: hit.title, classLabel: hit.classLabel } : null
}

/** The graph's own predicates (`list_wire_predicates`) beside the built-in groups, for the menu. `undefined`: built-ins only. */
async function wirePredicateGroupsFor(graphId: string): Promise<NonNullable<MnAdvancedWireMenu['groups']> | undefined> {
  const caller = store?.contract.rawMcp
  if (!caller) return undefined
  try {
    const raw = await caller.callTool('list_wire_predicates', { graphId }) as Record<string, unknown> | null
    const list = Array.isArray(raw?.predicates) ? (raw?.predicates as Array<Record<string, unknown>>) : []
    const custom = list
      .filter(row => row.category === 'Custom' && typeof row.name === 'string' && row.name)
      .map(row => ({ uri: row.name as string, label: typeof row.label === 'string' && row.label ? row.label : (row.name as string) }))
    if (custom.length === 0) return undefined
    return [
      { name: 'Default', get description() { return msg('General association') }, predicates: [{ uri: normalizeWirePredicateUri('relatedTo'), get label() { return msg('is related to') }, get description() { return msg('General association') } }] },
      ...Object.entries(PREDICATE_GROUPS).map(([name, group]) => ({ name, icon: group.icon, description: group.description, predicates: group.predicates })),
      { name: 'This graph', get description() { return msg('Predicates this graph has used') }, predicates: custom },
    ]
  } catch {
    return undefined
  }
}

/** The predicate a person chose, as the short name gardend's `wire` move takes (`supports`), or the IRI when it has no short form. */
function wirePredicateName(uri: string): string {
  return uri.startsWith(MNEMO_NS) ? uri.slice(MNEMO_NS.length) : uri
}

/** The predicate menu over an arrow's ends; resolves to the predicate's name, or `null` when it was closed. */
async function pickWhiteboardPredicate(request: WbPredicateRequest): Promise<string | null> {
  const groups = await wirePredicateGroupsFor(request.graphId)
  return new Promise<string | null>(resolve => {
    const menu = document.createElement('mn-advanced-wire-menu') as MnAdvancedWireMenu
    let settled = false
    const finish = (value: string | null): void => {
      if (settled) return
      settled = true
      menu.remove()
      resolve(value)
    }
    menu.addEventListener('mn-wire-options-confirm', event => {
      const predicate = (event as CustomEvent<{ predicate?: string }>).detail?.predicate
      finish(predicate ? wirePredicateName(predicate) : null)
    })
    menu.addEventListener('mn-close', () => finish(null))
    if (groups) menu.groups = groups
    // Seed only a label that already is a valid predicate name; the wire move is always forward.
    const start = predicateSeedFromLabel(request.suggestion)
    if (start) menu.selectedPredicate = normalizeWirePredicateUri(start)
    menu.fixedDirection = true
    menu.open = true
    document.body.appendChild(menu)
  })
}

/** `whiteboard_apply` with the single move `wire`: gardend decides the ends and stores the wire. A refusal throws its message. */
async function promoteWhiteboardArrow(request: WbPromoteRequest): Promise<WbPromoteResult> {
  const caller = store?.contract.rawMcp
  if (!caller) throw new Error('turning an arrow into a wire needs a live cell')
  const raw = await caller.callTool('whiteboard_apply', {
    graphId: request.graphId,
    documentId: request.documentId,
    moves: [{ op: 'wire', arrow: request.arrowId, predicate: request.predicate }],
  })
  const applied = readAppliedWires(raw)
  const wire = applied.wires[0]
  if (!wire) throw new Error(applied.error ?? 'the cell made no wire for that arrow')
  backlinksReader()?.forget(request.graphId)
  void refreshWireBundle()
  return { wireId: wire.wireId, predicate: wire.predicate ?? request.predicate }
}

/** Delete an arrow's wire. A wire that is already gone is not an error; the board clears the mark itself. */
async function demoteWhiteboardArrow(request: WbDemoteRequest): Promise<void> {
  const current = store
  if (!current) throw new Error('removing a wire needs a live cell')
  try {
    await current.contract.wire.delete(request.graphId, request.wireId)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/not[ _-]?found|no such|does not exist|unknown wire/i.test(message)) throw error
  }
  backlinksReader()?.forget(request.graphId)
  document.dispatchEvent(new CustomEvent('mn-wire-deleted', { detail: { wireId: request.wireId } }))
}

function workflowPlanFromUrl(): { definition: string; inputs: Record<string, unknown> } | null {
  try {
    const url = new URL(window.location.href)
    const definition = url.searchParams.get('wf')?.trim() ?? ''
    if (!definition) return null
    let inputs: Record<string, unknown> = {}
    const raw = url.searchParams.get('wfinput')
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) inputs = parsed as Record<string, unknown>
    }
    return { definition, inputs }
  } catch {
    return null
  }
}

/** A workflow is a document of kind `workflow`; its plan is the named graph `urn:sophia:wf:<documentId>:draft`. */
function workflowDraftGraph(documentId: string): string {
  return `urn:sophia:wf:${documentId}:draft`
}

function openWorkflowDocument(documentId: string, inputs: Record<string, unknown> = {}, focus: WorkflowFocus | null = null): void {
  openWorkflowPlan(currentGraphId, workflowDraftGraph(documentId), inputs, documentId, focus)
  rerenderCurrentSource()
}

/** A workflow as an address names it: its document, or the graph of a definition that has none. */
function openWorkflowNamed(graphId: string, name: string, inputs: Record<string, unknown> = {}): void {
  const isIri = /^[a-z][a-z0-9+.-]*:/i.test(name)
  openWorkflowPlan(graphId, isIri ? name : workflowDraftGraph(name), inputs, isIri ? null : name)
}

function openWorkflowPlan(graphId: string, definition: string, inputs: Record<string, unknown>, documentId: string | null = null, focus: WorkflowFocus | null = null): void {
  retireRivals('workflow')
  setInspectorSelection(null)
  currentWorkflowPlan = {
    definition,
    documentId,
    graphId,
    inputs,
    view: { title: definition, definition, status: 'loading', steps: [] },
    plan: null,
    sketch: null,
    problems: [],
    digest: null,
    fingerprints: new Map(),
    changedAt: new Map(),
    selected: null,
    focus,
    agents: [],
    runId: null,
    runStatus: null,
    runRefusal: null,
    stopFailure: null,
    results: null,
    typing: null,
    classes: new Map(),
    findings: [],
    findingsDestination: null,
    publish: { status: 'ready', message: null },
    authoring: [],
    authoringFor: '',
    authoringAt: 0,
    lastRunLooked: false,
    progress: new Map(),
    timer: null,
    inFlight: false,
  }
  const state = currentWorkflowPlan
  state.view = workflowPlanView(state, Date.now())
  // The workflow's details are the right sidebar's: open it on them, unless the person is talking to Sophia there.
  if (currentRightPanel !== 'chat') showWorkflowInspector()
  state.timer = setInterval(() => void pollWorkflowPlan(state), WORKFLOW_PLAN_POLL_MS)
  void pollWorkflowPlan(state)
}

function workflowPlanService(): { origin: string; token: string | undefined; mount: string } {
  return { origin: window.location.origin, token: activeSelfHostSession()?.token, mount: WORKFLOW_CHOREOGRAPH_MOUNT }
}

/** Live reads for the workflow pane: an agent writes the definition and run graphs over MCP, outside every document
 * room, so the source mirror's local copy never sees them. Read them from the cell itself. */
function workflowPlanReader(): { query(graphId: string, sparql: string): Promise<unknown> } | null {
  const caller = store?.contract.rawMcp
  return caller ? { query: (graphId, sparql) => caller.callTool('sparql_query', { graphId, query: sparql }) } : null
}

async function pollWorkflowPlan(state: CurrentWorkflowPlan): Promise<void> {
  // An asleep page (hosted cloud-4 only) polls nothing: the plan pane's 1.5 s read would hold the graph awake.
  if (state.inFlight || currentWorkflowPlan !== state || !store || pageActivity.isAsleep()) return
  state.inFlight = true
  try {
    const reader = workflowPlanReader()
    if (!reader) return
    const loaded = await loadGraphPlanSketch(reader, state.graphId, state.definition)
    const now = Date.now()
    const seen = workflowFingerprints(loaded.sketch)
    if (state.fingerprints.size > 0) {
      for (const [key, fingerprint] of seen) if (state.fingerprints.get(key) !== fingerprint) state.changedAt.set(key, now)
    }
    state.fingerprints = seen
    state.plan = loaded.plan
    state.sketch = loaded.sketch
    state.problems = loaded.problems
    state.digest = loaded.digest
    const workflow = loaded.plan?.workflow ?? loaded.sketch.workflow
    // The authoring trail: when the definition changed, and now and then for a publication.
    const authoringKey = `${loaded.tripleCount}|${loaded.digest ?? loaded.problems.join('|')}`
    if (state.documentId && (authoringKey !== state.authoringFor || now - state.authoringAt > WORKFLOW_AUTHORING_POLL_MS)) {
      state.authoringFor = authoringKey
      state.authoringAt = now
      try {
        state.authoring = await loadGraphPlanAuthoring(reader, state.graphId, `urn:sophia:wf:${state.documentId}:authoring`)
      } catch (error) {
        console.warn('[wf-plan] authoring trail unread', error)
      }
    }
    if (!state.runId && !state.lastRunLooked && workflow) {
      state.lastRunLooked = true
      const last = await latestGraphPlanRun(reader, state.graphId, workflow)
      if (last) {
        state.runId = last.runId
        state.runStatus = last.status
        if (workflowRunsOffered()) try {
          const run = await readGraphPlanRun(workflowPlanService(), last.runId)
          state.progress = run.byLabel
          state.agents = run.agents
        } catch {
          /* the run's own graph still says what it found; only the step tallies are missing */
        }
        await loadWorkflowPlanResults(state)
      }
    }
    if (workflowRunsOffered() && state.runId && (state.runStatus === 'running' || state.runStatus === 'stopping')) {
      const run = await readGraphPlanRun(workflowPlanService(), state.runId)
      state.progress = run.byLabel
      state.agents = run.agents
      if (run.status !== 'running' && run.status !== 'stopping') {
        state.runStatus = run.status
        await loadWorkflowPlanResults(state)
      }
    }
    if (state.results) workflowFindings(state)
    state.view = workflowPlanView(state, now)
  } catch (error) {
    console.error('[wf-plan] poll failed', error)
    state.view = { ...state.view, status: 'error', error: await refusalWords(error, workflowPlanService()) }
  } finally {
    state.inFlight = false
  }
  if (currentWorkflowPlan === state) rerenderCurrentSource()
}

/** What each node said at this read, by node key: a change between reads is an agent at work, and rings the node. */
function workflowFingerprints(sketch: GraphPlanSketch): Map<string, string> {
  const seen = new Map<string, string>()
  for (const s of sketch.steps) {
    seen.set(`step:${s.id}`, JSON.stringify([s.label, s.job, s.mode, s.phase, s.over, s.consumes, s.checks, s.produces, s.reads, s.instructions, s.itemSchema, s.itemClass, s.itemVocab]))
  }
  for (const s of sketch.sources) seen.set(`source:${s.id}`, JSON.stringify([s.label, s.documentId, s.fromBlock, s.toBlock]))
  for (const d of sketch.destinations) seen.set(`destination:${d.id}`, JSON.stringify([d.label, d.kind, d.receives, d.documentId]))
  return seen
}

async function loadWorkflowPlanResults(state: CurrentWorkflowPlan): Promise<void> {
  const workflow = state.plan?.workflow ?? state.sketch?.workflow
  if (!store || !workflow || !state.runId) return
  const reader = workflowPlanReader()
  if (!reader) return
  const runGraph = `${workflow}:run:${state.runId.replace(/[^A-Za-z0-9_-]/g, '_')}`
  state.results = await loadGraphPlanResults(reader, state.graphId, runGraph)
  try {
    state.typing = await loadGraphPlanRunTyping(reader, state.graphId, runGraph)
  } catch (error) {
    console.warn('[wf-plan] the run\'s typing is unread; its items show as JSON', error)
    state.typing = null
  }
  workflowFindings(state)
  requestWorkflowClasses(state)
}

const WF_ITEM_TYPE = `${OBJECT_WF}Item`
const WF_UNFIT_TYPE = `${OBJECT_WF}Unfit`
const workflowClassesPending = new WeakMap<CurrentWorkflowPlan, Set<string>>()

/** The classes a workflow's steps and items name: read each once from the catalogue, then redraw. */
function requestWorkflowClasses(state: CurrentWorkflowPlan): void {
  const reader = typedObjectReader()
  if (!reader) return
  const wanted = new Set<string>()
  for (const step of state.sketch?.steps ?? []) if (step.itemClass) wanted.add(step.itemClass)
  for (const t of state.typing?.triples ?? []) {
    if (t.p === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' && t.o.type === 'uri' && !t.o.value.startsWith(OBJECT_WF)) wanted.add(t.o.value)
  }
  const pending = workflowClassesPending.get(state) ?? new Set<string>()
  workflowClassesPending.set(state, pending)
  for (const classIri of wanted) {
    if (state.classes.has(classIri) || pending.has(classIri)) continue
    pending.add(classIri)
    void reader.classEntry(state.graphId, classIri).then(
      (lookup) => {
        pending.delete(classIri)
        state.classes.set(classIri, lookup)
        if (currentWorkflowPlan !== state) return
        state.view = workflowPlanView(state, Date.now())
        rerenderCurrentSource()
      },
      () => {
        pending.delete(classIri)
        state.classes.set(classIri, { entry: null, catalog: [] })
      },
    )
  }
}

/**
 * A stack's typing (typed objects D8.1): each item as the typed object the run testified it is (its own class, or
 * unfit), and the stack's class (the producing step's `wf:itemClass`, else its items' class) with its columns.
 * Untyped items stay null, and keep their JSON card.
 */
function workflowStackTyping(
  state: CurrentWorkflowPlan,
  stepClass: string | null,
  entries: readonly { readonly value: unknown; readonly iri?: string }[] | null,
  schemaKeys: readonly string[],
): { itemClass?: WorkflowStackClassView; objects?: (ObjectModel | null)[] } {
  const typing = state.typing
  const objects = entries && typing
    ? entries.map((entry): ObjectModel | null => {
        if (!entry.iri) return null
        const types = typesOf(entry.iri, typing.triples)
        const own = types.find((t) => t !== WF_ITEM_TYPE && t !== WF_UNFIT_TYPE)
        if (!own && !types.includes(WF_UNFIT_TYPE)) return null
        const lookup = state.classes.get(own ?? stepClass ?? '')
        return typedObjectModel({ iri: entry.iri, types, triples: typing.triples, contract: lookup?.entry ?? null, catalog: lookup?.catalog ?? [], json: entry.value })
      })
    : null
  const typedObjects = objects?.some(Boolean) ? { objects } : {}
  const classIri = stepClass ?? objects?.find((o) => o && !o.classIri.startsWith(OBJECT_WF))?.classIri ?? null
  if (!classIri) return typedObjects
  const entry = state.classes.get(classIri)?.entry ?? null
  const sample = objects?.find((o): o is ObjectModel => Boolean(o) && o!.classIri === classIri)
  // The class's own order (presentation, then contract) is what a model of it lists; with no catalogue yet, the
  // first typed item's fields, else the step's schema keys.
  const columns = entry
    ? typedObjectModel({ iri: classIri, triples: [], contract: entry }).fields.map((f) => ({ key: f.key, label: f.label }))
    : sample ? sample.fields.map((f) => ({ key: f.key, label: f.label }))
      : schemaKeys.map((key) => ({ key, label: humanizeKey(key) }))
  return { itemClass: { iri: classIri, label: classLabelOf(classIri, entry), plural: classPluralOf(classIri, entry), columns }, ...typedObjects }
}

/**
 * What a person may publish from the last run: the items its margin destination receives (filling in the destination's
 * document for an item that names none), or, for a plan that names no destination, the items of its last collection.
 */
function workflowFindings(state: CurrentWorkflowPlan): void {
  if (!state.results) return
  const margin = (state.sketch?.destinations ?? []).find((d) => d.kind === 'margin' && d.receives)
  const collection = margin?.receives ?? state.plan?.phases.at(-1)?.steps.find((step) => step.produces)?.produces
  const values = state.results.items.filter((item) => item.collection === collection).map((item) => item.value)
  const filled = margin?.documentId
    ? values.map((value) => (value && typeof value === 'object' && !(value as Record<string, unknown>).documentId ? { ...value, documentId: margin.documentId } : value))
    : values
  state.findings = publishableFindings(filled)
  state.findingsDestination = margin?.id ?? null
}

/** An MCP tool result's payload: `structuredContent`, else the JSON of its first text content, else the value itself. */
function toolResultRecord(result: unknown): Record<string, unknown> {
  if (!result || typeof result !== 'object') return {}
  const record = result as { structuredContent?: unknown; content?: unknown }
  if (record.structuredContent && typeof record.structuredContent === 'object') return record.structuredContent as Record<string, unknown>
  if (Array.isArray(record.content)) {
    const text = (record.content[0] as { text?: unknown } | undefined)?.text
    if (typeof text === 'string') {
      try {
        const parsed: unknown = JSON.parse(text)
        if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
      } catch {
        /* not JSON */
      }
    }
  }
  return result as Record<string, unknown>
}

/**
 * Publish: each finding becomes a comment on the document it names, anchored to its exact quote, written as the person
 * who pressed the button. A stable id per run and finding makes it safe to press twice.
 */
async function publishWorkflowFindings(state: CurrentWorkflowPlan, destination: string | null = state.findingsDestination): Promise<void> {
  const caller = store?.contract.rawMcp
  if (!caller || !state.runId || state.findings.length === 0 || state.publish.status === 'publishing') return
  const runId = state.runId
  const author = state.plan?.title ?? 'Workflow'
  const setPublish = (publish: CurrentWorkflowPlan['publish']): void => {
    state.publish = publish
    state.view = workflowPlanView(state, Date.now())
    if (currentWorkflowPlan === state) rerenderCurrentSource()
  }
  setPublish({ status: 'publishing', message: null })
  const documents = [...new Set(state.findings.map((finding) => finding.documentId))]
  const where = documents.length === 1 ? (graphEntry(documents[0]!)?.title ?? documents[0]) : `${documents.length} documents`
  if (state.documentId) {
    // A workflow document publishes through gardend in one go: all of a document's comments in one transaction, and
    // a wf:Publication in the workflow's authoring graph.
    try {
      const result = toolResultRecord(await caller.callTool('workflow_plan_publish', {
        graphId: state.graphId, documentId: state.documentId, runId, ...(destination ? { destination } : {}),
      }))
      const placedCount = typeof result.placed === 'number' ? result.placed : 0
      const notFound = Array.isArray(result.notFound) ? result.notFound : []
      state.authoringAt = 0
      setPublish({
        status: notFound.length ? 'error' : 'done',
        message: `Published ${placedCount} of ${state.findings.length} to the margin of ${where}.${notFound.length ? ` ${notFound.length} quote${notFound.length === 1 ? '' : 's'} not found in the text.` : ''}`,
      })
    } catch (error) {
      setPublish({ status: 'error', message: `Publish failed: ${error instanceof Error ? error.message : String(error)}` })
    }
    return
  }
  let placed = 0
  const missed: string[] = []
  for (const [index, finding] of state.findings.entries()) {
    try {
      await caller.callTool('edit_comment', {
        graphId: state.graphId,
        action: 'set',
        comment_id: findingCommentId(runId, index),
        document_id: finding.documentId,
        ...(finding.blockId ? { blockId: finding.blockId } : {}),
        find: finding.quote,
        quoted_text: finding.quote,
        text: finding.note,
        author,
      })
      placed += 1
    } catch (error) {
      missed.push(`${finding.quote.slice(0, 48)}… (${error instanceof Error ? error.message : String(error)})`)
    }
  }
  setPublish({
    status: missed.length ? 'error' : 'done',
    message: `Published ${placed} of ${state.findings.length} to the margin of ${where}.${missed.length ? ` Not placed: ${missed.slice(0, 3).join('; ')}` : ''}`,
  })
}

/**
 * The run's line. Choreograph calls a run failed when any item failed; a run whose last step still produced its
 * collection finished, with failures worth naming, and reads that way.
 */
function runLine(state: CurrentWorkflowPlan): { id: string; status: string; message?: string | null } {
  const id = state.runId ?? '-'
  const status = state.runStatus ?? 'running'
  if (status === 'running' && state.stopFailure) return { id, status, message: state.stopFailure }
  if (status !== 'failed') return { id, status }
  const failures = [...state.progress.entries()].filter(([, counts]) => counts.failed > 0)
  const lastStep = state.plan?.phases.at(-1)?.steps.find((step) => step.produces)
  const lastDone = lastStep ? (state.progress.get(lastStep.label)?.done ?? 0) : 0
  if (lastDone === 0 || failures.length === 0) return { id, status }
  return {
    id,
    status: 'finished with failures',
    message: failures.map(([label, counts]) => `${counts.failed} of ${counts.started} ${label} failed`).join('; '),
  }
}

/** Who changed a workflow, as the sidebar names them: Sophia when a service acted for the person. */
function workflowActorName(event: GraphPlanAuthoringEvent): string {
  if (event.via) return 'Sophia'
  if (!event.actor || event.actor === 'owner' || event.actor === 'user:default') return msg('You')
  if (event.actor.startsWith('token:')) return msg('An agent')
  if (event.actor.startsWith('service:')) return 'Sophia'
  return event.actor
}

/** The fields of one item, from a JSON Schema: required ones first. */
function schemaFields(schema: Record<string, unknown> | null | undefined): string[] {
  if (!schema) return []
  const properties = schema.properties && typeof schema.properties === 'object' ? Object.keys(schema.properties) : []
  const required = Array.isArray(schema.required) ? schema.required.filter((field): field is string => typeof field === 'string') : []
  return [...new Set([...required, ...properties])]
}

function workflowPlanView(state: CurrentWorkflowPlan, now: number): WorkflowPlanOptions {
  const sketch = state.sketch
  const local = graphPlanLocalId
  const results = state.results
  const itemsOf = (collection: string): unknown[] | null => (results ? results.items.filter((item) => item.collection === collection).map((item) => item.value) : null)
  const changed = (key: string): boolean => now - (state.changedAt.get(key) ?? 0) < WORKFLOW_PLAN_CHANGED_MS
  // Each problem sits on the part it names first (the compiler begins with the part's own name), the rest on the whole.
  const unclaimed = [...state.problems]
  const claim = (id: string): string[] => {
    const mine = unclaimed.filter((problem) => problem.startsWith(`${id} `) || problem.startsWith(`${id}'s `))
    for (const problem of mine) unclaimed.splice(unclaimed.indexOf(problem), 1)
    return mine
  }
  const documentTitle = state.documentId ? (graphEntry(state.documentId)?.title ?? null) : null
  const titleOf = (documentId: string | null): string | null => (documentId ? (graphEntry(documentId)?.title ?? null) : null)
  const phases = (sketch?.phases ?? []).map((phase, index) => ({ iri: phase.iri, title: phase.title, order: index + 1 }))
  const steps = (sketch?.steps ?? []).map((step) => {
    const phase = phases.find((p) => p.iri === step.phase)
    const refused = step.checks && results ? results.refused.filter((r) => r.step === step.iri).length : 0
    return {
      id: step.id,
      label: step.label,
      job: step.job,
      mode: step.mode,
      over: step.over ? local(step.over) : null,
      consumes: step.consumes.map(local),
      checks: step.checks ? local(step.checks) : null,
      produces: step.produces ? local(step.produces) : null,
      reads: step.reads.map(local),
      instructions: step.instructions,
      phase: phase ? { title: phase.title, order: phase.order } : null,
      changed: changed(`step:${step.id}`),
      progress: state.progress.get(step.label) ?? null,
      verdicts: step.checks && results ? { passed: step.produces ? (itemsOf(step.produces)?.length ?? 0) : 0, refused } : null,
      problems: claim(step.id),
    }
  })
  const sources = (sketch?.sources ?? []).map((source) => ({
    id: source.id,
    label: source.label,
    documentId: source.documentId,
    documentTitle: titleOf(source.documentId),
    fromBlock: source.fromBlock,
    toBlock: source.toBlock,
    changed: changed(`source:${source.id}`),
    problems: claim(source.id),
  }))
  const destinations = (sketch?.destinations ?? []).map((destination) => ({
    id: destination.id,
    label: destination.label,
    kind: destination.kind,
    receives: destination.receives ? local(destination.receives) : null,
    documentId: destination.documentId,
    documentTitle: titleOf(destination.documentId),
    changed: changed(`destination:${destination.id}`),
    problems: claim(destination.id),
  }))
  // Every collection the plan names is a stack: what makes it, the shape of one of its items, and what it held.
  const collections = new Set<string>()
  for (const step of sketch?.steps ?? []) for (const c of [step.over, ...step.consumes, step.checks, step.produces]) if (c) collections.add(c)
  for (const destination of sketch?.destinations ?? []) if (destination.receives) collections.add(destination.receives)
  const stacks = [...collections].sort().map((collection) => {
    const producer = sketch?.steps.find((step) => step.produces === collection) ?? null
    // A check passes on the items it checked: they keep the shape their maker gave them.
    const maker = producer?.checks ? sketch?.steps.find((step) => step.produces === producer.checks) ?? producer : producer
    const entries = results ? results.items.filter((item) => item.collection === collection) : null
    return {
      id: local(collection),
      producer: producer ? producer.id : null,
      fields: schemaFields(maker?.itemSchema),
      items: entries ? entries.map((item) => item.value) : null,
      problems: claim(local(collection)),
      ...workflowStackTyping(state, maker?.itemClass ?? null, entries, schemaFields(maker?.itemSchema)),
    }
  })
  const stepIdOf = (stepIri: string): string => sketch?.steps.find((step) => step.iri === stepIri)?.id ?? local(stepIri)
  const beings: Record<string, string> = {}
  for (const [stepIri, agentIri] of state.typing?.castAgents ?? []) beings[stepIdOf(stepIri)] = agentIri
  // The cast (world-UX slice A): one face per being, its sittings keyed by agentId, named by the post that cast it.
  const cast = beingFaces({ posts: [...steps].sort((a, b) => (a.phase?.order ?? 0) - (b.phase?.order ?? 0)), sittings: state.agents, cast: beings })
  for (const face of cast) {
    beingDirectory.set({ iri: face.iri, name: face.name, documentId: state.documentId, stepId: face.stepId })
  }
  const reason = (verdict: unknown): string => {
    if (verdict && typeof verdict === 'object') {
      const v = verdict as Record<string, unknown>
      return [typeof v.reason === 'string' ? v.reason : '', typeof v.nearest === 'string' && v.nearest ? `Nearest: ${v.nearest}` : ''].filter(Boolean).join(' ') || 'No reason given.'
    }
    return verdict === null || verdict === undefined ? 'It gave no answer.' : String(verdict)
  }
  return {
    title: sketch?.title ?? documentTitle ?? state.definition,
    definition: state.definition,
    status: state.plan ? 'ready' : sketch ? 'invalid' : 'loading',
    steps,
    sources,
    stacks,
    destinations,
    phases: phases.map(({ title, order }) => ({ title, order })),
    problems: unclaimed,
    problemCount: state.problems.length,
    digest: state.digest,
    updatedAt: new Date(now).toLocaleTimeString(localeSource.get()),
    run: state.runRefusal ? { id: '-', status: 'refused', message: state.runRefusal } : state.runId ? runLine(state) : null,
    refused: (results?.refused ?? []).map((r) => ({ step: local(r.step), item: r.item, why: reason(r.verdict) })),
    publish: results ? { count: state.findings.length, destination: state.findingsDestination, ...workflowPublishState(state) } : null,
    authoring: state.authoring.map((event) => ({
      kind: event.kind,
      at: event.at,
      actor: workflowActorName(event),
      rationale: event.rationale,
      placed: event.placed,
      notFound: event.notFound,
      runId: event.runId,
    })),
    documentTitles: workflowDocumentTitles(sources, destinations, results),
    selected: state.selected,
    onSelect: (key) => selectWorkflowNode(state, key),
    focus: state.focus,
    onFocus: (focus) => focusWorkflowNode(state, focus),
    agents: state.agents,
    runsOffered: workflowRunsOffered(),
    onRun: () => void runWorkflowPlan(state),
    onStop: () => void stopWorkflowRun(state),
    onPublish: (destination) => void publishWorkflowFindings(state, destination),
    onOpenDocument: (target) => {
      void shellServices.navigation.open({
        target: { kind: 'document', graphId: state.graphId, documentId: target.documentId },
        ...(target.blockId ? { at: { blockId: target.blockId } } : {}),
      })
    },
    graphId: state.graphId,
    unfitSittings: (state.typing?.unfitSittings ?? []).map((u) => ({ step: stepIdOf(u.step), sitting: u.sitting, violations: u.violations })),
    beings,
    cast,
    onOpenObject: (target) => void shellServices.navigation.open({
      target: { kind: 'graph', graphId: target.graphId ?? state.graphId, subjectIri: target.iri },
      back: workflowBack(state),
    }),
    onEmbedObject: (target) => void embedObjectInDocument({ ...target, graphId: target.graphId ?? state.graphId }),
  }
}

/** How publishing stands: as this page last did it, else as the authoring trail remembers this run being published. */
function workflowPublishState(state: CurrentWorkflowPlan): CurrentWorkflowPlan['publish'] {
  if (state.publish.status !== 'ready' || !state.runId) return state.publish
  const published = state.authoring.find((event) => event.kind === 'publish' && event.runId === state.runId)
  if (!published) return state.publish
  const at = published.at ? new Date(published.at) : null
  return {
    status: 'done',
    message: `Published ${published.placed ?? 0} to the margin${at && !Number.isNaN(at.getTime()) ? ` on ${at.toLocaleString(localeSource.get(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}${published.notFound ? `; ${published.notFound} quote${published.notFound === 1 ? '' : 's'} not found in the text` : ''}.`,
  }
}

/** The titles of the documents a workflow names (its sources, its destinations, the items its run found), by id. */
function workflowDocumentTitles(
  sources: readonly { readonly documentId: string | null }[],
  destinations: readonly { readonly documentId: string | null }[],
  results: GraphPlanResults | null,
): Record<string, string> {
  const ids = new Set<string>()
  for (const part of [...sources, ...destinations]) if (part.documentId) ids.add(part.documentId)
  for (const item of results?.items ?? []) {
    const documentId = item.value && typeof item.value === 'object' ? (item.value as Record<string, unknown>).documentId : null
    if (typeof documentId === 'string') ids.add(documentId)
  }
  const titles: Record<string, string> = {}
  for (const id of ids) {
    const label = graphEntry(id)?.title
    if (label) titles[id] = label
  }
  return titles
}

/** The canvas selected a node (or the whole): the inspector in the right sidebar explains it. */
function selectWorkflowNode(state: CurrentWorkflowPlan, key: string | null): void {
  if (currentWorkflowPlan !== state) return
  state.selected = key
  // Selecting another part from a full view opens that part's inspector; the full view stays where it is.
  showWorkflowInspector()
  state.view = workflowPlanView(state, Date.now())
  rerenderCurrentSource()
}

/**
 * A part opened full size (or, with null, the canvas again). The main pane now says everything about that part, so the
 * right sidebar steps back to the workflow as a whole, whose order of work opens the other parts; back on the canvas,
 * the part stays selected.
 */
function focusWorkflowNode(state: CurrentWorkflowPlan, focus: WorkflowFocus | null): void {
  if (currentWorkflowPlan !== state) return
  const from = state.focus
  state.focus = focus
  state.selected = focus ? null : (from?.key ?? state.selected)
  state.view = workflowPlanView(state, Date.now())
  rerenderCurrentSource()
}

async function runWorkflowPlan(state: CurrentWorkflowPlan): Promise<void> {
  const session = activeSelfHostSession()
  if (!state.plan || !state.digest || !session) {
    state.runRefusal = session ? msg('The plan cannot run as it stands.')
      : deploymentConfig.mode === 'hosted' ? msg('Workflows run on your own Sophia, not on the hosted service yet.')
        : msg('Runs need a self-hosted Sophia.')
    state.view = workflowPlanView(state, Date.now())
    rerenderCurrentSource()
    return
  }
  try {
    const runId = await startGraphPlanRun(workflowPlanService(), {
      graphId: state.graphId,
      graphOwner: selfHostGraphOwner(session),
      definition: state.definition,
      digest: state.digest,
      inputs: state.inputs,
    })
    state.runId = runId
    state.runStatus = 'running'
    state.runRefusal = null
    state.stopFailure = null
    state.progress = new Map()
    state.results = null
    state.typing = null
    state.agents = []
    state.findings = []
    state.publish = { status: 'ready', message: null }
    state.view = workflowPlanView(state, Date.now())
  } catch (error) {
    state.runRefusal = await refusalWords(error, workflowPlanService(), 'start')
    state.view = workflowPlanView(state, Date.now())
  }
  rerenderCurrentSource()
}

/** Stop the run in progress. Until Choreograph says `stopped`, the pane says Stopping and the poll keeps reading. */
async function stopWorkflowRun(state: CurrentWorkflowPlan): Promise<void> {
  if (!state.runId || state.runStatus !== 'running') return
  const runId = state.runId
  state.runStatus = 'stopping'
  state.view = workflowPlanView(state, Date.now())
  rerenderCurrentSource()
  try {
    const status = await stopGraphPlanRun(workflowPlanService(), runId)
    if (state.runId !== runId) return
    state.runStatus = status
    state.stopFailure = null
    if (status !== 'stopping' && status !== 'running') await loadWorkflowPlanResults(state)
  } catch (error) {
    if (state.runId !== runId) return
    state.runStatus = 'running'
    state.stopFailure = await refusalWords(error, workflowPlanService())
  }
  state.view = workflowPlanView(state, Date.now())
  rerenderCurrentSource()
}

// ── Typed objects (2026-10-20, plans/2026-10-20-typed-objects D6-D8) ───────────────────────────────────────────────
// One reader for every host (the object page, the injerto in a document, the workflow, object.card leaves): the cell's
// sparql_query and emporium_vocab, cached per graph. One page for any typed object (?object=<iri>), with a way back.
// Every gesture on an object's face is one `sh-object-view-intent`, handled here.

let typedObjectReaderFor: { readonly caller: unknown; readonly reader: TypedObjectReader } | null = null

function typedObjectReader(): TypedObjectReader | null {
  const caller = store?.contract.rawMcp
  if (!caller) return null
  if (typedObjectReaderFor?.caller !== caller) {
    const reader = makeTypedObjectReader({ callTool: (name, args) => caller.callTool(name, args) })
    // Every object read also learns who made it (D9): its face names the being by the post that cast it.
    typedObjectReaderFor = {
      caller,
      reader: {
        ...reader,
        async read(graphId, iri) {
          const read = await reader.read(graphId, iri)
          for (const triple of read?.triples ?? []) {
            if (triple.s === iri && triple.p === `${OBJECT_WF}producedBy` && triple.o.type === 'uri') void learnBeing(graphId, triple.o.value)
          }
          return read
        },
      },
    }
  }
  return typedObjectReaderFor.reader
}

// ── Backlinks (whiteboard semantics S1): who links to a document, a board or an object, over `get_backlinks` ──────
let backlinksReaderFor: { readonly caller: unknown; readonly reader: BacklinksReader } | null = null

function backlinksReader(): BacklinksReader | null {
  const caller = store?.contract.rawMcp
  if (!caller) return null
  if (backlinksReaderFor?.caller !== caller) {
    backlinksReaderFor = { caller, reader: makeBacklinksReader({ callTool: (name, args) => caller.callTool(name, args) }) }
  }
  return backlinksReaderFor.reader
}

/** Read who links to the surface document (lazily, cached by the reader) and show it in the inspector. */
async function refreshBacklinks(graphId: string, documentId: string): Promise<void> {
  const reader = backlinksReader()
  if (!reader) {
    currentBacklinks = null
    return
  }
  const requestId = ++latestBacklinksRequest
  try {
    const rows = await reader.read({ graphId, documentId })
    if (requestId !== latestBacklinksRequest || graphId !== currentGraphId || documentId !== activeSurfaceDocumentId()) return
    const same = currentBacklinks?.graphId === graphId && currentBacklinks.documentId === documentId &&
      JSON.stringify(currentBacklinks.rows) === JSON.stringify(rows)
    currentBacklinks = { graphId, documentId, rows }
    if (!same) rerenderCurrentSource()
  } catch (error) {
    if (requestId !== latestBacklinksRequest) return
    currentBacklinks = null
    console.warn('[backlinks] who links here is unread', error)
  }
}

// ── The cast (world-UX slice A, 2026-10-21): who a being is, and the door to its page in its workflow ──────────────────────────
const beingLookups = new Map<string, Promise<BeingRef | null>>()

/** Learn a being's name and door from the graph's runs (once per being; a miss is tried again after half a minute). */
function learnBeing(graphId: string, agentIri: string): Promise<BeingRef | null> {
  const known = beingDirectory.get(agentIri)
  if (known) return Promise.resolve(known)
  const key = `${graphId}\u0000${agentIri}`
  const pending = beingLookups.get(key)
  if (pending) return pending
  const caller = store?.contract.rawMcp
  if (!caller) return Promise.resolve(null)
  const lookup = readBeingRef((g, query) => caller.callTool('sparql_query', { graphId: g, query }), graphId, agentIri)
    .then((ref) => {
      if (ref) beingDirectory.set(ref)
      else setTimeout(() => beingLookups.delete(key), 30_000)
      return ref
    })
    .catch(() => {
      setTimeout(() => beingLookups.delete(key), 30_000)
      return null
    })
  beingLookups.set(key, lookup)
  return lookup
}

/** Open a being's page: its post in its workflow, full size, with its sittings. */
async function openBeingPage(graphId: string, agentIri: string): Promise<void> {
  const ref = await learnBeing(graphId, agentIri)
  if (!ref?.documentId || !ref.stepId) {
    report({ what: "Couldn't open that page.", work: NOTHING_CHANGED, next: "Open the workflow it belongs to from the sidebar.", error: 'this being has no post in a workflow this workspace knows' })
    return
  }
  leaveObjectPage()
  openWorkflowDocument(ref.documentId, {}, { key: `step:${ref.stepId}` })
}

type CurrentObjectPage = {
  readonly graphId: string
  readonly iri: string
  status: 'loading' | 'ready' | 'absent' | 'error'
  model: ObjectModel | null
  usedIn: readonly ObjectUsage[] | null
  error: string | null
  readonly back: { readonly label: string; readonly onBack: () => void } | null
}
let currentObjectPage: CurrentObjectPage | null = null

function objectPageFromUrl(): string | null {
  try {
    return new URL(window.location.href).searchParams.get('object')?.trim() || null
  } catch {
    return null
  }
}

/** The way back to a workflow from one of its items, opened as an object. */
function workflowBack(state: CurrentWorkflowPlan): { label: string; onBack: () => void } {
  return { label: state.view.title, onBack: () => closeObjectPage() }
}

/** Where the person is now, as the way back from an object opened from here. */
function currentPlaceBack(): { label: string; onBack: () => void } | null {
  if (currentObjectPage) {
    const from = currentObjectPage
    return {
      label: from.model?.title ?? 'the object',
      onBack: () => void shellServices.navigation.open({ target: { kind: 'graph', graphId: from.graphId, subjectIri: from.iri }, back: from.back }),
    }
  }
  if (openDocId) {
    const documentId = openDocId
    const graphId = currentGraphId
    return {
      label: graphEntry(documentId)?.title ?? 'the document',
      onBack: () => void shellServices.navigation.open({ target: { kind: 'document', graphId, documentId } }),
    }
  }
  const board = openBoardForPanels()
  if (board) {
    // The board waits beneath the object page (its room stays leased): back is just leaving the page.
    const { graphId, documentId } = board
    return {
      label: graphEntry(documentId)?.title ?? 'the board',
      onBack: () => {
        if (currentWhiteboard?.documentId === documentId && currentWhiteboard.graphId === graphId) closeObjectPage()
        else void shellServices.navigation.open({ target: { kind: 'document', graphId, documentId } })
      },
    }
  }
  if (currentWorkflowPlan) return workflowBack(currentWorkflowPlan)
  return null
}

/** Open one typed object full size in the main pane. */
function openObjectPage(graphId: string, iri: string, back: CurrentObjectPage['back']): void {
  // An open board stays open beneath the object page: the page takes the center, and back returns to the board.
  retireRivals('object')
  const page: CurrentObjectPage = { graphId, iri, status: 'loading', model: null, usedIn: null, error: null, back }
  currentObjectPage = page
  rerenderCurrentSource()
  void loadObjectPage(page)
}

/** Leave the object page without going anywhere in particular (another route takes the center). */
function leaveObjectPage(): void {
  if (!currentObjectPage) return
  currentObjectPage = null
}

function closeObjectPage(): void {
  leaveObjectPage()
  rerenderCurrentSource()
}

async function loadObjectPage(page: CurrentObjectPage): Promise<void> {
  const reader = typedObjectReader()
  if (!reader) {
    page.status = 'error'
    page.error = 'objects are read from a live cell, and this session has none'
    if (currentObjectPage === page) rerenderCurrentSource()
    return
  }
  try {
    const read = await reader.read(page.graphId, page.iri)
    page.model = read ? objectModelOfRead(read) : null
    page.status = read ? 'ready' : 'absent'
  } catch (error) {
    page.status = 'error'
    page.error = error instanceof Error ? error.message : String(error)
  }
  if (currentObjectPage !== page) return
  rerenderCurrentSource()
  if (page.status !== 'ready') return
  try {
    const documents = await reader.usedIn(page.graphId, page.iri)
    // Boards that link to the object, hold it as a card or draw an arrow to it; unread, they are simply absent.
    const boards = await backlinksReader()?.read({ graphId: page.graphId, iri: page.iri }).catch((): readonly WbBacklink[] => []) ?? []
    page.usedIn = usedInWithBoards(documents, boards, id => graphEntry(id)?.title)
      .map((usage) => ({ ...usage, title: usage.title ?? graphEntry(usage.documentId)?.title ?? null }))
  } catch (error) {
    console.warn('[object] where it is used is unread', error)
    page.usedIn = []
  }
  if (currentObjectPage === page) rerenderCurrentSource()
}

function objectPageView(page: CurrentObjectPage): ObjectPageOptions {
  const titles: Record<string, string> = {}
  for (const documentId of [page.model?.roles.document?.documentId, ...(page.usedIn ?? []).map((u) => u.documentId)]) {
    const label = documentId ? graphEntry(documentId)?.title : null
    if (documentId && label) titles[documentId] = label
  }
  return {
    graphId: page.graphId,
    iri: page.iri,
    status: page.status,
    model: page.model,
    error: page.error,
    usedIn: page.usedIn,
    documentTitles: titles,
    back: page.back,
  }
}

/** The documents of this workspace, with the folders they sit in, to choose one to embed an object in. */
function documentChoices(): ChoiceItem[] {
  const documents = documentSwitcherDocumentsFromEntries(graphIndex().entries(), currentGraphId)
    .map(({ id, label, path }): ChoiceItem => ({ id, label, ...(path ? { sub: path } : {}) }))
  return [...documents, ...parkedRows().map(node => ({ id: node.id, label: node.label }))]
}

/** The sidebar's parked copies of documents. They are not in the graph, so not in its index. */
function parkedRows(): readonly SidebarNode[] {
  return currentSidebarSections.find(section => section.id === 'parked')?.nodes ?? []
}

/** "Embed in a document…": choose a document, and append an objectEmbed block holding a reference to the object. */
async function embedObjectInDocument(target: { readonly iri: string; readonly graphId?: string | null; readonly label: string; readonly classLabel: string }): Promise<void> {
  const caller = store?.contract.rawMcp
  if (!caller) {
    report({ what: "Couldn't embed that.", work: NOTHING_CHANGED, next: "Wait for the workspace to connect, then try again.", error: 'embedding needs a live cell' })
    return
  }
  const graphId = target.graphId ?? currentGraphId
  const documentId = await chooseFrom(document, {
    heading: `Embed “${target.label}” in a document`,
    get placeholder() { return msg('Find a document') },
    get emptyText() { return msg('This workspace has no documents yet.') },
    items: documentChoices(),
  })
  if (!documentId) return
  const title = graphEntry(documentId)?.title ?? documentId
  try {
    await caller.callTool('insert_blocks', {
      graphId,
      documentId,
      tiptapJson: { type: 'doc', content: [{ type: 'objectEmbed', attrs: { iri: target.iri, graphId, slot: 'card', label: target.label, classLabel: target.classLabel } }] },
    })
    typedObjectReader()?.forget(graphId)
    ok(`embedded ${target.classLabel.toLowerCase()} "${target.label}" in ${title}`)
    if (currentObjectPage?.iri === target.iri) void loadObjectPage(currentObjectPage)
  } catch (error) {
    report({ what: `Couldn't confirm that it was embedded in ${title}.`, work: 'not-known', next: "Open the document and look before you try again.", error: error, log: `could not embed it in ${title}` })
  }
}

/** `/object`: choose one of this graph's typed objects, by class or title, to embed where the command was typed. */
async function pickTypedObject(graphId: string): Promise<{ iri: string; graphId: string; slot: 'card'; label: string; classLabel: string } | null> {
  const reader = typedObjectReader()
  if (!reader) return null
  const hits = reader.search(graphId)
  const iri = await chooseFrom(document, {
    get heading() { return msg('Embed an object') },
    get placeholder() { return msg('Find by class or title') },
    get emptyText() { return msg('This graph holds no typed objects yet.') },
    // The same report can be testified twice (a candidate and its verified copy): the run and the item tell them apart.
    items: hits.then((list) => list.map((hit) => {
      const run = runOfIri(hit.iri)
      const tail = hit.iri.slice(hit.iri.lastIndexOf('#') + 1)
      return { id: hit.iri, label: hit.title, tag: hit.classLabel, sub: run ? `run ${run.id} · ${tail}` : tail }
    })),
  })
  const hit = iri ? (await hits).find((h) => h.iri === iri) : undefined
  return hit ? { iri: hit.iri, graphId, slot: 'card', label: hit.title, classLabel: hit.classLabel } : null
}

/** Every gesture on a typed object's face that no nearer host took: open it, open its document, embed it. */
function onObjectViewIntent(event: Event): void {
  const intent = (event as CustomEvent<{ intent?: ObjectViewIntent }>).detail?.intent
  if (!intent) return
  if (intent.kind === 'open-object') {
    void shellServices.navigation.open({
      target: { kind: 'graph', graphId: intent.graphId ?? currentGraphId, subjectIri: intent.iri },
      back: currentPlaceBack(),
    })
  } else if (intent.kind === 'open-document') {
    leaveObjectPage()
    void shellServices.navigation.open({
      target: { kind: 'document', graphId: intent.graphId ?? currentGraphId, documentId: intent.documentId },
      ...(intent.blockId ? { at: { blockId: intent.blockId } } : {}),
    })
  } else if (intent.kind === 'open-being') {
    void openBeingPage(intent.graphId ?? currentGraphId, intent.iri)
  } else if (intent.kind === 'embed') {
    void embedObjectInDocument(intent)
  } else if (intent.kind === 'open-run') {
    // The run an item came from is its workflow's: back to it when it is open beneath.
    if (currentWorkflowPlan) closeObjectPage()
  }
}
document.addEventListener(OBJECT_VIEW_INTENT_EVENT, onObjectViewIntent)

type CurrentZoteroSourceSurface = {
  readonly graphId: string
  readonly artifactId: string
  readonly zoteroKey: string
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly item: ZoteroSourceItem | null
  readonly annotations: readonly ZoteroSourceAnnotation[]
  readonly incomingWires: readonly ZoteroSourceIncomingWire[]
  readonly promotedAnnotationKeys: ReadonlySet<string>
  readonly connection?: ZoteroConnection | null
  /** What the notice's button says is being done. */
  readonly busy?: boolean
  readonly error?: string | null
}
let currentZoteroSourceSurface: CurrentZoteroSourceSurface | null = null
let latestZoteroSourceRequest = 0

type PendingZoteroPromotion = {
  readonly annotationKey: string
  readonly sourceGraphId: string
  readonly targetDocumentId: string
  readonly text: string
  readonly comment: string | null
  readonly artifactId: string
  readonly zoteroKey: string
  readonly citation: string
}
const pendingZoteroPromotionsByDoc = new Map<string, PendingZoteroPromotion[]>()
let pendingZoteroPromotionDrainToken = 0

type CurrentArtifactSurface = {
  readonly graphId: string
  readonly artifactId: string
  readonly title: string
  readonly mimeType: string | null
  readonly fileType: string | null
  readonly artifactStatus: string | null
  readonly ingestedDocumentId: string | null
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly previewUrl: string | null
  readonly previewHtml?: string | null
  readonly previewIdentity?: string | null
  readonly error?: string
  readonly editorOpen: boolean
  readonly editorPrompt: string
  readonly editorGenerationTarget: 'version' | 'artifact'
  readonly editorGenerating: boolean
  readonly editorGenerationError?: string | null
  readonly historyOpen: boolean
  readonly historyStatus: ArtifactHistoryStatus
  readonly historyError?: string | null
  readonly historyRevisions: readonly ArtifactHistoryRevision[]
  readonly historyRestoringRevisionId: string | null
}
let currentArtifactSurface: CurrentArtifactSurface | null = null
let latestArtifactPreviewRequest = 0
let latestArtifactHistoryRequest = 0
let currentArtifactPreviewObjectUrl: string | null = null
let currentArtifactHtmlPreview: ArtifactLivePreview | null = null
let currentArtifactHistoryObjectUrls = new Map<string, string>()
const artifactImageGenerator = new OpenRouterImageGenerationService({
  keys: new TauriImageProviderKeySource(),
})
let artifactImageGenerationAbort: AbortController | null = null
let currentExcalidrawRuntime: ExcalidrawRuntimeHandle | null = null
let currentExcalidrawHost: MnExcalidrawCanvas | null = null
let currentExcalidrawKey = ''
let latestExcalidrawMountRequest = 0

function destroyExcalidrawRuntime(): void {
  currentExcalidrawRuntime?.destroy()
  currentExcalidrawRuntime = null
  currentExcalidrawHost = null
  currentExcalidrawKey = ''
}

function teardownExcalidrawRuntime(): void {
  latestExcalidrawMountRequest += 1
  destroyExcalidrawRuntime()
}

function excalidrawWorkspaceNodes(): readonly ExcalidrawWorkspaceNode[] {
  const graphId = currentGraphId
  const nodes = graphIndex().entries().flatMap((entry): ExcalidrawWorkspaceNode[] => entry.kind === 'folder' ? [] : [{
    kind: entry.kind,
    id: entry.id,
    title: entry.title,
    graphId,
    mimeType: entry.kind === 'artifact' ? entry.mimeType : undefined,
    wireDocumentId: entry.kind === 'artifact' ? null : entry.id,
  }])
  return [...nodes, ...parkedRows().map((node): ExcalidrawWorkspaceNode => (
    { kind: 'document', id: node.id, title: node.label, graphId, mimeType: undefined, wireDocumentId: node.id }
  ))]
}

if (import.meta.env.DEV) {
  Object.defineProperty(window, '__shrubberySurfaceTestimony', {
    configurable: true,
    value: (nodeId: string) => ({
      label: graphEntry(nodeId)?.title ?? '',
      status: currentSidebarStatus,
      error: currentSidebarError,
    }),
  })
}

/**
 * Hosted: a link into another graph id. This page holds one owner's graphs (see currentGraphOwner); a graph that
 * is listed only under another owner (the account's own first) opens as a page of its own. True when it did.
 */
function openGraphOfAnotherOwner(graphId: string): boolean {
  if (deploymentConfig.mode !== 'hosted' || graphId === currentGraphId) return false
  const rows = hostedGraphs.filter(graph => graph.graphId === graphId)
  if (rows.length === 0 || rows.some(graph => hostedGraphRef(graph).owner === currentGraphOwner)) return false
  const target = rows.find(graph => hostedGraphRef(graph).owner === null) ?? (rows.length === 1 ? rows[0] : undefined)
  if (!target) return false
  const ref = hostedGraphRef(target)
  navigateToGardenGraph(ref.graphId, false, ref.owner)
  return true
}

async function openExcalidrawLinkedNode(target: SceneLinkTarget): Promise<void> {
  if (target.kind === 'document') {
    const outcome = await shellServices.navigation.open({ target: { kind: 'document', graphId: target.graphId, documentId: target.id } })
    // navigation.open never rejects, and the board says "Linked node opened" unless this does: an opener that threw
    // must still fail here. (A refusal the opener reported itself resolves, as it did before.)
    if (outcome.status === 'refused' && outcome.reason === 'invalid') throw new Error('The linked document did not open.')
    return
  }
  if (target.graphId !== currentGraphId) {
    if (openGraphOfAnotherOwner(target.graphId)) return
    sourceSelect.value = 'CELL_LIVE'
    cellGraphId.value = target.graphId
    // Same rule as openDocumentFromShell: only a null store is a genuine mode
    // entry (e.g. arriving from a non-cell source); an already-active session
    // switching to a different graph must not re-show the strip.
    if (!store) cellControls.hidden = false
    startCellMode()
  }
  const entry = graphEntry(target.id)
  const node: SidebarNode = entry ? sidebarNodeOfEntry(entry) : {
    id: target.id,
    label: target.id,
    kind: 'artifact',
    section: 'artifacts',
  }
  void shellServices.navigation.open({
    target: { kind: 'artifact', graphId: target.graphId, artifactId: target.id },
    view: { faceId: NAVIGATION_FACE.artifact, params: { node } },
  })
}

async function syncCurrentExcalidrawRuntime(): Promise<void> {
  const requestId = ++latestExcalidrawMountRequest
  const surface = currentArtifactSurface
  const activeStore = store
  if (
    !surface
    || artifactSurfaceKind(surface) !== 'scene'
    || !activeStore
    || sourceSelect.value !== 'CELL_LIVE'
  ) {
    if (requestId === latestExcalidrawMountRequest) destroyExcalidrawRuntime()
    return
  }

  const artifactView = hostEl.querySelector('mn-artifact-view') as (HTMLElement & { updateComplete?: Promise<unknown> }) | null
  await artifactView?.updateComplete
  if (requestId !== latestExcalidrawMountRequest || currentArtifactSurface !== surface || store !== activeStore) return
  const canvas = artifactView?.shadowRoot?.querySelector('mn-excalidraw-canvas') as MnExcalidrawCanvas | null
  if (!canvas) return

  const key = `${surface.graphId}/${surface.artifactId}`
  const workspaceNodes = excalidrawWorkspaceNodes()
  canvas.predicateOptions = EXCALIDRAW_PREDICATE_OPTIONS
  canvas.linkCandidates = excalidrawLinkCandidates(workspaceNodes, surface.graphId)
  if (
    currentExcalidrawRuntime
    && !currentExcalidrawRuntime.destroyed
    && currentExcalidrawKey === key
    && currentExcalidrawHost === canvas
  ) {
    return
  }

  destroyExcalidrawRuntime()
  if (requestId !== latestExcalidrawMountRequest || currentArtifactSurface !== surface) return
  currentExcalidrawKey = key
  currentExcalidrawHost = canvas
  currentExcalidrawRuntime = mountExcalidrawRuntime(canvas, makeOrganismExcalidrawOptions({
    contract: activeStore.contract,
    scope: { graphId: surface.graphId, artifactId: surface.artifactId },
    getWorkspaceNodes: excalidrawWorkspaceNodes,
    onOpenNode: openExcalidrawLinkedNode,
    onWorkspaceChanged: async () => { await refreshSidebarSections() },
    onArtifactSaved: async () => { await refreshSidebarSections() },
    onWiresChanged: refreshWireBundle,
  }))
  void currentExcalidrawRuntime.ready.catch((error) => {
    if (currentExcalidrawHost === canvas) {
      report({ what: "The whiteboard didn't load.", work: 'not-known', next: "Close the whiteboard and open it again before you draw.", error: error, log: 'Excalidraw scene failed' })
    }
  })
}

function isPanelId(value: unknown): value is PanelId {
  return typeof value === 'string' && VALID_RIGHT_PANEL_IDS.has(value as PanelId) && !(value === 'chat' && chatHidden())
}

function isLeftPanelMode(value: unknown): value is LeftPanelMode {
  return value === 'files' || value === 'graph' || value === 'outline'
}

function normalizeRightPanels(values: readonly unknown[]): PanelId[] {
  const seen = new Set<PanelId>()
  const next: PanelId[] = []
  for (const value of values) {
    if (!isPanelId(value) || seen.has(value)) continue
    seen.add(value)
    next.push(value)
  }
  return next
}

/** Whether this navigation named the right panel itself, rather than defaulting. */
function rightPanelRequestedInUrl(): boolean {
  try {
    const raw = new URLSearchParams(window.location.search).get('r')
    return raw !== null && raw.trim().length > 0
  } catch {
    return false
  }
}

function readRightPanelFromUrl(): RightPanelMode {
  try {
    const raw = new URLSearchParams(window.location.search).get('r')
    if (raw === null || !raw.trim()) return defaultRightPanel()
    if (raw.trim().toLowerCase() === 'none') return 'none'
    const parsed = raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    const valid = normalizeRightPanels(parsed)
    return valid.length > 0 ? rightPanelModeFromPanels(valid) : defaultRightPanel()
  } catch {
    return defaultRightPanel()
  }
}

/** Absence means the default panel; a closed one needs its own value, so that reload and Back do not open it. */
function writeRightPanelToUrl(panel: RightPanelMode): void {
  shellAddress.set('r', panel)
}

function describeRightPanel(): string {
  return currentRightPanel === 'none' ? '(collapsed)' : currentRightPanel
}

function updatePanelLayout(patch: Partial<OrganismPanelLayoutState>): void {
  currentPanelLayout = { ...currentPanelLayout, ...patch }
  writePanelLayoutState(panelLayoutStorage, currentPanelLayout, panelLayoutStorageKey(currentApp))
}

/**
 * Switches the active app AND reloads panel layout from THAT app's own
 * storage key. Without this, `currentPanelLayout` stayed whatever the
 * previously active app had loaded (usually Garden's), so opening another app
 * rendered its split at Garden's saved/default pixel widths
 * instead of that app's own `sizeFraction` proportions.
 */
function switchCurrentApp(nextApp: AppId | undefined): void {
  currentApp = nextApp
  currentPanelLayout = readPanelLayoutState(
    panelLayoutStorage,
    panelLayoutStorageKey(nextApp),
    defaultPanelLayoutForApp(nextApp),
  )
}

function handlePanelReposition(detail: WorkspacePanelRepositionDetail): void {
  if (detail.role === 'left') {
    // Expanded mode is the discrete 70% view; dragging through it must not
    // replace the remembered normal pixel width restored on exit.
    if (!currentPanelLayout.leftExpanded) updatePanelLayout({ leftPanelWidth: detail.width })
    return
  }
  updatePanelLayout({ rightPanelWidth: detail.width })
}

function handleLeftExpandedChange(expanded: boolean): void {
  if (expanded) exitZenMode()
  if (expanded === currentPanelLayout.leftExpanded) return
  if (expanded) {
    preExpandRightPanel = currentRightPanel === 'none' ? defaultRightPanel() : currentRightPanel
    currentRightPanel = 'none'
  } else {
    currentRightPanel = preExpandRightPanel
  }
  writeRightPanelToUrl(currentRightPanel)
  updatePanelLayout({
    leftCollapsed: false,
    leftExpanded: expanded,
    rightCollapsed: expanded ? true : currentRightPanel === 'none',
  })
  rerenderCurrentSource()
}

function handleLeftCollapsedChange(collapsed: boolean): void {
  if (!collapsed) exitZenMode()
  if (collapsed === currentPanelLayout.leftCollapsed) return
  if (collapsed && currentPanelLayout.leftExpanded) {
    currentRightPanel = preExpandRightPanel
    writeRightPanelToUrl(currentRightPanel)
  }
  updatePanelLayout({
    leftCollapsed: collapsed,
    leftExpanded: collapsed ? false : currentPanelLayout.leftExpanded,
    rightCollapsed: currentRightPanel === 'none',
  })
  rerenderCurrentSource()
}

function handleRightCollapsedChange(collapsed: boolean): void {
  if (!collapsed) exitZenMode()
  if (collapsed === (currentRightPanel === 'none')) return
  if (collapsed) {
    currentRightPanel = 'none'
  } else {
    // Match the legacy right-edge rail: reopening the collapsed right pane
    // always returns to Sophia, while left expansion separately restores its
    // remembered pre-expansion mode.
    currentRightPanel = defaultRightPanel()
  }
  writeRightPanelToUrl(currentRightPanel)
  updatePanelLayout({
    leftExpanded: collapsed ? currentPanelLayout.leftExpanded : false,
    rightCollapsed: collapsed,
  })
  rerenderCurrentSource()
}

function transitionRightPanel(panel: RightPanelMode, reflectUrl = true): void {
  if (panel !== 'none') exitZenMode()
  currentRightPanel = panel
  if (panel !== 'none') {
    preExpandRightPanel = panel
  }
  if (reflectUrl) writeRightPanelToUrl(currentRightPanel)
  updatePanelLayout({
    leftExpanded: currentRightPanel !== 'none' ? false : currentPanelLayout.leftExpanded,
    rightCollapsed: currentRightPanel === 'none',
  })
}

function setRightPanel(panel: RightPanelMode, origin: string): void {
  if (panel === 'chat' && chatHidden()) return
  // The graph is one persistent Class-C surface. Moving it into the right rail
  // first returns the left rail to Files so we never stamp two graph anchors or
  // destroy/recreate the WebGL owner.
  if (panel === 'graph' && currentLeftPanelMode === 'graph') {
    currentLeftPanelMode = 'files'
  }
  transitionRightPanel(panel)
  rerenderCurrentSource()
  ok(`${origin} → rightPanel=${describeRightPanel()}`)
}

/** What is held of the open document's comments: the count, the marks, the inspector and the Reader. */
let openComments: { readonly comments: DocumentComments; release(): void } | null = null

function currentDocumentComments(): readonly WorkspaceComment[] {
  if (!openComments) return []
  const { graphId, documentId, list } = openComments.comments
  return placeComments(graphId, documentId, list)
}

function placeComments(graphId: string, documentId: string, comments: readonly WorkspaceComment[]): readonly WorkspaceComment[] {
  const places = readerPlaces.get(`${graphId}:${documentId}`)
  if (!places && !comments.some(comment => comment.anchor?.page)) return comments
  // Where each sits in the original (as the Reader placed it, else as it was made), in the original's reading order.
  return comments.map(comment => {
    const place = places?.get(comment.id)
    const location = place?.location ?? (comment.anchor?.page ? `p. ${comment.anchor.page}` : null)
    return location || place ? { ...comment, location, order: place?.order ?? null } : comment
  })
}

/** Where the Reader placed each annotation of an original ("p. 12", a chapter), by `graph:document`. */
const readerPlaces = new Map<string, Map<string, { readonly location: string | null; readonly order: number }>>()

/** The view of an imported document that is not showing, for a comment to offer: null when the document has no original. */
function commentsCrossView(): 'original' | 'text' | null {
  const view = activeEditorHostElement()?.originalFileView
  if (!view?.available) return null
  return view.active ? 'text' : 'original'
}

/** A comment the person asked to see in the original, waiting for the Reader to open and place it. */
let revealInOriginal: string | null = null

function showCommentInText(id: string): void {
  const host = activeEditorHostElement()
  if (host?.originalFileView?.active) hostEl.dispatchEvent(new CustomEvent('mn-editor-original-view-toggle', { bubbles: true, composed: true, detail: {} }))
  goToCommentMark(id)
}

/** The text can mount on a later render (a long book takes a while): the mark is scrolled to and lit once it is there. */
function goToCommentMark(id: string): void {
  let tries = 0
  const attempt = (): void => {
    if ((openDocId && liveEditorOfDocument(currentGraphId, openDocId)?.setActiveComment(id, { scroll: true })) || ++tries > 50) return
    window.setTimeout(attempt, 150)
  }
  window.setTimeout(attempt, 150)
}

function showCommentInOriginal(id: string): void {
  const host = activeEditorHostElement()
  if (host?.originalFileView?.active) {
    document.dispatchEvent(new CustomEvent('reader-reveal', { detail: { id } }))
    return
  }
  revealInOriginal = id
  hostEl.dispatchEvent(new CustomEvent('mn-editor-original-view-toggle', { bubbles: true, composed: true, detail: {} }))
}

/** How the document's Reader-made highlights and notes look in its text: their colours. */
function currentCommentPaint(): ReadonlyMap<string, { readonly kind: 'comment' | 'highlight'; readonly color: string }> | null {
  const paint = new Map<string, { readonly kind: 'comment' | 'highlight'; readonly color: string }>()
  for (const comment of openComments?.comments.list ?? []) {
    if (comment.resolved || !comment.color || (comment.kind !== 'highlight' && !comment.madeInReader)) continue
    paint.set(comment.id, { kind: comment.kind === 'highlight' ? 'highlight' : 'comment', color: comment.color })
  }
  return paint.size ? paint : null
}

function currentDocumentGraphProjection(): {
  readonly nodes: readonly GraphPanelNode[]
  readonly edges: readonly GraphPanelEdge[]
} {
  if (!openDocId || sourceSelect.value !== 'CELL_LIVE') return { nodes: [], edges: [] }
  const live = currentLiveEditor()
  if (!live) return { nodes: [], edges: [] }
  return projectDocumentGraph({
    graphId: currentGraphId,
    documentId: openDocId,
    documentTitle: openDocId,
    blocks: live.getOrderedBlockElements(),
    wires: currentWireBundle,
  })
}

function currentGraphPanelOptions(): RenderWorkspaceOptions['graphPanel'] {
  const live = sourceSelect.value === 'CELL_LIVE'
  const rootNodeId = `graph:${currentGraphId}`
  const nodes = new Map<string, GraphPanelNode>()
  const edges: GraphPanelEdge[] = []
  const seenEdges = new Set<string>()

  if (!live) {
    return {
      get title() { return msg('Workspace Graph') },
      subtitle: 'Open a live cell source to inspect the workspace graph',
      status: 'ready',
      nodes: [],
      edges: [],
      documentNodes: [],
      documentEdges: [],
      viewMode: 'workspace',
      onRefresh: handleGraphPanelRefresh,
      onSelectNode: handleGraphPanelNodeSelect,
      onOpenNode: handleGraphPanelNodeOpen,
      onSelectEdge: handleGraphPanelEdgeSelect,
      onViewModeChange: handleGraphPanelViewModeChange,
    }
  }

  upsertGraphPanelNode(nodes, {
    id: rootNodeId,
    label: currentGraphTitle(),
    note: 'Active graph',
    kind: 'graph',
    graphId: currentGraphId,
  })

  projectGraphIndexToGraphPanel(graphIndex(), rootNodeId, nodes, edges, seenEdges, documentSourceStates(currentSourceOutboxRecords()))
  // The tags and the parked copies are no part of the graph's index.
  for (const section of currentSidebarSections) {
    if (section.id === TREE_SECTION_ID) continue
    for (const node of section.nodes ?? []) {
      projectSidebarNodeToGraphPanel(section, node, rootNodeId, nodes, edges, seenEdges, currentGraphId)
    }
  }

  const surfaceDocId = activeSurfaceDocumentId()
  const pageTitle = surfaceDocId ? graphEntry(surfaceDocId)?.title?.trim() : ''
  let localDocumentNodeId: string | null = null
  if (surfaceDocId) {
    localDocumentNodeId = addGraphPanelDocumentNode(
      nodes,
      edges,
      seenEdges,
      rootNodeId,
      currentGraphId,
      surfaceDocId,
      currentGraphId,
      pageTitle || null,
      documentKindOf(surfaceDocId) === 'whiteboard' ? 'Open board' : 'Open document',
    )
    for (const wire of currentWireBundle?.outgoingWires ?? []) {
      const otherNodeId = addGraphPanelWireEndNode(nodes, edges, seenEdges, rootNodeId, wire, currentGraphId)
      addGraphPanelEdge(edges, seenEdges, {
        id: `wire:outgoing:${wire.id}`,
        from: localDocumentNodeId,
        to: otherNodeId,
        predicate: wire.predicate,
        predicateLabel: wire.predicateLabel || getWirePredicateLabel(wire.predicate),
        kind: 'wire',
        note: wire.localSnippet ?? wire.otherSnippet ?? undefined,
        bidirectional: wire.bidirectional,
      })
    }
    for (const wire of currentWireBundle?.incomingWires ?? []) {
      const otherNodeId = addGraphPanelWireEndNode(nodes, edges, seenEdges, rootNodeId, wire, currentGraphId)
      addGraphPanelEdge(edges, seenEdges, {
        id: `wire:incoming:${wire.id}`,
        from: otherNodeId,
        to: localDocumentNodeId,
        predicate: wire.predicate,
        predicateLabel: wire.predicateLabel || getWirePredicateLabel(wire.predicate),
        kind: 'wire',
        note: wire.otherSnippet ?? wire.localSnippet ?? undefined,
        bidirectional: wire.bidirectional,
      })
    }
    // Who links here: a board that links to, holds as a card or draws an arrow to this document is a node with an edge.
    for (const row of currentBacklinks?.documentId === surfaceDocId ? currentBacklinks.rows : []) {
      if (row.kind !== 'board-link' && row.kind !== 'board-card' && row.kind !== 'board-connection') continue
      const boardNodeId = addGraphPanelDocumentNode(
        nodes, edges, seenEdges, rootNodeId, currentGraphId, row.sourceDocumentId, currentGraphId, row.sourceTitle ?? null, 'Board',
      )
      addGraphPanelEdge(edges, seenEdges, {
        id: `refersTo:${row.sourceDocumentId}:${surfaceDocId}`,
        from: boardNodeId,
        to: localDocumentNodeId,
        predicate: 'refersTo',
        predicateLabel: 'refers to',
        kind: 'predicate',
      })
    }
  }

  const documentProjection = currentDocumentGraphProjection()
  return {
    get title() { return msg('Knowledge Space') },
    subtitle: pageTitle ? `${currentGraphTitle()} / ${pageTitle}` : currentGraphTitle(),
    status: 'ready',
    nodes: [...nodes.values()],
    edges,
    documentNodes: documentProjection.nodes,
    documentEdges: documentProjection.edges,
    viewMode: currentGraphPanelViewMode,
    selectedNodeId: currentGraphPanelViewMode === 'document'
      ? currentLiveEditor()?.getActiveBlockId() ?? null
      : localDocumentNodeId,
    canNavigateBack: graphNodeHistoryIndex > 0,
    canNavigateForward: graphNodeHistoryIndex < graphNodeHistory.length - 1,
    onRefresh: handleGraphPanelRefresh,
    onSelectNode: handleGraphPanelNodeSelect,
    onOpenNode: handleGraphPanelNodeOpen,
    onSelectEdge: handleGraphPanelEdgeSelect,
    onViewModeChange: handleGraphPanelViewModeChange,
    onNavigateBack: handleGraphPanelNavigateBack,
    onNavigateForward: handleGraphPanelNavigateForward,
  }
}

function handleGraphPanelRefresh(_detail: GraphPanelRefreshDetail): void {
  if (sourceSelect.value !== 'CELL_LIVE') return
  ok('refreshing workspace graph projection...')
  void refreshSidebarSections()
  if (activeSurfaceDocumentId()) void refreshWireBundle()
}

function focusGraphBlock(blockId: string): void {
  document.dispatchEvent(new CustomEvent(WIRE_HIGHLIGHT_BLOCK_EVENT, {
    detail: { blockId },
  }))
  currentLiveEditor()?.focusBlock(blockId)
}

function pushGraphNodeHistory(blockId: string): void {
  // The pure transform owns the browser-history semantics (dedupe the current
  // tip, drop forward entries on divergence); the shell just applies the result
  // to its two mutable cells.
  const next = pushNodeHistory(graphNodeHistory, graphNodeHistoryIndex, blockId)
  graphNodeHistory = [...next.history]
  graphNodeHistoryIndex = next.index
}

function handleGraphPanelNodeSelect(detail: GraphPanelNodeSelectDetail): void {
  const blockId = detail.node.blockId
  if (!blockId || detail.node.kind === 'portal') return
  pushGraphNodeHistory(blockId)
  // The block focus (graph→editor reveals) is now installed by the
  // edge-interpreter: pushing the detail fires graphNodeToSelected →
  // editor.reveal → focusGraphBlock(blockId). The history push and the rerender
  // stay here — reveals never touches the bus, so nothing else rerenders.
  graphSelectEmitter.emit(detail)
  rerenderCurrentSource()
}

function handleGraphPanelNavigateBack(): void {
  if (graphNodeHistoryIndex <= 0) return
  graphNodeHistoryIndex -= 1
  focusGraphBlock(graphNodeHistory[graphNodeHistoryIndex]!)
  rerenderCurrentSource()
}

function handleGraphPanelNavigateForward(): void {
  if (graphNodeHistoryIndex >= graphNodeHistory.length - 1) return
  graphNodeHistoryIndex += 1
  focusGraphBlock(graphNodeHistory[graphNodeHistoryIndex]!)
  rerenderCurrentSource()
}

function handleGraphPanelEdgeSelect(detail: GraphPanelEdgeSelectDetail): void {
  const options = currentGraphPanelOptions()
  const nodes = [...(options?.nodes ?? []), ...(options?.documentNodes ?? [])]
  const byId = new Map(nodes.map((node) => [node.id, node] as const))
  const from = byId.get(detail.edge.from)
  const to = byId.get(detail.edge.to)
  const external = [to, from].find((node) => node && (
    node.kind === 'portal' ||
    (!!node.documentId && (node.graphId !== currentGraphId || node.documentId !== openDocId))
  ))
  if (external) {
    handleGraphPanelNodeOpen({ id: external.id, node: external })
    return
  }
  const block = [to, from].find((node) => node?.blockId)
  if (block) handleGraphPanelNodeSelect({ id: block.id, node: block })
}

function handleGraphPanelViewModeChange(detail: GraphPanelViewModeChangeDetail): void {
  if (detail.mode === currentGraphPanelViewMode) return
  currentGraphPanelViewMode = detail.mode
  panelLayoutStorage?.setItem(GRAPH_PANEL_VIEW_MODE_KEY, detail.mode)
  rerenderCurrentSource()
}

function handleGraphPanelNodeOpen(detail: GraphPanelNodeOpenDetail): void {
  const node = detail.node
  if (node.blockId && node.kind !== 'portal') {
    handleGraphPanelNodeSelect({ id: node.id, node })
    return
  }
  if (node.kind === 'object' && node.id.startsWith('object:')) {
    void shellServices.navigation.open({
      target: { kind: 'graph', graphId: node.graphId || currentGraphId, subjectIri: node.id.slice('object:'.length) },
      back: currentPlaceBack(),
    })
    return
  }
  if ((node.kind === 'document' || node.kind === 'read-only-document' || node.kind === 'whiteboard' || node.kind === 'portal') && node.documentId) {
    // graph →navigatesTo→ editor is now installed by the edge-interpreter: the
    // open detail flows through graphOpenEmitter → face:graph.toResource → the
    // same `navigation.open` a direct call would make.
    graphOpenEmitter.emit(detail)
    return
  }
  if (node.kind === 'artifact' && node.artifactId) {
    const file: SidebarNode = {
      id: node.artifactId,
      label: node.label ?? node.artifactId,
      kind: 'artifact',
      parentId: node.parentId ?? null,
      section: 'artifacts',
      mimeType: node.mimeType ?? null,
      fileType: node.fileType ?? null,
      status: node.status ?? null,
      ingestedDocumentId: node.ingestedDocumentId ?? null,
    }
    void shellServices.navigation.open({
      target: { kind: 'artifact', graphId: currentGraphId, artifactId: node.artifactId },
      view: { faceId: NAVIGATION_FACE.artifact, params: { node: file } },
    })
    return
  }
  if (node.kind === 'tag' && node.tagName) {
    void shellServices.navigation.open({ target: { kind: 'tag', graphId: currentGraphId, tagName: node.tagName }, origin: 'graph panel' })
    return
  }
  if (node.kind === 'folder' && node.folderId) {
    setSidebarFolderExpanded(node.folderId, !currentSidebarExpandedFolders.has(node.folderId))
    currentSidebarSelectedId = node.folderId
    setInspectorSelection({
      kind: 'folder',
      graphId: node.graphId ?? currentGraphId,
      folderId: node.folderId,
      label: node.label ?? node.folderId,
      parentId: node.parentId ?? null,
      section: node.section === 'artifacts' ? 'artifacts' : 'documents',
    })
    rerenderCurrentSource()
    return
  }
  if (node.kind === 'graph') {
    currentSidebarSelectedId = null
    setInspectorSelection({
      kind: 'graph',
      graphId: node.graphId ?? currentGraphId,
      label: node.label ?? node.graphId ?? currentGraphId,
    })
    rerenderCurrentSource()
  }
}

function localCommentAuthor(): Pick<DocumentCommentData, 'author' | 'authorId'> {
  const userId = hostedSelf()
  const identity = hostedAuthSession?.snapshot().identity.trim() ?? ''
  return commentAuthorFor({
    visitor: activeVisitor(),
    // The account's name as the app shows it elsewhere, not the email address: every collaborator reads it.
    hosted: userId ? { userId, name: identity ? gardenHomeDisplayName(identity, userId) : null } : null,
    selfHostEmail: activeSelfHostSession()?.email ?? null,
  })
}

/** The principals that are this browser's own credential, as gardend records them in a comment's `authorId`. */
function viewerPrincipals(): readonly string[] {
  const visitor = activeVisitor()
  if (visitor) return visitor.fence ? [visitor.fence.account] : []
  const hosted = hostedSelf()
  if (hosted) return [hosted, `user:${hosted}`]
  // A self-host behind Access signs as the email; otherwise the browser holds the owner's key.
  const email = activeSelfHostSession()?.email
  return [email || 'owner']
}

function ensureCommentsPanelVisible(): void {
  if (currentRightPanel === 'comments') return
  transitionRightPanel('comments')
}

function dropComments(): void {
  openComments?.release()
  openComments = null
}

function takeComments(contract: CellContractOfStore, graphId: string, documentId: string): void {
  dropComments()
  const { comments, release } = docCommentsLeafServices(contract).comments.acquire(graphId, documentId)
  let { list, pointed } = comments
  const stop = comments.subscribe(() => {
    if (comments.list === list && comments.pointed === pointed) return
    if (comments.pointed !== pointed) liveEditorOfDocument(graphId, documentId)?.setActiveComment(comments.pointed, { scroll: false })
    // Whoever deleted it: what is gone is not selected.
    const selected = selectedNow()
    const isIt = ({ id }: WorkspaceComment): boolean => selected?.kind === 'comment' && id === selected.commentId
    if (list.some(isIt) && !comments.list.some(isIt)) setInspectorSelection(activeDocumentSelection(currentGraphId, openDocId))
    ;({ list, pointed } = comments)
    rerenderCurrentSource()
  })
  openComments = { comments, release() { stop(); release() } }
}

/** A comment of the open document, chosen: the inspector shows it, and its passage is lit and brought into view. */
function chooseComment(commentId: string, at?: string): void {
  if (!openDocId) return
  // Just after the document was opened, its comments are still on their way, or are still those of the last one.
  const comments = openComments?.comments.documentId === openDocId ? openComments.comments : null
  const blockId = at ?? comments?.list.find(({ id }) => id === commentId)?.blockId
  comments?.point(commentId)
  setInspectorSelection({ kind: 'comment', graphId: currentGraphId, documentId: openDocId, commentId, ...(blockId ? { blockId } : {}) })
  liveEditorOfDocument(currentGraphId, openDocId)?.setActiveComment(commentId, { scroll: true })
  rerenderCurrentSource()
}

/** Go to a comment of the open document, in the view of it that is showing. */
function goToComment(commentId: string, at?: string): void {
  if (!activeEditorHostElement()?.originalFileView?.active) {
    chooseComment(commentId, at)
    return
  }
  document.dispatchEvent(new CustomEvent('reader-reveal', { detail: { id: commentId } }))
  openComments?.comments.point(commentId)
}

/** A person has deleted a comment, in the panel or in the inspector. */
function commentDeleted(graphId: string, documentId: string, _commentId: string, marked: boolean): void {
  if (marked && graphId === currentGraphId && documentId === openDocId) activeEditorHostElement()?.focusEditor()
}

function handleEditorCommentInserted(detail: EditorCommentInsertedDetail | undefined): void {
  const commentId = detail?.commentId?.trim()
  const comments = openComments?.comments
  if (!detail || !commentId || !comments) return
  const now = Date.now()
  const existing = comments.entry(commentId)
  comments.set(commentId, existing
    ? {
        ...existing,
        quotedText: detail.selectedText || existing.quotedText,
        documentPosition: detail.from,
        updatedAt: now,
      }
    : {
        ...localCommentAuthor(),
        text: '',
        quotedText: detail.selectedText,
        createdAt: now,
        updatedAt: now,
        resolved: false,
        documentPosition: detail.from,
      })
  comments.point(commentId)
  setInspectorSelection({ kind: 'comment', graphId: comments.graphId, documentId: comments.documentId, commentId })
  ensureCommentsPanelVisible()
  rerenderCurrentSource()
  ok(`comment added → rightPanel=${describeRightPanel()}`)
}

/**
 * A highlight or a note made over an original in the Reader. It is a comment of the open document, carrying its colour
 * and where on the original it was made, so it is drawn in the Reader and listed beside the text. A note is then given
 * to gardend (`document.editComments`), which marks the passage in the text made from the original and signs it; an
 * entry gardend already holds keeps these extra keys. A gardend without that operation leaves the note as written.
 */
function askSophiaAboutReader(detail: ReaderAskDetail | undefined): void {
  if (!detail || chatHidden()) return
  const text = readerAskText(detail)
  if (currentRightPanel !== 'chat') setRightPanel('chat', 'reader: ask Sophia')
  // The chat host mounts when the panel opens: offer the words until it has taken them.
  let tries = 0
  const offer = (): void => {
    const compose = { text, handled: false }
    document.dispatchEvent(new CustomEvent('mn-chat-compose', { detail: compose }))
    if (!compose.handled && ++tries < 30) window.setTimeout(offer, 100)
  }
  window.setTimeout(offer, 0)
}

function handleReaderAnnotate(detail: ReaderAnnotateDetail | undefined): void {
  const source = openComments?.comments
  const documentId = openDocId
  if (!detail || !source || !documentId) return
  const commentId = `rd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const now = Date.now()
  const place = detail.place.kind === 'page' ? { page: detail.place.page } : { chapter: detail.place.chapterIndex }
  source.set(commentId, {
    ...localCommentAuthor(),
    text: detail.text,
    quotedText: detail.quote,
    createdAt: now,
    updatedAt: now,
    resolved: false,
    kind: detail.kind,
    color: detail.color,
    anchor: { ...place, prefix: detail.prefix, suffix: detail.suffix },
    madeIn: 'reader',
  })
  // After the entry has reached the room, so gardend edits it rather than creating a bare one.
  window.setTimeout(() => placeReaderCommentsInText(documentId, [{
    commentId, text: detail.text, quote: detail.quote, kind: detail.kind, color: detail.color, anchor: { ...place, prefix: detail.prefix, suffix: detail.suffix },
  }]), 400)
}

/**
 * Highlights and notes made over an original, marked in the text made from it: gardend finds each quote there
 * (forgiving how text was copied) and marks it, so the two views point at each other. A quote it cannot find is
 * left unmarked: the comment still lists and shows on the original.
 */
function placeReaderCommentsInText(documentId: string, entries: readonly {
  readonly commentId: string; readonly text: string; readonly quote: string; readonly kind: string; readonly color: string
  readonly anchor: Record<string, unknown>
}[]): void {
  const caller = store?.contract.rawMcp
  if (!caller || entries.length === 0) return
  void caller.callTool('crdt_operation', {
    graphId: currentGraphId,
    kind: 'document.editComments',
    documentId,
    payload: {
      documentId,
      comments: entries.map(entry => ({
        commentId: entry.commentId, text: entry.text, find: entry.quote, quotedText: entry.quote,
        kind: entry.kind, color: entry.color, anchor: entry.anchor, madeIn: 'reader',
      })),
    },
  }).catch((error: unknown) => {
    report({ what: "Couldn't mark your reader comments in the text.", work: { safe: "Your comments are kept as you made them." }, next: "Nothing more is needed to keep them.", error: error, log: 'reader comments kept as made (not marked in the text)' })
  })
}

/** Reader comments made before they were marked in the text (or whose marking failed): marked once per session. */
const readerCommentsPlaced = new Set<string>()
function placeUnmarkedReaderComments(): void {
  const documentId = openDocId
  if (!documentId || !store) return
  const unmarked = (openComments?.comments.list ?? []).filter(comment =>
    comment.madeInReader && !comment.blockId && !comment.resolved && comment.quotedText && !readerCommentsPlaced.has(comment.id))
  if (!unmarked.length) return
  for (const comment of unmarked) readerCommentsPlaced.add(comment.id)
  placeReaderCommentsInText(documentId, unmarked.map(comment => {
    const anchor = comment.anchor ?? {}
    const place = typeof anchor.page === 'number' ? { page: anchor.page } : typeof anchor.chapter === 'number' ? { chapter: anchor.chapter } : {}
    return {
      commentId: comment.id, text: comment.text, quote: comment.quotedText!, kind: comment.kind === 'highlight' ? 'highlight' : 'comment',
      color: comment.color ?? 'yellow', anchor: { ...place, ...(anchor.prefix ? { prefix: anchor.prefix } : {}), ...(anchor.suffix ? { suffix: anchor.suffix } : {}) },
    }
  }))
}

function handleReaderAnnotationChange(detail: ReaderAnnotationChangeDetail | undefined): void {
  const comments = openComments?.comments
  if (!detail || !comments) return
  if (detail.action === 'recolor' && detail.color) comments.update(detail.id, { color: detail.color })
  else if (detail.action === 'edit' && typeof detail.text === 'string') comments.update(detail.id, { text: detail.text })
  else if (detail.action === 'delete') comments.remove(detail.id)
}

function normalizeTagName(value: string): string | null {
  const name = value.trim().replace(/^#/, '').toLowerCase()
  return /^[a-z0-9_-]+$/.test(name) ? name : null
}

function releaseArtifactPreviewObjectUrl(): void {
  if (!currentArtifactPreviewObjectUrl) return
  URL.revokeObjectURL(currentArtifactPreviewObjectUrl)
  currentArtifactPreviewObjectUrl = null
}

function releaseArtifactHistoryObjectUrls(): void {
  for (const url of currentArtifactHistoryObjectUrls.values()) {
    URL.revokeObjectURL(url)
  }
  currentArtifactHistoryObjectUrls = new Map()
}

function clearArtifactSurfaceState(options?: { readonly keepBoard?: boolean }): void {
  if (!options?.keepBoard) closeWhiteboard()
  currentArtifactHtmlPreview?.dispose()
  currentArtifactHtmlPreview = null
  artifactImageGenerationAbort?.abort()
  artifactImageGenerationAbort = null
  teardownExcalidrawRuntime()
  currentArtifactSurface = null
  latestArtifactPreviewRequest++
  latestArtifactHistoryRequest++
  releaseArtifactPreviewObjectUrl()
  releaseArtifactHistoryObjectUrls()
}

function clearGraphNodeHistory(): void {
  // Entries are bare block IDs with no owning document/graph recorded, so a
  // stale entry from a different document silently no-ops on navigate —
  // scope the history to the document/graph it was built in instead.
  graphNodeHistory = []
  graphNodeHistoryIndex = -1
}

function clearTagLensState(): void {
  tagOrigin = null
  setTagLens(null)
  latestTagLensRequest++
}

function clearZoteroSourceState(): void {
  currentZoteroSourceSurface = null
  latestZoteroSourceRequest++
}

/** Leave the open document and what its panels hold. The caller says what is selected next. */
function resetOpenDocument(): void {
  setOpenDocument(null)
  currentZoomBlockId = null
  currentBlockFocusRequest = null
  dropWires()
  currentWireRadialContexts = new Map()
  currentSalienceBundle = null
  latestSalienceBundleRequest++
  salienceRatingRequestIds.clear()
  wireRadialContextRequestIds.clear()
  currentDailyNotePopover = null
  writeZoomBlockIdToUrl(null)
  teardownEditorClaim()
}

function retire(what: Retirement): void {
  switch (what) {
    case 'close-document': if (openDocId) closeOpenDocumentSurface(openDocId); return
    case 'reset-document': resetOpenDocument(); return
    case 'drop-document': setOpenDocument(null); teardownEditorClaim(); return
    case 'workflow': closeWorkflowPlan(); return
    case 'object': leaveObjectPage(); return
    case 'tag': clearTagLensState(); return
    case 'zotero': clearZoteroSourceState(); return
    case 'artifact': clearArtifactSurfaceState({ keepBoard: true }); return
    case 'artifact-and-board': clearArtifactSurfaceState(); return
    case 'contested': currentContestedSurface = null; return
    case 'parked': currentParkedWorkRoute = null; return
    case 'files': filesShell?.leave(); return
  }
}

/** Everything that gives way to an arrival in the centre, in the table's order, as one change to whoever follows. */
function retireRivals(arrival: Arrival): void {
  taskReturn = null
  shellServices.context.transact(() => {
    for (const what of CENTRE_RIVALS[arrival]) retire(what)
  })
  currentSidebarSelectedId = null
}

function switchToTagLens(name: string, tasks = false): void {
  const origin = currentTagLens ? tagOrigin : currentPlaceBack()
  retireRivals('tag')
  tagOrigin = origin
  setInspectorSelection(null)
  setTagLens({
    tagName: name,
    tasks,
    status: 'loading',
    blocks: [],
  })
}

function artifactSurfaceKind(surface: CurrentArtifactSurface): ReturnType<typeof artifactKindFromMime> {
  return artifactKindFromMime(surface.mimeType, surface.fileType)
}

function refreshArtifactPreview(detail?: ArtifactViewIntentDetail): void {
  const surface = currentArtifactSurface
  if (!surface) return
  if (detail && (detail.graphId !== surface.graphId || detail.artifactId !== surface.artifactId)) return

  if (artifactSurfaceKind(surface) === 'html') {
    if (currentArtifactHtmlPreview) { currentArtifactHtmlPreview.refresh(); return }
    if (!store || sourceSelect.value !== 'CELL_LIVE') {
      currentArtifactSurface = { ...surface, status: 'error', error: 'Open a live cell source to read HTML artifacts.' }
      rerenderCurrentSource()
      return
    }
    const activeStore = store
    const preview = new ArtifactLivePreview({
      read: signal => fetchArtifactText(activeStore.contract, surface.graphId, surface.artifactId, signal),
      watch: (invalidate, unavailable) => watchArtifactWorkspace(
        activeStore.contract, roomPoolFor(activeStore.contract.crdt), surface.graphId, surface.artifactId, invalidate, unavailable,
      ),
      onChange: state => {
        if (currentArtifactHtmlPreview !== preview || store !== activeStore
          || currentArtifactSurface?.graphId !== surface.graphId
          || currentArtifactSurface?.artifactId !== surface.artifactId) return
        // A future text editor must opt in to accepting remote content; never
        // overwrite an existing local editor draft as a side effect of refresh.
        if (currentArtifactSurface.editorOpen) return
        currentArtifactSurface = { ...currentArtifactSurface, status: state.status,
          previewHtml: state.snapshot?.text ?? null,
          previewIdentity: state.snapshot ? `${state.snapshot.graphIncarnation}:${state.snapshot.contentHashSha256}` : null,
          error: state.error }
        rerenderCurrentSource()
      },
    })
    currentArtifactHtmlPreview = preview
    preview.start()
    return
  }

  const requestId = ++latestArtifactPreviewRequest
  releaseArtifactPreviewObjectUrl()

  if (artifactSurfaceKind(surface) !== 'image') {
    currentArtifactSurface = { ...surface, status: 'ready', previewUrl: null, error: undefined }
    rerenderCurrentSource()
    return
  }

  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    currentArtifactSurface = {
      ...surface,
      status: 'error',
      previewUrl: null,
      error: 'Open a live cell source to load artifact previews.',
    }
    rerenderCurrentSource()
    return
  }

  const activeStore = store
  currentArtifactSurface = { ...surface, status: 'loading', previewUrl: null, error: undefined }
  rerenderCurrentSource()

  void fetchArtifactBlob(activeStore.contract, surface.graphId, surface.artifactId)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      if (
        requestId !== latestArtifactPreviewRequest ||
        store !== activeStore ||
        currentArtifactSurface?.graphId !== surface.graphId ||
        currentArtifactSurface?.artifactId !== surface.artifactId
      ) {
        URL.revokeObjectURL(url)
        return
      }
      const latest = currentArtifactSurface
      if (!latest) {
        URL.revokeObjectURL(url)
        return
      }
      releaseArtifactPreviewObjectUrl()
      currentArtifactPreviewObjectUrl = url
      currentArtifactSurface = {
        ...latest,
        status: 'ready',
        previewUrl: url,
        error: undefined,
      }
      rerenderCurrentSource()
    })
    .catch((e) => {
      if (
        requestId !== latestArtifactPreviewRequest ||
        store !== activeStore ||
        currentArtifactSurface?.graphId !== surface.graphId ||
        currentArtifactSurface?.artifactId !== surface.artifactId
      ) {
        return
      }
      const latest = currentArtifactSurface
      if (!latest) return
      currentArtifactSurface = {
        ...latest,
        status: 'error',
        previewUrl: null,
        error: e instanceof Error ? e.message : String(e),
      }
      rerenderCurrentSource()
    })
}

function handleArtifactDownload(detail: ArtifactViewIntentDetail): void {
  const surface = currentArtifactSurface
  if (!surface || detail.graphId !== surface.graphId || detail.artifactId !== surface.artifactId) return
  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    report({ what: "Couldn't download that file.", work: NOTHING_CHANGED, next: "Wait for the workspace to connect, then try again.", error: 'open a CELL_LIVE source first (no cell store).' })
    return
  }
  const activeStore = store
  void fetchArtifactBlob(activeStore.contract, detail.graphId, detail.artifactId)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = surface.title || surface.artifactId || 'artifact'
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      ok(`downloaded artifact "${surface.title || surface.artifactId}"`)
    })
    .catch((e) => {
      report({ what: "Couldn't download that file.", work: NOTHING_CHANGED, next: "Try again.", error: e, log: 'artifact download error' })
    })
}

function handleArtifactOpenDocument(detail: ArtifactViewOpenDocumentDetail): void {
  if (!detail.documentId) return
  void shellServices.navigation.open({ target: { kind: 'document', graphId: currentGraphId, documentId: detail.documentId } })
}

function currentArtifactSurfaceForIntent(detail: ArtifactViewIntentDetail): CurrentArtifactSurface | null {
  const surface = currentArtifactSurface
  if (!surface || detail.graphId !== surface.graphId || detail.artifactId !== surface.artifactId) return null
  return surface
}

function handleArtifactEditOpen(detail: ArtifactViewIntentDetail): void {
  const surface = currentArtifactSurfaceForIntent(detail)
  if (!surface) return
  if (artifactSurfaceKind(surface) !== 'image' || surface.status !== 'ready' || !surface.previewUrl) {
    report({ what: "That image isn't ready to edit.", work: NOTHING_CHANGED, next: "Wait for the preview to load, then open the editor again.", error: `artifact "${surface.title || surface.artifactId}" is not ready for image editing.` })
    return
  }
  currentArtifactSurface = {
    ...surface,
    editorOpen: true,
    editorGenerating: false,
    editorGenerationError: null,
    historyOpen: false,
  }
  rerenderCurrentSource()
}

function handleArtifactEditorCancel(detail: ArtifactViewIntentDetail): void {
  const surface = currentArtifactSurfaceForIntent(detail)
  if (!surface) return
  currentArtifactSurface = {
    ...surface,
    editorOpen: false,
    editorGenerating: false,
    editorGenerationError: null,
  }
  rerenderCurrentSource()
}

async function handleArtifactEditorSave(detail: ArtifactEditorSaveDetail): Promise<void> {
  const surface = currentArtifactSurfaceForIntent(detail)
  if (!surface || surface.editorGenerating) return
  const activeStore = liveSidebarMutationStore('save artifact revision')
  if (!activeStore) return

  currentArtifactSurface = {
    ...surface,
    editorGenerating: true,
    editorGenerationError: null,
  }
  rerenderCurrentSource()

  try {
    await postArtifactRevision(activeStore.contract, detail.graphId, detail.artifactId, detail.dataUrl, detail.mimeType, 'Edited')
    if (
      store !== activeStore ||
      currentArtifactSurface?.graphId !== detail.graphId ||
      currentArtifactSurface?.artifactId !== detail.artifactId
    ) {
      return
    }
    const latest = currentArtifactSurface
    if (latest) {
      currentArtifactSurface = {
        ...latest,
        editorOpen: false,
        editorGenerating: false,
        editorGenerationError: null,
      }
      rerenderCurrentSource()
    }
    ok(`saved edited revision for artifact "${surface.title || surface.artifactId}"`)
    refreshArtifactPreview(detail)
  } catch (e) {
    if (
      store !== activeStore ||
      currentArtifactSurface?.graphId !== detail.graphId ||
      currentArtifactSurface?.artifactId !== detail.artifactId
    ) {
      return
    }
    const message = e instanceof Error ? e.message : String(e)
    const latest = currentArtifactSurface
    if (latest) {
      currentArtifactSurface = {
        ...latest,
        editorGenerating: false,
        editorGenerationError: `Save failed: ${message}`,
      }
      rerenderCurrentSource()
    }
    report({ what: "Couldn't confirm that your image edit was saved.", work: 'not-known', next: "Keep the editor open and look at the version list before you save again.", error: message, log: 'artifact revision save error' })
  }
}

async function handleArtifactEditorGenerate(detail: ArtifactEditorGenerateDetail): Promise<void> {
  const surface = currentArtifactSurfaceForIntent(detail)
  if (!surface || surface.editorGenerating) return
  const activeStore = liveSidebarMutationStore('generate artifact image')
  if (!activeStore) return
  artifactImageGenerationAbort?.abort()
  const abort = new AbortController()
  artifactImageGenerationAbort = abort
  const selected = selectedNow()
  const generatedParentId = selected?.kind === 'artifact' && typeof selected.parentId === 'string' ? selected.parentId : null
  currentArtifactSurface = {
    ...surface,
    editorPrompt: detail.prompt,
    editorGenerationTarget: detail.target,
    editorGenerating: true,
    editorGenerationError: null,
  }
  rerenderCurrentSource()

  try {
    const result = await generateArtifactImage(activeStore.contract, artifactImageGenerator, {
      graphId: detail.graphId,
      artifactId: detail.artifactId,
      sourceDataUrl: detail.dataUrl,
      prompt: detail.prompt,
      target: detail.target,
      title: detail.target === 'artifact' ? `Generated from ${surface.title || surface.artifactId}` : undefined,
      parentId: generatedParentId,
      signal: abort.signal,
    })
    if (abort.signal.aborted || store !== activeStore) return
    await refreshSidebarSections()

    if (result.target === 'artifact') {
      openArtifactFromSidebar(result.artifactId, {
        id: result.artifactId,
        label: `Generated from ${surface.title || surface.artifactId}`,
        kind: 'artifact',
        section: 'artifacts',
        parentId: generatedParentId,
        mimeType: result.mimeType,
        fileType: result.mimeType === 'image/jpeg' ? 'jpg' : 'png',
        status: 'ready',
      })
      ok(`created generated image artifact "${result.artifactId}"`)
      return
    }

    if (
      currentArtifactSurface?.graphId !== detail.graphId
      || currentArtifactSurface?.artifactId !== detail.artifactId
    ) {
      return
    }
    currentArtifactSurface = {
      ...currentArtifactSurface,
      editorOpen: false,
      editorGenerating: false,
      editorGenerationError: null,
    }
    rerenderCurrentSource()
    refreshArtifactPreview(detail)
    ok(`saved generated revision for artifact "${surface.title || surface.artifactId}"`)
  } catch (error) {
    if (abort.signal.aborted) return
    const errorMessage = error instanceof Error ? error.message : String(error)
    if (
      store === activeStore
      && currentArtifactSurface?.graphId === detail.graphId
      && currentArtifactSurface?.artifactId === detail.artifactId
    ) {
      currentArtifactSurface = {
        ...currentArtifactSurface,
        editorGenerating: false,
        editorGenerationError: errorMessage,
      }
      rerenderCurrentSource()
    }
    report({ what: "Couldn't generate the image.", work: { safe: "Your original image was not changed." }, next: "Try again, or change the prompt.", error: errorMessage, log: 'artifact image generation error' })
  } finally {
    if (artifactImageGenerationAbort === abort) artifactImageGenerationAbort = null
  }
}

function artifactRevisionTimestamp(revision: ArtifactHistoryRevision): number {
  if (revision.createdAt instanceof Date) return revision.createdAt.getTime()
  if (typeof revision.createdAt === 'number') return revision.createdAt
  const parsed = Date.parse(revision.createdAt)
  return Number.isFinite(parsed) ? parsed : 0
}

function artifactRevisionSupportsThumbnail(surface: CurrentArtifactSurface, revision: ArtifactHistoryRevision): boolean {
  return artifactKindFromMime(revision.mimeType ?? surface.mimeType, surface.fileType) === 'image'
}

function loadArtifactHistoryThumbnail(
  activeStore: OrganismSessionStore,
  requestId: number,
  graphId: string,
  artifactId: string,
  revision: ArtifactHistoryRevision,
): void {
  void fetchArtifactRevisionBlob(activeStore.contract, graphId, artifactId, revision.revisionId)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      if (
        requestId !== latestArtifactHistoryRequest ||
        store !== activeStore ||
        currentArtifactSurface?.graphId !== graphId ||
        currentArtifactSurface?.artifactId !== artifactId
      ) {
        URL.revokeObjectURL(url)
        return
      }
      const latest = currentArtifactSurface
      if (!latest) {
        URL.revokeObjectURL(url)
        return
      }
      const previousUrl = currentArtifactHistoryObjectUrls.get(revision.revisionId)
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      currentArtifactHistoryObjectUrls.set(revision.revisionId, url)
      currentArtifactSurface = {
        ...latest,
        historyRevisions: latest.historyRevisions.map((item) =>
          item.revisionId === revision.revisionId ? { ...item, thumbnailUrl: url } : item,
        ),
      }
      rerenderCurrentSource()
    })
    .catch(() => {
      // Thumbnail enrichment is optional; the revision row still renders without it.
    })
}

function refreshArtifactHistory(detail?: ArtifactViewIntentDetail): void {
  const surface = currentArtifactSurface
  if (!surface) return
  if (detail && (detail.graphId !== surface.graphId || detail.artifactId !== surface.artifactId)) return

  const requestId = ++latestArtifactHistoryRequest
  releaseArtifactHistoryObjectUrls()

  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    currentArtifactSurface = {
      ...surface,
      historyOpen: true,
      historyStatus: 'error',
      historyError: 'Open a live cell source to load artifact history.',
      historyRevisions: [],
      historyRestoringRevisionId: null,
    }
    rerenderCurrentSource()
    return
  }

  const activeStore = store
  currentArtifactSurface = {
    ...surface,
    historyOpen: true,
    historyStatus: 'loading',
    historyError: null,
    historyRevisions: [],
    historyRestoringRevisionId: null,
  }
  rerenderCurrentSource()

  void fetchArtifactRevisionList(activeStore.contract, surface.graphId, surface.artifactId)
    .then((list) => {
      if (
        requestId !== latestArtifactHistoryRequest ||
        store !== activeStore ||
        currentArtifactSurface?.graphId !== surface.graphId ||
        currentArtifactSurface?.artifactId !== surface.artifactId
      ) {
        return
      }
      const latest = currentArtifactSurface
      if (!latest) return
      const revisions = (list.revisions ?? [])
        .map(normalizeArtifactRevision)
        .filter((revision): revision is ArtifactHistoryRevision => revision !== null)
        .sort((a, b) => artifactRevisionTimestamp(b) - artifactRevisionTimestamp(a))
      currentArtifactSurface = {
        ...latest,
        historyStatus: 'ready',
        historyError: null,
        historyRevisions: revisions,
        historyRestoringRevisionId: null,
      }
      rerenderCurrentSource()
      for (const revision of revisions.slice(0, 20)) {
        if (artifactRevisionSupportsThumbnail(latest, revision)) {
          loadArtifactHistoryThumbnail(activeStore, requestId, surface.graphId, surface.artifactId, revision)
        }
      }
    })
    .catch((e) => {
      if (
        requestId !== latestArtifactHistoryRequest ||
        store !== activeStore ||
        currentArtifactSurface?.graphId !== surface.graphId ||
        currentArtifactSurface?.artifactId !== surface.artifactId
      ) {
        return
      }
      const latest = currentArtifactSurface
      if (!latest) return
      currentArtifactSurface = {
        ...latest,
        historyStatus: 'error',
        historyError: e instanceof Error ? e.message : String(e),
        historyRevisions: [],
        historyRestoringRevisionId: null,
      }
      rerenderCurrentSource()
    })
}

function handleArtifactHistoryOpen(detail: ArtifactViewIntentDetail): void {
  refreshArtifactHistory(detail)
}

function handleArtifactHistoryRefresh(detail: ArtifactViewIntentDetail): void {
  refreshArtifactHistory(detail)
}

function handleArtifactHistoryClose(detail: ArtifactViewIntentDetail): void {
  const surface = currentArtifactSurface
  if (!surface || detail.graphId !== surface.graphId || detail.artifactId !== surface.artifactId) return
  currentArtifactSurface = {
    ...surface,
    historyOpen: false,
    historyRestoringRevisionId: null,
  }
  rerenderCurrentSource()
}

async function handleArtifactHistoryRestore(detail: ArtifactHistoryRevisionDetail): Promise<void> {
  const surface = currentArtifactSurface
  if (!surface || detail.graphId !== surface.graphId || detail.artifactId !== surface.artifactId) return
  const intendedStore = store
  const htmlController = currentArtifactHtmlPreview
  const htmlSnapshot = htmlController?.snapshot().snapshot
  const isHtml = surface.mimeType?.split(';', 1)[0]?.trim().toLowerCase() === 'text/html'
  const stillOwnsHtml = (): boolean => !isHtml || (currentArtifactHtmlPreview === htmlController
    && currentArtifactHtmlPreview?.snapshot().snapshot?.graphIncarnation === htmlSnapshot?.graphIncarnation)
  if (isHtml && (!htmlSnapshot || htmlSnapshot.graphId !== detail.graphId || htmlSnapshot.artifactId !== detail.artifactId)) {
    currentArtifactSurface = { ...surface, historyStatus: 'error', historyError: 'Read the current HTML artifact before restoring a revision.' }
    rerenderCurrentSource()
    return
  }
  const revision = surface.historyRevisions.find((item) => item.revisionId === detail.revisionId)
  const label = revision?.label || revision?.filename || detail.revisionId
  const confirmed = await confirmAction({
    get title() { return msg('Restore artifact revision?') },
    get message() { return msg('confirm.restoreArtifact', { name: surface.title || surface.artifactId, version: label }) },
    get confirmText() { return msg('Restore') },
    variant: 'danger',
  })
  if (!confirmed) return

  const latest = currentArtifactSurface
  if (!latest || latest.graphId !== detail.graphId || latest.artifactId !== detail.artifactId) return
  if (store !== intendedStore || !stillOwnsHtml()) return
  const activeStore = liveSidebarMutationStore('restore artifact revision')
  if (!activeStore) return
  currentArtifactSurface = {
    ...latest,
    historyOpen: true,
    historyError: null,
    historyRestoringRevisionId: detail.revisionId,
  }
  rerenderCurrentSource()

  try {
    if (isHtml && htmlSnapshot) {
      await restoreArtifactTextRevision(activeStore.contract, htmlSnapshot, detail.revisionId, randomUUID())
    } else {
      await restoreArtifactRevision(activeStore.contract, detail.graphId, detail.artifactId, detail.revisionId)
    }
    if (
      store !== activeStore ||
      !stillOwnsHtml() ||
      currentArtifactSurface?.graphId !== detail.graphId ||
      currentArtifactSurface?.artifactId !== detail.artifactId
    ) {
      return
    }
    const after = currentArtifactSurface
    if (after) currentArtifactSurface = { ...after, historyRestoringRevisionId: null }
    ok(`restored artifact "${surface.title || surface.artifactId}" to ${label}`)
    refreshArtifactPreview(detail)
    refreshArtifactHistory(detail)
  } catch (e) {
    if (
      store !== activeStore ||
      !stillOwnsHtml() ||
      currentArtifactSurface?.graphId !== detail.graphId ||
      currentArtifactSurface?.artifactId !== detail.artifactId
    ) {
      return
    }
    const after = currentArtifactSurface
    if (after) {
      currentArtifactSurface = {
        ...after,
        historyOpen: true,
        historyStatus: 'error',
        historyError: e instanceof Error ? e.message : String(e),
        historyRestoringRevisionId: null,
      }
      rerenderCurrentSource()
    }
    report({ what: "Couldn't restore that file version.", work: 'not-known', next: "Open the file and check which version you have before you try again.", error: e, log: 'artifact restore error' })
  }
}

type CellContractOfStore = NonNullable<typeof store>['contract']

// Local document rooms can change without a workspace event. Query recent text
// on demand, keeping the existing hosted, pending-write and offline policies.
function passageReader(contract: CellContractOfStore) {
  return deploymentConfig.mode === 'hosted' ? contract.rest : contract.sourceMirror.passages
}
let docHistoryServiceOf: { readonly contract: CellContractOfStore; readonly service: DocumentHistoryService } | null = null

/** The engine's history of documents: both sides of a comparison are read through it, so they are flattened alike. */
function docHistoryService(contract: CellContractOfStore): DocumentHistoryService {
  if (docHistoryServiceOf?.contract !== contract) {
    docHistoryServiceOf = {
      contract,
      service: createDocumentHistoryService({
        snapshots: createDocumentSnapshotService({
          resolveBaseUrl: (graphId) => contract.runtime.graphBaseUrl(graphId),
          headers: () => cellRequestHeaders(contract),
        }),
        tools: contract.rawMcp,
      }),
    }
  }
  return docHistoryServiceOf.service
}

/** The rooms of a leaf that reads through this contract. */
function leafRooms(contract: CellContractOfStore): Pick<EditorRoomPool, 'acquire'> {
  return {
    // A follower can ask between a change of contract and the render that brings the new one. The page's one
    // room pool belongs to the new one by then, and asking it for the old one would close every open room.
    acquire(room, attachmentId) {
      if (store?.contract !== contract) throw new Error('This graph has been closed.')
      return roomPoolFor(contract.crdt).acquire(room, attachmentId)
    },
  }
}

/** This person may not change it, whatever the document itself allows. */
function documentIsClosedToPerson(graphId: string, documentId: string): boolean {
  if (hostedViewerGraph(graphId)) return true
  const visitor = activeVisitor()
  return visitor !== null
    && visitorDocumentAccess(graphEntry, graphId, documentId, visitor, visitorFolderLabel(visitor), visitorOwnedIds(graphId)).readOnly
}

let docHistoryLeafOf: { readonly contract: CellContractOfStore; readonly services: DocHistoryResourceOptions } | null = null

/** What the Version history leaf reads through. One object for each contract: a new one remounts every leaf. */
function docHistoryLeafServices(contract: CellContractOfStore): DocHistoryResourceOptions {
  if (docHistoryLeafOf?.contract !== contract) {
    docHistoryLeafOf = {
      contract,
      services: {
        history: docHistoryService(contract),
        pool: leafRooms(contract),
        async canChange(graphId, documentId) {
          return !documentIsClosedToPerson(graphId, documentId) && !await documentIsReadOnly(contract.rest, graphId, documentId)
        },
      },
    }
  }
  return docHistoryLeafOf.services
}

let docWiresLeafOf: { readonly contract: CellContractOfStore; readonly services: DocWiresResourceOptions } | null = null

const WIRE_FAILURES = {
  delete: { what: "Couldn't delete that wire.", next: "Check the wires list before you try again.", log: 'wire delete error' },
  refresh: { what: "Couldn't refresh that wire.", next: "Try again.", log: 'wire refresh error' },
  'refresh-all': { what: "Couldn't refresh all the wires.", next: "Try again.", log: 'wire refresh-all error' },
} as const

/** What the Wires leaf reads through, and this page with it. One object for each contract, like the one above. */
function docWiresLeafServices(contract: CellContractOfStore): DocWiresResourceOptions {
  if (docWiresLeafOf?.contract !== contract) {
    docWiresLeafOf = {
      contract,
      services: {
        wires: createDocumentWires({
          rest: contract.rest,
          wire: contract.wire,
          pool: leafRooms(contract),
          baseUrl: (graphId) => contract.runtime.graphBaseUrl(graphId),
          headers: () => cellRequestHeaders(contract),
          // The local copy is told nothing: that would pull the whole graph again for each wire. While a change of this
          // page is on its way to the cell, only the copy shows it.
          live: {
            query: (graphId, sparql) =>
              (contract.sourceMirror.manager(graphId).get().pending > 0 ? contract.rest : contract.restConcrete).query(graphId, sparql),
          },
        }),
        graphIndexes,
        // An imported document is kept from changes in its text only: it is wired like any other.
        canChange: (graphId, documentId) => !documentIsClosedToPerson(graphId, documentId),
        page: {
          failed: (what, error) => report({ ...WIRE_FAILURES[what], work: 'not-known', error }),
          // An open board has never been named by its pane.
          title: (graphId, documentId) => {
            const { primary, secondary } = centerPanesController.state
            const pane = [primary, secondary].find((candidate) => candidate?.current.kind === 'document'
              && candidate.current.graphId === graphId && candidate.current.documentId === documentId)
            return pane?.current.title ?? (openBoardForPanels()?.documentId === documentId ? 'Whiteboard' : null)
          },
          refreshedAll() {
            currentWireRadialContexts = new Map()
            wireRadialContextRequestIds.clear()
            rerenderCurrentSource()
          },
        },
      },
    }
  }
  return docWiresLeafOf.services
}

let docCommentsLeafOf: { readonly contract: CellContractOfStore; readonly services: DocCommentsResourceOptions } | null = null
const commentsPageListeners = new Set<() => void>()

/** What the Comments leaf reads through, and this page with it. One object for each contract, like the ones above. */
function docCommentsLeafServices(contract: CellContractOfStore): DocCommentsResourceOptions {
  if (docCommentsLeafOf?.contract !== contract) {
    docCommentsLeafOf = {
      contract,
      services: {
        comments: createDocumentComments({
          pool: leafRooms(contract),
          viewerIds: viewerPrincipals,
          // A tool can leave a comment on a board, and the page has never shown one.
          hasText: (_graphId, documentId) => openBoardForPanels()?.documentId !== documentId,
        }),
        graphIndexes,
        // An imported document is kept from changes in its text only: it is commented on like any other.
        canChange: (graphId, documentId) => !documentIsClosedToPerson(graphId, documentId),
        page: {
          place: placeComments,
          otherView: (graphId, documentId) => graphId === currentGraphId && documentId === openDocId ? commentsCrossView() : null,
          showInOtherView: ({ id, to }) => {
            if (to === 'text') showCommentInText(id)
            else showCommentInOriginal(id)
          },
          deleted: commentDeleted,
          subscribe(listener) {
            commentsPageListeners.add(listener)
            return () => { commentsPageListeners.delete(listener) }
          },
        },
      },
    }
  }
  return docCommentsLeafOf.services
}

let inspectorLeafOf: { readonly contract: CellContractOfStore; readonly services: InspectorResourceOptions } | null = null

/**
 * What the Inspector leaf reads through: the wires and comments the two leaves above read, the graph index, and who
 * links to a document. One object for each contract, like the ones above.
 */
function inspectorLeafServices(contract: CellContractOfStore): InspectorResourceOptions {
  if (inspectorLeafOf?.contract !== contract) {
    inspectorLeafOf = {
      contract,
      services: {
        graphIndexes,
        wires: docWiresLeafServices(contract).wires,
        comments: docCommentsLeafServices(contract).comments,
        get backlinks() {
          return backlinksReader()
        },
        // As for the Comments leaf: an imported document is commented on like any other.
        canChange: (graphId, documentId) => !documentIsClosedToPerson(graphId, documentId),
        page: {
          back: currentPlaceBack,
          leaving: leaveObjectPage,
          deleted: commentDeleted,
          // A wire or a comment chosen in the Inspector is selected as anything else is: this page keeps it.
          select: setInspectorSelection,
        },
      },
    }
  }
  return inspectorLeafOf.services
}

let docOutlineLeafOf: { readonly contract: CellContractOfStore; readonly services: DocOutlineResourceOptions } | null = null
const outlinePageListeners = new Set<() => void>()

/** Which editor is active, what it is zoomed into, or whether its document may be changed can be another now. */
function tellOutlinePage(): void {
  for (const listener of [...outlinePageListeners]) {
    try {
      listener()
    } catch (error) {
      console.error('[outline] a listener of the page threw', error)
    }
  }
}

/** What the Outline leaf reads through. One object for each contract, like the ones above. */
function docOutlineLeafServices(contract: CellContractOfStore): DocOutlineResourceOptions {
  if (docOutlineLeafOf?.contract !== contract) {
    docOutlineLeafOf = {
      contract,
      services: {
        outlines: createDocumentOutlines({
          pool: leafRooms(contract),
          graphIndexes,
          hasText: (_graphId, documentId) => openBoardForPanels()?.documentId !== documentId,
        }),
        page: {
          canChange(graphId, documentId) {
            const entry = graphId === currentGraphId ? graphEntry(documentId) : undefined
            return entry?.kind === 'document' && !entry.textReadOnly && !documentIsClosedToPerson(graphId, documentId)
          },
          editor(graphId, documentId) {
            const live = liveEditorOfDocument(graphId, documentId)
            return live && { zoomedInto: live.getZoomSnapshot().blockId }
          },
          run: (command) => currentLiveEditor()?.runOutlinerCommand(command),
          subscribe(listener) {
            outlinePageListeners.add(listener)
            return () => { outlinePageListeners.delete(listener) }
          },
        },
      },
    }
  }
  return docOutlineLeafOf.services
}

/** The leaves docked beside the document and under the right panel. They last as long as the page, and are not saved. */
let companions: Pick<WorkspaceCompanionsOptions, CompanionSlot | 'shares'> = {}

const onePaneMedia = typeof window.matchMedia === 'function' ? window.matchMedia(ADAPTIVE_BREAKPOINT) : null

/** The phone and tablet shell: one pane at a time, and nothing stands beside another. */
function onePaneWindow(): boolean {
  return onePaneMedia?.matches === true
}

/** Only the Garden app, on a live graph, has a document whose versions can be shown. */
function canShowHistory(): boolean {
  return store !== null && sourceSelect.value === 'CELL_LIVE' && (currentApp === undefined || currentApp === 'garden')
}

/** There is a place beside the document and one under the right panel. */
function canDockCompanion(): boolean {
  return canShowHistory() && !onePaneWindow()
}

function dockCompanion(slot: CompanionSlot, resource: ViewDescriptor['resource'], params?: ViewDescriptor['params'], faceId: string = DOC_HISTORY_FACE_ID): void {
  exitZenMode()
  companions = { ...companions, [slot]: { schemaVersion: 1, faceId, resource, ...(params ? { params } : {}) } }
  if (slot === 'right' && currentRightPanel === 'none') setRightPanel(defaultRightPanel(), 'companion under the panel')
  else rerenderCurrentSource()
}

function closeCompanion(slot: CompanionSlot): void {
  companions = { ...companions, [slot]: undefined }
  rerenderCurrentSource()
  // On a phone or tablet nothing takes the keys: a caret in the document raises the keyboard over it, unasked.
  if (onePaneWindow() && window.matchMedia?.('(pointer: coarse)').matches) return
  // The button that was pressed goes with its leaf: the keys go to what is in the centre, the document if there is one.
  if (activeEditorHostElement()?.focusEditor()) return
  const centre = hostEl.querySelector<HTMLElement>('[role="main"]')
  if (centre) focusLandmark(centre)
}

function resizeCompanion(slot: CompanionSlot, share: number): void {
  companions = { ...companions, shares: { ...companions.shares, [slot]: share } }
  rerenderCurrentSource()
}

function tabStorage(): Storage | null {
  try { return window.sessionStorage } catch { return null }
}

/** An extension's face that stood beside a document when this tab was last loaded, until that document is open again. */
let awaitedBeside: BesideDocument | null = readBeside(tabStorage(), faceId => shellExtensionFace(faceId) !== undefined)
/** What is kept, so that a draw which changes nothing writes nothing. */
let keptBeside: ViewDescriptor | undefined

/** Put back what stood beside this document, and keep what an extension shows there now. */
function followBeside(): void {
  if (!canShowHistory()) return
  const documentId = activeSurfaceDocumentId()
  if (awaitedBeside) {
    if (documentId === null && !companions.centre) return
    const beside = awaitedBeside
    awaitedBeside = null
    if (!companions.centre && beside.graph === currentGraphKey() && beside.documentId === documentId) {
      const { faceId, params } = beside
      companions = { ...companions, centre: { schemaVersion: 1, faceId, resource: { kind: 'document', graphId: currentGraphId, documentId }, ...(params ? { params } : {}) } }
    }
  }
  const centre = companions.centre && shellExtensionFace(companions.centre.faceId) ? companions.centre : undefined
  if (centre === keptBeside) return
  keptBeside = centre
  keepBeside(tabStorage(), centre?.resource.kind === 'document'
    ? { graph: currentGraphKey(), documentId: centre.resource.documentId, faceId: centre.faceId, ...(centre.params ? { params: centre.params } : {}) }
    : null)
}

/** The document the leaf beside the centre is fixed on, if it is on one. */
function centreCompanionDocument(): { readonly graphId: string; readonly documentId: string } | null {
  const resource = companions.centre?.resource
  return resource?.kind === 'document' ? resource : null
}

/**
 * In a window with one pane the leaf beside the document stands in the document's place (mobile-shell-controller.ts
 * draws it there). It goes when anything else is open: it would come back over that document days later.
 */
function companionsToDraw(): typeof companions {
  followBeside()
  if (!companions.centre || !onePaneWindow()) return companions
  const of = centreCompanionDocument()
  if (of?.graphId === currentGraphId && of.documentId === activeSurfaceDocumentId()) return companions
  companions = { ...companions, centre: undefined }
  return companions
}

/**
 * Version history of a document, however it was asked for: the menu of the editor, the palette, the keys, a row's
 * menu, Settings, or a change the chat lists. It is the leaf beside the document, fixed on that document. There is one
 * such place: asked for again it is the same leaf, and asked for another document the leaf turns to that one.
 * `before` (ms): the older side stands at the version from before then, and at no other if none is kept.
 */
function openDocHistory(documentId = openDocId, origin = 'document history', before?: number): void {
  if (!documentId) {
    report({ what: "Couldn't open version history.", work: NOTHING_CHANGED, next: "Open a document first.", error: 'open a document before opening version history.' })
    return
  }
  if (!canShowHistory()) {
    report({ what: "Couldn't open version history.", work: NOTHING_CHANGED, next: "Open a document in the Garden app first.", error: 'version history needs a live graph in the Garden app.' })
    return
  }
  const graphId = currentGraphId
  const dock = (): void => {
    if (currentGraphId !== graphId || !canShowHistory()) return
    // Settings stands over the whole page, and what it asked for would open unseen beneath it.
    if (settingsOverlayTransition.isOpen) settingsOverlayTransition.close()
    dockCompanion('centre', { kind: 'document', graphId, documentId }, before === undefined ? undefined : { before })
    ok(`${origin} -> opened version history for ${documentId}`)
  }
  if (documentId !== activeSurfaceDocumentId()) {
    void openCellDocument(documentId).then(dock)
    return
  }
  dock()
}

function closeOpenDocumentSurface(documentId: string): void {
  if (openDocId !== documentId) return
  setOpenDocument(null)
  if (cellDocId.value.trim() === documentId) cellDocId.value = ''
  currentZoomBlockId = null
  currentBlockFocusRequest = null
  setInspectorSelection(null)
  dropWires()
  currentWireRadialContexts = new Map()
  currentSalienceBundle = null
  latestSalienceBundleRequest++
  salienceRatingRequestIds.clear()
  wireRadialContextRequestIds.clear()
  currentDailyNotePopover = null
  clearTagLensState()
  writeZoomBlockIdToUrl(null)
  teardownEditorClaim()
}

function openTasks(): void {
  if (!store || sourceSelect.value !== 'CELL_LIVE') return
  const saved = returnToTasks(centerPanesController.state.activePaneId) ? taskReturn : null
  switchToTagLens('', true)
  if (saved) tagOrigin = saved.origin
  void refreshTagLens('', true, saved?.view)
}

async function refreshTagLens(
  rawName: string, tasks = false, taskRestore?: TagLensOpenBlockDetail['taskView'],
): Promise<void> {
  const name = tasks ? '' : normalizeTagName(rawName)
  if (name == null) return
  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    setTagLens({
      tagName: name,
      tasks,
      status: 'error',
      blocks: [],
      error: 'Open a live cell source to read tagged blocks.',
    })
    rerenderCurrentSource()
    return
  }

  const requestId = ++latestTagLensRequest
  const graphId = currentGraphId
  setTagLens({
    tagName: name,
    tasks,
    taskRestore,
    status: 'loading',
    blocks: currentTagLens?.tagName === name ? currentTagLens.blocks : [],
  })
  rerenderCurrentSource()
  try {
    const index = graphIndex()
    const blocks = tasks
      ? await loadTaskBlocks(passageReader(store.contract), graphId, id => index.entry(id))
      : await loadTagLensBlocks(passageReader(store.contract), graphId, name)
    if (
      requestId !== latestTagLensRequest ||
      graphId !== currentGraphId ||
      sourceSelect.value !== 'CELL_LIVE' ||
      currentTagLens?.tagName !== name
    ) {
      return
    }
    setTagLens({
      tagName: name,
      tasks,
      taskRestore,
      status: 'ready',
      blocks,
    })
    rerenderCurrentSource()
    ok(tasks ? `${blocks.length} tasks` : `#${name}: ${blocks.length} tagged block${blocks.length === 1 ? '' : 's'}`)
  } catch (e) {
    if (
      requestId !== latestTagLensRequest ||
      graphId !== currentGraphId ||
      sourceSelect.value !== 'CELL_LIVE' ||
      currentTagLens?.tagName !== name
    ) {
      return
    }
    setTagLens({
      tagName: name,
      tasks,
      status: 'error',
      blocks: [],
      error: e instanceof Error ? e.message : String(e),
    })
    rerenderCurrentSource()
    report({ what: tasks ? msg('Could not load tasks') : `Couldn't read the blocks tagged #${name}.`,
      work: NOTHING_CHANGED, next: tasks ? msg('Refresh tasks') : "Select the tag again.", error: e, log: `lens read error for ${tasks ? 'tasks' : name}` })
  }
}

function handleTagIntent(rawName: string, origin: string): void {
  const name = normalizeTagName(rawName)
  if (!name) return
  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    report({ what: `Couldn't open the tag #${name}.`, work: NOTHING_CHANGED, next: "Wait for the workspace to connect, then select the tag again.", error: `${origin}: open a CELL_LIVE source before selecting #${name}` })
    return
  }
  switchToTagLens(name)
  rerenderCurrentSource()
  ok(`${origin}: loading #${name}`)
  void refreshTagLens(name)
}

function openZoteroSourceFromArtifact(
  artifactId: string,
  zoteroKey = zoteroKeyFromArtifactId(artifactId),
  origin = 'zotero source',
): void {
  const key = zoteroKey.trim()
  const sourceArtifactId = artifactId.trim() || artifactIdFromZoteroKey(key)
  if (!sourceArtifactId || !key) {
    report({ what: "Couldn't open that Zotero source.", work: NOTHING_CHANGED, next: "Open it from the sidebar.", error: `${origin}: Zotero source requires an artifact id or key.` })
    return
  }
  retireRivals('zotero')
  setInspectorSelection({
    kind: 'artifact',
    graphId: currentGraphId,
    artifactId: sourceArtifactId,
    label: sourceArtifactId,
    section: 'artifacts',
  })
  currentZoteroSourceSurface = {
    graphId: currentGraphId,
    artifactId: sourceArtifactId,
    zoteroKey: key,
    status: 'idle',
    item: null,
    annotations: [],
    incomingWires: [],
    promotedAnnotationKeys: new Set(),
  }
  rerenderCurrentSource()
  void refreshZoteroSource()
  ok(`${origin}: opening Zotero source ${key}`)
}

async function refreshZoteroSource(detail?: ZoteroSourceBaseDetail): Promise<void> {
  const surface = currentZoteroSourceSurface
  if (!surface) return
  if (detail && (detail.artifactId !== surface.artifactId || detail.zoteroKey !== surface.zoteroKey)) return
  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    currentZoteroSourceSurface = {
      ...surface,
      status: 'error',
      error: 'Open a live cell source to load Zotero sources.',
    }
    rerenderCurrentSource()
    return
  }
  const requestId = ++latestZoteroSourceRequest
  const graphId = currentGraphId
  currentZoteroSourceSurface = { ...surface, status: 'loading', error: null }
  rerenderCurrentSource()
  try {
    const read = await loadZoteroSource(store.contract, graphId, surface.artifactId, surface.zoteroKey)
    if (
      requestId !== latestZoteroSourceRequest ||
      graphId !== currentGraphId ||
      sourceSelect.value !== 'CELL_LIVE' ||
      currentZoteroSourceSurface?.artifactId !== surface.artifactId
    ) {
      return
    }
    const latest = currentZoteroSourceSurface
    currentZoteroSourceSurface = {
      ...latest,
      status: read.item || read.notice ? 'ready' : 'error',
      item: read.item,
      annotations: read.annotations,
      incomingWires: read.incomingWires,
      connection: read.connection,
      busy: false,
      error: read.error,
    }
    // About this one source, not about the connection.
    rememberZotero(read.connection.state === 'not-found' ? { ...read.connection, state: 'ready' } : read.connection)
    rerenderCurrentSource()
  } catch (e) {
    if (
      requestId !== latestZoteroSourceRequest ||
      graphId !== currentGraphId ||
      sourceSelect.value !== 'CELL_LIVE' ||
      currentZoteroSourceSurface?.artifactId !== surface.artifactId
    ) {
      return
    }
    const latest = currentZoteroSourceSurface
    currentZoteroSourceSurface = {
      ...latest,
      status: 'error',
      busy: false,
      error: e instanceof Error ? e.message : String(e),
    }
    rerenderCurrentSource()
    report({ what: msg("Couldn't read that Zotero source."), work: NOTHING_CHANGED, next: msg('Try again.'), error: e, log: 'Zotero source read error' })
  }
}

/** The button of the page's notice: do it, then read the source again. */
async function handleZoteroSourceNotice(action: string): Promise<void> {
  const surface = currentZoteroSourceSurface
  if (!surface || surface.busy || !store) return
  currentZoteroSourceSurface = { ...surface, busy: true }
  rerenderCurrentSource()
  if (action !== 'check') await actOnZotero(store.contract, surface.graphId, action)
  if (currentZoteroSourceSurface?.artifactId === surface.artifactId) await refreshZoteroSource()
}

function handleZoteroSourceOpenTag(detail: ZoteroSourceOpenTagDetail): void {
  void shellServices.navigation.open({
    target: { kind: 'tag', graphId: currentGraphId, tagName: detail.normalizedTag || detail.tag },
    origin: 'Zotero source tag',
  })
}

function handleZoteroSourceOpenDocument(detail: ZoteroSourceOpenDocumentDetail): void {
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: detail.graphId ?? currentGraphId, documentId: detail.documentId },
    ...(detail.wire.otherBlockId ? { at: { blockId: detail.wire.otherBlockId } } : {}),
  })
}

async function handleZoteroSourcePromote(detail: ZoteroSourcePromoteAnnotationDetail): Promise<void> {
  const surface = currentZoteroSourceSurface
  if (!surface || surface.artifactId !== detail.artifactId || surface.zoteroKey !== detail.zoteroKey) return
  if (surface.promotedAnnotationKeys.has(detail.annotationKey)) return
  const activeStore = liveSidebarMutationStore('promote Zotero annotation')
  if (!activeStore) return
  const graphId = currentGraphId
  currentZoteroSourceSurface = {
    ...surface,
    promotedAnnotationKeys: new Set([...surface.promotedAnnotationKeys, detail.annotationKey]),
  }
  rerenderCurrentSource()
  try {
    const todayKey = currentTodayKey()
    await materializeZoteroSource(activeStore.contract, graphId, detail.zoteroKey)
    if (store !== activeStore || currentGraphId !== graphId || currentZoteroSourceSurface?.artifactId !== detail.artifactId) return
    await openDailyNoteByDate(todayKey)
    const targetDocumentId = dailyNoteForDate(todayKey)?.id ?? dailyNoteDocumentId(todayKey)
    if (store !== activeStore || currentGraphId !== graphId || openDocId !== targetDocumentId) {
      throw new Error('The daily note is no longer open.')
    }
    queueZoteroPromotion({
      annotationKey: detail.annotationKey,
      sourceGraphId: currentGraphId,
      targetDocumentId,
      text: detail.annotation.text ?? '',
      comment: detail.annotation.comment ?? null,
      artifactId: detail.artifactId,
      zoteroKey: detail.zoteroKey,
      citation: detail.citation,
    })
    schedulePendingZoteroPromotionDrain()
    ok(`queued Zotero annotation ${detail.annotationKey} for ${targetDocumentId}`)
  } catch (e) {
    if (currentZoteroSourceSurface?.artifactId === detail.artifactId && currentGraphId === graphId) {
      currentZoteroSourceSurface = surface
      rerenderCurrentSource()
    }
    report({ what: msg("Couldn't finish copying the passage to today's note."), work: 'not-known', next: zoteroNext(e, "Open today's note and look before you try again."), error: e, log: 'Zotero annotation promotion error' })
  }
}

function currentTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

function currentTodayKey(): string {
  return todayKeyForTimeZone(currentTimeZone())
}

function dailyNoteDocumentId(dateKey: string): string {
  return `daily-note-${dateKey}`
}

function queueZoteroPromotion(promotion: PendingZoteroPromotion): void {
  const existing = pendingZoteroPromotionsByDoc.get(promotion.targetDocumentId) ?? []
  if (existing.some(item => item.annotationKey === promotion.annotationKey && item.artifactId === promotion.artifactId)) return
  pendingZoteroPromotionsByDoc.set(promotion.targetDocumentId, [...existing, promotion])
}

function schedulePendingZoteroPromotionDrain(delayMs = 0): void {
  if (!openDocId || !pendingZoteroPromotionsByDoc.has(openDocId)) return
  const token = ++pendingZoteroPromotionDrainToken
  const run = () => {
    if (token !== pendingZoteroPromotionDrainToken) return
    void drainPendingZoteroPromotionsForOpenDoc(0)
  }
  if (delayMs > 0) {
    window.setTimeout(run, delayMs)
  } else {
    queueMicrotask(run)
  }
}

async function drainPendingZoteroPromotionsForOpenDoc(attempt: number): Promise<void> {
  const documentId = openDocId
  if (!documentId) return
  const pending = pendingZoteroPromotionsByDoc.get(documentId)
  if (!pending?.length) return

  const live = liveEditorOfDocument(currentGraphId, documentId)
  if (!live) {
    if (attempt < 20) {
      window.setTimeout(() => void drainPendingZoteroPromotionsForOpenDoc(attempt + 1), 50)
    }
    return
  }

  const activeStore = store
  const graphId = currentGraphId
  // Claim before touching the editor. Its synchronous render and the async
  // graph write can both schedule another drain of the same queue.
  pendingZoteroPromotionsByDoc.delete(documentId)
  const remaining: PendingZoteroPromotion[] = []
  for (const promotion of pending) {
    if (promotion.sourceGraphId !== graphId || promotion.targetDocumentId !== documentId ||
        graphId !== currentGraphId || openDocId !== documentId) {
      remaining.push(promotion)
      continue
    }
    const inserted = live.insertZoteroPromotion({
      text: promotion.text,
      comment: promotion.comment,
      artifactId: promotion.artifactId,
      zoteroKey: promotion.zoteroKey,
      citation: promotion.citation,
    })
    if (!inserted.applied) {
      remaining.push(promotion)
      continue
    }
    if (activeStore && sourceSelect.value === 'CELL_LIVE') {
      try {
        await createZoteroGroundingWire(activeStore.contract, graphId, {
          sourceDocumentId: documentId,
          sourceBlockId: inserted.blockId,
          targetArtifactId: promotion.artifactId,
          predicate: QUOTES_FROM_PREDICATE,
        })
      } catch (e) {
        report({ what: msg("Couldn't link the passage to its source."), work: { safe: msg('The passage is in your note.') }, next: msg('Add the link by hand if you need it.'), error: e, log: 'Zotero grounding wire error' })
      }
    }
    ok(`promoted Zotero annotation ${promotion.annotationKey} into ${documentId}`)
  }

  for (const promotion of remaining) queueZoteroPromotion(promotion)
}

function dailyNoteDateFromId(documentId: string | null): string | null {
  if (!documentId) return null
  const match = /^daily-note-(\d{4}-\d{2}-\d{2})$/.exec(documentId)
  return match ? match[1] : null
}

function dailyNoteForDate(dateKey: string): DailyNoteDocument | null {
  return currentDailyNotes.find(note => note.dateKey === dateKey) ?? null
}

function activeDailyNote(documentId = openDocId): DailyNoteDocument | null {
  if (!documentId) return null
  const explicit = currentDailyNotes.find(note => note.id === documentId)
  if (explicit) return explicit
  const dateKey = dailyNoteDateFromId(documentId)
  return dateKey
    ? { id: documentId, title: documentId, dateKey, timeZone: currentTimeZone() }
    : null
}

function dailyNoteAdjacency(note: DailyNoteDocument | null): { before: number; after: number } | null {
  if (!note) return null
  let before = 0
  let after = 0
  for (const other of currentDailyNotes) {
    if (other.id === note.id) continue
    if (other.dateKey < note.dateKey) before++
    else if (other.dateKey > note.dateKey) after++
  }
  return before === 0 && after === 0 ? null : { before, after }
}

function dailyNoteRenderState(): NonNullable<RenderWorkspaceOptions['dailyNotes']> {
  const todayKey = currentTodayKey()
  const todayDoc = dailyNoteForDate(todayKey)
  const active = activeDailyNote()
  const datesWithNotes = new Set(currentDailyNotes.map(note => note.dateKey))
  if (active) datesWithNotes.add(active.dateKey)
  const todayDocProp: DailyNoteDoc | null = todayDoc
    ? { id: todayDoc.id, updatedAt: todayDoc.updatedAt }
    : null
  return {
    todayKey,
    todayDoc: todayDocProp,
    showHomeRow: openDocId == null && currentTagLens == null && currentWorkflowPlan == null && currentZoteroSourceSurface == null && currentArtifactSurface == null,
    activeDateKey: active?.dateKey ?? null,
    activeAdjacency: dailyNoteAdjacency(active),
    dateForDocument: id => activeDailyNote(id)?.dateKey ?? null,
    datesWithNotes,
    popover: currentDailyNotePopover,
    onOpenDate: (detail: DailyNoteOpenDetail) => {
      void openDailyNoteByDate(detail.dateKey)
    },
    onCalendarAnchor: (detail: DailyNoteCalendarAnchorDetail) => {
      openDailyNotePopover(detail.anchor)
    },
    onClosePopover: () => {
      currentDailyNotePopover = null
      rerenderCurrentSource()
    },
  }
}

async function refreshDailyNotes(): Promise<void> {
  if (!store) {
    currentDailyNotes = []
    currentDailyNotePopover = null
    latestDailyNotesRequest++
    if (sourceSelect.value === 'CELL_LIVE') rerenderCurrentSource()
    return
  }
  const requestId = ++latestDailyNotesRequest
  const graphId = currentGraphId
  try {
    const notes = await loadDailyNotes(store.contract.rest, graphId)
    if (requestId !== latestDailyNotesRequest || graphId !== currentGraphId || sourceSelect.value !== 'CELL_LIVE') return
    currentDailyNotes = notes
    rerenderCurrentSource()
  } catch (e) {
    if (requestId !== latestDailyNotesRequest || graphId !== currentGraphId || sourceSelect.value !== 'CELL_LIVE') return
    currentDailyNotes = []
    report({ what: "Couldn't read your daily notes.", work: NOTHING_CHANGED, next: "Reload to try again.", error: e, log: 'daily-note projection read error' })
  }
}

function openDailyNotePopover(anchor: HTMLElement): void {
  const popoverWidth = 300
  const popoverHeight = 400
  const margin = 8
  const rect = anchor.getBoundingClientRect()
  const x = Math.min(Math.max(margin, rect.left), window.innerWidth - popoverWidth - margin)
  const y = Math.min(rect.bottom + 6, window.innerHeight - popoverHeight - margin)
  currentDailyNotePopover = {
    x,
    y,
    viewedKey: activeDailyNote()?.dateKey ?? currentTodayKey(),
  }
  rerenderCurrentSource()
}

/** Wait for the collaborative editor to mount. A user who has already moved
 * to the search field, another pane or another workspace keeps that focus. */
function focusOnEditorMount(graphId: string, documentId: string, onlyWhenEmpty = false): void {
  if (!isTauriHost()) return
  const parent = store
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  const cancel = () => controller.abort()
  const { signal } = controller
  signal.addEventListener('abort', () => clearTimeout(timeout), { once: true })
  document.addEventListener('keydown', cancel, { signal, capture: true })
  document.addEventListener('pointerdown', cancel, { signal, capture: true })
  document.addEventListener(EDITOR_STRUCTURE_CHANGE_EVENT, ((event: CustomEvent<EditorStructureChangeDetail>) => {
    if (event.detail.reason !== 'mounted' || parent !== store || graphId !== currentGraphId || documentId !== openDocId) return
    const editor = activeEditorHostElement()
    if (!editor || !event.composedPath().includes(editor)) return
    cancel()
    if (editor.documentAccess?.readOnly || editor.originalFileView?.active) return
    if (onlyWhenEmpty && editor.liveEditor?.getText() !== '') return
    if (!settingsOverlayTransition.isOpen && !documentSwitcherEl.open) editor.focusEditor()
  }) as EventListener, { signal })
}

async function openDailyNoteByDate(rawDateKey: string): Promise<void> {
  const dateKey = rawDateKey.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    report({ what: "Couldn't open a daily note for that date.", work: NOTHING_CHANGED, next: "Choose the date from the calendar.", error: `daily note date must be YYYY-MM-DD: ${rawDateKey}` })
    return
  }
  const activeStore = liveSidebarMutationStore('open daily note')
  if (!activeStore) return
  const graphId = currentGraphId
  const timeZone = currentTimeZone()
  currentDailyNotePopover = null
  try {
    ok(`opening daily note ${dateKey}...`)
    if (!dailyNoteForDate(dateKey)) {
      await refreshDailyNotes()
      if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return
    }
    const result = await ensureDailyNote(activeStore.contract.mcp, {
      graphId,
      dateKey,
      timeZone,
      existing: currentDailyNotes,
    })
    if (result.created) {
      const stillCurrent = await refreshAfterSidebarMutation(activeStore, graphId)
      if (!stillCurrent) return
    }
    if (result.created) focusOnEditorMount(graphId, result.documentId)
    await openCellDocument(result.documentId)
    if (result.created) homeActivityStore.markCreated(graphKeyFor(graphId), result.documentId)
    ok(`${result.created ? 'created and opened' : 'opened'} daily note ${dateKey}`)
  } catch (e) {
    report({ what: "Couldn't open the daily note.", work: 'not-known', next: "Look in the sidebar for the note before you try again.", error: e, log: 'daily-note open error' })
  }
}

/**
 * Appended after `loadSidebarSections` returns (master §3 Slice 8, WS3
 * §5.3) so `sidebar-documents.ts` remains a pure SPARQL projection of the
 * CURRENT life. Graph-gated on `currentParkedWork`'s own `graphId`: a
 * teardown/switch leaves `currentParkedWork` momentarily stale for the new
 * graph (its own async `refreshParkedWork` has not resolved yet), and this
 * guard is what stops a wrong-graph parked section from briefly appearing.
 */
function sidebarSectionsWithParkedWork(sections: readonly SidebarSection[], graphId: string): readonly SidebarSection[] {
  if (!currentParkedWork || currentParkedWork.graphId !== graphId) return sections
  const parked = parkedSidebarSection(currentParkedWork)
  return parked ? [...sections, parked] : sections
}

/** The document of `awaitedDocument` is in the list: open it. Called with every list read. */
function openAwaitedDocument(graphId: string): void {
  const awaited = awaitedDocument
  if (!awaited || awaited.graphId !== graphId || !store || sidebarRead?.store !== store || sidebarRead.graphId !== graphId) return
  const { documentId } = awaited
  const current = store
  if (graphIndexes.index(graphId).entries().some(entry => entry.kind === 'document' && entry.id === documentId)) {
    queueMicrotask(() => {
      if (store !== current || awaitedDocument !== awaited) return
      awaitedDocument = null
      shellAddress.follow()
      void shellServices.navigation.open({ target: { kind: 'document', graphId, documentId } })
    })
    return
  }
  // The first list may be an older copy of this browser's. Say so only when a newer one had its time to come.
  setTimeout(() => {
    if (awaitedDocument !== awaited || store !== current) return
    awaitedDocument = null
    shellAddress.follow()
    sayDocumentIsNotHere(documentId)
  }, 8_000)
}

function sayDocumentIsNotHere(documentId: string): void {
  report({ what: 'The document in this link is not in this workspace.', work: NOTHING_CHANGED, next: 'Ask whoever sent the link, or look for the document by name.', error: `no document ${documentId} in ${currentGraphId}` })
}

/** Draw the sidebar's tree from the index, with the tags last counted. */
function commitSidebarSections(graphId: string): void {
  // Document-plane pending/parked decoration (master §3 Slice 4). A pure
  // overlay — folders/artifacts/tags pass through unchanged. Every commit site
  // decorates, or every sidebar mutation would silently erase every badge.
  currentSidebarSections = sidebarSectionsWithParkedWork(
    decorateSidebarSectionsWithSourceState(
      sidebarSectionsFromEntries(graphIndexes.index(graphId).entries(), sidebarRead?.tags ?? [], openDocId, currentSidebarExpandedFolders),
      currentSourceOutboxRecords(),
    ),
    graphId,
  )
  openAwaitedDocument(graphId)
}

/** What the graph was just read as: the index has it, and the sidebar is drawn from the index, before anything else runs. */
function publishSidebarRows(activeStore: OrganismSessionStore, graphId: string, { tags, ...rows }: SidebarRows): void {
  sidebarRead = { store: activeStore, graphId, tags }
  graphIndexes.publish(graphId, graphIndexEntries(rows))
  commitSidebarSections(graphId)
}

/** The tags last counted for this graph; null when it has not been read with this store. */
function sidebarTagsRead(activeStore: OrganismSessionStore, graphId: string): readonly SidebarTag[] | null {
  return sidebarRead?.store === activeStore && sidebarRead.graphId === graphId ? sidebarRead.tags : null
}

/** The graph is left: neither the sidebar nor the index says anything of it. */
function clearSidebarTree(): void {
  currentSidebarSections = []
  if (sidebarRead) graphIndexes.clear(sidebarRead.graphId)
  sidebarRead = null
}

/**
 * Open the folders the open document sits in, by rebuilding the tree from the rows already read.
 * False when there is nothing trustworthy to rebuild from (no rows for this store and graph, or the open
 * document is not among them, as for one an agent has just created): the caller then asks the cell.
 */
function rebuildSidebarSectionsFromCache(): boolean {
  if (!store || !sidebarTagsRead(store, currentGraphId) || sourceSelect.value !== 'CELL_LIVE') return false
  if (openDocId && graphEntry(openDocId)?.kind !== 'document') return false
  commitSidebarSections(currentGraphId)
  currentSidebarStatus = 'ready'
  currentSidebarError = ''
  return true
}

async function refreshSidebarSectionsNow(): Promise<boolean> {
  if (!store) {
    clearSidebarTree()
    currentSidebarStatus = 'idle'
    currentSidebarError = ''
    latestSidebarRequest++
    if (documentSwitcherEl.open) refreshDocumentSwitcherRows()
    if (sourceSelect.value === 'CELL_LIVE') rerenderCurrentSource()
    return false
  }
  const activeStore = store
  const requestId = ++latestSidebarRequest
  const graphId = currentGraphId
  const endSpan = perfSpan('sidebar.refresh')
  /** Where this read's rows came from (the span says so: a bench can see which reader drew the tree). */
  let readFrom: 'workspace' | 'projection' | 'none' = 'none'
  // A refresh of a list already on screen does not blank it or announce itself: the status flips to
  // 'loading' honestly, but the render waits for the answer. Only a first load renders the spinner.
  const hadSections = currentSidebarSections.length > 0
  currentSidebarStatus = 'loading'
  currentSidebarError = ''
  if (sourceSelect.value === 'CELL_LIVE' && !hadSections) rerenderCurrentSource()
  try {
    const stale = (): boolean => (
      requestId !== latestSidebarRequest
      || store !== activeStore
      || graphId !== currentGraphId
      || sourceSelect.value !== 'CELL_LIVE'
    )
    const tree = await readyWorkspaceTree(activeStore, graphId)
    if (stale()) return false
    let rows: SidebarRows
    const tagsDrawn = sidebarTagsRead(activeStore, graphId) ?? []
    const treeRows = tree?.rows(sourceOutboxRecordsOf(activeStore, graphId)) ?? null
    if (tree && treeRows) {
      readFrom = 'workspace'
      // The tree is the workspace (workspace-tree.ts): a read of what the page holds, drawn at once with the
      // tags last counted. Only the tags are asked of the projection, and the tree never waits for them.
      const openAtDraw = openDocId
      const expandedAtDraw = currentSidebarExpandedFolders
      drawWorkspaceTree(activeStore, graphId)
      const tags = await loadSidebarTags(activeStore.contract.rest, graphId).catch(() => tagsDrawn)
      if (stale()) return false
      // The rows as they are now: the workspace may have moved while the tags were counted.
      const now = tree.rows(sourceOutboxRecordsOf(activeStore, graphId)) ?? treeRows
      rows = { ...now, tags }
      if (
        openDocId === openAtDraw
        && currentSidebarExpandedFolders === expandedAtDraw
        && JSON.stringify(tags) === JSON.stringify(tagsDrawn)
        && treeRowsSignature(now) === treeRowsSignature(treeRows)
      ) {
        // Already on screen as drawn above: nothing to draw twice.
        void refreshVisitorOwnership(activeStore, graphId)
        return true
      }
    } else {
      rows = await loadSidebarRows(activeStore.contract.rest, graphId)
      readFrom = 'projection'
      // The workspace arrived while the projection was being asked: it is the tree from now on, and this
      // answer's rows may already be older. Its tags are kept.
      const arrived = stale() ? null : workspaceTreeOf(activeStore, graphId)?.rows(sourceOutboxRecordsOf(activeStore, graphId)) ?? null
      if (arrived) {
        rows = { ...arrived, tags: rows.tags }
        readFrom = 'workspace'
      }
    }
    if (stale()) return false
    // Drawn AFTER the answer with the document open NOW, not the one open when the queries began.
    publishSidebarRows(activeStore, graphId, rows)
    currentSidebarStatus = 'ready'
    currentSidebarError = ''
    void refreshVisitorOwnership(activeStore, graphId)
    // Membership pruning belongs to SourceMirrorRuntime.importCompleteMirror,
    // where it is causally tied to one verified complete source epoch. A
    // sidebar projection can be an older local epoch while another client has
    // just created or recreated a document; treating that view as deletion
    // authority races positive incarnation-bearing snapshot testimony.
    if (documentSwitcherEl.open) refreshDocumentSwitcherRows()
    rerenderCurrentSource()
    return true
  } catch (e) {
    if (
      requestId !== latestSidebarRequest
      || store !== activeStore
      || graphId !== currentGraphId
      || sourceSelect.value !== 'CELL_LIVE'
    ) return false
    // Keep the last authoritative projection mounted through a transient read
    // failure. Status/error remain honest while Home and Browse preserve the
    // resource face and offer the existing refresh intent.
    currentSidebarStatus = 'error'
    currentSidebarError = e instanceof Error ? e.message : String(e)
    if (documentSwitcherEl.open) refreshDocumentSwitcherRows()
    report({ what: "Couldn't refresh the list of documents.", work: NOTHING_CHANGED, next: "The sidebar may be out of date. Reload to try again.", error: e, log: 'sidebar document-list read error' })
    return false
  } finally {
    endSpan({ rows: graphIndexes.index(graphId).entries().filter(entry => entry.kind === 'document').length, source: readFrom })
  }
}

/**
 * A block's tags changed in an editor. The counts are the engine's projection of the edit, and nothing
 * acknowledges an edit sent over the document room, so read them again after it has had time to arrive
 * (measured 0.2 s on a local cell) and once more for a slow one. Changes close together share the reads.
 * A body edit moves no workspace row, so the local copy still counts itself current and would answer with
 * the old tags: it is told the cell changed, as the workspace tree tells it for its own changes.
 */
const TAG_REREAD_DELAYS_MS = [1000, 4000]
let tagRereadTimers: number[] = []
const tagRereadNames = new Set<string>()

function scheduleTagReread(names: readonly string[]): void {
  for (const name of names) tagRereadNames.add(name)
  for (const timer of tagRereadTimers) window.clearTimeout(timer)
  const activeStore = store
  const graphId = currentGraphId
  tagRereadTimers = TAG_REREAD_DELAYS_MS.map((delay, index) => window.setTimeout(() => {
    if (!activeStore || store !== activeStore || currentGraphId !== graphId) return
    activeStore.contract.sourceMirror.authorityChanged(graphId)
    const open = currentTagLens?.tagName
    if (open && tagRereadNames.has(open)) void refreshTagLens(open)
    if (index === TAG_REREAD_DELAYS_MS.length - 1) tagRereadNames.clear()
    void rereadSidebarTags()
  }, delay))
}

/** The sidebar's tags alone, read again and drawn if they changed. */
async function rereadSidebarTags(): Promise<void> {
  const activeStore = store
  const graphId = currentGraphId
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') return
  const tags = await loadSidebarTags(activeStore.contract.rest, graphId).catch(() => null)
  const drawn = sidebarTagsRead(activeStore, graphId)
  if (!tags || !drawn || store !== activeStore || currentGraphId !== graphId) return
  if (JSON.stringify(tags) === JSON.stringify(drawn)) return
  sidebarRead = { store: activeStore, graphId, tags }
  commitSidebarSections(graphId)
  rerenderCurrentSource()
}

/**
 * Draw the tree as the workspace has it now, with the tags last counted. Nothing is asked of the cell, so a
 * change in the workspace is on screen without waiting for any answer (a read in flight, a busy cell).
 * False when the workspace is not this graph's tree yet.
 */
function drawWorkspaceTree(activeStore: OrganismSessionStore, graphId: string): boolean {
  if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return false
  const treeRows = workspaceTreeOf(activeStore, graphId)?.rows(sourceOutboxRecordsOf(activeStore, graphId)) ?? null
  if (!treeRows) return false
  publishSidebarRows(activeStore, graphId, { ...treeRows, tags: sidebarTagsRead(activeStore, graphId) ?? [] })
  currentSidebarStatus = 'ready'
  currentSidebarError = ''
  if (documentSwitcherEl.open) refreshDocumentSwitcherRows()
  rerenderCurrentSource()
  return true
}

/**
 * One sidebar read at a time. A request made while one is in flight collapses with every other such request
 * into a single re-read that starts when the first settles (and sees the state as it is then); a request
 * for another graph never waits for the first graph's read. (Previously every call started four more
 * whole-workspace queries, and only the counter discarded the late answers.)
 */
const refreshSidebarSectionsCoalesced = createCoalescedRunner(
  refreshSidebarSectionsNow,
  () => currentGraphId,
)

function refreshSidebarSections(): Promise<boolean> {
  return refreshSidebarSectionsCoalesced()
}

function liveSidebarMutationStore(action: string): OrganismSessionStore | null {
  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    report({ what: "The workspace isn't connected, so that didn't start.", work: NOTHING_CHANGED, next: "Wait for it to connect, then try again.", error: `${action}: open a CELL_LIVE source first.` })
    return null
  }
  return store
}

/**
 * The tree's source for the graph on screen (workspace-tree.ts), with the store and graph it was opened for.
 * A local cell has one; the hosted gateway does not yet (holding a workspace room open for the whole session
 * keeps a hosted cell awake, a cost nobody has measured), and reads its tree from the projection.
 */
let workspaceTree: {
  readonly tree: WorkspaceTree
  readonly store: OrganismSessionStore
  readonly graphId: string
  /** A read already waited for the first tree in vain: later reads ask the projection without waiting again. */
  waitedInVain: boolean
} | null = null
/** How long a first tree read waits for the workspace before it asks the projection instead (a cold network loss). */
const WORKSPACE_TREE_READY_MS = 4000
/** How long the tree read after this page's own write waits for the cell's workspace. */
const WORKSPACE_TREE_CATCH_UP_MS = 2000

function workspaceTreeOf(activeStore: OrganismSessionStore, graphId: string): WorkspaceTree | null {
  return workspaceTree && workspaceTree.store === activeStore && workspaceTree.graphId === graphId ? workspaceTree.tree : null
}

/** The graph's workspace tree once it has the cell's workspace; null when there is none, or it did not arrive in time. */
async function readyWorkspaceTree(activeStore: OrganismSessionStore, graphId: string): Promise<WorkspaceTree | null> {
  const held = workspaceTree
  const tree = workspaceTreeOf(activeStore, graphId)
  if (!held || !tree) return null
  if (tree.authoritative()) return tree
  if (held.waitedInVain) return null
  if (await tree.ready(WORKSPACE_TREE_READY_MS)) return tree
  held.waitedInVain = true
  return null
}

function sourceOutboxRecordsOf(activeStore: OrganismSessionStore, graphId: string): readonly SourceOutboxRecord[] {
  return activeStore.contract.sourceMirror.manager(graphId).outboxRecords()
}

/**
 * The rows to draw just after this page wrote to the workspace. A write the local copy mediates is in the
 * outbox, and is replayed on top of the tree. One that went straight to the cell (a graph with no current copy)
 * was applied before its answer came, but the room's word of it travels on another connection: the tree asks
 * the cell for its workspace once, so the read that follows has the write.
 */
async function sidebarRowsAfterOwnWrite(activeStore: OrganismSessionStore, graphId: string): Promise<SidebarRows> {
  const tree = await readyWorkspaceTree(activeStore, graphId)
  if (!tree) return loadSidebarRows(activeStore.contract.rest, graphId)
  const undelivered = sourceOutboxRecordsOf(activeStore, graphId)
    .some(record => record.status === 'pending' || record.status === 'accepted')
  if (!undelivered) {
    await Promise.race([
      tree.catchUp(),
      new Promise<void>(resolve => setTimeout(resolve, WORKSPACE_TREE_CATCH_UP_MS)),
    ])
  }
  const drawn = sidebarTagsRead(activeStore, graphId) ?? []
  const tags = await loadSidebarTags(activeStore.contract.rest, graphId).catch(() => drawn)
  const treeRows: WorkspaceTreeRows | null = tree.rows(sourceOutboxRecordsOf(activeStore, graphId))
  return treeRows ? { ...treeRows, tags } : loadSidebarRows(activeStore.contract.rest, graphId)
}

async function refreshAfterSidebarMutation(activeStore: OrganismSessionStore, graphId: string): Promise<boolean> {
  if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return false
  // File-tree operations do not mutate :ux:config. Refresh it opportunistically
  // without making local acceptance wait for an unavailable cell.
  void activeStore.refresh()
  try {
    const rows = await sidebarRowsAfterOwnWrite(activeStore, graphId)
    if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return false
    // This mutation owns a post-acceptance projection commit. Invalidate older
    // reads already queued by source-mirror phase notifications, then publish
    // the source+outbox view exactly once.
    latestSidebarRequest += 1
    publishSidebarRows(activeStore, graphId, rows)
    currentSidebarStatus = 'ready'
    currentSidebarError = ''
    await refreshVisitorOwnership(activeStore, graphId)
    // The complete source import owns absence/deletion testimony. This
    // projection is only a Surface face over that epoch plus local intents.
    if (documentSwitcherEl.open) refreshDocumentSwitcherRows()
    rerenderCurrentSource()
  } catch (error) {
    if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return false
    currentSidebarStatus = 'error'
    currentSidebarError = error instanceof Error ? error.message : String(error)
    rerenderCurrentSource()
    return false
  }
  await refreshDailyNotes()
  return store === activeStore && currentGraphId === graphId && sourceSelect.value === 'CELL_LIVE'
}

let activeDocumentTransferAbort: AbortController | null = null
let documentExportController: DocumentExportDialogController | null = null
let activeQuickClipAbort: AbortController | null = null
let quickClipRequestId = 0
let quickClipStatus: WorkspaceQuickClipStatus = 'idle'
let quickClipError = ''

function documentTransferService(activeStore: OrganismSessionStore): GardendDocumentTransferService {
  return new GardendDocumentTransferService(activeStore.contract)
}

function resetQuickClip(abort = true, rerender = true): void {
  quickClipRequestId += 1
  if (abort) activeQuickClipAbort?.abort()
  activeQuickClipAbort = null
  quickClipStatus = 'idle'
  quickClipError = ''
  if (rerender && sourceSelect.value === 'CELL_LIVE' && store) rerenderCurrentSource()
}

function handleQuickClipOpenChange(open: boolean): void {
  // Closing the popover should never leave a stale 'complete'/'error' state
  // for the next time it's opened. Don't abort a genuinely in-flight clip —
  // only clear terminal states.
  if (open) {
    // A clip that was still 'processing' when the popover was last closed
    // may have finished (or errored) in the background while hidden — the
    // close-time reset below never got a chance to fire for it. Don't show
    // that stale terminal screen now that it's opening again.
    if (quickClipStatus === 'complete' || quickClipStatus === 'error') resetQuickClip(false, true)
    return
  }
  if (quickClipStatus === 'processing') return
  resetQuickClip(false, true)
}

async function handleQuickClipRequest(detail: WorkspaceQuickClipRequestDetail): Promise<void> {
  const activeStore = liveSidebarMutationStore('quick clip')
  if (!activeStore || quickClipStatus === 'processing') return
  const graphId = currentGraphId
  const controller = new AbortController()
  activeQuickClipAbort?.abort()
  activeQuickClipAbort = controller
  const requestId = ++quickClipRequestId
  quickClipStatus = 'processing'
  quickClipError = ''
  rerenderCurrentSource()
  try {
    const transfer = documentTransferService(activeStore)
    const result = detail.kind === 'youtube'
      ? await transfer.importYouTubeClip(graphId, detail.url, { signal: controller.signal })
      : await transfer.importWebClip(graphId, detail.url, { signal: controller.signal })
    if (
      requestId !== quickClipRequestId
      || store !== activeStore
      || currentGraphId !== graphId
      || sourceSelect.value !== 'CELL_LIVE'
    ) return
    homeActivityStore.markCreated(graphKeyFor(graphId), result.documentId)
    if (!(await refreshAfterSidebarMutation(activeStore, graphId))) return
    if (requestId !== quickClipRequestId) return
    quickClipStatus = 'complete'
    quickClipError = ''
    rerenderCurrentSource()
    const warnings = result.warnings.length > 0 ? ` (${result.warnings.join('; ')})` : ''
    ok(`clipped ${detail.kind === 'youtube' ? 'YouTube transcript' : 'web page'} into ${result.documentId}${warnings}`)
  } catch (error) {
    if (requestId !== quickClipRequestId) return
    if (error instanceof Error && error.name === 'AbortError') {
      quickClipStatus = 'idle'
      quickClipError = ''
    } else {
      quickClipStatus = 'error'
      quickClipError = error instanceof Error ? error.message : String(error)
      report({ what: "Couldn't finish the clip.", work: 'not-known', next: "Check the sidebar before you clip it again.", error: quickClipError, log: 'quick clip error' })
    }
    if (store === activeStore && currentGraphId === graphId && sourceSelect.value === 'CELL_LIVE') {
      rerenderCurrentSource()
    }
  } finally {
    if (activeQuickClipAbort === controller) activeQuickClipAbort = null
  }
}

async function createDocumentImportFolders(
  activeStore: OrganismSessionStore,
  graphId: string,
  files: readonly File[],
  directoryMode: boolean,
): Promise<Map<string, string>> {
  const folderIds = new Map<string, string>()
  const directoryPaths = directoryMode
    ? Array.from(new Set(files.flatMap(file => {
        const parts = documentImportDirectoryParts(file)
        return parts.map((_, index) => parts.slice(0, index + 1).join('/'))
      }))).sort((left, right) => left.split('/').length - right.split('/').length || left.localeCompare(right))
    : []

  // Match Garden's flat multi-file behavior: group one import gesture under a
  // dated folder, while a single file remains at the graph root.
  if (!directoryMode && files.length > 1) {
    const now = new Date()
    const name = `Imports ${now.toLocaleDateString(localeSource.get(), { month: 'short', day: 'numeric', year: 'numeric' })}`
    const { folderId } = await createSidebarFolder(activeStore.contract.mcp, {
      graphId,
      name,
      parentId: null,
      section: 'documents',
    })
    folderIds.set('', folderId)
    currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders).add(folderId)
    return folderIds
  }

  for (const path of directoryPaths) {
    const parts = path.split('/').filter(Boolean)
    const name = parts.at(-1)
    if (!name) continue
    const parentPath = parts.slice(0, -1).join('/')
    const parentId = parentPath ? folderIds.get(parentPath) ?? null : null
    const { folderId } = await createSidebarFolder(activeStore.contract.mcp, {
      graphId,
      name,
      parentId,
      section: 'documents',
    })
    folderIds.set(path, folderId)
    currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders).add(folderId)
  }
  return folderIds
}

async function importDocumentsFromSidebar(): Promise<void> {
  const activeStore = liveSidebarMutationStore('import documents')
  if (!activeStore) return
  if (activeDocumentTransferAbort) {
    activeDocumentTransferAbort.abort()
    return
  }

  const kind = await pickDocumentImportKind()
  if (!kind) {
    ok('document import cancelled')
    return
  }
  const files = await pickDocumentFiles({ directory: kind === 'folder' })
  if (!files || files.length === 0) {
    ok('document import cancelled')
    return
  }
  await runDocumentImport(activeStore, files, kind === 'folder')
}

/**
 * Shared upload body for both the button-triggered picker flow
 * (importDocumentsFromSidebar) and drag-and-drop (handleSidebarFileDrop) —
 * everything from "files are in hand" through create-folders/upload/refresh/
 * error-handling. directoryMode only matters for the folder-structure picker
 * flow; a drag-and-drop of loose files is always treated as a flat batch
 * (Garden's own "group under a dated Imports folder" behavior for >1 file
 * already lives in createDocumentImportFolders and applies here too).
 */
async function runDocumentImport(
  activeStore: OrganismSessionStore,
  files: readonly File[],
  directoryMode: boolean,
): Promise<void> {
  if (store !== activeStore || sourceSelect.value !== 'CELL_LIVE') return

  const graphId = currentGraphId
  const controller = new AbortController()
  activeDocumentTransferAbort = controller
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || activeDocumentTransferAbort !== controller) return
    event.preventDefault()
    controller.abort()
    ok('cancelling document import…')
  }
  window.addEventListener('keydown', cancelOnEscape)

  try {
    ok(`preparing ${files.length} document${files.length === 1 ? '' : 's'} for ${graphId}…`)
    const folderIds = await createDocumentImportFolders(activeStore, graphId, files, directoryMode)
    const transfer = documentTransferService(activeStore)
    const result = await transfer.uploadFiles(graphId, files, {
      signal: controller.signal,
      parentIdForFile: file => {
        const path = documentImportDirectoryParts(file).join('/')
        return folderIds.get(path) ?? folderIds.get('') ?? null
      },
      onFileStart: (file, index, total) => {
        ok(`importing ${index + 1}/${total}: ${file.name} — press Escape to cancel`)
      },
      onProgress: (file, progress) => {
        const pct = progress.percent === undefined ? '' : ` ${Math.round(progress.percent)}%`
        ok(`${progress.message ?? `importing ${file.name}`}${pct} — press Escape to cancel`)
      },
    })

    if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return
    await refreshAfterSidebarMutation(activeStore, graphId)
    if (result.cancelled) {
      ok(documentUploadSummary(result))
      return
    }
    if (result.failed.length > 0) {
      report({ what: "Some files weren't imported.", work: { safe: "Your existing documents were not changed." }, next: "Check the sidebar, then import the missing files again.", error: documentUploadSummary(result) })
      return
    }
    if (result.succeeded.length === 1) {
      await openCellDocument(result.succeeded[0].documentId)
    }
    ok(documentUploadSummary(result))
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      ok('document import cancelled')
    } else {
      report({ what: "The import didn't finish.", work: 'not-known', next: "Some files may have arrived. Check the sidebar before you import again.", error: e, log: 'document import error' })
    }
  } finally {
    window.removeEventListener('keydown', cancelOnEscape)
    if (activeDocumentTransferAbort === controller) activeDocumentTransferAbort = null
  }
}

/**
 * Drag-and-drop entry point. Scoped to loose files dropped directly onto the
 * sidebar — NOT recursive folder drops (reading a dropped folder's contents
 * needs the async DataTransferItem.webkitGetAsEntry() directory-walking API,
 * a separate, larger piece of work; OG has this, this pass doesn't). Files
 * dropped from within a folder in the OS file picker still arrive as loose
 * files here (the browser only exposes directory structure for entries the
 * *drag source* explicitly marks as directories), so this covers the
 * overwhelmingly common "drag a few files in" case.
 */
async function handleSidebarFileDrop(fileList: FileList): Promise<void> {
  const activeStore = liveSidebarMutationStore('drop import')
  if (!activeStore) return
  if (activeDocumentTransferAbort) {
    ok('an import is already in progress — press Escape to cancel it first')
    return
  }
  const files = Array.from(fileList)
  if (files.length === 0) return
  await runDocumentImport(activeStore, files, false)
}

async function importArtifactAsDocument(
  artifactId: string,
  title: string,
  parentId: string | null,
): Promise<void> {
  const activeStore = liveSidebarMutationStore('import artifact')
  if (!activeStore) return
  const graphId = currentGraphId
  const controller = new AbortController()
  activeDocumentTransferAbort?.abort()
  activeDocumentTransferAbort = controller
  try {
    ok(`importing artifact "${title}"…`)
    const result = await documentTransferService(activeStore).importArtifact(graphId, artifactId, {
      title,
      parentId,
      readOnly: false,
      signal: controller.signal,
      onProgress: progress => {
        const pct = progress.percent === undefined ? '' : ` ${Math.round(progress.percent)}%`
        ok(`${progress.message ?? `importing artifact "${title}"`}${pct}`)
      },
    })
    if (!(await refreshAfterSidebarMutation(activeStore, graphId))) return
    await openCellDocument(result.documentId)
    ok(`imported artifact "${title}" as editable document (${result.documentId})`)
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') ok('artifact import cancelled')
    else report({ what: "Couldn't turn that file into a document.", work: { safe: "The original file was not changed." }, next: "Check the sidebar before you try again.", error: e, log: 'artifact import error' })
  } finally {
    if (activeDocumentTransferAbort === controller) activeDocumentTransferAbort = null
  }
}

function openDocumentExport(documentId: string, title: string): void {
  const activeStore = liveSidebarMutationStore('export document')
  if (!activeStore) return
  documentExportController?.destroy()
  documentExportController = attachDocumentExportDialog(exportDialogEl, documentTransferService(activeStore))
  void documentExportController.open({
    graphId: currentGraphId,
    documentId,
    title,
  })
}

async function createDocumentFromSidebar(
  title: string,
  parentId: string | null = null,
  options: { readonly serverNamed?: boolean } = {},
): Promise<void> {
  const activeStore = liveSidebarMutationStore('create document')
  if (!activeStore) return
  const graphId = currentGraphId
  let createdDocumentId: string | null = null
  ok('creating document...')
  await runMobileFileMutation({
    action: 'create-document',
    graphId,
    label: title,
    store: activeStore,
    perform: async () => {
      const created = await createSidebarDocument(activeStore.contract.mcp, {
        graphId,
        title,
        parentId,
        ...(options.serverNamed ? { serverNamed: true } : {}),
      })
      createdDocumentId = created.documentId
      if (parentId) {
        currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
        currentSidebarExpandedFolders.add(parentId)
      }
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the new document could be checked.')
      }
      focusOnEditorMount(graphId, created.documentId)
      await openCellDocument(created.documentId)
      homeActivityStore.markCreated(graphKeyFor(graphId), created.documentId)
    },
    isReflected: () => Boolean(
      createdDocumentId
      && graphEntry(createdDocumentId)?.title === title,
    ),
    reflectedMessage: 'The new document is present in the current files.',
    notReflectedMessage: 'Garden did not return the new document in the refreshed file list.',
  }, 'created document', 'create document error')
}

async function createWorkflowFromSidebar(title: string, parentId: string | null = null): Promise<void> {
  const activeStore = liveSidebarMutationStore('create workflow')
  if (!activeStore) return
  const graphId = currentGraphId
  let createdDocumentId: string | null = null
  ok(`creating workflow "${title}"...`)
  await runMobileFileMutation({
    action: 'create-document',
    graphId,
    label: title,
    store: activeStore,
    perform: async () => {
      const created = await createSidebarWorkflow(activeStore.contract.mcp, { graphId, title, parentId })
      createdDocumentId = created.documentId
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the new workflow could be checked.')
      }
      openWorkflowDocument(created.documentId)
      homeActivityStore.markCreated(graphKeyFor(graphId), created.documentId)
    },
    isReflected: () => Boolean(createdDocumentId && graphEntry(createdDocumentId)?.title === title),
    reflectedMessage: `${title} is present in the current files.`,
    notReflectedMessage: `Garden did not return ${title} in the refreshed file list.`,
  }, `created workflow "${title}"`, 'create workflow error')
}

async function createWhiteboardFromSidebar(title: string, parentId: string | null = null): Promise<void> {
  const activeStore = liveSidebarMutationStore('create whiteboard')
  if (!activeStore) return
  const graphId = currentGraphId
  let createdDocumentId: string | null = null
  ok(`creating whiteboard "${title}"...`)
  await runMobileFileMutation({
    action: 'create-document',
    graphId,
    label: title,
    store: activeStore,
    perform: async () => {
      const created = await createSidebarWhiteboard(activeStore.contract.mcp, { graphId, title, parentId })
      createdDocumentId = created.documentId
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the new whiteboard could be checked.')
      }
      openWhiteboardDocument(created.documentId)
      homeActivityStore.markCreated(graphKeyFor(graphId), created.documentId)
    },
    isReflected: () => Boolean(createdDocumentId && graphEntry(createdDocumentId)?.title === title),
    reflectedMessage: `${title} is present in the current files.`,
    notReflectedMessage: `Garden did not return ${title} in the refreshed file list.`,
  }, `created whiteboard "${title}"`, 'create whiteboard error')
}

async function createFolderFromSidebar(
  name: string,
  parentId: string | null = null,
  section: 'documents' | 'artifacts' = 'documents',
): Promise<void> {
  const activeStore = liveSidebarMutationStore('create folder')
  if (!activeStore) return
  const graphId = currentGraphId
  let createdFolderId: string | null = null
  ok(`creating folder "${name}"...`)
  await runMobileFileMutation({
    action: 'create-folder',
    graphId,
    label: name,
    store: activeStore,
    perform: async () => {
      const created = await createSidebarFolder(activeStore.contract.mcp, { graphId, name, parentId, section })
      createdFolderId = created.folderId
      currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
      if (parentId) currentSidebarExpandedFolders.add(parentId)
      currentSidebarExpandedFolders.add(created.folderId)
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the new folder could be checked.')
      }
    },
    isReflected: () => Boolean(
      createdFolderId
      && graphEntry(createdFolderId)?.title === name,
    ),
    reflectedMessage: `${name} is present in the current files.`,
    notReflectedMessage: `Garden did not return ${name} in the refreshed file list.`,
  }, `created folder "${name}"`, 'create folder error')
}

async function moveDocumentFromSidebar(
  documentId: string,
  title: string,
  parentId: string | null,
  order: number | null = null,
): Promise<void> {
  const activeStore = liveSidebarMutationStore('move document')
  if (!activeStore) return
  const graphId = currentGraphId
  ok(`moving document "${documentId}"...`)
  await runMobileFileMutation({
    action: 'move',
    graphId,
    nodeId: documentId,
    label: title,
    store: activeStore,
    perform: async () => {
      await moveSidebarDocument(activeStore.contract.mcp, { graphId, documentId, parentId, order })
      if (parentId) {
        currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
        currentSidebarExpandedFolders.add(parentId)
      }
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the document move could be checked.')
      }
    },
    isReflected: () => (graphEntry(documentId)?.parentId ?? null) === parentId,
    reflectedMessage: `${title} is in the selected location.`,
    notReflectedMessage: `Garden did not return ${title} in the selected location.`,
  }, `moved document "${title}" (${documentId})`, 'move document error')
}

async function moveFolderFromSidebar(
  folderId: string,
  label: string,
  parentId: string | null,
  order: number | null = null,
): Promise<void> {
  const activeStore = liveSidebarMutationStore('move folder')
  if (!activeStore) return
  const graphId = currentGraphId
  ok(`moving folder "${folderId}"...`)
  await runMobileFileMutation({
    action: 'move',
    graphId,
    nodeId: folderId,
    label,
    store: activeStore,
    perform: async () => {
      await moveSidebarFolder(activeStore.contract.mcp, { graphId, folderId, parentId, order })
      currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
      currentSidebarExpandedFolders.add(folderId)
      if (parentId) currentSidebarExpandedFolders.add(parentId)
      const selected = selectedNow()
      if (selected?.kind === 'folder' && selected.folderId === folderId) setInspectorSelection({ ...selected, parentId })
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the folder move could be checked.')
      }
    },
    isReflected: () => (graphEntry(folderId)?.parentId ?? null) === parentId,
    reflectedMessage: `${label} is in the selected location.`,
    notReflectedMessage: `Garden did not return ${label} in the selected location.`,
  }, `moved folder "${label}" (${folderId})`, 'move folder error')
}

async function renameDocumentFromSidebar(documentId: string, title: string): Promise<void> {
  const activeStore = liveSidebarMutationStore('rename document')
  if (!activeStore) return
  const graphId = currentGraphId
  ok(`renaming document "${documentId}"...`)
  await runMobileFileMutation({
    action: 'rename',
    graphId,
    nodeId: documentId,
    label: title,
    store: activeStore,
    perform: async () => {
      await renameSidebarDocument(activeStore.contract.mcp, { graphId, documentId, title })
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the document rename could be checked.')
      }
      const selected = selectedNow()
      if (selected?.kind === 'document' && selected.documentId === documentId) {
        setInspectorSelection({ ...selected, title })
        rerenderCurrentSource()
      }
    },
    isReflected: () => graphEntry(documentId)?.title === title,
    reflectedMessage: `${title} is the current document name.`,
    notReflectedMessage: `Garden did not return ${title} as the current document name.`,
  }, `renamed document "${documentId}" -> "${title}"`, 'rename document error')
}

async function deleteDocumentFromSidebar(documentId: string, title: string): Promise<void> {
  const activeStore = liveSidebarMutationStore('delete document')
  if (!activeStore) return
  const graphId = currentGraphId
  const wasOpen = openDocId === documentId
  ok(`deleting document "${documentId}"...`)
  await runMobileFileMutation({
    action: 'delete',
    graphId,
    nodeId: documentId,
    label: title,
    store: activeStore,
    perform: async () => {
      await deleteSidebarDocument(activeStore.contract.mcp, { graphId, documentId })
      await activeStore.contract.documentActivation.delete({
        userId: activeStore.contract.auth.userId(),
        graphId,
        documentId,
      })
      if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') {
        throw new SidebarMutationRejectedError('The workspace changed before the document deletion could be checked.')
      }
      if (wasOpen) closeOpenDocumentSurface(documentId)
      // Closing a document leaves the companion that is fixed on it. Deleting it leaves nothing to restore or save.
      const fixedOn = companions.centre?.resource
      if (fixedOn?.kind === 'document' && fixedOn.graphId === graphId && fixedOn.documentId === documentId) {
        companions = { ...companions, centre: undefined }
        rerenderCurrentSource()
      }
      // A board never sets openDocId: it is open if it is the board on screen.
      if (currentWhiteboard?.graphId === graphId && currentWhiteboard.documentId === documentId) closeWhiteboard()
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the document deletion could be checked.')
      }
    },
    isReflected: () => graphEntry(documentId) === null,
    reflectedMessage: `${title} is no longer in the current files.`,
    notReflectedMessage: `${title} is still present in the refreshed file list.`,
  }, `deleted document "${title}" (${documentId})`, 'delete document error')
}

async function renameFolderFromSidebar(folderId: string, name: string): Promise<void> {
  const activeStore = liveSidebarMutationStore('rename folder')
  if (!activeStore) return
  const graphId = currentGraphId
  ok(`renaming folder "${folderId}"...`)
  await runMobileFileMutation({
    action: 'rename',
    graphId,
    nodeId: folderId,
    label: name,
    store: activeStore,
    perform: async () => {
      await renameSidebarFolder(activeStore.contract.mcp, { graphId, folderId, name })
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the folder rename could be checked.')
      }
      const selected = selectedNow()
      if (selected?.kind === 'folder' && selected.folderId === folderId) {
        setInspectorSelection({ ...selected, label: name })
        rerenderCurrentSource()
      }
    },
    isReflected: () => graphEntry(folderId)?.title === name,
    reflectedMessage: `${name} is the current folder name.`,
    notReflectedMessage: `Garden did not return ${name} as the current folder name.`,
  }, `renamed folder "${folderId}" -> "${name}"`, 'rename folder error')
}

async function deleteFolderFromSidebar(folderId: string, label: string): Promise<void> {
  const activeStore = liveSidebarMutationStore('delete folder')
  if (!activeStore) return
  const graphId = currentGraphId
  ok(`deleting folder "${folderId}"...`)
  await runMobileFileMutation({
    action: 'delete',
    graphId,
    nodeId: folderId,
    label,
    store: activeStore,
    perform: async () => {
      await deleteSidebarFolder(activeStore.contract.mcp, { graphId, folderId, cascade: false })
      if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') {
        throw new SidebarMutationRejectedError('The workspace changed before the folder deletion could be checked.')
      }
      currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
      currentSidebarExpandedFolders.delete(folderId)
      if (currentSidebarSelectedId === folderId) currentSidebarSelectedId = null
      const selected = selectedNow()
      if (selected?.kind === 'folder' && selected.folderId === folderId) setInspectorSelection(null)
      if (!(await refreshAfterSidebarMutation(activeStore, graphId))) {
        throw new SidebarMutationRejectedError('The workspace changed before the folder deletion could be checked.')
      }
    },
    isReflected: () => graphEntry(folderId) === null,
    reflectedMessage: `${label} is no longer in the current files.`,
    notReflectedMessage: `${label} is still present in the refreshed file list.`,
  }, `deleted folder "${label}" (${folderId})`, 'delete folder error')
}

function handleSidebarNodeOpen(detail: SidebarNodeDetail): void {
  if (detail.node.kind === 'tag') {
    const name = detail.id.startsWith('tag:') ? detail.id.slice('tag:'.length) : detail.node.label
    void shellServices.navigation.open({ target: { kind: 'tag', graphId: currentGraphId, tagName: name }, origin: 'sidebar tag' })
    return
  }
  if (detail.node.kind === 'folder' && filesVisible()) {
    // Opening a folder opens the place, whatever was born in it (one tree); the tree shows where you are (expanded, not toggled shut).
    setSidebarFolderExpanded(detail.id, true)
    void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId, folderId: detail.id } })
    return
  }
  if (detail.node.kind === 'folder') {
    // Retained mechanics: the folder EXPANSION toggle and the sidebar's own
    // highlight-reflection id (currentSidebarSelectedId feeds sidebar.selectedId —
    // the bus SelectedObject cannot carry it). These stay HERE and must run BEFORE
    // the publish to match the old mutate-then-render order.
    toggleSidebarFolder(detail.id)
    currentSidebarSelectedId = detail.id
    // sidebar →drivesSelection→ inspector is now installed by the edge-interpreter:
    // publishing the SelectedFolder (same shape as the old stamp, matching
    // selectionForSidebarNode) makes face:inspector.reflect write
    // the selection + rerender — net one rerender, preserved.
    // NOTE (deferred-handler pattern): the publish is inline here (shell-owned)
    // while the reflect is edge-driven — so this coupling depends on the
    // sidebar→inspector edge existing in config; GARDEN_DEFAULT ships it, and I8
    // validates face existence but NOT publisher/reflector pairing, so a config
    // that dropped the edge would silently stop folder clicks reaching the inspector.
    selectionBus.publishFrom('face:sidebar', {
      kind: 'folder',
      graphId: currentGraphId,
      folderId: detail.id,
      label: detail.node.label,
      parentId: detail.node.parentId ?? null,
      section: detail.node.section === 'artifacts' ? 'artifacts' : 'documents',
    })
    return
  }
  if (detail.node.kind === 'artifact') {
    // A file opens in the Files pane by its type (PDF original viewer, image preview, else download) when the cell
    // serves Files; Zotero items and cells older than the contract keep the artifact view.
    if (!isZoteroSourceId(detail.id) && filesVisible()) {
      void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId, itemId: detail.id } })
      return
    }
    void shellServices.navigation.open({
      target: { kind: 'artifact', graphId: currentGraphId, artifactId: detail.id },
      view: { faceId: NAVIGATION_FACE.artifact, params: { node: detail.node } },
    })
    return
  }
  // master §3 Slice 8 (WS3 §5.3 REPAIR, C-D26). A parked row is
  // `kind:'document'` (it IS a document, from a previous life) but its
  // destination is the parked-work face, never an editor — keyed on
  // `section`, not on the `parked:` id prefix, because a prefix is a
  // string convention and a section is the model. This branch MUST
  // precede the `kind === 'document'` fallthrough below, or the shell
  // would call `prepareDocumentIntent` with `parked:{recoveryKey}` as
  // though it were a real document id (R22).
  if (detail.node.section === 'parked') {
    void shellServices.navigation.open({
      target: { kind: 'place', place: 'parked-work', graphId: currentGraphId, itemId: parkedRecoveryKeyOf(detail.id) },
    })
    return
  }
  if (detail.node.kind !== 'document') {
    ok(`sidebar node "${detail.node.label}" selected (no opener wired for kind=${detail.node.kind ?? 'document'})`)
    return
  }
  if (detail.node.documentKind === 'workflow') {
    placeReturn = null
    void shellServices.navigation.open({
      target: { kind: 'document', graphId: currentGraphId, documentId: detail.id },
      view: { faceId: NAVIGATION_FACE.workflowPlan },
    })
    return
  }
  if (detail.node.documentKind === 'whiteboard') {
    placeReturn = null
    void shellServices.navigation.open({
      target: { kind: 'document', graphId: currentGraphId, documentId: detail.id },
      view: { faceId: NAVIGATION_FACE.whiteboard },
    })
    return
  }
  currentSidebarSelectedId = null
  placeReturn = null
  // A click is stronger than hover/focus. Promote the same delayed intent
  // before navigation reaches the asynchronous render/provider boundary.
  prepareDocumentIntent(currentGraphId, detail.id, 'intent')
  // sidebar →navigatesTo→ editor is now installed by the edge-interpreter: the
  // open intent flows through sidebarOpenEmitter → face:sidebar.toResource →
  // face:editor.navigate → navigation.open → openDocumentFromShell({graphId: currentGraphId,
  // documentId}). For a same-graph cell-mode sidebar click that is observationally
  // equal to the old openCellDocument(detail.id): openDocumentFromShell's extra
  // sourceSelect.value/cellGraphId.value writes are same-value (DOM setters, no
  // event), its EMPORIUM_LIVE guard is false in cell mode, and startCellMode never
  // fires (store non-null AND graphId === currentGraphId). The one path they do
  // NOT share — openDocumentFromShell's `zot-` prefix branch → openZoteroSourceFromArtifact
  // — is unreachable from here: zotero items arrive as kind:'artifact' (handled
  // above), never as a document-kind node with a zot- id.
  sidebarOpenEmitter.emit({ documentId: detail.id })
}

function toggleSidebarFolder(folderId: string): void {
  currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
  if (currentSidebarExpandedFolders.has(folderId)) {
    currentSidebarExpandedFolders.delete(folderId)
  } else {
    currentSidebarExpandedFolders.add(folderId)
  }
  reflectSidebarExpansionState()
}

function setSidebarFolderExpanded(folderId: string, expanded: boolean): void {
  currentSidebarExpandedFolders = new Set(currentSidebarExpandedFolders)
  if (expanded) {
    currentSidebarExpandedFolders.add(folderId)
  } else {
    currentSidebarExpandedFolders.delete(folderId)
  }
  reflectSidebarExpansionState()
}

function openArtifactFromSidebar(artifactId: string, node?: SidebarNode | null): void {
  if (isZoteroSourceId(artifactId)) {
    openZoteroSourceFromArtifact(artifactId, zoteroKeyFromArtifactId(artifactId), 'sidebar artifact')
    return
  }
  const label = node?.label ?? artifactId
  retireRivals('artifact')
  setInspectorSelection({
    kind: 'artifact',
    graphId: currentGraphId,
    artifactId,
    label,
    parentId: node?.parentId ?? null,
    section: 'artifacts',
    mimeType: node?.mimeType ?? null,
    fileType: node?.fileType ?? null,
    status: node?.status ?? null,
    ingestedDocumentId: node?.ingestedDocumentId ?? null,
  })
  const surface: CurrentArtifactSurface = {
    graphId: currentGraphId,
    artifactId,
    title: label,
    mimeType: node?.mimeType ?? null,
    fileType: node?.fileType ?? null,
    artifactStatus: node?.status ?? null,
    ingestedDocumentId: node?.ingestedDocumentId ?? null,
    status: 'idle',
    previewUrl: null,
    editorOpen: false,
    editorPrompt: '',
    editorGenerationTarget: 'version',
    editorGenerating: false,
    editorGenerationError: null,
    historyOpen: false,
    historyStatus: 'idle',
    historyRevisions: [],
    historyRestoringRevisionId: null,
  }
  currentArtifactSurface = surface
  rerenderCurrentSource()
  refreshArtifactPreview({ graphId: currentGraphId, artifactId })
  ok(`opened artifact "${label}" (${artifactId})`)
}

function handleSidebarNodeToggle(detail: SidebarNodeDetail): void {
  if (detail.node.kind !== 'folder') return
  toggleSidebarFolder(detail.id)
  rerenderCurrentSource()
}

/** Apply the backend-free tree's drop intent through the same gardend mutation
 * adapters used by the Move commands. The component owns only hover geometry;
 * graph writes and refresh policy remain shell effects. */
function handleSidebarNodeDrop(detail: SidebarNodeDropDetail): void {
  const mutation = resolveSidebarDrop(currentSidebarSections, detail)
  if (!mutation) return
  const { source, parentId, order } = mutation
  const visitor = activeVisitor()
  if (visitor) {
    const refusal = visitorDropRefusal(detail, graphEntry, currentGraphId, visitor, parentId, visitorOwnedIds())
    if (refusal) { placeNoticeLazy().say(refusal, 'info'); ok(`visitor: ${refusal}`); return }
  }
  if (hostedViewerGraph()) {
    const refusal = viewerDropRefusal()
    placeNoticeLazy().say(refusal, 'info')
    ok(`viewer: ${refusal}`)
    return
  }

  // One tree: a drag may carry a file or cross kinds. The Files commands move files and say, in words, what an older cell cannot do yet.
  const kind = source.kind === 'artifact' ? 'artifact' : source.kind === 'document' ? 'document' : 'folder'
  const shell = filesShell?.visible() ? filesShell : null
  if (shell && kind !== 'folder') {
    const refusal = shell.explainMove(kind, source.id, parentId)
    if (refusal) { placeNoticeLazy().say(refusal, 'error'); logFailure(refusal); return }
  }
  if (source.kind === 'artifact') {
    if (!shell) return
    void shell.moveInto([{ kind: 'artifact', id: source.id }], parentId).then(result => {
      if (result.message) placeNoticeLazy().say(result.message, result.ok ? 'info' : 'error')
    })
    return
  }
  if (source.kind === 'folder') {
    void moveFolderFromSidebar(source.id, source.label, parentId, order)
  } else {
    void moveDocumentFromSidebar(source.id, source.label, parentId, order)
  }
}

function sidebarNodeContainsActive(node: SidebarNode, activeId: string | null): boolean {
  if (!activeId) return false
  if (node.id === activeId) return true
  return (node.children ?? []).some((child) => sidebarNodeContainsActive(child, activeId))
}

function reflectSidebarExpansionState(): void {
  function reflectNode(node: SidebarNode): SidebarNode {
    const children = (node.children ?? []).map(reflectNode)
    if (node.kind !== 'folder') {
      return children.length > 0 ? { ...node, children } : node
    }
    return {
      ...node,
      expanded: currentSidebarExpandedFolders.has(node.id) || children.some((child) => sidebarNodeContainsActive(child, openDocId)),
      children,
    }
  }

  currentSidebarSections = currentSidebarSections.map((section) => ({
    ...section,
    nodes: (section.nodes ?? []).map(reflectNode),
  }))
}

function selectionForSidebarNode(detail: SidebarActionDetail): SelectedObject | null {
  const node = detail.node
  if (!node || !detail.nodeId) return null
  switch (node.kind) {
    case 'folder':
      return {
        kind: 'folder',
        graphId: currentGraphId,
        folderId: detail.nodeId,
        label: node.label,
        parentId: node.parentId ?? null,
        section: node.section === 'artifacts' ? 'artifacts' : 'documents',
      }
    case 'artifact':
      return {
        kind: 'artifact',
        graphId: currentGraphId,
        artifactId: detail.nodeId,
        label: node.label,
        parentId: node.parentId ?? null,
        section: 'artifacts',
        mimeType: node.mimeType ?? null,
        fileType: node.fileType ?? null,
        status: node.status ?? null,
        ingestedDocumentId: node.ingestedDocumentId ?? null,
      }
    case 'tag':
      return { kind: 'tag', graphId: currentGraphId, tagName: node.label, id: detail.nodeId }
    case 'document':
    case undefined:
      return {
        kind: 'document',
        graphId: currentGraphId,
        documentId: detail.nodeId,
        title: node.label,
        parentId: node.parentId ?? null,
        section: 'documents',
      }
    default:
      return { kind: node.kind, graphId: currentGraphId, id: detail.nodeId, label: node.label }
  }
}

/** A public Sophia's visitor (gardend public mode, no owner key), or null. */
function activeVisitor(): VisitorState | null {
  return activeSelfHostSession()?.visitor ?? null
}

/** The hosted graph is shared with this account as a Viewer: it opens read-only everywhere (see viewer-mode). */
function hostedViewerGraph(graphId: string = currentGraphId): boolean {
  if (deploymentConfig.mode !== 'hosted') return false
  const key = graphKeyFor(graphId)
  return hostedGraphs.find(graph => hostedGraphKey(graph) === key)?.role === 'viewer'
}

/** By graph key: an owner's graph and the account's own graph with the same id are probed apart. */
const viewerRoomsChecked = new Set<string>()

/**
 * A Viewer's rooms need a cell engine that admits Viewers. A refused WebSocket shows the browser no status, so read
 * the cell's `/health` (as the gateway does) once per graph, and say in words that it is not there yet.
 */
async function announceViewerRooms(graphId: string): Promise<void> {
  const gateway = hostedContractForOwner(currentGraphOwner)?.gateway
  const key = graphKeyFor(graphId)
  if (!gateway || viewerRoomsChecked.has(key)) return
  viewerRoomsChecked.add(key)
  const support = await probeViewerRooms(() => gateway.getJson(graphId, '/health'))
  if (support !== 'unsupported' || currentGraphId !== graphId) return
  placeNoticeLazy().say(msg('sharing.viewerRoomsUnsupported'), 'info')
  ok(`viewer: the cell of ${graphId} does not admit Viewer rooms yet`)
}

/** The documents gardend records as this visitor's (`get_workspace` rows' `extra.createdBy`), by graph. */
let visitorOwned: { graphId: string; ids: ReadonlySet<string> } = { graphId: '', ids: new Set() }

function visitorOwnedIds(graphId: string = currentGraphId): ReadonlySet<string> {
  return visitorOwned.graphId === graphId ? visitorOwned.ids : new Set()
}

/** Ask gardend which documents of the open workspace are this visitor's; re-render when that changes. */
async function refreshVisitorOwnership(activeStore: OrganismSessionStore, graphId: string): Promise<void> {
  const fence = activeVisitor()?.fence
  if (!fence || fence.graphId !== graphId) return
  try {
    // The folder's documents, every depth: each row says whose it is (`createdBy`).
    const workspace = await activeStore.contract.rawMcp.callTool('get_workspace', {
      graphId,
      folderId: fence.folderId,
      depth: 16,
      limit: 1000,
    })
    const ids = ownedDocumentIds(workspace, fence.account)
    const before = visitorOwned.graphId === graphId ? visitorOwned.ids : null
    visitorOwned = { graphId, ids }
    if (!before || before.size !== ids.size || [...ids].some(id => !before.has(id))) rerenderCurrentSource()
  } catch (error) {
    report({ what: "Couldn't tell which notes are yours.", work: NOTHING_CHANGED, next: "Reload to try again.", error: error, log: 'visitor: could not read which notes are yours' })
  }
}

/** The visitors' folder's name, as the tree shows it. */
function visitorFolderLabel(visitor: VisitorState): string {
  const folderId = visitor.fence?.folderId
    ?? activeSelfHostSession()?.descriptor.public?.visitorFolders.find(folder => folder.graphId === currentGraphId)?.folderId
  const label = folderId ? graphEntry(folderId)?.title : null
  return label ? `“${label}”` : 'the visitors\' folder'
}

function handleSidebarAction(detail: SidebarActionDetail, proposedDocumentTitle = ''): void {
  const viewerRefusal = hostedViewerGraph() ? viewerSidebarRefusal(detail) : null
  if (viewerRefusal) {
    placeNoticeLazy().say(viewerRefusal, 'info')
    ok(`viewer: ${viewerRefusal}`)
    return
  }
  const actionStore = store
  const actionGraph = currentGraphKey()
  const visitor = activeVisitor()
  const canFinishCreation = () => store === actionStore && currentGraphKey() === actionGraph && !hostedViewerGraph()
  if (visitor) {
    const refusal = visitorSidebarRefusal(detail, graphEntry, currentGraphId, visitor, visitorFolderLabel(visitor), visitorOwnedIds())
    if (refusal) {
      placeNoticeLazy().say(refusal, 'info')
      ok(`visitor: ${refusal}`)
      return
    }
    if (detail.action === 'new-document' && visitor.fence) {
      const folderId = visitor.fence.folderId
      void promptForText({
        get title() { return msg('New note') },
        get message() { return msg('dialog.visitorNote', { name: visitorFolderLabel(visitor) }) },
        value: proposedDocumentTitle,
        get placeholder() { return msg('Untitled note') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name || !canFinishCreation()) return
        void createDocumentFromSidebar(name, folderId, { serverNamed: true })
      })
      return
    }
  }
  switch (detail.action) {
    case 'refresh':
      if (
        currentMobileFileOperation?.state === 'indeterminate'
        && currentMobileFileOperation.graphId === currentGraphId
      ) {
        void recoverMobileFileOperation({
          operationId: currentMobileFileOperation.id,
          action: 'reconcile',
        })
      } else {
        void refreshSidebarSections()
      }
      // A cell that could not be asked whether it serves Files is asked again on an explicit refresh.
      if (filesClient && filesDiscovery.state(filesClient, currentGraphId).status === 'error') filesDiscovery.invalidate()
      return
    case 'node-menu':
      showSidebarNodeMenu(detail)
      return
    case 'rename':
      if (detail.proposedLabel !== undefined) {
        const selection = selectionForSidebarNode(detail)
        const proposedLabel = detail.proposedLabel.trim()
        if (!selection || !proposedLabel) return
        if (selection.kind === 'document') {
          const documentId = selectedDocumentId(selection)
          if (!documentId || proposedLabel === selectedDocumentTitle(selection, documentId)) return
          void renameDocumentFromSidebar(documentId, proposedLabel)
        } else if (selection.kind === 'folder') {
          const folderId = selectedFolderId(selection)
          if (!folderId || proposedLabel === selectedFolderTitle(selection, folderId)) return
          void renameFolderFromSidebar(folderId, proposedLabel)
        }
        return
      }
      // Desktop/context surfaces still use the command-owned prompt.
      // Mobile Browse sends a validated proposedLabel and takes the branch above.
      {
        const selection = selectionForSidebarNode(detail)
        const commandId = selection?.kind === 'document'
          ? 'document.rename'
          : selection?.kind === 'folder'
            ? 'folder.rename'
            : null
        if (!commandId) return
        void shellCommandRegistry.exec(commandId, buildCommandContext({
          selection,
          origin: `sidebar rename: ${detail.nodeId ?? 'unknown node'}`,
        }))
        return
      }
    case 'move':
    case 'delete': {
      const selection = selectionForSidebarNode(detail)
      const commandId = selection?.kind === 'document'
        ? `document.${detail.action}`
        : selection?.kind === 'folder'
          ? `folder.${detail.action}`
          : null
      if (!commandId) return
      void shellCommandRegistry.exec(commandId, buildCommandContext({
        selection,
        origin: `sidebar ${detail.action}: ${detail.nodeId ?? 'unknown node'}`,
      }))
      return
    }
    case 'new-document':
      void promptForText({
        get title() { return msg('New Document') },
        get message() { return msg('Name the document to create in this graph.') },
        value: proposedDocumentTitle,
        get placeholder() { return msg('Untitled document') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name || !canFinishCreation()) return
        void createDocumentFromSidebar(name)
      })
      return
    case 'new-workflow':
      void promptForText({
        get title() { return msg('New Workflow') },
        get message() { return msg('Name the workflow. You and Sophia write its plan together.') },
        get placeholder() { return msg('Untitled workflow') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name) return
        void createWorkflowFromSidebar(name)
      })
      return
    case 'new-whiteboard':
      void promptForText({
        get title() { return msg('New Whiteboard') },
        get message() { return msg('Name the whiteboard. You and Sophia draw on it together.') },
        get placeholder() { return msg('Untitled whiteboard') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name) return
        void createWhiteboardFromSidebar(name)
      })
      return
    case 'new-folder':
      void promptForText({
        get title() { return msg('New Folder') },
        get message() { return msg('Name the folder to create in this graph.') },
        get placeholder() { return msg('Folder name') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name) return
        void createFolderFromSidebar(name)
      })
      return
    case 'upload':
      void importDocumentsFromSidebar()
      return
  }
}

function buildCommandContext(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    selection: shellServices.context.get('selection'),
    graphId: currentGraphId,
    documentId: activeTextDocumentId(),
    rightPanelMode: currentRightPanel,
    posture: 'application',
    leafId: hostEl.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')?.leafHosts()?.activeLeafId() ?? null,
    ...overrides,
  }
}

/** F2 always targets Garden's active document, never a transient inspector object. */
function buildDocumentShortcutContext(): CommandContext {
  const documentId = openDocId
  const node = documentId ? graphEntry(documentId) : null
  return buildCommandContext({
    selection: documentId
      ? {
          kind: 'document',
          graphId: currentGraphId,
          documentId,
          title: node?.title ?? documentId,
          parentId: node?.parentId ?? null,
          section: 'documents',
        }
      : null,
    origin: 'keyboard shortcut',
  })
}

function commandOrigin(ctx: CommandContext, fallback: string): string {
  const origin = ctx.origin
  return typeof origin === 'string' && origin.length > 0 ? origin : fallback
}

let commandMenuContext: CommandContext | null = null

function menuHasEnabledItem(entries: readonly MenuEntry[]): boolean {
  return entries.some((entry) => !('type' in entry) && entry.disabled !== true)
}

function selectedDocumentId(selection: SelectedObject | null): string | null {
  if (selection?.kind !== 'document') return null
  return typeof selection.documentId === 'string' ? selection.documentId : null
}

function selectedDocumentTitle(selection: SelectedObject | null, fallback: string): string {
  if (!selection || selection.kind !== 'document') return fallback
  return typeof selection.title === 'string' && selection.title.length > 0 ? selection.title : fallback
}

function selectedFolderId(selection: SelectedObject | null): string | null {
  if (selection?.kind !== 'folder') return null
  return typeof selection.folderId === 'string' ? selection.folderId : null
}

function selectedFolderTitle(selection: SelectedObject | null, fallback: string): string {
  if (!selection || selection.kind !== 'folder') return fallback
  return typeof selection.label === 'string' && selection.label.length > 0 ? selection.label : fallback
}

function selectedParentId(selection: SelectedObject | null): string | null {
  if (!selection) return null
  return typeof selection.parentId === 'string' && selection.parentId.length > 0 ? selection.parentId : null
}

function selectedSection(selection: SelectedObject | null): 'documents' | 'artifacts' {
  return selection?.section === 'artifacts' ? 'artifacts' : 'documents'
}

function isDocumentSectionFolder(selection: SelectedObject | null): boolean {
  // One tree: when the cell lets a folder hold anything, every folder takes a new document.
  return selection?.kind === 'folder' && (selectedSection(selection) === 'documents' || filesShell?.anyFolder() === true)
}

function selectedArtifactId(selection: SelectedObject | null): string | null {
  if (selection?.kind !== 'artifact') return null
  return typeof selection.artifactId === 'string' ? selection.artifactId : null
}

function selectedArtifactTitle(selection: SelectedObject | null, fallback: string): string {
  if (!selection || selection.kind !== 'artifact') return fallback
  return typeof selection.label === 'string' && selection.label.length > 0 ? selection.label : fallback
}

function showSidebarNodeMenu(detail: SidebarActionDetail): void {
  const selection = selectionForSidebarNode(detail)
  sidebarMenuKeys = (detail.nodes ?? (detail.node ? [detail.node] : [])).flatMap(node =>
    node.kind === 'folder' || node.kind === 'document' || node.kind === 'artifact' ? [`${node.kind}:${node.id}`] : [])
  const ctx = buildCommandContext({
    selection,
    origin: detail.nodeId ? `sidebar node menu: ${detail.nodeId}` : 'sidebar node menu',
  })
  const entries = objectMenuEntries(shellCommandRegistry, ctx)
  if (!menuHasEnabledItem(entries)) {
    ok(`sidebar action: node-menu${detail.nodeId ? ` for ${detail.nodeId}` : ''} (no available commands)`)
    return
  }

  commandMenuContext = ctx
  commandMenuEl.items = entries
  commandMenuEl.show(
    {
      x: typeof detail.clientX === 'number' ? detail.clientX : 240,
      y: typeof detail.clientY === 'number' ? detail.clientY : 96,
    },
    'top-left',
  )
}

function showBreadcrumbDocumentMenu(x: number, y: number): void {
  if (!openDocId) return
  const node = graphEntry(openDocId)
  const selection: SelectedObject = {
    kind: 'document',
    graphId: currentGraphId,
    documentId: openDocId,
    title: node?.title ?? openDocId,
    parentId: node?.parentId ?? null,
    section: 'documents',
  }
  const ctx = buildCommandContext({ selection, origin: 'top-bar breadcrumb menu' })
  const entries = objectMenuEntries(shellCommandRegistry, ctx)
  if (!menuHasEnabledItem(entries)) {
    ok('breadcrumb action: document-menu (no available commands)')
    return
  }
  commandMenuContext = ctx
  commandMenuEl.items = entries
  commandMenuEl.show({ x, y }, 'top-left')
}

const shellCommandRegistry = shellServices.commands
const RIGHT_PANEL_COMMAND_SPECS = [
  {
    panel: 'chat',
    get label() { return msg('Toggle Chat Panel') },
    icon: 'message-circle',
    keywords: ['chat', 'assistant', 'ai', 'panel', 'sidebar'],
  },
  {
    panel: 'wires',
    get label() { return msg('Toggle Wires Panel') },
    icon: 'git-branch',
    keywords: ['wires', 'connections', 'graph', 'links', 'panel'],
  },
  {
    panel: 'graph',
    get label() { return msg('Toggle Graph Panel') },
    icon: 'network',
    shortcut: COMMAND_SHORTCUTS['panel.toggle.graph'],
    keywords: ['graph', 'map', 'workspace', 'connections', 'panel'],
  },
  {
    panel: 'comments',
    get label() { return msg('Toggle Comments Panel') },
    icon: 'message-square',
    keywords: ['comments', 'annotations', 'notes', 'panel'],
  },
  {
    panel: 'inspector',
    get label() { return msg('Toggle Inspector Panel') },
    icon: 'panel-right',
    shortcut: COMMAND_SHORTCUTS['panel.toggle.inspector'],
    keywords: ['inspector', 'properties', 'details', 'panel'],
  },
] as const satisfies ReadonlyArray<{
  readonly panel: PanelId
  readonly label: string
  readonly icon: string
  readonly shortcut?: string
  readonly keywords: readonly string[]
}>

shellCommandRegistry.register(
  RIGHT_PANEL_COMMAND_SPECS.map((spec) => {
    const { panel, label, icon, keywords } = spec
    return {
    id: `panel.toggle.${panel}`,
    label,
    category: 'View',
    icon,
    ...('shortcut' in spec ? { shortcut: spec.shortcut } : {}),
    keywords,
    surfaces: ['palette', 'toolbar', 'shortcut'] as const,
    // A self-host offers the chat toggle only once its gardend has said it runs a Choreograph.
    ...(SELF_HOST && panel === 'chat' ? { when: () => !chatHidden() } : {}),
    run: (ctx: CommandContext) => {
      setRightPanel(
        selectRightPanel(currentRightPanel, panel),
        commandOrigin(ctx, `command: panel.toggle.${panel}`),
      )
    },
  }
  }),
)

shellCommandRegistry.register([
  {
    id: 'files.open',
    get label() { return msg('Open Files') },
    category: 'View',
    icon: 'folder',
    keywords: ['files', 'upload', 'pdf', 'images', 'folder', 'attachments'],
    surfaces: ['palette'] as const,
    when: () => filesVisible(),
    run: () => { void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId } }) },
  },
  {
    id: 'files.open-folder',
    get label() { return msg('Open in Files') },
    category: 'View',
    icon: 'folder',
    keywords: ['files', 'folder'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    when: () => filesVisible(),
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (folderId) void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId, folderId } })
    },
  },
  {
    id: 'files.open-trash',
    get label() { return msg('Open Trash') },
    category: 'View',
    icon: 'trash',
    keywords: ['trash', 'restore', 'deleted', 'bin'],
    surfaces: ['palette'] as const,
    when: () => filesVisible(),
    run: () => {
      if (!filesVisible()) return
      void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId } })
      void filesShell?.openTrash()
    },
  },
])

/** "Open <app>", for every app that this page has listed. A command is there while its app is, and not on the app itself. */
function addAppCommands(apps: readonly { readonly id: string; readonly icon?: string }[]): void {
  const added = apps.filter(app => !shellCommandRegistry.get(`app.open.${app.id}`))
  if (added.length === 0) return
  const row = (id: string): AppRow | undefined => deskRows.find(candidate => candidate.id === id)
  shellCommandRegistry.register(added.map(({ id, icon }) => ({
    id: `app.open.${id}`,
    get label() { return msg('Open {app}', { app: localizeLabel(row(id)?.label ?? sophiaApp(id).label) }) },
    category: 'Go',
    icon: icon ?? 'layers',
    keywords: ['app', 'switch', 'open', id],
    surfaces: ['palette'] as const,
    when: () => { const app = row(id); return app !== undefined && !app.unavailable && id !== (currentApp ?? 'garden') },
    run: () => { const app = row(id); if (app) openApp(app) },
  })))
}
addAppCommands(APP_ENTRIES)

/** An open document has edits that its workspace has not confirmed. */
function editsUnsaved(): boolean {
  return [...editorClaims.values()].some(({ provider }) => {
    const activation = provider.activation?.get()
    return activation ? activation.phase === 'offline-dirty' || activation.durability === 'pending' || activation.durability === 'failed' : false
  })
}

shellCommandRegistry.register([
  {
    id: 'app.switcher',
    get label() { return msg('Switch app…') },
    category: 'Go',
    icon: 'layers',
    shortcut: COMMAND_SHORTCUTS['app.switcher'],
    keywords: ['app', 'switch', 'launcher'],
    surfaces: ['palette', 'shortcut'] as const,
    run: () => {
      exitZenMode()
      // The palette gives the focus back as it closes, which would close the list again. And if the palette was opened
      // in the meantime, the list must not come up over it and take the keyboard.
      requestAnimationFrame(() => { if (!documentSwitcherEl.open) hostEl.querySelector<MnTopBar>('mn-top-bar')?.openApps() })
    },
  },
  {
    id: 'settings.open',
    get label() { return msg('Open Settings') },
    category: 'Go',
    icon: 'settings',
    keywords: ['settings', 'preferences', 'account'],
    surfaces: ['palette'] as const,
    run: () => navigateToSettings(),
  },
  {
    id: 'home.open',
    get label() { return msg('Go to Home') },
    category: 'Go',
    icon: 'home',
    keywords: ['home', 'start', 'recent'],
    surfaces: ['palette'] as const,
    when: () => sourceSelect.value === 'CELL_LIVE' && store !== null,
    run: () => {
      switchApp('garden')
      void shellServices.navigation.open({ target: { kind: 'place', place: 'home', graphId: currentGraphId } })
    },
  },
  {
    id: 'theme.toggle',
    get label() { return msg('Change between light and dark') },
    category: 'View',
    icon: 'moon',
    keywords: ['theme', 'dark', 'light', 'appearance'],
    surfaces: ['palette'] as const,
    run: () => toggleTheme(),
  },
  {
    id: 'account.sign-out',
    get label() { return msg('Sign out') },
    category: 'Account',
    icon: 'log-out',
    keywords: ['sign out', 'log out', 'account'],
    surfaces: ['palette'] as const,
    when: () => hostedAuthSession !== null || activeSelfHostSession()?.auth === 'cloudflare-access',
    run: async () => {
      if (editsUnsaved() && !(await confirmAction({
        title: msg('Sign out with edits not yet saved?'),
        message: msg('Some edits have not reached the workspace yet. If you sign out now, they may be lost.'),
        confirmText: msg('Sign out'),
      }))) return
      const selfHost = activeSelfHostSession()
      if (selfHost) selfHost.signOut()
      else await settingsAction(currentShellContext(), { sectionId: 'account', actionId: 'sign-out' }, '', '')
    },
  },
])

shellCommandRegistry.register([
  {
    id: 'view.zen',
    get label() { return msg('Zen Mode') },
    category: 'View',
    icon: 'maximize-2',
    shortcut: COMMAND_SHORTCUTS['view.zen'],
    keywords: ['zen', 'focus', 'distraction', 'writing', 'fullscreen'],
    surfaces: ['palette', 'shortcut'] as const,
    run: () => toggleZenMode(),
  },
  {
    id: 'view.shortcuts',
    get label() { return msg('Show Keyboard Shortcuts') },
    category: 'View',
    icon: 'help-circle',
    shortcut: COMMAND_SHORTCUTS['view.shortcuts'],
    keywords: ['keyboard', 'shortcuts', 'help', 'commands'],
    surfaces: ['palette', 'shortcut'] as const,
    run: () => {
      showShortcutsDialog()
    },
  },
  {
    id: 'document.new',
    get label() { return msg('New Document') },
    category: 'Document',
    icon: 'file-text',
    shortcut: COMMAND_SHORTCUTS['document.new'],
    keywords: ['new', 'create', 'document', 'page'],
    surfaces: ['palette', 'shortcut'] as const,
    when: () => sourceSelect.value === 'CELL_LIVE' && store !== null,
    run: () => {
      void promptForText({
        get title() { return msg('New Document') },
        get message() { return msg('Name the document to create in this graph.') },
        get placeholder() { return msg('Untitled document') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name) return
        void createDocumentFromSidebar(name)
      })
    },
  },
  {
    id: 'document.open',
    get label() { return msg('Open Document') },
    category: 'Document',
    icon: 'file-text',
    shortcut: OPEN_ROW_SHORTCUT,
    keywords: ['open', 'document'],
    surfaces: ['palette', 'context'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection)
      if (!documentId) return
      void shellServices.navigation.open({ target: { kind: 'document', graphId: currentGraphId, documentId } })
    },
  },
  {
    id: 'document.open-split',
    get label() { return msg('Open in split view') },
    category: 'Document',
    icon: 'panel-left',
    keywords: ['open', 'split', 'beside', 'document'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection)
      if (!documentId) return
      prepareDocumentIntent(currentGraphId, documentId, 'intent')
      void shellServices.navigation.open({
        target: { kind: 'document', graphId: currentGraphId, documentId },
        placement: { in: 'split' },
      })
    },
  },
  ...[true, false].map(pin => ({
    id: pin ? 'document.pin' : 'document.unpin',
    get label() { return pin ? msg('Pin Document') : msg('Unpin Document') },
    category: 'Document',
    icon: pin ? 'pin' as const : 'x' as const,
    keywords: ['pin', 'favorite', 'favorites', 'document'],
    surfaces: ['context', 'palette'] as const,
    appliesTo: (selection: SelectedObject | null) => {
      const id = selectedDocumentId(selection)
      return !!id && graphEntry(id)?.kind === 'document'
        && homeActivityStore.isPinned(currentGraphKey(), id) !== pin
    },
    run: (ctx: CommandContext) => {
      const id = selectedDocumentId(ctx.selection)
      if (!id || ctx.selection?.kind !== 'document' || ctx.selection.graphId !== currentGraphId) return
      homeActivityStore.setPinned(currentGraphKey(), id, pin)
      rerenderCurrentSource()
    },
  })),
  {
    id: 'document.inspect',
    get label() { return msg('Inspect Document') },
    category: 'Document',
    icon: 'panel-right',
    keywords: ['inspect', 'details', 'document'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection)
      if (!documentId || ctx.selection?.kind !== 'document') return
      const selection = { ...ctx.selection, documentId }
      setInspectorSelection(selection)
      if (currentRightPanel !== 'inspector') {
        setRightPanel('inspector', commandOrigin(ctx, 'command: document.inspect'))
      } else {
        rerenderCurrentSource()
        ok(`${commandOrigin(ctx, 'command: document.inspect')} → inspector selected ${documentId}`)
      }
    },
  },
  {
    id: 'document.history',
    get label() { return msg('Open Version History') },
    category: 'Document',
    icon: 'clock',
    shortcut: COMMAND_SHORTCUTS['document.history'],
    keywords: ['history', 'versions', 'snapshots', 'restore', 'document'],
    surfaces: ['palette', 'context', 'shortcut'] as const,
    when: (ctx: CommandContext) => canShowHistory() && Boolean(selectedDocumentId(ctx.selection) ?? ctx.documentId),
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection) ?? ctx.documentId
      if (!documentId) return
      openDocHistory(documentId, commandOrigin(ctx, 'command: document.history'))
    },
  },
  {
    id: 'companion.history.centre',
    get label() { return msg('Version history beside the document') },
    category: 'View',
    icon: 'history',
    keywords: ['history', 'versions', 'snapshots', 'beside', 'split', 'dock'],
    surfaces: ['palette'] as const,
    when: (ctx: CommandContext) => canDockCompanion() && Boolean(ctx.documentId),
    run: ({ documentId }: CommandContext) => {
      if (documentId) dockCompanion('centre', { kind: 'document', graphId: currentGraphId, documentId })
    },
  },
  {
    id: 'companion.history.right',
    get label() { return msg('Version history under the panel') },
    category: 'View',
    icon: 'history',
    keywords: ['history', 'versions', 'snapshots', 'follow', 'panel', 'dock'],
    surfaces: ['palette'] as const,
    when: canDockCompanion,
    run: () => dockCompanion('right', { kind: 'channel', channel: 'active-document' }),
  },
  {
    id: 'document.rename',
    get label() { return msg('Rename Document') },
    category: 'Document',
    icon: 'file-text',
    shortcut: COMMAND_SHORTCUTS['document.rename'],
    keywords: ['rename', 'title', 'document'],
    surfaces: ['context', 'shortcut'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection)
      if (!documentId) return
      const currentTitle = selectedDocumentTitle(ctx.selection, documentId)
      void promptForText({
        get title() { return msg('Rename Document') },
        get message() { return msg('dialog.rename', { name: currentTitle }) },
        value: currentTitle,
        get placeholder() { return msg('Document name') },
        get confirmText() { return msg('Rename') },
      }).then((name) => {
        if (!name || name === currentTitle) return
        void renameDocumentFromSidebar(documentId, name)
      })
    },
  },
  {
    id: 'document.move',
    get label() { return msg('Move to Folder...') },
    category: 'Document',
    icon: 'folder',
    keywords: ['move', 'folder', 'document'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection)
      if (!documentId) return
      const title = selectedDocumentTitle(ctx.selection, documentId)
      const currentParentId = selectedParentId(ctx.selection)
      void pickSidebarFolder({
        title: `Move "${title}"`,
        currentParentId,
        section: 'documents',
      }).then((parentId) => {
        if (parentId === undefined || parentId === currentParentId) return
        void moveDocumentFromSidebar(documentId, title, parentId)
      })
    },
  },
  {
    id: 'document.export',
    get label() { return msg('Export Document…') },
    category: 'Document',
    icon: 'download',
    keywords: ['export', 'download', 'markdown', 'html', 'document'],
    surfaces: ['context', 'palette'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    when: (ctx: CommandContext) =>
      sourceSelect.value === 'CELL_LIVE' && Boolean(selectedDocumentId(ctx.selection) ?? ctx.documentId),
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection) ?? ctx.documentId
      if (!documentId) return
      openDocumentExport(documentId, selectedDocumentTitle(ctx.selection, documentId))
    },
  },
  {
    id: 'document.delete',
    get label() { return msg('Delete Document') },
    category: 'Document',
    icon: 'trash',
    keywords: ['delete', 'remove', 'document'],
    variant: 'danger',
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'document',
    run: (ctx: CommandContext) => {
      const documentId = selectedDocumentId(ctx.selection)
      if (!documentId) return
      const title = selectedDocumentTitle(ctx.selection, documentId)
      void confirmAction({
        get title() { return msg('Delete Document') },
        get message() { return msg('dialog.deleteDocument', { name: title }) },
        get confirmText() { return msg('Delete') },
        variant: 'danger',
      }).then((confirmed) => {
        if (!confirmed) return
        void deleteDocumentFromSidebar(documentId, title)
      })
    },
  },
  {
    id: 'folder.open',
    get label() { return msg('Open Folder') },
    category: 'Folder',
    icon: 'folder',
    keywords: ['open', 'folder', 'place'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      // Open Folder opens the place, wherever the folder was born. A cell without Files has only the tree, so there it expands.
      if (filesVisible()) {
        setSidebarFolderExpanded(folderId, true)
        void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId, folderId } })
        ok(`${commandOrigin(ctx, 'command: folder.open')} -> opened place ${folderId}`)
        return
      }
      setSidebarFolderExpanded(folderId, true)
      currentSidebarSelectedId = folderId
      setInspectorSelection(ctx.selection)
      rerenderCurrentSource()
      ok(`${commandOrigin(ctx, 'command: folder.open')} -> opened ${folderId}`)
    },
  },
  {
    id: 'folder.expand',
    get label() { return msg('Expand') },
    category: 'Folder',
    icon: 'chevron-down',
    keywords: ['expand', 'folder', 'tree'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      setSidebarFolderExpanded(folderId, true)
      currentSidebarSelectedId = folderId
      setInspectorSelection(ctx.selection)
      rerenderCurrentSource()
      ok(`${commandOrigin(ctx, 'command: folder.expand')} -> expanded ${folderId}`)
    },
  },
  {
    id: 'folder.new-document',
    get label() { return msg('New Document') },
    category: 'Folder',
    icon: 'file-text',
    keywords: ['new', 'document', 'folder'],
    surfaces: ['context'] as const,
    appliesTo: isDocumentSectionFolder,
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      const folderTitle = selectedFolderTitle(ctx.selection, folderId)
      void promptForText({
        get title() { return msg('New Document') },
        get message() { return msg('dialog.documentInFolder', { name: folderTitle }) },
        get placeholder() { return msg('Untitled document') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name) return
        void createDocumentFromSidebar(name, folderId)
      })
    },
  },
  {
    id: 'folder.new-folder',
    get label() { return msg('New Folder') },
    category: 'Folder',
    icon: 'folder',
    keywords: ['new', 'folder'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      const folderTitle = selectedFolderTitle(ctx.selection, folderId)
      const section = selectedSection(ctx.selection)
      void promptForText({
        get title() { return msg('New Folder') },
        get message() { return msg('dialog.folderInFolder', { name: folderTitle }) },
        get placeholder() { return msg('Folder name') },
        get confirmText() { return msg('Create') },
      }).then((name) => {
        if (!name) return
        void createFolderFromSidebar(name, folderId, section)
      })
    },
  },
  {
    id: 'folder.rename',
    get label() { return msg('Rename Folder') },
    category: 'Folder',
    icon: 'folder',
    keywords: ['rename', 'folder'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      const currentTitle = selectedFolderTitle(ctx.selection, folderId)
      void promptForText({
        get title() { return msg('Rename Folder') },
        get message() { return msg('dialog.rename', { name: currentTitle }) },
        value: currentTitle,
        get placeholder() { return msg('Folder name') },
        get confirmText() { return msg('Rename') },
      }).then((name) => {
        if (!name || name === currentTitle) return
        void renameFolderFromSidebar(folderId, name)
      })
    },
  },
  {
    id: 'folder.move',
    get label() { return msg('Move to Folder...') },
    category: 'Folder',
    icon: 'folder',
    keywords: ['move', 'folder'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      const title = selectedFolderTitle(ctx.selection, folderId)
      const currentParentId = selectedParentId(ctx.selection)
      const section = selectedSection(ctx.selection)
      void pickSidebarFolder({
        title: `Move "${title}"`,
        currentParentId,
        section,
        excludeIds: sidebarFolderMoveExcludeIds(graphIndex().entries(), folderId),
      }).then((parentId) => {
        if (parentId === undefined || parentId === currentParentId) return
        void moveFolderFromSidebar(folderId, title, parentId)
      })
    },
  },
  {
    id: 'folder.delete',
    get label() { return msg('Delete Folder') },
    category: 'Folder',
    icon: 'trash',
    keywords: ['delete', 'remove', 'folder'],
    variant: 'danger',
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'folder',
    run: (ctx: CommandContext) => {
      const folderId = selectedFolderId(ctx.selection)
      if (!folderId) return
      const title = selectedFolderTitle(ctx.selection, folderId)
      void confirmAction({
        get title() { return msg('Delete Folder') },
        get message() { return msg('dialog.deleteFolder', { name: title }) },
        get confirmText() { return msg('Delete') },
        variant: 'danger',
      }).then((confirmed) => {
        if (!confirmed) return
        void deleteFolderFromSidebar(folderId, title)
      })
    },
  },
  {
    id: 'artifact.open',
    get label() { return msg('Open Artifact') },
    category: 'Artifact',
    icon: 'diamond',
    shortcut: OPEN_ROW_SHORTCUT,
    keywords: ['open', 'artifact', 'file'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'artifact',
    run: (ctx: CommandContext) => {
      const artifactId = selectedArtifactId(ctx.selection)
      if (!artifactId) return
      const node: SidebarNode = {
        id: artifactId,
        label: selectedArtifactTitle(ctx.selection, artifactId),
        kind: 'artifact',
        mimeType: typeof ctx.selection?.mimeType === 'string' ? ctx.selection.mimeType : null,
        status: typeof ctx.selection?.status === 'string' ? ctx.selection.status : null,
        ingestedDocumentId: typeof ctx.selection?.ingestedDocumentId === 'string' ? ctx.selection.ingestedDocumentId : null,
      }
      void shellServices.navigation.open({
        target: { kind: 'artifact', graphId: currentGraphId, artifactId },
        view: { faceId: NAVIGATION_FACE.artifact, params: { node } },
      })
    },
  },
  {
    id: 'artifact.import-document',
    get label() { return msg('Import as Editable Document') },
    category: 'Artifact',
    icon: 'file-text',
    keywords: ['import', 'convert', 'editable', 'document', 'artifact'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'artifact',
    run: (ctx: CommandContext) => {
      const artifactId = selectedArtifactId(ctx.selection)
      if (!artifactId) return
      void importArtifactAsDocument(
        artifactId,
        selectedArtifactTitle(ctx.selection, artifactId),
        selectedParentId(ctx.selection),
      )
    },
  },
  {
    id: 'files.show-info',
    get label() { return msg('Show info') },
    category: 'Files',
    icon: 'info',
    keywords: ['info', 'get info', 'metadata', 'details', 'properties'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'document' || selection?.kind === 'folder' || selection?.kind === 'artifact',
    run: (ctx: CommandContext) => {
      const own = ctx.selection?.kind === 'document' ? `document:${selectedDocumentId(ctx.selection)}`
        : ctx.selection?.kind === 'folder' ? `folder:${selectedFolderId(ctx.selection)}` : `artifact:${selectedArtifactId(ctx.selection)}`
      // A node menu on a multi-selection shows info for all of it; the command context names only the node under the pointer.
      const keys = sidebarMenuKeys.includes(own) ? sidebarMenuKeys : [own]
      const shell = bindFilesShell()
      if (shell) shell.showInfo(keys)
    },
  },
  {
    id: 'artifact.inspect',
    get label() { return msg('Inspect Artifact') },
    category: 'Artifact',
    icon: 'panel-right',
    keywords: ['inspect', 'details', 'artifact'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => selection?.kind === 'artifact',
    run: (ctx: CommandContext) => {
      const artifactId = selectedArtifactId(ctx.selection)
      if (!artifactId) return
      currentSidebarSelectedId = artifactId
      setInspectorSelection(ctx.selection)
      if (currentRightPanel !== 'inspector') {
        setRightPanel('inspector', commandOrigin(ctx, 'command: artifact.inspect'))
      } else {
        rerenderCurrentSource()
        ok(`${commandOrigin(ctx, 'command: artifact.inspect')} -> inspector selected ${artifactId}`)
      }
    },
  },
])

shellCommandRegistry.register([
  {
    id: 'zotero.cite',
    get label() { return msg('Cite from Zotero') },
    category: 'Zotero',
    icon: 'quote',
    keywords: ['cite', 'citation', 'reference', 'source', 'paper', 'zotero'],
    surfaces: ['palette'] as const,
    when: () => zoteroPossible(zoteroConnection) && activeEditorHostElement()?.canEdit === true,
    run: () => { document.dispatchEvent(new CustomEvent('open-citation-picker')) },
  },
  {
    id: 'zotero.open-source',
    get label() { return msg('Open a Zotero source') },
    category: 'Zotero',
    icon: 'book-open',
    keywords: ['zotero', 'library', 'source', 'paper', 'notes', 'highlights', 'annotations'],
    surfaces: ['palette'] as const,
    when: () => zoteroPossible(zoteroConnection),
    run: pickZoteroSource,
  },
  {
    id: 'zotero.open-in-zotero',
    get label() { return msg('Open in Zotero') },
    category: 'Zotero',
    icon: 'external-link',
    keywords: ['zotero', 'open', 'source'],
    surfaces: ['context'] as const,
    appliesTo: (selection) => isZoteroSourceId(selectedDocumentId(selection) ?? ''),
    when: () => zoteroOpener(zoteroConnection) !== 'none',
    run: (ctx: CommandContext) => {
      const id = selectedDocumentId(ctx.selection)
      if (id) void openInZotero(`zotero://select/library/items/${zoteroKeyFromArtifactId(id)}`)
    },
  },
  {
    id: 'zotero.settings',
    get label() { return msg('Zotero connection') },
    category: 'Zotero',
    icon: 'settings',
    keywords: ['zotero', 'settings', 'connection', 'library', 'citation'],
    surfaces: ['palette'] as const,
    run: () => navigateToSettings('zotero'),
  },
])

// After the shell's own, so that an extension that takes one of their ids or keys is refused by name.
addShellExtensionCommands(
  shellCommandRegistry,
  () => document.body.dataset.organismRoute === 'extension' ? extensionPageShell : shellServices,
  [...APP_KEY_SHORTCUTS, ...EDITOR_SHORTCUTS].map(({ shortcut }) => shortcut),
)

commandMenuEl.addEventListener('mn-select', ((event: CustomEvent<MenuSelectDetail>) => {
  const detail = event.detail
  // master §3 Slice 6: the resolution menu (WS2 §6.6) reuses the SAME
  // `commandMenuEl` singleton with its OWN id vocabulary (`keep:{id}` /
  // `compose` / `copy-key`), never routed through `shellCommandRegistry`.
  if (activeResolutionMenu) {
    handleResolutionMenuSelect(activeResolutionMenu, detail.id)
    return
  }
  const base = commandMenuContext ?? buildCommandContext({ origin: 'context menu' })
  const ctx = buildCommandContext({
    ...base,
    modifiers: detail.modifiers,
    origin: commandOrigin(base, 'context menu'),
  })
  void shellCommandRegistry.exec(detail.id, ctx)
}) as EventListener)

commandMenuEl.addEventListener('mn-close', () => {
  commandMenuContext = null
  activeResolutionMenu = null
})

function documentSwitcherOrigin(): string {
  return documentSwitcherEl.scope === 'actions' ? 'command palette' : 'document switcher'
}

let latestDocumentSwitcherBlockRequest = 0
let documentSwitcherBlocksTimer: ReturnType<typeof setTimeout> | null = null
// The block-text SPARQL rides the SAME serialized MCP channel as document
// opens and sidebar loads. Firing it per keystroke queues expensive queries
// ahead of everything else and the app appears frozen (~6s/query measured on
// default_x1 before the per-document-graph fix). Debounce so only the settled
// query ever reaches the backend.
const DOCUMENT_SWITCHER_BLOCKS_DEBOUNCE_MS = 300

function documentSwitcherStatusText(scope: MnDocumentSwitcherScope): string {
  if (scope === 'actions') return ''
  if (sourceSelect.value !== 'CELL_LIVE') return msg('Open a cell graph to search documents')
  return ''
}

function refreshDocumentSwitcherRows(): void {
  const requestId = ++latestDocumentSwitcherBlockRequest
  if (documentSwitcherBlocksTimer) {
    clearTimeout(documentSwitcherBlocksTimer)
    documentSwitcherBlocksTimer = null
  }
  const scope = documentSwitcherEl.scope as MnDocumentSwitcherScope
  const sort = documentSwitcherEl.sort as MnDocumentSwitcherSort
  const query = documentSwitcherEl.query
  const ctx = buildCommandContext({ origin: documentSwitcherOrigin() })
  documentSwitcherEl.graphId = currentGraphId
  documentSwitcherEl.activeDocumentId = activeSurfaceDocumentId()
  const visitor = activeVisitor()
  documentSwitcherEl.canCreateDocument = sourceSelect.value === 'CELL_LIVE' && store !== null
    && !hostedViewerGraph() && (!visitor || visitor.fence?.graphId === currentGraphId)
    && !documentSwitcherTargetPaneId && documentSwitcherPlacement === 'active' && !documentSwitcherEl.wireMode
  documentSwitcherEl.status = 'idle'
  documentSwitcherEl.blockLimitReached = false
  documentSwitcherEl.statusText = documentSwitcherStatusText(scope)

  if (scope === 'actions') {
    documentSwitcherEl.items = []
    documentSwitcherEl.actions = documentSwitcherActionRows(shellCommandRegistry, query, ctx)
    return
  }

  documentSwitcherEl.actions = []
  const documents = documentSwitcherDocumentsFromEntries(graphIndex().entries(), currentGraphId)
  documentSwitcherEl.items = documentSwitcherItems(documents, query, scope, sort)
  // Until passages arrive only names have been matched.
  documentSwitcherEl.method = query.trim() ? documentSwitcherMethod('documents', false) : ''
  if (scope !== 'all' && scope !== 'blocks') return
  if (query.trim().length < 2) return
  if (sourceSelect.value !== 'CELL_LIVE' || !store) return

  const activeStore = store
  const graphId = currentGraphId
  documentSwitcherEl.status = 'loading'
  documentSwitcherEl.statusText = ''
  documentSwitcherBlocksTimer = setTimeout(() => {
    documentSwitcherBlocksTimer = null
    if (
      store !== activeStore ||
      currentGraphId !== graphId ||
      documentSwitcherEl.query !== query ||
      documentSwitcherEl.scope !== scope ||
      documentSwitcherEl.sort !== sort
    ) return
    const documentsById = new Map(
      documentSwitcherDocumentsFromEntries(graphIndex().entries(), graphId)
        .map((doc) => [doc.documentId ?? doc.id, doc] as const),
    )
    // Null when this device holds no verified copy: then nothing but the exact text is searched.
    const semanticHits = documentSwitcherEl.semanticEnabled && sort !== 'exact'
      ? activeStore.contract.sourceMirror.semanticSearch(graphId, query, DOCUMENT_SWITCHER_BLOCK_LIMIT)
      : null
    const semanticItems = documentSwitcherOfflineSemanticItems(semanticHits ?? [], graphId)
    void loadDocumentSwitcherBlocks(
      passageReader(activeStore.contract),
      graphId,
      query,
      sort,
      (documentId) => documentsById.get(documentId)?.label ?? null,
    )
      .then(async ({ items: lexicalBlocks, scanLimitReached }) => {
        const isStale = () =>
          requestId !== latestDocumentSwitcherBlockRequest ||
          store !== activeStore ||
          currentGraphId !== graphId ||
          documentSwitcherEl.query !== query ||
          documentSwitcherEl.scope !== scope ||
          documentSwitcherEl.sort !== sort
        if (isStale()) return
        const freshDocuments = documentSwitcherDocumentsFromEntries(graphIndex().entries(), graphId)
        const documentRows = scope === 'all'
          ? documentSwitcherItems(freshDocuments, query, 'documents', sort)
          : []
        const fused = reciprocalRankFuseDocumentSwitcherBlocks(lexicalBlocks, semanticItems)
          .map(block => ({ ...block, folderPath: documentsById.get(block.documentId)?.path }))
        const blocks = sort === 'alphabetical'
          ? [...fused].sort(compareDocumentSwitcherBlocksByName)
          : fused
        documentSwitcherEl.items = groupDocumentSwitcherResults(documentRows, blocks)
        documentSwitcherEl.blockLimitReached = scanLimitReached
          || semanticItems.length >= DOCUMENT_SWITCHER_BLOCK_LIMIT || fused.length >= DOCUMENT_SWITCHER_BLOCK_LIMIT
        documentSwitcherEl.method = documentSwitcherMethod(scope, semanticHits != null)
        documentSwitcherEl.status = 'idle'
        documentSwitcherEl.statusText = documentSwitcherStatusText(scope)

        // Stage 2 (smart only): the salience nudge rides its own graph-wide
        // scan (~1.5-2s), so RRF results render first and re-rank in place
        // when valuations land. Exact never pays for this.
        if (sort !== 'smart' || blocks.length === 0) return
        try {
          const salienceResult = (await activeStore.contract.rest.query(
            graphId,
            documentSwitcherSalienceSparql(
              graphId,
              blocks.map((block) => ({ documentId: block.documentId, blockId: block.blockId })),
            ),
          )) as { rows?: ReadonlyArray<Record<string, string>> }
          if (isStale()) return
          const nudges = documentSwitcherSalienceNudgesFromRows(salienceResult.rows ?? [])
          if (nudges.size === 0) return
          const nudgedDocuments = scope === 'all'
            ? documentSwitcherItems(
                documentSwitcherDocumentsFromEntries(graphIndex().entries(), graphId),
                query,
                'documents',
                sort,
              )
            : []
          documentSwitcherEl.items = groupDocumentSwitcherResults(
            nudgedDocuments,
            withDocumentSwitcherSalienceNudge(blocks, nudges, sort),
          )
        } catch {
          // Salience is a nudge, never a blocker: RRF order stays on failure.
        }
      })
      .catch((error) => {
        if (
          requestId !== latestDocumentSwitcherBlockRequest ||
          store !== activeStore ||
          currentGraphId !== graphId ||
          documentSwitcherEl.query !== query ||
          documentSwitcherEl.scope !== scope ||
          documentSwitcherEl.sort !== sort
        ) return
        documentSwitcherEl.status = 'error'
        documentSwitcherEl.statusText = error instanceof Error ? error.message : 'Block search failed'
      })
  }, DOCUMENT_SWITCHER_BLOCKS_DEBOUNCE_MS)
}

function openDocumentSwitcher(
  scope: MnDocumentSwitcherScope,
  query?: string,
  target: CenterPaneOpenTarget | null = null,
): void {
  // The list of apps lies above the whole page, and would stand over the palette with the keyboard.
  hostEl.querySelector<MnTopBar>('mn-top-bar')?.closeApps()
  // While visual wire mode is active, the switcher is a target picker. Hand
  // active-host ownership away from the editor first so its capture-phase
  // Enter/Escape keymap does not swallow the switcher's own keyboard controls.
  const wireTargeting = activeEditorIntegration?.wireModeLifecycle.handoffToDocumentSwitcher() ?? false
  documentSwitcherTargetPaneId = target?.paneId ?? null
  documentSwitcherPlacement = target?.placement ?? 'active'
  documentSwitcherEl.scope = wireTargeting ? 'documents' : scope
  const recalled = documentSearchRecall.begin(store, currentGraphKey(),
    scope === 'all' && query === undefined && !target && !wireTargeting && sourceSelect.value === 'CELL_LIVE',
  )
  documentSwitcherEl.query = query ?? recalled
  documentSwitcherEl.selectQueryOnOpen = Boolean(recalled)
  documentSwitcherEl.sort = 'smart'
  documentSwitcherEl.semanticEnabled = false
  documentSwitcherEl.wireMode = wireTargeting
  documentSwitcherEl.selectedIndex = 0
  refreshDocumentSwitcherRows()
  documentSwitcherEl.open = true
}

documentSwitcherEl.addEventListener('mn-document-switcher-query-change', ((event: CustomEvent<MnDocumentSwitcherQueryDetail>) => {
  documentSwitcherEl.query = event.detail.query
  documentSwitcherEl.scope = event.detail.scope
  refreshDocumentSwitcherRows()
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-scope-change', ((event: CustomEvent<MnDocumentSwitcherScopeDetail>) => {
  documentSwitcherEl.scope = event.detail.scope
  documentSwitcherEl.selectedIndex = 0
  refreshDocumentSwitcherRows()
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-sort-change', ((event: CustomEvent<MnDocumentSwitcherSortDetail>) => {
  documentSwitcherEl.sort = event.detail.sort
  refreshDocumentSwitcherRows()
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-semantic-toggle', refreshDocumentSwitcherRows)

function finishDocumentSwitcherSearch(escaped = false): void {
  documentSearchRecall.finish(store, currentGraphKey(),
    escaped && documentSwitcherEl.scope !== 'actions' ? documentSwitcherEl.query : '',
  )
  ++latestDocumentSwitcherBlockRequest
  // A timer that outlives the switcher still fires one backend query against
  // the closed element's last query — waste on the serialized channel.
  if (documentSwitcherBlocksTimer) {
    clearTimeout(documentSwitcherBlocksTimer)
    documentSwitcherBlocksTimer = null
  }
}

function resetDocumentSwitcherForGraphChange(): void {
  finishDocumentSwitcherSearch()
  documentSwitcherEl.resetForGraphChange()
  documentSwitcherTargetPaneId = null
  documentSwitcherPlacement = 'active'
}

documentSwitcherEl.addEventListener('mn-document-switcher-close', ((event: CustomEvent<{ escaped: boolean }>) => {
  finishDocumentSwitcherSearch(event.detail?.escaped)
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-new-document', ((event: CustomEvent<{
  graphId: string | null
  title: string
}>) => {
  if (!documentSwitcherEl.canCreateDocument || event.detail.graphId !== currentGraphId) return
  handleSidebarAction({ action: 'new-document' }, event.detail.title)
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-document-intent', ((
  event: CustomEvent<MnDocumentSwitcherIntentDetail>,
) => {
  prepareDocumentIntent(
    event.detail.graphId ?? currentGraphId,
    event.detail.documentId,
    'intent',
    125,
  )
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-document-intent-end', ((
  event: CustomEvent<MnDocumentSwitcherIntentDetail>,
) => {
  cancelDocumentIntent(
    event.detail.graphId ?? currentGraphId,
    event.detail.documentId,
  )
}) as EventListener)

/** Where the switcher was asked to open: the pane that asked, a new split, or the active pane. */
function documentSwitcherOpenPlacement(split = false): NonNullable<NavigationRequest['placement']> {
  if (split || documentSwitcherPlacement === 'split') return { in: 'split' }
  return documentSwitcherTargetPaneId ? { in: 'leaf', leafId: documentSwitcherTargetPaneId } : { in: 'active' }
}

documentSwitcherEl.addEventListener('mn-document-switcher-open-document', ((event: CustomEvent<MnDocumentSwitcherOpenDocumentDetail>) => {
  const detail = event.detail
  prepareDocumentIntent(
    detail.graphId ?? currentGraphId,
    detail.documentId,
    'intent',
  )
  const placement = documentSwitcherOpenPlacement()
  documentSwitcherTargetPaneId = null
  documentSwitcherPlacement = 'active'
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: detail.graphId ?? currentGraphId, documentId: detail.documentId },
    placement,
  })
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-open-document-split', ((event: CustomEvent<MnDocumentSwitcherOpenDocumentDetail>) => {
  const detail = event.detail
  prepareDocumentIntent(
    detail.graphId ?? currentGraphId,
    detail.documentId,
    'intent',
  )
  documentSwitcherTargetPaneId = null
  documentSwitcherPlacement = 'active'
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: detail.graphId ?? currentGraphId, documentId: detail.documentId },
    placement: { in: 'split' },
  })
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-open-block', ((event: CustomEvent<MnDocumentSwitcherOpenBlockDetail>) => {
  const detail = event.detail
  prepareDocumentIntent(
    detail.graphId ?? currentGraphId,
    detail.documentId,
    'intent',
  )
  const placement = documentSwitcherOpenPlacement(detail.split)
  documentSwitcherTargetPaneId = null
  documentSwitcherPlacement = 'active'
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: detail.graphId ?? currentGraphId, documentId: detail.documentId },
    at: { blockId: detail.blockId },
    placement,
  })
}) as EventListener)

documentSwitcherEl.addEventListener('mn-document-switcher-run-action', ((event: CustomEvent<MnDocumentSwitcherActionDetail>) => {
  void shellCommandRegistry.exec(
    event.detail.actionId,
    buildCommandContext({ origin: 'command palette' }),
  )
}) as EventListener)

document.addEventListener('keydown', (event) => {
  const scope = shouldOpenDocumentSwitcher(event)
  if (!scope) return
  event.preventDefault()
  event.stopPropagation()
  // Ctrl+O in the file filter continues that search across the graph.
  const fromSidebar = scope === 'all' && event.composedPath().some(node =>
    node instanceof Element && node.localName === 'mn-sidebar-panel',
  )
  openDocumentSwitcher(scope, fromSidebar ? currentSidebarSearchQuery : undefined)
}, true)

document.addEventListener('keydown', (event) => {
  if (handleLandmarkCycleShortcut(event, hostEl, document)) return
  handleRegistryDocumentShortcut(
    event,
    shellCommandRegistry,
    buildDocumentShortcutContext(),
    error => report({ what: "That keyboard command didn't finish.", work: 'not-known', next: "Check the page, then try it from the menu.", error: error, log: 'keyboard command error' }),
  )
}, true)

/**
 * Every shortcut the app has, for the Keyboard Shortcuts page: each registry
 * command with a key (whatever its surfaces; unavailable here means dimmed,
 * not hidden), the editor's keys (EDITOR_SHORTCUTS) and the app keys above.
 * A key already shown for a registry command is not listed again. `Enter` on
 * "Open" is a hint for the sidebar, not a shortcut.
 */
function shortcutCommandsFromRegistry(): MnShortcutCommand[] {
  const ctx = buildDocumentShortcutContext()
  const available = new Set(shellCommandRegistry.available(ctx).map(command => command.id))
  const fromRegistry: MnShortcutCommand[] = shellCommandRegistry
    .getAll()
    .filter(command => {
      const shortcut = command.shortcut?.trim() ?? ''
      return shortcut.length > 0 ? shortcut.toLowerCase() !== 'enter' : false
    })
    .map(command => ({
      id: command.id,
      label: command.label,
      category: command.category,
      shortcut: command.shortcut!,
      ...(command.keywords ? { keywords: command.keywords } : {}),
      ...(command.disabled || !available.has(command.id) ? { disabled: true } : {}),
    }))
  return shortcutHelpRows(fromRegistry)
}

function showShortcutsDialog(): void {
  shortcutsDialogEl.commands = shortcutCommandsFromRegistry()
  shortcutsDialogEl.show()
}

/**
 * Cmd/Ctrl+/ and nothing else, which is what cloud-1 binds. The reason is not
 * tidiness.
 *
 * A bare `?` used to open this dialog too, guarded by a check that the event
 * target was not a text field. That guard could never fire for the editor. The
 * listener below is on `document`, the editor lives inside `sh-editor-host`'s
 * shadow root, and an event crossing a shadow boundary is RETARGETED: by the
 * time it reaches `document`, `event.target` is the host element -- not
 * contenteditable, not an input -- so the guard said "not text" and the handler
 * ate the keystroke. Typing a question mark into a document was impossible; it
 * opened the help screen instead.
 *
 * `event.composedPath()[0]` sees through the boundary and would have been the
 * repair if the shortcut were wanted. It isn't: cloud-1 never bound `?`, a bare
 * printable character is a poor global accelerator in an app that is mostly a
 * text editor, and the accelerator that works from anywhere already exists. So
 * this deletes the binding rather than patching its guard.
 */
document.addEventListener('keydown', (event) => {
  if (!shouldOpenShortcutsDialog(event)) return
  event.preventDefault()
  event.stopPropagation()
  showShortcutsDialog()
}, true)

shortcutsDialogEl.addEventListener('mn-shortcut-run', ((event: CustomEvent<MnShortcutRunDetail>) => {
  const detail = event.detail
  // Editor and app-key rows describe keys; only registry commands run from here.
  if (!shellCommandRegistry.get(detail.id)) return
  const ctx = detail.id === 'document.new' || detail.id === 'document.rename'
    ? buildDocumentShortcutContext()
    : buildCommandContext({ origin: 'shortcuts dialog' })
  void shellCommandRegistry.exec(
    detail.id,
    buildCommandContext({
      ...ctx,
      origin: 'shortcuts dialog',
      modifiers: detail.modifiers,
    }),
  )
}) as EventListener)

function readZoomBlockIdFromUrl(): string | null {
  return shellAddress.get('b')
}

function writeZoomBlockIdToUrl(blockId: string | null): void {
  shellAddress.set('b', blockId)
}

function applyZoomBlockIdToLiveHost(blockId: string | null): void {
  const host = activeEditorHostElement()
  const live = host?.liveEditor
  if (!live) return
  if (blockId) {
    live.zoomIntoBlock(blockId)
  } else {
    live.zoomOut()
  }
}

function currentLiveEditor(): ShEditorHost['liveEditor'] {
  return activeEditorHostElement()?.liveEditor ?? null
}

/** The active editor, when it shows this document. For a moment after a switch it still shows the last one. */
function liveEditorOfDocument(graphId: string, documentId: string): ShEditorHost['liveEditor'] {
  return editorClaim?.graphId === graphId && editorClaim.documentId === documentId
    ? activeEditorHostElement()?.liveEditorOf(editorClaim.provider) ?? null
    : null
}

// ── Pane-header mini table of contents ───────────────────────────────────────
// The face renders; the host owns which popup is open and where the headings
// come from.
let currentTocOpenPaneId: CenterPaneId | null = null

/** The panes, each named as its document is named now: a location keeps the title it was opened with, and a rename came after. */
function currentCenterPanes(): typeof centerPanesController.projection {
  const projection = centerPanesController.projection
  return { ...projection, panes: projection.panes.map(pane => {
    if (pane.current.kind !== 'document' || pane.current.graphId !== currentGraphId) return pane
    return { ...pane, title: graphEntry(pane.current.documentId)?.title || pane.title,
      canGoBack: pane.canGoBack || returnToTasks(pane.id) }
  }) }
}

/** The folders each pane's document is filed under, for the line before its title. */
function centerPaneFolders(): ReadonlyMap<CenterPaneId, readonly PaneFolder[]> {
  const byPane = new Map<CenterPaneId, readonly PaneFolder[]>()
  for (const pane of centerPanesController.projection.panes) {
    // The tree in hand is the current graph's; say nothing about another graph's folders.
    if (pane.current.kind !== 'document' || pane.current.graphId !== currentGraphId) continue
    byPane.set(pane.id, folderPathOf(pane.current.documentId, graphEntry))
  }
  return byPane
}

/** A folder of that path: shown in Files where Files is offered, otherwise opened in the tree. */
function handlePaneFolderOpen(detail: { readonly folderId: string }): void {
  if (filesVisible()) {
    void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId, folderId: detail.folderId } })
    return
  }
  for (const folder of folderPathOf(detail.folderId, graphEntry)) setSidebarFolderExpanded(folder.id, true)
  setSidebarFolderExpanded(detail.folderId, true)
  currentSidebarSelectedId = detail.folderId
  rerenderCurrentSource()
}

function centerPaneHeadings(): ReadonlyMap<CenterPaneId, readonly LiveHeadingOutlineEntry[]> {
  const byPane = new Map<CenterPaneId, readonly LiveHeadingOutlineEntry[]>()
  for (const pane of centerPanesController.projection.panes) {
    const headings = editorHostElementForPane(pane.id)?.liveEditor?.getHeadings() ?? []
    if (headings.length > 0) byPane.set(pane.id, headings)
  }
  return byPane
}

function handleTocToggle(detail: { readonly paneId: CenterPaneId }): void {
  currentTocOpenPaneId = currentTocOpenPaneId === detail.paneId ? null : detail.paneId
  rerenderNow() // a click: answer in this frame, as before
  syncTocPopover()
}

function handleTocNavigate(detail: { readonly paneId: CenterPaneId; readonly blockId: string }): void {
  editorHostElementForPane(detail.paneId)?.liveEditor?.focusBlock(detail.blockId)
  currentTocOpenPaneId = null
  rerenderNow() // a click: answer in this frame, as before
  syncTocPopover()
}

/**
 * Promote the open dropdown into the native top layer and anchor it. The pane
 * stage sets `overflow: hidden`, so an in-flow panel is clipped at the pane
 * edge; the surface faces are plain render functions with no component
 * lifecycle, so promotion happens here after the host re-renders.
 */
function syncTocPopover(): void {
  requestAnimationFrame(() => {
    for (const wrap of hostEl.querySelectorAll<HTMLElement>('[data-toc-wrap]')) {
      const panel = wrap.querySelector<HTMLElement>('.toc-dropdown')
      const trigger = wrap.querySelector<HTMLElement>('.toc-btn')
      if (!panel) continue
      if (wrap.dataset.tocWrap === currentTocOpenPaneId && trigger) {
        showPopover(panel)
        positionPopover(trigger, panel, { placement: 'bottom', gap: 4 })
      } else {
        hidePopover(panel)
      }
    }
  })
}

// Outside pointerdown dismisses the popup, matching every other menu here.
document.addEventListener('pointerdown', (event: PointerEvent) => {
  if (currentTocOpenPaneId === null) return
  const insideToc = event.composedPath().some(
    node => node instanceof Element && node.hasAttribute('data-toc-wrap'),
  )
  if (insideToc) return
  currentTocOpenPaneId = null
  rerenderNow() // a click: answer in this frame, as before
  syncTocPopover()
})

// A structure change is typing, a caret move or a mount. The shell only follows
// typing through the heading list (TOC trigger), the graph panel
// and the bottom-bar word count, so a full render runs only when the headings
// changed (or the graph panel is open); otherwise just the count is refreshed.
const editorHeadingsChanged = createHeadingsChangeGate()
const structureRefresher = createStructureRefresher({
  graphWantsRefresh: () => currentGraphPanelViewMode === 'document' && currentRightPanel === 'graph',
  fullRender: () => rerenderCurrentSource(),
  refreshStats: () => {
    const bar = hostEl.querySelector('mn-bottom-bar') as { documentStats?: unknown } | null
    if (!bar) return
    const editor = openDocId ? liveEditorOfDocument(currentGraphId, openDocId) : null
    bar.documentStats = projectDocumentStats(editor?.getText() ?? null)
  },
})
document.addEventListener(EDITOR_STRUCTURE_CHANGE_EVENT, ((event: CustomEvent<EditorStructureChangeDetail>) => {
  // Ask the gate for every event (it tracks each editor's last heading list),
  // even those that end up not rendering.
  const headingsChanged = editorHeadingsChanged(event)
  structureRefresher.handle(event.detail?.reason ?? 'transaction', headingsChanged)
  if (event.detail?.reason === 'mounted') tellOutlinePage()
}) as EventListener)

// Scroll position, which EDITOR_STRUCTURE_CHANGE_EVENT (edits and selection) says nothing of.
document.addEventListener(EDITOR_HEADING_IN_VIEW_EVENT, publishActiveBlockSoon)

/** Reads state AT CALL TIME so the assembled bundle tracks the open doc. */
const getScope = (): EditorScope => {
  const documentId = activeSurfaceDocumentId()
  return documentId
    ? {
        app: currentApp as EditorScope['app'],
        centerMode: 'document',
        graphId: currentGraphId,
        documentId,
      }
    : NULL_EDITOR_SCOPE
}

/** One memoized pane-to-document attachment claim. */
interface EditorClaim {
  key: string
  zoomBlockId: string | null
  paneId: CenterPaneId
  graphId: string
  documentId: string
  services: EditorServices
  kernelOptions: EditorKernelOptions
  imageInserter: EditorImageInserter
  imageResolver: (src: string) => Promise<string | null>
  citationPicker: CitationPickerService
  roomLease: EditorRoomLease
  provider: ProviderHandle
  binding: EditorHostBinding
  setPickerOverlayOpen: (open: boolean) => void
}

interface ActiveEditorIntegration {
  claimKey: string
  unbindShellFeatures: () => void
  uninstallGlue: () => void
  wireModeLifecycle: OrganismWireModeLifecycle
}
let editorClaim: EditorClaim | null = null
const editorClaims = new Map<CenterPaneId, EditorClaim>()
let editorRoomPool: EditorRoomPool | null = null
let editorRoomPoolBackend: CellContract['crdt'] | null = null
let activeEditorIntegration: ActiveEditorIntegration | null = null
let currentWireBundle: WireBundle | null = null
/** Who links to the open document or board (`get_backlinks`), with the document it was read for. */
let currentBacklinks: { readonly graphId: string; readonly documentId: string; readonly rows: readonly WbBacklink[] } | null = null
let latestBacklinksRequest = 0
let currentSalienceBundle: SalienceBundle | null = null
let currentWireRadialContexts = new Map<string, WireRadialContextState>()
let currentPinnedWireBlockContexts = new Map<string, PinnedWireBlockContextState>()
let currentPinnedWireNodeContexts = new Map<string, PinnedWireBlockContextState>()
let latestSalienceBundleRequest = 0
let latestSalienceRatingRequest = 0
let latestWireRadialContextRequest = 0
let latestPinnedWireBlockContextRequest = 0
let latestPinnedWireNodeContextRequest = 0
const wireRadialContextRequestIds = new Map<string, number>()
const pinnedWireBlockContextRequestIds = new Map<string, number>()
const pinnedWireNodeContextRequestIds = new Map<string, number>()
const salienceRatingRequestIds = new Map<string, number>()

/** A minimal settable reactive binding (get/subscribe + set), no framework. */
function makeBinding(initial: EditorHostState): EditorHostBinding & { set(s: EditorHostState): void } {
  let value = initial
  const subs = new Set<(v: EditorHostState) => void>()
  return {
    get: () => value,
    subscribe(cb) {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    set(next) {
      value = next
      for (const cb of subs) cb(value)
    },
  }
}

function centerPaneDomToken(paneId: CenterPaneId): string {
  return paneId.replace(/[^a-zA-Z0-9_-]/g, '-')
}

function editorHostElementForPane(paneId: CenterPaneId): ShEditorHost | null {
  const token = centerPaneDomToken(paneId)
  const surfaceHost = hostEl.querySelector(
    `sh-editor-host[data-center-pane-host="${token}"]`,
  ) as ShEditorHost | null
  if (surfaceHost) return surfaceHost
  const center = hostEl.querySelector('sh-center-panes')
  return center?.shadowRoot?.querySelector(
    `sh-editor-host[data-center-pane-host="${token}"]`,
  ) as ShEditorHost | null
}

function activeEditorHostElement(): ShEditorHost | null {
  return editorClaim ? editorHostElementForPane(editorClaim.paneId) : null
}

function fixedEditorScope(graphId: string, documentId: string): EditorScope {
  return {
    app: currentApp as EditorScope['app'],
    centerMode: 'document',
    graphId,
    documentId,
  }
}

/**
 * Bind room ownership to the concrete shell backend. Local Vite refreshes can
 * replace that backend even when the graph id is unchanged; no attachment may
 * silently retain the retired contract.
 */
function roomPoolFor(backend: CellContract['crdt']): EditorRoomPool {
  if (editorRoomPool && editorRoomPoolBackend === backend) return editorRoomPool
  teardownEditorClaim()
  flushOpenWhiteboards()
  editorRoomPool?.destroyAll()
  // Hosted on the cloud-4 session: a closed pane's unsynced room lets go after 60 s, not 15 min (edge.md B3).
  editorRoomPool = new EditorRoomPool(backend, deploymentConfig.mode === 'hosted' && deploymentConfig.session ? { unsyncedLingerMs: 60_000 } : {})
  editorRoomPoolBackend = backend
  return editorRoomPool
}

function buildPaneEditorClaim(
  paneId: CenterPaneId,
  location: Extract<CenterPaneLocation, { kind: 'document' }>,
): EditorClaim | null {
  if (!store || location.graphId !== currentGraphId) return null
  const contract = store.contract
  const roomPool = roomPoolFor(contract.crdt)
  const key = `${paneId}::${location.graphId}::${location.documentId}`
  const existing = editorClaims.get(paneId)
  if (existing?.key === key) return existing
  teardownPaneEditorClaim(paneId)

  const claimGraphId = location.graphId
  const claimDocumentId = location.documentId
  const claimScope = () => fixedEditorScope(claimGraphId, claimDocumentId)
  const services = assembleEditorServices(contract.rest, contract.wire, claimScope, undefined, graphIndex)
  let pickerOverlayOpen = false
  const kernelOptions: EditorKernelOptions = {
    ...buildKernelOptions(services, claimScope()),
    // Typed objects D8.3: an objectEmbed block draws its object live, in an injerto; /object chooses one to embed.
    renderObjectEmbed: makeObjectEmbedRenderer(() => typedObjectReader()),
    pickObjectEmbed: () => pickTypedObject(claimGraphId),
    isOverlayOpen: () => pickerOverlayOpen,
    onTagClick: ({ name }) => void shellServices.navigation.open({
      target: { kind: 'tag', graphId: currentGraphId, tagName: name },
      origin: 'editor tag chip',
    }),
    onBlockTagsChanged: scheduleTagReread,
  }
  const imageInserter = makeEditorImageInserter(contract, claimGraphId)
  const imageResolver = makeStoredImageResolver(contract, claimGraphId)
  const citationPicker = makeCitationPickerService(contract, claimGraphId)
  const roomLease = roomPool.acquire(
    { kind: 'doc', graphId: claimGraphId, docId: claimDocumentId },
    key,
  )
  const provider = roomLease.provider
  const binding = makeBinding({
    centerMode: 'document',
    graphId: claimGraphId,
    documentId: claimDocumentId,
    status: 'ready',
    error: null,
    provider,
  })
  const claim: EditorClaim = {
    key,
    zoomBlockId: null,
    paneId,
    graphId: claimGraphId,
    documentId: claimDocumentId,
    services,
    kernelOptions,
    imageInserter,
    imageResolver,
    citationPicker,
    roomLease,
    provider,
    binding,
    setPickerOverlayOpen: (open) => { pickerOverlayOpen = open },
  }
  editorClaims.set(paneId, claim)
  return claim
}

function teardownActiveEditorIntegration(): void {
  if (!activeEditorIntegration) {
    editorClaim = null
    return
  }
  dropComments()
  activeEditorIntegration.wireModeLifecycle.uninstall()
  activeEditorIntegration.uninstallGlue()
  activeEditorIntegration.unbindShellFeatures()
  activeEditorIntegration = null
  editorClaim = null
}

function canCreateLinkedDocument(claim: EditorClaim): boolean {
  const source = graphEntry(claim.documentId)
  return store !== null && sourceSelect.value === 'CELL_LIVE' && currentGraphId === claim.graphId &&
    !hostedViewerGraph(claim.graphId) && !activeVisitor() &&
    !(source?.kind === 'document' && source.textReadOnly)
}

/** Stay in the source note. A sidebar create normally opens the target. */
async function createLinkedDocument(claim: EditorClaim, title: string) {
  const activeStore = store
  if (!activeStore || editorClaim !== claim || !canCreateLinkedDocument(claim)) {
    throw new Error('The active note changed before this link could be made.')
  }
  const graphId = claim.graphId
  // The index may have advanced while the user was deciding what to link.
  const existing = graphIndex().entries().find(entry =>
    entry.kind === 'document' && entry.title.trim().toLowerCase() === title.toLowerCase())
  if (existing) return { type: 'document' as const, id: existing.id, label: existing.title }

  const { documentId } = await createSidebarDocument(activeStore.contract.mcp, { graphId, title, parentId: null })
  homeActivityStore.markCreated(graphKeyFor(graphId), documentId)
  await refreshAfterSidebarMutation(activeStore, graphId)
  return { type: 'document' as const, id: documentId, label: title }
}

function installActiveEditorIntegration(claim: EditorClaim | null): void {
  if (!claim) {
    teardownActiveEditorIntegration()
    return
  }
  if (activeEditorIntegration?.claimKey === claim.key) {
    editorClaim = claim
    return
  }
  teardownActiveEditorIntegration()
  editorClaim = claim
  const unbindShellFeatures = shellFeatureHost.bindProvider(claim.provider, currentShellContext())
  takeComments(store!.contract, claim.graphId, claim.documentId)
  learnZotero(store!.contract, claim.graphId)
  const uninstallGlue = installWikiLinkPickerGlue({
    getEditor: (): PickerEditorHandle | null => editorHostElementForPane(claim.paneId)?.liveEditor ?? null,
    isCurrentEditor: editor => editorClaim === claim && editorHostElementForPane(claim.paneId)?.liveEditor === editor,
    getAnchorRect: () =>
      editorHostElementForPane(claim.paneId)?.liveEditor?.getOverlayAnchorRect() ?? null,
    services: claim.services,
    citation: claim.citationPicker,
    getScope: () => fixedEditorScope(claim.graphId, claim.documentId),
    onOverlayOpenChange: claim.setPickerOverlayOpen,
    restoreEditorFocus: () => editorHostElementForPane(claim.paneId)?.focusEditor(),
    ...(canCreateLinkedDocument(claim)
      ? { createLinkedDocument: (title: string) => createLinkedDocument(claim, title) }
      : {}),
  })
  const wireModeLifecycle = installOrganismWireMode({
    contract: store!.contract,
    hostId: `organism-editor:${claim.paneId}:${claim.graphId}:${claim.documentId}`,
    getHostElement: () => editorHostElementForPane(claim.paneId),
    getEditor: () => wireModeEditorFromHost(editorHostElementForPane(claim.paneId)),
    getDocumentScope: () => ({ graphId: claim.graphId, documentId: claim.documentId }),
    menu: advancedWireMenuEl,
    switcher: documentSwitcherEl,
    doc: document,
  })
  activeEditorIntegration = {
    claimKey: claim.key,
    unbindShellFeatures,
    uninstallGlue,
    wireModeLifecycle,
  }
}

function teardownPaneEditorClaim(paneId: CenterPaneId): void {
  const claim = editorClaims.get(paneId)
  if (!claim) return
  if (activeEditorIntegration?.claimKey === claim.key) teardownActiveEditorIntegration()
  claim.roomLease.release()
  editorClaims.delete(paneId)
}

function ensureEditorClaim(): EditorClaim | null {
  if (!store || !openDocId || currentTagLens || currentZoteroSourceSurface || currentArtifactSurface) {
    teardownEditorClaim()
    return null
  }
  const state = centerPanesController.state
  const panes = [state.primary, ...(state.secondary ? [state.secondary] : [])]
  const desiredPaneIds = new Set(
    panes.filter((pane) => pane.current.kind === 'document').map((pane) => pane.id),
  )
  for (const paneId of [...editorClaims.keys()]) {
    if (!desiredPaneIds.has(paneId)) teardownPaneEditorClaim(paneId)
  }
  for (const pane of panes) {
    if (pane.current.kind === 'document') buildPaneEditorClaim(pane.id, pane.current)
  }
  const active = panes.find((pane) => pane.id === state.activePaneId)
  const activeClaim = active?.current.kind === 'document'
    ? editorClaims.get(active.id) ?? null
    : null
  installActiveEditorIntegration(activeClaim)
  return activeClaim
}

/** Tear down every visible pane claim and the one active shell integration. */
function teardownEditorClaim(): void {
  teardownActiveEditorIntegration()
  for (const claim of editorClaims.values()) claim.roomLease.release()
  editorClaims.clear()
}

/** What is held of the open document's wires, or the open board's: the gutter, the inspector, the graph and the count. */
let openWires: { readonly contract: CellContractOfStore; readonly wires: DocumentWires; release(): void } | null = null

function dropWires(): void {
  openWires?.release()
  openWires = null
  currentWireBundle = null
}

function takeWires(wires: DocumentWires): void {
  // They have changed since they were first read, whoever did it, and what links here may have changed with them.
  if (currentWireBundle && currentWireBundle !== wires.bundle) rereadBacklinks(wires.graphId, wires.documentId)
  currentWireBundle = wires.bundle
  if (wires.error) {
    report({ what: "Couldn't read this document's wires.", work: NOTHING_CHANGED, next: "Open the document again to retry.", error: wires.error, log: 'wire bundle read error' })
  } else {
    rerenderCurrentSource()
  }
}

function rereadBacklinks(graphId: string, documentId: string): void {
  // A wire or a link just changed: ask the cell again rather than reuse what the reader kept.
  backlinksReader()?.forget(graphId)
  void refreshBacklinks(graphId, documentId)
}

async function refreshWireBundle(): Promise<void> {
  const graphId = currentGraphId
  // The open document, or the open board: a board's wires and backlinks are read like a document's.
  const documentId = activeSurfaceDocumentId()
  if (!store || !documentId) {
    dropWires()
    currentBacklinks = null
    currentWireRadialContexts = new Map()
    wireRadialContextRequestIds.clear()
    return
  }
  const { contract } = store
  const held = openWires
  if (held?.contract === contract && held.wires.graphId === graphId && held.wires.documentId === documentId) {
    const before = held.wires.bundle
    await held.wires.refresh()
    // Where the wires did change, `takeWires` has read the backlinks again, unless this was their first reading.
    if (openWires === held && (before === null || held.wires.bundle === before)) rereadBacklinks(graphId, documentId)
    return
  }
  rereadBacklinks(graphId, documentId)
  dropWires()
  const { wires, release } = docWiresLeafServices(contract).wires.acquire(graphId, documentId)
  const stop = wires.subscribe(() => takeWires(wires))
  openWires = { contract, wires, release() { stop(); release() } }
  if (!wires.bundle && !wires.error) return wires.ready
  // The Wires panel has read them already. Not taken at once, because taking them draws the page.
  await wires.ready
  if (openWires?.wires !== wires) return
  takeWires(wires)
  return wires.refresh()
}

async function refreshSalienceBundle(): Promise<void> {
  const graphId = currentGraphId
  const documentId = openDocId
  if (!store || !documentId) {
    currentSalienceBundle = null
    return
  }
  const requestId = ++latestSalienceBundleRequest
  try {
    const loader = makeScopedSalienceBundleLoader(store.contract.salience, getScope)
    const bundle = await loader()
    if (requestId !== latestSalienceBundleRequest || graphId !== currentGraphId || documentId !== openDocId) return
    currentSalienceBundle = bundle
    rerenderCurrentSource()
  } catch (e) {
    if (requestId !== latestSalienceBundleRequest || graphId !== currentGraphId || documentId !== openDocId) return
    currentSalienceBundle = null
    report({ what: "Couldn't read the importance ratings.", work: NOTHING_CHANGED, next: "Open the document again to retry.", error: e, log: 'salience bundle read error' })
  }
}

function setWireRadialContextState(nodeId: string, state: WireRadialContextState): void {
  currentWireRadialContexts = new Map(currentWireRadialContexts)
  currentWireRadialContexts.set(nodeId, state)
  rerenderCurrentSource()
}

function setPinnedWireBlockContextState(blockId: string, state: PinnedWireBlockContextState): void {
  currentPinnedWireBlockContexts = new Map(currentPinnedWireBlockContexts)
  currentPinnedWireBlockContexts.set(blockId, state)
  rerenderCurrentSource()
}

function clearPinnedWireBlockContextState(blockId: string): void {
  if (!currentPinnedWireBlockContexts.has(blockId)) return
  currentPinnedWireBlockContexts = new Map(currentPinnedWireBlockContexts)
  currentPinnedWireBlockContexts.delete(blockId)
  pinnedWireBlockContextRequestIds.delete(blockId)
  rerenderCurrentSource()
}

function setPinnedWireNodeContextState(id: string, state: PinnedWireBlockContextState): void {
  currentPinnedWireNodeContexts = new Map(currentPinnedWireNodeContexts)
  currentPinnedWireNodeContexts.set(id, state)
  rerenderCurrentSource()
}

function clearPinnedWireNodeContextState(id: string): void {
  if (!currentPinnedWireNodeContexts.has(id)) return
  currentPinnedWireNodeContexts = new Map(currentPinnedWireNodeContexts)
  currentPinnedWireNodeContexts.delete(id)
  pinnedWireNodeContextRequestIds.delete(id)
  rerenderCurrentSource()
}

function clearPinnedWireNodeContexts(nodeId: string): void {
  clearPinnedWireNodeContextState(`${nodeId}:source`)
  clearPinnedWireNodeContextState(`${nodeId}:target`)
}

function movePinnedWireNodeContexts(oldId: string, newId: string, swap: boolean): void {
  if (oldId === newId && !swap) return
  const next = new Map(currentPinnedWireNodeContexts)
  const nextRequestIds = new Map(pinnedWireNodeContextRequestIds)
  const pairs = swap
    ? [
        [`${oldId}:source`, `${newId}:target`],
        [`${oldId}:target`, `${newId}:source`],
      ] as const
    : [
        [`${oldId}:source`, `${newId}:source`],
        [`${oldId}:target`, `${newId}:target`],
      ] as const
  let changed = false
  for (const [from, to] of pairs) {
    if (next.has(from)) {
      next.set(to, next.get(from)!)
      next.delete(from)
      changed = true
    }
    if (nextRequestIds.has(from)) {
      nextRequestIds.set(to, nextRequestIds.get(from)!)
      nextRequestIds.delete(from)
      changed = true
    }
  }
  if (!changed) return
  currentPinnedWireNodeContexts = next
  pinnedWireNodeContextRequestIds.clear()
  for (const [key, value] of nextRequestIds) pinnedWireNodeContextRequestIds.set(key, value)
}

function pinnedDocId(graphId: string, documentId: string): string {
  return `pindoc-${graphId}-${documentId}`
}

function pinnedWireNodeId(graphId: string, wireId: string): string {
  return `pinwire-${graphId}-${wireId}`
}

function pinnedBlockId(graphId: string, documentId: string, blockId: string): string {
  return `pinblock-${graphId}-${documentId}-${blockId}`
}

function pinWireDocument(detail: WirePinDocumentRequestDetail | undefined): void {
  if (!detail) return
  const graphId = detail.graphId.trim()
  const documentId = detail.documentId.trim()
  if (!graphId || !documentId) return
  const id = pinnedDocId(graphId, documentId)
  if (currentPinnedWireDocs.some((doc) => doc.id === id)) return
  const offset = currentPinnedWireDocs.length * 18
  currentPinnedWireDocs = [
    ...currentPinnedWireDocs,
    {
      id,
      graphId,
      documentId,
      title: detail.title.trim() || documentId,
      x: 32 + offset,
      y: 72 + offset,
    },
  ]
  rerenderCurrentSource()
}

function pinWireNode(detail: WirePinWireRequestDetail | undefined): void {
  if (!detail) return
  const graphId = detail.graphId.trim()
  const wireId = detail.wireId.trim()
  if (!graphId || !wireId) return
  const id = pinnedWireNodeId(graphId, wireId)
  if (currentPinnedWireNodes.some((node) => node.id === id)) return
  const offset = currentPinnedWireNodes.length * 18
  const x = typeof detail.x === 'number' && Number.isFinite(detail.x) ? detail.x : 32 + offset
  const y = typeof detail.y === 'number' && Number.isFinite(detail.y) ? detail.y : 72 + offset
  currentPinnedWireNodes = [
    ...currentPinnedWireNodes,
    {
      id,
      wireId,
      graphId,
      predicate: detail.predicate,
      predicateLabel: detail.predicateLabel.trim() || detail.predicate,
      bidirectional: detail.bidirectional,
      sourceGraphId: detail.sourceGraphId,
      sourceDocumentId: detail.sourceDocumentId,
      sourceBlockId: detail.sourceBlockId ?? null,
      sourceTitle: detail.sourceTitle.trim() || detail.sourceDocumentId,
      sourceText: detail.sourceText.trim(),
      targetGraphId: detail.targetGraphId,
      targetDocumentId: detail.targetDocumentId,
      targetBlockId: detail.targetBlockId ?? null,
      targetTitle: detail.targetTitle.trim() || detail.targetDocumentId,
      targetText: detail.targetText.trim(),
      x,
      y,
    },
  ]
  rerenderCurrentSource()
}

/**
 * The quick wire flow pins the wire it just made, so it can be read and
 * corrected at once (2026-10-07). The pin is transient: the next
 * quick wire replaces it, and Escape or a click outside the pins closes it.
 * Moving it, opening its context or changing it keeps it like any pin.
 */
let transientPinnedWireId: string | null = null

function pinQuickWire(detail: BlockWireCreatedDetail | undefined): void {
  const pin = detail?.pin
  if (!detail || !pin || !currentGraphId) return
  closeTransientPinnedWire()
  const titleOf = (end: { documentId: string; title: string }): string =>
    end.title.trim() || graphEntry(end.documentId)?.title || end.documentId
  pinWireNode({
    wireId: detail.wireId,
    graphId: currentGraphId,
    predicate: detail.predicate,
    predicateLabel: pin.predicateLabel,
    bidirectional: detail.bidirectional,
    sourceGraphId: currentGraphId,
    sourceDocumentId: pin.source.documentId,
    sourceBlockId: pin.source.blockId ?? null,
    sourceTitle: titleOf(pin.source),
    sourceText: pin.source.text,
    targetGraphId: currentGraphId,
    targetDocumentId: pin.target.documentId,
    targetBlockId: pin.target.blockId ?? null,
    targetTitle: titleOf(pin.target),
    targetText: pin.target.text,
    x: pin.x,
    y: pin.y,
  })
  transientPinnedWireId = pinnedWireNodeId(currentGraphId, detail.wireId)
}

function closeTransientPinnedWire(): void {
  const id = transientPinnedWireId
  transientPinnedWireId = null
  if (id && currentPinnedWireNodes.some((node) => node.id === id)) closePinnedWireNode({ id })
}

function keepTransientPinnedWire(id: string | undefined): void {
  if (id && id === transientPinnedWireId) transientPinnedWireId = null
}

function pinWireBlock(detail: WirePinBlockRequestDetail | undefined): void {
  if (!detail) return
  const graphId = detail.graphId.trim()
  const documentId = detail.documentId.trim()
  const blockId = detail.blockId.trim()
  if (!graphId || !documentId || !blockId) return
  const id = pinnedBlockId(graphId, documentId, blockId)
  if (currentPinnedWireBlocks.some((block) => block.id === id)) return
  const offset = currentPinnedWireBlocks.length * 18
  currentPinnedWireBlocks = [
    ...currentPinnedWireBlocks,
    {
      id,
      graphId,
      documentId,
      blockId,
      text: detail.text.trim(),
      documentTitle: detail.documentTitle.trim() || documentId,
      x: 260 + offset,
      y: 72 + offset,
    },
  ]
  rerenderCurrentSource()
}

function openPinnedWireDocument(detail: WirePinnedDocOpenDetail | undefined): void {
  if (!detail) return
  void shellServices.navigation.open({ target: { kind: 'document', graphId: detail.graphId, documentId: detail.documentId } })
}

function openPinnedWireBlock(detail: WirePinnedBlockOpenDetail | undefined): void {
  if (!detail) return
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: detail.graphId, documentId: detail.documentId },
    at: { blockId: detail.blockId },
  })
}

function openPinnedWireNode(detail: WirePinnedWireOpenDetail | undefined): void {
  if (!detail) return
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: detail.graphId, documentId: detail.documentId },
    ...(detail.blockId ? { at: { blockId: detail.blockId } } : {}),
  })
}

function closePinnedWireDocument(detail: WirePinnedDocCloseDetail | undefined): void {
  if (!detail) return
  currentPinnedWireDocs = currentPinnedWireDocs.filter((doc) => doc.id !== detail.id)
  rerenderCurrentSource()
}

function closePinnedWireNode(detail: WirePinnedWireCloseDetail | undefined): void {
  if (!detail) return
  currentPinnedWireNodes = currentPinnedWireNodes.filter((node) => node.id !== detail.id)
  clearPinnedWireNodeContexts(detail.id)
  rerenderCurrentSource()
}

function closePinnedWireBlock(detail: WirePinnedBlockCloseDetail | undefined): void {
  if (!detail) return
  currentPinnedWireBlocks = currentPinnedWireBlocks.filter((block) => block.id !== detail.id)
  clearPinnedWireBlockContextState(detail.id)
  rerenderCurrentSource()
}

function movePinnedWireDocument(detail: WirePinnedDocMoveDetail | undefined): void {
  if (!detail) return
  currentPinnedWireDocs = currentPinnedWireDocs.map((doc) =>
    doc.id === detail.id ? { ...doc, x: detail.x, y: detail.y } : doc,
  )
  rerenderCurrentSource()
}

function movePinnedWireNode(detail: WirePinnedWireMoveDetail | undefined): void {
  if (!detail) return
  currentPinnedWireNodes = currentPinnedWireNodes.map((node) =>
    node.id === detail.id ? { ...node, x: detail.x, y: detail.y } : node,
  )
  rerenderCurrentSource()
}

async function updatePinnedWireNode(detail: WirePinnedWireUpdateRequestDetail | undefined): Promise<void> {
  if (!detail) return
  const node = currentPinnedWireNodes.find((item) => item.id === detail.id)
  if (!node) return
  if (detail.wireId !== node.wireId) return
  if (!editorClaim) {
    report({ what: "Couldn't change that wire.", work: NOTHING_CHANGED, next: "Open the wire's document, then try again.", error: `pinned wire update ignored: no open editor claim for ${detail.wireId}` })
    return
  }
  const source = detail.swap
    ? {
        documentId: node.targetDocumentId,
        blockId: node.targetBlockId ?? undefined,
      }
    : {
        documentId: node.sourceDocumentId,
        blockId: node.sourceBlockId ?? undefined,
      }
  const target = detail.swap
    ? {
        graphId: node.sourceGraphId,
        documentId: node.sourceDocumentId,
        blockId: node.sourceBlockId ?? undefined,
      }
    : {
        graphId: node.targetGraphId,
        documentId: node.targetDocumentId,
        blockId: node.targetBlockId ?? undefined,
      }

  try {
    const created = await replaceWire(editorClaim.services.wire, node.wireId, {
      sourceDocumentId: source.documentId,
      ...(source.blockId ? { sourceBlockId: source.blockId } : {}),
      targetDocumentId: target.documentId,
      targetGraphId: target.graphId,
      ...(target.blockId ? { targetBlockId: target.blockId } : {}),
      predicate: detail.predicate,
      bidirectional: detail.bidirectional,
    })
    const nextId = pinnedWireNodeId(node.graphId, created.wireId)
    currentPinnedWireNodes = currentPinnedWireNodes.map((item) => {
      if (item.id !== node.id) return item
      const updated = detail.swap
        ? {
            ...item,
            id: nextId,
            wireId: created.wireId,
            predicate: detail.predicate,
            predicateLabel: getWirePredicateLabel(detail.predicate),
            bidirectional: detail.bidirectional,
            sourceGraphId: item.targetGraphId,
            sourceDocumentId: item.targetDocumentId,
            sourceBlockId: item.targetBlockId ?? null,
            sourceTitle: item.targetTitle,
            sourceText: item.targetText,
            targetGraphId: item.sourceGraphId,
            targetDocumentId: item.sourceDocumentId,
            targetBlockId: item.sourceBlockId ?? null,
            targetTitle: item.sourceTitle,
            targetText: item.sourceText,
          }
        : {
            ...item,
            id: nextId,
            wireId: created.wireId,
            predicate: detail.predicate,
            predicateLabel: getWirePredicateLabel(detail.predicate),
            bidirectional: detail.bidirectional,
          }
      return updated
    })
    movePinnedWireNodeContexts(node.id, nextId, detail.swap)
    if (created.oldRemains) {
      report({ what: 'Made the changed wire, but the old one is still there.', work: { safe: 'The new wire is saved.' }, next: 'Remove the old one from Wires.', error: created.oldRemains, log: 'pinned wire update kept the old wire' })
    } else {
      document.dispatchEvent(new CustomEvent('mn-wire-deleted', { detail: { wireId: node.wireId } }))
    }
    document.dispatchEvent(new CustomEvent('mn-wire-created', { detail: { wireId: created.wireId } }))
    rerenderCurrentSource()
    void refreshWireBundle()
  } catch (e) {
    report({ what: "Couldn't change that wire.", work: 'not-known', next: "The wire you had was not removed. Check Wires, then try again.", error: e, log: 'pinned wire update error' })
  }
}

function movePinnedWireBlock(detail: WirePinnedBlockMoveDetail | undefined): void {
  if (!detail) return
  currentPinnedWireBlocks = currentPinnedWireBlocks.map((block) =>
    block.id === detail.id ? { ...block, x: detail.x, y: detail.y } : block,
  )
  rerenderCurrentSource()
}

function stringField(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function normalizeWireContextEnvelope(value: unknown, fallbackTitle?: string): WireContextData {
  const obj = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const blocks = Array.isArray(obj.blocks) ? obj.blocks : []
  return {
    mode: stringField(obj.mode) ?? 'context',
    title: stringField(obj.title),
    ...(fallbackTitle ? { wireTitle: fallbackTitle } : {}),
    blocks: blocks.map((block): WireContextBlock => {
      const b = block && typeof block === 'object' ? block as Record<string, unknown> : {}
      return {
        id: stringField(b.id) ?? '',
        type: stringField(b.type) ?? 'paragraph',
        level: numberOrNull(b.level),
        text: stringField(b.text) ?? '',
        isTarget: b.isTarget === true || b.is_target === true,
      }
    }),
  }
}

function pinnedBlockTextFromContext(data: WireContextData, fallback: string): string {
  const target = data.blocks.find((block) => block.isTarget)
  return target?.text ?? data.blocks[0]?.text ?? fallback
}

function pinnedBlockContextStateFromData(data: WireContextData): PinnedWireBlockContextState {
  return {
    status: 'ready',
    data: {
      blocks: data.blocks.map((block) => ({
        id: block.id,
        text: block.text,
        isTarget: block.isTarget,
      })),
    },
  }
}

async function loadPinnedWireBlockContext(detail: WirePinnedBlockContextRequestDetail | undefined): Promise<void> {
  if (!detail) return
  const id = detail.id.trim()
  const graphIdValue = detail.graphId.trim()
  const documentIdValue = detail.documentId.trim()
  const blockIdValue = detail.blockId.trim()
  if (!id || !graphIdValue || !documentIdValue || !blockIdValue) return
  const existing = currentPinnedWireBlockContexts.get(id)
  if (existing?.status === 'loading' || existing?.status === 'ready') return
  if (!store) {
    setPinnedWireBlockContextState(id, { status: 'error', get message() { return msg('Open a cell document to load context') } })
    return
  }

  const requestId = ++latestPinnedWireBlockContextRequest
  pinnedWireBlockContextRequestIds.set(id, requestId)
  setPinnedWireBlockContextState(id, { status: 'loading' })

  const graphId = encodeURIComponent(graphIdValue)
  const documentId = encodeURIComponent(documentIdValue)
  const blockId = encodeURIComponent(blockIdValue)
  try {
    const response = await fetch(
      graphCellUrl(store.contract, graphIdValue, `/documents/${graphId}/${documentId}/block-context?block_id=${blockId}`),
      { headers: cellRequestHeaders(store.contract) },
    )
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const json = await response.json()
    if (pinnedWireBlockContextRequestIds.get(id) !== requestId) return
    setPinnedWireBlockContextState(id, pinnedBlockContextStateFromData(normalizeWireContextEnvelope(json)))
  } catch (e) {
    if (pinnedWireBlockContextRequestIds.get(id) !== requestId) return
    setPinnedWireBlockContextState(id, {
      status: 'error',
      message: e instanceof Error ? e.message : String(e),
    })
  }
}

async function loadPinnedWireNodeContext(detail: WirePinnedWireContextRequestDetail | undefined): Promise<void> {
  if (!detail) return
  const id = detail.id.trim()
  const graphIdValue = detail.graphId.trim()
  const documentIdValue = detail.documentId.trim()
  const blockIdValue = detail.blockId.trim()
  if (!id || !graphIdValue || !documentIdValue || !blockIdValue) return
  const existing = currentPinnedWireNodeContexts.get(id)
  if (existing?.status === 'loading' || existing?.status === 'ready') return
  if (!store) {
    setPinnedWireNodeContextState(id, { status: 'error', get message() { return msg('Open a cell document to load context') } })
    return
  }

  const requestId = ++latestPinnedWireNodeContextRequest
  pinnedWireNodeContextRequestIds.set(id, requestId)
  setPinnedWireNodeContextState(id, { status: 'loading' })

  const graphId = encodeURIComponent(graphIdValue)
  const documentId = encodeURIComponent(documentIdValue)
  const blockId = encodeURIComponent(blockIdValue)
  try {
    const response = await fetch(
      graphCellUrl(store.contract, graphIdValue, `/documents/${graphId}/${documentId}/block-context?block_id=${blockId}`),
      { headers: cellRequestHeaders(store.contract) },
    )
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const json = await response.json()
    if (pinnedWireNodeContextRequestIds.get(id) !== requestId) return
    setPinnedWireNodeContextState(id, pinnedBlockContextStateFromData(normalizeWireContextEnvelope(json)))
  } catch (e) {
    if (pinnedWireNodeContextRequestIds.get(id) !== requestId) return
    setPinnedWireNodeContextState(id, {
      status: 'error',
      message: e instanceof Error ? e.message : String(e),
    })
  }
}

async function refreshPinnedWireBlock(detail: WirePinnedBlockRefreshDetail | undefined): Promise<void> {
  if (!detail) return
  if (!store) {
    report({ what: "Couldn't refresh that pinned block.", work: NOTHING_CHANGED, next: "Wait for the workspace to connect, then try again.", error: `pinned block refresh ignored: no open cell store for ${detail.blockId}` })
    return
  }
  const graphId = encodeURIComponent(detail.graphId)
  const documentId = encodeURIComponent(detail.documentId)
  const blockId = encodeURIComponent(detail.blockId)
  try {
    const response = await fetch(
      graphCellUrl(store.contract, detail.graphId, `/documents/${graphId}/${documentId}/block-context?block_id=${blockId}`),
      { headers: cellRequestHeaders(store.contract) },
    )
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const json = await response.json()
    const fallback = currentPinnedWireBlocks.find((block) => block.id === detail.id)?.text ?? ''
    const data = normalizeWireContextEnvelope(json)
    const text = pinnedBlockTextFromContext(data, fallback)
    currentPinnedWireBlocks = currentPinnedWireBlocks.map((block) =>
      block.id === detail.id ? { ...block, text } : block,
    )
    if (currentPinnedWireBlockContexts.has(detail.id)) {
      currentPinnedWireBlockContexts = new Map(currentPinnedWireBlockContexts)
      currentPinnedWireBlockContexts.set(detail.id, pinnedBlockContextStateFromData(data))
    }
    rerenderCurrentSource()
  } catch (e) {
    report({ what: "Couldn't refresh that pinned block.", work: NOTHING_CHANGED, next: "Try again.", error: e, log: 'pinned block refresh error' })
  }
}

async function loadWireRadialContext(detail: WireRadialContextRequestDetail | undefined): Promise<void> {
  if (!detail) return
  const nodeId = detail.nodeId.trim()
  const graphIdValue = detail.graphId.trim()
  const documentIdValue = detail.documentId.trim()
  if (!nodeId || !graphIdValue || !documentIdValue) return
  const existing = currentWireRadialContexts.get(nodeId)
  if (existing?.status === 'loading' || existing?.status === 'ready') return
  if (!store) {
    setWireRadialContextState(nodeId, { status: 'error', get message() { return msg('Open a cell document to load context') } })
    return
  }

  const requestId = ++latestWireRadialContextRequest
  wireRadialContextRequestIds.set(nodeId, requestId)
  setWireRadialContextState(nodeId, { status: 'loading' })

  const graphId = encodeURIComponent(graphIdValue)
  const documentId = encodeURIComponent(documentIdValue)
  const blockParam = detail.blockId ? `?block_id=${encodeURIComponent(detail.blockId)}` : ''
  try {
    const response = await fetch(
      graphCellUrl(store.contract, graphIdValue, `/documents/${graphId}/${documentId}/block-context${blockParam}`),
      { headers: cellRequestHeaders(store.contract) },
    )
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const json = await response.json()
    if (wireRadialContextRequestIds.get(nodeId) !== requestId) return
    setWireRadialContextState(nodeId, {
      status: 'ready',
      data: normalizeWireContextEnvelope(json),
    })
  } catch (e) {
    if (wireRadialContextRequestIds.get(nodeId) !== requestId) return
    setWireRadialContextState(nodeId, {
      status: 'error',
      message: e instanceof Error ? e.message : String(e),
    })
  }
}

/**
 * Rate a block's shared human importance/valence from the gutter. The local
 * bundle updates immediately, then converges to the cell's authoritative
 * BlockScore. This route is intentionally online-only; failed or unauthorized
 * writes roll back so an unsaved rating is never presented as durable truth.
 */
async function rateSalienceBlock(detail: SalienceRateRequestDetail | undefined): Promise<void> {
  const blockId = detail?.blockId
  if (!blockId || !store || !openDocId) return
  const access = currentSalienceWriteAccess()
  if (!access.writable) {
    report({ what: "Your rating wasn't saved.", work: NOTHING_CHANGED, next: "You can rate blocks where you have write access.", error: `salience rate ignored: ${access.reason}` })
    return
  }
  const graphId = currentGraphId
  const documentId = openDocId
  // Two independent staleness hazards, both real under rapid clicks or a slow
  // connection: (1) a second rate on the SAME block can have its PUT response
  // land before the first's, letting the older value win — guarded by
  // requestId below, mirroring wireContextRequestIds. (2) an in-flight
  // refreshSalienceBundle() GET (started by document-open, still pending) can
  // resolve AFTER this optimistic/confirmed write and clobber it — bumping
  // latestSalienceBundleRequest here retroactively marks that GET stale so its
  // own guard drops it instead of overwriting the newer rating.
  const requestId = ++latestSalienceRatingRequest
  salienceRatingRequestIds.set(blockId, requestId)
  latestSalienceBundleRequest++
  const checkpoint = captureSalienceScore(currentSalienceBundle, blockId)
  const existing = checkpoint.score
  const optimistic: BlockScore = existing
    ? { ...existing, userImportance: detail.importance, userValence: detail.valence }
    : {
        blockId,
        documentId,
        cumulativeImportance: 0,
        cumulativeValence: 0,
        rawImportanceSum: 0,
        rawValenceSum: 0,
        importanceCount: 0,
        valenceCount: 0,
        compositeScore: 0,
        blockWireCount: 0,
        docWireCount: 0,
        lastValuatedAt: null,
        userImportance: detail.importance,
        userValence: detail.valence,
      }
  currentSalienceBundle = withSalienceScore(currentSalienceBundle, optimistic)
  rerenderCurrentSource()
  try {
    const updated = await store.contract.salience.setUserValue(graphId, {
      documentId,
      blockId,
      importance: detail.importance,
      valence: detail.valence,
    })
    if (graphId !== currentGraphId || documentId !== openDocId) return
    if (salienceRatingRequestIds.get(blockId) !== requestId) return
    currentSalienceBundle = withSalienceScore(currentSalienceBundle, updated)
    rerenderCurrentSource()
  } catch (e) {
    if (salienceRatingRequestIds.get(blockId) !== requestId) return
    if (graphId !== currentGraphId || documentId !== openDocId) return
    currentSalienceBundle = rollbackSalienceScore(currentSalienceBundle, blockId, checkpoint)
    rerenderCurrentSource()
    report({ what: "Couldn't save your rating.", work: { safe: "Your text was not changed. The rating shown was put back." }, next: "Check the rating, then try again.", error: e, log: 'salience rate error' })
    // A rapid earlier write on this same block may still have reached the
    // cell. Re-read after the immediate block-local rollback so that, when a
    // read path remains available (notably a hosted Viewer-style 403 on PUT),
    // the UI converges to authority rather than an older optimistic snapshot.
    await refreshSalienceBundle()
  }
}

/**
 * Renew one block's freshness ("this still matters") without changing its
 * rating. Same staleness guards as rateSalienceBlock: the optimistic clock is
 * rolled back if the cell refuses, and a slower older response never
 * overwrites a newer one.
 */
async function renewSalienceBlock(detail: SalienceRenewRequestDetail | undefined): Promise<void> {
  const blockId = detail?.blockId
  if (!blockId || !store || !openDocId) return
  const access = currentSalienceWriteAccess()
  if (!access.writable) {
    report({ what: "The block wasn't marked as still mattering.", work: NOTHING_CHANGED, next: "You can do this where you have write access.", error: `salience renew ignored: ${access.reason}` })
    return
  }
  const graphId = currentGraphId
  const documentId = openDocId
  const requestId = ++latestSalienceRatingRequest
  salienceRatingRequestIds.set(blockId, requestId)
  latestSalienceBundleRequest++
  const checkpoint = captureSalienceScore(currentSalienceBundle, blockId)
  if (checkpoint.score) {
    currentSalienceBundle = withSalienceScore(currentSalienceBundle, {
      ...checkpoint.score,
      lastValuatedAt: String(Date.now()),
    })
    rerenderCurrentSource()
  }
  try {
    const updated = await store.contract.salience.renew(graphId, { documentId, blockId })
    if (graphId !== currentGraphId || documentId !== openDocId) return
    if (salienceRatingRequestIds.get(blockId) !== requestId) return
    currentSalienceBundle = withSalienceScore(currentSalienceBundle, updated)
    rerenderCurrentSource()
    ok(`salience renewed: ${blockId}`)
  } catch (e) {
    if (salienceRatingRequestIds.get(blockId) !== requestId) return
    if (graphId !== currentGraphId || documentId !== openDocId) return
    currentSalienceBundle = rollbackSalienceScore(currentSalienceBundle, blockId, checkpoint)
    rerenderCurrentSource()
    report({ what: "Couldn't mark the block as still mattering.", work: { safe: "Your text was not changed." }, next: "Check the block, then try again.", error: e, log: 'salience renew error' })
    await refreshSalienceBundle()
  }
}

function homeDocuments(): HomeDocumentSource[] {
  return [
    ...graphIndex().entries().filter(entry => entry.kind === 'document')
      .map(entry => ({ id: entry.id, title: entry.title, readOnly: entry.textReadOnly, createdAt: entry.createdAt })),
    ...parkedRows().map(node => ({ id: node.id, title: node.label })),
  ]
}

function currentGraphTitle(): string {
  if (SELF_HOST) return selfHostWorkspaces.find(workspace => workspace.graphId === currentGraphId)?.title || currentGraphId
  return currentHostedGraph()?.title || currentGraphId
}

interface SalienceWriteAccess {
  readonly writable: boolean
  readonly reason: string | null
}

/**
 * Human salience is currently a graph-shared, direct REST write. It is not a
 * typed source outbox operation, so we must neither offer it to hosted Viewers
 * nor imply that an offline mirror can queue it.
 */
function currentSalienceWriteAccess(): SalienceWriteAccess {
  if (sourceSelect.value !== 'CELL_LIVE' || !store || !openDocId) {
    return { writable: false, reason: 'Open a live cell document to rate salience.' }
  }
  if (currentSourceMirror?.fenced) {
    return { writable: false, reason: 'This graph lifetime has moved on; reload it before rating.' }
  }
  if (currentSourceMirror?.phase === 'error') {
    return { writable: false, reason: 'Ratings are online-only; reconnect to the cell before rating.' }
  }
  if (deploymentConfig.mode === 'hosted') {
    const role = currentHostedGraph()?.role
    if (role !== 'editor' && role !== 'owner') {
      return { writable: false, reason: 'Rating requires Editor access to this graph.' }
    }
  }
  return { writable: true, reason: null }
}

/** A visitor's pane: view-only unless it is the visitor's own note in its folder (gardend decides; see visitor-mode). */
function visitorPaneDocumentAccess(claim: EditorClaim): EditorDocumentAccess | null {
  const visitor = activeVisitor()
  if (!visitor) return null
  return {
    ...visitorDocumentAccess(graphEntry, claim.graphId, claim.documentId, visitor, visitorFolderLabel(visitor), visitorOwnedIds(claim.graphId)),
    salienceWritable: false,
    salienceWriteReason: 'Visitors read the ratings.',
  }
}

/** A Viewer's pane: every document of the graph is view-only, with no Make Editable. */
function viewerPaneDocumentAccess(claim: EditorClaim): EditorDocumentAccess | null {
  if (!hostedViewerGraph(claim.graphId)) return null
  return { ...viewerDocumentAccess(), salienceWritable: false, salienceWriteReason: msg('sharing.viewerRatings') }
}

function salienceEditorDocumentAccess(): EditorDocumentAccess {
  const salience = currentSalienceWriteAccess()
  return {
    // Center panes did not previously receive the original-file controller's
    // content-access projection. Preserve that behavior here: salience write
    // authority is independent, and must not accidentally invent a second
    // document-read-only source that cannot observe Make Editable transitions.
    readOnly: false,
    salienceWritable: salience.writable,
    salienceWriteReason: salience.reason,
  }
}

function currentHomeOptions(): NonNullable<RenderWorkspaceOptions['home']> {
  const projection = homeActivityStore.project(currentGraphId, homeDocuments(), { storageKey: currentGraphKey() })
  return {
    status: currentSidebarStatus === 'error'
      ? 'error'
      : currentSidebarStatus === 'ready'
        ? 'ready'
        : 'loading',
    error: currentSidebarError,
    graphId: currentGraphId,
    graphTitle: currentGraphTitle(),
    ...projection,
    onNewDocument: () => handleSidebarAction({ action: 'new-document' }),
    ...(sourceSelect.value === 'CELL_LIVE' ? { onSearchGraph: () => openDocumentSwitcher('all') } : {}),
    onOpenDocument: (document: WorkspaceHomeDocument) => {
      void shellServices.navigation.open({ target: { kind: 'document', graphId: document.graphId, documentId: document.documentId } })
    },
    onPinDocument: (document: WorkspaceHomeDocument, pinned: boolean) => {
      homeActivityStore.setPinned(graphKeyFor(document.graphId), document.documentId, pinned)
      rerenderCurrentSource()
    },
  }
}

function workspaceSummaries(): WorkspaceSummary[] {
  // Viewer workspaces open read-only (viewer-mode); none is disabled for its role. Another owner's graph carries
  // its owner-qualified key, so the picker tells it from the account's own graph with the same id.
  return hostedGraphs.map(graph => {
    const key = hostedGraphKey(graph)
    return { ...graph, ...(key !== graph.graphId ? { key } : {}) }
  })
}

/**
 * The pane showing the open document takes the shell's answer about it: an imported original is read-only until
 * Make Editable (the original-file feature knows both). Panes are built before the features run, and used to get
 * `readOnly: false` always, so an imported book opened as an editable document with no way to its original.
 */
function applyOpenDocumentAccess(
  hosts: ReadonlyMap<CenterPaneId, CenterPaneEditorHostOptions>,
  access: EditorDocumentAccess | null,
): void {
  if (!openDocId || !access) return
  const writable = hosts as Map<CenterPaneId, CenterPaneEditorHostOptions>
  for (const [paneId, claim] of editorClaims) {
    const host = writable.get(paneId)
    if (!host || claim.graphId !== currentGraphId || claim.documentId !== openDocId) continue
    const current = host.documentAccess ?? { readOnly: false }
    writable.set(paneId, {
      ...host,
      documentAccess: {
        ...current,
        readOnly: current.readOnly || access.readOnly,
        ...(access.makeEditableStatus ? { makeEditableStatus: access.makeEditableStatus } : {}),
        ...(access.makeEditableError ? { makeEditableError: access.makeEditableError } : {}),
      },
    })
  }
}

type MentionSource = NonNullable<CenterPaneEditorHostOptions['mentionSource']>
const mentionSources = new WeakMap<EditorClaim, { bundle: WireBundle; value: MentionSource }>()

function mentionSourceFor(claim: EditorClaim): MentionSource | null {
  const { graphId, documentId } = claim
  const session = store
  const bundle = currentWireBundle
  if (!session || !bundle || currentGraphId !== graphId || openDocId !== documentId) return null
  const title = graphEntry(documentId)?.title?.trim()
  if (!title || title.length < 2 || title === msg('Untitled document') || title === 'Untitled') return null
  const cached = mentionSources.get(claim)
  if (cached?.bundle === bundle && cached.value.title === title) return cached.value
  const current = () => session === store && graphId === currentGraphId && documentId === openDocId
    && claim === editorClaims.get(centerPanesController.state.activePaneId) && currentWireBundle === bundle
  const value: MentionSource = {
    graphId, documentId, title,
    async find() {
      if (!current()) throw Error('Expired document view')
      const index = graphIndex()
      const result = await findUnlinkedReferences(passageReader(session.contract), graphId, documentId, title, id => {
        const entry = index.entry(id)
        return entry?.kind === 'document' ? entry.title : null
      }, bundle.incomingWires)
      if (!current()) throw Error('Expired document view')
      return result
    },
  }
  mentionSources.set(claim, { bundle, value })
  return value
}

function centerPaneEditorHostOptions(): ReadonlyMap<CenterPaneId, CenterPaneEditorHostOptions> {
  const hosts = new Map<CenterPaneId, CenterPaneEditorHostOptions>()
  for (const [paneId, claim] of editorClaims) {
    const active = paneId === centerPanesController.state.activePaneId
    hosts.set(paneId, {
      binding: claim.binding,
      kernelOptions: claim.kernelOptions,
      initialZoomBlockId: active ? currentZoomBlockId : claim.zoomBlockId,
      focusRequest: active ? currentBlockFocusRequest : null,
      wireBundle: active ? currentWireBundle : null,
      mentionSource: active ? mentionSourceFor(claim) : null,
      // Journals already have a date banner. Resolve each split's own name.
      outlineTitle: claim.graphId === currentGraphId && !activeDailyNote(claim.documentId)
        ? graphEntry(claim.documentId)?.title : undefined,
      wireRadialContexts: active ? currentWireRadialContexts : null,
      salienceBundle: active ? currentSalienceBundle : null,
      imageInserter: claim.imageInserter,
      citationAvailable: zoteroPossible(zoteroConnection),
      imageResolver: claim.imageResolver,
      documentAccess: visitorPaneDocumentAccess(claim) ?? viewerPaneDocumentAccess(claim) ?? salienceEditorDocumentAccess(),
      commentPaint: claim.graphId === currentGraphId && claim.documentId === openDocId ? currentCommentPaint() : null,
    })
  }
  return hosts
}

// ── Semantic edge overlay, slice 1 — FacePort adapters + interpreter install ───
// The adapters wrap the REAL plug points the imperative handlers used to call
// directly. `normalize` is shared by a face's drivesSelection AND reveals edges
// (the interpreter reads `from.normalize` once per face), so it must produce a
// SelectedObject that BOTH the inspector reflect and the editor reveal can read.

/**
 * graph face normalizer. Reads `node.blockId`/`node.kind` (NEVER `node.id`, a
 * local join-key): a portal or block-less node is unrevealable, so it returns
 * null — exactly the `if (!blockId || kind === 'portal') return` guard
 * handleGraphPanelNodeSelect kept. The `block` selection carries only `blockId`
 * (no `commentId`), so the editor reveal routes it to `focusGraphBlock`.
 */
function graphNodeToSelected(raw: GraphPanelNodeSelectDetail): SelectedObject | null {
  const node = raw.node
  if (!node.blockId || node.kind === 'portal') return null
  return {
    kind: 'block',
    graphId: node.graphId ?? currentGraphId,
    documentId: node.documentId ?? openDocId ?? '',
    blockId: node.blockId,
  }
}

// The five faces the slice-1/2 edges touch. Keys are face ids in the `face:<id>`
// id-space (DISTINCT from panel ids like `panel-comments`); they match the
// `from`/`to` of the GARDEN_DEFAULT edges verbatim. This key set is the runtime-
// authoritative face registry; nucleus's KNOWN_FACE_IDS is its commit-gate MIRROR
// (I8) and MUST stay in lockstep — adding a face here means adding it there too.
const EDGE_FACES: Record<string, FacePort> = {
  // Reflect sink: one more writer of the selection. Writes what an edge
  // published and triggers the same rerender the handlers used to run.
  'face:inspector': {
    reflect: (sel) => {
      setInspectorSelection(sel)
      rerenderCurrentSource()
    },
  },
  // A leaf: it publishes what is chosen in it, and asks the page to go there. Its edges name no port of the page's.
  'face:comments': {},
  // Tier-A push source with TWO predicates off two events: node-SELECT →
  // SelectedBlock (reveals), and node-OPEN → NavResource (navigatesTo). The two
  // emitters are distinct at the panel, so a select never navigates and an open
  // never reveals. toResource returns null for an open that addresses no document
  // (mirrors handleGraphPanelNodeOpen's `&& node.documentId` guard), which the
  // interpreter treats as a no-op.
  'face:graph': {
    onSelect: (cb) => graphSelectEmitter.subscribe(cb),
    normalize: (raw) => graphNodeToSelected(raw as GraphPanelNodeSelectDetail),
    onOpen: (cb) => graphOpenEmitter.subscribe(cb),
    toResource: (raw) => {
      const node = (raw as GraphPanelNodeOpenDetail).node
      return node.documentId
        ? { graphId: node.graphId ?? currentGraphId, documentId: node.documentId }
        : null
    },
  },
  // Tier-B OPEN source: a sidebar doc-open (navigatesTo → editor). Its mere
  // presence as a key ALSO lets the sidebar folder drivesSelection edge resolve —
  // that edge publishes inline from the folder branch and needs no port here.
  'face:sidebar': {
    onOpen: (cb) => sidebarOpenEmitter.subscribe(cb),
    toResource: (raw) => ({ graphId: currentGraphId, documentId: (raw as { documentId: string }).documentId }),
  },
  // Imperative reveal target — no bus write. A comment anchor scrolls the live
  // editor to the comment (matching setActiveComment(id,{scroll:true})); a bare
  // block anchor focuses the block (matching focusGraphBlock). commentId is
  // checked first so a block-anchored comment still reveals as a comment, exactly
  // as the old comment handler did (it never called focusGraphBlock).
  'face:editor': {
    reveal: (anchor) => {
      if (anchor.commentId !== undefined) {
        currentLiveEditor()?.setActiveComment(anchor.commentId, { scroll: true })
      } else if (anchor.blockId !== undefined) {
        focusGraphBlock(anchor.blockId)
      }
    },
    // navigatesTo SINK (distinct from reveal): opens a resource as the active
    // surface through the shell's navigation service. The graph node-open
    // and sidebar doc-open edges both route here; a NavResource is exactly an
    // OpenDocumentDetail (graphId/documentId + optional blockId).
    navigate: ({ graphId, documentId, blockId }: NavResource) => void shellServices.navigation.open({
      target: { kind: 'document', graphId, documentId },
      ...(blockId ? { at: { blockId } } : {}),
    }),
  },
}

/**
 * (Re)install the edge-interpreter over the just-rendered config. Idempotent
 * across config reloads: the previous install's disposer runs first so the bus
 * and per-face emitter subscriptions never accumulate.
 */
function installSelectionEdges(config: WorkspaceConfig): void {
  disposeEdgeInterpreter?.()
  disposeEdgeInterpreter = installEdgeInterpreter(config, EDGE_FACES, selectionBus)
}

// ── Dev edge overlay — mn-relations as a LIVE diagram of `config.edges` ────────
// Opt-in via `?edgeOverlay=1`. It appends its OWN floating host to document.body
// (the same createElement + appendChild pattern the command menu / dialogs use),
// so it never touches the layout tree, the render host, or the mobile shell — the
// escape hatch the design spec calls for when a clean in-layout mount would be
// invasive. It renders the SAME `config.edges` the interpreter installs behavior
// from ("one model, two consumers": behavior vs diagram) and subscribes the bus so
// the last-fired selection tints the edge its source face drove. Read-only:
// routing a diagram click back into a selection is deferred (an MnRelation is a
// face pair, not a `SelectedObject` — no honest inverse exists in slice 1).
const edgeOverlayEnabled = new URLSearchParams(window.location.search).get('edgeOverlay') === '1'
let edgeOverlayRelationsEl: MnRelations | null = null
let edgeOverlayEdges: WorkspaceConfig['edges']

/** Lazily build the floating overlay host and wire its live bus subscription. */
function ensureEdgeOverlayHost(): MnRelations {
  if (edgeOverlayRelationsEl) return edgeOverlayRelationsEl
  const host = document.createElement('div')
  host.setAttribute('data-edge-overlay', '')
  host.style.cssText =
    'position:fixed;right:12px;bottom:12px;z-index:var(--mn-z-toast, 1600);max-width:320px;'
    + 'padding:10px 12px;border-radius:var(--mn-flat-control-radius, 8px);background:var(--mn-color-surface-raised,#fff);'
    + 'border:1px solid var(--mn-color-border-default,#e5e7eb);box-shadow:var(--mn-flat-float-shadow, 0 4px 16px rgba(0,0,0,0.18));'
    + 'font:11px/1.4 system-ui,sans-serif'
  const title = document.createElement('div')
  title.textContent = 'config.edges'
  title.style.cssText = 'font-weight:600;margin-bottom:6px;opacity:0.7;text-transform:var(--mn-flat-label-case, uppercase);letter-spacing:var(--mn-flat-label-tracking, 0.06em)'
  const relationsEl = document.createElement('mn-relations') as MnRelations
  host.append(title, relationsEl)
  document.body.appendChild(host)
  // The last-fired selection re-projects the diagram with the driving edge tinted.
  // The bus is stable for the app lifetime and the host is built once, so this one
  // subscription never leaks or duplicates across config reloads.
  selectionBus.subscribe((sel) => {
    relationsEl.relations = configEdgesToRelations(edgeOverlayEdges, sel)
  })
  edgeOverlayRelationsEl = relationsEl
  return relationsEl
}

/** Refresh the dev edge overlay with the just-rendered config's edges (opt-in). */
function updateEdgeOverlay(config: WorkspaceConfig): void {
  if (!edgeOverlayEnabled) return
  edgeOverlayEdges = config.edges
  ensureEdgeOverlayHost().relations = configEdgesToRelations(config.edges, selectionBus.get())
}

let workspacePostRenderEpoch = 0

/**
 * The shell half of the config-declared FRAGMENT regions (Surface
 * unification): when the ACTIVE graph's parsed WorkspaceConfig marks a region
 * `sh-layout-dashboard`, this controller loads each region's `ux:layoutJson`
 * fragment over THIS session's Editor-eligible cell RestClient and persists
 * divider settle points back to the fragment's own surface literal. Config
 * without the marker (or no live cell session) contributes nothing — the
 * option is simply absent and the workspace renders as always.
 */
const workspaceFragments = new WorkspaceFragmentsController({
  requestRender: () => rerenderCurrentSource(),
  namedQueryUsesFocus: (name) => shellNamedQueryRegistry.usesFocus(name),
  onPersistError: (error, declaration) => {
    // The optimistic in-memory layout is NOT reverted (durability, not the
    // swap, is what a failed write loses) — but the failure is never silent.
    console.error(
      `workspace fragment persist failed for <${declaration.surfaceIri}> (region ${declaration.regionId}):`,
      error,
    )
  },
})

/**
 * P3b — the freshness governor's hosted attachment (ruling 3: "staleness:
 * CONFESS"). Page-level chrome, gated on the SAME condition that makes a
 * workspace an Observatory at all (`configDeclaresDashboardCenter`) — see
 * `observatory-freshness-attachment.ts`'s own header for the bounded lookup
 * that chose `hostEl` as the mount point. `sync()` is called from the SAME
 * seam as `workspaceFragments.optionsFor` below, on every render pass.
 */
const observatoryFreshnessAttachment = createObservatoryFreshnessAttachment({
  hostEl,
  stampEl: document.documentElement,
})

/**
 * The session's object service (MO object-face integration spec, master §3
 * Slice 2), constructed ONCE per session from `contract.rawMcp` — NOT
 * `contract.mcp` (the authority path exists specifically to bypass the
 * mirror; the wrapped client would route straight back into it). Memoized by
 * contract identity, mirroring `surfaceQueryService`'s own per-session
 * rotation without re-deriving it per render pass.
 */
let objectServiceFor: { readonly contract: OrganismCellContract; readonly service: ReturnType<typeof createSourceObjectService> } | null = null

function currentObjectService(contract: OrganismCellContract): ReturnType<typeof createSourceObjectService> {
  if (objectServiceFor?.contract !== contract) {
    objectServiceFor = {
      contract,
      service: createSourceObjectService({ runtime: contract.sourceMirror, caller: contract.rawMcp }),
    }
  }
  return objectServiceFor.service
}

/**
 * el Despacho S0 (plans/2026-09-15-despacho-first-principles.md §3.2, §6 S0):
 * the ROOM MIRROR. The four projection-sized named graphs a room needs are
 * `rdf_dump`ed into the bundled Oxigraph and served through the SAME
 * `session.queryService` seam the source mirror uses, so a chapter reads
 * locally instead of paying ~0.7–1.0 s of fixed gateway→cell latency per face
 * query (measured 2026-09-15). One mirror per contract, like
 * `objectServiceFor`; `?roomMirror=off` keeps the remote path, for
 * measurement and as an escape hatch. The write path is untouched:
 * `wrapVerbPort` only re-dumps the graph a word targeted, BEFORE the result
 * returns to the executor, so the chapter's re-read sees the Rendición.
 *
 * Render discipline: the mirror publishes on every state change INCLUDING
 * per-query stats. Only a CONTENT change (`epoch`) or a status change
 * re-renders the workspace (coalesced to one frame); stats alone refresh the
 * stamp element in place — a render that ran queries that re-rendered would
 * otherwise loop.
 */
const roomMirrorEnabled = (() => {
  try { return new URL(window.location.href).searchParams.get('roomMirror') !== 'off' } catch { return true }
})()
const roomMirrorStamp = createRoomMirrorStamp(hostEl)
// The stamp is a diagnostic readout (mirror freshness, quad counts, read
// routing); like the #status strip it shows only under `?debug`.
const roomMirrorStampShown = new URLSearchParams(window.location.search).has('debug')
let roomMirrorFor: {
  readonly contract: OrganismCellContract
  readonly mirror: RoomMirror
  readonly verbPorts: Map<string, ReturnType<RoomMirror['wrapVerbPort']>>
  lastSeen: string
  renderQueued: boolean
} | null = null

function currentRoomMirror(contract: OrganismCellContract): RoomMirror {
  if (roomMirrorFor?.contract !== contract) {
    roomMirrorFor?.mirror.closeAll()
    const holder: NonNullable<typeof roomMirrorFor> = {
      contract,
      verbPorts: new Map(),
      lastSeen: '',
      renderQueued: false,
      mirror: new RoomMirror({
        dumper: mcpRoomMirrorDumper(contract.rawMcp),
        liveRest: contract.rest,
        userId: () => contract.auth.userId() || 'anonymous',
        // Another owner's contract files its stored copies under owner-qualified keys.
        ...(contract.graphKey ? { graphKey: contract.graphKey } : {}),
        onChange: (changedGraphId, state) => {
          if (roomMirrorFor !== holder || store?.contract !== contract || changedGraphId !== currentGraphId) return
          roomMirrorStamp.sync(roomMirrorStampShown ? state : null, () => { void holder.mirror.sync(currentGraphId) })
          const seen = `${state.status}${state.epoch}`
          if (seen === holder.lastSeen || holder.renderQueued) return
          holder.lastSeen = seen
          holder.renderQueued = true
          requestAnimationFrame(() => {
            holder.renderQueued = false
            if (roomMirrorFor === holder && store?.contract === contract) rerenderCurrentSource()
          })
        },
      }),
    }
    roomMirrorFor = holder
    if (import.meta.env.DEV) (window as unknown as { __roomMirror?: RoomMirror }).__roomMirror = holder.mirror
  }
  return roomMirrorFor.mirror
}

function currentRoomVerbPort(contract: OrganismCellContract, graphId: string): ReturnType<RoomMirror['wrapVerbPort']> {
  const mirror = currentRoomMirror(contract)
  const holder = roomMirrorFor!
  let port = holder.verbPorts.get(graphId)
  if (!port) {
    port = mirror.wrapVerbPort(contract.rawMcp, graphId)
    holder.verbPorts.set(graphId, port)
  }
  return port
}

/**
 * DEV-ONLY instrument (the S0 proof reads it as `window.__queryStats`): every
 * face query's duration and completion time, per lane ('room' = the mirror's
 * service, 'remote' = the source mirror's / live path). Memoized per
 * underlying service so the fragments controller's identity comparison still
 * sees one object per service. Compiled out of production builds.
 */
interface QueryLaneStats { count: number; totalMs: number; maxMs: number; firstStartMs: number; lastEndMs: number }
const queryLaneStats: Record<string, QueryLaneStats> = {}
const instrumentedQueryServices = new WeakMap<QueryBlockService, QueryBlockService>()
function instrumentQueryService(service: QueryBlockService, lane: 'room' | 'remote'): QueryBlockService {
  if (!import.meta.env.DEV) return service
  const existing = instrumentedQueryServices.get(service)
  if (existing) return existing
  const stats = (queryLaneStats[lane] ??= { count: 0, totalMs: 0, maxMs: 0, firstStartMs: 0, lastEndMs: 0 })
  const wrapped: QueryBlockService = {
    async run(graphId, sparql, maxRows) {
      const started = performance.now()
      if (!stats.firstStartMs) stats.firstStartMs = started
      try {
        return await service.run(graphId, sparql, maxRows)
      } finally {
        const ms = performance.now() - started
        stats.count += 1
        stats.totalMs += ms
        if (ms > stats.maxMs) stats.maxMs = ms
        stats.lastEndMs = performance.now()
      }
    },
  }
  instrumentedQueryServices.set(service, wrapped)
  ;(window as unknown as { __queryStats?: typeof queryLaneStats }).__queryStats = queryLaneStats
  return wrapped
}

function currentFragmentOptions(config: WorkspaceConfig): WorkspaceFragmentsOptions | null {
  const activeStore = store
  const room = activeStore && sourceSelect.value === 'CELL_LIVE' && roomMirrorEnabled
    ? currentRoomMirror(activeStore.contract)
    : null
  if (room) void room.ensureOpen(currentGraphId)
  const roomService = room?.queryService(currentGraphId) ?? null
  const session = activeStore && sourceSelect.value === 'CELL_LIVE'
    ? {
        rest: activeStore.contract.rest,
        graphId: currentGraphId,
        // `nt` is already the authoritative complete named-graph read. Use
        // exact content identity (not a clock or lossy hash) so unchanged
        // polls are free while any graph-authored source/config triple causes
        // its fragment to be reloaded and revalidated.
        configRevision: activeStore.getState().read?.nt,
        // The room mirror when it is ready for this graph; otherwise the
        // source mirror's service, exactly as before S0.
        queryService: roomService
          ? instrumentQueryService(roomService, 'room')
          : instrumentQueryService(activeStore.contract.sourceMirror.surfaceQueryService(currentGraphId), 'remote'),
        objectService: currentObjectService(activeStore.contract),
        typedObjectService: typedObjectReader(),
        ...(hostedEvidenceService ? { evidenceService: hostedEvidenceService } : {}),
        // el Despacho W1 (plans/2026-09-15-despacho-design.md §7): the bead
        // under the cursor (`?focus=<iri>`), the tool port a word travels
        // through — the UNWRAPPED authority path, as `card.object` uses, so
        // the cloud2 proxy carries it on behalf of the viewer — and the
        // viewer's identity as the witness of that word.
        focus: currentFocus(),
        verbPort: room ? currentRoomVerbPort(activeStore.contract, currentGraphId) : activeStore.contract.rawMcp,
        witness: activeStore.contract.auth.userId() || null,
      }
    : null
  roomMirrorStamp.sync(
    room && roomMirrorStampShown ? room.state(currentGraphId) : null,
    room ? () => { void room.sync(currentGraphId) } : null,
  )
  // Unawaited, before the fragment load kicks off below — the confession
  // paints before the panes.
  observatoryFreshnessAttachment.sync(config, session)
  return workspaceFragments.optionsFor(config, session)
}

/**
 * The contested centre route's options (master §3 Slice 5, WS2 §6.2) — the
 * SAME `queryService`/`objectService` seam `currentFragmentOptions` builds
 * (`surfaceQueryService`/`currentObjectService`), because an ordinary
 * contested route has no `fragments` to fall back to (master §2.8).
 * `undefined` when the route is closed OR there is no live cell to resolve
 * it through — `renderConfig` below never sets `RenderWorkspaceOptions.
 * contested` in that case, so the assembler's `opts.contested` branch is
 * simply never taken (closed route ⇒ no centre-route override, not a
 * broken one).
 */
function currentContestedOptions(): WorkspaceContestedOptions | undefined {
  if (!currentContestedSurface || currentContestedSurface.graphId !== currentGraphId) return undefined
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') return undefined
  return {
    graphId: currentGraphId,
    queryId: SYNC_QUERY.conflictsOpen,
    queryService: activeStore.contract.sourceMirror.surfaceQueryService(currentGraphId),
    objectService: currentObjectService(activeStore.contract),
    selection: currentContestedSurface.selection,
    onSelect: (detail: SubjectRowActivateDetail) => {
      currentContestedSurface = {
        graphId: currentGraphId,
        selection: contestedSelectionFrom(detail, activeMirrorBundle(), currentGraphId),
      }
      rerenderCurrentSource()
    },
    onClose: () => {
      currentContestedSurface = null
      rerenderCurrentSource()
    },
  }
}

// ── the resolution flow (master §3 Slice 6, WS2 §6.6-6.7) ──────────────────
//
// `sh-object-intent` (§2.6) bubbles+composed from `<sh-object-card-view>`
// through every mount it can appear at — the contested split's own card
// leaf, and any future drill-down door (WS1 §8.2's `cardObjectDescriptor`).
// ONE listener on `hostEl` (the same `WIRE_*` pattern every other
// bubbling-custom-event seam in this file already uses) therefore reaches
// it regardless of which leaf raised it, with no per-mount wiring needed.

/** `objectKey`'s wire form is `vocabclassobjectId` (garden
 *  `source_sync.rs:758-760`) — split locally for a plain human label in
 *  dialogs/menus, the SAME separator `contested-surface.ts` and
 *  `source-mirror.ts`'s own `buildResolveCurrentOperation` use. Falls back
 *  to the raw key if malformed (never thrown — this is copy, not a guard). */
const OBJECT_KEY_SEPARATOR = String.fromCharCode(0x1f)

function objectKeyPartsForLabel(objectKey: string): { readonly className: string; readonly objectId: string } | null {
  const parts = objectKey.split(OBJECT_KEY_SEPARATOR)
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null
  return { className: parts[1], objectId: parts[2] }
}

function objectLabelFromKey(objectKey: string): string {
  const parts = objectKeyPartsForLabel(objectKey)
  return parts ? `${parts.className} ${parts.objectId}` : objectKey
}

function objectClassNameFromKey(objectKey: string): string {
  return objectKeyPartsForLabel(objectKey)?.className ?? objectKey
}

interface ActiveResolutionMenu {
  readonly objectKey: string
  readonly conflictId: string
  readonly className: string
  readonly proposals: readonly ResolutionMenuProposal[]
}

/** Set only while `commandMenuEl` is showing a RESOLUTION menu (as opposed
 *  to its usual shell-command menu) — checked first by the shared
 *  `mn-select` listener so the two menu vocabularies never cross. */
let activeResolutionMenu: ActiveResolutionMenu | null = null

function menuProposalsFrom(intent: Extract<ObjectCardIntent, { kind: 'resolve' }>): readonly ResolutionMenuProposal[] {
  return intent.proposals.map(proposal => ({
    operationId: proposal.operationId,
    sourceVersion: proposal.sourceVersion,
    observer: proposal.observer ?? null,
    isProjectedHead: proposal.isProjectedHead,
    record: proposal.record,
  }))
}

function handleObjectResolveIntent(intent: Extract<ObjectCardIntent, { kind: 'resolve' }>): void {
  const proposals = menuProposalsFrom(intent)
  const input: ResolutionMenuInput = {
    objectKey: intent.objectKey,
    conflictId: intent.conflictId,
    proposals,
    composeAvailable: true,
    pendingResolution: currentSourceMirror?.resolving.includes(intent.conflictId) ?? false,
  }
  activeResolutionMenu = {
    objectKey: intent.objectKey,
    conflictId: intent.conflictId,
    className: objectClassNameFromKey(intent.objectKey),
    proposals,
  }
  commandMenuContext = null
  commandMenuEl.items = resolutionMenuModel(input)
  commandMenuEl.show(intent.anchor, 'top-left')
}

function runResolutionIntent(intent: ResolveCurrentIntent): Promise<void> {
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') {
    return Promise.reject(new Error('SourceMirror: no live cell to resolve through'))
  }
  return activeStore.contract.sourceMirror.resolveCurrent(currentGraphId, intent).then(() => undefined)
}

/** The card's own DIRECT "Keep this one" per proposal (WS1 §6.5) — no menu,
 *  no dialog; the affordance IS the confirmation. */
function handleObjectKeepCandidateIntent(intent: Extract<ObjectCardIntent, { kind: 'keep-candidate' }>): void {
  runResolutionIntent({
    kind: 'keep',
    objectKey: intent.objectKey,
    conflictId: intent.conflictId,
    chosenOperationId: intent.chosenOperationId,
  }).then(() => {
    ok(`resolution: kept ${shortOperationId(intent.chosenOperationId)} · ${objectLabelFromKey(intent.objectKey)}`)
  }).catch((error: unknown) => {
    report({ what: "Couldn't finish resolving that conflict.", work: 'not-known', next: "Look at the contested item again before you choose.", error: error, log: 'resolution error' })
  })
}

function shortOperationId(operationId: string): string {
  return operationId.length <= 12 ? operationId : `${operationId.slice(0, 12)}…`
}

/** The menu-driven path (WS2 §6.6): both `keep:{id}` and `compose` land
 *  here, sharing the SAME "choose" dialog — `defaultChosenOperationId` is
 *  what "Keep this one" commits to if the user does not pivot to compose. */
function beginResolution(
  objectKey: string,
  conflictId: string,
  defaultChosenOperationId: string,
  className: string,
  proposals: readonly ResolutionMenuProposal[],
): void {
  const chosen = proposals.find(proposal => proposal.operationId === defaultChosenOperationId)
  void pickResolution({
    dialog: confirmationDialogEl,
    objectLabel: objectLabelFromKey(objectKey),
    proposalLabel: chosen?.observer ?? shortOperationId(defaultChosenOperationId),
    onKeep: () => runResolutionIntent({
      kind: 'keep',
      objectKey,
      conflictId,
      chosenOperationId: defaultChosenOperationId,
    }),
    onCompose: async () => {
      const record = await pickComposedRecord({
        dialog: confirmationDialogEl,
        objectLabel: objectLabelFromKey(objectKey),
        className,
        proposals,
      })
      if (record === null) return false
      await runResolutionIntent({ kind: 'compose', objectKey, conflictId, record })
      return true
    },
  }).then((choice) => {
    if (choice) ok(`resolution: ${choice} · ${objectLabelFromKey(objectKey)}`)
  }).catch((error: unknown) => {
    report({ what: "Couldn't finish resolving that conflict.", work: 'not-known', next: "Look at the contested item again before you choose.", error: error, log: 'resolution error' })
  })
}

function handleResolutionMenuSelect(menu: ActiveResolutionMenu, id: string): void {
  if (id === 'copy-key') {
    // navigator.clipboard exists only in secure contexts (HTTPS, localhost); a plain-HTTP LAN page has none.
    if (!navigator.clipboard?.writeText) {
      report({ what: "Couldn't copy the key.", work: NOTHING_CHANGED, next: "Select the key and copy it by hand.", error: 'SourceMirror: copying needs the clipboard, which this browser offers only over HTTPS or on localhost' })
      return
    }
    void navigator.clipboard.writeText(menu.objectKey).then(
      () => ok('copied the object key'),
      () => report({ what: "Couldn't copy the key.", work: NOTHING_CHANGED, next: "Select the key and copy it by hand.", error: 'SourceMirror: could not copy the object key to the clipboard' }),
    )
    return
  }
  if (id === 'compose') {
    const head = menu.proposals.find(proposal => proposal.isProjectedHead) ?? menu.proposals[0]
    if (!head) return
    beginResolution(menu.objectKey, menu.conflictId, head.operationId, menu.className, menu.proposals)
    return
  }
  if (id.startsWith('keep:')) {
    beginResolution(menu.objectKey, menu.conflictId, id.slice('keep:'.length), menu.className, menu.proposals)
  }
}

/** Conflict ids this session has already shown the lost-race dialog for.
 *  Never re-shown for the SAME conflict: the `rejected-permanent` row is
 *  retained forever for provenance and never re-flushed (master §2.3), so
 *  without this a stale row would re-raise the dialog on every unrelated
 *  re-render. */
const lostRaceShownFor = new Set<string>()

/** Detects a newly-landed targeted `rejected-permanent` +
 *  `stale_sync_conflict` row for a `resolveCurrent` this client authored
 *  and shows the lost-race dialog exactly once per conflict (WS2 §6.6.1). */
function checkForLostResolutionRaces(): void {
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') return
  const outbox = activeStore.contract.sourceMirror.manager(currentGraphId).outboxRecords()
  for (const record of outbox) {
    if (record.operation.kind !== 'resolveCurrent') continue
    if (record.status !== 'rejected-permanent' || record.errorCode !== 'stale_sync_conflict') continue
    const conflictId = typeof record.operation.conflictId === 'string' ? record.operation.conflictId : null
    if (!conflictId || lostRaceShownFor.has(conflictId)) continue
    lostRaceShownFor.add(conflictId)
    const objectKey = typeof record.operation.objectKey === 'string' ? record.operation.objectKey : ''
    void showLostRaceDialog({
      dialog: confirmationDialogEl,
      objectLabel: objectLabelFromKey(objectKey),
      // Authored fallback (used only when the outbox row itself carries no
      // testimony) — §7.1's terminology law binds this text because it is
      // NOT a verbatim authority quotation; "conflict" is banned here the
      // same way slice 6's `buildResolveCurrentOperation` refusal was
      // reworded (build-log.md, Slice 6 Divergence 3).
      testimony: record.error ?? "this proposal is no longer the live one for this object",
      onLookAgain: () => {
        currentContestedSurface = { graphId: currentGraphId, selection: { objectKey, conflictId } }
        rerenderCurrentSource()
      },
    })
  }
}

hostEl.addEventListener(OBJECT_INTENT_EVENT, ((event: CustomEvent<ObjectIntentDetail>) => {
  const intent = event.detail.intent
  if (intent.kind === 'resolve') {
    handleObjectResolveIntent(intent)
    return
  }
  if (intent.kind === 'keep-candidate') {
    handleObjectKeepCandidateIntent(intent)
    return
  }
  // 'inspect-candidate' — the card's own primary effect (toggling the
  // proposal's record open inline) is unconditional and already complete by
  // the time this event fires (WS1 C-D21); no host action is required.
}) as EventListener)

let pendingGrapevineAgentNavigation: unknown = null

// ── Files (CONTRACT-files v1, the cell's Files contract) ─────────────────────────────────────────
// The Files pane is a center route over the cell's Files contract: the left tree is the sidebar's artifacts section
// (called Files when the cell serves it), the center is the folder canvas or the list or the opened file, the right
// panel is the inspector. It exists only for a cell that advertises `files` version 1 (`FilesDiscovery`); every way in
// (the section's Open Files action, an artifacts folder or file in the tree, the palette) is absent otherwise. Edits
// are mediated commands through the contract; nothing here parses a file.
// (The Files state is declared beside the other menus near the top, so no early render meets it uninitialised.)

/** The OS file picker for the Files menu's "Upload files…": any type, several at once. */
function pickFilesForUpload(): Promise<readonly File[] | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
}

/** The Files shell for the live store, bound to the current graph; null off CELL_LIVE. */
function currentFilesShell(): FilesShell | null {
  if (!store || sourceSelect.value !== 'CELL_LIVE') {
    filesShell?.leave()
    return null
  }
  const contract = store.contract
  if (!filesShell || !filesClient || filesClientContract !== contract) {
    filesShell?.dispose()
    filesClientContract = contract
    filesClient = new FilesClient(contract, contract.mcp)
    filesShell = new FilesShell({
      client: filesClient,
      refresh: async () => {
        await refreshSidebarSections()
        // The commands read the tree from the binding: give them the refreshed sections now, not at the next frame.
        bindFilesShell()
      },
      onChange: () => rerenderCurrentSource(),
      onInfo: open => {
        // Show info replaces the right pane: make room for it (the inspector, even from a collapsed pane), and give the pane back on close.
        if (open) {
          if (infoRestorePanel === null && currentRightPanel !== 'inspector') { infoRestorePanel = currentRightPanel; transitionRightPanel('inspector') }
        } else if (infoRestorePanel !== null) {
          const back = infoRestorePanel
          infoRestorePanel = null
          transitionRightPanel(back)
        }
      },
      menu: showFilesMenu,
      canvasCommand: command => {
        const canvas = hostEl.querySelector('mn-files-canvas') as (HTMLElement & { command?: (c: typeof command) => void }) | null
        canvas?.command?.(command)
      },
      pickFiles: pickFilesForUpload,
      openDocument: (documentId, place) => {
        placeReturn = place
        currentSidebarSelectedId = null
        prepareDocumentIntent(currentGraphId, documentId, 'intent')
        sidebarOpenEmitter.emit({ documentId })
      },
    })
  }
  return filesShell
}

/** Bind the shell to what the shell knows now: the cell's advert, the graph's owner and role, the sidebar's tree. */
function bindFilesShell(): FilesShell | null {
  const shell = currentFilesShell()
  if (!shell || !filesClient) return null
  const discovery = filesDiscovery.state(filesClient, currentGraphId)
  const hosted = deploymentConfig.mode === 'hosted'
  const graph = hosted ? currentHostedGraph() ?? null : null
  // Folder-view records are keyed by the graph's directory owner: the owner the gateway route names, else the
  // directory's, else (a directory without owners) the signed-in person, so positions always save. Local: one owner.
  const owner = hosted ? routedGraphOwner(currentGraphId) ?? graph?.owner?.trim() ?? hostedAuthSession?.userId() ?? 'unknown-owner' : 'local'
  const ready = discovery.status === 'ready' ? discovery : null
  shell.bind({
    graphId: currentGraphId,
    ownerId: owner,
    graphIncarnation: ready?.graphIncarnation ?? '',
    writable: hosted ? graph?.role === 'owner' || graph?.role === 'editor' : true,
    advert: ready?.advert ?? null,
    sections: currentSidebarSections,
    entries: graphIndex().entries(),
    phone: filesPhoneMedia?.matches === true,
  })
  // A deep link to an assertion (`#evidence=<claim id>`) opens the file in the reader at that assertion, once.
  const link = parseEvidenceLink(window.location)
  if (link && shell.visible() && handledEvidenceLink !== window.location.hash) {
    handledEvidenceLink = window.location.hash
    shell.openEvidence(link.artifactId, link.id)
  }
  return shell
}
let handledEvidenceLink = ''

/** The owner a hosted graph's gateway route names (`/o/{owner}/g/{graph}`), when it names one. */
function routedGraphOwner(graphId: string): string | null {
  try {
    const base = store?.contract.runtime.graphBaseUrl(graphId) ?? ''
    const match = /\/o\/([^/]+)\/g\//.exec(new URL(base, window.location.href).pathname)
    return match ? decodeURIComponent(match[1]!) : null
  } catch { return null }
}

function filesVisible(): boolean {
  return bindFilesShell()?.visible() === true
}

/** Enter the Files pane (at a folder, or revealing a file); every other center route steps aside. */
function openFilesRoute(target: { readonly folderId?: string | null; readonly artifactId?: string }): boolean {
  const shell = bindFilesShell()
  if (!shell?.visible()) return false
  // A workflow plan outlives its document (it is hidden, never closed, while a document is open), and renderConfig yields the
  // Files route to it: were it left standing, the pane would open, be told to leave in the same render, and the click would
  // appear to do nothing.
  retireRivals('files')
  placeReturn = null
  if (target.artifactId) shell.openFile(target.artifactId)
  else shell.openFolder(target.folderId ?? null)
  currentSidebarSelectedId = target.artifactId ?? target.folderId ?? null
  rerenderCurrentSource()
  ok(`files: ${target.artifactId ? `file ${target.artifactId}` : `folder ${target.folderId ?? '(top)'}`}`)
  return true
}

/** Render a config into the host and return a one-line provenance summary. */
/** Instrumented entry to the shell render (`shrubbery:shell.render` measure; free when unobserved). */
function renderConfig(config: WorkspaceConfig, app: string | undefined): string {
  const end = perfSpan('shell.render')
  try {
    return renderConfigUntimed(config, app)
  } finally {
    reflectTitle()
    end()
  }
}

function renderConfigUntimed(config: WorkspaceConfig, app: string | undefined): string {
  // Boot assigns the graph without a setter: whatever a render shows, the channel names in the same graph.
  publishActiveDocument()
  const claim = ensureEditorClaim()
  const centerPanesVisible = editorClaims.size > 0 || centerPanesController.state.secondary !== null
  const paneEditorHosts = centerPaneEditorHostOptions()
  const chat = ensureChatClaim()
  const tagLens = currentTagLens
  const workflowPlan = !openDocId && !tagLens ? currentWorkflowPlan?.view ?? null : null
  const whiteboardOpen = !openDocId && !tagLens && currentWhiteboard && currentWhiteboard.graphId === currentGraphId ? currentWhiteboard : null
  const whiteboardPage = whiteboardOpen ? whiteboardPageView(whiteboardOpen) : null
  const panelBoard = openBoardForPanels()
  // Typed objects D8.2: an object opened full size takes the center, over a workflow it came from (which waits beneath).
  const objectPage = !openDocId && !tagLens && currentObjectPage ? objectPageView(currentObjectPage) : null
  // Leaving a workflow for anything else gives the right sidebar back what it showed before the workflow took it.
  if (!workflowPlan && workflowRestorePanel !== null) {
    const back = workflowRestorePanel
    workflowRestorePanel = null
    if (currentRightPanel === 'inspector') transitionRightPanel(back)
  }
  const zoteroSource = currentZoteroSourceSurface
  const artifactSurface = currentArtifactSurface
  const dailyNotes = sourceSelect.value === 'CELL_LIVE' ? dailyNoteRenderState() : null
  const mobileHome = sourceSelect.value === 'CELL_LIVE' ? currentHomeOptions() : null
  const home = dailyNotes?.showHomeRow ? mobileHome : null
  const contested = currentContestedOptions()
  const parkedWork = currentParkedWorkOptions()
  // The Files route yields to every other explicit center route, and stays closed once another took over.
  const filesShellNow = bindFilesShell()
  const filesBlocked = Boolean(openDocId || centerPanesVisible || tagLens || workflowPlan || whiteboardPage || objectPage || zoteroSource
    || artifactSurface || contested || parkedWork)
  if (filesBlocked) filesShellNow?.leave()
  const files = !filesBlocked && (app === undefined || app === 'garden') ? filesShellNow?.options() ?? null : null
  const filesInspector = files ? filesShellNow?.inspector() ?? null : null
  // A document opened out of the place offers the way back, to the same folder with its face, camera and selection kept.
  placeNoticeLazy().back(openDocId && placeReturn && !files && filesShellNow?.visible()
    ? {
        label: placeReturn.label,
        onBack: () => {
          const target = placeReturn
          if (target) void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId, folderId: target.folderId } })
        },
      }
    : null)
  // Preserve the saved notebook fragment on arrival; an explicit shell route
  // uses the ordinary editor center for this view, without writing UX state.
  config = withNotebookWorkspaceShell(config, {
    preferHostRoute: Boolean(openDocId || centerPanesVisible || tagLens || workflowPlan || whiteboardPage || objectPage || zoteroSource
      || artifactSurface || contested || parkedWork || files),
  })
  config = withHostApps(config, APP_HOST)
  const listed = barApps(deskApps(deriveAppTabs(config)))
  const fragments = currentFragmentOptions(config)
  const shellContext = currentShellContext()
  const filePaneState = filePaneController.snapshot(currentGraphKey())
  const filePaneLive = sourceSelect.value === 'CELL_LIVE' && store !== null
  // A Viewer's tree offers nothing that writes (the shell refuses it too, see viewer-mode).
  const filePaneWritable = filePaneLive && !hostedViewerGraph()
  const docked = companionsToDraw()
  const featureWorkspaceSnapshot = shellFeatureHost.workspaceSnapshot(shellContext, {
    app,
    ...(fragments ? { fragments } : {}),
    ...(contested ? { contested } : {}),
    ...(parkedWork ? { parkedWork } : {}),
    ...(files ? { files } : {}),
    shell: shellServices,
    ...(store ? { leafUi: store.contract.ui, historyService: docHistoryLeafServices(store.contract), wiresService: docWiresLeafServices(store.contract), commentsService: docCommentsLeafServices(store.contract), outlineService: docOutlineLeafServices(store.contract), inspectorService: inspectorLeafServices(store.contract) } : {}),
    ...(store && (app === undefined || app === 'garden') && (docked.centre || docked.right)
      ? { companions: { ...docked, commandContext: buildCommandContext, onClose: closeCompanion, onResize: resizeCompanion } }
      : {}),
    leftCollapsed: zenMode || currentPanelLayout.leftCollapsed,
    rightCollapsed: zenMode || currentPanelLayout.rightCollapsed || currentRightPanel === 'none',
    panelLayout: {
      // `null` = this app has no saved pixel override yet, so `undefined` lets
      // the runtime fall through to the region's own `sizeFraction` instead of Garden's pixel geometry.
      leftWidth: currentPanelLayout.leftPanelWidth ?? undefined,
      rightWidth: currentPanelLayout.rightPanelWidth ?? undefined,
      leftExpanded: currentPanelLayout.leftExpanded,
      leftSnap: LEFT_PANEL_SNAP,
      rightSnap: RIGHT_PANEL_SNAP,
      snapThreshold: PANEL_SNAP_THRESHOLD_PX,
      onReposition: handlePanelReposition,
      onLeftExpandedChange: handleLeftExpandedChange,
      onLeftCollapsedChange: handleLeftCollapsedChange,
      onRightCollapsedChange: handleRightCollapsedChange,
    },
    chrome: {
      activeApp: app ?? 'garden',
      // The app registry's list: what this graph declares opens in place, and the rest are links.
      tabs: listed.apps,
      appLabel: sophiaApp(currentApp ?? 'garden').label,
      appLinks: listed.appLinks,
      leftPanelMode: currentLeftPanelMode,
      rightPanel: currentRightPanel,
      panelShortcuts: isTauriHost() && (app === undefined || app === 'garden'),
      isDark: effectiveTheme(appliedSkin(), currentTheme) === 'dark',
      activeSkin: currentSkin,
      // The honest mirror state's bottom-bar projection (master §3 Slice 4).
      // Off CELL_LIVE there is no mirror at all — `null` keeps the legacy
      // inert slot rather than a fabricated "unknown" badge for a source
      // that was never going to have one.
      sourceStatus: sourceSelect.value === 'CELL_LIVE' ? sourceStatusModel(currentSourceMirror) : null,
      quickClip: {
        available: sourceSelect.value === 'CELL_LIVE' && store !== null,
        status: quickClipStatus,
        error: quickClipError,
        onRequest: detail => { void handleQuickClipRequest(detail) },
        onReset: () => resetQuickClip(),
        onOpenChange: (open: boolean) => handleQuickClipOpenChange(open),
      },
      ...(SELF_HOST ? { chatAvailable: !chatHidden(), ...selfHostWorkspaceChrome() } : {}),
      ...(deploymentConfig.mode === 'hosted' ? {
        workspaces: workspaceSummaries(),
        workspaceStatus: hostedGraphsStatus,
        workspaceError: hostedGraphsError,
        // Workspaces are keyed by owner and id (see hostedGraphKey); the active one is this page's graph.
        activeWorkspaceId: currentGraphKey(),
        workspaceBusyId: hostedWorkspaceBusyId,
        onWorkspaceRefresh: () => { void refreshHostedGraphs() },
        onWorkspaceSelect: (workspace: WorkspaceSummary) => { void switchHostedWorkspace(workspaceRef(workspace)) },
        onWorkspaceCreate: () => { void createHostedWorkspace() },
        onWorkspaceDelete: (workspace: WorkspaceSummary) => { void deleteHostedWorkspace(workspace) },
      } : {}),
    },
    sidebar: {
      // The tree without companions (a reader's text beside its PDF, a person's notes on a file): the file's page reaches them.
      sections: filesSidebarSections(filesShellNow?.visible() ? filesShellNow.treeSections(currentSidebarSections) : currentSidebarSections, filesShellNow?.visible() === true),
      searchQuery: currentSidebarSearchQuery,
      searchPlaceholder: msg('Filter files'),
      pinnedDocuments: mobileHome?.pinned,
      onOpenTasks: sourceSelect.value === 'CELL_LIVE' && currentSidebarStatus === 'ready' ? openTasks : undefined,
      onOpenPin: ({ graphId, documentId, split }) => {
        if (graphId !== currentGraphId || !homeActivityStore.isPinned(currentGraphKey(), documentId)) return
        void shellServices.navigation.open({
          target: { kind: 'document', graphId, documentId },
          ...(split ? { placement: { in: 'split' as const } } : {}),
        })
      },
      onUnpin: ({ graphId, documentId }) => {
        if (graphId !== currentGraphId) return
        homeActivityStore.setPinned(currentGraphKey(), documentId, false)
        rerenderCurrentSource()
      },
      onGraphSearch: ({ query }) => openDocumentSwitcher('all', query),
      activeId: activeSurfaceDocumentId(),
      selectedId: currentSidebarSelectedId ?? openRowId(),
      selectedIds: sidebarSelectedIds(filePaneState.selectedIds),
      presentation: currentPanelLayout.leftExpanded ? 'columns' : 'tree',
      sort: filePaneState.sort,
      grouping: filePaneState.grouping,
      columnPaths: filePaneState.columnPaths,
      status: sourceSelect.value === 'CELL_LIVE' ? currentSidebarStatus : 'ready',
      error: currentSidebarError,
      operation: currentMobileFileOperation?.graphId === currentGraphId
        ? currentMobileFileOperation
        : null,
      capabilities: {
        createDocument: filePaneWritable,
        createWorkflow: workflowRunsOffered(),
        upload: filePaneWritable,
        createFolder: filePaneWritable,
        refresh: sourceSelect.value === 'CELL_LIVE',
        sort: true,
        group: true,
        multiSelect: true,
        dragDrop: filePaneWritable,
        contextMenu: filePaneWritable,
      },
      onSearchChange: ({ query }) => {
        currentSidebarSearchQuery = query
        rerenderCurrentSource()
      },
      onSelectionChange: (detail: FilePaneSelectionDetail) => {
        filePaneController.setSelection(currentGraphKey(), detail)
        currentSidebarSelectedId = detail.ids.at(-1) ?? null
        rerenderCurrentSource()
      },
      onSortChange: (detail: FilePaneSortChangeDetail) => {
        filePaneController.setSort(currentGraphKey(), detail.sort)
        rerenderCurrentSource()
      },
      onGroupingChange: (detail: FilePaneGroupingChangeDetail) => {
        filePaneController.setGrouping(currentGraphKey(), detail.grouping)
        rerenderCurrentSource()
      },
      onColumnPathChange: (detail: FilePaneColumnPathChangeDetail) => {
        filePaneController.setColumnPath(currentGraphKey(), detail)
        rerenderCurrentSource()
      },
      onNodeIntent: (detail: SidebarNodeDetail) => {
        if ((detail.node.kind ?? 'document') !== 'document') return
        prepareDocumentIntent(currentGraphId, detail.id, 'intent', 125)
      },
      onNodeIntentEnd: (detail: SidebarNodeDetail) => {
        if ((detail.node.kind ?? 'document') !== 'document') return
        cancelDocumentIntent(currentGraphId, detail.id)
      },
      onNodeOpen: handleSidebarNodeOpen,
      onNodeToggle: handleSidebarNodeToggle,
      onNodeDrop: handleSidebarNodeDrop,
      onAction: handleSidebarAction,
      onFileDrop: (files: FileList) => { void handleSidebarFileDrop(files) },
      onOperationRecovery: detail => { void recoverMobileFileOperation(detail) },
      onSectionAction: ({ sectionId, actionId }) => {
        // The one tree's section is `tree` (filesSidebarSections puts the action there); `artifacts` was the two-tree layout's.
        if ((sectionId === 'tree' || sectionId === 'artifacts') && actionId === FILES_SECTION_ACTION) {
          void shellServices.navigation.open({ target: { kind: 'place', place: 'files', graphId: currentGraphId } })
        }
      },
    },
    ...(dailyNotes ? { dailyNotes } : {}),
    ...(home ? { home } : {}),
    ...(mobileHome ? { mobileHome } : {}),
    // For the count on the tab. The view itself is the Comments leaf.
    comments: { comments: currentDocumentComments() },
    inspector: {
      info: filesShellNow?.infoOpen ? {
        model: filesShellNow.infoModel(),
        onClose: () => filesShellNow.closeInfo(),
        onRename: detail => { void filesShellNow.infoRename(detail.name) },
        onAction: detail => { void filesShellNow.infoAction(detail.action) },
      } : null,
      // What Files has chosen is the page's to show. Anything else is the Inspector leaf's, which follows the selection.
      model: filesInspector,
      onClose: () => setRightPanel('none', 'inspector close'),
      workflow: objectPage ? null : workflowPlan,
    },
    graphPanel: currentGraphPanelOptions(),
    wirePinnedDocs: currentPinnedWireDocs,
    wirePinnedNodes: currentPinnedWireNodes,
    wirePinnedBlocks: currentPinnedWireBlocks,
    wirePinnedBlockContexts: currentPinnedWireBlockContexts,
    wirePinnedNodeContexts: currentPinnedWireNodeContexts,
    ...(tagLens
      ? {
          tagLens: {
            tagName: tagLens.tagName,
            tasks: tagLens.tasks,
            taskRestore: tagLens.taskRestore,
            status: tagLens.status,
            blocks: tagLens.blocks,
            error: tagLens.error ?? null,
            onRefresh: ({ tagName }) => {
              void refreshTagLens(tagName, tagLens.tasks)
            },
            onOpenBlock: handleTagLensOpenBlock,
            onBack: tagOrigin?.onBack ?? (tagLens.tasks ? showHome : undefined),
          },
        }
      : {}),
    ...(workflowPlan ? { workflowPlan } : {}),
    ...(whiteboardPage ? { whiteboardPage } : {}),
    ...(objectPage ? { objectPage } : {}),
    ...(zoteroSource
      ? {
          zoteroSource: {
            artifactId: zoteroSource.artifactId,
            zoteroKey: zoteroSource.zoteroKey,
            graphId: zoteroSource.graphId,
            item: zoteroSource.item,
            annotations: zoteroSource.annotations,
            incomingWires: zoteroSource.incomingWires,
            promotedAnnotationKeys: zoteroSource.promotedAnnotationKeys,
            loading: zoteroSource.status === 'loading',
            error: zoteroSource.error ?? null,
            notice: zoteroSource.connection ? zoteroNotice(zoteroSource.connection) : null,
            busy: zoteroSource.busy ?? false,
            opens: zoteroOpener(zoteroSource.connection ?? zoteroConnection),
            onNoticeAction: ({ id }: { readonly id: string }) => {
              void handleZoteroSourceNotice(id)
            },
            onReload: (detail: ZoteroSourceBaseDetail) => {
              void refreshZoteroSource(detail)
            },
            // A link opens by itself; only the shell's way needs doing.
            onOpenZotero: ({ url }: ZoteroSourceOpenZoteroDetail) => {
              if (zoteroOpener(currentZoteroSourceSurface?.connection ?? zoteroConnection) === 'shell') void openInZotero(url)
            },
            onOpenTag: handleZoteroSourceOpenTag,
            onOpenDocument: handleZoteroSourceOpenDocument,
            onPromoteAnnotation: (detail: ZoteroSourcePromoteAnnotationDetail) => {
              void handleZoteroSourcePromote(detail)
            },
          },
        }
      : {}),
    ...(artifactSurface
      ? {
          artifact: {
            graphId: artifactSurface.graphId,
            artifactId: artifactSurface.artifactId,
            title: artifactSurface.title,
            mimeType: artifactSurface.mimeType,
            fileType: artifactSurface.fileType,
            artifactStatus: artifactSurface.artifactStatus,
            ingestedDocumentId: artifactSurface.ingestedDocumentId,
            previewUrl: artifactSurface.previewUrl,
            previewHtml: artifactSurface.previewHtml,
            previewIdentity: artifactSurface.previewIdentity,
            allowHtmlScripts: false,
            status: artifactSurface.status,
            error: artifactSurface.error ?? null,
            onRefresh: refreshArtifactPreview,
            onHistoryOpen: handleArtifactHistoryOpen,
            onEditOpen: handleArtifactEditOpen,
            onDownload: handleArtifactDownload,
            onOpenDocument: handleArtifactOpenDocument,
            editor: artifactSurface.editorOpen
              ? {
                  open: true,
                  srcUrl: artifactSurface.previewUrl,
                  mimeType: artifactSurface.mimeType,
                  prompt: artifactSurface.editorPrompt,
                  generationTarget: artifactSurface.editorGenerationTarget,
                  generating: artifactSurface.editorGenerating,
                  generationError: artifactSurface.editorGenerationError ?? null,
                  onCancel: handleArtifactEditorCancel,
                  onSave: (detail: ArtifactEditorSaveDetail) => {
                    void handleArtifactEditorSave(detail)
                  },
                  onGenerate: handleArtifactEditorGenerate,
                }
              : null,
            history: artifactSurface.historyOpen
              ? {
                  graphId: artifactSurface.graphId,
                  artifactId: artifactSurface.artifactId,
                  status: artifactSurface.historyStatus,
                  error: artifactSurface.historyError ?? null,
                  revisions: artifactSurface.historyRevisions,
                  restoringRevisionId: artifactSurface.historyRestoringRevisionId,
                  onClose: handleArtifactHistoryClose,
                  onRefresh: handleArtifactHistoryRefresh,
                  onRestore: (detail: ArtifactHistoryRevisionDetail) => {
                    void handleArtifactHistoryRestore(detail)
                  },
                }
              : null,
          },
        }
      : {}),
    // Pane layout/history is session-owned; each visible document gets one stable
    // provider claim while picker/comments/wire ownership follows only the active pane.
    ...(centerPanesVisible
      ? {
          centerPanes: {
            projection: currentCenterPanes(),
            editorHosts: paneEditorHosts,
            paneHeadings: centerPaneHeadings(),
            paneFolders: centerPaneFolders(),
            onFolderOpen: handlePaneFolderOpen,
            tocOpenPaneId: currentTocOpenPaneId,
            onTocToggle: handleTocToggle,
            onTocNavigate: handleTocNavigate,
            onOpen: handleCenterPaneOpen,
            onFocus: handleCenterPaneFocus,
            onClose: handleCenterPaneClose,
            onNavigate: handleCenterPaneNavigate,
            onResize: handleCenterPaneResize,
          },
        }
      : {}),
    ...(!openDocId && !panelBoard
      ? { wirePanel: { status: 'idle' as const, capabilities: { createDocumentWire: false, refresh: false } } }
      : {}),
    ...(!claim && panelBoard
      ? {
          editorWireBundle: currentWireBundle,
        }
      : {}),
    ...(claim
      ? {
          editorWireBundle: currentWireBundle,
          editorSalienceBundle: currentSalienceBundle,
        }
      : {}),
    ...(chat
      ? {
          chatHost: {
            service: chat.service,
            sessionId: chat.sessionId,
            graphId: currentGraphId,
            presentation: chatPresentation,
            composerReferenceResolver: resolveChatWikiLinks,
            onSurfaceAction: handleChatSurfaceAction,
            onHeaderAction: handleChatHeaderAction,
            conversationHome: chatConversationHome,
            workspace: chatWorkspace,
            // Credits are a hosted account's: a local workspace has no ledger and no Billing to go to,
            // so it gets neither the balance line nor a button that goes nowhere.
            ...(deploymentConfig.mode === 'hosted' ? { credits: chatCredits } : {}),
          },
        }
      : {}),
  })
  const salienceAccess = currentSalienceWriteAccess()
  const coreWorkspaceSnapshot: RenderWorkspaceOptions = openDocId
    ? {
        ...featureWorkspaceSnapshot,
        editorDocumentAccess: {
          ...(featureWorkspaceSnapshot.editorDocumentAccess ?? { readOnly: false }),
          salienceWritable: salienceAccess.writable,
          salienceWriteReason: salienceAccess.reason,
        },
      }
    : featureWorkspaceSnapshot
  const featuredSnapshot = mobileShellFeatureHost.workspaceSnapshot(
    shellContext,
    coreWorkspaceSnapshot,
  )
  // A public Sophia's visitor edits only its own notes in the visitors' folder (gardend enforces it; the editor
  // just does not offer the rest). Applied last: no feature may hand a visitor an editable document.
  const visitor = activeVisitor()
  const workspaceSnapshot: typeof featuredSnapshot = visitor && openDocId
    ? {
        ...featuredSnapshot,
        editorDocumentAccess: {
          ...(featuredSnapshot.editorDocumentAccess ?? { readOnly: false }),
          ...visitorDocumentAccess(graphEntry, currentGraphId, openDocId, visitor, visitorFolderLabel(visitor), visitorOwnedIds()),
          salienceWritable: false,
          salienceWriteReason: 'Visitors read the ratings.',
        },
      }
    : openDocId && hostedViewerGraph()
      ? {
          ...featuredSnapshot,
          editorDocumentAccess: {
            ...(featuredSnapshot.editorDocumentAccess ?? { readOnly: false }),
            ...viewerDocumentAccess(),
            salienceWritable: false,
            salienceWriteReason: msg('sharing.viewerRatings'),
          },
        }
      : featuredSnapshot
  // Lit intentionally preserves unmanaged siblings in its render container.
  // Retire the static pre-module boot shell before the first managed frame so
  // it cannot remain stacked above the live Surface workspace. Same for a
  // lingering error panel from a failed earlier load (same unmanaged-sibling
  // rule) — a successful render supersedes it.
  hostEl.querySelector(':scope > .boot-placeholder')?.remove()
  clearCellErrorPanel(hostEl)
  applyOpenDocumentAccess(paneEditorHosts, workspaceSnapshot.editorDocumentAccess ?? null)
  renderWorkspace(config, { container: hostEl, ...workspaceSnapshot, editorCommentPaint: currentCommentPaint(), surface: true })
  for (const listener of [...commentsPageListeners]) listener()
  publishActiveBlock()
  tellOutlinePage()
  // Install the config's selection edges over the real faces + bus, right after
  // the render host builds the panes. Idempotent on reload (disposer runs first).
  installSelectionEdges(config)
  // Mirror the SAME edges into the opt-in dev overlay (behavior vs diagram).
  updateEdgeOverlay(config)
  // A fresh render replaces the chrome — re-apply the controlled skin/theme
  // pressed-state props so the toggles reflect the live [data-skin]/[data-theme].
  reflectChromeState()
  const postRenderEpoch = ++workspacePostRenderEpoch
  void workspaceSurfaceReady(hostEl).then(() => {
    if (postRenderEpoch !== workspacePostRenderEpoch) return
    void syncCurrentExcalidrawRuntime()
    labelInertPlaceholders()
    reflectChromeState()
    shellFeatureHost.afterWorkspaceRender(shellContext, workspaceSnapshot)
    if (pendingGrapevineAgentNavigation) {
      const request = pendingGrapevineAgentNavigation
      pendingGrapevineAgentNavigation = null
      const current = currentShellContext()
      if (current.app === 'grapevine' && acceptsGrapevineNavigation(current.contract, current.graphId, request)) {
        hostEl.querySelector<MnGrapevinePane>('mn-grapevine-pane')?.onAgentRequest?.(request.agentRef)
      }
    }
    mobileShellFeatureHost.afterWorkspaceRender(shellContext, workspaceSnapshot)
    visualViewportFrameController.refresh()
  })
  schedulePendingZoteroPromotionDrain()
  const regionCount = Object.keys(config.regions).length
  const panelCount = Object.keys(config.panels).length
  const chrome = Array.from(hostEl.querySelectorAll('*'))
    .filter(el => el.tagName.includes('-') && customElements.get(el.tagName.toLowerCase()))
    .map(el => el.tagName.toLowerCase())
  return (
    `config "${config.id}" · regions: ${regionCount} · panels: ${panelCount} · app: ${app ?? '(default)'}\n` +
    `upgraded chrome: ${chrome.length ? [...new Set(chrome)].join(', ') : '(none)'}`
  )
}

// ── Mode A: textarea N-Triples → config → render host → DOM ───────────────────
function renderFromEditor(): void {
  const nt = editor.value
  const app = currentApp
  let config: WorkspaceConfig
  try {
    const triples = parseNT(nt)
    config = parseTriplesToConfig(triples)
  } catch (e) {
    report({ what: "Couldn't read that layout.", work: { safe: "The page is as it was." }, next: "Fix the triples and apply again.", error: e, log: 'parse error (shell left as-is, no faked data)' })
    return
  }
  try {
    const summary = renderConfig(config, app)
    ok(`parsed ${parseNT(nt).length} triples →\n${summary}`)
  } catch (e) {
    report({ what: "Couldn't draw that layout.", work: 'not-known', next: "Reload the page.", error: e, log: 'render error' })
  }
}

function loadPreset(name: string): void {
  const make = PRESETS[name]
  if (!make) return
  editor.value = make()
  renderFromEditor()
}

/**
 * The shell render, folded: every call marks the shell dirty and one render runs in the next animation
 * frame (see cell/render-scheduler.ts). ~190 callers keep this name; the few that read the DOM straight
 * after asking use `rerenderNow()`.
 */
function rerenderCurrentSource(): void {
  renderScheduler().request()
}

/** Render the shell now (and drop any pending render). For callers that read the DOM straight after. */
function rerenderNow(): void {
  renderScheduler().renderNow()
}

function renderCurrentSourceNow(): void {
  reflectWorkspaceLifetimeAndReapply()
  if (sourceSelect.value === 'CELL_LIVE') {
    if (store) renderCellState(store.getState(), configStore?.get())
  } else if (sourceSelect.value === 'EMPORIUM_LIVE') {
    if (emporium) renderEmporiumState(emporium.getState())
  } else {
    renderFromEditor()
  }
}

// Created on first use: function declarations are hoisted, a `const` here would not be.
let renderSchedulerInstance: RenderScheduler | null = null
function renderScheduler(): RenderScheduler {
  renderSchedulerInstance ??= createRenderScheduler(renderCurrentSourceNow, {
    onRequest: coalesced => perfCount(coalesced ? 'shell.render.coalesced' : 'shell.render.requests'),
  })
  return renderSchedulerInstance
}

localeSource.subscribe(() => rerenderCurrentSource())

// ── Mode B: gardend cell (live) — read :ux:config through the contract ─────────
//
// Browser transport = the SAME-ORIGIN Vite proxy at /cell (see vite.config.ts).
// The proxy injects the bearer + targets the random loopback port SERVER-SIDE,
// so the token/port NEVER appear in browser JS. We pass NO token here.
let store: OrganismSessionStore | null = null
let customCssController: CustomCssController | null = null
let stopWorkspaceFollow: (() => void) | null = null
let configStore: ShrubberyStore<WorkspaceConfig> | null = null
let stopPoll: (() => void) | null = null
let stopStoreSubscription: (() => void) | null = null
let stopSourceMirrorSubscription: (() => void) | null = null

// ── the honest mirror state (master spec §2.1, §2.17, §3 Slice 3) ──────────
//
// The mirror publishes on every outbox write (source-mirror.ts's `publish`)
// plus every open/pull/flush — `applySourceMirrorState` is the ONE writer of
// this shell state and the throttling boundary: chrome re-renders (later
// slices) on any change, the sidebar re-queries only when a document-plane
// truth actually moved.
let currentSourceMirror: SourceMirrorState | null = null
/**
 * `${documentId}:${status}` per DOCUMENT-BEARING outbox row, sorted, joined
 * — captured and STORED at publish time (master §2.17's fix: the version
 * this replaces read the CURRENT live manager on both sides of the `!==`
 * comparison, comparing a value to itself, which can never be true). Reset
 * to `''` everywhere `currentSourceMirror` resets to `null` — otherwise the
 * first publish for a new graph could coincidentally match the previous
 * graph's signature and skip the refresh that populates the sidebar.
 */
let currentDocumentOutboxSignature = ''

/**
 * The contested centre route's OWN state (master §3 Slice 5, WS2 §6.2) —
 * `null` when the route is closed. Deferred by Slice 3 ("for Slice 5's own
 * agent to add that branch when it builds `currentContestedSurface`") and
 * built here.
 */
let currentContestedSurface: ContestedSurfaceState | null = null

/**
 * The parked-work face's own LOADED projection (master §3 Slice 8, WS3
 * §5.4) — refreshed independently of whether the route is currently open
 * (the sidebar's "Parked work" section reads it too). `null` off CELL_LIVE
 * or before the first load for this graph.
 */
let currentParkedWork: ParkedWorkModel | null = null

/**
 * The parked-work centre route's OWN open/closed state — mirrors the
 * `currentContestedSurface`/`currentContestedOptions()` split (master
 * §2.9): the MODEL (`currentParkedWork`) and whether the ROUTE is showing
 * it are independent axes. `null` when the route is closed.
 */
let currentParkedWorkRoute: { readonly graphId: string; readonly focusRecoveryKey: string | null } | null = null

/**
 * master §3 Slice 9. The reapply pipeline's own driver + its live view,
 * mirroring the `currentContestedSurface`/`currentParkedWork` split: the
 * CONTROLLER is per-graph (bound to one `runtime`/`activation`/`userId`/
 * `graphId` at construction) and rebuilt whenever the active graph
 * changes; the VIEW is what `<mn-restore-overlay>` renders, pushed by the
 * controller's own `onView`. `currentReapplyContestedHandoffs` is the
 * handoff to workstream 2 (03 §7.6) held just long enough for the
 * overlay's own primary dismiss action to open the contested surface —
 * `<mn-restore-overlay>` renders `.message` as plain text (RA-8's own
 * copy already NAMES the count; it is not itself a clickable HO-2 link).
 */
let currentReapplyController: ReapplyController | null = null
let currentReapplyControllerGraphId: string | null = null
let currentReapplyView: ReapplyView | null = null
let currentReapplyOutcome: ReapplyOutcome | null = null
let currentReapplyContestedHandoffs: readonly ContestedHandoff[] = []

/** (Re)builds the reapply controller for `graphId`, disposing any prior
 *  one bound to a DIFFERENT graph — `ReapplyController` binds its runtime/
 *  activation/userId/graphId once at construction (03 §7.2). `null` off
 *  CELL_LIVE, matching every other per-graph accessor in this file. */
function reapplyControllerFor(graphId: string): ReapplyController | null {
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') return null
  if (currentReapplyController && currentReapplyControllerGraphId === graphId) return currentReapplyController
  currentReapplyController?.dispose()
  currentReapplyController = new ReapplyController({
    runtime: activeStore.contract.sourceMirror,
    activation: activeStore.contract.documentActivation,
    userId: activeStore.contract.auth.userId(),
    graphId,
    graphTitle: currentGraphTitle() || graphId,
    onView: (view) => {
      currentReapplyView = view
      rerenderCurrentSource()
    },
    onContested: (handoffs) => {
      currentReapplyContestedHandoffs = handoffs
    },
  })
  currentReapplyControllerGraphId = graphId
  return currentReapplyController
}

/**
 * RA-12/RA-13 (03 §9) — both `<mn-restore-overlay>` terminal events
 * converge here (`app-routes.ts`'s own `reapplyOverlayTemplate` binds
 * both `mn-restore-overlay-reload` and `-dismiss` to one `onPrimary`,
 * since the component already routes the correct SEMANTIC meaning
 * through which event it emits per `operationState`). On `succeeded`,
 * "Open {graphTitle}" leaves the parked-work route — landing directly on
 * the contested surface if the run produced any `ContestedHandoff`
 * (HO-1's own copy: "Open them to settle"), otherwise just closing it.
 * On `failed`/`rolled_back`, "Back to parked work" leaves the route open.
 */
function handleReapplyPrimary(): void {
  const succeeded = currentReapplyOutcome?.stage === 'succeeded'
  currentReapplyView = null
  if (succeeded) {
    const handoffs = currentReapplyContestedHandoffs
    currentReapplyContestedHandoffs = []
    currentParkedWorkRoute = null
    const first = handoffs[0]
    // A real `outcome:'conflict'` always names a `conflictId` (garden's own
    // `stable_outcome`, `source_sync.rs:1414-1420`); `null` is the
    // defensive branch of the TYPE, not an expected runtime case.
    if (first && first.conflictId !== null) {
      currentContestedSurface = {
        graphId: currentGraphId,
        selection: { objectKey: first.objectKey, conflictId: first.conflictId },
      }
    }
  }
  rerenderCurrentSource()
}

/** RA-12b — the secondary action on `succeeded` only ("Back to parked
 *  work" beside "Open {graphTitle}"): dismiss the overlay, stay put. */
function handleReapplySecondary(): void {
  currentReapplyView = null
  rerenderCurrentSource()
}

/** The reapply overlay's real props (master §3 Slice 9, WS3 §9's copy
 *  deck) — RA-12/RA-12b/RA-13 need the live `graphTitle`, which
 *  `app-routes.ts` does not otherwise carry. */
function currentReapplyOptions(): {
  readonly view: ReapplyView | null
  readonly primaryLabel: string
  readonly secondaryLabel: string
  readonly onPrimary: () => void
  readonly onSecondary: () => void
} {
  const stage = currentReapplyView?.stage
  const graphTitle = currentGraphTitle() || currentGraphId
  return {
    view: currentReapplyView,
    primaryLabel: stage === 'succeeded'
      ? `Open ${graphTitle}`
      : stage === 'failed' || stage === 'rolled_back'
        ? 'Back to parked work'
        : '',
    secondaryLabel: stage === 'succeeded' ? 'Back to parked work' : '',
    onPrimary: handleReapplyPrimary,
    onSecondary: handleReapplySecondary,
  }
}

/**
 * Mounts the ordinary per-graph workspace's OWN lifetime banner + reapply
 * overlay (bundle audit findings 2/3, 2026-07-31) — the same fix
 * `organismAppRouteOptions()` already applies for app-route frames, routed
 * through the identical `lifetimeBannerTemplate`/`reapplyOverlayTemplate`
 * (`app-routes.ts`), into the two shell-owned slots flanking `#host` in
 * `index.html`'s `.shell-pane`. `render-workspace.ts` itself stays
 * untouched — its own doc comment disclaims owning any banner/overlay
 * stack, so this is a shell-owned layer BOTH frames share, not a change to
 * that island's contract.
 *
 * Called from `rerenderCurrentSource()` — the one funnel every mirror-fence
 * publish (`applySourceMirrorState`) and every reapply-view push
 * (`reapplyControllerFor`'s `onView`) already routes through — so a fence
 * raised from CELL_LIVE and a reapply run started from the real
 * `parked-work` face's row action both reach these slots for real, with no
 * new trigger wiring of their own. Unconditional exactly like
 * `organismAppRouteOptions()`'s own `lifetime`/`reapply` reads: off
 * CELL_LIVE both compute to an inert state (`lifetimeBannerStateFor()`
 * returns `null` without a live `currentSourceMirror`), so the slots simply
 * render nothing outside a live graph, the same as before this fix.
 */
function reflectWorkspaceLifetimeAndReapply(): void {
  // While Settings owns the route frame, its mount is the single banner /
  // overlay owner. A background publish may still enter the normal rerender
  // funnel, so enforce the hand-off here too rather than relying only on the
  // transition's opening edge.
  if (settingsOverlayTransition.isOpen) {
    clearWorkspaceLifetimeAndReapply()
    return
  }
  litRender(
    lifetimeBannerTemplate({
      state: lifetimeBannerStateFor(),
      onAdopt: handleLifetimeAdopt,
      onViewParked: handleLifetimeViewParked,
    }),
    workspaceLifetimeBannerSlot,
  )
  litRender(reapplyOverlayTemplate(currentReapplyOptions()), workspaceReapplyOverlaySlot)
}

/** Remove the ordinary workspace's transient chrome while a route frame owns it. */
function clearWorkspaceLifetimeAndReapply(): void {
  litRender(null, workspaceLifetimeBannerSlot)
  litRender(null, workspaceReapplyOverlaySlot)
}

/** The current graph's resident bundle, or `undefined` off CELL_LIVE, before
 *  the first pull, or when the graph is fenced/unusable — the SAME rule
 *  `bundleFor` already applies (`source-mirror-runtime.ts`). Shared by
 *  `contestedSelectionFrom`'s join and `reconcileContestedSelection`'s
 *  per-epoch re-check — one accessor, not two independent reads. */
function activeMirrorBundle(): SourceBundle | undefined {
  return store?.contract.sourceMirror.bundleFor(currentGraphId)
}

/** The current graph's live outbox rows, or `[]` off CELL_LIVE or before the
 *  first pull. Shared by `documentOutboxSignature` and the sidebar's
 *  pending/parked decoration (master §3 Slice 4) — one accessor, not two
 *  independent reads of the same manager. */
function currentSourceOutboxRecords(): readonly SourceOutboxRecord[] {
  return store?.contract.sourceMirror.manager(currentGraphId).outboxRecords() ?? []
}

function documentOutboxSignature(): string {
  return currentSourceOutboxRecords()
    .flatMap((row) => {
      const id = documentIdOf(row.operation)
      return id === null ? [] : [`${id}:${row.status}`]
    })
    .sort()
    .join('|')
}

/** Whether the local copy was answering this graph's reads at the last mirror publish (`sourceMirror.copyAnswers`). */
let currentLocalCopyAnswers = false

/** The ONLY writer of shell source-mirror state (master §4.2's seam). */
function applySourceMirrorState(state: SourceMirrorState): void {
  const previous = currentSourceMirror
  const previousSignature = currentDocumentOutboxSignature
  const signature = documentOutboxSignature()
  const copyAnswered = currentLocalCopyAnswers
  const copyAnswers = store?.contract.sourceMirror.copyAnswers(currentGraphId) === true
  currentSourceMirror = state
  currentDocumentOutboxSignature = signature
  currentLocalCopyAnswers = copyAnswers
  // A new epoch re-folds every conflict (Garden `fold_current_objects`). A
  // selection whose `conflictId` is gone must not keep the card wearing a
  // stance for a disagreement that no longer exists in this local copy.
  if (currentContestedSurface && state.epoch !== previous?.epoch) {
    currentContestedSurface = reconcileContestedSelection(currentContestedSurface, activeMirrorBundle())
  }
  // master §3 Slice 6, WS2 §6.6.1 — shown at most once per conflictId; a
  // cheap outbox scan on every publish, the same cost class as
  // `documentOutboxSignature()` above.
  checkForLostResolutionRaces()
  rerenderCurrentSource()
  if (sourceMirrorRefreshDecision(previous, previousSignature, state, signature, copyAnswered, copyAnswers)) {
    void refreshSidebarSections()
  }
  // master §3 Slice 8, WS3 §5.4 — "whenever state.fenced or state.parked
  // changes, and on activation" (the latter is `startCellMode`'s own call).
  // Strengthened beyond the literal text to include `nonDocumentParked`:
  // graph-scoped loose operations feed the SAME model's `looseOperations`,
  // and under-refreshing them would leave that list stale.
  if (
    previous === null
    || previous.fenced !== state.fenced
    || previous.parked !== state.parked
    || previous.nonDocumentParked !== state.nonDocumentParked
  ) {
    void refreshParkedWork(currentGraphId)
  }
}

function currentDocumentActivation(): {
  readonly manager: DocumentActivationManager
  readonly contract: OrganismCellContract
} | null {
  const contract = store?.contract ?? deploymentContract
  return contract ? { manager: contract.documentActivation, contract } : null
}

/**
 * Composes the parked-work model for the CURRENTLY ACTIVE graph (master §3
 * Slice 8, WS3 §5.4) — the only place that holds both the
 * `SourceMirrorRuntime` and the `DocumentActivationManager`.
 */
async function refreshParkedWork(graphId: string): Promise<void> {
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') {
    if (currentParkedWork !== null) {
      currentParkedWork = null
      void refreshSidebarSections()
    }
    return
  }
  const model = await loadParkedWork({
    userId: activeStore.contract.auth.userId(),
    graphId,
    graphTitle: currentGraphTitle() || graphId,
    recoveries: userId => activeStore.contract.documentActivation.userRecoveries(userId),
    operations: () => activeStore.contract.sourceMirror.parkedOperations(graphId),
    mirror: activeStore.contract.sourceMirror.manager(graphId).get(),
    titleFor: documentId => graphEntry(documentId)?.title ?? null,
    documentExists: documentId => graphEntry(documentId) !== null,
  })
  if (store !== activeStore || currentGraphId !== graphId || sourceSelect.value !== 'CELL_LIVE') return
  currentParkedWork = model
  rerenderCurrentSource()
  void refreshSidebarSections()
}

/**
 * The parked-work centre route's options (master §3 Slice 8, WS3 §5.2) —
 * mirrors `currentContestedOptions()`'s split (master §2.9): `undefined`
 * when the route is closed for THIS graph OR the model has not loaded for
 * it yet, so the assembler's `opts.parkedWork` branch is simply never
 * taken rather than rendering a stale or mismatched graph's rows.
 */
function currentParkedWorkOptions(): ParkedWorkOptions | undefined {
  if (!currentParkedWorkRoute || currentParkedWorkRoute.graphId !== currentGraphId) return undefined
  if (!currentParkedWork || currentParkedWork.graphId !== currentGraphId) return undefined
  return {
    graphId: currentGraphId,
    model: currentParkedWork,
    focusRecoveryKey: currentParkedWorkRoute.focusRecoveryKey,
    onView: recoveryKey => {
      currentParkedWorkRoute = { graphId: currentGraphId, focusRecoveryKey: recoveryKey }
      rerenderCurrentSource()
    },
    onExport: recoveryKey => { void handleParkedWorkExport(recoveryKey) },
    onReapply: (recoveryKeys) => {
      const controller = reapplyControllerFor(currentGraphId)
      if (!controller) {
        report({ what: "Couldn't reapply the parked work.", work: { safe: "Your parked work was not changed." }, next: "Wait for the workspace to connect, then try again.", error: 'SourceMirror: open a CELL_LIVE source first.' })
        return
      }
      void controller.run(recoveryKeys).then((outcome) => {
        currentReapplyOutcome = outcome
        void refreshParkedWork(currentGraphId)
      })
    },
    onClose: () => {
      currentParkedWorkRoute = null
      rerenderCurrentSource()
    },
  }
}

/** Opens the parked-work centre route for `graphId`, closing the contested
 *  route if it happened to be open (master §2.9 — mutually exclusive). */
function openParkedWorkRoute(graphId: string, focusRecoveryKey: string | null): void {
  retireRivals('parked')
  currentParkedWorkRoute = { graphId, focusRecoveryKey }
  rerenderCurrentSource()
}

/** Opens the contested centre route for `graphId` with no row focused yet —
 *  the mirror of `openParkedWorkRoute` above (master §2.9 — mutually
 *  exclusive), and the destination the bottom bar's contested badge now
 *  opens (build bundle review finding 4, 2026-07-31). `currentContestedOptions()`
 *  only takes effect off `store`/`CELL_LIVE`; off those, setting this state
 *  is inert until a live source is reopened, the same fail-quiet shape
 *  `openParkedWorkRoute`'s own `currentParkedWorkOptions()` already has. */
function openContestedRoute(graphId: string): void {
  retireRivals('contested')
  currentContestedSurface = { graphId, selection: null }
  rerenderCurrentSource()
}

/** master §3 Slice 8, WS3 §6.5. `recoveryKey: null` exports the whole
 *  graph's parked work (PW-19); the JSON round-trips through a real
 *  `Y.applyUpdate` (verified by `parked-work.test.ts`). */
async function handleParkedWorkExport(recoveryKey: string | null): Promise<void> {
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') {
    report({ what: "Couldn't export the parked work.", work: { safe: "Your parked work was not changed." }, next: "Wait for the workspace to connect, then try again.", error: 'SourceMirror: open a CELL_LIVE source first.' })
    return
  }
  const graphId = currentGraphId
  try {
    const [documents, operations] = await Promise.all([
      activeStore.contract.documentActivation.userRecoveries(activeStore.contract.auth.userId())
        .then(records => records.filter(record => record.graphId === graphId)),
      Promise.resolve(activeStore.contract.sourceMirror.parkedOperations(graphId)),
    ])
    const mirror = activeStore.contract.sourceMirror.manager(graphId).get()
    const payload = await exportParkedWork(
      {
        userId: activeStore.contract.auth.userId(),
        graphId,
        graphTitle: currentGraphTitle() || graphId,
        previousGraphIncarnation: mirror.graphIncarnation ?? '',
        fenceTestimony: mirror.fenceTestimony,
        schemaVersion: documents[0]?.schemaVersion ?? 1,
      },
      documents,
      operations,
      recoveryKey,
      documentId => graphEntry(documentId)?.title ?? null,
    )
    const previousLife8 = (mirror.graphIncarnation ?? '').slice(0, 8)
    const documentId = recoveryKey === null
      ? null
      : documents.find(record => record.key === recoveryKey)?.documentId ?? null
    const filename = parkedExportFilename(graphId, previousLife8, documentId)
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    saveBlob(blob, filename)
    ok(`parked work exported: ${filename}`)
  } catch (error) {
    report({ what: "Couldn't export the parked work.", work: { safe: "Your parked work was not changed." }, next: "Try again.", error: error, log: 'parked work export error' })
  }
}

/** True while an `adoptNewLife()` call is in flight — both banner actions
 *  go inert (master §3 Slice 7). Read fresh by `lifetimeBannerStateFor()`
 *  on every `organismAppRouteOptions()` call, which is every route mount. */
let lifetimeAdoptionBusy = false

function activeSourceMirrorRuntime(): OrganismCellContract['sourceMirror'] | null {
  return (store?.contract ?? deploymentContract)?.sourceMirror ?? null
}

/**
 * Compose the fence banner's state for the CURRENTLY ACTIVE graph (master
 * §3 Slice 7, WS3 §5.1's mirror-phase trigger — `state.fenced` is the ONE
 * source of fence truth per master §2.1/C-D18). `currentSourceMirror` is
 * bound to `currentGraphId` by `applySourceMirrorState`'s own contract (the
 * subscription at `:7582-7587` filters on `changedGraphId === graphId`
 * before ever calling it), so reading both together here is safe.
 *
 * The graph-lifecycle-intent trigger (a local `create`/`delete` intent that
 * lost its own race — WS3 §5.1's second trigger, "graph-name-taken" /
 * "graph-already-gone") is DEFERRED: master §3's own Slice 7 "Content" text
 * names only `adoptNewLife()`, the banner element, the selector's lifetime
 * field, and the reversed list filter — it does not cite the lifecycle-
 * intent trigger, and this slice's own gate (G12's `graph-fence-parked-
 * browser.mts`) exercises only the out-of-band delete+recreate scenario
 * (`graph-recreated`). Flagged for whichever pass next reads
 * `GraphLifecycleManager.records()` from the shell, not silently assumed
 * built — the `MnLifetimeReason` union and the banner's own copy for the
 * other two reasons are already shipped and unit-tested.
 */
function lifetimeBannerStateFor(): MnLifetimeBannerState | null {
  const state = currentSourceMirror
  if (!state?.fenced || !currentGraphId) return null
  return {
    reason: 'graph-recreated',
    graphTitle: currentGraphTitle() || currentGraphId,
    previousLife: (state.graphIncarnation ?? '').slice(0, 8),
    // Slice 8's recovery-store enumeration IS resident here after all — the
    // SAME `currentParkedWork` `refreshParkedWork()` already loads for the
    // parked-work face itself (fixed 2026-07-31, build bundle review
    // finding 5: this was hardcoded `0` from Slice 7 through Slice 10, so
    // the banner's own document count was always wrong whenever earlier,
    // still-unresolved parked documents existed for this graph).
    parkedDocuments: parkedDocumentsCountFor(currentParkedWork, currentGraphId),
    parkedOperations: state.parked + state.nonDocumentParked,
    testimony: state.fenceTestimony ?? '',
    busy: lifetimeAdoptionBusy,
  }
}

/** The banner's primary action ("Reload this graph"). Local durability is
 *  never traded for liveness on the manager side (§2.1); this wrapper's
 *  only job is the busy flag and surfacing a failure in the machine's own
 *  voice — the caller (the banner, re-shown on the next navigation) may
 *  simply retry, which `adoptNewLife()` is specced to tolerate. */
function handleLifetimeAdopt(): void {
  if (lifetimeAdoptionBusy) return
  const runtime = activeSourceMirrorRuntime()
  const graphId = currentGraphId
  if (!runtime || !graphId) return
  lifetimeAdoptionBusy = true
  void runtime.adoptNewLife(graphId)
    .catch((error) => {
      report({ what: "Couldn't reload this graph.", work: 'not-known', next: "Reload the page before you keep writing.", error: error, log: `SourceMirror: could not adopt ${graphId}'s current life` })
    })
    .finally(() => {
      lifetimeAdoptionBusy = false
    })
}

/**
 * The banner's secondary action ("View parked work"). Wired-but-inert
 * through Slice 7 — the `garden.parked-work` route face now exists (master
 * §3 Slice 8), so this opens it for real.
 */
function handleLifetimeViewParked(): void {
  void shellServices.navigation.open({ target: { kind: 'place', place: 'parked-work', graphId: currentGraphId } })
}

function prepareDocumentIntent(
  graphId: string,
  documentId: string,
  reason: 'boot' | 'history' | 'intent' | 'recent',
  delayMs = 0,
): void {
  const active = currentDocumentActivation()
  const graph = graphId.trim()
  const document = documentId.trim()
  if (
    !active
    || sourceSelect.value !== 'CELL_LIVE'
    || graph !== currentGraphId
    || !document
    || document === openDocId
  ) return
  void active.manager.prepare({
    userId: active.contract.auth.userId(),
    graphId: graph,
    documentId: document,
    reason,
    delayMs,
  })
}

function cancelDocumentIntent(graphId: string, documentId: string): void {
  const active = currentDocumentActivation()
  const graph = graphId.trim()
  const document = documentId.trim()
  if (
    !active
    || !document
    || (graph === currentGraphId && document === openDocId)
  ) return
  active.manager.cancelPreparation({
    userId: active.contract.auth.userId(),
    graphId: graph,
    documentId: document,
  })
}

/** Prepare one strongest adjacent history candidate; the manager enforces max-one I/O. */
function prepareCenterPaneAdjacency(): void {
  const state = centerPanesController.state
  const activePane = state.activePaneId === state.primary.id ? state.primary : state.secondary
  const panes = [activePane, state.primary, state.secondary].filter(
    (pane, index, all) => pane !== null && all.indexOf(pane) === index,
  )
  const visible = new Set(
    [state.primary, state.secondary]
      .map(pane => pane?.current)
      .filter((location): location is Extract<CenterPaneLocation, { kind: 'document' }> =>
        location?.kind === 'document')
      .map(location => `${location.graphId}\u0000${location.documentId}`),
  )
  for (const pane of panes) {
    if (!pane) continue
    for (const location of [pane.back.at(-1), pane.forward.at(-1)]) {
      if (
        location?.kind !== 'document'
        || location.graphId !== currentGraphId
        || visible.has(`${location.graphId}\u0000${location.documentId}`)
      ) continue
      prepareDocumentIntent(location.graphId, location.documentId, 'history')
      return
    }
  }
}

function prepareBootDocument(contract: OrganismCellContract, graphId: string): void {
  const manager = contract.documentActivation
  const userId = contract.auth.userId()
  manager.setScope(userId, graphId)
  const hint = manager.readNavigation(userId)
  if (hint?.graphId === graphId && hint.documentId !== openDocId) {
    void manager.prepare({ ...hint, reason: 'boot' })
  } else {
    prepareCenterPaneAdjacency()
  }
}

function selectedSourceMode(): OrganismSourceMode {
  const source = sourceSelect.value
  if (
    source === 'GARDEN_DEFAULT'
    || source === 'GARDEN_VARIANT'
    || source === 'SEED_NT'
    || source === 'CELL_LIVE'
    || source === 'EMPORIUM_LIVE'
  ) {
    return source
  }
  return 'SEED_NT'
}

/** Fresh point-in-time context for every shell-feature lifecycle boundary. */
function currentShellContext(
  location: Pick<Location, 'href'> | URL = window.location,
): ShellContext<OrganismCellContract> {
  return createShellContext({
    host: hostEl,
    graphId: currentGraphId,
    documentId: openDocId,
    app: currentApp,
    source: selectedSourceMode(),
    deploymentMode: deploymentConfig.mode,
    contract: store?.contract ?? deploymentContract,
    location,
    graphIndex: graphIndex(),
    rerender: rerenderCurrentSource,
  })
}

/**
 * Something outside this page says the workspace changed (Sophia's chat, after a reply wrote its conversation).
 * With a workspace tree the tree asks the cell for its workspace now, and draws if a row changed; the local copy
 * is told it is behind, and pulls when the burst is quiet. Without one (the hosted gateway) the copy is pulled
 * first and the tree read from it.
 */
async function followWorkspaceChange(activeStore: OrganismSessionStore, graphId: string): Promise<void> {
  const current = () => store === activeStore && graphId === currentGraphId && sourceSelect.value === 'CELL_LIVE'
  if (!current()) return
  const tree = workspaceTreeOf(activeStore, graphId)
  if (tree) {
    activeStore.contract.sourceMirror.authorityChanged(graphId)
    if (await tree.catchUp()) return
    if (!current()) return
  }
  await activeStore.contract.sourceMirror.followAuthority(graphId)
  if (!current()) return
  await refreshSidebarSections()
}


function buildCellStore(graphId: string): OrganismSessionStore {
  // Hosted: the contract of the page's owner (the account's own, or the one for another owner's graphs).
  const contract: OrganismCellContract = hostedContractForOwner(currentGraphOwner)
    ?? deploymentContract ?? createLocalGardendContract()
  return createSessionStore({ contract, graphId })
}

function createLocalGardendContract(): OrganismCellContract {
  const selfHost = activeSelfHostSession()
  if (selfHost) {
    return createGardendContract({
      transport: selfHostTransport(selfHost.origin, selfHost.token),
      userId: selfHost.userId,
      // A public Sophia's visitor starts with the presence name gardend binds to its account.
      ...(selfHost.visitor?.fence ? { displayName: selfHost.visitor.fence.name } : {}),
    })
  }
  return createGardendContract({
    transport: {
      mcpUrl: '/cell/mcp',
      healthUrl: '/cell/health',
      // token deliberately omitted — the proxy injects it server-side.
    },
  })
}

/**
 * Build the host-side GROW port over the SAME contract the live render loop uses.
 * The chat driver closes over this port, so "give me a top bar" writes a real
 * additive :ux:config delta into the cell and the existing config store poll
 * re-renders it.
 */
function buildGrowCell(contract: OrganismCellContract): GrowCell {
  return makeGrowCell({
    readConfig: async (graphId) => {
      const read = await loadConfigFromCell(contract, graphId)
      // grow() computes an ADDITIVE delta vs the read config. Against the
      // in-memory fallback that delta would be orphaned triples in an
      // otherwise-empty :ux:config (no Workspace node lands with it), which
      // the next read would ignore entirely. Keep grow's pre-fallback
      // semantics: an unconfigured graph is not growable until a real config
      // is seeded by the existing authoring flows.
      if (read.defaulted) {
        throw new Error(
          'grow requires a persisted :ux:config — this graph has none yet '
          + '(the shell is showing the in-memory default workspace)',
        )
      }
      return read.config
    },
    loadDelta: async (graphId, nt, targetGraphIri) => {
      await contract.mcp.toolsCall('rdf_load', rdfLoadArgs(graphId, nt, targetGraphIri))
    },
  })
}

interface ChatClaim {
  key: string
  service: ChatService
  sessionId: string | null
}
let chatClaim: ChatClaim | null = null
let chatPresentation: ChatPresentation = 'rail'

let chatReferenceSearch: {
  readonly store: OrganismSessionStore
  readonly graphId: string
  readonly service: ReturnType<typeof makeWikiLinkSearchService>
} | null = null

/** Bind Hoja's pure reference request to the current gardend graph. The search
 * service caches the graph projection and locally re-filters as `[[query`
 * grows; selecting a chat reference deliberately creates no persistent wire. */
const resolveChatWikiLinks: HojaWikiLinkResolver = async (request, { signal }) => {
  const activeStore = store
  const graphId = currentGraphId
  if (!activeStore || !graphId || signal.aborted) return []
  if (chatReferenceSearch?.store !== activeStore || chatReferenceSearch.graphId !== graphId) {
    chatReferenceSearch = {
      store: activeStore,
      graphId,
      service: makeWikiLinkSearchService(activeStore.contract.rest, () => ({ graphId })),
    }
  }
  const activeSearch = chatReferenceSearch
  const matches = await activeSearch.service.suggest(request.query)
  if (
    signal.aborted
    || store !== activeStore
    || currentGraphId !== graphId
    || chatReferenceSearch !== activeSearch
  ) return []
  return matches.map(match => ({
    label: match.label,
    targetDocId: match.id,
    targetGraphId: graphId,
    blockPreview: match.type === 'artifact' ? 'Artifact' : 'Document',
  }))
}

function browserLocalStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Settings live in localStorage, unlike the panel layout beside them, which is
 * deliberately session-scoped. Reading the wrong one here would make the launch
 * preference forget itself exactly as often as the thing it exists to fix.
 */
function settingsStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'object' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

function browserSessionStorage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function buildShellChatService(contract: OrganismCellContract): ChatService {
  // A self-host whose gardend runs the agent core: the ride protocol v2 through gardend's `/services/vehicle`,
  // with the self-host key (or the Access cookie). gardend mints who calls, the role and the graph.
  const ride = SELF_HOST ? selfHostRide : null
  if (ride) {
    return makeRideChatService({
      baseUrl: ride.baseUrl,
      graphId: () => currentGraphId,
      token: () => ride.token,
      role: () => (selfHostMayCreateGraphs ? 'owner' : 'editor'),
      contextRefs: () => currentChatContextRefs(),
      storage: browserLocalStorage(),
      // A deleted conversation's document (vehicle-host's mirror, in _sophia/Conversations) goes to the
      // workspace's Trash with the person's own credential, as the Files page trashes a document.
      trashDocument: (graphId, documentId) => new FilesClient(contract, contract.mcp).trashDocument(graphId, documentId),
      // vehicle-host wrote a conversation's document after a reply. The workspace room says so too (the tree
      // follows every writer, below); this is the same hint, heard first on the conversation's own watch.
      onWorkspaceChanged: graphId => {
        if (store) void followWorkspaceChange(store, graphId)
      },
      // gardend could not start chat on this computer (no Node.js, or an old one): the panel says why.
      unavailable: () => (ride.state === 'unavailable' ? ride.reason ?? 'Chat cannot start on this Sophia.' : null),
    })
  }
  // A self-host's chat is the hosted chat, over gardend's proxy to its own Choreograph: the self-host key
  // (or the Access cookie), the user gardend asserts, events read as JSON while the proxy cannot stream,
  // and no gateway, so no voices, credits or archive.
  const selfHosted = SELF_HOST ? selfHostChat : null
  if (selfHosted) {
    return assembleChatServices(contract, getScope, 'hosted', {
      graphId: () => currentGraphId,
      endpoint: selfHostChatEndpointOption(selfHosted),
      hosted: {
        storage: browserLocalStorage(),
        viaLocalService: true,
        contextRefs: () => currentChatContextRefs(),
        // gardend's admins own the place; a member (no graph creation) edits in it. Both may write.
        role: () => (selfHostMayCreateGraphs ? 'owner' : 'editor'),
      },
    })
  }
  // cloud-4: the same ride protocol the local app speaks, at the owner-scoped front door. Voices, balance and the
  // out-of-credit banner come from the gateway root with the person's own bearer.
  if (deploymentConfig.mode === 'hosted' && deploymentConfig.session) {
    const gatewayBaseUrl = deploymentConfig.gatewayBaseUrl
    return makeRideChatService({
      baseUrl: () => {
        const graphId = currentGraphId
        const gateway = (hostedContractForOwner(currentGraphOwner) ?? hostedGatewayContract)?.gateway
        if (!gateway || !graphId) throw new Error('Open a workspace to chat in it.')
        return rideBaseFromGraphBase(gateway.graphBaseUrl(graphId), graphId)
      },
      graphId: () => currentGraphId,
      token: () => hostedAuthSession?.token(),
      role: () => workspaceRoleOf(hostedGraphs.filter(graph => hostedGraphKey(graph) === currentGraphKey()), currentGraphId),
      contextRefs: () => currentChatContextRefs(),
      storage: browserLocalStorage(),
      followActivity: pageActivity,
      account: { gatewayBaseUrl, userId: () => hostedAuthSession?.userId() ?? '' },
      refusedOperation: operation => hostedCapabilitiesOf(hostedGatewayContract)?.hostedCapability(operation === 'branch' ? 'chatBranch' : 'chatDuplicate') !== 'no' ? null
        : operation === 'branch' ? msg('Branching a conversation is not ready on the hosted service yet.')
          : msg('Duplicating a conversation is not ready on the hosted service yet.'),
    })
  }
  if (deploymentConfig.mode === 'hosted') {
    return assembleChatServices(contract, getScope, 'hosted', {
      // The conversation belongs to the workspace, not to the open document:
      // getScope().graphId is null in 'home' mode, and a session created with no
      // graph makes choreograph's spawner fall back to a graph that does not
      // exist on cloud-2 (tool discovery 404s, the agent exits, the turn is lost
      // in silence). currentGraphId is the workspace the shell is actually in.
      graphId: () => currentGraphId,
      hosted: {
        storage: browserLocalStorage(),
        gatewayBaseUrl: deploymentConfig.gatewayBaseUrl,
        // The empowered chat: what the person has open travels with every turn, and their role on the
        // workspace says what the chat may do here (the gateway's graph list).
        contextRefs: () => currentChatContextRefs(),
        role: () => workspaceRoleOf(hostedGraphs.filter(graph => hostedGraphKey(graph) === currentGraphKey()), currentGraphId),
      },
    })
  }
  const growCell = buildGrowCell(contract)
  return assembleChatServices(
    contract,
    getScope,
    'local',
    makeGrowTurnDriver(growCell, currentGraphId),
  )
}

function ensureChatClaim(): ChatClaim | null {
  // A self-host whose gardend runs no Choreograph has no chat (and no voices or credits with it).
  if (!store || chatHidden()) {
    teardownChatClaim()
    return null
  }
  // Hosted chat shares the authenticated graph-gateway contract already used
  // by the rest of the workspace; it has no separately optional origin.
  const key = `cell:${currentGraphId}`
  if (chatClaim?.key === key) return chatClaim

  teardownChatClaim()
  // Keep a conversation alive after its first use. Opening a local note by
  // itself should never start a session or surface a chat service warning.
  if (SELF_HOST && currentRightPanel !== 'chat') return null
  const contract = store.contract
  const service = buildShellChatService(contract)
  const claim: ChatClaim = { key, service, sessionId: null }
  chatClaim = claim
  const options = { title: 'organism-chat', graphId: currentGraphId }
  const start = SELF_HOST && selfHostRide
    ? startLocalChatSession(service, options, () => chatClaim === claim && currentRightPanel === 'chat')
    : ensureActiveChatSession(service, options)
  void start.then(
    (sessionId) => {
      if (chatClaim !== claim) return
      claim.sessionId = sessionId
      if (store) renderCellState(store.getState(), configStore?.get())
    },
    (e) => {
      if (chatClaim !== claim) return
      chatClaim = null
      if (SELF_HOST && currentRightPanel !== 'chat') return
      report({ what: "Couldn't start a chat.", work: { safe: "Your documents were not changed." }, next: "Close the chat panel and open it again.", error: e, log: 'chat session create error' })
    },
  )
  return claim
}

function teardownChatClaim(): void {
  chatClaim = null
  chatPresentation = 'rail'
  chatReferenceSearch = null
}

function renderCellState(
  state: SessionStoreState,
  configState: StoreState<WorkspaceConfig> = configStore?.get() ?? { status: state.status, read: null, error: state.error },
): void {
  // A failed/refreshing data read must not freeze already-rendered controls.
  // Reuse only this session's last real config; never invent one on cold failure.
  if (state.status !== 'ready' && state.read && configState.read) {
    try { renderConfig(configState.read, currentApp) } catch (error) {
      report({ what: "Couldn't redraw the workspace.", work: 'not-known', next: "Reload the page.", error: error, log: 'retained workspace render error' })
    }
  }
  if (state.status === 'loading') {
    ok('reading :ux:config from the live gardend cell…')
    return
  }
  if (state.status === 'error') {
    // Surface the REAL error verbatim — no faked fallback config.
    const liveReadError = `live-read error (NO fallback — the shell shows the real error):\n${state.error}\n\n` +
      `Is a cell running? Start one with:  pnpm gardend:dev`
    if (state.read) report({ what: LIVE_READ_FAILED, work: 'not-known', next: 'Wait for the connection to return before you rely on what you see.', error: liveReadError })
    else logFailure(liveReadError)
    // Outside ?debug=1 the #status strip is display:none, so with no prior
    // read this used to paint NOTHING (boot placeholder over a blank page).
    // Paint the honest error panel instead — but never clobber a LIVE
    // workspace over a transient refresh failure (state.read present).
    if (!state.read) {
      renderCellErrorPanel(hostEl, viewerRoomsMessage(state.error) ?? state.error ?? 'unknown error', {
        onRetry: () => void store?.refresh(),
        ...(deploymentConfig.mode === 'hosted' ? { onBack: () => window.location.assign('/') } : {}),
      })
    }
    return
  }
  if (state.status === 'ready' && state.read) {
    failureNotice?.resolve(LIVE_READ_FAILED)
    if (configState.status !== 'ready' || !configState.read) {
      report({ what: "Couldn't load the workspace layout.", work: NOTHING_CHANGED, next: "Reload the page.", error: `live config store not ready (NO fallback):\nstatus=${configState.status}${configState.error ? `\n${configState.error}` : ''}` })
      return
    }
    const { read } = state
    // Mirror the live N-Triples into the editor (read-only reflection of the cell).
    editor.value = read.nt
    const app = currentApp
    try {
      const summary = renderConfig(configState.read, app)
      const when = new Date(read.readAt).toLocaleTimeString(localeSource.get())
      const authority = read.activationSource === 'indexeddb'
        ? `OFFLINE cached workspace @ ${when}\ntransport: ${read.offlineError ?? 'unavailable'}`
        : `LIVE cell read @ ${when} · ${read.tripleCount} triples`
      const provenance = read.defaulted
        ? '\n(default workspace — this graph has no :ux:config yet; nothing persisted)'
        : ''
      ok(`${authority}\nfrom ${read.graphIri}\n${summary}${provenance}`)
    } catch (e) {
      report({ what: "Couldn't draw the workspace.", work: 'not-known', next: "Reload the page.", error: e, log: 'render error (live config)' })
    }
  }
}

/**
 * The app and the document the page was opened at. The address wins over the panes this tab remembers: a document that
 * a pane already shows is the one that is open, and any other waits for the workspace's list. Boards, workflows and
 * objects are opened by startCellMode itself.
 */
function readArrival(graphId: string): void {
  const url = new URL(window.location.href)
  const named = graphOfAddress(url)
  if (named !== null && named !== graphId) return
  const place = placeOfAddress(url)
  if (place.app) switchCurrentApp(place.app)
  const doc = documentOfArrival(url, graphId)
  if (!doc || doc === openDocId) return
  const pane = paneShowing(doc)
  if (pane) {
    centerPanesController.dispatch({ type: 'focus', detail: { paneId: pane, reason: 'programmatic' } })
    setOpenDocument(doc)
    cellDocId.value = doc
    return
  }
  setOpenDocument(null)
  awaitedDocument = { graphId, documentId: doc }
}

/** The pane that shows a document of this graph, if one does. */
function paneShowing(documentId: string): CenterPaneId | null {
  const { primary, secondary } = centerPanesController.state
  const pane = [primary, secondary].find(item => item?.current.kind === 'document' && item.current.graphId === currentGraphId && item.current.documentId === documentId)
  return pane?.id ?? null
}

/** Back or Forward arrived at an address of the desk: show what it names. */
function arriveFromHistory(url: URL): void {
  if (!store || sourceSelect.value !== 'CELL_LIVE') return
  const graphId = graphOfAddress(url)
  if (graphId !== null && graphId !== currentGraphId) {
    // A step taken in another graph. Its page is loaded whole, as a link to it would be.
    window.location.reload()
    return
  }
  awaitedDocument = null
  const place = placeOfAddress(url)
  const app = place.app ?? 'garden'
  if (app !== (currentApp ?? 'garden')) switchCurrentApp(app)
  const now = placeOnScreen()
  if (!samePlace({ ...now, app: null }, { ...place, app: null })) {
    if (place.doc) {
      const pane = paneShowing(place.doc)
      if (!pane && sidebarRead?.store === store && !graphEntry(place.doc)) {
        showHome()
        sayDocumentIsNotHere(place.doc)
      } else if (pane && pane !== centerPanesController.state.activePaneId) handleCenterPaneFocus({ paneId: pane, reason: 'programmatic' })
      else void shellServices.navigation.open({ target: { kind: 'document', graphId: currentGraphId, documentId: place.doc } })
    } else if (samePlace({ ...place, app: null }, NOWHERE)) showHome()
    else {
      if (place.wf && place.wf !== now.wf) openWorkflowNamed(currentGraphId, place.wf)
      if (place.wb && place.wb !== now.wb) {
        void shellServices.navigation.open({
          target: { kind: 'document', graphId: currentGraphId, documentId: place.wb }, view: { faceId: NAVIGATION_FACE.whiteboard },
        })
      }
      if (!place.object) closeObjectPage()
      else if (place.object !== now.object) {
        void shellServices.navigation.open({ target: { kind: 'graph', graphId: currentGraphId, subjectIri: place.object }, back: currentWorkflowPlan ? workflowBack(currentWorkflowPlan) : null })
      }
    }
  }
  shellAddress.set('b', url.searchParams.get('b'))
  shellAddress.follow()
}

/**
 * startCellMode is BOTH "enter cell/dev mode" AND "switch the active cell
 * graph while already in cell mode" (every callsite below re-invokes it on a
 * graph/workspace change). The dev debug-controls strip (#cell-controls) must
 * show exactly once, at genuine mode ENTRY — never re-flash on an in-mode
 * graph switch. That decision does NOT live here: each callsite sets
 * `cellControls.hidden = false` itself, gated on whether it is a true entry
 * (see CONTINUITY PART ONE). Leaving it out of startCellMode's body is
 * deliberate — do not reintroduce an unconditional `cellControls.hidden =
 * false` here.
 */
function startCellMode(): void {
  customCssController?.dispose()
  customCssController = null
  stopWorkspaceFollow?.()
  stopWorkspaceFollow = null
  const graphId = cellGraphId.value.trim() || 'organism-dev'
  // A graph is its owner and id: the page's owner is fixed (see currentGraphOwner), so the key decides.
  const restoreMuxSession = store === null || centerPanesSessionKey !== graphKeyFor(graphId)
  if (!store || graphKeyFor(graphId) !== currentGraphKey()) resetDocumentSwitcherForGraphChange()
  // Every call replaces the store, including manual refresh of the same
  // graph. Retire the old timer before constructing its successor.
  if (stopPoll) {
    stopPoll()
    stopPoll = null
  }
  store?.stopPoll()
  // The artifact lifetime is bound to the concrete contract, not just graphId.
  // A same-graph store refresh must retire its old reader and workspace lease.
  currentArtifactHtmlPreview?.dispose()
  currentArtifactHtmlPreview = null
  // Until the address follows, it still says what was open in the graph being left: that is not opened in this one.
  const addressSpeaks = !arrivalRead || graphKeyFor(graphId) === currentGraphKey() || graphOfAddress(new URL(window.location.href)) === graphId
  // A graph (re)build invalidates any open editor claim (different cell/graph).
  if (graphKeyFor(graphId) !== currentGraphKey()) {
    store?.contract.documentActivation.cancelPreparation()
    resetQuickClip(true, false)
    setOpenDocument(null)
    currentZoomBlockId = null
    currentBlockFocusRequest = null
    currentPinnedWireDocs = []
    currentPinnedWireNodes = []
    currentPinnedWireBlocks = []
    currentPinnedWireBlockContexts = new Map()
    currentPinnedWireNodeContexts = new Map()
    dropComments()
    setInspectorSelection(null)
    dropWires()
    currentWireRadialContexts = new Map()
    currentSourceMirror = null
    currentLocalCopyAnswers = false
    currentDocumentOutboxSignature = ''
    currentSalienceBundle = null
    latestSalienceBundleRequest++
    salienceRatingRequestIds.clear()
    clearSidebarTree()
    currentSidebarStatus = 'idle'
    currentSidebarError = ''
    currentSidebarSearchQuery = ''
    currentSidebarSelectedId = null
    currentSidebarExpandedFolders = new Set()
    latestSidebarRequest++
    currentDailyNotes = []
    currentDailyNotePopover = null
    latestDailyNotesRequest++
    clearTagLensState()
    clearZoteroSourceState()
    clearArtifactSurfaceState()
    // Both are of the graph being left. What the address names is opened below, in the graph arrived at.
    closeWorkflowPlan()
    leaveObjectPage()
    companions = { ...companions, centre: undefined }
    clearGraphNodeHistory()
    wireRadialContextRequestIds.clear()
    pinnedWireBlockContextRequestIds.clear()
    pinnedWireNodeContextRequestIds.clear()
    writeZoomBlockIdToUrl(null)
    teardownEditorClaim()
    teardownChatClaim()
  }
  currentGraphId = graphId
  publishActiveDocument()
  if (restoreMuxSession) {
    activateCenterPanesSession(graphId)
    const muxState = centerPanesController.state
    const activePane = muxState.activePaneId === muxState.primary.id
      ? muxState.primary
      : muxState.secondary
    if (activePane?.current.kind === 'document') {
      setOpenDocument(activePane.current.documentId)
      cellDocId.value = activePane.current.documentId
    } else {
      setOpenDocument(null)
    }
  }
  if (!arrivalRead) {
    arrivalRead = true
    readArrival(graphId)
  }
  stopStoreSubscription?.()
  stopStoreSubscription = null
  stopSourceMirrorSubscription?.()
  stopSourceMirrorSubscription = null
  // el Despacho S0: the outgoing session's room mirror stops polling; its
  // storage stays for the next visit. The next session builds its own.
  roomMirrorFor?.mirror.closeAll()
  roomMirrorFor = null
  const nextStore = buildCellStore(graphId)
  const nextConfigStore = workspaceConfigStore(nextStore)
  store = nextStore
  if (addressSpeaks) {
    const fromUrl = workflowPlanFromUrl()
    if (fromUrl) openWorkflowNamed(graphId, fromUrl.definition, fromUrl.inputs)
    const whiteboardId = whiteboardFromUrl()
    if (whiteboardId) openWhiteboardDocument(whiteboardId)
    const objectIri = objectPageFromUrl()
    if (objectIri) openObjectPage(graphId, objectIri, currentWorkflowPlan ? workflowBack(currentWorkflowPlan) : null)
  }
  customCssController = new CustomCssController(nextStore.contract, graphId, roomPoolFor(nextStore.contract.crdt))
  // The tree is the workspace (workspace-tree.ts): read from the workspace room the custom CSS above already
  // holds, so it shows every writer's change (Sophia's chat, the conversation mirror, another tab or person,
  // an MCP client) as the cell applies it, and cannot go back to an older one. Not on the hosted gateway yet:
  // holding the room open for the whole session keeps a hosted cell awake, a cost nobody has measured.
  if (deploymentConfig.mode !== 'hosted') {
    const tree = openWorkspaceTree({
      pool: roomPoolFor(nextStore.contract.crdt),
      auth: nextStore.contract.auth,
      graphId,
      ...(nextStore.contract.workspaceSnapshot ? { fetchSnapshot: nextStore.contract.workspaceSnapshot } : {}),
      onChange: ({ first }) => {
        if (store !== nextStore || graphId !== currentGraphId) return
        if (!first) {
          // The room is the cell's own "something changed" signal: look at :ux:config once now, quietly.
          void nextStore.nudge?.()
          // The complete local copy no longer feeds the tree. It is behind now, and is pulled when the burst is quiet.
          nextStore.contract.sourceMirror.authorityChanged(graphId)
        }
        // On screen now, from what the page holds; the read that follows only counts the tags again.
        drawWorkspaceTree(nextStore, graphId)
        void refreshSidebarSections()
      },
      // Back in step after a dropped connection: the copy's other readers may have missed changes.
      onResync: () => nextStore.contract.sourceMirror.authorityChanged(graphId),
      unavailable: error => report({ what: "The sidebar stopped following changes.", work: NOTHING_CHANGED, next: "Reload to see the latest list.", error: error, log: `the tree cannot follow this workspace's changes` }),
    })
    workspaceTree = { tree, store: nextStore, graphId, waitedInVain: false }
    stopWorkspaceFollow = () => {
      tree.stop()
      if (workspaceTree?.tree === tree) workspaceTree = null
    }
  }
  if (currentArtifactSurface && artifactSurfaceKind(currentArtifactSurface) === 'html') {
    refreshArtifactPreview({ graphId, artifactId: currentArtifactSurface.artifactId })
  }
  prepareBootDocument(nextStore.contract, graphId)
  configStore = nextConfigStore
  stopStoreSubscription = nextStore.subscribe((state) => {
    if (store !== nextStore) return
    renderCellState(state, nextConfigStore.get())
  })
  const stopMirrorState = nextStore.contract.sourceMirror.subscribe(
    (changedGraphId, state) => {
      if (store !== nextStore || changedGraphId !== graphId) return
      applySourceMirrorState(state)
    },
  )
  // Parked copies change without moving any mirror counter (a quarantine parks one; a listing that carries the
  // note again settles it): read parked work again when they do.
  const stopRecoveries = nextStore.contract.documentActivation.subscribeRecoveries((_userId, changedGraphId) => {
    if (store !== nextStore || changedGraphId !== graphId) return
    void refreshParkedWork(graphId)
  })
  stopSourceMirrorSubscription = () => {
    stopMirrorState()
    stopRecoveries()
  }
  // Cold durability is opened first, with no network dependency. The complete
  // mirror can therefore serve immediate reads while the source-aware
  // flush→pull reconciliation proceeds under background activation.
  void nextStore.contract.sourceMirror.open(graphId).finally(() => {
    if (store === nextStore) rerenderCurrentSource()
  })
  // The local cloud-2 display bridge authenticates as a graph-scoped service
  // principal. That principal can read/query the cell but deliberately cannot
  // invoke the user SourceMirror's source_pull/source_push tools. Keep this
  // proof on the RDF/layout surface it is authorized for; ordinary Cognito
  // sessions continue to activate SourceMirror exactly as before.
  if (!(deploymentConfig.mode === 'hosted' && deploymentConfig.devServiceProxySubject) && !hostedViewerGraph(graphId)) {
    nextStore.contract.sourceMirror.backgroundSync(graphId)
  }
  if (hostedViewerGraph(graphId)) void announceViewerRooms(graphId)
  void nextStore.refresh().then(() => {
    if (store === nextStore) {
      if (cellPoll.checked) stopPoll = nextStore.startPoll(liveConfigPollMs())
      void refreshSidebarSections()
      // master §3 Slice 8, WS3 §5.4 — "on activation", the second of the
      // two triggers named alongside `applySourceMirrorState`'s own
      // fenced/parked change check: `documentActivation.userRecoveries`
      // does not depend on the mirror publishing at all.
      void refreshParkedWork(graphId)
      void refreshDailyNotes()
      // A cold-boot session restore sets `openDocId` directly (above) rather than
      // through `activateDocumentSurface` — the only other place wire/salience
      // bundles get fetched. Without this, reloading straight into an already-open
      // document shows neither wires nor ratings until you navigate away and back.
      if (openDocId) {
        void refreshWireBundle()
        void refreshSalienceBundle()
      }
      // The cell just proved it's live (first successful refresh) — the
      // hosted workspace menu's cached cellState was captured at page load
      // and otherwise never updates, so a woken cell shows "Cell asleep"
      // forever even while it's actively being edited. rerender=false here
      // (a mid-edit "loading" flicker isn't worth it) — this then() chain
      // owns rerendering explicitly once the graph list actually lands,
      // rather than racing the sibling refreshes' renders above and
      // hoping one of them happens to fire after this one resolves.
      if (hostedGatewayContract && deploymentConfig.mode === 'hosted') {
        void refreshHostedGraphs(false)
          .then(() => {
            if (store === nextStore) rerenderCurrentSource()
          })
          .catch(() => {})
      }
    }
  })
}

interface CenterPaneOpenTarget {
  readonly paneId?: CenterPaneId
  readonly placement?: 'active' | 'split'
}

function centerPaneLocationForDocument(graphId: string, documentId: string): CenterPaneLocation {
  return {
    kind: 'document',
    graphId,
    documentId,
    title: graphEntry(documentId)?.title ?? documentId,
  }
}

function activateCenterPanesSession(graphId: string): void {
  const key = graphKeyFor(graphId)
  if (centerPanesSessionKey === key && centerPanesSessionGraphId === graphId) return
  centerPanesSessionGraphId = graphId
  centerPanesSessionKey = key
  centerPanesController.replaceState(
    centerPanesSessionRepository.load(graphId, key) ?? createCenterPanesState({ graphId }),
  )
}

function centerPaneById(paneId: CenterPaneId) {
  const state = centerPanesController.state
  if (state.primary.id === paneId) return state.primary
  return state.secondary?.id === paneId ? state.secondary : null
}

function activateDocumentSurface(
  docId: string,
  focusRequest: EditorBlockFocusRequest | null,
  origin: string,
  zoomToBlock = false,
): void {
  if (!store) return
  const previousDocId = openDocId
  retireRivals('document-surface')
  if (previousDocId && previousDocId !== docId) clearGraphNodeHistory()
  currentDailyNotePopover = null
  cellDocId.value = docId
  setOpenDocument(docId)
  homeActivityStore.markOpened(currentGraphKey(), docId)
  store.contract.documentActivation.rememberNavigation({
    userId: store.contract.auth.userId(),
    graphId: currentGraphId,
    documentId: docId,
  })
  currentSidebarSelectedId = null
  setInspectorSelection(activeDocumentSelection(currentGraphId, docId))
  currentBlockFocusRequest = focusRequest
  dropWires()
  currentWireRadialContexts = new Map()
  currentSalienceBundle = null
  latestSalienceBundleRequest++
  salienceRatingRequestIds.clear()
  wireRadialContextRequestIds.clear()
  // The URL mirrors the active view. Two views can share one document and
  // its undo history while looking at different branches of the outline.
  const claim = editorClaims.get(centerPanesController.state.activePaneId)
  const paneZoom = claim?.documentId === docId && claim.graphId === currentGraphId ? claim.zoomBlockId : null
  const urlZoom = readZoomBlockIdFromUrl()
  currentZoomBlockId = focusRequest
    ? (zoomToBlock ? focusRequest.blockId : null)
    : previousDocId ? paneZoom : urlZoom
  if (currentZoomBlockId !== urlZoom) writeZoomBlockIdToUrl(currentZoomBlockId)
  // Opening a document reads nothing new for the sidebar, it only opens the folders the document is in: rebuild the
  // tree from the rows already read, before the render below shows it, and ask the cell only when the document is not among them.
  const sidebarRebuilt = rebuildSidebarSectionsFromCache()
  renderCellState(store.getState(), configStore?.get())
  if (!sidebarRebuilt) void refreshSidebarSections()
  void refreshWireBundle()
  queueMicrotask(prepareCenterPaneAdjacency)
  void refreshSalienceBundle()
  ok(`${origin}: opened document "${docId}" in ${centerPanesController.state.activePaneId}`)
}

/**
 * Open a document for the live editor (CELL_LIVE mode): take the #cell-doc-id override,
 * else pick the FIRST doc the cell exposes (the same GRAPH-scoped doc-list SELECT the
 * wikiLinkSearch uses). Setting openDocId flips the scope to 'document' so the next
 * render mounts a live editor over the cell's doc-sync room; clearing it returns home.
 */
async function openCellDocument(
  targetDocId?: string,
  focusRequest: EditorBlockFocusRequest | null = null,
  target: CenterPaneOpenTarget = {},
): Promise<void> {
  if (!store) {
    report({ what: "Couldn't open that document.", work: NOTHING_CHANGED, next: "Wait for the workspace to connect, then try again.", error: 'open a CELL_LIVE source first (no cell store).' })
    return
  }
  // A document takes the center: an object page open over it gives way (its back door is the document's own).
  retireRivals('document')
  const override = (targetDocId ?? cellDocId.value).trim()
  let docId = override
  if (!docId) {
    // First-doc-from-cell pick via the doc-list SELECT (GRAPH-scoped, what the picker uses).
    try {
      const first = await firstDocumentId(store, currentGraphId)
      if (!first) {
        report({ what: "There is no document to open yet.", work: NOTHING_CHANGED, next: "Create a document from the sidebar.", error: 'no documents in this graph yet — create one in the cell, or type a doc_id.' })
        return
      }
      docId = first
      cellDocId.value = first // reflect the picked doc into the input
    } catch (e) {
      report({ what: "Couldn't read the list of documents.", work: NOTHING_CHANGED, next: "Try again.", error: e, log: 'doc-list read error' })
      return
    }
  }
  // A board never loads into the text editor, whichever caller reached here.
  if (docId && surfaceForDocumentKind(documentKindOf(docId)) === 'board') {
    openWhiteboardDocument(docId)
    return
  }
  centerPanesController.dispatch({
    type: 'open',
    detail: {
      paneId: target.paneId ?? centerPanesController.state.activePaneId,
      placement: target.placement ?? 'active',
      location: centerPaneLocationForDocument(currentGraphId, docId),
      reason: target.placement === 'split' ? 'open-in-split' : 'choose-document',
      activate: true,
    },
  })
  activateDocumentSurface(docId, focusRequest, 'document navigation', target.placement === 'split' && docId === openDocId)
}

async function openDocumentFromShell(
  detail: OpenDocumentDetail,
  target: CenterPaneOpenTarget = {},
): Promise<void> {
  const documentId = detail.documentId.trim()
  const graphId = detail.graphId.trim() || currentGraphId
  if (!documentId) return
  if (openGraphOfAnotherOwner(graphId)) return

  if (isZoteroSourceId(documentId)) {
    if (sourceSelect.value === 'EMPORIUM_LIVE') stopEmporiumMode()
    sourceSelect.value = 'CELL_LIVE'
    cellGraphId.value = graphId
    if (!store || graphId !== currentGraphId) {
      // A null store means we were NOT already in an active cell session
      // (e.g. arriving from EMPORIUM_LIVE above) — a genuine mode entry, so
      // show the strip. A non-null store here means graphId simply differs
      // from currentGraphId: an in-mode graph switch, which must NOT re-show it.
      if (!store) cellControls.hidden = false
      startCellMode()
    }
    openZoteroSourceFromArtifact(documentId, zoteroKeyFromArtifactId(documentId), 'surface action')
    return
  }

  const focusRequest = detail.blockId
    ? {
        blockId: detail.blockId,
        token: ++nextBlockFocusToken,
      } satisfies EditorBlockFocusRequest
    : null

  if (sourceSelect.value === 'EMPORIUM_LIVE') stopEmporiumMode()
  sourceSelect.value = 'CELL_LIVE'
  cellGraphId.value = graphId
  if (!store || graphId !== currentGraphId) {
    // Same reasoning as the zot- branch above: only a null store is a genuine
    // mode entry; an in-mode graph switch must not re-show the strip.
    if (!store) cellControls.hidden = false
    startCellMode()
  }
  // A board is never opened in the text editor: whichever door it came through (a link, a wire end, a graph node,
  // a backlink row), the document's kind decides.
  if (surfaceForDocumentKind(documentKindOf(documentId)) === 'board') {
    openWhiteboardDocument(documentId)
    return
  }
  await openCellDocument(documentId, focusRequest, target)
  if (detail.blockId) {
    ok(`opened document "${documentId}" from surface action; focusing block "${detail.blockId}"`)
  }
}

// ── Navigation: how this shell shows each kind of thing (nucleus/shell-navigation.ts) ─────────────────────────────
// The handlers behind `shellServices.navigation`. Each calls an opener synchronously, so a caller reads the new state
// on its next line, and says afterwards whether the thing is there. Messages to the person stay with the openers.
type Navigation<K extends NavigationTarget['kind']> = NavigationRequest & { readonly target: Extract<NavigationTarget, { kind: K }> }

/** The faces a caller may ask for by name; ids as in runtime's render-workspace.ts. */
const NAVIGATION_FACE = {
  workflowPlan: 'garden.workflow-plan',
  whiteboard: 'garden.whiteboard',
  /** `params.node`: the file as the caller knows it. Without it, the sidebar's row describes the file. */
  artifact: 'garden.artifact',
  /** `params.zoteroKey`: for a source whose id does not spell its key. */
  zoteroSource: 'garden.zotero-source',
} as const

const navigationOpened = (leafId: string | null = null): NavigationOutcome => ({ status: 'opened', leafId })
const navigationRefused = (reason: Extract<NavigationOutcome, { status: 'refused' }>['reason']): NavigationOutcome => ({ status: 'refused', reason })

/** Run an opener so that whoever follows the channels hears of one change, not of the gap between two documents. */
function arrive<T>(open: () => T): T {
  let result!: T
  shellServices.context.transact(() => { result = open() })
  return result
}

/** Leaves are named by their centre pane until the panes are leaves of a layout. */
function centerPaneTargetOf(placement: NavigationRequest['placement']): CenterPaneOpenTarget {
  if (placement?.in === 'split') return { paneId: centerPanesController.state.activePaneId, placement: 'split' }
  if (placement?.in === 'leaf') return { paneId: placement.leafId as CenterPaneId, placement: 'active' }
  return {}
}

/**
 * The document is already in the active editor: go to the block there, and open nothing again. False when it is not, when
 * Contested or Parked work is drawn over it, which opening it closes, or when the editor has nothing to show for it.
 */
function revealInOpenDocument(graphId: string, documentId: string, blockId: string, caret: boolean): boolean {
  if (graphId !== currentGraphId || documentId !== openDocId || currentContestedSurface || currentParkedWorkRoute) return false
  if (!liveEditorOfDocument(graphId, documentId)?.revealBlock(blockId, { caret })) return false
  // As opening it does: the document is the inspector's subject again.
  setInspectorSelection(activeDocumentSelection(graphId, documentId))
  rerenderCurrentSource()
  return true
}

async function navigateToDocument({ target, at, placement, view }: Navigation<'document'>): Promise<NavigationOutcome> {
  const documentId = target.documentId.trim()
  if (!documentId) return navigationRefused('invalid')
  if (view) {
    // The caller knows what kind of document it is; the sidebar may not have read it yet.
    if (target.graphId !== currentGraphId) return navigationRefused('not-connected')
    if (view.faceId === NAVIGATION_FACE.workflowPlan) {
      const { inputs = {}, focus = null } = (view.params ?? {}) as { inputs?: Record<string, unknown>; focus?: WorkflowFocus | null }
      arrive(() => openWorkflowDocument(documentId, inputs, focus))
    } else if (view.faceId === NAVIGATION_FACE.whiteboard) arrive(() => openWhiteboardDocument(documentId))
    else if (shellExtensionFace(view.faceId)) return openExtensionFace(documentId, view.faceId, view.params)
    else return navigationRefused('unsupported')
    return navigationOpened()
  }
  // Contested or Parked work drawn over the document is closed by opening it.
  if (at?.commentId && !placement && target.graphId === currentGraphId && openDocId === documentId
    && !currentContestedSurface && !currentParkedWorkRoute) {
    goToComment(at.commentId, at.blockId)
    return navigationOpened(centerPanesController.state.activePaneId)
  }
  if (at?.blockId && !placement && revealInOpenDocument(target.graphId, documentId, at.blockId, at.caret === true)) {
    return navigationOpened(centerPanesController.state.activePaneId)
  }
  await arrive(() => openDocumentFromShell(
    { graphId: target.graphId, documentId, ...(at?.blockId ? { blockId: at.blockId } : {}) },
    centerPaneTargetOf(placement),
  ))
  if (openDocId === documentId) {
    if (at?.commentId) {
      goToComment(at.commentId, at.blockId)
      if (!activeEditorHostElement()?.originalFileView?.active) goToCommentMark(at.commentId)
    }
    return navigationOpened(centerPanesController.state.activePaneId)
  }
  const shown = activeSurfaceDocumentId() === documentId || currentZoteroSourceSurface?.artifactId === documentId
  return shown ? navigationOpened() : navigationRefused('not-connected')
}

/** An extension's face, beside the document it is about, which is opened if it is not open. */
async function openExtensionFace(documentId: string, faceId: string, params: ViewDescriptor['params']): Promise<NavigationOutcome> {
  const graphId = currentGraphId
  const resource = { kind: 'document', graphId, documentId } as const
  if (!shellExtensionFace(faceId)?.registration.accepts(resource)) return navigationRefused('unsupported')
  if (documentId !== activeSurfaceDocumentId()) await arrive(() => openDocumentFromShell({ graphId, documentId }))
  if (currentGraphId !== graphId || documentId !== activeSurfaceDocumentId() || !canShowHistory()) return navigationRefused('not-connected')
  dockCompanion('centre', resource, params, faceId)
  return navigationOpened(companionLeafId('centre'))
}

/** A workflow named by its definition graph rather than by a document. */
function navigateToDefinition({ target, view }: Navigation<'iri'>): NavigationOutcome {
  if (view?.faceId !== NAVIGATION_FACE.workflowPlan) return navigationRefused('unsupported')
  const { inputs = {} } = (view.params ?? {}) as { inputs?: Record<string, unknown> }
  arrive(() => openWorkflowPlan(currentGraphId, target.iri, inputs))
  return navigationOpened()
}

function navigateToObject({ target, back }: Navigation<'graph'>): NavigationOutcome {
  const { graphId, subjectIri } = target
  if (!subjectIri) return navigationRefused('unsupported')
  arrive(() => openObjectPage(graphId, subjectIri, back ?? null))
  return navigationOpened()
}

function navigateToArtifact({ target, view, origin = 'navigation' }: Navigation<'artifact'>): NavigationOutcome {
  const { graphId, artifactId } = target
  if (graphId !== currentGraphId) return navigationRefused('not-connected')
  const { node, zoteroKey } = (view?.params ?? {}) as { node?: SidebarNode; zoteroKey?: string }
  arrive(() => {
    if (view?.faceId === NAVIGATION_FACE.zoteroSource) openZoteroSourceFromArtifact(artifactId, zoteroKey, origin)
    else {
      const entry = graphEntry(artifactId)
      openArtifactFromSidebar(artifactId, node ?? (entry && sidebarNodeOfEntry(entry)))
    }
  })
  const shown = currentArtifactSurface?.artifactId === artifactId || currentZoteroSourceSurface?.artifactId === artifactId
  return shown ? navigationOpened() : navigationRefused('invalid')
}

function navigateToTag({ target, origin = 'navigation' }: Navigation<'tag'>): NavigationOutcome {
  if (target.graphId !== currentGraphId) return navigationRefused('not-connected')
  const name = normalizeTagName(target.tagName)
  if (!name) return navigationRefused('invalid')
  arrive(() => handleTagIntent(name, origin))
  return currentTagLens?.tagName === name ? navigationOpened() : navigationRefused('not-connected')
}

function navigateToPlace({ target }: Navigation<'place'>): NavigationOutcome {
  const { graphId, place, folderId = null, itemId } = target
  if (graphId !== currentGraphId) return navigationRefused('not-connected')
  switch (place) {
    case 'files':
      // Refused by a cell that serves no Files.
      return arrive(() => openFilesRoute(itemId ? { artifactId: itemId } : { folderId })) ? navigationOpened() : navigationRefused('unsupported')
    case 'contested': arrive(() => openContestedRoute(graphId)); return navigationOpened()
    case 'parked-work': arrive(() => openParkedWorkRoute(graphId, itemId ?? null)); return navigationOpened()
    case 'home': arrive(showHome); return navigationOpened()
  }
}

function toggleZenMode(): void {
  zenMode = !zenMode
  document.documentElement.toggleAttribute('data-zen', zenMode)
  removeZenExit?.()
  removeZenExit = zenMode
    ? installZenExit(document, () => {
        exitZenMode()
        activeEditorHostElement()?.focusEditor() // the button that held focus is gone
      })
    : null
  rerenderCurrentSource()
}

/**
 * Asking for a panel (the inspector, the chat, the sidebar) leaves zen mode.
 * Zen only hides the panels at render time, so a panel opened inside it
 * would otherwise change the remembered layout unseen and appear on exit.
 */
function exitZenMode(): void {
  if (zenMode) toggleZenMode()
}

function activateCenterPaneLocation(paneId: CenterPaneId, origin: string): void {
  const pane = centerPaneById(paneId)
  if (!pane) return
  if (pane.current.kind === 'home') {
    // One pane at Home is Home: nothing is open. Beside another pane it is an empty place, and the other's document stays open.
    if (!centerPanesController.state.secondary) {
      void shellServices.navigation.open({ target: { kind: 'place', place: 'home', graphId: currentGraphId } })
      return
    }
    installActiveEditorIntegration(null)
    rerenderCurrentSource()
    return
  }
  if (pane.current.graphId !== currentGraphId) {
    void openDocumentFromShell({
      graphId: pane.current.graphId,
      documentId: pane.current.documentId,
    }, { paneId, placement: 'active' })
    return
  }
  activateDocumentSurface(pane.current.documentId, null, origin)
  queueMicrotask(() => editorHostElementForPane(paneId)?.focusEditor())
}

function handleCenterPaneOpen(detail: CenterPaneOpenIntentDetail): void {
  const changed = dispatchCenterPaneIntentChange(centerPanesController, { type: 'open', detail })
  const targetPaneId = detail.placement === 'split'
    ? centerPanesController.state.activePaneId
    : detail.paneId
  if (detail.location?.kind === 'document' || detail.location?.kind === 'home') {
    if (!changed) return
    activateCenterPaneLocation(targetPaneId, 'center pane')
    return
  }
  rerenderCurrentSource()
  openDocumentSwitcher('all', '', { paneId: targetPaneId, placement: 'active' })
}

function handleCenterPaneFocus(detail: CenterPaneFocusIntentDetail): void {
  const changed = dispatchCenterPaneIntentChange(centerPanesController, { type: 'focus', detail })
  if (!changed) {
    if (detail.reason === 'programmatic') {
      queueMicrotask(() => editorHostElementForPane(detail.paneId)?.focusEditor())
    }
    return
  }
  shellAddress.follow()
  activateCenterPaneLocation(detail.paneId, 'center pane focus')
}

function handleCenterPaneClose(detail: CenterPaneCloseIntentDetail): void {
  const changed = dispatchCenterPaneIntentChange(centerPanesController, { type: 'close', detail })
  if (!changed) return
  teardownPaneEditorClaim(detail.paneId)
  shellAddress.follow()
  activateCenterPaneLocation(centerPanesController.state.activePaneId, 'center pane close')
}

function handleCenterPaneNavigate(detail: CenterPaneNavigateIntentDetail): void {
  if (detail.direction === 'back' && returnToTasks(detail.paneId)) {
    openTasks()
    return
  }
  const changed = dispatchCenterPaneIntentChange(centerPanesController, { type: 'navigate', detail })
  if (!changed) return
  shellAddress.follow()
  activateCenterPaneLocation(detail.paneId, `center pane ${detail.direction}`)
}

function navigateNativeWorkspace(direction: 'back' | 'forward'): void {
  if (settingsOverlayTransition.isOpen) {
    if (direction === 'back') settingsOverlayTransition.close()
    return
  }
  if (documentSwitcherEl.open || !store || sourceSelect.value !== 'CELL_LIVE') return
  if (currentTagLens) {
    if (direction === 'back') {
      if (tagOrigin) tagOrigin.onBack()
      else showHome()
    }
    return
  }
  if (currentObjectPage) {
    if (direction === 'back') {
      if (currentObjectPage.back) currentObjectPage.back.onBack()
      else closeObjectPage()
    }
    return
  }
  const paneId = centerPanesController.state.activePaneId
  const pane = centerPaneById(paneId)
  if (!openDocId && pane?.current.kind === 'document') {
    // A Home or non-document view can cover the pane without pushing a new location.
    if (direction === 'back') activateCenterPaneLocation(paneId, 'Back to document')
    return
  }
  handleCenterPaneNavigate({ paneId, direction })
}

function handleCenterPaneResize(detail: CenterPaneResizeIntentDetail): void {
  const changed = dispatchCenterPaneIntentChange(centerPanesController, { type: 'resize', detail })
  if (!changed) return
  rerenderCurrentSource()
}

function handleChatSurfaceAction(action: ChatSurfaceActionIntent): void {
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: currentGraphId, documentId: action.documentId },
    ...(action.blockId ? { at: { blockId: action.blockId } } : {}),
  })
}

/**
 * What the chat history drawer needs from the shell (Sobremesa). One stable object, so
 * the host is not asked to re-bind it on every render.
 *
 * Save to Garden: the drawer asks WHERE (the workspaces the person can write to) and then
 * hands over the text of the copy; this file makes the write, over the raw MCP, and only
 * calls it saved when Garden acknowledged it.
 *
 * NOT provided here: `onContinue`. "Continue with..." draws only when the shell can
 * really continue an imported conversation (the voice/continue seam); with no way to do it,
 * nothing pretends to. Wire it by adding `onContinue: intent => ...` to this object.
 */
const chatConversationHome: ConversationHomePorts = {
  saveToGarden: {
    targets: () => chatSaveTargets(),
    save: request => saveChatConversation(request),
    open: ({ workspaceId, documentId }) => {
      void shellServices.navigation.open({ target: { kind: 'document', graphId: workspaceId, documentId } })
    },
  },
}

/**
 * What a hosted account's chat is allowed to do about credits (the credits release): show the balance
 * line, offer "Add credits" (which the shell answers, `connectChatCredits`, below the Settings gear
 * handler, by opening Settings, Billing), and show the heads-up that credits are starting. The heads-up's
 * date and fee are what the backend says on the balance the chat reads (`creditsStartDate`, `feeBps`:
 * none until the backend names a date), so nothing is rebuilt at the flip; the build only carries the
 * contact line. Whoever put it away is remembered per person. One stable object, like `chatConversationHome`.
 */
const chatCredits: ChatHostCredits = {
  showBalance: true,
  canAddCredits: true,
  notice: createCreditsNoticeSource({ userId: () => hostedAuthSession?.userId() ?? '' }),
}

/**
 * What the shell lets the workspace chat do with what a turn changed (the empowered-chat release): open a
 * changed document at its block, its History standing at the version before the turn, an artifact and its
 * revisions, always in the chat's own graph; name what a turn did not; preview a written HTML artifact
 * live (the center pane's own read and room watch, scripts off). One stable object, like `chatCredits`.
 */
const chatWorkspace: ChatHostWorkspace = {
  onChangeAction: intent => handleChatChangeAction(intent),
  changeTitle: (_subject, id) => graphEntry(id)?.title ?? null,
  artifactPreview: makeChatArtifactPreviewPort({
    graphId: () => currentGraphId,
    read: (artifactId, signal) => {
      const activeStore = store
      if (!activeStore || sourceSelect.value !== 'CELL_LIVE') {
        return Promise.reject(new Error('Open a live cell source to preview HTML artifacts.'))
      }
      return fetchArtifactText(activeStore.contract, currentGraphId, artifactId, signal)
    },
    watch: (artifactId, invalidate, unavailable) => {
      const activeStore = store
      if (!activeStore) {
        unavailable('Live updates unavailable: no workspace is open.')
        return () => undefined
      }
      return watchArtifactWorkspace(
        activeStore.contract, roomPoolFor(activeStore.contract.crdt), currentGraphId, artifactId, invalidate, unavailable,
      )
    },
    knownMimeType: artifactId => {
      const entry = graphEntry(artifactId)
      return entry?.kind === 'artifact' ? entry.mimeType : null
    },
    download: artifactId => downloadArtifactFromChat(artifactId),
  }),
}

/** A "Changed in this turn" link: the document (at its block), its History before the turn, the artifact, its revisions. */
function handleChatChangeAction(intent: ChatChangeIntent): void {
  switch (intent.type) {
    case 'open-document':
      void shellServices.navigation.open({
        target: { kind: 'document', graphId: currentGraphId, documentId: intent.documentId },
        ...(intent.blockId ? { at: { blockId: intent.blockId } } : {}),
      })
      return
    case 'open-history':
      // A turn whose start is unknown still asked for "before": no version is from before 0, so none is picked for it.
      openDocHistory(intent.documentId, 'chat: changed in this turn', intent.before ?? 0)
      return
    case 'open-artifact':
      void shellServices.navigation.open({ target: { kind: 'artifact', graphId: currentGraphId, artifactId: intent.artifactId } })
      if (intent.revisions) handleArtifactHistoryOpen({ graphId: currentGraphId, artifactId: intent.artifactId })
      return
  }
}

/** What the person has open, for the chat's `contextRefs` ("this document" is the first). */
function currentChatContextRefs(): string[] {
  const state = centerPanesController.state
  const panes = [state.primary, ...(state.secondary ? [state.secondary] : [])]
  const openDocumentIds = panes.flatMap(pane =>
    pane.current.kind === 'document' && pane.current.graphId === currentGraphId ? [pane.current.documentId] : [])
  let activeBlockId: string | null = null
  try {
    activeBlockId = activeEditorHostElement()?.liveEditor?.getActiveBlockId() ?? null
  } catch {
    activeBlockId = null
  }
  // An open workflow is "this document" for the chat, and the only one: the panes behind it still hold the last editor.
  const workflowDocumentId = currentWorkflowPlan?.documentId ?? null
  if (workflowDocumentId) return chatContextRefs({ activeDocumentId: workflowDocumentId, openDocumentIds: [] })
  return chatContextRefs({
    activeDocumentId: currentArtifactSurface ? null : openDocId,
    activeBlockId,
    openDocumentIds,
    artifactId: currentArtifactSurface?.artifactId ?? null,
  })
}

/** The chat preview's download: the artifact's bytes, named as the sidebar names it. */
function downloadArtifactFromChat(artifactId: string): void {
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') {
    report({ what: "Couldn't download that file.", work: NOTHING_CHANGED, next: "Wait for the workspace to connect, then try again.", error: 'open a CELL_LIVE source first (no cell store).' })
    return
  }
  const name = graphEntry(artifactId)?.title || artifactId
  void fetchArtifactBlob(activeStore.contract, currentGraphId, artifactId)
    .then((blob) => {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      ok(`downloaded artifact "${name}"`)
    })
    .catch((e) => {
      report({ what: "Couldn't download that file.", work: NOTHING_CHANGED, next: "Try again.", error: e, log: 'artifact download error' })
    })
}

/** The workspaces the person can write to, read fresh: a stale list could offer one they lost. */
async function chatSaveTargets(): Promise<readonly SaveTarget[]> {
  const activeStore = store
  if (!activeStore) throw new Error('Open a workspace first.')
  if (deploymentConfig.mode === 'hosted' && hostedGatewayContract) {
    // A target is named by its graph key: another owner's graph with one of our ids is a separate target.
    const graphs = await refreshHostedGraphs(false)
    return saveTargetsOf(graphs.map(graph => {
      const key = hostedGraphKey(graph)
      const title = graph.title || graph.graphId
      return {
        ...graph,
        graphId: key,
        title: key !== graph.graphId && graph.ownerName ? msg('sharing.fromOwner', { title, name: graph.ownerName }) : title,
      }
    }))
  }
  return saveTargetsOf(localGardenHomeWorkspaces(await activeStore.contract.rest.graphs(), {}))
}

async function saveChatConversation(request: SaveToGardenRequest): Promise<SaveToGardenResult> {
  const activeStore = store
  if (!activeStore) throw new Error('Open a workspace first.')
  // Hosted: the raw gateway client, so a save while offline fails honestly instead of being parked. The target
  // is a graph key: its owner's contract carries the save, with the graph's real id.
  const target = deploymentConfig.mode === 'hosted' && hostedGatewayContract ? workspaceRef({ graphId: request.workspaceId, key: request.workspaceId }) : null
  const mcp: SaveConversationMcp = target
    ? hostedContractForOwner(target.owner)!.rawMcp
    : callToolFromToolsCall(activeStore.contract.mcp)
  const { documentIds } = await saveConversationToGarden(mcp, {
    workspaceId: target?.graphId ?? request.workspaceId,
    title: request.title,
    markdown: request.markdown,
  })
  return { workspaceId: request.workspaceId, workspaceTitle: request.workspaceTitle, documentIds }
}

/** The compatibility `popout` intent now projects the one live conversation
 * full-screen. Its inverse returns that exact host/panel to the rail. */
function handleChatHeaderAction(detail: ChatHeaderActionDetail): void {
  if (detail.action === 'popout' && chatPresentation !== 'fullscreen') {
    chatPresentation = 'fullscreen'
    rerenderCurrentSource()
  } else if (detail.action === 'restore' && chatPresentation !== 'rail') {
    chatPresentation = 'rail'
    rerenderCurrentSource()
  }
}

function handleTagLensOpenBlock(detail: TagLensOpenBlockDetail): void {
  const documentId = detail.documentId.trim()
  if (!documentId) return
  const view = currentTagLens?.tasks ? detail.taskView : undefined
  const graphKey = currentGraphKey()
  const origin = tagOrigin
  void shellServices.navigation.open({
    target: { kind: 'document', graphId: currentGraphId, documentId },
    ...(detail.blockId ? { at: { blockId: detail.blockId } } : {}),
  })
  // Navigation dispatches synchronously. Discard the return on refusal or
  // redirect, and re-read task status from the live graph on the way back.
  if (view && !currentTagLens && openDocId === documentId && graphKey === currentGraphKey()) {
    taskReturn = { graphKey, paneId: centerPanesController.state.activePaneId, documentId, origin, view }
    rerenderCurrentSource()
  }
}

/** The bare id of the first TipTapDocument in the graph (the doc-list SELECT). */
async function firstDocumentId(s: OrganismSessionStore, graphId: string): Promise<string | null> {
  const ws = `urn:mnemosyne:local:graph:${graphId}:projection:workspace`
  const sparql = [
    'PREFIX doc: <http://mnemosyne.dev/doc#>',
    'SELECT ?doc',
    `WHERE { GRAPH <${ws}> { ?doc a doc:TipTapDocument } }`,
    'LIMIT 1',
  ].join('\n')
  const res = (await s.contract.rest.query(graphId, sparql)) as { rows?: Array<Record<string, string>> }
  const term = res.rows?.[0]?.doc
  if (!term) return null
  const iri = term.startsWith('<') && term.endsWith('>') ? term.slice(1, -1) : term
  const prefix = 'urn:mnemosyne:local:document:'
  return iri.startsWith(prefix) ? iri.slice(prefix.length) : null
}

function stopCellMode(): void {
  taskReturn = null
  resetDocumentSwitcherForGraphChange()
  customCssController?.dispose()
  customCssController = null
  stopWorkspaceFollow?.()
  stopWorkspaceFollow = null
  resetQuickClip(true, false)
  cellControls.hidden = true
  if (stopPoll) {
    stopPoll()
    stopPoll = null
  }
  if (store) {
    store.stopPoll()
    store = null
  }
  stopStoreSubscription?.()
  stopStoreSubscription = null
  stopSourceMirrorSubscription?.()
  stopSourceMirrorSubscription = null
  currentSourceMirror = null
  currentLocalCopyAnswers = false
  currentDocumentOutboxSignature = ''
  configStore = null
  // Leaving cell mode closes any open document + its live editor claim (the live editor
  // only makes sense over a real cell).
  setOpenDocument(null)
  currentZoomBlockId = null
  currentBlockFocusRequest = null
  dropComments()
  setInspectorSelection(null)
  currentPinnedWireDocs = []
  currentPinnedWireNodes = []
  currentPinnedWireBlocks = []
  currentPinnedWireBlockContexts = new Map()
  currentPinnedWireNodeContexts = new Map()
  dropWires()
  currentWireRadialContexts = new Map()
  currentSalienceBundle = null
  latestSalienceBundleRequest++
  salienceRatingRequestIds.clear()
  clearSidebarTree()
  currentSidebarStatus = 'idle'
  currentSidebarError = ''
  currentSidebarSearchQuery = ''
  currentSidebarSelectedId = null
  currentSidebarExpandedFolders = new Set()
  latestSidebarRequest++
  currentDailyNotes = []
  currentDailyNotePopover = null
  latestDailyNotesRequest++
  clearTagLensState()
  clearZoteroSourceState()
  clearArtifactSurfaceState()
  wireRadialContextRequestIds.clear()
  pinnedWireBlockContextRequestIds.clear()
  pinnedWireNodeContextRequestIds.clear()
  writeZoomBlockIdToUrl(null)
  teardownEditorClaim()
  teardownChatClaim()
  cellPoll.checked = false
}

// ── Mode C: Emporium catalogue (live) — read /emporium through the /cell proxy ─
//
// The cell serves the vocab CATALOGUE globally (GET /emporium/vocabs +
// /emporium/vocab/{name}/latest). The shell reads it live (EmporiumClient) via
// the SAME same-origin Vite /cell proxy used for the config read — so the token
// never reaches browser JS. The catalogue list + a pack-detail drill-down are
// rendered with lit into the #host frame from the GENERALIZED components.
let emporium: EmporiumStore | null = null
let emporiumView: { kind: 'catalogue' } | { kind: 'pack'; name: string } = { kind: 'catalogue' }

/** Where the cell's REST routes are: the dev server's `/cell` proxy, or the root of a self-host's own gardend. */
function cellRestBase(): string {
  return SELF_HOST ? window.location.origin : '/cell'
}

function buildEmporiumStore(): EmporiumStore {
  // baseUrl '/cell' → the Vite proxy reaches the cell's REST routes incl.
  // /emporium; token deliberately omitted (the proxy injects it server-side).
  return createEmporiumStore({ transport: { baseUrl: cellRestBase() } })
}

function renderEmporiumState(state: EmporiumStoreState): void {
  if (state.status === 'loading') {
    ok('reading the live /emporium vocab catalogue from the cell…')
    return
  }
  if (state.status === 'error') {
    // Surface the REAL error verbatim — no faked catalogue.
    report({
      what: "Couldn't read the vocabulary catalogue.",
      work: NOTHING_CHANGED,
      next: 'Reload to try again.',
      error: `live /emporium read error (NO fallback — the shell shows the real error):\n${state.error}\n\n` +
        `Is a current cell running? Start one with:  pnpm gardend:dev\n` +
        `(the release build serves /emporium; the debug build is stale.)`,
    })
    return
  }
  if (state.status === 'ready' && state.read) {
    const { read } = state
    let summary: string
    if (emporiumView.kind === 'pack') {
      const pack = read.packs[emporiumView.name]
      if (!pack) {
        report({ what: "That vocabulary pack isn't in the catalogue.", work: NOTHING_CHANGED, next: "Go back to the catalogue and choose another.", error: `pack "${emporiumView.name}" not in the live catalogue (no faked data).` })
        return
      }
      litRender(
        renderVocabPack(pack, { onBack: () => showCatalogue() }),
        hostEl,
      )
      emporiumBackBtn.hidden = false
      summary = `pack "${pack.name}" v${pack.version} · ${pack.classes.length} classes`
    } else {
      litRender(
        renderVocabCatalogue(read.vocabs, {
          classCounts: read.classCounts,
          onOpen: (name) => showPack(name),
        }),
        hostEl,
      )
      emporiumBackBtn.hidden = true
      summary = `${read.vocabs.length} vocabularies: ${read.vocabs.map((v) => v.name).join(', ')}`
    }
    const when = new Date(read.readAt).toLocaleTimeString(localeSource.get())
    ok(`LIVE /emporium read @ ${when}\n${summary}`)
  }
}

function showCatalogue(): void {
  emporiumView = { kind: 'catalogue' }
  if (emporium) renderEmporiumState(emporium.getState())
}

function showPack(name: string): void {
  emporiumView = { kind: 'pack', name }
  if (emporium) renderEmporiumState(emporium.getState())
}

function startEmporiumMode(): void {
  emporiumControls.hidden = false
  editor.value = '' // the emporium view is not a triples editor
  emporiumView = { kind: 'catalogue' }
  emporium = buildEmporiumStore()
  emporium.subscribe(renderEmporiumState)
  void emporium.refresh()
}

function stopEmporiumMode(): void {
  emporiumControls.hidden = true
  emporiumBackBtn.hidden = true
  emporium = null
}

// ── Source switching ──────────────────────────────────────────────────────────
function onSourceChange(): void {
  const src = sourceSelect.value
  if (src === 'CELL_LIVE') {
    // The <select> only fires 'change' on a genuine transition (never for
    // reselecting the already-active option), and every OTHER branch here
    // calls stopCellMode() — so this is always a true mode entry.
    stopEmporiumMode()
    cellControls.hidden = false
    startCellMode()
  } else if (src === 'EMPORIUM_LIVE') {
    stopCellMode()
    startEmporiumMode()
  } else {
    stopCellMode()
    stopEmporiumMode()
    loadPreset(src)
  }
}

// ── Wire up the controls ──────────────────────────────────────────────────────
sourceSelect.addEventListener('change', onSourceChange)
reparseBtn.addEventListener('click', () => {
  if (sourceSelect.value === 'CELL_LIVE') {
    void store?.refresh()
  } else if (sourceSelect.value === 'EMPORIUM_LIVE') {
    void emporium?.refresh()
  } else {
    renderFromEditor()
  }
})
emporiumRefreshBtn.addEventListener('click', () => {
  void emporium?.refresh()
})
emporiumBackBtn.addEventListener('click', () => {
  showCatalogue()
})
cellRefreshBtn.addEventListener('click', () => {
  // Rebuild the store if the graph_id changed, then refresh.
  startCellMode()
})
cellOpenDocBtn.addEventListener('click', () => {
  void openCellDocument()
})
cellPoll.addEventListener('change', () => {
  if (!store) return
  if (cellPoll.checked) {
    stopPoll = store.startPoll(liveConfigPollMs())
  } else {
    store.stopPoll()
    stopPoll = null
  }
})

hostEl.addEventListener('mn-zoom-change', ((event: CustomEvent<{ blockId: string | null }>) => {
  const path = event.composedPath()
  const source = [...editorClaims.values()].find(claim => {
    const host = editorHostElementForPane(claim.paneId)
    return host && path.includes(host)
  })
  if (!source) return
  source.zoomBlockId = event.detail?.blockId ?? null
  if (source.paneId !== centerPanesController.state.activePaneId) return
  currentZoomBlockId = source.zoomBlockId
  writeZoomBlockIdToUrl(currentZoomBlockId)
  tellOutlinePage()
}) as EventListener)

hostEl.addEventListener('mn-editor-comment-inserted', ((event: CustomEvent<EditorCommentInsertedDetail>) => {
  handleEditorCommentInserted(event.detail)
}) as EventListener)

hostEl.addEventListener('reader-annotate', ((event: CustomEvent<ReaderAnnotateDetail>) => {
  handleReaderAnnotate(event.detail)
}) as EventListener)

// "Ask Sophia" from the Reader: the passage, quoted, and the document it is from go into the chat's composer, which
// opens; nothing is sent. The document is also in the chat's `contextRefs` (the open document), as for any turn.
hostEl.addEventListener('reader-ask-sophia', ((event: CustomEvent<ReaderAskDetail>) => {
  askSophiaAboutReader(event.detail)
}) as EventListener)

hostEl.addEventListener('reader-annotation-change', ((event: CustomEvent<ReaderAnnotationChangeDetail>) => {
  handleReaderAnnotationChange(event.detail)
}) as EventListener)

hostEl.addEventListener('reader-annotations-placed', ((event: CustomEvent<{ key: string; places: { id: string; order: number; location: string | null }[] }>) => {
  const { key, places } = event.detail ?? { key: '', places: [] }
  if (!key) return
  const next = new Map(places.map(place => [place.id, { location: place.location, order: place.order }]))
  const known = readerPlaces.get(key)
  const same = known && known.size === next.size && [...next].every(([id, place]) => known.get(id)?.location === place.location && known.get(id)?.order === place.order)
  readerPlaces.set(key, next)
  placeUnmarkedReaderComments()
  if (revealInOriginal && next.has(revealInOriginal)) {
    const id = revealInOriginal
    revealInOriginal = null
    document.dispatchEvent(new CustomEvent('reader-reveal', { detail: { id } }))
  }
  if (!same) rerenderCurrentSource()
}) as EventListener)

hostEl.addEventListener('reader-show-in-text', ((event: CustomEvent<{ id: string }>) => {
  if (event.detail?.id) showCommentInText(event.detail.id)
}) as EventListener)

// The Reader's notes button: its notes and highlights are listed in the comments sidebar, which it opens and closes.
hostEl.addEventListener('reader-notes-toggle', () => {
  setRightPanel(currentRightPanel === 'comments' ? 'none' : 'comments', 'reader notes')
})

document.addEventListener('mn-editor-history-open', ((event: CustomEvent<{ documentId?: string | null }>) => {
  openDocHistory(event.detail?.documentId ?? openDocId, 'editor toolbar')
}) as EventListener)

window.addEventListener('popstate', () => {
  const location = new URL(window.location.href)
  if (
    (settingsOverlayTransition.isOpen || canOpenSettingsInPlace())
    && settingsOverlayTransition.handlePopState(location)
    && settingsOverlayTransition.isOpen
  ) return

  arriveFromHistory(location)
  const nextPanel = readRightPanelFromUrl()
  const panelChanged = nextPanel !== currentRightPanel
  if (panelChanged) {
    transitionRightPanel(nextPanel, false)
    rerenderCurrentSource()
  }
  currentZoomBlockId = readZoomBlockIdFromUrl()
  applyZoomBlockIdToLiveHost(currentZoomBlockId)
  rerenderCurrentSource()
})

window.addEventListener('focus', () => currentArtifactHtmlPreview?.refresh())
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') currentArtifactHtmlPreview?.refresh()
})
window.addEventListener('online', () => {
  currentArtifactHtmlPreview?.refresh()
  const activeStore = store
  if (!activeStore || sourceSelect.value !== 'CELL_LIVE') return
  // Connectivity is merely a delivery opportunity: local acceptance never
  // waits here. Kick both graph-lifecycle and graph-source outboxes
  // immediately; SourceMirrorRuntime retains bounded retries if the first
  // request races a waking or rotating cell.
  activeStore.contract.sourceMirror.backgroundFlushGraphLifecycle()
  activeStore.contract.sourceMirror.backgroundSync(currentGraphId)
})

window.addEventListener(OPEN_DOCUMENT_EVENT, ((event: CustomEvent<OpenDocumentDetail>) => {
  const { graphId, documentId, blockId } = event.detail
  if (!blockId && graphId === currentGraphId && documentId !== openDocId) {
    focusOnEditorMount(graphId, documentId, true)
  }
  void shellServices.navigation.open({
    target: { kind: 'document', graphId, documentId },
    ...(event.detail.placement === 'split' ? { placement: { in: 'split' as const } } : {}),
    ...(blockId ? { at: { blockId } } : {}),
  })
}) as EventListener)

window.addEventListener('mn-open-daily-note', ((event: CustomEvent<DailyNoteOpenDetail>) => {
  void openDailyNoteByDate(event.detail?.dateKey ?? '')
}) as EventListener)

window.addEventListener('mn-open-zotero-source', ((event: CustomEvent<{ artifactId?: string; zoteroKey?: string }>) => {
  const key = event.detail?.zoteroKey?.trim() ?? ''
  const artifactId = event.detail?.artifactId?.trim() || artifactIdFromZoteroKey(key)
  if (!artifactId) return
  void shellServices.navigation.open({
    target: { kind: 'artifact', graphId: currentGraphId, artifactId },
    view: { faceId: NAVIGATION_FACE.zoteroSource, params: { zoteroKey: key || zoteroKeyFromArtifactId(artifactId) } },
    origin: 'mn-open-zotero-source',
  })
}) as EventListener)

document.addEventListener('mn-wire-created', ((event: CustomEvent<BlockWireCreatedDetail>) => {
  pinQuickWire(event.detail)
  void refreshWireBundle()
}) as EventListener)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && transientPinnedWireId) closeTransientPinnedWire()
})
document.addEventListener('pointerdown', (event) => {
  if (!transientPinnedWireId) return
  const onPin = event.composedPath().some((target) => (target as Element).tagName === 'SH-WIRE-PINNED-LAYER')
  if (!onPin) closeTransientPinnedWire()
}, true)
document.addEventListener('mn-wire-deleted', () => {
  void refreshWireBundle()
})

hostEl.addEventListener(SALIENCE_RATE_REQUEST_EVENT, ((event: CustomEvent<SalienceRateRequestDetail>) => {
  void rateSalienceBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(SALIENCE_RENEW_REQUEST_EVENT, ((event: CustomEvent<SalienceRenewRequestDetail>) => {
  void renewSalienceBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_RADIAL_CONTEXT_REQUEST_EVENT, ((event: CustomEvent<WireRadialContextRequestDetail>) => {
  void loadWireRadialContext(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PIN_DOCUMENT_REQUEST_EVENT, ((event: CustomEvent<WirePinDocumentRequestDetail>) => {
  pinWireDocument(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PIN_BLOCK_REQUEST_EVENT, ((event: CustomEvent<WirePinBlockRequestDetail>) => {
  pinWireBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PIN_WIRE_REQUEST_EVENT, ((event: CustomEvent<WirePinWireRequestDetail>) => {
  pinWireNode(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_BLOCK_OPEN_EVENT, ((event: CustomEvent<WirePinnedBlockOpenDetail>) => {
  openPinnedWireBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_BLOCK_CLOSE_EVENT, ((event: CustomEvent<WirePinnedBlockCloseDetail>) => {
  closePinnedWireBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_BLOCK_CONTEXT_REQUEST_EVENT, ((event: CustomEvent<WirePinnedBlockContextRequestDetail>) => {
  void loadPinnedWireBlockContext(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_BLOCK_MOVE_EVENT, ((event: CustomEvent<WirePinnedBlockMoveDetail>) => {
  movePinnedWireBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_BLOCK_REFRESH_EVENT, ((event: CustomEvent<WirePinnedBlockRefreshDetail>) => {
  void refreshPinnedWireBlock(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_DOC_OPEN_EVENT, ((event: CustomEvent<WirePinnedDocOpenDetail>) => {
  openPinnedWireDocument(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_DOC_CLOSE_EVENT, ((event: CustomEvent<WirePinnedDocCloseDetail>) => {
  closePinnedWireDocument(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_DOC_MOVE_EVENT, ((event: CustomEvent<WirePinnedDocMoveDetail>) => {
  movePinnedWireDocument(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_WIRE_OPEN_EVENT, ((event: CustomEvent<WirePinnedWireOpenDetail>) => {
  openPinnedWireNode(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_WIRE_CLOSE_EVENT, ((event: CustomEvent<WirePinnedWireCloseDetail>) => {
  closePinnedWireNode(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_WIRE_CONTEXT_REQUEST_EVENT, ((event: CustomEvent<WirePinnedWireContextRequestDetail>) => {
  keepTransientPinnedWire(event.detail?.id)
  void loadPinnedWireNodeContext(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_WIRE_MOVE_EVENT, ((event: CustomEvent<WirePinnedWireMoveDetail>) => {
  keepTransientPinnedWire(event.detail?.id)
  movePinnedWireNode(event.detail)
}) as EventListener)

hostEl.addEventListener(WIRE_PINNED_WIRE_UPDATE_REQUEST_EVENT, ((event: CustomEvent<WirePinnedWireUpdateRequestDetail>) => {
  keepTransientPinnedWire(event.detail?.id)
  void updatePinnedWireNode(event.detail)
}) as EventListener)

// Live re-render as the user edits the triples (only in textarea modes).
let editTimer: ReturnType<typeof setTimeout> | null = null
editor.addEventListener('input', () => {
  if (sourceSelect.value === 'CELL_LIVE') return // live mode reflects the cell, not edits
  if (editTimer) clearTimeout(editTimer)
  editTimer = setTimeout(renderFromEditor, 250)
})

// ── Skin / theme state — the organism is the host that owns the active pair ───
// The applier (@shrubbery/tokens) stamps [data-skin]/[data-theme] on <html>; the
// chrome re-skins live via the cascade with no re-render needed. We mirror the
// current pair onto the top-bar's pressed-state props after each render so its
// toggle buttons stay in sync (those props are CONTROLLED, never store-read).
function appearanceStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'object' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

const initialAppearance = readAppearancePreferences(appearanceStorage())

/**
 * The Observatory arrives wearing its own skin.
 *
 * `skin-observatory.css` is a whole identity — deep-field ink surfaces, lit
 * bezels, an instrument glow — written for this dashboard, and until now
 * nothing ever selected it, so `?graph=observatory` rendered in whatever skin
 * the visitor last chose (Sophia by default). The dashboard is an instrument
 * panel; dressing it as the writing surface misrepresents what it is.
 *
 * `observatory` is a first-class `Skin` but deliberately NOT a
 * `VisualIdentitySkin` — the global chrome cycle is garden/emporium/98/glass,
 * and research/greenhouse sit outside it the same way. So this overrides the
 * APPLIED skin without touching `currentSkin`, which remains the picker's own
 * value: widening the skin set to force this would put Observatory in everyone's
 * skin picker as a side effect of a routing decision.
 *
 * Starting state only. Nothing is written to storage, and picking a skin here
 * still wins for the session.
 */
const OBSERVATORY_SKIN_GRAPH_ID = 'observatory'
const observatorySkinRequested = (() => {
  const params = new URL(window.location.href).searchParams
  return (params.get('graph') ?? params.get('graph_id')) === OBSERVATORY_SKIN_GRAPH_ID
})()
/** The skin actually stamped on <html> — `currentSkin` unless the route overrides it. */
const appliedSkin = (): Skin => (observatorySkinRequested ? 'observatory' : currentSkin)

let currentSkin: VisualIdentitySkin = initialAppearance.skin
let currentTheme: Theme = resolveThemePreference(initialAppearance.theme)

/** Reflect the current pair onto the live <mn-top-bar> toggle props (if present). */
function reflectChromeState(): void {
  // Every Sophia top bar on the page: the workspace's (or a route's) and the
  // mobile header's mirror of it.
  const bars = document.querySelectorAll<HTMLElement & { isDark?: boolean; activeSkin?: Skin }>('mn-top-bar')
  for (const bar of bars) {
    // A light-only skin (Mithras) renders light whatever the preference says.
    bar.isDark = effectiveTheme(appliedSkin(), currentTheme) === 'dark'
    bar.activeSkin = currentSkin
  }
}

/** Apply the current pair to <html> and reflect it onto the chrome. */
function applyCurrent(): void {
  const skin = appliedSkin()
  applySkinTheme({ skin, theme: currentTheme })
  applySkinTheme({ skin, theme: currentTheme, target: document.body })
  skinSelect.value = currentSkin
  themeSelect.value = currentTheme
  reflectChromeState()
}

skinSelect.addEventListener('change', () => {
  currentSkin = isVisualIdentitySkin(skinSelect.value) ? skinSelect.value : DEFAULT_SKIN
  persistAppearancePreferences(appearanceStorage(), { skin: currentSkin })
  applyCurrent()
})
themeSelect.addEventListener('change', () => {
  currentTheme = (themeSelect.value as Theme) || 'light'
  persistAppearancePreferences(appearanceStorage(), { theme: currentTheme })
  applyCurrent()
})

document.addEventListener(ORGANISM_APPEARANCE_CHANGE_EVENT, ((event: CustomEvent<OrganismAppearanceChangeDetail>) => {
  if (event.detail.skin) currentSkin = event.detail.skin
  if (event.detail.theme) currentTheme = event.detail.theme
  applyCurrent()
}) as EventListener)

// Chrome events bubble up here — the organism is the "shell". The theme/skin
// toggles in the chrome FLIP the real skin/theme (via the same applier the
// selects use); the rest are logged as shell-would-handle.
function toggleTheme(): void {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark'
  persistAppearancePreferences(appearanceStorage(), { theme: currentTheme })
  applyCurrent()
  ok(`chrome event: mn-theme-toggle → theme=${currentTheme} (applied via @shrubbery/tokens)`)
}
hostEl.addEventListener('mn-theme-toggle', toggleTheme)
swapAppLinksWithoutCrossfade()
function selectSkin(event: Event): void {
  const chosen = (event as CustomEvent<{ skin?: unknown }>).detail?.skin
  if (!isVisualIdentitySkin(chosen)) return
  currentSkin = chosen
  persistAppearancePreferences(appearanceStorage(), { skin: currentSkin })
  applyCurrent()
  ok(`chrome event: mn-skin-select → skin=${currentSkin} (applied via @shrubbery/tokens)`)
}
hostEl.addEventListener('mn-skin-select', selectSkin)
hostEl.addEventListener('mn-app-change', ((event: CustomEvent<{ app?: unknown }>) => {
  const app = event.detail?.app
  // The switcher is config-derived (Slice 10) — it emits whatever tab id the
  // ACTIVE config declared, not a closed 'garden'|'choreograph' pair, so the
  // shell no longer validates against that hardcoded union.
  if (typeof app !== 'string' || app.length === 0) return
  switchApp(app)
  ok(`chrome event: mn-app-change → app=${app}`)
}) as EventListener)
// Explicit Agent → configured conversation navigation; never sends or launches.
document.addEventListener('mn-grapevine-open', ((event: CustomEvent<unknown>) => {
  const context = currentShellContext()
  if (!acceptsGrapevineNavigation(context.contract, currentGraphId, event.detail)) return
  pendingGrapevineAgentNavigation = event.detail
  switchCurrentApp('grapevine')
  rerenderCurrentSource()
}) as EventListener)
document.documentElement.dataset.grapevineNavigation = 'v1'
hostEl.addEventListener('mn-left-mode-change', ((event: CustomEvent<{ mode?: unknown }>) => {
  const mode = event.detail?.mode
  if (!isLeftPanelMode(mode) || mode === currentLeftPanelMode) return
  if (mode === 'graph' && currentRightPanel === 'graph') {
    transitionRightPanel('none')
  }
  currentLeftPanelMode = mode
  rerenderCurrentSource()
  ok(`chrome event: mn-left-mode-change → leftPanelMode=${mode}`)
}) as EventListener)
hostEl.addEventListener('mn-panel-toggle', ((event: CustomEvent<{ panel?: unknown; openOnly?: boolean }>) => {
  const panel = event.detail?.panel
  if (!isPanelId(panel) || (event.detail.openOnly && currentRightPanel === panel)) return
  void shellCommandRegistry.exec(
    `panel.toggle.${panel}`,
    buildCommandContext({ origin: 'chrome event: mn-panel-toggle' }),
  )
}) as EventListener)
hostEl.addEventListener('mn-document-export', () => {
  if (!openDocId) return
  openDocumentExport(openDocId, graphEntry(openDocId)?.title ?? openDocId)
})
// The bottom-bar mirror badges' destination (build bundle review finding 4,
// 2026-07-31) — contested opens the contested centre route, parked opens
// the parked-work face. `mn-bottom-bar` stays controlled (props in, event
// out); this is the ONE place that decides what each kind means, the same
// division `mn-left-mode-change`/`mn-panel-toggle` above already establish.
hostEl.addEventListener('mn-source-badge-activate', ((event: CustomEvent<ChromeSourceBadgeActivateDetail>) => {
  const kind = event.detail?.kind
  if (kind === 'contested') {
    void shellServices.navigation.open({ target: { kind: 'place', place: 'contested', graphId: currentGraphId } })
    ok(`chrome event: mn-source-badge-activate → opened the contested route for ${currentGraphId}`)
  } else if (kind === 'parked') {
    void shellServices.navigation.open({ target: { kind: 'place', place: 'parked-work', graphId: currentGraphId } })
    ok(`chrome event: mn-source-badge-activate → opened the parked-work route for ${currentGraphId}`)
  }
}) as EventListener)
hostEl.addEventListener('mn-breadcrumb-menu-open', ((event: CustomEvent<{ x?: unknown; y?: unknown }>) => {
  const x = typeof event.detail?.x === 'number' ? event.detail.x : 240
  const y = typeof event.detail?.y === 'number' ? event.detail.y : 96
  showBreadcrumbDocumentMenu(x, y)
}) as EventListener)
hostEl.addEventListener('mn-open-shortcuts', () => {
  showShortcutsDialog()
})
function showHome(): void {
  retireRivals('home')
  currentSidebarSelectedId = null
  setInspectorSelection({
    kind: 'graph',
    graphId: currentGraphId,
    label: currentGraphId,
  })
  rerenderCurrentSource()
  ok(`home: ${currentGraphId}`)
}
hostEl.addEventListener('mn-navigate-home', () => {
  void shellServices.navigation.open({ target: { kind: 'place', place: 'home', graphId: currentGraphId } })
})
function settingsFocusReturn(event: Event): HTMLElement | null {
  return event.composedPath().find((candidate): candidate is HTMLElement => (
    candidate instanceof HTMLElement && candidate.isConnected
  )) ?? null
}

function canOpenSettingsInPlace(): boolean {
  const route = document.body.dataset.organismRoute
  return route === undefined || route === 'home'
}

/** Settings over the live workspace when this route can, else a full navigation. */
function openSettingsAt(target: URL, focusReturn: HTMLElement | null): void {
  if (canOpenSettingsInPlace() && settingsOverlayTransition.open(target, { focusReturn })) return
  window.location.assign(`${target.pathname}${target.search}${target.hash}`)
}

function navigateToSettings(
  section: string | null = null,
  focusReturn: HTMLElement | null = null,
  graphId: string | null = sourceSelect.value === 'CELL_LIVE' ? currentGraphId : null,
): void {
  shellAddress.settle()
  const target = settingsNavigationUrl(new URL(window.location.href), graphId, graphId === currentGraphId ? currentGraphOwner : null)
  if (section) target.hash = section
  openSettingsAt(target, focusReturn)
}

hostEl.addEventListener('mn-settings-toggle', (event) => {
  navigateToSettings(null, settingsFocusReturn(event))
})

// The chat's "Add credits" (the refusal banner, the balance line) takes the person to Settings, Billing
// on the amount that covers what the chat said it needed, through the same overlay the gear uses.
connectChatCredits({
  host: hostEl,
  currentUrl: () => new URL(window.location.href),
  graphId: () => (sourceSelect.value === 'CELL_LIVE' ? currentGraphId : null),
  open: (target, focusReturn) => {
    if (!canOpenSettingsInPlace()) return false
    return settingsOverlayTransition.open(target, { focusReturn })
  },
  assign: path => window.location.assign(path),
})

hostEl.addEventListener('mn-appearance-menu', (event) => {
  const point = (event as CustomEvent<{ x: number; y: number }>).detail
  showCustomCssMenu(point.x, point.y, () => {
    if (customCssController) void customCssController.open()
    else window.alert('Open a live workspace to edit Custom CSS.')
  })
})

function bootPublicShellRoute(): boolean {
  // Public reads go to the gateway when hosted (on garden.sophia-labs.com `/cell` is the app's own HTML).
  const options = {
    location: window.location,
    history: window.history,
    storage: window.sessionStorage,
    transport: { baseUrl: publicShellBaseUrl(deploymentConfig, SELF_HOST, window.location.origin) },
    clipboard: navigator.clipboard,
  }
  const view = mountPublicViewRoute(hostEl, options)
  if (view) {
    document.body.dataset.organismMode = 'public'
    ok('public view: resolving a public link')
    void view.ready.then(() => {
      if (view.element.status === 'ready') ok('public view: loaded')
    })
    return true
  }
  const mount = mountPublicShellRoute(hostEl, options)
  if (!mount) return false

  document.body.dataset.organismMode = 'public'
  ok(`public route: resolving /public/${mount.route.segment}`)
  void mount.ready.then(() => {
    if (mount.element.status === 'ready') {
      ok(`public route: loaded /public/${mount.route.segment}`)
    }
  })
  return true
}

function hostedAuthActions(auth: CognitoAuthSession): OrganismAuthActions {
  return {
    async signIn(detail) {
      await auth.signIn(detail.identity, detail.password)
    },
    async signUp(detail) {
      const result = await auth.signUp({
        username: detail.username,
        email: detail.email,
        name: detail.name,
        password: detail.password,
      })
      return {
        identity: detail.username,
        confirmed: result.confirmed,
        deliveryDestination: result.delivery.destination,
        deliveryMedium: result.delivery.deliveryMedium,
      }
    },
    async verifyEmail(detail) {
      await auth.confirmSignUp(detail.identity, detail.code)
    },
    async resendVerification(detail) {
      const delivery = await auth.resendVerification(detail.identity)
      return {
        deliveryDestination: delivery.destination,
        deliveryMedium: delivery.deliveryMedium,
      }
    },
  }
}

/** The cloud-4 sign-in page's two effects: ask for the mail, prove the code. */
function emailLoginFor(session: SessionAuth): NonNullable<MountOrganismAppRouteOptions['emailLogin']> {
  return {
    onRequest: email => session.requestLink(email),
    onCode: async (email, code) => { await session.verifyCode(email, code) },
  }
}

function signInLocation(returnTo: string): URL {
  const url = new URL('/signin', window.location.origin)
  if (returnTo && returnTo !== '/') url.searchParams.set('returnTo', returnTo)
  return url
}

function makeOpsHealthService(contract: OrganismCellContract): OrganismOpsHealthService {
  return {
    async load() {
      const response = await fetch(
        graphCellUrl(contract, currentGraphId, '/internal/ops/health'),
        { headers: cellRequestHeaders(contract), cache: 'no-store' },
      )
      if (!response.ok) throw new Error(`Ops health failed: HTTP ${response.status}`)
      const payload = await response.json() as unknown
      if (!payload || typeof payload !== 'object') throw new Error('Ops health returned an invalid snapshot')
      const data = 'data' in payload && payload.data && typeof payload.data === 'object'
        ? payload.data
        : payload
      return data
    },
  }
}

const GARDEN_HOME_RECENCY_KEY = 'shrubbery.garden-home.recency.v1'

function gardenHomeRecency(): Readonly<Record<string, number>> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(GARDEN_HOME_RECENCY_KEY) ?? '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const recency: Record<string, number> = {}
    for (const [graphId, value] of Object.entries(parsed)) {
      if (graphId && typeof value === 'number' && Number.isFinite(value)) recency[graphId] = value
    }
    return recency
  } catch {
    return {}
  }
}

function markGardenGraphOpened(graphId: string): void {
  const id = graphId.trim()
  if (!id) return
  try {
    const recency = { ...gardenHomeRecency(), [id]: Date.now() }
    window.localStorage.setItem(GARDEN_HOME_RECENCY_KEY, JSON.stringify(recency))
  } catch { /* Recency is a convenience; catalog access must not depend on storage. */ }
}

function gardenHomeDisplayName(identity: string, userId: string): string {
  const source = identity.trim() || userId.trim()
  if (!source || source === 'local-organism') return msg('Local Garden')
  const local = source.includes('@') ? source.split('@')[0]! : source
  const words = local.replace(/[._-]+/g, ' ').trim()
  if (!words) return source
  return words.replace(/\b\p{L}/gu, letter => letter.toLocaleUpperCase())
}

function gardenHomeAccount(contract: OrganismCellContract): MnGardenHomeAccount {
  const snapshot = hostedAuthSession?.snapshot()
  const userId = snapshot?.userId.trim() || contract.auth.userId().trim() || 'local-organism'
  const identity = snapshot?.identity.trim() || ''
  return {
    userId,
    displayName: gardenHomeDisplayName(identity, userId),
    ...(identity.includes('@') ? { email: identity } : {}),
  }
}

function hostedGardenHomeWorkspaces(
  graphs: readonly HostedWorkspaceInfo[],
  recency: Readonly<Record<string, number>>,
): readonly GardenHomeWorkspaceSummary[] {
  // A Viewer graph opens read-only (viewer-mode); Home lists it under Shared with me, with who shared it.
  // Each card is keyed by owner and id: the account's own `onboarding` and one shared with it are two cards.
  return graphs.map(graph => {
    const key = hostedGraphKey(graph)
    return {
      graphId: graph.graphId,
      ...(key !== graph.graphId ? { key } : {}),
      title: graph.title,
      role: graph.role,
      cellState: graph.cellState,
      deviceCopyEligible: !!graph.owner && !!graph.generation && !graph.localCreation,
      ...(graph.ownerName ? { ownerName: graph.ownerName } : {}),
      ...(graph.localCreation ? { localCreation: graph.localCreation } : {}),
      lastOpenedAt: recency[key] ?? null,
    }
  })
}

function localGardenHomeWorkspaces(
  catalog: unknown,
  recency: Readonly<Record<string, number>>,
): readonly GardenHomeWorkspaceSummary[] {
  const envelope = catalog && typeof catalog === 'object' && !Array.isArray(catalog)
    ? catalog as Record<string, unknown>
    : null
  const rows = Array.isArray(envelope?.graphs)
    ? envelope.graphs
    : Array.isArray(catalog)
      ? catalog
      : null
  if (!rows) throw new Error('Local Garden returned an invalid graph catalog.')

  return rows.map((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`Local Garden graph ${index + 1} is not a catalog record.`)
    }
    const row = value as Record<string, unknown>
    const graphId = typeof row.graphId === 'string' ? row.graphId.trim() : ''
    if (!graphId) throw new Error(`Local Garden graph ${index + 1} has no graph id.`)
    const title = typeof row.title === 'string' && row.title.trim() ? row.title.trim() : graphId
    const role = row.role === 'viewer' || row.role === 'editor' || row.role === 'owner'
      ? row.role
      : 'owner'
    return {
      graphId,
      title,
      role,
      cellState: 'running',
      lastOpenedAt: recency[graphId] ?? null,
    }
  })
}

function localGraphId(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42) || 'garden'
  return `${slug}-${randomUUID().replace(/-/g, '').slice(0, 8)}`
}

function lifecycleUuid(): string {
  return randomUUID()
}

/** Open a graph by owner and id (owner null: the account's own). A page load: one page holds one owner's graph. */
function navigateToGardenGraph(graphId: string, access = false, owner: string | null = null): void {
  markGardenGraphOpened(graphKeyFor(graphId, owner))
  const params: Record<string, string> = {}
  if (new URL(window.location.href).searchParams.get('source') === 'cell') params.source = 'cell'
  if (access) params.access = '1'
  window.location.assign(gardenGraphHref({ graphId, owner }, params))
}

/** The create intent behind a Home card for a workspace saved here (the catalog row keeps its operation id). */
function hostedCreationOperation(workspace: { readonly graphId: string; readonly key?: string }): string | null {
  if (workspace.key) return null
  const row = hostedGraphs.find(graph => graph.graphId === workspace.graphId && graph.localCreation)
  return row?.localCreation?.operationId ?? null
}

/** A Home or picker summary back to its graph: the summary's key names the owner when it is not the account. */
function workspaceRef(workspace: { readonly graphId: string; readonly key?: string }): GraphRef {
  const ref = workspace.key ? parseLocalGraphKey(workspace.key) : { owner: null, graphId: workspace.graphId }
  return { owner: graphRefOwner(ref.owner, hostedSelf()), graphId: ref.graphId || workspace.graphId }
}

async function startHostedGardenTour(): Promise<void> {
  const contract = hostedGatewayContract
  if (deploymentConfig.mode !== 'hosted' || !contract) throw new Error('The hosted Garden tour is unavailable in this session.')
  await contract.auth.whenReady?.()
  const subject = contract.auth.userId()
  const token = signInKey(contract.auth)
  const isCurrent = (): boolean => Boolean(subject && token)
    && subject === contract.auth.userId() && token === signInKey(contract.auth)
    && hostedGatewayContract === contract
  const ensureCurrent = (): void => {
    if (!isCurrent()) throw new Error('The account or session changed. Return to Garden Home before starting a tour; any already saved workspace is retained.')
  }
  ensureCurrent()
  // The tutorial text and seeder are fetched only for an explicit tour request.
  const { GARDEN_ONBOARDING_EDITION, GARDEN_ONBOARDING_TITLE, seedGardenOnboarding } = await import('./cell/garden-onboarding.js')
  const confirmed = await confirmAction({
    get title() { return msg('Start the Garden tour') },
    message: `Create a separate, editable tour workspace (edition ${GARDEN_ONBOARDING_EDITION})? This uses one workspace slot. Your existing graphs and pages will not be changed.`,
    get confirmText() { return msg('Create tour') },
  })
  if (!confirmed) return
  ensureCurrent()
  const graphId = localGraphId(GARDEN_ONBOARDING_TITLE)
  const graphIncarnation = lifecycleUuid()
  const intent = await prepareHostedWorkspace(contract.sourceMirror, {
    graphId, graphIncarnation, operationId: `graph:create:${graphIncarnation}`, title: GARDEN_ONBOARDING_TITLE,
  })
  ensureCurrent()
  const workspace = await confirmHostedWorkspaceCreation(intent, () => refreshHostedGraphs(false))
  ensureCurrent()
  const report = await seedGardenOnboarding({
    mcp: contract.rawMcp, workspace,
    expectedOwner: subject.startsWith('user:') ? subject : `user:${subject}`,
    isCurrent,
  })
  ensureCurrent()
  if (report.status === 'created' && !report.contentVerified) {
    throw new Error(`The tour in ${graphId} has not been verified. Its pages are retained; no retry or deletion was performed.`)
  }
  // A verified content return is sufficient to open the project. No cloud
  // publication or off-host durability promise is inferred from navigation.
  navigateToGardenGraph(report.graphId)
}

function createGardenHomeService(contract: OrganismCellContract): OrganismGardenHomeService {
  return {
    ...(deploymentConfig.mode === 'hosted' && hostedGatewayContract ? { startOnboarding: startHostedGardenTour } : {}),
    async load(): Promise<OrganismGardenHomeSnapshot> {
      const subject = contract.auth.userId()
      const token = signInKey(contract.auth)
      const gateway = hostedGatewayContract
      const ensureCurrent = (): void => {
        if (deploymentConfig.mode === 'hosted' && (gateway !== hostedGatewayContract
          || subject !== contract.auth.userId() || token !== signInKey(contract.auth) || !contract.auth.isAuthenticated())) {
          throw new Error('The account or session changed while loading Workspaces.')
        }
      }
      ensureCurrent()
      const recency = gardenHomeRecency()
      let workspaces: readonly GardenHomeWorkspaceSummary[]
      if (deploymentConfig.mode === 'hosted' && hostedGatewayContract) {
        try {
          workspaces = hostedGardenHomeWorkspaces(await refreshHostedGraphs(false), recency)
        } catch {
          ensureCurrent()
          workspaces = localGardenHomeWorkspaces(await contract.rest.graphs(), recency)
        }
        ensureCurrent()
        const lifecycle = await hostedGatewayContract.sourceMirror.openGraphLifecycle()
        ensureCurrent()
        const hidden = new Set(
          lifecycle.records()
            .filter(intent => intent.kind === 'delete' && intent.status !== 'conflict')
            .map(intent => intent.graphId),
        )
        // Deletes are the account's own: they hide only its own graph of that id.
        const merged = workspaces.filter(workspace => workspace.key || !hidden.has(workspace.graphId))
        workspaces = merged
        hostedGatewayContract.sourceMirror.backgroundFlushGraphLifecycle()
        for (const workspace of workspaces) {
          if (!workspace.disabled && !workspace.localCreation && workspace.role !== 'viewer') {
            // Each through its owner's contract: another owner's copy is filed under its own keys.
            const ref = workspaceRef(workspace)
            void hostedContractForOwner(ref.owner)?.sourceMirror.resumePending(ref.graphId)
          }
        }
      } else {
        workspaces = localGardenHomeWorkspaces(await contract.rest.graphs(), recency)
      }
      ensureCurrent()
      return {
        account: gardenHomeAccount(contract),
        workspaces,
      }
    },
    ...(deploymentConfig.mode === 'hosted' ? { readerHref: '/try/' } : {}),
    exploreHref(workspace) {
      const { graphId, owner } = workspaceRef(workspace)
      const params = new URLSearchParams({ graph: graphId })
      if (owner) params.set('owner', owner)
      if (new URL(window.location.href).searchParams.get('source') === 'cell') params.set('source', 'cell')
      return '/explorer?' + params
    },
    openGraph(workspace) {
      const ref = workspaceRef(workspace)
      navigateToGardenGraph(ref.graphId, false, ref.owner)
    },
    manageAccess(workspace) {
      const ref = workspaceRef(workspace)
      navigateToGardenGraph(ref.graphId, true, ref.owner)
    },
    ...(deploymentConfig.mode === 'hosted' && hostedGatewayContract ? {
      async deviceCopy(workspace: GardenHomeWorkspaceSummary) {
        const ref = workspaceRef(workspace)
        const subject = hostedSelf()
        const session = signInKey(contract.auth)
        const match = () => hostedGraphs.find(graph => hostedGraphKey(graph) === (workspace.key || workspace.graphId))
        const row = match()
        const scoped = hostedContractForOwner(ref.owner)
        if (!row || !subject || !session || !scoped || !row.owner || !row.generation || row.localCreation) return
        const { showDeviceCopy } = await import('./cell/device-copy.js')
        showDeviceCopy({
          graphId: ref.graphId, name: workspace.title || workspace.graphId, auth: contract.auth,
          mirror: scoped.sourceMirror,
          scope: { account: subject, owner: row.owner, graphId: ref.graphId, generation: row.generation },
          documentHref: id => gardenGraphHref(ref, { doc: id }),
          current: () => {
            if (hostedSelf() !== subject || !contract.auth.isAuthenticated() || signInKey(contract.auth) !== session) return false
            const selected = match()
            return !!selected && !selected.localCreation && selected.owner === row.owner &&
              selected.graphId === ref.graphId && selected.generation === row.generation &&
              (selected.role === 'editor' || selected.role === 'owner')
          },
        })
      },
      // A workspace saved here that the cloud refused (e.g. at the workspace limit) or has not confirmed.
      async retryCreate(workspace: GardenHomeWorkspaceSummary) {
        const own = hostedGatewayContract
        const operationId = hostedCreationOperation(workspace)
        if (!own || !operationId) return
        const lifecycle = await own.sourceMirror.openGraphLifecycle()
        await lifecycle.retry(operationId)
        await lifecycle.flush()
      },
      async discardCreate(workspace: GardenHomeWorkspaceSummary) {
        const own = hostedGatewayContract
        const operationId = hostedCreationOperation(workspace)
        if (!own || !operationId) return
        const name = workspace.title || workspace.graphId
        const confirmed = await confirmAction({
          get title() { return msg('workspace.discardTitle') },
          get message() { return msg('workspace.discardMessage', { name }) },
          get confirmText() { return msg('workspace.discard') },
          variant: 'danger',
        })
        if (!confirmed) return
        await own.sourceMirror.discardLocalCreation(operationId)
        homeActivityStore.removeGraph(workspace.graphId)
      },
    } : {}),
    async create() {
      const title = await promptForText({
        get title() { return msg('New graph') },
        get message() { return msg('Name the new graph.') },
        get placeholder() { return msg('Graph name') },
        get confirmText() { return msg('Create') },
      })
      if (!title) return
      const graphId = localGraphId(title)
      if (deploymentConfig.mode === 'hosted' && hostedGatewayContract) {
        const graphIncarnation = lifecycleUuid()
        const operationId = `graph:create:${graphIncarnation}`
        const intent = await prepareHostedWorkspace(hostedGatewayContract.sourceMirror, {
          graphId,
          graphIncarnation,
          operationId,
          title,
        })
        const confirmed = await confirmHostedWorkspaceCreation(intent, () => refreshHostedGraphs(false))
        hostedGatewayContract.sourceMirror.backgroundFlushGraphLifecycle()
        navigateToGardenGraph(confirmed.graphId)
        return
      }
      if (deploymentConfig.mode !== 'hosted' || !hostedGatewayContract) {
        await contract.mcp.toolsCall('create_graph', { graph_id: graphId, title })
      }
      navigateToGardenGraph(graphId)
    },
    openAccount() {
      navigateToSettings('account', null, null)
    },
  }
}

type OrganismRouteLocation = Pick<Location, 'href' | 'pathname' | 'search' | 'hash'> | URL

/** Attribute a new document to the active directory entry, including its
 * owner. A shared graph can have the same slug as one of the reader's own. */
function extensionNotebookWorkspace(contract: OrganismCellContract): NotebookWorkspace | undefined {
  const graphId = currentGraphId
  const hosted = deploymentConfig.mode === 'hosted'
  if (!graphId || !hosted) return undefined
  const graph = currentHostedGraph()
  const writable = (item?: HostedWorkspaceInfo) => item && !item.localCreation && (item.role === 'owner' || item.role === 'editor')
  const account = hostedSelf()
  const session = signInKey(contract.auth)
  if (!graph || graph.localCreation || !account || !session || !graph.owner) return undefined
  const owner = graph.owner
  const generation = graph.generation
  const rdf = deploymentConfig.mode === 'hosted' && deploymentConfig.session && generation != null
    ? {
        owner,
        generation,
        gateway: deploymentConfig.gatewayBaseUrl,
        isCurrent: () => {
          const current = currentHostedGraph()
          return deploymentContract === contract && currentGraphId === graphId && hostedSelf() === account
            && signInKey(contract.auth) === session && current?.owner === owner && current.generation === generation
            && !current.localCreation
        },
      }
    : undefined
  return {
    graphId,
    ...(rdf ? { rdf } : {}),
    ...(rdf && writable(graph) ? {
      keepSelection: async (data: string, count: number) => {
        const { selectionStore } = await import('./cell/saved-selection.js')
        const current = () => rdf.isCurrent() && contract.auth.isAuthenticated() && Boolean(writable(currentHostedGraph()))
        return selectionStore({ account, owner, graphId, generation: rdf.generation }, current).keep(data, count)
      },
    } : {}),
    writable: Boolean(writable(graph)),
    label: [graph.title || graphId, graphId === graph.title ? '' : graphId, graph.role === 'owner' ? 'your workspace' : 'shared by ' + owner].filter(Boolean).join(' · '),
    documentHref: id => gardenGraphHref({ graphId, owner }, { doc: id }),
    isCurrent: () => {
      const current = currentHostedGraph()
      return deploymentContract === contract && currentGraphId === graphId && hostedSelf() === account
        && signInKey(contract.auth) === session && current?.owner === owner && Boolean(writable(current))
    },
  }
}

/**
 * The services of an extension's page. Nothing of the desk is drawn there, so a document (and a face beside it) is
 * opened by going to the desk at that document's address.
 */
const extensionPageShell: ShellServices = {
  context: shellServices.context,
  commands: shellServices.commands,
  navigation: createShellNavigation({
    document({ target: { graphId, documentId }, view }) {
      if (view && !shellExtensionFace(view.faceId)) return navigationRefused('unsupported')
      const desk = appsHere({ graphId, current: null }).find(app => app.id === 'garden')?.href
      if (!desk || !documentId.trim()) return navigationRefused('invalid')
      if (view) keepBeside(tabStorage(), { graph: graphKeyFor(graphId), documentId, faceId: view.faceId, ...(view.params ? { params: view.params } : {}) })
      const address = new URL(desk, window.location.href)
      address.searchParams.set('doc', documentId)
      swapWithoutCrossfade()
      window.location.assign(address)
      return navigationOpened()
    },
  }),
}

function organismAppRouteOptions(
  location: OrganismRouteLocation,
  onClose?: (route: OrganismAppRoute) => void,
): MountOrganismAppRouteOptions {
  const detectedRoute = detectOrganismAppRoute(location)
  const contract = deploymentContract ?? (
    detectedRoute?.kind === 'home' || detectedRoute?.kind === 'choreograph' || detectedRoute?.kind === 'extension'
      ? createLocalGardendContract()
      : null
  )
  const overDesk = onClose !== undefined && detectedRoute !== null && store !== null && sourceSelect.value === 'CELL_LIVE'
  // Home is itself a route, but its real local contract must remain available
  // when Account Settings opens over it without rebooting the document.
  if (!deploymentContract && detectedRoute?.kind === 'home' && contract) deploymentContract = contract
  return shellFeatureHost.routeOptions(currentShellContext(location), {
    location,
    history: window.history,
    replaceUrl: url => window.history.replaceState(window.history.state, '', url),
    clipboard: navigator.clipboard,
    onChatSurfaceAction: handleChatSurfaceAction,
    // Over the live desk (Settings) an app the desk draws is switched to in place; any other page links to it.
    apps: (graphId, current) => routeApps(graphId, current, overDesk),
    ...(overDesk ? {
      onAppChange: (app: string) => { onClose?.(detectedRoute!); switchApp(app) },
      onHome: () => { onClose?.(detectedRoute!); void shellServices.navigation.open({ target: { kind: 'place', place: 'home', graphId: currentGraphId } }) },
    } : { onHome: () => { swapWithoutCrossfade(); window.location.assign(appsHere({ graphId: currentGraphId, current: null }).find(app => app.id === 'garden')!.href) } }),
    ...(contract ? {
      chatService: () => buildShellChatService(contract),
      opsHealthService: makeOpsHealthService(contract),
      choreographContract: contract,
      choreographGraphId: currentGraphId,
      extensionContract: contract,
      extensionGraphId: currentGraphId,
      extensionShell: extensionPageShell,
      ...(detectedRoute?.kind === 'extension' ? { notebookWorkspace: extensionNotebookWorkspace(contract) } : {}),
      gardenHomeService: createGardenHomeService(contract),
    } : {}),
    ...(hostedAuthSession ? {
      gardenAppHref: hostedSignUpLocation(location).href,
      ...(hostedAuthSession instanceof SessionAuth
        ? { emailLogin: emailLoginFor(hostedAuthSession) }
        : { authActions: hostedAuthActions(hostedAuthSession) }),
      onAuthSuccess: () => {
        window.location.replace(safeAuthReturnUrl(location))
      },
    } : {}),
    lifetime: {
      state: lifetimeBannerStateFor(),
      onAdopt: handleLifetimeAdopt,
      onViewParked: handleLifetimeViewParked,
    },
    reapply: currentReapplyOptions(),
    onClose: onClose ?? ((route) => window.location.assign(
      route.kind === 'settings'
        ? settingsReturnPath(location instanceof URL ? location : new URL(location.href))
        : '/',
    )),
  })
}

function bootOrganismAppRoute(location: OrganismRouteLocation = window.location): boolean {
  const routeOptions = organismAppRouteOptions(location)
  const mount = mountOrganismAppRoute(hostEl, routeOptions)
  if (!mount) return false

  // Lit preserves unmanaged siblings in its render container. Route boots
  // return before the workspace path's equivalent cleanup, so retire the
  // static placeholder here or it remains a real flex sibling above /chat.
  // (And any error panel from a failed cell load, for the same reason.)
  hostEl.querySelector(':scope > .boot-placeholder')?.remove()
  clearCellErrorPanel(hostEl)

  document.body.toggleAttribute(
    ORGANISM_ROUTE_VIEWPORT_FRAME_ATTRIBUTE,
    mount.route.kind === 'chat' || mount.route.kind === 'chat-debug',
  )
  visualViewportFrameController.refresh()

  document.body.dataset.organismMode = 'route'
  document.body.dataset.organismRoute = mount.route.kind
  const { route } = mount
  const routeApp = route.kind === 'extension' ? route.id : route.kind === 'choreograph' ? 'choreograph' : null
  if (routeApp) {
    const graphId = (route.kind === 'extension' || route.kind === 'choreograph' ? route.graphId : '') || currentGraphId
    document.title = shellTitle({
      app: shellExtensionRoute(routeApp)?.label ?? sophiaApp(routeApp).label,
      workspace: graphId === currentGraphId ? workspaceTitle() : graphId,
    })
    if (deploymentContract && graphId) void listDeclaredApps(deploymentContract, graphId, routeApp)
  } else if (route.kind === 'settings') {
    document.title = shellTitle({ app: msg('Settings') })
    const graphId = settingsCellGraph(new URL(window.location.href))
    if (deploymentContract && graphId) void listDeclaredApps(deploymentContract, graphId, null)
  }
  // A route frame's top bar shows the live theme / visual style too.
  reflectChromeState()
  ok(`route: loading ${mount.route.kind}`)
  void mount.ready.then(() => {
    reflectChromeState()
    ok(`route: loaded ${mount.route.kind}`)
  })
  return true
}

async function prepareHostedDeployment(config: HostedDeploymentConfig): Promise<void> {
  const auth: CognitoAuthSession | SessionAuth = config.session
    ? createSessionAuth({ base: config.session.base, apiBase: config.gatewayBaseUrl })
    : createCognitoAuthSession({
      config: config.cognito!,
      ...(config.devServiceProxySubject
        ? { storage: createDevServiceProxyAuthStorage(config.devServiceProxySubject) }
        : {}),
    })
  await auth.whenReady()
  // The cloud-4 session: hidden or idle pages hold no socket and run no poll (edge.md B1, B2).
  if (config.session) {
    pageActivity.enable()
    // every poll that reaches a graph asks this gate: visible, active, and not faster than its floor (runaway-hazards.md R1)
    installPollGate(hostedPollGate(pageActivity))
    const pollLabel = cellPoll.closest('label')
    if (pollLabel) pollLabel.replaceChildren(cellPoll, document.createTextNode(` live config \u00b7 ${liveConfigPollMs() / 1000}s`))
  }
  const contract = createHostedGatewayContract({
    gatewayBaseUrl: config.gatewayBaseUrl,
    auth,
    ...hostedSessionContractOptions(),
  })
  hostedAuthSession = auth
  hostedEvidenceService = createHostedEvidenceService({
    gatewayBaseUrl: config.gatewayBaseUrl,
    // The page's graph routes through its owner's contract (another account's graph may share an id with ours).
    graphBaseUrl: graphId => (hostedContractForOwner(currentGraphOwner) ?? contract).gateway.graphBaseUrl(graphId),
    token: () => auth.token(),
  })
  hostedGatewayContract = contract
  deploymentContract = contract
  const capabilities = hostedCapabilitiesOf(contract)
  capabilities?.subscribe(() => { if (hostedGatewayContract === contract && store) rerenderCurrentSource() })
  void capabilities?.refresh()
  for (const scoped of hostedOwnerContracts.values()) scoped.crdt.destroyAll()
  hostedOwnerContracts.clear()
  stopHostedAuthRefresh?.()
  stopHostedAuthRefresh = auth.startAutoRefresh({
    onError: error => report({ what: "Couldn't renew your sign-in. Trying again.", work: 'not-known', next: "If this stays, copy any unsaved text and sign in again.", error: error, log: `${config.session ? 'Session' : 'Cognito'} token refresh failed; retrying` }),
  })
}

function storedHostedGraphId(): string {
  try { return window.sessionStorage.getItem('shrubbery.organism.active-graph')?.trim() ?? '' } catch { return '' }
}

/**
 * The room's FOCUS (el Despacho W1): the bead under the cursor, carried in the
 * address as `?focus=<absolute IRI>` beside `?graph`. Read fresh on every
 * render pass (a focus link is an ordinary hyperlink that replaces the
 * param). Anything that is not an embeddable absolute IRI is treated as no
 * focus — the fragment then paints its honest "no focus" state rather than
 * splicing unsafe text into a query.
 */
function currentFocus(): string | null {
  try {
    const raw = new URL(window.location.href).searchParams.get('focus')?.trim() ?? ''
    return raw && isEmbeddableFocusIri(raw) ? raw : null
  } catch {
    return null
  }
}

/**
 * Remember the open graph: its local key (the bare id for the account's own, so earlier sessions' selections
 * still match) and its address, `?graph=<id>` or `/g/<id>`, with `owner=user:<sub>` for another account's graph.
 */
function persistHostedGraphSelection(graphId: string, owner: string | null = currentGraphOwner): void {
  const key = graphKeyFor(graphId, owner)
  markGardenGraphOpened(key)
  try { window.sessionStorage.setItem('shrubbery.organism.active-graph', key) } catch { /* best effort */ }
  try {
    const url = new URL(window.location.href)
    const graphLocation = gardenGraphLocation(url)
    if (graphLocation) {
      url.pathname = gardenGraphPath(graphId)
      url.searchParams.delete('graph')
    } else {
      url.searchParams.set('graph', graphId)
    }
    url.searchParams.delete('graph_id')
    if (owner) url.searchParams.set('owner', owner)
    else url.searchParams.delete('owner')
    window.history.replaceState(window.history.state, '', url)
  } catch { /* the live selection remains authoritative */ }
}

/**
 * `SourceMirrorRuntime.rest.graphs()`'s offline fallback rides `Promise<unknown>`
 * (`RestClient.graphs()`'s own contract, `@shrubbery/nucleus`), so its
 * `lifetime` field arrives untyped here too — narrowed the same defensive
 * way `knownCandidateOperationIdsFor` and `contestFromWire` already narrow
 * this codebase's other untyped wire boundaries (master §3 Slice 7).
 */
function lifetimeFromOfflineGraphRow(row: Record<string, unknown>): MnWorkspaceLifetimeState | null {
  const lifetime = row.lifetime
  if (!lifetime || typeof lifetime !== 'object' || Array.isArray(lifetime)) return null
  const candidate = lifetime as Record<string, unknown>
  if (candidate.kind !== 'moved-on') return null
  return {
    kind: 'moved-on',
    previousIncarnation: typeof candidate.previousIncarnation === 'string' ? candidate.previousIncarnation : '',
    parkedDocuments: typeof candidate.parkedDocuments === 'number' ? candidate.parkedDocuments : 0,
    parkedOperations: typeof candidate.parkedOperations === 'number' ? candidate.parkedOperations : 0,
  }
}

async function refreshHostedGraphs(rerender = true): Promise<readonly HostedWorkspaceInfo[]> {
  if (!hostedGatewayContract) throw new Error('Hosted gateway contract is unavailable')
  const contract = hostedGatewayContract
  const subject = contract.auth.userId()
  const token = signInKey(contract.auth)
  const readId = ++hostedDirectoryReadId
  const isCurrent = (): boolean => contract === hostedGatewayContract && contract.auth.isAuthenticated()
    && subject === contract.auth.userId() && token === signInKey(contract.auth) && readId === hostedDirectoryReadId
  const ensureCurrent = (): void => {
    if (readId !== hostedDirectoryReadId) throw new Error('Workspace directory refresh was superseded by a newer request.')
    if (!isCurrent()) throw new Error('The account or session changed while loading Workspaces.')
  }
  ensureCurrent()
  hostedGraphsStatus = 'loading'
  hostedGraphsError = ''
  if (rerender && store) rerenderCurrentSource()
  try {
    const catalog = await readCapturedHostedDirectory({
      gatewayBaseUrl: deploymentConfig.mode === 'hosted' ? deploymentConfig.gatewayBaseUrl : '',
      auth: contract.auth, isCurrent,
    })
    ensureCurrent()
    const lifecycle = await contract.sourceMirror.openGraphLifecycle()
    ensureCurrent()
    contract.gateway.adoptGraphDirectory(catalog)
    for (const scoped of hostedOwnerContracts.values()) scoped.gateway.adoptGraphDirectory(catalog)
    hostedGraphs = mergeHostedWorkspaceCreations(catalog, lifecycle.records())
    hostedGraphsStatus = 'ready'
    if (rerender && store) rerenderCurrentSource()
    return hostedGraphs
  } catch (error) {
    ensureCurrent()
    const offline = await contract.sourceMirror.rest.graphs()
    ensureCurrent()
    const lifecycle = await contract.sourceMirror.openGraphLifecycle()
    ensureCurrent()
    const retainedCreations = new Map(mergeHostedWorkspaceCreations([], lifecycle.records())
      .map(graph => [graph.graphId, graph]))
    // The offline rows are the account's own mirrors, so each looks up its own graph's row (key = bare id).
    const previousCatalog = new Map(hostedGraphs.map(graph => [hostedGraphKey(graph), graph]))
    const rows = Array.isArray(offline)
      ? offline
      : offline && typeof offline === 'object' && Array.isArray((offline as { graphs?: unknown }).graphs)
        ? (offline as { graphs: unknown[] }).graphs
        : []
    hostedGraphs = rows.flatMap((value): HostedWorkspaceInfo[] => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return []
      const row = value as Record<string, unknown>
      const graphId = typeof row.graphId === 'string'
        ? row.graphId
        : typeof row.graph_id === 'string'
          ? row.graph_id
          : ''
      if (!graphId) return []
      const previous = previousCatalog.get(graphId)
      const localCreation = previous?.owner ? undefined : retainedCreations.get(graphId)?.localCreation
      return [{
        graphId,
        title: typeof row.title === 'string' ? row.title : graphId,
        role: previous?.role ?? 'owner',
        cellState: 'stopped',
        ...(previous?.owner ? { owner: previous.owner, generation: previous.generation } : {}),
        ...(localCreation ? { localCreation } : {}),
        lifetime: lifetimeFromOfflineGraphRow(row),
      }]
    })
    if (hostedGraphs.length === 0) {
      hostedGraphsStatus = 'error'
      hostedGraphsError = error instanceof Error ? error.message : String(error)
      if (rerender && store) rerenderCurrentSource()
      throw error
    }
    hostedGraphsStatus = 'ready'
    hostedGraphsError = 'Showing the complete offline source mirror while the gateway is unreachable.'
    if (rerender && store) rerenderCurrentSource()
    return hostedGraphs
  }
}

/** One completion refresh; Home owns its existing load intent, never a redirect. */
function refreshAfterHostedStarter(startup: HostedStarterStartup, runId: number): void {
  void startup.initial.then(preference => {
    // A fast preferred starter is already confirmed by the selection reader.
    if (preference) return
    void startup.done.then(result => {
      if (runId !== hostedStarterRunId || !startup.isCurrent() || !('workspace' in result)) return
      const home = hostEl.querySelector('mn-garden-home')
      if (home) home.dispatchEvent(new CustomEvent('mn-garden-home-refresh'))
      else void refreshHostedGraphs().catch(() => { /* existing workspace status exposes refresh failure */ })
    })
  })
}

async function selectHostedEntry(preference?: StarterStartupPreference | null): Promise<HostedEntry> {
  // A starter result is only a preference. Re-read the authoritative directory
  // and require its exact owner/generation before using that preference.
  const graphs = await refreshHostedGraphs(false)
  if (preference && !preference.isCurrent()) {
    throw new Error('The account or destination changed before starter selection. Open your workspaces to continue.')
  }
  // The stored selection is a graph key (owner and id); the starter check only asks whether it is still listed.
  const storedGraphId = storedHostedGraphId()
  const storedListed = graphs.some(graph => hostedGraphKey(graph) === storedGraphId)
  const preferredGraphId = confirmedStarterPreference(
    preference, graphs, storedListed ? parseLocalGraphKey(storedGraphId).graphId : '',
  )
  const entry = await resolveHostedEntry({
    location: window.location,
    storedGraphId: preferredGraphId ?? storedGraphId,
    self: hostedSelf(),
    loadGraphs: async () => graphs,
  })
  if (preferredGraphId && !preference?.isCurrent()) {
    throw new Error('The account or destination changed before starter selection. Open your workspaces to continue.')
  }
  if (entry.kind === 'home') return entry
  const { graphId } = entry
  // Another owner's graph: this page's graph contract is that owner's, for its whole lifetime.
  currentGraphOwner = entry.owner ?? null
  if (currentGraphOwner) deploymentContract = hostedContractForOwner(currentGraphOwner)
  cellGraphId.value = graphId
  currentGraphId = graphId
  persistHostedGraphSelection(graphId)
  return entry
}

async function switchHostedWorkspace(ref: GraphRef): Promise<void> {
  if (!hostedGatewayContract || deploymentConfig.mode !== 'hosted') return
  const { graphId } = ref
  const owner = graphRefOwner(ref.owner, hostedSelf())
  const key = localGraphKey({ owner, graphId }, hostedSelf())
  const graph = hostedGraphs.find(item => hostedGraphKey(item) === key)
  if (!graph) {
    hostedGraphsError = `Workspace "${graphId}" is no longer available.`
    hostedGraphsStatus = 'error'
    rerenderCurrentSource()
    return
  }
  if (key === currentGraphKey() && store) return
  if (owner !== currentGraphOwner) {
    // Another owner's graph, or back to the account's own from one: a page of its own. One page never holds
    // two owners' graphs, so nothing on screen for one can be taken for the other's (their ids may be equal).
    hostedWorkspaceBusyId = key
    rerenderCurrentSource()
    navigateToGardenGraph(graphId, false, owner)
    return
  }

  hostedWorkspaceBusyId = key
  hostedGraphsError = ''
  rerenderCurrentSource()
  try {
    sourceSelect.value = 'CELL_LIVE'
    cellGraphId.value = graphId
    persistHostedGraphSelection(graphId)
    // In ordinary operation the hosted workspace picker is only reachable
    // once boot has already entered cell mode, so store is non-null here —
    // but the chrome that renders it is not itself gated on sourceSelect, so
    // defensively treat a null store (not currently in an active session) as
    // a genuine entry, same rule as every other callsite above.
    if (!store) cellControls.hidden = false
    startCellMode()
  } finally {
    hostedWorkspaceBusyId = ''
    if (store) rerenderCurrentSource()
  }
}

async function createHostedWorkspace(): Promise<void> {
  if (!hostedGatewayContract) return
  const title = await promptForText({
    get title() { return msg('New Workspace') },
    get message() { return msg('Name the new workspace.') },
    get placeholder() { return msg('Workspace name') },
    get confirmText() { return msg('Create') },
  })
  if (!title) return
  hostedWorkspaceBusyId = '__create__'
  if (store) rerenderCurrentSource()
  try {
    const graphId = localGraphId(title)
    const graphIncarnation = lifecycleUuid()
    const operationId = `graph:create:${graphIncarnation}`
    const intent = await prepareHostedWorkspace(hostedGatewayContract.sourceMirror, {
      graphId, graphIncarnation, operationId, title,
    })
    const lifecycle = await hostedGatewayContract.sourceMirror.openGraphLifecycle()
    hostedGraphs = mergeHostedWorkspaceCreations(
      hostedGraphs.filter(graph => !graph.localCreation), lifecycle.records(),
    )
    const graph = await confirmHostedWorkspaceCreation(intent, () => refreshHostedGraphs(false))
    hostedGatewayContract.sourceMirror.backgroundFlushGraphLifecycle()
    await switchHostedWorkspace({ owner: null, graphId: graph.graphId })
    ok(`created and selected workspace "${graph.title || graph.graphId}"`)
  } catch (error) {
    hostedGraphsStatus = 'error'
    hostedGraphsError = error instanceof Error ? error.message : String(error)
    report({ what: "Couldn't finish creating the workspace.", work: 'not-known', next: "Check the workspace list before you create it again.", error: hostedGraphsError, log: 'create workspace error' })
  } finally {
    hostedWorkspaceBusyId = ''
    if (store) rerenderCurrentSource()
  }
}

async function deleteHostedWorkspace(workspace: WorkspaceSummary): Promise<void> {
  if (!hostedGatewayContract || workspace.role !== 'owner') return
  // The account's own graph (only an owner deletes): its key is its bare id.
  const deletedKey = localGraphKey(workspaceRef(workspace), hostedSelf())
  const replacement = hostedGraphs.find(graph => hostedGraphKey(graph) !== deletedKey && graph.role !== 'viewer')
  if (deletedKey === currentGraphKey() && !replacement) {
    hostedGraphsStatus = 'error'
    hostedGraphsError = 'Create another editable workspace before deleting the active workspace.'
    rerenderCurrentSource()
    return
  }
  const confirmed = await confirmAction({
    get title() { return msg('Delete Workspace') },
    get message() { return msg('dialog.deleteWorkspace', { name: workspace.title || workspace.graphId }) },
    get confirmText() { return msg('Delete') },
    variant: 'danger',
  })
  if (!confirmed) return
  hostedWorkspaceBusyId = deletedKey
  if (store) rerenderCurrentSource()
  try {
    const mirror = await hostedGatewayContract.sourceMirror.open(workspace.graphId)
    const graphIncarnation = mirror.get().graphIncarnation
    if (!graphIncarnation) {
      throw new Error(
        'This workspace has not completed its background offline activation; open it once before deleting it offline.',
      )
    }
    const operationId = `graph:delete:${lifecycleUuid()}`
    const lifecycle = await hostedGatewayContract.sourceMirror.openGraphLifecycle()
    await lifecycle.enqueueDelete({
      graphId: workspace.graphId,
      graphIncarnation,
      operationId,
    })
    const reconciled = await lifecycle.flush()
    const intent = reconciled.find(record => record.operationId === operationId)
    if (intent?.status === 'conflict') throw new Error(intent.error ?? 'Graph deletion conflicted.')
    homeActivityStore.removeGraph(deletedKey)
    const remaining = intent?.status === 'applied'
      ? await refreshHostedGraphs(false)
      : hostedGraphs.filter(graph => hostedGraphKey(graph) !== deletedKey)
    if (currentGraphKey() === deletedKey) {
      const replacement = remaining.find(graph => graph.role !== 'viewer' && graph.cellState === 'running')
        ?? remaining.find(graph => graph.role !== 'viewer')
      if (!replacement) throw new Error('Workspace deleted, but no editable workspace remains. Create a new workspace to continue.')
      await switchHostedWorkspace(hostedGraphRef(replacement))
    }
    ok(`deleted workspace "${workspace.title || workspace.graphId}"`)
  } catch (error) {
    hostedGraphsStatus = 'error'
    hostedGraphsError = error instanceof Error ? error.message : String(error)
    report({ what: "Couldn't finish deleting the workspace.", work: 'not-known', next: "Check the workspace list before you try again.", error: hostedGraphsError, log: 'delete workspace error' })
  } finally {
    hostedWorkspaceBusyId = ''
    if (store) rerenderCurrentSource()
  }
}

// ── Self-host: the person's own gardend, same origin (cell/self-host.ts) ──────
//
// The boot reuses the desktop app's local-cell path; only the manifest differs
// (this origin plus /self-host.json instead of Tauri's get_loopback_manifest).
// The workspace picker lists the cell's own graph catalog, and a switch is a
// fresh page load on `?graph=`.
const SELF_HOST_GRAPH_STORAGE_KEY = 'shrubbery.self-host.active-graph'
/** Hosted pages with nothing behind them in a self-host: sign-in, the landing and legal pages, chat. */
const SELF_HOST_CLOSED_ROUTES: ReadonlySet<string> = new Set([
  'auth', 'signin', 'landing', 'legal', 'chat', 'chat-debug',
])
let selfHostContract: GardendContract | null = null
let selfHostWorkspaces: readonly WorkspaceSummary[] = []
let selfHostWorkspacesStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
let selfHostWorkspacesError = ''
let selfHostWorkspaceBusyId = ''
/** Until gardend refuses this person a graph write: a member (not an admin) may not make workspaces. */
let selfHostMayCreateGraphs = true

async function refreshSelfHostWorkspaces(): Promise<void> {
  const contract = selfHostContract
  if (!contract) return
  selfHostWorkspacesStatus = 'loading'
  selfHostWorkspacesError = ''
  try {
    const catalog = await contract.restConcrete.graphs()
    selfHostWorkspaces = catalog.graphs
      .filter(graph => graph.status === 'active')
      .map(graph => ({
        graphId: graph.graphId,
        title: graph.title || graph.graphId,
        role: 'owner' as const,
        cellState: 'running' as const,
        // Explicit, empty: the picker offers no delete here (that stays a deliberate act).
        capabilities: {},
      }))
    selfHostWorkspacesStatus = 'ready'
  } catch (error) {
    selfHostWorkspacesStatus = 'error'
    selfHostWorkspacesError = error instanceof Error ? error.message : String(error)
  }
  if (store) rerenderCurrentSource()
}

function selfHostWorkspaceChrome() {
  return {
    workspaces: selfHostWorkspaces,
    workspaceStatus: selfHostWorkspacesStatus,
    workspaceError: selfHostWorkspacesError,
    activeWorkspaceId: currentGraphId,
    workspaceBusyId: selfHostWorkspaceBusyId,
    onWorkspaceRefresh: () => { void refreshSelfHostWorkspaces() },
    onWorkspaceSelect: (workspace: WorkspaceSummary) => openSelfHostWorkspace(workspace.graphId),
    workspaceCreateAvailable: selfHostMayCreateGraphs,
    ...(selfHostMayCreateGraphs ? { onWorkspaceCreate: () => { void createSelfHostWorkspace() } } : {}),
  }
}

function openSelfHostWorkspace(graphId: string): void {
  if (!graphId || graphId === currentGraphId) return
  try { window.localStorage.setItem(SELF_HOST_GRAPH_STORAGE_KEY, graphId) } catch { /* best effort */ }
  swapWithoutCrossfade()
  window.location.assign(`/?graph=${encodeURIComponent(graphId)}`)
}

async function createSelfHostWorkspace(): Promise<void> {
  const contract = selfHostContract
  if (!contract) return
  const title = await promptForText({
    get title() { return msg('New Workspace') },
    get message() { return msg('Name the new workspace.') },
    get placeholder() { return msg('Workspace name') },
    get confirmText() { return msg('Create') },
  })
  if (!title) return
  selfHostWorkspaceBusyId = '__create__'
  if (store) rerenderCurrentSource()
  try {
    const graphId = localGraphId(title)
    await contract.mcp.toolsCall('create_graph', { graph_id: graphId, title })
    ok(`created workspace "${title}"`)
    openSelfHostWorkspace(graphId)
  } catch (error) {
    if (isPermissionRefusal(error)) {
      // A member: say so once, and stop offering it.
      selfHostMayCreateGraphs = false
      void confirmAction({
        get title() { return msg('Only the owner can make workspaces') },
        get message() { return msg('You can read and write in the workspaces of this Sophia. A new workspace is made by its owner.') },
        get confirmText() { return msg('OK') },
      })
      return
    }
    selfHostWorkspacesStatus = 'error'
    selfHostWorkspacesError = error instanceof Error ? error.message : String(error)
    report({ what: "Couldn't finish creating the workspace.", work: 'not-known', next: "Check the workspace list before you create it again.", error: selfHostWorkspacesError, log: 'create workspace error' })
  } finally {
    selfHostWorkspaceBusyId = ''
    if (store) rerenderCurrentSource()
  }
}

/** This gardend has a Sophia Compute, running or not (a visitor to a public Sophia is offered none of it). */
function selfHostHasCompute(): boolean {
  const session = activeSelfHostSession()
  return Boolean(session && !session.visitor && session.descriptor.services.choreograph?.configured)
}

async function bootSelfHost(): Promise<void> {
  const route = detectOrganismAppRoute(window.location)
  const goHome = (): void => window.history.replaceState(window.history.state, '', `/${window.location.hash}`)
  if (route && SELF_HOST_CLOSED_ROUTES.has(route.kind)) goHome()
  const url = new URL(window.location.href)
  let storedGraphId: string | null = null
  try {
    storedGraphId = window.localStorage.getItem(SELF_HOST_GRAPH_STORAGE_KEY)
  } catch { /* storage can be disabled without disabling the cell */ }
  const boot = await bootstrapSelfHostCell({
    location: window.location,
    storage: browserLocalStorage(),
    replaceUrl: next => window.history.replaceState(window.history.state, '', next),
    assign: next => window.location.assign(next),
    requestedGraphId: gardenGraphLocation(url)?.graphId
      ?? url.searchParams.get('graph')
      ?? url.searchParams.get('graph_id'),
    storedGraphId,
    tokenStorages: [browserSessionStorage(), browserLocalStorage()],
  })
  if (boot.kind === 'needs-key') {
    document.body.dataset.organismMode = 'self-host-key'
    renderSelfHostKeyScreen(hostEl, {
      reason: boot.reason,
      onKey: key => acceptPastedSelfHostKey(key, next => {
        window.history.replaceState(window.history.state, '', next)
        window.location.reload()
      }),
    })
    // Opening the printed link in this same tab changes only the fragment, which does not reload.
    window.addEventListener('hashchange', () => {
      if (/(^#|&)key=/.test(window.location.hash)) window.location.reload()
    })
    ok(`self-host: ${boot.reason === 'rejected' ? 'the stored key was not accepted' : 'no key in this browser yet'}`)
    return
  }

  // Only now is it known whether this gardend has a Sophia Compute. Its page needs it to be there, not to be running.
  if (route?.kind === 'choreograph' && !selfHostHasCompute()) goHome()
  selfHostContract = boot.contract
  selfHostMayCreateGraphs = boot.mayCreateGraphs
  deploymentContract = boot.contract
  currentGraphId = boot.graphId
  cellGraphId.value = boot.graphId
  try {
    window.localStorage.setItem(SELF_HOST_GRAPH_STORAGE_KEY, boot.graphId)
  } catch { /* best effort */ }
  document.body.dataset.selfHost = boot.session.auth
  if (boot.session.visitor) {
    document.body.dataset.selfHostVisitor = boot.session.visitor.fence ? 'writer' : boot.session.visitor.kind
  }
  void refreshSelfHostWorkspaces()
  // Chat, when this gardend runs a Choreograph. Asked before the first render so the rail, the toggle
  // and the default panel are right from the start; any doubt leaves chat hidden.
  // The agent core when gardend runs it (`/self-host.json` lists `vehicle`), else the Choreograph chat.
  // An anonymous visitor talks to the agent on the site's own page (bring a key or sign in there).
  selfHostRide = boot.session.visitor?.kind === 'anonymous' ? null : selfHostRideEndpoint(boot.session)
  selfHostChat = selfHostRide || boot.session.visitor ? null : await readSelfHostChat(boot.session)
  if (selfHostRide || selfHostChat) {
    document.body.dataset.selfHostChat = selfHostRide
      ? `ride:${selfHostRide.state || 'configured'}`
      : selfHostChat?.state || 'configured'
    // The rail's first panel was read before chat existed here: read it again (a `?r=chat` link, or Chat
    // as Garden's default), unless it is closed.
    const panel = readRightPanelFromUrl()
    preExpandRightPanel = panel
    if (currentRightPanel !== 'none') currentRightPanel = panel
  }

  const settingsGraphId = settingsCellGraph(new URL(window.location.href))
  if (settingsGraphId) {
    currentGraphId = settingsGraphId
    cellGraphId.value = settingsGraphId
  }
  if (bootOrganismAppRoute()) return

  document.body.dataset.organismMode = 'local-cell'
  installNativeHistory(window, navigateNativeWorkspace)
  sourceSelect.value = 'CELL_LIVE'
  // Boot: the app has no prior mode, so this is always a genuine entry.
  cellControls.hidden = false
  startCellMode()
  ok(
    `self-host: loading ${currentGraphId} from this gardend (${boot.session.auth}`
    + `${boot.session.email ? `, ${boot.session.email}` : ''})`
    + (boot.seededUxConfig ? ' (seeded Shrubbery UX config)' : ''),
  )
}

async function bootOrganism(): Promise<void> {
  applyCurrent()

  // A self-host build never takes the desktop, hosted or dev paths below, and
  // only it ever asks for /self-host.json.
  if (SELF_HOST) {
    try {
      await bootSelfHost()
    } catch (error) {
      // The #status strip is hidden outside ?debug=1; paint the reason where the app would be.
      const message = error instanceof Error ? error.message : String(error)
      document.body.dataset.organismMode = 'error'
      renderCellErrorPanel(hostEl, message, { onRetry: () => window.location.reload() })
      logFailure(`self-host boot failed:\n${message}`)
    }
    return
  }

  // The packaged Garden desktop app consumes this Shrubbery bundle directly.
  // Tauri contributes only its loopback manifest; the normal CELL_LIVE path
  // remains the one production UI/runtime path after that small native seam.
  const localUrl = new URL(window.location.href)
  let storedNativeGraphId: string | null = null
  try {
    storedNativeGraphId = window.localStorage.getItem('shrubbery.garden-native.active-graph')
  } catch { /* storage can be disabled without disabling the native cell */ }
  const native = await bootstrapTauriLocalCell({
    requestedGraphId: gardenGraphLocation(localUrl)?.graphId
      ?? localUrl.searchParams.get('graph')
      ?? localUrl.searchParams.get('graph_id'),
    storedGraphId: storedNativeGraphId,
  })
  if (native) {
    deploymentContract = native.contract
    currentGraphId = native.graphId
    cellGraphId.value = native.graphId
    try {
      window.localStorage.setItem('shrubbery.garden-native.active-graph', native.graphId)
    } catch { /* best effort */ }

    const settingsGraphId = settingsCellGraph(localUrl)
    if (settingsGraphId) {
      currentGraphId = settingsGraphId
      cellGraphId.value = settingsGraphId
    }
    if (bootOrganismAppRoute()) return

    document.body.dataset.organismMode = 'local-cell'
    sourceSelect.value = 'CELL_LIVE'
    // Boot: the app has no prior mode, so this is always a genuine entry.
    cellControls.hidden = false
    startCellMode()
    ok(
      `Garden native: loading ${currentGraphId} through the Tauri cell` +
      (native.seededUxConfig ? ' (seeded Shrubbery UX config)' : ''),
    )
    return
  }

  if (bootPublicShellRoute()) return

  if (deploymentConfig.mode === 'hosted') {
    await prepareHostedDeployment(deploymentConfig)
    const auth = hostedAuthSession!
    const detectedRoute = detectOrganismAppRoute(window.location)
    const publicRoute = detectedRoute?.kind === 'landing' || detectedRoute?.kind === 'legal'
    const authRoute = detectedRoute?.kind === 'auth'

    if (!auth.isAuthenticated() && !publicRoute && !authRoute) {
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`
      bootOrganismAppRoute(signInLocation(returnTo))
      return
    }

    if (auth.isAuthenticated() && !publicRoute && !authRoute && hostedGatewayContract) {
      // `#share=shr_…`: scrub the token from history, then join through it.
      const landing = await redeemShareLinkFromLocation({
        location: new URL(window.location.href),
        gateway: hostedGatewayContract.gateway,
        replaceUrl: url => window.history.replaceState(window.history.state, '', url),
      })
      if (landing) {
        showShareLinkLanding(document, landing)
        if (landing.kind === 'joined') ok(`share link: joined ${landing.graphId} as ${landing.role}`)
        else logFailure(`share link: ${landing.message}`) // the landing toast says it
      }
    }

    let starterPreference: StarterStartupPreference | null = null
    if (auth.isAuthenticated() && !publicRoute && !authRoute) {
      stopHostedStarterStartup()
      const runId = hostedStarterRunId
      const contract = hostedGatewayContract
      hostedStarterStartup = startHostedStarter({
        mode: 'hosted', auth, ...(deploymentConfig.cognito ? { cognito: deploymentConfig.cognito } : {}),
        gatewayBaseUrl: deploymentConfig.gatewayBaseUrl,
        serviceProxySubject: deploymentConfig.devServiceProxySubject,
        location: () => new URL(window.location.href),
        isHostCurrent: () => hostedGatewayContract === contract,
        onNotice: notice => { if (runId === hostedStarterRunId) starterStartupNotice.show(notice) },
      })
      // Explicit destinations resolve immediately. Only an undirected root can
      // wait up to two seconds; the bounded background result never navigates.
      starterPreference = await hostedStarterStartup.initial
      if (!auth.isAuthenticated()) {
        bootOrganismAppRoute(signInLocation(`${window.location.pathname}${window.location.search}${window.location.hash}`))
        return
      }
    }
    if (auth.isAuthenticated() && !publicRoute && !authRoute && detectedRoute?.kind !== 'home') {
      const entry = await selectHostedEntry(starterPreference)
      if (entry.kind === 'home') {
        window.history.replaceState(window.history.state, '', entry.location)
        if (!bootOrganismAppRoute(entry.location)) throw new Error('Garden Home route is unavailable')
        if (hostedStarterStartup) refreshAfterHostedStarter(hostedStarterStartup, hostedStarterRunId)
        return
      }
    }
    if (bootOrganismAppRoute()) {
      if (hostedStarterStartup) refreshAfterHostedStarter(hostedStarterStartup, hostedStarterRunId)
      return
    }

    document.body.dataset.organismMode = 'hosted'
    sourceSelect.value = 'CELL_LIVE'
    // Boot: the app has no prior mode, so this is always a genuine entry.
    cellControls.hidden = false
    startCellMode()
    ok(`hosted Garden: loading ${currentGraphId} through ${deploymentConfig.gatewayBaseUrl}`)
    if (hostedStarterStartup) refreshAfterHostedStarter(hostedStarterStartup, hostedStarterRunId)
    return
  }

  const settingsGraphId = settingsCellGraph(localUrl)
  if (settingsGraphId) {
    currentGraphId = settingsGraphId
    cellGraphId.value = settingsGraphId
    // Settings needs the same authenticated loopback contract as the workspace,
    // but must not start the workspace render subscription behind the route.
    deploymentContract = createLocalGardendContract()
  }
  if (bootOrganismAppRoute()) return
  // Full-screen local-cell boot runs the real production entrypoint against a
  // headless gardend while the Vite proxy keeps loopback credentials server-side.
  const localRouteUrl = new URL(window.location.href)
  const localParams = localRouteUrl.searchParams
  const localGraphLocation = gardenGraphLocation(localRouteUrl)
  if (localParams.get('source') === 'cell' || localGraphLocation) {
    const graphId = localGraphLocation?.graphId ?? localParams.get('graph')?.trim()
    if (graphId) cellGraphId.value = graphId
    if (graphId) currentGraphId = graphId
    if (graphId) markGardenGraphOpened(graphId)
    document.body.dataset.organismMode = 'local-cell'
    sourceSelect.value = 'CELL_LIVE'
    // Boot: the app has no prior mode, so this is always a genuine entry.
    cellControls.hidden = false
    startCellMode()
    ok(`local Garden: loading ${cellGraphId.value.trim() || 'organism-dev'} through the authenticated /cell proxy`)
    return
  }
  // The local dev SEED_NT fall-through is the ONE mode where the debug
  // scaffolding (source/skin/cell controls, the 420px rail) makes sense. It is
  // now OPT-IN: stamp `playground` for behavior, but REVEAL the rail only when
  // the URL carries `?debug=1` (index.html keys the rail on
  // [data-organism-debug], not on the mode). HIDDEN stays the default — both
  // pre-module and on a plain playground load — so the rail never flashes and a
  // clean boot shows the app + loading placeholder rather than the dev controls.
  // Add `?debug=1` to bring the controls back.
  document.body.dataset.organismMode = 'playground'
  if (new URLSearchParams(window.location.search).has('debug')) {
    document.body.dataset.organismDebug = ''
  }
  sourceSelect.value = 'SEED_NT'
  loadPreset('SEED_NT')
}

// ── Boot: the hosted deployment selects real contracts; local stays a playground. ──
void bootOrganism().catch(error => {
  document.body.dataset.organismMode = 'error'
  report({ what: "Sophia didn't start.", work: 'not-known', next: "Reload the page.", error: error, log: 'Organism boot failed' })
})
window.addEventListener('beforeunload', () => {
  deferDepartingReads(window)
  customCssController?.dispose()
  stopWorkspaceFollow?.()
  stopHostedStarterStartup()
  settingsOverlayTransition.destroy()
  resetQuickClip(true, false)
  teardownExcalidrawRuntime()
  teardownEditorClaim()
  flushOpenWhiteboards()
  editorRoomPool?.destroyAll()
  editorRoomPool = null
  editorRoomPoolBackend = null
  mobileShellFeatureHost.destroy()
  visualViewportFrameController.destroy()
  shellFeatureHost.destroy()
  stopHostedAuthRefresh?.()
  hostedGatewayContract?.crdt.destroyAll()
  for (const scoped of hostedOwnerContracts.values()) scoped.crdt.destroyAll()
  observatoryFreshnessAttachment.dispose()
})
