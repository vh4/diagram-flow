import {
  PRD_MAX_CHAT_PROMPT_CHARS,
  sanitizeAskClarifyingQuestionsInput,
} from "@wb/prd-core";
import { ApiError } from "./client";
import type {
  PrdApplyProposalResponse,
  PrdChatMessageDTO,
  PrdChatMessagePart,
  PrdChatRequest,
  PrdClarifyingQuestionsPart,
  PrdConversationResponse,
  PrdCreateProjectResponse,
  PrdDiscardProposalResponse,
  PrdProjectDetailResponse,
  PrdProjectSummaryDTO,
  PrdProposalDTO,
  PrdProposalResolvedPayload,
  PrdProposalToolOutput,
  PrdToolProposalPart,
} from "./prd-types";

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
  const details = error?.details ? { ...error.details } : undefined;
  if (res.status === 429 && details && details.retryAfterSeconds === undefined) {
    const header = res.headers.get("Retry-After");
    const parsed = header ? Number(header) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) details.retryAfterSeconds = parsed;
  }
  return new ApiError(
    res.status,
    error?.code ?? fallbackCodeForStatus(res.status),
    error?.message ?? defaultMessageForStatus(res.status),
    details,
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

function projectPath(projectId: string, suffix = ""): string {
  return `/api/v1/prd-projects/${encodeURIComponent(projectId)}${suffix}`;
}

export async function listPrdProjects(): Promise<{ projects: PrdProjectSummaryDTO[] }> {
  return jsonRequest<{ projects: PrdProjectSummaryDTO[] }>("/api/v1/prd-projects", { method: "GET" });
}

export async function createPrdProject(input?: { title?: string }): Promise<PrdCreateProjectResponse> {
  const body: { title?: string } = {};
  if (input?.title !== undefined) body.title = input.title;
  return jsonRequest<PrdCreateProjectResponse>("/api/v1/prd-projects", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function getPrdProject(projectId: string): Promise<PrdProjectDetailResponse> {
  return jsonRequest<PrdProjectDetailResponse>(projectPath(projectId), { method: "GET" });
}

export async function renamePrdProject(
  projectId: string,
  title: string,
): Promise<{ project: PrdProjectDetailResponse["project"] }> {
  return jsonRequest(projectPath(projectId), {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });
}

export async function archivePrdProject(projectId: string): Promise<void> {
  const res = await request(projectPath(projectId), {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw await apiErrorFromResponse(res);
}

export async function getPrdConversation(projectId: string): Promise<PrdConversationResponse> {
  return jsonRequest<PrdConversationResponse>(projectPath(projectId, "/conversation"), {
    method: "GET",
  });
}

export async function applyPrdProposal(
  projectId: string,
  proposalId: string,
  baseRevision: number,
): Promise<PrdApplyProposalResponse> {
  return jsonRequest<PrdApplyProposalResponse>(
    projectPath(projectId, `/proposals/${encodeURIComponent(proposalId)}/apply`),
    { method: "POST", body: JSON.stringify({ baseRevision }) },
  );
}

export async function discardPrdProposal(
  projectId: string,
  proposalId: string,
): Promise<PrdDiscardProposalResponse> {
  return jsonRequest<PrdDiscardProposalResponse>(
    projectPath(projectId, `/proposals/${encodeURIComponent(proposalId)}/discard`),
    { method: "POST", body: "{}" },
  );
}

// ---------------------------------------------------------------------------
// Assistant streaming (SSE)
// ---------------------------------------------------------------------------

type WireChunk =
  | { type: "start"; messageId: string }
  | { type: "data-user"; data?: { message?: PrdChatMessageDTO } }
  | { type: "text-start"; id: string }
  | { type: "text-delta"; id: string; delta: string }
  | { type: "text-end"; id: string }
  | { type: "tool-input-start"; toolCallId: string; toolName?: string }
  | { type: "tool-input-available"; toolCallId: string; toolName?: string; input?: unknown }
  | { type: "tool-input-error"; toolCallId: string; toolName?: string; input?: unknown; errorText?: string }
  | { type: "tool-output-available"; toolCallId: string; toolName?: string; output?: unknown }
  | { type: "tool-output-error"; toolCallId: string; toolName?: string; errorText?: string }
  | { type: "tool-output-denied"; toolCallId: string; toolName?: string }
  | { type: "data-proposal"; data?: PrdProposalResolvedPayload }
  | {
      type: "data-assistant-done";
      data?: { message?: PrdChatMessageDTO; proposal?: PrdProposalDTO; applied?: boolean };
    }
  | {
      type: "data-assistant-error";
      data?: { message?: PrdChatMessageDTO; code?: string; errorText?: string };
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

function sanitizeToolInput(input: unknown): { summary?: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const summary = (input as Record<string, unknown>).summary;
  return typeof summary === "string" ? { summary } : {};
}

type PrdClientToolName = "proposePrdDocument" | "askClarifyingQuestions";
type PrdClientToolPart = PrdToolProposalPart | PrdClarifyingQuestionsPart;

function normalizeToolName(
  name: string | undefined,
  toolCallId: string,
  known: Map<string, PrdClientToolName>,
): PrdClientToolName {
  if (name === "askClarifyingQuestions" || name === "proposePrdDocument") return name;
  return known.get(toolCallId) ?? "proposePrdDocument";
}

export async function streamPrdChat(projectId: string, requestInput: PrdChatRequest): Promise<void> {
  const { text, clientMessageId, model, handlers: cb, signal } = requestInput;
  const trimmed = text.trim();
  if (trimmed.length === 0 || Array.from(trimmed).length > PRD_MAX_CHAT_PROMPT_CHARS) {
    throw new ApiError(422, "VALIDATION_ERROR", "Messages must be between 1 and 4,000 characters.");
  }
  const trimmedModel = model?.trim();

  let res: Response;
  try {
    res = await request(projectPath(projectId, "/chat"), {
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

  let assistant: PrdChatMessageDTO | null = null;
  let assistantAnnounced = false;
  let finalProposal: PrdProposalDTO | undefined;
  let applied = false;
  let terminal = false;
  const textParts = new Map<string, PrdChatMessagePart & { type: "text" }>();
  const toolParts = new Map<string, PrdClientToolPart>();
  const toolNames = new Map<string, PrdClientToolName>();

  const snapshot = (): PrdChatMessageDTO => JSON.parse(JSON.stringify(assistant)) as PrdChatMessageDTO;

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

  const ensureToolPart = (toolCallId: string, toolName?: string): PrdClientToolPart | undefined => {
    if (!assistant) return undefined;
    let part = toolParts.get(toolCallId);
    if (!part) {
      const name = normalizeToolName(toolName, toolCallId, toolNames);
      toolNames.set(toolCallId, name);
      part =
        name === "askClarifyingQuestions"
          ? { type: "tool-askClarifyingQuestions", toolCallId, state: "input-streaming" }
          : { type: "tool-proposePrdDocument", toolCallId, state: "input-streaming" };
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
        const part = { type: "text" as const, text: "" };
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
        ensureToolPart(chunk.toolCallId, chunk.toolName);
        emitTool();
        break;
      }
      case "tool-input-available": {
        const part = ensureToolPart(chunk.toolCallId, chunk.toolName);
        if (!part) break;
        if (part.type === "tool-askClarifyingQuestions") {
          const input = sanitizeAskClarifyingQuestionsInput(chunk.input);
          if (!input) {
            part.state = "output-error";
            emitTool();
            break;
          }
          part.state = "input-available";
          part.input = input;
        } else {
          part.state = "input-available";
          part.input = sanitizeToolInput(chunk.input);
        }
        emitTool();
        break;
      }
      case "tool-input-error": {
        const part = ensureToolPart(chunk.toolCallId, chunk.toolName);
        if (!part) break;
        part.state = "output-error";
        emitTool();
        break;
      }
      case "tool-output-available": {
        const part = ensureToolPart(chunk.toolCallId, chunk.toolName);
        if (!part) break;
        if (part.type === "tool-askClarifyingQuestions") {
          const output = chunk.output;
          if (
            output &&
            typeof output === "object" &&
            !Array.isArray(output) &&
            (output as Record<string, unknown>).status === "asked"
          ) {
            part.state = "output-available";
            part.output = { status: "asked" };
          } else {
            part.state = "output-error";
          }
        } else {
          part.state = "output-available";
          part.output = chunk.output as PrdProposalToolOutput;
        }
        emitTool();
        break;
      }
      case "tool-output-error":
      case "tool-output-denied": {
        const part = ensureToolPart(chunk.toolCallId, chunk.toolName);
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
