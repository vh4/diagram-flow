import type {
  AiModelCatalogResponse,
  ApplyProposalResponse,
  ChatMessage,
  ChatRequest,
  ConversationResponse,
  DiagramDTO,
  ProposalDTO,
  ProposalResolvedPayload,
  ProposalToolOutput,
  SaveDiagramResponse,
  TextPart,
  ToolPart,
  User,
  WorkspaceCreationSource,
  WorkspaceDetailResponse,
  WorkspaceDTO,
  WorkspaceMode,
  WorkspaceSummary,
} from "./types";
import type { FlowDocument } from "@wb/flow-core";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

function defaultMessageForStatus(status: number): string {
  if (status === 401) return "Your session has ended. Sign in again to continue.";
  if (status === 403) return "This request did not come from the app origin.";
  if (status === 404) return "Not found.";
  if (status === 429) return "Too many requests. Wait a moment and try again.";
  return "Something went wrong. Try again.";
}

function fallbackCodeForStatus(status: number): string {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "ORIGIN_REJECTED";
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  return "REQUEST_FAILED";
}

async function apiErrorFromResponse(res: Response): Promise<ApiError> {
  let payload: ErrorEnvelope | null = null;
  try {
    payload = (await res.json()) as ErrorEnvelope;
  } catch {
    payload = null;
  }
  const error = payload?.error;
  return new ApiError(
    res.status,
    error?.code ?? fallbackCodeForStatus(res.status),
    error?.message ?? defaultMessageForStatus(res.status),
    error?.details,
  );
}

function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function request(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, { credentials: "include", cache: "no-store", ...init });
}

const JSON_TIMEOUT_MS = 30_000;

async function jsonRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Accept", "application/json");
  const res = await request(path, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(JSON_TIMEOUT_MS),
  });
  if (!res.ok) throw await apiErrorFromResponse(res);
  return (await res.json()) as T;
}

