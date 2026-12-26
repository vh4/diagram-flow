import { create } from "zustand";
import { toast } from "sonner";
import {
  BRANCH_LABEL_MAX,
  FLOW_SCHEMA_VERSION,
  MAX_EDGES,
  MAX_NODES,
  MAX_OUTPUTS,
  MIN_OUTPUTS,
  POSITION_LIMIT,
  buildPlaybackPlan,
  canConnect,
  createFlowNode,
  isBranchType,
  isValidNodeType,
  layoutFlow,
  normalizeSourceHandle,
  validateFlowStrict,
  type FlowDocument,
  type FlowEdge,
  type FlowIssue,
  type FlowNode,
  type FlowNodeData,
  type FlowNodeType,
  type FlowOutputSpec,
  type FlowPosition,
  type PlaybackPlan,
} from "@wb/flow-core";
import {
  ApiError,
  applyProposal as applyProposalApi,
  discardProposal as discardProposalApi,
  getAiModels,
  getConversation,
  getWorkspace,
  renameWorkspace,
  saveDiagram,
  sendChatMessage,
  setWorkspaceMode,
} from "@/lib/api/client";
import type {
  AiModelOption,
  AiProvider,
  ChatMessage,
  DiagramDTO,
  ProposalDTO,
  WorkspaceDTO,
  WorkspaceMode,
} from "@/lib/api/types";
import { newClientId } from "@/lib/utils";

export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";
export type PanelTab = "assistant" | "details";
export type PlaybackStatus = "idle" | "playing" | "complete";
export type LoadStatus = "idle" | "loading" | "ready" | "not_found" | "unauthorized" | "error";

export interface FlowSnapshot {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface PlaybackState {
  status: PlaybackStatus;
  runId: number;
  plan: PlaybackPlan | null;
  activeNodeId: string | null;
  activeEdgeIds: string[];
  revealedNodeIds: string[];
  revealedEdgeIds: string[];
}

export interface PrefillState {
  text: string;
  seq: number;
}

export interface WorkspaceStore {
  workspaceId: string | null;
  status: LoadStatus;
  loadError: string | null;
  workspace: WorkspaceDTO | null;
  title: string;

  mode: WorkspaceMode;
  revision: number;
  nodes: FlowNode[];
  edges: FlowEdge[];

  selectedNodeId: string | null;
  selectedEdgeId: string | null;

  panelTab: PanelTab;
  panelCollapsed: boolean;
  panelSheetOpen: boolean;
  librarySheetOpen: boolean;
  libraryRailOpen: boolean;

  dirty: boolean;
  saveStatus: SaveStatus;
  saveError: string | null;
  lastSavedAt: string | null;

  undoStack: FlowSnapshot[];
  redoStack: FlowSnapshot[];

  proposals: ProposalDTO[];
  messages: ChatMessage[];
  pendingProposalId: string | null;
  chatStreaming: boolean;
  composerPrefill: PrefillState | null;

  aiProvider: AiProvider | null;
  availableModels: AiModelOption[];
  aiDefaultModel: string;
  selectedModel: string;
  modelsLoading: boolean;
  modelsLoaded: boolean;
  modelsError: string | null;

  playback: PlaybackState;
  playbackAnnouncement: string;

  validationOpen: boolean;
  validationIssues: FlowIssue[];
  helpOpen: boolean;
  conflictOpen: boolean;

  fitSeq: number;
  focusRequest: { nodeId: string; seq: number } | null;

  firstEditHintSeen: boolean;

  loadWorkspace: (workspaceId: string) => Promise<void>;
  reloadWorkspace: () => Promise<void>;
  resetWorkspace: () => void;

  renameTitle: (title: string) => Promise<boolean>;
  setSelection: (nodeId: string | null, edgeId: string | null, source?: "canvas" | "program") => void;
  clearSelection: () => void;
  focusNode: (nodeId: string) => void;

  setPanelTab: (tab: PanelTab) => void;
  setPanelCollapsed: (collapsed: boolean) => void;
  setPanelSheetOpen: (open: boolean, tab?: PanelTab) => void;
  setLibrarySheetOpen: (open: boolean) => void;
  setLibraryRailOpen: (open: boolean) => void;
  dismissFirstEditHint: () => void;

  addNode: (type: FlowNodeType, position: FlowPosition) => void;
  duplicateNode: (nodeId: string) => void;
  updateNodeData: (nodeId: string, patch: Partial<FlowNodeData>) => void;
  beginEditGroup: () => void;
  endEditGroup: () => void;
  addBranch: (nodeId: string) => void;
  removeBranch: (nodeId: string, key: string) => void;
  moveNodeLive: (nodeId: string, position: FlowPosition) => void;
  beginNodeDrag: () => void;
  endNodeDrag: (nodeId: string, position: FlowPosition) => void;
  connect: (candidate: { source: string | null; target: string | null; sourceHandle: string | null; targetHandle: string | null }) => boolean;
  deleteSelection: () => void;
  autoArrange: () => void;
  requestFit: () => void;
  undo: () => void;
  redo: () => void;

  flushSave: () => Promise<number>;
  retrySave: () => void;

  switchMode: (target: WorkspaceMode) => Promise<void>;

  applyProposal: (proposalId: string) => Promise<void>;
  discardProposal: (proposalId: string) => Promise<void>;
  prefillComposer: (text: string) => void;
  requestRevision: () => void;
  loadModels: (force?: boolean) => Promise<void>;
  setSelectedModel: (modelId: string) => void;
  sendChat: (text: string) => Promise<void>;
  stopChat: () => void;
  retryLastMessage: () => Promise<void>;

  startPlayback: () => void;
  stopPlayback: () => void;
  resetPlaybackIfComplete: () => void;

  openValidation: (issues: FlowIssue[]) => void;
  closeValidation: () => void;
  setHelpOpen: (open: boolean) => void;
  closeConflict: () => void;
}

// ---------------------------------------------------------------------------
// Module-level runtime (timers, locks, mutations) — not serializable state
// ---------------------------------------------------------------------------

const PANEL_STORAGE_KEY = "wb.panelCollapsed";
const HINT_STORAGE_KEY = "wb.editHintSeen";
const MODEL_STORAGE_KEY = "wb.selectedModel";
const MODEL_WORKSPACE_STORAGE_PREFIX = "wb.selectedModel.";
const MAX_HISTORY = 50;
const AUTOSAVE_DEBOUNCE_MS = 800;
const AUTOSAVE_MAX_WAIT_MS = 3000;
const RETRY_DELAYS = [500, 1500, 3000];

interface PendingMutation {
  id: string;
  baseRevision: number;
  document: FlowDocument;
}

let loadGeneration = 0;
let editCounter = 0;
let saveDebounce: ReturnType<typeof setTimeout> | null = null;
let saveMaxWait: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<boolean> | null = null;
let pendingMutation: PendingMutation | null = null;
let retryCount = 0;

let editGroupActive = false;
let editGroupBase: FlowSnapshot | null = null;
let editGroupPushed = false;

let dragSnapshot: FlowSnapshot | null = null;

let chatAbort: AbortController | null = null;
let modelsLoadSeq = 0;

let playbackTimers: Array<ReturnType<typeof setTimeout>> = [];
let playbackRunCounter = 0;

function readPanelCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PANEL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function persistPanelCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PANEL_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
    // ignore storage failures
  }
}

