"use client";

import { create } from "zustand";
import { toast } from "sonner";
import { PRD_MAX_CHAT_PROMPT_CHARS, type PrdSectionKey } from "@wb/prd-core";
import { ApiError, getAiModels } from "@/lib/api/client";
import {
  applyPrdProposal as applyPrdProposalApi,
  discardPrdProposal as discardPrdProposalApi,
  getPrdConversation,
  getPrdProject,
  renamePrdProject as renamePrdProjectApi,
  streamPrdChat,
} from "@/lib/api/prd-client";
import type {
  AiModelOption,
  AiProvider,
} from "@/lib/api/types";
import type {
  PrdChatMessageDTO,
  PrdConversationResponse,
  PrdDocumentDTO,
  PrdProjectDetailResponse,
  PrdProjectDTO,
  PrdProposalDTO,
  PrdProposalResolvedPayload,
} from "@/lib/api/prd-types";
import { newClientId } from "@/lib/utils";

export type PrdLoadStatus = "idle" | "loading" | "ready" | "not_found" | "unauthorized" | "error";
export type PrdGenerationStage = "idle" | "drafting" | "applying";
export type PrdScrollTarget = "cover" | PrdSectionKey;
export type PrdPrefillMode = "replace" | "ifEmpty";

export interface PrdProposalFlag {
  applying?: boolean;
  discarding?: boolean;
  stale?: boolean;
  invalid?: boolean;
}

export interface PrdAppliedEvent {
  revision: number;
  kind: "initial" | "revision";
  seq: number;
}

export interface PrdComposerPrefill {
  text: string;
  seq: number;
  mode: PrdPrefillMode;
}

export interface PrdChatError {
  message: string;
  retryAfterSeconds?: number;
  quota?: string;
  limit?: number;
}

export interface PrdWorkspaceStore {
  projectId: string | null;
  status: PrdLoadStatus;
  loadError: string | null;
  project: PrdProjectDTO | null;
  document: PrdDocumentDTO | null;
  messages: PrdChatMessageDTO[];
  proposals: Record<string, PrdProposalDTO>;
  proposalFlags: Record<string, PrdProposalFlag>;
  pendingProposalId: string | null;
  streaming: boolean;
  generationStage: PrdGenerationStage;
  abortController: AbortController | null;
  mobileChatOpen: boolean;
  chatError: PrdChatError | null;
  composerPrefill: PrdComposerPrefill | null;
  lastAppliedEvent: PrdAppliedEvent | null;
  scrollRequest: { target: PrdScrollTarget; seq: number } | null;

  aiProvider: AiProvider | null;
  availableModels: AiModelOption[];
  aiDefaultModel: string;
  selectedModel: string;
  modelsLoading: boolean;
  modelsLoaded: boolean;
  modelsError: string | null;

  load: (projectId: string) => Promise<void>;
  reconcileFromServer: () => Promise<void>;
  reset: () => void;
  sendMessage: (text: string) => Promise<void>;
  stopStreaming: () => void;
  applyProposal: (proposalId: string) => Promise<void>;
  discardProposal: (proposalId: string) => Promise<void>;
  renameProject: (title: string) => Promise<boolean>;
  setMobileChatOpen: (open: boolean) => void;
  prefillComposer: (text: string, mode?: PrdPrefillMode) => void;
  requestScroll: (target: PrdScrollTarget) => void;
  clearChatError: () => void;
  loadModels: (force?: boolean) => Promise<void>;
  setSelectedModel: (modelId: string) => void;
}

let loadToken = 0;
let chatAbort: AbortController | null = null;
let appliedSeq = 0;
let prefillSeq = 0;
let scrollSeq = 0;
let modelsLoadSeq = 0;

const MODEL_STORAGE_KEY = "wb.selectedModel";