function workspacePath(workspaceId: string, suffix = ""): string {
  return `/api/v1/workspaces/${encodeURIComponent(workspaceId)}${suffix}`;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export async function getSession(): Promise<{ user: User } | null> {
  const res = await request("/api/v1/me", {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) return null;
  if (!res.ok) throw await apiErrorFromResponse(res);
  const data = (await res.json()) as { user: User };
  return { user: data.user };
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

export async function getAiModels(): Promise<AiModelCatalogResponse> {
  return jsonRequest<AiModelCatalogResponse>("/api/v1/ai/models", { method: "GET" });
}

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

export async function listWorkspaces(): Promise<{ workspaces: WorkspaceSummary[] }> {
  return jsonRequest<{ workspaces: WorkspaceSummary[] }>("/api/v1/workspaces", { method: "GET" });
}

export async function createWorkspace(input: {
  creationSource: WorkspaceCreationSource;
  title?: string;
}): Promise<{ workspace: WorkspaceDTO; diagram: DiagramDTO; conversation: { id: string } }> {
  const body: { creationSource: WorkspaceCreationSource; title?: string } = {
    creationSource: input.creationSource,
  };
  if (input.title !== undefined) body.title = input.title;
  return jsonRequest("/api/v1/workspaces", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function getWorkspace(workspaceId: string): Promise<WorkspaceDetailResponse> {
  return jsonRequest<WorkspaceDetailResponse>(workspacePath(workspaceId), { method: "GET" });
}

export async function renameWorkspace(
  workspaceId: string,
  title: string,
): Promise<{ workspace: WorkspaceDTO }> {
  return jsonRequest<{ workspace: WorkspaceDTO }>(workspacePath(workspaceId), {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });
}

export async function setWorkspaceMode(
  workspaceId: string,
  mode: WorkspaceMode,
): Promise<{ mode: WorkspaceMode; revision: number; snapshotCreated: boolean }> {
  return jsonRequest(workspacePath(workspaceId, "/mode"), {
    method: "PUT",
    body: JSON.stringify({ mode }),
  });
}

export async function saveDiagram(
  workspaceId: string,
  input: { document: FlowDocument; baseRevision: number; clientMutationId: string },
): Promise<SaveDiagramResponse> {
  return jsonRequest<SaveDiagramResponse>(workspacePath(workspaceId, "/diagram"), {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function archiveWorkspace(workspaceId: string): Promise<void> {
  const res = await request(workspacePath(workspaceId), {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw await apiErrorFromResponse(res);
}

// ---------------------------------------------------------------------------
// Conversation and proposals
// ---------------------------------------------------------------------------

export async function getConversation(workspaceId: string): Promise<ConversationResponse> {
  return jsonRequest<ConversationResponse>(workspacePath(workspaceId, "/conversation"), {
    method: "GET",
  });
}

export async function applyProposal(
  proposalId: string,
  baseRevision: number,
): Promise<ApplyProposalResponse> {
  return jsonRequest<ApplyProposalResponse>(`/api/v1/proposals/${encodeURIComponent(proposalId)}/apply`, {
    method: "POST",
    body: JSON.stringify({ baseRevision }),
  });
}

export async function discardProposal(proposalId: string): Promise<{ proposal: ProposalDTO }> {
  return jsonRequest<{ proposal: ProposalDTO }>(
    `/api/v1/proposals/${encodeURIComponent(proposalId)}/discard`,
    { method: "POST", body: "{}" },
  );
}

// ---------------------------------------------------------------------------
// Assistant streaming (SSE)
// ---------------------------------------------------------------------------

type WireChunk =
  | { type: "start"; messageId: string }
  | { type: "data-user"; data?: { message?: ChatMessage } }
  | { type: "text-start"; id: string }
  | { type: "text-delta"; id: string; delta: string }
  | { type: "text-end"; id: string }
  | { type: "tool-input-start"; toolCallId: string; toolName?: string }
  | { type: "tool-input-available"; toolCallId: string; toolName?: string; input?: unknown }
  | { type: "tool-input-error"; toolCallId: string; toolName?: string; input?: unknown; errorText?: string }
  | { type: "tool-output-available"; toolCallId: string; output?: unknown }
  | { type: "tool-output-error"; toolCallId: string; errorText?: string }
  | { type: "tool-output-denied"; toolCallId: string }
  | { type: "data-proposal"; data?: ProposalResolvedPayload }
  | {
      type: "data-assistant-done";
      data?: { message?: ChatMessage; proposal?: ProposalDTO; applied?: boolean };
    }
  | {
      type: "data-assistant-error";
      data?: { message?: ChatMessage; code?: string; errorText?: string };
    };

function extractEventData(block: string): string | null {
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
  }
  return dataLines.length > 0 ? dataLines.join("\n") : null;
}

export async function sendChatMessage(workspaceId: string, requestInput: ChatRequest): Promise<void> {
  const { text, clientMessageId, model, handlers: cb, signal } = requestInput;
  const trimmed = text.trim();
  if (trimmed.length === 0 || Array.from(trimmed).length > 4000) {
    throw new ApiError(422, "VALIDATION_ERROR", "Messages must be between 1 and 4,000 characters.");
  }
  const trimmedModel = model?.trim();

  let res: Response;
  try {
    res = await request(workspacePath(workspaceId, "/chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        clientMessageId,
        text: trimmed,
        ...(trimmedModel ? { model: trimmedModel } : {}),
      }),
      signal,
    });
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      cb.onDone?.(null, {});
      return;
    }
    throw new ApiError(503, "NETWORK_ERROR", "We couldn't reach the assistant. Check your connection and try again.");
  }

  if (!res.ok) {
    throw await apiErrorFromResponse(res);
  }
  if (!res.body) {
    throw new ApiError(502, "AI_PROVIDER_ERROR", "The assistant couldn't respond. Try again.");
  }

  let assistant: ChatMessage | null = null;
  let assistantAnnounced = false;
  let finalProposal: ProposalDTO | undefined;
  let applied = false;
  let terminal = false;
  const textParts = new Map<string, TextPart>();
  const toolParts = new Map<string, ToolPart>();

  const snapshot = (): ChatMessage => JSON.parse(JSON.stringify(assistant)) as ChatMessage;

  const announceAssistant = (): void => {
    if (!assistant || assistantAnnounced) return;
    assistantAnnounced = true;
    cb.onAssistantStart?.(snapshot());
  };

  const emitText = (): void => {
    if (!assistant) return;
    announceAssistant();
    cb.onTextUpdate?.(snapshot());
  };

  const emitTool = (): void => {
    if (!assistant) return;
    announceAssistant();
    cb.onToolUpdate?.(snapshot());
  };

  const ensureToolPart = (toolCallId: string): ToolPart | undefined => {
    if (!assistant) return undefined;
    let part = toolParts.get(toolCallId);
    if (!part) {
      part = { type: "tool-proposeFlow", toolCallId, state: "input-streaming" };
      toolParts.set(toolCallId, part);
      assistant.parts.push(part);
    }
    return part;
  };

  const handleChunk = (chunk: WireChunk): void => {
    switch (chunk.type) {
      case "start": {
        if (assistant) break;
        assistant = {
          id: chunk.messageId,
          role: "assistant",
          parts: [],
          metadata: { status: "streaming", createdAt: new Date().toISOString(), errorCode: null },
        };
        break;
      }
      case "data-user": {
        const message = chunk.data?.message;
        if (message) {
          cb.onUserMessage?.(message);
          if (assistant && !assistantAnnounced) {
            assistantAnnounced = true;
            cb.onAssistantStart?.(snapshot());
          }
        }
        break;
      }
      case "text-start": {
        if (!assistant || textParts.has(chunk.id)) break;
        const part: TextPart = { type: "text", text: "" };
        textParts.set(chunk.id, part);
        assistant.parts.push(part);
        emitText();
        break;
      }
      case "text-delta": {
        if (!assistant) break;
        let part = textParts.get(chunk.id);
        if (!part) {
          part = { type: "text", text: "" };
          textParts.set(chunk.id, part);
          assistant.parts.push(part);
        }
        part.text += chunk.delta;
        emitText();
        break;
      }
      case "text-end":
        break;
      case "tool-input-start": {
        if (!assistant || toolParts.has(chunk.toolCallId)) break;
        ensureToolPart(chunk.toolCallId);
        emitTool();
        break;
      }
      case "tool-input-available": {
        const part = ensureToolPart(chunk.toolCallId);
        if (!part) break;
        part.state = "input-available";
        part.input = chunk.input;
        emitTool();
        break;
      }
      case "tool-input-error": {
        const part = toolParts.get(chunk.toolCallId);
        if (!part) break;
        part.state = "output-error";
        part.input = chunk.input;
        emitTool();
        break;
      }
      case "tool-output-available": {
        const part = toolParts.get(chunk.toolCallId);
        if (!part) break;
        part.state = "output-available";
        part.output = chunk.output as ProposalToolOutput;
        emitTool();
        break;
      }
      case "tool-output-error":
      case "tool-output-denied": {
        const part = toolParts.get(chunk.toolCallId);
        if (!part) break;
        part.state = "output-error";
        emitTool();
        break;
      }
      case "data-proposal": {
        const data = chunk.data;
        if (!data?.proposal) break;
        finalProposal = data.proposal;
        applied = Boolean(data.applied);
        cb.onProposalCreated?.(data);
        break;
      }
      case "data-assistant-done": {
        const data = chunk.data;
        terminal = true;
        if (data?.proposal) finalProposal = data.proposal;
        if (typeof data?.applied === "boolean") applied = data.applied;
        const message =
          data?.message ??
          (assistant
            ? { ...snapshot(), metadata: { ...assistant.metadata, status: "complete" as const } }
            : null);
        cb.onDone?.(message, { proposal: finalProposal, applied });
        break;
      }
      case "data-assistant-error": {
        const data = chunk.data;
        terminal = true;
        const code = data?.code ?? "AI_PROVIDER_ERROR";
        const message =
          data?.message ??
          (assistant
            ? {
                ...snapshot(),
                metadata: { ...assistant.metadata, status: "error" as const, errorCode: code },
              }
            : null);
        cb.onError?.(message, {
          code,
          message: data?.errorText ?? "The assistant couldn't finish that response. Try again.",
        });
        break;
      }
      default:
        break;
    }
  };

  const processBlock = (block: string): void => {
    const payload = extractEventData(block);
    if (payload === null || payload === "[DONE]") return;
    let chunk: WireChunk;
    try {
      chunk = JSON.parse(payload) as WireChunk;
    } catch {
      return;
    }
    handleChunk(chunk);
  };

  const finishAborted = (): void => {
    if (assistant) {
      assistant.metadata.status = "cancelled";
      assistant.metadata.errorCode = null;
      cb.onDone?.(snapshot(), { proposal: finalProposal, applied });
    } else {
      cb.onDone?.(null, { proposal: finalProposal, applied });
    }
  };

  const failStream = (): void => {
    if (terminal) return;
    terminal = true;
    if (assistant) {
      assistant.metadata.status = "error";
      assistant.metadata.errorCode = "AI_PROVIDER_ERROR";
      cb.onError?.(snapshot(), {
        code: "AI_PROVIDER_ERROR",
        message: "The assistant couldn't finish that response. Try again.",
      });
      return;
    }
    throw new ApiError(502, "AI_PROVIDER_ERROR", "The assistant couldn't respond. Try again.");
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let match = /\r?\n\r?\n/.exec(buffer);
      while (match) {
        const block = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        processBlock(block);
        if (signal?.aborted) {
          finishAborted();
          return;
        }
        match = /\r?\n\r?\n/.exec(buffer);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim().length > 0) processBlock(buffer);
    if (signal?.aborted) {
      finishAborted();
      return;
    }
    if (!terminal) {
      failStream();
    }
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      finishAborted();
      return;
    }
    failStream();
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be closed.
    }
  }
}