function readHintSeen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(HINT_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

function readStoredModel(workspaceId: string | null): string {
  if (typeof window === "undefined") return "";
  try {
    if (workspaceId) {
      const scoped = window.localStorage.getItem(`${MODEL_WORKSPACE_STORAGE_PREFIX}${workspaceId}`);
      if (scoped) return scoped;
    }
    return window.localStorage.getItem(MODEL_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function persistSelectedModel(workspaceId: string | null, modelId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (workspaceId) {
      window.localStorage.setItem(`${MODEL_WORKSPACE_STORAGE_PREFIX}${workspaceId}`, modelId);
    }
    window.localStorage.setItem(MODEL_STORAGE_KEY, modelId);
  } catch {
    // ignore storage failures
  }
}

function chooseModel(modelIds: string[], preferred: string, defaultModel: string): string {
  if (modelIds.length === 0) return "";
  if (preferred && modelIds.includes(preferred)) return preferred;
  if (defaultModel && modelIds.includes(defaultModel)) return defaultModel;
  return modelIds[0] ?? "";
}

function selectedModelForWorkspace(
  existing: {
    modelsLoaded: boolean;
    aiProvider: AiProvider | null;
    availableModels: AiModelOption[];
    aiDefaultModel: string;
  },
  workspaceId: string | null,
): string {
  const preferred = readStoredModel(workspaceId);
  if (!existing.modelsLoaded) return preferred;
  if (existing.aiProvider === "mock" || existing.availableModels.length === 0) return "";
  return chooseModel(
    existing.availableModels.map((model) => model.id),
    preferred,
    existing.aiDefaultModel,
  );
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function snapshotOf(state: { nodes: FlowNode[]; edges: FlowEdge[] }): FlowSnapshot {
  return { nodes: clone(state.nodes), edges: clone(state.edges) };
}

function randomToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  }
  return Math.random().toString(36).slice(2, 12);
}

function newNodeId(nodes: FlowNode[]): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `n_${randomToken()}`;
    if (!nodes.some((node) => node.id === id)) return id;
  }
  return `n_${Date.now().toString(36)}`;
}

function newEdgeId(edges: FlowEdge[]): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `e_${randomToken()}`;
    if (!edges.some((edge) => edge.id === id)) return id;
  }
  return `e_${Date.now().toString(36)}`;
}

function clampPosition(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-POSITION_LIMIT, Math.min(POSITION_LIMIT, Math.round(value)));
}

function documentOf(state: { nodes: FlowNode[]; edges: FlowEdge[] }): FlowDocument {
  return { schemaVersion: FLOW_SCHEMA_VERSION, nodes: state.nodes, edges: state.edges };
}

export function isProposalStale(proposal: ProposalDTO, revision: number): boolean {
  return proposal.status === "pending" && proposal.baseRevision !== revision;
}

// ---------------------------------------------------------------------------
// Timers
// ---------------------------------------------------------------------------