function readStoredModel(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(MODEL_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function persistSelectedModel(modelId: string): void {
  if (typeof window === "undefined") return;
  try {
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

function selectedModelForCatalog(
  existing: {
    modelsLoaded: boolean;
    aiProvider: AiProvider | null;
    availableModels: AiModelOption[];
    aiDefaultModel: string;
  },
  preferred: string,
): string {
  if (!existing.modelsLoaded) return preferred;
  if (existing.aiProvider === "mock" || existing.availableModels.length === 0) return "";
  return chooseModel(
    existing.availableModels.map((model) => model.id),
    preferred,
    existing.aiDefaultModel,
  );
}

const INITIAL = {
  projectId: null as string | null,
  status: "idle" as PrdLoadStatus,
  loadError: null as string | null,
  project: null as PrdProjectDTO | null,
  document: null as PrdDocumentDTO | null,
  messages: [] as PrdChatMessageDTO[],
  proposals: {} as Record<string, PrdProposalDTO>,
  proposalFlags: {} as Record<string, PrdProposalFlag>,
  pendingProposalId: null as string | null,
  streaming: false,
  generationStage: "idle" as PrdGenerationStage,
  abortController: null as AbortController | null,
  mobileChatOpen: false,
  chatError: null as PrdChatError | null,
  composerPrefill: null as PrdComposerPrefill | null,
  lastAppliedEvent: null as PrdAppliedEvent | null,
  scrollRequest: null as { target: PrdScrollTarget; seq: number } | null,
  aiProvider: null as AiProvider | null,
  availableModels: [] as AiModelOption[],
  aiDefaultModel: "",
  selectedModel: "",
  modelsLoading: false,
  modelsLoaded: false,
  modelsError: null as string | null,
};

function mapProposals(list: PrdProposalDTO[]): Record<string, PrdProposalDTO> {
  const record: Record<string, PrdProposalDTO> = {};
  for (const proposal of list) record[proposal.id] = proposal;
  return record;
}

function latestPendingId(proposals: Record<string, PrdProposalDTO>): string | null {
  let best: PrdProposalDTO | null = null;
  for (const proposal of Object.values(proposals)) {
    if (proposal.status !== "pending") continue;
    if (!best || proposal.createdAt > best.createdAt) best = proposal;
  }
  return best?.id ?? null;
}

function upsertMessage(
  messages: PrdChatMessageDTO[],
  incoming: PrdChatMessageDTO,
  optimisticClientId?: string,
): PrdChatMessageDTO[] {
  let index = messages.findIndex((item) => item.id === incoming.id);
  if (index === -1 && optimisticClientId) {
    index = messages.findIndex(
      (item) =>
        item.role === "user" &&
        item.id.startsWith("pending-") &&
        item.metadata.clientMessageId === optimisticClientId,
    );
  }
  if (index === -1 && incoming.role === "user" && incoming.metadata.clientMessageId) {
    index = messages.findIndex(
      (item) =>
        item.role === "user" &&
        item.metadata.clientMessageId === incoming.metadata.clientMessageId &&
        item.id.startsWith("pending-"),
    );
  }
  if (index === -1) return [...messages, incoming];
  const next = messages.slice();
  next[index] = incoming;
  return next;
}

async function fetchAuthoritative(
  projectId: string,
): Promise<{ detail: PrdProjectDetailResponse; conversation: PrdConversationResponse }> {
  const [detail, conversation] = await Promise.all([getPrdProject(projectId), getPrdConversation(projectId)]);
  return { detail, conversation };
}

function supersedeOtherPending(
  proposals: Record<string, PrdProposalDTO>,
  keepId: string,
  resolvedAt: string,
  flags: Record<string, PrdProposalFlag>,
): { proposals: Record<string, PrdProposalDTO>; flags: Record<string, PrdProposalFlag> } {
  const nextProposals = { ...proposals };
  const nextFlags = { ...flags };
  for (const [id, proposal] of Object.entries(nextProposals)) {
    if (id !== keepId && proposal.status === "pending") {
      nextProposals[id] = { ...proposal, status: "superseded", resolvedAt };
      delete nextFlags[id];
    }
  }
  return { proposals: nextProposals, flags: nextFlags };
}

export const usePrdWorkspaceStore = create<PrdWorkspaceStore>()((set, get) => ({
  ...INITIAL,

  load: async (projectId) => {
    const token = ++loadToken;
    chatAbort?.abort();
    chatAbort = null;
    const existingModels = get();
    const stored = readStoredModel();
    set({
      ...INITIAL,
      aiProvider: existingModels.aiProvider,
      availableModels: existingModels.availableModels,
      aiDefaultModel: existingModels.aiDefaultModel,
      selectedModel: selectedModelForCatalog(existingModels, stored),
      modelsLoading: existingModels.modelsLoading,
      modelsLoaded: existingModels.modelsLoaded,
      modelsError: existingModels.modelsError,
      projectId,
      status: "loading",
    });
    try {
      const { detail, conversation } = await fetchAuthoritative(projectId);
      if (token !== loadToken) return;
      const proposals = mapProposals(conversation.proposals);
      if (detail.pendingProposal && !proposals[detail.pendingProposal.id]) {
        proposals[detail.pendingProposal.id] = detail.pendingProposal;
      }
      const pendingProposalId =
        detail.pendingProposal?.id ?? latestPendingId(proposals);
      set({
        status: "ready",
        project: detail.project,
        document: detail.document,
        messages: conversation.messages,
        proposals,
        pendingProposalId,
        streaming: false,
        generationStage: "idle",
        chatError: null,
        loadError: null,
      });
    } catch (error) {
      if (token !== loadToken) return;
      if (error instanceof ApiError) {
        if (error.status === 401) {
          set({ status: "unauthorized" });
          return;
        }
        if (error.status === 404) {
          set({ status: "not_found" });
          return;
        }
      }
      set({
        status: "error",
        loadError: "We couldn't load this PRD project. Check your connection and try again.",
      });
    }
  },

  reconcileFromServer: async () => {
    const projectId = get().projectId;
    if (!projectId) return;
    const token = loadToken;
    try {
      const { detail, conversation } = await fetchAuthoritative(projectId);
      if (token !== loadToken || get().projectId !== projectId) return;
      set((current) => {
        const proposals = mapProposals(conversation.proposals);
        if (detail.pendingProposal && !proposals[detail.pendingProposal.id]) {
          proposals[detail.pendingProposal.id] = detail.pendingProposal;
        }
        const flags = { ...current.proposalFlags };
        for (const id of Object.keys(flags)) {
          if (!proposals[id]) delete flags[id];
        }
        return {
          project: detail.project,
          document: detail.document,
          messages: conversation.messages,
          proposals,
          proposalFlags: flags,
          pendingProposalId: detail.pendingProposal?.id ?? latestPendingId(proposals),
          status: "ready",
          loadError: null,
        };
      });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) set({ status: "unauthorized" });
        else if (error.status === 404) set({ status: "not_found" });
      }
    }
  },

  reset: () => {
    loadToken += 1;
    modelsLoadSeq += 1;
    chatAbort?.abort();
    chatAbort = null;
    set({ ...INITIAL });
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
      const preferred = readStoredModel() || current.selectedModel;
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
    persistSelectedModel(modelId);
  },

  sendMessage: async (text) => {
    const trimmed = text.trim();
    const initial = get();
    if (!trimmed || !initial.projectId || initial.streaming) return;
    if (Array.from(trimmed).length > PRD_MAX_CHAT_PROMPT_CHARS) {
      toast.error("Messages can be up to 4,000 characters.");
      return;
    }
    const projectId = initial.projectId;
    const token = loadToken;
    const clientMessageId = newClientId();
    const controller = new AbortController();
    chatAbort = controller;
    const optimistic: PrdChatMessageDTO = {
      id: `pending-${clientMessageId}`,
      role: "user",
      parts: [{ type: "text", text: trimmed }],
      metadata: {
        status: "complete",
        createdAt: new Date().toISOString(),
        errorCode: null,
        clientMessageId,
      },
    };
    set({
      streaming: true,
      generationStage: "drafting",
      chatError: null,
      abortController: controller,
      messages: [...initial.messages, optimistic],
    });

    const upsert = (message: PrdChatMessageDTO): void => {
      if (token !== loadToken) return;
      set((current) => ({
        messages: upsertMessage(current.messages, message, clientMessageId),
      }));
    };

    try {
      await streamPrdChat(projectId, {
        text: trimmed,
        clientMessageId,
        ...(initial.selectedModel ? { model: initial.selectedModel } : {}),
        signal: controller.signal,
        handlers: {
          onUserMessage: (message) => upsert(message),
          onAssistantStart: (message) => upsert(message),
          onTextUpdate: (message) => upsert(message),
          onToolUpdate: (message) => upsert(message),
          onProposalCreated: (payload: PrdProposalResolvedPayload) => {
            if (token !== loadToken) return;
            const incoming = payload.proposal;
            set((current) => {
              let proposals = { ...current.proposals, [incoming.id]: incoming };
              let flags = { ...current.proposalFlags };
              if (incoming.status === "pending") {
                const superseded = supersedeOtherPending(
                  proposals,
                  incoming.id,
                  incoming.createdAt,
                  flags,
                );
                proposals = superseded.proposals;
                flags = superseded.flags;
              }
              const patch: Partial<PrdWorkspaceStore> = {
                proposals,
                proposalFlags: flags,
                pendingProposalId: latestPendingId(proposals),
              };
              if (payload.applied && payload.document) {
                const appliedCleanup = supersedeOtherPending(
                  proposals,
                  incoming.id,
                  incoming.createdAt,
                  flags,
                );
                patch.proposals = appliedCleanup.proposals;
                patch.proposalFlags = appliedCleanup.flags;
                patch.pendingProposalId = latestPendingId(appliedCleanup.proposals);
                patch.document = payload.document;
                patch.lastAppliedEvent = {
                  revision: payload.document.revision,
                  kind: payload.document.revision === 1 ? "initial" : "revision",
                  seq: ++appliedSeq,
                };
                if (payload.title && current.project) {
                  patch.project = {
                    ...current.project,
                    title: payload.title,
                    updatedAt: payload.document.updatedAt,
                  };
                } else if (current.project) {
                  patch.project = { ...current.project, updatedAt: payload.document.updatedAt };
                }
              }
              return patch;
            });
            if (payload.applied && payload.document) {
              const revision = payload.document.revision;
              toast.success(
                revision === 1 ? "PRD ready — revision 1 applied" : `Revision ${revision} applied`,
              );
            } else if (incoming.status === "pending") {
              toast.info("Proposal ready", {
                description: "Your current document is unchanged until you apply.",
              });
            }
          },
          onDone: (message, context) => {
            if (token !== loadToken) return;
            if (chatAbort === controller) chatAbort = null;
            set((current) => {
              const messages = message ? upsertMessage(current.messages, message, clientMessageId) : current.messages;
              let proposals = current.proposals;
              if (context.proposal && proposals[context.proposal.id]) {
                // Keep the terminal proposal status already received via data-proposal.
                proposals = proposals;
              }
              return {
                messages,
                proposals,
                streaming: false,
                generationStage: "idle",
                abortController: null,
              };
            });
          },
          onError: (message, error) => {
            if (token !== loadToken) return;
            if (chatAbort === controller) chatAbort = null;
            set((current) => ({
              messages: message ? upsertMessage(current.messages, message, clientMessageId) : current.messages,
              streaming: false,
              generationStage: "idle",
              abortController: null,
              chatError: message ? current.chatError : { message: error.message },
            }));
            toast.error(error.message);
          },
        },
      });
    } catch (error) {
      if (token !== loadToken) return;
      if (chatAbort === controller) chatAbort = null;
      if (error instanceof ApiError) {
        if (error.status === 401) {
          set({ streaming: false, generationStage: "idle", abortController: null, status: "unauthorized" });
          return;
        }
        if (error.status === 404) {
          set({ streaming: false, generationStage: "idle", abortController: null, status: "not_found" });
          return;
        }
        if (error.code === "NETWORK_ERROR") {
          set((current) => ({
            streaming: false,
            generationStage: "idle",
            abortController: null,
            chatError: { message: error.message },
          }));
          await get().reconcileFromServer();
          return;
        }
        const retryAfterSeconds =
          typeof error.details?.retryAfterSeconds === "number"
            ? error.details.retryAfterSeconds
            : undefined;
        const quota = typeof error.details?.quota === "string" ? error.details.quota : undefined;
        const limit = typeof error.details?.limit === "number" ? error.details.limit : undefined;
        set((current) => ({
          streaming: false,
          generationStage: "idle",
          abortController: null,
          messages: current.messages.filter((item) => item.id !== optimistic.id),
          chatError: {
            message: error.message,
            ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
            ...(quota !== undefined ? { quota } : {}),
            ...(limit !== undefined ? { limit } : {}),
          },
        }));
        if (error.code === "CHAT_IN_PROGRESS" || error.code === "DUPLICATE_MESSAGE") {
          await get().reconcileFromServer();
          return;
        }
        if (error.status === 429) {
          get().prefillComposer(trimmed, "ifEmpty");
          return;
        }
        get().prefillComposer(trimmed, "ifEmpty");
        toast.error(error.message);
        return;
      }
      set((current) => ({
        streaming: false,
        generationStage: "idle",
        abortController: null,
        messages: current.messages.filter((item) => item.id !== optimistic.id),
        chatError: { message: "The assistant couldn't respond. Try again." },
      }));
      get().prefillComposer(trimmed, "ifEmpty");
    }
  },

  stopStreaming: () => {
    get().abortController?.abort();
  },

  applyProposal: async (proposalId) => {
    const initial = get();
    if (!initial.projectId) return;
    const proposal = initial.proposals[proposalId];
    if (!proposal || proposal.status !== "pending") return;
    const flag = initial.proposalFlags[proposalId];
    if (flag?.applying || flag?.discarding || flag?.stale) return;
    const token = loadToken;
    set((current) => ({
      proposalFlags: { ...current.proposalFlags, [proposalId]: { ...current.proposalFlags[proposalId], applying: true } },
    }));
    try {
      const result = await applyPrdProposalApi(initial.projectId, proposalId, proposal.baseRevision);
      if (token !== loadToken) return;
      set((current) => {
        let proposals = { ...current.proposals, [proposalId]: result.proposal };
        let flags = { ...current.proposalFlags };
        delete flags[proposalId];
        const superseded = supersedeOtherPending(
          proposals,
          proposalId,
          result.proposal.resolvedAt ?? new Date().toISOString(),
          flags,
        );
        proposals = superseded.proposals;
        flags = superseded.flags;
        return {
          proposals,
          proposalFlags: flags,
          pendingProposalId: latestPendingId(proposals),
          document: result.document,
          project: current.project
            ? { ...current.project, updatedAt: result.document.updatedAt }
            : current.project,
          lastAppliedEvent: {
            revision: result.document.revision,
            kind: "revision",
            seq: ++appliedSeq,
          },
        };
      });
      toast.success(`Revision ${result.document.revision} applied`);
    } catch (error) {
      if (token !== loadToken) return;
      set((current) => {
        const flags = { ...current.proposalFlags };
        const existing = { ...(flags[proposalId] ?? {}) };
        delete existing.applying;
        flags[proposalId] = existing;
        return { proposalFlags: flags };
      });
      if (error instanceof ApiError) {
        if (error.status === 401) {
          set({ status: "unauthorized" });
          return;
        }
        if (error.code === "PROPOSAL_STALE") {
          set((current) => ({
            proposalFlags: { ...current.proposalFlags, [proposalId]: { ...current.proposalFlags[proposalId], stale: true } },
          }));
          await get().reconcileFromServer();
          toast.error("This proposal is out of date because the document changed. Discard it and ask again.");
          return;
        }
        if (error.code === "PROPOSAL_NOT_PENDING") {
          toast.error(error.message);
          await get().reconcileFromServer();
          return;
        }
        if (error.code === "PROPOSAL_INVALID") {
          set((current) => ({
            proposalFlags: { ...current.proposalFlags, [proposalId]: { ...current.proposalFlags[proposalId], invalid: true } },
          }));
          toast.error("This proposal couldn't be validated. Ask the assistant to try again.");
          return;
        }
        if (error.status === 404) {
          toast.error("This proposal is no longer available.");
          await get().reconcileFromServer();
          return;
        }
        toast.error(error.message);
        return;
      }
      toast.error("Couldn't apply the proposal. Try again.");
    }
  },

  discardProposal: async (proposalId) => {
    const initial = get();
    if (!initial.projectId) return;
    const flag = initial.proposalFlags[proposalId];
    if (flag?.applying || flag?.discarding) return;
    const token = loadToken;
    set((current) => ({
      proposalFlags: { ...current.proposalFlags, [proposalId]: { ...current.proposalFlags[proposalId], discarding: true } },
    }));
    try {
      const result = await discardPrdProposalApi(initial.projectId, proposalId);
      if (token !== loadToken) return;
      set((current) => {
        const proposals = { ...current.proposals, [proposalId]: result.proposal };
        const flags = { ...current.proposalFlags };
        delete flags[proposalId];
        return {
          proposals,
          proposalFlags: flags,
          pendingProposalId: latestPendingId(proposals),
        };
      });
      toast.success("Proposal discarded");
    } catch (error) {
      if (token !== loadToken) return;
      set((current) => {
        const flags = { ...current.proposalFlags };
        const existing = { ...(flags[proposalId] ?? {}) };
        delete existing.discarding;
        flags[proposalId] = existing;
        return { proposalFlags: flags };
      });
      if (error instanceof ApiError) {
        if (error.status === 401) {
          set({ status: "unauthorized" });
          return;
        }
        if (error.code === "PROPOSAL_NOT_PENDING" || error.status === 404) {
          toast.error(error.message);
          await get().reconcileFromServer();
          return;
        }
        toast.error(error.message);
        return;
      }
      toast.error("Couldn't discard this proposal. Try again.");
    }
  },

  renameProject: async (title) => {
    const initial = get();
    if (!initial.projectId) return false;
    try {
      const result = await renamePrdProjectApi(initial.projectId, title);
      if (get().projectId !== initial.projectId) return true;
      set((current) => ({
        project: current.project
          ? { ...current.project, title: result.project.title, updatedAt: result.project.updatedAt }
          : result.project,
      }));
      return true;
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          set({ status: "unauthorized" });
          return false;
        }
        toast.error(error.message);
        return false;
      }
      toast.error("Couldn't rename this project. Try again.");
      return false;
    }
  },

  setMobileChatOpen: (open) => set({ mobileChatOpen: open }),

  prefillComposer: (text, mode = "replace") => {
    set({
      composerPrefill: { text, seq: ++prefillSeq, mode },
    });
  },

  requestScroll: (target) => {
    set({ scrollRequest: { target, seq: ++scrollSeq } });
  },

  clearChatError: () => set({ chatError: null }),
}));