function clearSaveTimers(): void {
  if (saveDebounce) {
    clearTimeout(saveDebounce);
    saveDebounce = null;
  }
  if (saveMaxWait) {
    clearTimeout(saveMaxWait);
    saveMaxWait = null;
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function clearPlaybackTimers(): void {
  for (const timer of playbackTimers) clearTimeout(timer);
  playbackTimers = [];
}

function endEditGroupInternal(): void {
  editGroupActive = false;
  editGroupBase = null;
  editGroupPushed = false;
}

const INITIAL_STATE: Omit<
  WorkspaceStore,
  | "loadWorkspace"
  | "reloadWorkspace"
  | "resetWorkspace"
  | "renameTitle"
  | "setSelection"
  | "clearSelection"
  | "focusNode"
  | "setPanelTab"
  | "setPanelCollapsed"
  | "setPanelSheetOpen"
  | "setLibrarySheetOpen"
  | "setLibraryRailOpen"
  | "dismissFirstEditHint"
  | "addNode"
  | "duplicateNode"
  | "updateNodeData"
  | "beginEditGroup"
  | "endEditGroup"
  | "addBranch"
  | "removeBranch"
  | "moveNodeLive"
  | "beginNodeDrag"
  | "endNodeDrag"
  | "connect"
  | "deleteSelection"
  | "autoArrange"
  | "requestFit"
  | "undo"
  | "redo"
  | "flushSave"
  | "retrySave"
  | "switchMode"
  | "applyProposal"
  | "discardProposal"
  | "prefillComposer"
  | "requestRevision"
  | "loadModels"
  | "setSelectedModel"
  | "sendChat"
  | "stopChat"
  | "retryLastMessage"
  | "startPlayback"
  | "stopPlayback"
  | "resetPlaybackIfComplete"
  | "openValidation"
  | "closeValidation"
  | "setHelpOpen"
  | "closeConflict"
> = {
  workspaceId: null,
  status: "idle",
  loadError: null,
  workspace: null,
  title: "",
  mode: "read",
  revision: 0,
  nodes: [],
  edges: [],
  selectedNodeId: null,
  selectedEdgeId: null,
  panelTab: "assistant",
  panelCollapsed: false,
  panelSheetOpen: false,
  librarySheetOpen: false,
  libraryRailOpen: false,
  dirty: false,
  saveStatus: "saved",
  saveError: null,
  lastSavedAt: null,
  undoStack: [],
  redoStack: [],
  proposals: [],
  messages: [],
  pendingProposalId: null,
  chatStreaming: false,
  composerPrefill: null,
  aiProvider: null,
  availableModels: [],
  aiDefaultModel: "",
  selectedModel: "",
  modelsLoading: false,
  modelsLoaded: false,
  modelsError: null,
  playback: { status: "idle", runId: 0, plan: null, activeNodeId: null, activeEdgeIds: [], revealedNodeIds: [], revealedEdgeIds: [] },
  playbackAnnouncement: "",
  validationOpen: false,
  validationIssues: [],
  helpOpen: false,
  conflictOpen: false,
  fitSeq: 0,
  focusRequest: null,
  firstEditHintSeen: true,
};

export const useWorkspaceStore = create<WorkspaceStore>()((set, get) => {
  const editable = (): boolean => {
    const state = get();
    return (
      state.status === "ready" &&
      state.mode === "edit" &&
      !state.conflictOpen &&
      state.playback.status !== "playing"
    );
  };

  const stopPlaybackNow = (): void => {
    clearPlaybackTimers();
    const state = get();
    if (state.playback.status === "idle" && state.playback.plan === null) return;
    set({
      playback: {
        status: "idle",
        runId: state.playback.runId,
        plan: null,
        activeNodeId: null,
        activeEdgeIds: [],
        revealedNodeIds: [],
        revealedEdgeIds: [],
      },
      playbackAnnouncement: "",
    });
  };

  const stopPlaybackIfActive = (): void => {
    if (get().playback.status !== "idle") stopPlaybackNow();
  };

  const scheduleAutosave = (delay = AUTOSAVE_DEBOUNCE_MS): void => {
    if (saveDebounce) clearTimeout(saveDebounce);
    saveDebounce = setTimeout(() => {
      saveDebounce = null;
      void doSave(true);
    }, delay);
    if (!saveMaxWait && delay > 0) {
      saveMaxWait = setTimeout(() => {
        saveMaxWait = null;
        void doSave(true);
      }, AUTOSAVE_MAX_WAIT_MS);
    }
  };

  const doSave = async (allowRetry: boolean): Promise<boolean> => {
    if (inFlight) {
      try {
        await inFlight;
      } catch {
        // ignore; the follow-up attempt re-checks state
      }
    }
    const state = get();
    if (state.status !== "ready" || !state.workspaceId) return false;
    if (state.mode !== "edit" || state.conflictOpen) return false;
    if (!state.dirty && state.saveStatus !== "error" && state.saveStatus !== "dirty") {
      return state.saveStatus === "saved";
    }
    clearSaveTimers();

    const myGeneration = loadGeneration;
    const workspaceId = state.workspaceId;
    let mutation = pendingMutation;
    if (!mutation) {
      mutation = {
        id: newClientId(),
        baseRevision: state.revision,
        document: clone(documentOf(state)),
      };
      pendingMutation = mutation;
    }
    const myMutation = mutation;
    const snapshotCounter = editCounter;
    set({ saveStatus: "saving", saveError: null });

    const run = async (): Promise<boolean> => {
      try {
        const result = await saveDiagram(workspaceId, {
          document: myMutation.document,
          baseRevision: myMutation.baseRevision,
          clientMutationId: myMutation.id,
        });
        if (loadGeneration !== myGeneration) return false;
        if (pendingMutation === myMutation) pendingMutation = null;
        retryCount = 0;
        const hasNewer = editCounter !== snapshotCounter;
        set({
          revision: result.revision,
          lastSavedAt: result.savedAt,
          dirty: hasNewer,
          saveStatus: hasNewer ? "dirty" : "saved",
          saveError: null,
          workspace: get().workspace
            ? { ...(get().workspace as WorkspaceDTO), updatedAt: result.savedAt }
            : null,
        });
        if (hasNewer) {
          setTimeout(() => {
            if (get().dirty) void doSave(true);
          }, 0);
        }
        return true;
      } catch (error) {
        if (loadGeneration !== myGeneration) return false;
        if (error instanceof ApiError) {
          if (error.code === "REVISION_CONFLICT") {
            if (pendingMutation === myMutation) pendingMutation = null;
            set({
              saveStatus: "conflict",
              saveError: error.message,
              conflictOpen: true,
            });
            return false;
          }
          if (error.code === "EDIT_MODE_REQUIRED") {
            if (pendingMutation === myMutation) pendingMutation = null;
            toast.error("This workflow is now in Read Mode.");
            await get().reloadWorkspace();
            return false;
          }
          if (error.status === 401) {
            set({ status: "unauthorized" });
            return false;
          }
          if (error.status >= 500) {
            return handleRetryableSaveError(error.message, allowRetry);
          }
          if (pendingMutation === myMutation) pendingMutation = null;
          set({ saveStatus: "error", saveError: error.message });
          return false;
        }
        return handleRetryableSaveError("Couldn't save changes. Check your connection and try again.", allowRetry);
      }
    };

    const tracked: Promise<boolean> = run().finally(() => {
      if (inFlight === tracked) inFlight = null;
    });
    inFlight = tracked;
    return tracked;
  };

  const handleRetryableSaveError = (message: string, allowRetry: boolean): boolean => {
    if (allowRetry && retryCount < RETRY_DELAYS.length) {
      const delay = RETRY_DELAYS[retryCount];
      retryCount += 1;
      set({ saveStatus: "saving", saveError: null });
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void doSave(true);
      }, delay);
      return false;
    }
    set({ saveStatus: "error", saveError: message });
    return false;
  };

  const flushSave = async (): Promise<number> => {
    clearSaveTimers();
    if (inFlight) {
      try {
        await inFlight;
      } catch {
        // handled below
      }
    }
    let state = get();
    if (state.status !== "ready" || state.mode !== "edit") return state.revision;
    if (state.conflictOpen || state.saveStatus === "conflict") {
      throw new Error(state.saveError ?? "This workflow changed in another tab or window. Reload to continue.");
    }
    if (!state.dirty && state.saveStatus !== "error") return state.revision;
    retryCount = 0;
    await doSave(false);
    state = get();
    if (state.saveStatus === "saved" && !state.dirty) return state.revision;
    throw new Error(state.saveError ?? "Couldn't save changes. Try again.");
  };

  const applyCommit = (
    next: { nodes?: FlowNode[]; edges?: FlowEdge[] },
    options: {
      snapshot?: FlowSnapshot | null;
      historyMode?: "auto" | "grouped" | "none";
      selectNode?: string | null;
      selectEdge?: string | null;
      openDetails?: boolean;
      schedule?: "debounce" | "immediate";
    } = {},
  ): void => {
    const state = get();
    const historyMode = options.historyMode ?? "auto";
    const snapshot = options.snapshot ?? snapshotOf(state);
    let undoStack = state.undoStack;
    let redoStack = state.redoStack;

    if (historyMode === "auto") {
      endEditGroupInternal();
      undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), snapshot];
      redoStack = [];
    } else if (historyMode === "grouped") {
      if (editGroupActive) {
        if (!editGroupPushed) {
          undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), editGroupBase ?? snapshot];
          editGroupPushed = true;
          redoStack = [];
        }
      } else {
        undoStack = [...undoStack.slice(-(MAX_HISTORY - 1)), snapshot];
        redoStack = [];
      }
    }

    if (!inFlight && pendingMutation && state.saveStatus === "error") {
      pendingMutation = null;
    }

    const selectNode = options.selectNode !== undefined ? options.selectNode : state.selectedNodeId;
    const selectEdge = options.selectEdge !== undefined ? options.selectEdge : state.selectedEdgeId;

    const patch: Partial<WorkspaceStore> = {
      nodes: next.nodes ?? state.nodes,
      edges: next.edges ?? state.edges,
      undoStack,
      redoStack,
      selectedNodeId: selectNode,
      selectedEdgeId: selectEdge,
      dirty: true,
      saveStatus: inFlight ? "saving" : "dirty",
      saveError: null,
      validationOpen: false,
      validationIssues: [],
    };
    if (options.openDetails) {
      patch.panelTab = "details";
      patch.panelCollapsed = false;
      persistPanelCollapsed(false);
    }
    set(patch);
    editCounter += 1;
    if (options.schedule === "immediate") {
      clearSaveTimers();
      saveDebounce = setTimeout(() => {
        saveDebounce = null;
        void doSave(true);
      }, 0);
    } else {
      scheduleAutosave();
    }
  };

  const applyServerState = (
    workspaceId: string,
    detail: { workspace: WorkspaceDTO; diagram: DiagramDTO; pendingProposal: ProposalDTO | null },
    conversation: { messages: ChatMessage[]; proposals: ProposalDTO[] },
    options: { keepTab: boolean },
  ): void => {
    const proposals = conversation.proposals.slice();
    if (detail.pendingProposal && !proposals.some((item) => item.id === detail.pendingProposal?.id)) {
      proposals.push(detail.pendingProposal);
    }
    const pending = proposals.find((item) => item.status === "pending");
    const current = get();
    const existingTab = current.panelTab;
    set({
      workspaceId,
      status: "ready",
      loadError: null,
      workspace: detail.workspace,
      title: detail.workspace.title,
      mode: detail.workspace.mode,
      revision: detail.diagram.revision,
      nodes: clone(detail.diagram.document.nodes),
      edges: clone(detail.diagram.document.edges),
      selectedNodeId: null,
      selectedEdgeId: null,
      panelTab: options.keepTab ? existingTab : detail.workspace.creationSource === "manual" ? "details" : "assistant",
      panelCollapsed: readPanelCollapsed(),
      panelSheetOpen: false,
      librarySheetOpen: false,
      libraryRailOpen: false,
      dirty: false,
      saveStatus: "saved",
      saveError: null,
      lastSavedAt: detail.diagram.updatedAt,
      undoStack: [],
      redoStack: [],
      proposals,
      messages: clone(conversation.messages),
      pendingProposalId: pending?.id ?? null,
      chatStreaming: false,
      selectedModel: selectedModelForWorkspace(current, workspaceId),
      playback: { status: "idle", runId: playbackRunCounter, plan: null, activeNodeId: null, activeEdgeIds: [], revealedNodeIds: [], revealedEdgeIds: [] },
      playbackAnnouncement: "",
      validationOpen: false,
      validationIssues: [],
      helpOpen: false,
      conflictOpen: false,
      focusRequest: null,
      firstEditHintSeen: readHintSeen(),
    });
  };

  const teardownRuntime = (): void => {
    loadGeneration += 1;
    clearSaveTimers();
    clearPlaybackTimers();
    inFlight = null;
    pendingMutation = null;
    retryCount = 0;
    editCounter = 0;
    dragSnapshot = null;
    endEditGroupInternal();
    if (chatAbort) {
      chatAbort.abort();
      chatAbort = null;
    }
  };

  return {
    ...INITIAL_STATE,

    loadWorkspace: async (workspaceId) => {
      teardownRuntime();
      const generation = loadGeneration;
      const existingModels = get();
      set({
        ...INITIAL_STATE,
        panelCollapsed: readPanelCollapsed(),
        workspaceId,
        status: "loading",
        panelTab: "assistant",
        aiProvider: existingModels.aiProvider,
        availableModels: existingModels.availableModels,
        aiDefaultModel: existingModels.aiDefaultModel,
        selectedModel: selectedModelForWorkspace(existingModels, workspaceId),
        modelsLoading: existingModels.modelsLoading,
        modelsLoaded: existingModels.modelsLoaded,
        modelsError: existingModels.modelsError,
        playback: { status: "idle", runId: playbackRunCounter, plan: null, activeNodeId: null, activeEdgeIds: [], revealedNodeIds: [], revealedEdgeIds: [] },
      });
      try {
        const detail = await getWorkspace(workspaceId);
        const conversation = await getConversation(workspaceId);
        if (loadGeneration !== generation) return;
        applyServerState(workspaceId, detail, conversation, { keepTab: false });
      } catch (error) {
        if (loadGeneration !== generation) return;
        if (error instanceof ApiError) {
          if (error.status === 401) {
            set({ status: "unauthorized", loadError: null });
            return;
          }
          if (error.status === 404) {
            set({ status: "not_found", loadError: error.message });
            return;
          }
          set({ status: "error", loadError: error.message });
          return;
        }
        set({ status: "error", loadError: "We couldn't load this workflow. Try again." });
      }
    },

    reloadWorkspace: async () => {
      const workspaceId = get().workspaceId;
      if (!workspaceId) return;
      teardownRuntime();
      const generation = loadGeneration;
      set({ status: "loading", loadError: null, conflictOpen: false, chatStreaming: false });
      try {
        const detail = await getWorkspace(workspaceId);
        const conversation = await getConversation(workspaceId);
        if (loadGeneration !== generation) return;
        applyServerState(workspaceId, detail, conversation, { keepTab: true });
      } catch (error) {
        if (loadGeneration !== generation) return;
        if (error instanceof ApiError && error.status === 401) {
          set({ status: "unauthorized" });
          return;
        }
        const message = error instanceof ApiError ? error.message : "We couldn't reload this workflow. Try again.";
        set({ status: "error", loadError: message });
        toast.error(message);
      }
    },

    resetWorkspace: () => {
      teardownRuntime();
      modelsLoadSeq += 1;
      set({
        ...INITIAL_STATE,
        panelCollapsed: readPanelCollapsed(),
        playback: { status: "idle", runId: playbackRunCounter, plan: null, activeNodeId: null, activeEdgeIds: [], revealedNodeIds: [], revealedEdgeIds: [] },
      });
    },

    renameTitle: async (title) => {
      const state = get();
      if (!state.workspaceId) return false;
      const trimmed = title.trim();
      if (trimmed.length === 0 || Array.from(trimmed).length > 80) {
        toast.error("Workflow names must be between 1 and 80 characters.");
        return false;
      }
      if (trimmed === state.title) return true;
      try {
        const result = await renameWorkspace(state.workspaceId, trimmed);
        set({
          title: result.workspace.title,
          workspace: get().workspace
            ? { ...(get().workspace as WorkspaceDTO), title: result.workspace.title, updatedAt: result.workspace.updatedAt }
            : null,
        });
        return true;
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : "Couldn't rename this workflow. Try again.");
        return false;
      }
    },

    setSelection: (nodeId, edgeId, source = "canvas") => {
      const state = get();
      if (state.selectedNodeId === nodeId && state.selectedEdgeId === edgeId) return;
      if (state.playback.status !== "idle") stopPlaybackNow();
      const patch: Partial<WorkspaceStore> = { selectedNodeId: nodeId, selectedEdgeId: edgeId };
      if (nodeId && source === "canvas" && state.mode === "edit") {
        patch.panelTab = "details";
        if (state.panelCollapsed) {
          patch.panelCollapsed = false;
          persistPanelCollapsed(false);
        }
      }
      set(patch);
    },

    clearSelection: () => {
      const state = get();
      if (state.selectedNodeId === null && state.selectedEdgeId === null) return;
      set({ selectedNodeId: null, selectedEdgeId: null });
    },

    focusNode: (nodeId) => {
      const state = get();
      if (!state.nodes.some((node) => node.id === nodeId)) return;
      const seq = (state.focusRequest?.seq ?? 0) + 1;
      set({
        selectedNodeId: nodeId,
        selectedEdgeId: null,
        panelTab: "details",
        panelCollapsed: false,
        validationOpen: false,
        focusRequest: { nodeId, seq },
      });
      persistPanelCollapsed(false);
      endEditGroupInternal();
    },

    setPanelTab: (tab) => set({ panelTab: tab }),

    setPanelCollapsed: (collapsed) => {
      persistPanelCollapsed(collapsed);
      set({ panelCollapsed: collapsed });
    },

    setPanelSheetOpen: (open, tab) => {
      const patch: Partial<WorkspaceStore> = { panelSheetOpen: open };
      if (tab) patch.panelTab = tab;
      set(patch);
    },

    setLibrarySheetOpen: (open) => set({ librarySheetOpen: open, libraryRailOpen: open ? false : get().libraryRailOpen }),
    setLibraryRailOpen: (open) => set({ libraryRailOpen: open, librarySheetOpen: open ? false : get().librarySheetOpen }),

    dismissFirstEditHint: () => {
      try {
        window.localStorage.setItem(HINT_STORAGE_KEY, "1");
      } catch {
        // ignore
      }
      set({ firstEditHintSeen: true });
    },

    addNode: (type, position) => {
      if (!editable() || !isValidNodeType(type)) return;
      const current = get();
      if (current.nodes.length >= MAX_NODES) {
        toast.error(`This workflow has reached the ${MAX_NODES}-node limit.`);
        return;
      }
      stopPlaybackIfActive();
      const state = get();
      const id = newNodeId(state.nodes);
      const node = createFlowNode(
        type,
        { x: clampPosition(position.x), y: clampPosition(position.y) },
        id,
      );
      applyCommit({ nodes: [...state.nodes, node] }, { selectNode: id, selectEdge: null, openDetails: true });
    },

    duplicateNode: (nodeId) => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      const source = state.nodes.find((node) => node.id === nodeId);
      if (!source) return;
      if (state.nodes.length >= MAX_NODES) {
        toast.error(`This workflow has reached the ${MAX_NODES}-node limit.`);
        return;
      }
      const id = newNodeId(state.nodes);
      const copy: FlowNode = {
        id,
        type: source.type,
        position: {
          x: clampPosition(source.position.x + 32),
          y: clampPosition(source.position.y + 40),
        },
        data: clone(source.data),
      };
      applyCommit({ nodes: [...state.nodes, copy] }, { selectNode: id, selectEdge: null });
    },

    updateNodeData: (nodeId, patch) => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      const node = state.nodes.find((item) => item.id === nodeId);
      if (!node) return;
      const nextData: FlowNodeData = { ...node.data, ...patch };
      if (JSON.stringify(nextData) === JSON.stringify(node.data)) return;
      const nodes = state.nodes.map((item) => (item.id === nodeId ? { ...item, data: nextData } : item));
      applyCommit({ nodes }, { historyMode: "grouped", selectNode: state.selectedNodeId, selectEdge: state.selectedEdgeId });
    },

    beginEditGroup: () => {
      if (!editable()) return;
      if (editGroupActive) return;
      editGroupActive = true;
      editGroupBase = snapshotOf(get());
      editGroupPushed = false;
    },

    endEditGroup: () => {
      endEditGroupInternal();
    },

    addBranch: (nodeId) => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      const node = state.nodes.find((item) => item.id === nodeId);
      if (!node || (node.type !== "conditional" && node.type !== "parallel")) return;
      const outputs = node.data.outputs ?? [];
      if (outputs.length >= MAX_OUTPUTS) {
        toast.error(`A branch step can have up to ${MAX_OUTPUTS} branches.`);
        return;
      }
      const used = new Set(outputs.map((output) => output.key));
      let index = 1;
      while (used.has(`branch_${index}`)) index += 1;
      const nextOutputs: FlowOutputSpec[] = [
        ...outputs,
        { key: `branch_${index}`, label: `Branch ${outputs.length + 1}`.slice(0, BRANCH_LABEL_MAX) },
      ];
      const nodes = state.nodes.map((item) =>
        item.id === nodeId ? { ...item, data: { ...item.data, outputs: nextOutputs } } : item,
      );
      applyCommit({ nodes }, { selectNode: nodeId, selectEdge: null });
    },

    removeBranch: (nodeId, key) => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      const node = state.nodes.find((item) => item.id === nodeId);
      if (!node || (node.type !== "conditional" && node.type !== "parallel")) return;
      const outputs = node.data.outputs ?? [];
      if (outputs.length <= MIN_OUTPUTS) {
        toast.error(`A branch step needs at least ${MIN_OUTPUTS} branches.`);
        return;
      }
      if (!outputs.some((output) => output.key === key)) return;
      const nextOutputs = outputs.filter((output) => output.key !== key);
      const nodes = state.nodes.map((item) =>
        item.id === nodeId ? { ...item, data: { ...item.data, outputs: nextOutputs } } : item,
      );
      const edges = state.edges.filter((edge) => !(edge.source === nodeId && edge.sourceHandle === key));
      const selectedEdgeRemoved = Boolean(state.selectedEdgeId && !edges.some((edge) => edge.id === state.selectedEdgeId));
      applyCommit(
        { nodes, edges },
        { selectNode: nodeId, selectEdge: selectedEdgeRemoved ? null : state.selectedEdgeId },
      );
    },

    moveNodeLive: (nodeId, position) => {
      const state = get();
      if (state.status !== "ready" || state.mode !== "edit" || state.conflictOpen) return;
      const nodes = state.nodes.map((node) =>
        node.id === nodeId
          ? { ...node, position: { x: clampPosition(position.x), y: clampPosition(position.y) } }
          : node,
      );
      set({ nodes });
    },

    beginNodeDrag: () => {
      if (!editable()) return;
      stopPlaybackIfActive();
      if (!dragSnapshot) dragSnapshot = snapshotOf(get());
    },

    endNodeDrag: (nodeId, position) => {
      const base = dragSnapshot;
      dragSnapshot = null;
      if (!editable()) return;
      const state = get();
      const exists = state.nodes.some((node) => node.id === nodeId);
      if (!exists) return;
      const nodes = state.nodes.map((node) =>
        node.id === nodeId
          ? { ...node, position: { x: clampPosition(position.x), y: clampPosition(position.y) } }
          : node,
      );
      const moved = base
        ? nodes.some((node) => {
            const before = base.nodes.find((item) => item.id === node.id);
            return !before || before.position.x !== node.position.x || before.position.y !== node.position.y;
          })
        : true;
      if (!moved) {
        set({ nodes });
        return;
      }
      applyCommit(
        { nodes },
        { snapshot: base ?? snapshotOf(state), selectNode: nodeId, selectEdge: null },
      );
    },

    connect: (candidate) => {
      if (!editable()) return false;
      stopPlaybackIfActive();
      const state = get();
      const check = canConnect(documentOf(state), {
        source: candidate.source,
        target: candidate.target,
        sourceHandle: candidate.sourceHandle ?? null,
        targetHandle: candidate.targetHandle ?? null,
      });
      if (!check.ok || !candidate.source || !candidate.target) {
        toast.error(check.reason ?? "That connection isn't allowed.");
        return false;
      }
      if (state.edges.length >= MAX_EDGES) {
        toast.error(`A workflow can have at most ${MAX_EDGES} connections.`);
        return false;
      }
      const sourceNode = state.nodes.find((node) => node.id === candidate.source);
      if (!sourceNode) return false;
      let sourceHandle: string | undefined;
      if (isBranchType(sourceNode.type)) {
        const normalized = normalizeSourceHandle(sourceNode, candidate.sourceHandle);
        if (!normalized.ok) {
          toast.error(normalized.reason);
          return false;
        }
        sourceHandle = normalized.sourceHandle;
      }
      const edge: FlowEdge = {
        id: newEdgeId(state.edges),
        source: candidate.source,
        target: candidate.target,
        ...(sourceHandle ? { sourceHandle } : {}),
      };
      applyCommit({ edges: [...state.edges, edge] }, { selectNode: state.selectedNodeId, selectEdge: null });
      return true;
    },

    deleteSelection: () => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      if (state.selectedNodeId) {
        const id = state.selectedNodeId;
        if (!state.nodes.some((node) => node.id === id)) return;
        const nodes = state.nodes.filter((node) => node.id !== id);
        const edges = state.edges.filter((edge) => edge.source !== id && edge.target !== id);
        applyCommit({ nodes, edges }, { selectNode: null, selectEdge: null });
        return;
      }
      if (state.selectedEdgeId) {
        const id = state.selectedEdgeId;
        if (!state.edges.some((edge) => edge.id === id)) return;
        applyCommit({ edges: state.edges.filter((edge) => edge.id !== id) }, { selectNode: null, selectEdge: null });
      }
    },

    autoArrange: () => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      if (state.nodes.length === 0) return;
      const laid = layoutFlow(
        {
          schemaVersion: FLOW_SCHEMA_VERSION,
          nodes: state.nodes.map((node) => ({ ...node, position: { x: 0, y: 0 } })),
          edges: state.edges,
        },
        { margin: 40 },
      );
      const positions = new Map(laid.nodes.map((node) => [node.id, node.position]));
      const nodes = state.nodes.map((node) => {
        const nextPosition = positions.get(node.id);
        return nextPosition ? { ...node, position: { x: Math.round(nextPosition.x), y: Math.round(nextPosition.y) } } : node;
      });
      applyCommit({ nodes }, { selectNode: state.selectedNodeId, selectEdge: state.selectedEdgeId, schedule: "immediate" });
      set({ fitSeq: get().fitSeq + 1 });
    },

    requestFit: () => set({ fitSeq: get().fitSeq + 1 }),

    undo: () => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      if (state.undoStack.length === 0) return;
      endEditGroupInternal();
      if (state.saveStatus === "error" && !inFlight) pendingMutation = null;
      const previous = state.undoStack[state.undoStack.length - 1];
      const current = snapshotOf(state);
      const nodes = clone(previous.nodes);
      const edges = clone(previous.edges);
      set({
        nodes,
        edges,
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack.slice(-(MAX_HISTORY - 1)), current],
        selectedNodeId: state.selectedNodeId && nodes.some((node) => node.id === state.selectedNodeId) ? state.selectedNodeId : null,
        selectedEdgeId: state.selectedEdgeId && edges.some((edge) => edge.id === state.selectedEdgeId) ? state.selectedEdgeId : null,
        dirty: true,
        saveStatus: inFlight ? "saving" : "dirty",
        saveError: null,
        validationOpen: false,
        validationIssues: [],
      });
      editCounter += 1;
      scheduleAutosave();
    },

    redo: () => {
      if (!editable()) return;
      stopPlaybackIfActive();
      const state = get();
      if (state.redoStack.length === 0) return;
      endEditGroupInternal();
      if (state.saveStatus === "error" && !inFlight) pendingMutation = null;
      const next = state.redoStack[state.redoStack.length - 1];
      const current = snapshotOf(state);
      const nodes = clone(next.nodes);
      const edges = clone(next.edges);
      set({
        nodes,
        edges,
        undoStack: [...state.undoStack.slice(-(MAX_HISTORY - 1)), current],
        redoStack: state.redoStack.slice(0, -1),
        selectedNodeId: state.selectedNodeId && nodes.some((node) => node.id === state.selectedNodeId) ? state.selectedNodeId : null,
        selectedEdgeId: state.selectedEdgeId && edges.some((edge) => edge.id === state.selectedEdgeId) ? state.selectedEdgeId : null,
        dirty: true,
        saveStatus: inFlight ? "saving" : "dirty",
        saveError: null,
        validationOpen: false,
        validationIssues: [],
      });
      editCounter += 1;
      scheduleAutosave();
    },

    flushSave,

    retrySave: () => {
      const state = get();
      if (state.saveStatus === "conflict" || state.conflictOpen) return;
      if (state.mode !== "edit" || state.status !== "ready") return;
      clearSaveTimers();
      retryCount = 0;
      void doSave(true);
    },

    switchMode: async (target) => {
      const initial = get();
      if (!initial.workspaceId || initial.status !== "ready" || initial.mode === target) return;
      stopPlaybackIfActive();

      if (target === "read") {
        try {
          await flushSave();
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Couldn't save changes. Try again.");
          return;
        }
        if (get().mode !== "edit") return;
        try {
          const result = await setWorkspaceMode(initial.workspaceId, "read");
          stopPlaybackNow();
          endEditGroupInternal();
          set({
            mode: result.mode,
            revision: result.revision,
            selectedNodeId: null,
            selectedEdgeId: null,
            undoStack: [],
            redoStack: [],
            dirty: false,
            saveStatus: "saved",
            saveError: null,
            conflictOpen: false,
            validationOpen: false,
            validationIssues: [],
            librarySheetOpen: false,
            libraryRailOpen: false,
            workspace: get().workspace ? { ...(get().workspace as WorkspaceDTO), mode: result.mode } : null,
          });
        } catch (error) {
          toast.error(error instanceof ApiError ? error.message : "Couldn't switch to Read Mode. Try again.");
        }
        return;
      }

      try {
        const result = await setWorkspaceMode(initial.workspaceId, "edit");
        if (result.revision !== initial.revision) {
          try {
            const [detail, conversation] = await Promise.all([
              getWorkspace(initial.workspaceId),
              getConversation(initial.workspaceId),
            ]);
            applyServerState(initial.workspaceId, detail, conversation, { keepTab: true });
          } catch (error) {
            toast.error(
              error instanceof ApiError
                ? error.message
                : "Couldn't load the latest version of this workflow. Try again.",
            );
          }
          return;
        }
        set({
          mode: "edit",
          revision: result.revision,
          saveStatus: "saved",
          saveError: null,
          undoStack: [],
          redoStack: [],
          conflictOpen: false,
          firstEditHintSeen: readHintSeen(),
          workspace: get().workspace ? { ...(get().workspace as WorkspaceDTO), mode: "edit" } : null,
        });
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : "Couldn't switch to Edit Mode. Try again.");
      }
    },

    applyProposal: async (proposalId) => {
      const initial = get();
      if (!initial.workspaceId) return;
      const target = initial.proposals.find((proposal) => proposal.id === proposalId);
      if (!target || target.status !== "pending") return;
      if (initial.mode === "edit" && (initial.dirty || initial.saveStatus === "error" || initial.saveStatus === "saving")) {
        try {
          await flushSave();
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Couldn't save changes before applying.");
          return;
        }
      }
      const latest = get();
      try {
        const result = await applyProposalApi(proposalId, latest.revision);
        stopPlaybackNow();
        endEditGroupInternal();
        clearSaveTimers();
        pendingMutation = null;
        editCounter += 1;
        const resProposal = result.proposal;
        set({
          nodes: clone(result.diagram.document.nodes),
          edges: clone(result.diagram.document.edges),
          revision: result.diagram.revision,
          lastSavedAt: result.diagram.updatedAt,
          dirty: false,
          saveStatus: "saved",
          saveError: null,
          undoStack: [],
          redoStack: [],
          selectedNodeId: null,
          selectedEdgeId: null,
          validationOpen: false,
          validationIssues: [],
          proposals: get().proposals.map((proposal) => (proposal.id === proposalId ? resProposal : proposal)),
          pendingProposalId:
            get().proposals.find((proposal) => proposal.id !== proposalId && proposal.status === "pending")?.id ?? null,
          workspace: get().workspace
            ? { ...(get().workspace as WorkspaceDTO), updatedAt: result.diagram.updatedAt }
            : null,
        });
        toast.success(`Diagram updated · v${result.diagram.revision}`);
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === "PROPOSAL_STALE") {
            const currentRevision = error.details?.currentRevision;
            if (typeof currentRevision === "number" && currentRevision !== get().revision) {
              set({ revision: currentRevision });
            }
            toast.error("This proposal is out of date. Ask the assistant to revise it.");
            return;
          }
          if (error.code === "PROPOSAL_NOT_PENDING" || error.code === "PROPOSAL_INVALID") {
            toast.error(error.message);
            await get().reloadWorkspace();
            return;
          }
          toast.error(error.message);
          return;
        }
        toast.error("Couldn't apply the proposal. Try again.");
      }
    },

    discardProposal: async (proposalId) => {
      try {
        const result = await discardProposalApi(proposalId);
        set({
          proposals: get().proposals.map((proposal) => (proposal.id === proposalId ? result.proposal : proposal)),
          pendingProposalId: get().proposals.find((proposal) => proposal.id !== proposalId && proposal.status === "pending")?.id ?? null,
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === "PROPOSAL_NOT_PENDING") {
          toast.error(error.message);
          await get().reloadWorkspace();
          return;
        }
        toast.error(error instanceof ApiError ? error.message : "Couldn't dismiss this proposal. Try again.");
      }
    },

    prefillComposer: (text) => {
      const workspaceId = get().workspaceId;
      set({
        composerPrefill: { text, seq: (get().composerPrefill?.seq ?? 0) + 1 },
        panelTab: "assistant",
        panelCollapsed: false,
      });
      persistPanelCollapsed(false);
      if (workspaceId && typeof window !== "undefined" && window.matchMedia("(max-width: 1279px)").matches) {
        set({ panelSheetOpen: true });
      }
    },

    requestRevision: () => {
      get().prefillComposer("Revise your last proposal against the current diagram.");
    },

    loadModels: async (force = false) => {
      const state = get();
      if (state.modelsLoading) return;
      if (state.modelsLoaded && !force) return;
      const requestSeq = modelsLoadSeq + 1;
      modelsLoadSeq = requestSeq;
      set({ modelsLoading: true, modelsError: null });
      try {
        const catalog = await getAiModels();
        if (modelsLoadSeq !== requestSeq) return;
        const current = get();
        const preferred = readStoredModel(current.workspaceId) || current.selectedModel;
        const selectedModel =
          catalog.provider === "mock"
            ? ""
            : chooseModel(
                catalog.models.map((model) => model.id),
                preferred,
                catalog.defaultModel,
              );
        set({
          aiProvider: catalog.provider,
          availableModels: catalog.models,
          aiDefaultModel: catalog.defaultModel,
          selectedModel,
          modelsLoading: false,
          modelsLoaded: true,
          modelsError: null,
        });
      } catch (error) {
        if (modelsLoadSeq !== requestSeq) return;
        const message =
          error instanceof ApiError ? error.message : "Couldn't load the model list. Try again.";
        set({ modelsLoading: false, modelsError: message });
      }
    },

    setSelectedModel: (modelId) => {
      const state = get();
      if (!state.availableModels.some((model) => model.id === modelId)) return;
      if (state.selectedModel === modelId) return;
      set({ selectedModel: modelId });
      persistSelectedModel(state.workspaceId, modelId);
    },

    sendChat: async (text) => {
      const trimmed = text.trim();
      const state = get();
      if (!trimmed || !state.workspaceId || state.chatStreaming) return;
      if (Array.from(trimmed).length > 4000) {
        toast.error("Messages can be up to 4,000 characters.");
        return;
      }
      const workspaceId = state.workspaceId;
      const generation = loadGeneration;
      const controller = new AbortController();
      chatAbort = controller;
      const clientMessageId = newClientId();
      set({ chatStreaming: true });

      const upsertMessage = (message: ChatMessage): void => {
        if (loadGeneration !== generation) return;
        set((current) => {
          const index = current.messages.findIndex((item) => item.id === message.id);
          if (index === -1) return { messages: [...current.messages, message] };
          const next = current.messages.slice();
          next[index] = message;
          return { messages: next };
        });
      };

      try {
        await sendChatMessage(workspaceId, {
          text: trimmed,
          clientMessageId,
          ...(state.selectedModel ? { model: state.selectedModel } : {}),
          signal: controller.signal,
          handlers: {
            onUserMessage: (message) => upsertMessage(message),
            onAssistantStart: (message) => upsertMessage(message),
            onToolUpdate: (message) => upsertMessage(message),
            onTextUpdate: (message) => upsertMessage(message),
            onProposalCreated: (payload) => {
              if (loadGeneration !== generation) return;
              set((current) => {
                const incoming = payload.proposal;
                const proposals = current.proposals.map((proposal) => {
                  if (proposal.id === incoming.id) return incoming;
                  if (incoming.status === "pending" && proposal.status === "pending") {
                    return {
                      ...proposal,
                      status: "superseded" as const,
                      resolvedAt: incoming.createdAt,
                    };
                  }
                  return proposal;
                });
                if (!proposals.some((proposal) => proposal.id === incoming.id)) proposals.push(incoming);
                const patch: Partial<WorkspaceStore> = {
                  proposals,
                  pendingProposalId: proposals.find((proposal) => proposal.status === "pending")?.id ?? null,
                };
                if (payload.applied && payload.diagram) {
                  endEditGroupInternal();
                  clearPlaybackTimers();
                  pendingMutation = null;
                  editCounter += 1;
                  const changedTitle = payload.title && payload.title !== current.title ? payload.title : null;
                  patch.nodes = clone(payload.diagram.document.nodes);
                  patch.edges = clone(payload.diagram.document.edges);
                  patch.revision = payload.diagram.revision;
                  patch.lastSavedAt = payload.diagram.updatedAt;
                  patch.dirty = false;
                  patch.saveStatus = "saved";
                  patch.saveError = null;
                  patch.undoStack = [];
                  patch.redoStack = [];
                  patch.selectedNodeId = null;
                  patch.selectedEdgeId = null;
                  patch.validationOpen = false;
                  patch.validationIssues = [];
                  patch.conflictOpen = false;
                  patch.playback = {
                    status: "idle",
                    runId: playbackRunCounter,
                    plan: null,
                    activeNodeId: null,
                    activeEdgeIds: [],
                    revealedNodeIds: [],
                    revealedEdgeIds: [],
                  };
                  patch.playbackAnnouncement = "";
                  if (changedTitle) {
                    patch.title = changedTitle;
                    patch.workspace = current.workspace
                      ? { ...current.workspace, title: changedTitle, updatedAt: payload.diagram.updatedAt }
                      : current.workspace;
                  }
                }
                return patch;
              });
              if (payload.applied && payload.diagram) {
                toast.success(`Diagram updated · v${payload.diagram.revision}`);
              }
            },
            onDone: (message) => {
              if (loadGeneration !== generation) return;
              if (message) upsertMessage(message);
              if (chatAbort === controller) chatAbort = null;
              set({ chatStreaming: false });
            },
            onError: (message, error) => {
              if (loadGeneration !== generation) return;
              if (message) upsertMessage(message);
              if (chatAbort === controller) chatAbort = null;
              set({ chatStreaming: false });
              toast.error(error.message);
            },
          },
        });
      } catch (error) {
        if (loadGeneration !== generation) return;
        if (chatAbort === controller) chatAbort = null;
        set({ chatStreaming: false });
        if (error instanceof ApiError) {
          if (error.status === 401) {
            set({ status: "unauthorized" });
            return;
          }
          toast.error(error.message);
        } else {
          toast.error("The assistant couldn't respond. Try again.");
        }
      }
    },

    stopChat: () => {
      chatAbort?.abort();
    },

    retryLastMessage: async () => {
      const state = get();
      if (state.chatStreaming) return;
      const lastUser = [...state.messages].reverse().find((message) => message.role === "user");
      if (!lastUser) return;
      const textPart = lastUser.parts.find((part) => part.type === "text");
      if (!textPart || textPart.type !== "text") return;
      await get().sendChat(textPart.text);
    },

    startPlayback: () => {
      const state = get();
      if (state.status !== "ready") return;
      stopPlaybackNow();
      endEditGroupInternal();
      const fresh = get();
      const doc = documentOf(fresh);
      const validation = validateFlowStrict(doc);
      if (!validation.ok) {
        const blocking = validation.issues.filter((issue) => issue.blocking !== false);
        set({
          validationIssues: blocking.length > 0 ? blocking : validation.issues,
          validationOpen: true,
        });
        return;
      }
      const plan = buildPlaybackPlan(doc);
      if (!plan) {
        set({
          validationIssues: validation.issues.length > 0 ? validation.issues : [{ code: "INVALID_DOCUMENT", message: "This flow can't be previewed yet." }],
          validationOpen: true,
        });
        return;
      }
      const runId = (playbackRunCounter += 1);
      set({
        selectedNodeId: null,
        selectedEdgeId: null,
        validationOpen: false,
        validationIssues: [],
        playback: {
          status: "playing",
          runId,
          plan,
          activeNodeId: null,
          activeEdgeIds: [],
          revealedNodeIds: [],
          revealedEdgeIds: [],
        },
        playbackAnnouncement: "Preview started.",
      });

      const timers: Array<ReturnType<typeof setTimeout>> = [];
      const nodesById = new Map(fresh.nodes.map((node) => [node.id, node]));
      const isCurrent = () => playbackRunCounter === runId && get().playback.status !== "idle";

      for (const nodeId of plan.order) {
        const run = plan.nodeRuns[nodeId];
        const node = nodesById.get(nodeId);
        const step = plan.stepNumber[nodeId] ?? 1;

        timers.push(
          setTimeout(() => {
            if (!isCurrent()) return;
            set((current) => {
              if (current.playback.runId !== runId || current.playback.status !== "playing") return {};
              return {
                selectedNodeId: nodeId,
                selectedEdgeId: null,
                playback: { ...current.playback, activeNodeId: nodeId },
                playbackAnnouncement: `Step ${step} of ${plan.order.length}: ${node?.data.title ?? "Step"}.`,
              };
            });
          }, run.startMs),
        );

        timers.push(
          setTimeout(() => {
            if (!isCurrent()) return;
            set((current) => {
              if (current.playback.runId !== runId) return {};
              const revealed = current.playback.revealedNodeIds.includes(nodeId)
                ? current.playback.revealedNodeIds
                : [...current.playback.revealedNodeIds, nodeId];
              return {
                playback: {
                  ...current.playback,
                  revealedNodeIds: revealed,
                },
              };
            });
          }, run.endMs),
        );
      }

      for (const edge of fresh.edges) {
        const run = plan.edgeRuns[edge.id];
        if (!run) continue;

        timers.push(
          setTimeout(() => {
            if (!isCurrent()) return;
            set((current) => {
              if (current.playback.runId !== runId || current.playback.status !== "playing") return {};
              const activeEdgeIds = current.playback.activeEdgeIds.includes(edge.id)
                ? current.playback.activeEdgeIds
                : [...current.playback.activeEdgeIds, edge.id];
              return { playback: { ...current.playback, activeEdgeIds } };
            });
          }, run.startMs),
        );

        timers.push(
          setTimeout(() => {
            if (!isCurrent()) return;
            set((current) => {
              if (current.playback.runId !== runId) return {};
              const revealed = current.playback.revealedEdgeIds.includes(edge.id)
                ? current.playback.revealedEdgeIds
                : [...current.playback.revealedEdgeIds, edge.id];
              return {
                playback: {
                  ...current.playback,
                  activeEdgeIds: current.playback.activeEdgeIds.filter((id) => id !== edge.id),
                  revealedEdgeIds: revealed,
                },
              };
            });
          }, run.endMs),
        );
      }

      timers.push(
        setTimeout(() => {
          const current = get();
          if (!isCurrent() || current.playback.runId !== runId || current.playback.plan === null) return;
          clearPlaybackTimers();
          set({
            playback: {
              ...current.playback,
              status: "complete",
              activeNodeId: null,
              activeEdgeIds: [],
            },
            playbackAnnouncement: `Preview complete. ${plan.order.length} steps visited.`,
          });
          const resetTimer = setTimeout(() => {
            const latest = get();
            if (latest.playback.runId === runId && latest.playback.status === "complete") {
              stopPlaybackNow();
            }
          }, 2500);
          playbackTimers = [resetTimer];
        }, plan.totalMs),
      );

      playbackTimers = timers;
    },

    stopPlayback: () => {
      stopPlaybackIfActive();
    },

    resetPlaybackIfComplete: () => {
      if (get().playback.status === "complete") stopPlaybackNow();
    },

    openValidation: (issues) => set({ validationOpen: true, validationIssues: issues }),
    closeValidation: () => set({ validationOpen: false }),
    setHelpOpen: (open) => set({ helpOpen: open }),

    closeConflict: () => {
      // Only reloading resolves a conflict; the modal stays until Reload is chosen.
    },
  };
});
