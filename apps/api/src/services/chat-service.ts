import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { and, count, eq, gte, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import {
  InvalidToolInputError,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  type ModelMessage,
  type UIMessageChunk,
} from "ai";
import { DESCRIPTION_MAX, type FlowDocument } from "@wb/flow-core";
import { planAssistantResponse } from "@wb/flow-assistant";
import {
  aiUsageEvents,
  conversations,
  diagrams,
  messages,
  workspaces,
  type StoredMessagePart,
} from "@wb/db";
import { db } from "../db";
import { env } from "../env";
import {
  getFreeFallbackModels,
  isFreeModelId,
  resolveRequestedModel,
  type ResolvedAiModel,
} from "../lib/ai/models";
import { createAssistantModel } from "../lib/ai/provider";
import { describeProviderFailure } from "../lib/ai/provider-errors";
import { proposeFlowInputSchema, type ProposeFlowInput } from "../lib/ai/schema";
import type { ProposalToolError } from "../lib/ai/normalize";
import { toMessageDTO, type ChatMessageDTO, type ProposalDTO } from "../lib/dto";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import { buildSystemPrompt, buildWorkspaceStateMessage } from "../lib/prompts/propose-flow";
import { SlidingWindowLimiter, secondsUntilUtcMidnight, startOfUtcDay } from "../lib/rate-limit";
import { parseBody, uuidSchema, chatTextSchema } from "../lib/validation";
import {
  handleProposal,
  type ProposalEmitPayload,
  type ProposalTurnContext,
  type ProposeFlowResult,
} from "./proposal-service";
import { loadModelHistory, loadOwnedWorkspace, type ModelHistoryMessage } from "./workspace-service";

const chatBodySchema = z
  .object({
    clientMessageId: uuidSchema,
    text: chatTextSchema,
    model: z.string().trim().max(80).optional(),
  })
  .strict();

const chatBurstLimiter = new SlidingWindowLimiter(env.chatBurstPerMinute, 60_000);

const DEFAULT_TITLE = "Untitled workflow";
const FREE_MODEL_ATTEMPT_TIMEOUT_MS = 90_000;
const FREE_FALLBACK_ATTEMPT_TIMEOUT_MS = 60_000;
const GENERIC_FAILURE_TEXT = "The assistant couldn't finish that response. Try again.";

function parseJsonString(value: string): unknown {
  const trimmed = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

// Some free models return the diagram as a JSON string even though the tool schema asks for an object.
const proposeFlowToolInputSchema = z.preprocess((input) => {
  if (!input || typeof input !== "object") return input;
  const record = input as Record<string, unknown>;
  if (typeof record.diagram !== "string") return input;
  return { ...record, diagram: parseJsonString(record.diagram) };
}, proposeFlowInputSchema);
const TOOL_DESCRIPTION =
  "Propose the complete updated diagram. Call once for any message that states a goal, topic, plan, process, app idea, product, or requested change, including vague requests like 'I want to learn Python' or 'build a coffee shop app'. For app/product ideas, build ONE complete, feature-rich end-to-end business process flow tailored to the request dynamically (typically 20-28 nodes for a full product, adapt to actual complexity, hard max 30 nodes): application entry, access if needed, dashboard/main entry, visible core feature nodes or feature branches with their behavior, input/validation, system processing, decision branches including a failure/recovery path, results, notifications/follow-up, data storage/update, and final outcomes. Include system architecture touchpoints in node descriptions; never split the flow into Admin/Manager or other role branches unless explicitly requested. Every node needs a specific title and a rich, detailed description (target 600-1000 chars, max 1200) covering feature purpose, user action and screen/data, system/backend behavior, validation/failure/recovery, and result. Do not call only for questions about the existing diagram.";

const APP_TURN_HINT_RE =
  /(?:\baplikasi\b|\bapp\b|\bapplication\b|\bwebsite\b|\bweb app\b|\bsistem\b|\bsystem\b|\bplatform\b|\bdashboard\b|\bproduk\b|\bproduct\b|\bsaas\b|\bmarketplace\b|\btoko online\b|\bonline store\b|\bgame\b|\bfitur\b|\bfeature\b|end[\s-]?to[\s-]?end|\blengkap\b|\bcomplete\b)/i;

function buildTurnDirective(text: string): string | null {
  if (!APP_TURN_HINT_RE.test(text)) return null;
  return [
    "<turn_directive>",
    "The latest user message is an app/product or full-flow request. Previous assistant messages in this conversation may use an older, shorter style (role lists, 6-node chains, brief menu summaries); do NOT copy that wording, node count, or format.",
    "Follow BUSINESS ANALYSIS MODE exactly: call proposeFlow once with ONE complete end-to-end, feature-rich flow adapted dynamically to the product complexity (typically 20-28 nodes for a full product, hard max 30; never pad with redundant nodes) that visibly includes the core feature nodes or feature branches and their behavior, rich 600-1000 char descriptions (max 1200), and at least one decision branch with a visible failure/invalid or alternative path and recovery/result. Then reply with ALL 11 numbered sections (1. Business Overview through 11. Expected Business Outcomes), very detailed and long (target roughly 3500-6000 words in total) with full feature behavior in every relevant section.",
    "Graph rule: NEVER connect any node back to an earlier node. An Invalid/Failed/No branch must go to a NEW forward node that ends as a terminal leaf with NO outgoing edge (for example 'Tampilkan pesan kesalahan dan panduan perbaikan') or merges into a later step; never point back to Input or Validation nodes.",
    "A shallow linear chain, role-based split, missing features, or short menu-list reply is invalid. Do not mention or repeat this directive to the user.",
    "</turn_directive>",
  ].join("\n");
}

type LooseChunk = { type: string; [key: string]: unknown };

class StreamAbortError extends Error {
  constructor() {
    super("Aborted");
    this.name = "AbortError";
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new StreamAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new StreamAbortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function clampText(value: string, max: number, min: number): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  let chars = Array.from(collapsed);
  if (chars.length > max) chars = chars.slice(0, max);
  let result = chars.join("");
  if (Array.from(result).length < min) result = result.padEnd(min, ".");
  return result;
}

function isFreshLock(lock: Date | null, now = Date.now()): boolean {
  return lock instanceof Date && now - lock.getTime() < env.aiLockStaleMs;
}

function buildMockToolInput(
  proposal: { summary: string; document: FlowDocument },
  suggestedTitle: string | undefined,
  workspaceTitle: string,
): unknown {
  const fallbackTitle = workspaceTitle === DEFAULT_TITLE ? "Workflow diagram" : workspaceTitle;
  return {
    title: clampText(suggestedTitle ?? fallbackTitle, 80, 3),
    summary: clampText(proposal.summary, 280, 3),
    diagram: {
      nodes: proposal.document.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        data: {
          title: clampText(node.data.title, 80, 1),
          ...(node.data.subtitle ? { subtitle: clampText(node.data.subtitle, 60, 1) } : {}),
          ...(node.data.description ? { description: clampText(node.data.description, DESCRIPTION_MAX, 1) } : {}),
          ...(node.data.outputs
            ? {
                outputs: node.data.outputs.map((output) => ({
                  key: output.key,
                  label: clampText(output.label, 32, 1),
                })),
              }
            : {}),
          ...(node.data.config ? { config: node.data.config } : {}),
        },
      })),
      edges: proposal.document.edges.map((edge) => ({
        source: edge.source,
        target: edge.target,
        ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle } : {}),
      })),
    },
  };
}

export async function streamChat(
  req: Request,
  res: Response,
  userId: string,
  workspaceIdParam: string,
  rawBody: unknown,
): Promise<void> {
  const owned = await loadOwnedWorkspace(userId, workspaceIdParam);
  const workspaceId = owned.workspace.id;
  const conversationId = owned.conversation.id;

  const body = parseBody(chatBodySchema, rawBody ?? {});
  const text = body.text;
  const clientMessageId = body.clientMessageId;
  const resolvedModel = await resolveRequestedModel(body.model);
  let modelUsed = resolvedModel.id;
  const requestedModel = resolvedModel.id;

  const burst = chatBurstLimiter.consume(userId);
  if (!burst.allowed) {
    res.setHeader("Retry-After", String(burst.retryAfterSeconds));
    throw new AppError(
      "RATE_LIMITED",
      `You're sending messages too quickly. Try again in ${burst.retryAfterSeconds} seconds.`,
      { quota: "burst", scope: "chat", retryAfterSeconds: burst.retryAfterSeconds },
    );
  }

  const nowBefore = new Date();
  const dailyRows = await db
    .select({ value: count() })
    .from(aiUsageEvents)
    .where(and(eq(aiUsageEvents.userId, userId), gte(aiUsageEvents.createdAt, startOfUtcDay(nowBefore))));
  const usedToday = Number(dailyRows[0]?.value ?? 0);
  if (usedToday >= env.aiDailyChatLimit) {
    const retryAfterSeconds = secondsUntilUtcMidnight(nowBefore);
    res.setHeader("Retry-After", String(retryAfterSeconds));
    throw new AppError("RATE_LIMITED", "You've reached the daily limit for AI responses. Try again tomorrow.", {
      quota: "chat_daily",
      limit: env.aiDailyChatLimit,
      retryAfterSeconds,
    });
  }

  const existingRows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.clientMessageId, clientMessageId)))
    .limit(1);
  if (existingRows[0]) {
    const lockRows = await db
      .select({ lock: workspaces.aiGenerationStartedAt })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    if (isFreshLock(lockRows[0]?.lock ?? null)) {
      throw new AppError("CHAT_IN_PROGRESS", "The assistant is already responding in this workflow.");
    }
    throw new AppError("DUPLICATE_MESSAGE", "This message was already sent. Reload the conversation.", {
      code: "DUPLICATE_MESSAGE",
    });
  }

  const lockAt = new Date();
  const staleBefore = new Date(lockAt.getTime() - env.aiLockStaleMs);
  const acquire = await db.transaction(async (tx) => {
    const locked = await tx
      .update(workspaces)
      .set({ aiGenerationStartedAt: lockAt })
      .where(
        and(
          eq(workspaces.id, workspaceId),
          eq(workspaces.ownerId, userId),
          isNull(workspaces.archivedAt),
          or(isNull(workspaces.aiGenerationStartedAt), lt(workspaces.aiGenerationStartedAt, staleBefore)),
        ),
      )
      .returning({ id: workspaces.id });
    if (locked.length === 0) {
      return { kind: "in_progress" as const };
    }

    const [userMessage] = await tx
      .insert(messages)
      .values({
        id: randomUUID(),
        conversationId,
        workspaceId,
        role: "user",
        parts: [{ type: "text", text }],
        textContent: text,
        status: "complete",
        clientMessageId,
        errorCode: null,
        createdAt: lockAt,
      })
      .onConflictDoNothing()
      .returning();

    if (!userMessage) {
      await tx
        .update(workspaces)
        .set({ aiGenerationStartedAt: null })
        .where(and(eq(workspaces.id, workspaceId), eq(workspaces.aiGenerationStartedAt, lockAt)));
      return { kind: "duplicate" as const };
    }

    await tx.update(conversations).set({ updatedAt: lockAt }).where(eq(conversations.id, conversationId));
    await tx.update(workspaces).set({ updatedAt: lockAt }).where(eq(workspaces.id, workspaceId));
    return { kind: "ok" as const, userMessage };
  });

  if (acquire.kind === "in_progress") {
    throw new AppError("CHAT_IN_PROGRESS", "The assistant is already responding in this workflow.");
  }
  if (acquire.kind === "duplicate") {
    const lockRows = await db
      .select({ lock: workspaces.aiGenerationStartedAt })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    if (isFreshLock(lockRows[0]?.lock ?? null)) {
      throw new AppError("CHAT_IN_PROGRESS", "The assistant is already responding in this workflow.");
    }
    throw new AppError("DUPLICATE_MESSAGE", "This message was already sent. Reload the conversation.", {
      code: "DUPLICATE_MESSAGE",
    });
  }

  const userRow = acquire.userMessage;
  const userMessageDto = toMessageDTO(userRow);
  const assistantId = randomUUID();
  const lockTime = lockAt;
  const startedAt = Date.now();
  const abortController = new AbortController();

  let lockHeld = true;
  let assistantRowExists = false;
  let assistantCreatedAt = new Date(lockAt.getTime() + 1);
  let setupError: unknown = null;
  let fatalError: unknown = null;
  let streamFailure: unknown = null;
  let providerFailed = false;
  let providerErrorText: string | null = null;
  let sawStreamError = false;
  let clientAborted = false;
  let timedOut = false;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let headersSent = false;
  let timer: NodeJS.Timeout | undefined;

  const parts: StoredMessagePart[] = [];
  const textParts = new Map<string, StoredMessagePart>();
  const toolParts = new Map<string, StoredMessagePart>();
  const proposalIds: string[] = [];
  let finalProposal: ProposalDTO | null = null;
  let appliedInTurn = false;

  const toolCtx: ProposalTurnContext = {
    userId,
    workspaceId,
    conversationId,
    assistantMessageId: assistantId,
    accepted: { value: false },
  };

  const writeRaw = (payload: string): boolean => {
    if (res.writableEnded || res.destroyed) return false;
    try {
      res.write(payload);
      return true;
    } catch {
      return false;
    }
  };
  const writeSse = (chunk: unknown): boolean => writeRaw(`data: ${JSON.stringify(chunk)}\n\n`);

  const emitProposal = (payload: ProposalEmitPayload): void => {
    finalProposal = payload.proposal;
    if (payload.applied) appliedInTurn = true;
    proposalIds.push(payload.proposal.id);
    writeSse({ type: "data-proposal", data: payload, transient: true });
  };

  let toolQueue: Promise<unknown> = Promise.resolve();
  const runProposalTool = (input: ProposeFlowInput): Promise<ProposeFlowResult> => {
    const run = toolQueue.then(async () => {
      try {
        return await handleProposal(input, toolCtx, emitProposal);
      } catch (error) {
        if (fatalError === null) fatalError = error;
        try {
          abortController.abort();
        } catch {
          // Signal is already aborted.
        }
        throw error;
      }
    });
    toolQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const ensureTextPart = (id: string): StoredMessagePart => {
    let part = textParts.get(id);
    if (!part) {
      part = { type: "text", text: "" };
      textParts.set(id, part);
      parts.push(part);
    }
    return part;
  };

  const ensureToolPart = (toolCallId: string): StoredMessagePart => {
    let part = toolParts.get(toolCallId);
    if (!part) {
      part = { type: "tool-proposeFlow", toolCallId, state: "input-streaming" };
      toolParts.set(toolCallId, part);
      parts.push(part);
    }
    return part;
  };

  const FORWARD_TYPES = new Set([
    "text-start",
    "text-delta",
    "text-end",
    "tool-input-start",
    "tool-input-available",
    "tool-input-error",
    "tool-output-available",
    "tool-output-error",
  ]);

  const processChunk = (raw: LooseChunk): void => {
    const type = raw.type;
    if (!type) return;

    switch (type) {
      case "text-start": {
        const id = typeof raw.id === "string" ? raw.id : randomUUID();
        ensureTextPart(id);
        break;
      }
      case "text-delta": {
        const id = typeof raw.id === "string" ? raw.id : "text";
        const part = ensureTextPart(id);
        const delta = typeof raw.delta === "string" ? raw.delta : "";
        part.text = `${typeof part.text === "string" ? part.text : ""}${delta}`;
        break;
      }
      case "text-end":
        break;
      case "tool-input-start": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const part = ensureToolPart(toolCallId);
        part.state = "input-streaming";
        break;
      }
      case "tool-input-delta":
        return;
      case "tool-input-available": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const part = ensureToolPart(toolCallId);
        part.state = "input-available";
        part.input = raw.input;
        break;
      }
      case "tool-input-error": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const part = ensureToolPart(toolCallId);
        part.state = "output-error";
        if (raw.input !== undefined) part.input = raw.input;
        break;
      }
      case "tool-output-available": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const part = ensureToolPart(toolCallId);
        part.state = "output-available";
        part.output = raw.output;
        break;
      }
      case "tool-output-error":
      case "tool-output-denied": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const part = ensureToolPart(toolCallId);
        part.state = "output-error";
        break;
      }
      case "error": {
        sawStreamError = true;
        return;
      }
      case "abort":
      case "start":
      case "finish":
      case "start-step":
      case "finish-step":
      case "reasoning-start":
      case "reasoning-delta":
      case "reasoning-end":
      case "source-url":
      case "source-document":
      case "file":
      case "reasoning-file":
        return;
      default:
        return;
    }

    if (FORWARD_TYPES.has(type)) {
      writeSse(raw);
    }
  };

  const runMockStream = async (
    workspaceTitle: string,
    document: FlowDocument,
    signal: AbortSignal,
  ): Promise<void> => {
    const plan = planAssistantResponse({ text, document });
    let replyText = plan.text;

    if (plan.kind === "proposal" && plan.proposal) {
      const toolCallId = `call_${randomUUID().replace(/-/g, "")}`;
      const rawInput = buildMockToolInput(plan.proposal, plan.suggestedTitle, workspaceTitle);
      processChunk({ type: "tool-input-start", toolCallId, toolName: "proposeFlow" });
      await abortableDelay(90, signal);
      const parsed = proposeFlowToolInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        const errors: ProposalToolError[] = parsed.error.issues.slice(0, 12).map((issue) => ({
          code: issue.code,
          message: issue.message,
        }));
        const invalidOutput: ProposeFlowResult = { status: "invalid", errors };
        processChunk({
          type: "tool-input-available",
          toolCallId,
          toolName: "proposeFlow",
          input: rawInput,
        });
        processChunk({ type: "tool-output-available", toolCallId, output: invalidOutput });
        replyText =
          "I couldn't turn that into a valid diagram. Try describing the sequence of steps, any branches, and where the flow should end.";
      } else {
        const toolInput = parsed.data;
        processChunk({
          type: "tool-input-available",
          toolCallId,
          toolName: "proposeFlow",
          input: toolInput,
        });
        const output = await runProposalTool(toolInput);
        processChunk({ type: "tool-output-available", toolCallId, output });
        if (output.status === "invalid") {
          replyText =
            "I couldn't turn that into a valid diagram. Try describing the sequence of steps, any branches, and where the flow should end.";
        }
      }
    }

    if (!replyText || replyText.trim().length === 0) return;

    const streamId = `text_${randomUUID().replace(/-/g, "")}`;
    processChunk({ type: "text-start", id: streamId });
    const tokens = replyText.split(/(\s+)/).filter((token) => token.length > 0);
    for (let i = 0; i < tokens.length; i += 2) {
      await abortableDelay(12, signal);
      processChunk({ type: "text-delta", id: streamId, delta: tokens.slice(i, i + 2).join("") });
    }
    processChunk({ type: "text-end", id: streamId });
  };

  const runLiveStream = async (
    workspaceStateInput: {
      workspaceTitle: string;
      mode: "read" | "edit";
      document: FlowDocument;
      revision: number;
    },
    history: ModelHistoryMessage[],
    signal: AbortSignal,
    primaryModel: ResolvedAiModel,
  ): Promise<void> => {
    const fallbackModels = await getFreeFallbackModels(primaryModel);
    const candidates = [primaryModel, ...fallbackModels];
    const limitFor = (candidate: ResolvedAiModel): number =>
      candidate.maxCompletionTokens && candidate.maxCompletionTokens > 0
        ? Math.min(env.aiMaxOutputTokens, candidate.maxCompletionTokens)
        : env.aiMaxOutputTokens;

    const proposeFlowTool = tool({
      description: TOOL_DESCRIPTION,
      inputSchema: proposeFlowToolInputSchema,
      execute: async (input: ProposeFlowInput) => runProposalTool(input),
    });

    const turnDirective = buildTurnDirective(text);
    const modelMessages: ModelMessage[] = [
      ...history.map((item): ModelMessage => ({ role: item.role, content: item.content })),
      { role: "user", content: turnDirective ? `${text}\n\n${turnDirective}` : text },
    ];

    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      if (!candidate) break;
      if (index > 0) modelUsed = candidate.id;
      const timeoutMs =
        index === 0
          ? isFreeModelId(primaryModel.id)
            ? FREE_MODEL_ATTEMPT_TIMEOUT_MS
            : undefined
          : FREE_FALLBACK_ATTEMPT_TIMEOUT_MS;
      const attemptController = new AbortController();
      let attemptTimedOut = false;
      const onParentAbort = (): void => {
        if (!attemptController.signal.aborted) attemptController.abort();
      };
      if (signal.aborted) onParentAbort();
      else signal.addEventListener("abort", onParentAbort, { once: true });
      const attemptTimer =
        timeoutMs !== undefined
          ? setTimeout(() => {
              attemptTimedOut = true;
              if (!attemptController.signal.aborted) attemptController.abort();
            }, timeoutMs)
          : undefined;
      const { model, providerOptions } = createAssistantModel(candidate.id);

      const result = streamText({
        model,
        instructions: [
          { role: "system", content: buildSystemPrompt() },
          { role: "system", content: buildWorkspaceStateMessage(workspaceStateInput) },
        ],
        messages: modelMessages,
        tools: { proposeFlow: proposeFlowTool },
        stopWhen: isStepCount(5),
        prepareStep: ({ stepNumber }) => (stepNumber >= 4 ? { toolChoice: "none" } : {}),
        ...(providerOptions ? { providerOptions } : {}),
        maxOutputTokens: limitFor(candidate),
        maxRetries: 1,
        abortSignal: attemptController.signal,
      });

      let attemptFailed = false;
      let attemptError: unknown = null;
      const uiStream = toUIMessageStream({
        stream: result.stream,
        tools: { proposeFlow: proposeFlowTool },
        sendStart: false,
        sendFinish: false,
        onError: (error) => {
          // Invalid tool input is recoverable: the model can retry after the tool-input-error chunk.
          const errorName = error instanceof Error ? error.name : "UnknownError";
          const recoverable =
            error instanceof InvalidToolInputError || errorName === "InvalidToolInputError";
          if (recoverable) {
            logger.warn(
              { requestId: req.requestId, model: candidate.id, errorName, recoverable },
              "ai tool input rejected",
            );
          } else {
            attemptFailed = true;
            attemptError = error;
          }
          return "An error occurred.";
        },
      });

      let aborted = false;
      const reader = uiStream.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && typeof value === "object") {
            const chunk = value as UIMessageChunk as unknown as LooseChunk;
            if (typeof chunk.type === "string") {
              processChunk(chunk);
            }
          }
        }
      } catch (error) {
        if (attemptTimedOut && !clientAborted && !timedOut && !signal.aborted) {
          attemptFailed = true;
          attemptError = error;
        } else if (clientAborted || timedOut || signal.aborted || isAbortError(error)) {
          aborted = true;
        } else {
          attemptFailed = true;
          attemptError = error;
        }
      } finally {
        if (attemptTimer) clearTimeout(attemptTimer);
        signal.removeEventListener("abort", onParentAbort);
        try {
          reader.releaseLock();
        } catch {
          // Reader may already be closed.
        }
      }

      if (attemptTimedOut && !clientAborted && !timedOut && !signal.aborted) {
        attemptFailed = true;
        attemptError = Object.assign(
          new Error(`Model attempt timed out after ${timeoutMs ?? 0}ms`),
          { name: "TimeoutError" },
        );
      }

      if (!attemptFailed && !aborted) {
        try {
          const usage = await result.usage;
          inputTokens = typeof usage.inputTokens === "number" ? usage.inputTokens : null;
          outputTokens = typeof usage.outputTokens === "number" ? usage.outputTokens : null;
        } catch {
          // Usage is unavailable when the stream was aborted early.
        }
      } else {
        void Promise.resolve(result.usage).catch(() => undefined);
      }

      if (!attemptFailed) {
        if (!aborted) modelUsed = candidate.id;
        return;
      }
      if (aborted) return;

      const failure = describeProviderFailure(attemptError);
      const emittedOutput = parts.length > 0 || proposalIds.length > 0 || fatalError !== null;
      const nextCandidate = candidates[index + 1];
      const canFallback =
        !emittedOutput && nextCandidate !== undefined && failure.retryableWithFallback;

      logger.warn(
        {
          requestId: req.requestId,
          model: candidate.id,
          errorName: failure.errorName,
          statusCode: failure.statusCode,
          reason: failure.reason,
          detail: failure.detail,
          recoverable: false,
          ...(canFallback ? { nextModel: nextCandidate.id } : {}),
        },
        canFallback ? "free model failed; retrying another free model" : "ai provider stream error",
      );

      if (canFallback) {
        sawStreamError = false;
        inputTokens = null;
        outputTokens = null;
        continue;
      }

      providerFailed = true;
      providerErrorText = failure.userMessage;
      return;
    }
  };

  const onClose = (): void => {
    if (!res.writableEnded) {
      clientAborted = true;
      abortController.abort();
    }
  };

  try {
    const freshRows = await db
      .select({ workspace: workspaces, diagram: diagrams })
      .from(workspaces)
      .innerJoin(diagrams, eq(diagrams.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaces.id, workspaceId),
          eq(workspaces.ownerId, userId),
          isNull(workspaces.archivedAt),
        ),
      )
      .limit(1);
    const fresh = freshRows[0];
    if (!fresh) {
      throw new AppError("NOT_FOUND", "Workflow not found.");
    }

    const history = await loadModelHistory(conversationId, userRow.id);
    assistantCreatedAt = new Date(Math.max(Date.now(), lockAt.getTime() + 1));
    await db.insert(messages).values({
      id: assistantId,
      conversationId,
      workspaceId,
      role: "assistant",
      parts: [],
      textContent: "",
      status: "complete",
      clientMessageId: null,
      errorCode: null,
      createdAt: assistantCreatedAt,
    });
    assistantRowExists = true;

    timer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, env.aiTimeoutMs);
    res.on("close", onClose);

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("x-vercel-ai-ui-message-stream", "v1");
    res.flushHeaders();
    headersSent = true;

    writeSse({ type: "start", messageId: assistantId });
    writeSse({ type: "data-user", data: { message: userMessageDto }, transient: true });

    if (env.aiProvider === "mock") {
      await runMockStream(fresh.workspace.title, fresh.diagram.document, abortController.signal);
    } else {
      await runLiveStream(
        {
          workspaceTitle: fresh.workspace.title,
          mode: fresh.workspace.mode,
          document: fresh.diagram.document,
          revision: fresh.diagram.revision,
        },
        history,
        abortController.signal,
        resolvedModel,
      );
    }
  } catch (error) {
    if (!headersSent) {
      setupError = error;
    } else if (
      fatalError === null &&
      !clientAborted &&
      !timedOut &&
      !abortController.signal.aborted &&
      !isAbortError(error)
    ) {
      streamFailure = error;
      logger.error(
        {
          requestId: req.requestId,
          workspaceId,
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : "Unknown error",
        },
        "chat stream failed",
      );
    }
  } finally {
    if (timer) clearTimeout(timer);
    res.off("close", onClose);

    if (!headersSent) {
      if (assistantRowExists) {
        try {
          await db.delete(messages).where(eq(messages.id, assistantId));
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to clean up assistant placeholder",
          );
        }
      }
      if (lockHeld) {
        try {
          await db
            .update(workspaces)
            .set({ aiGenerationStartedAt: null })
            .where(and(eq(workspaces.id, workspaceId), eq(workspaces.aiGenerationStartedAt, lockTime)));
          lockHeld = false;
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to release chat lock",
          );
        }
      }
    } else {
      let status: "complete" | "error" | "cancelled" = "complete";
      let errorCode: string | null = null;

      if (fatalError !== null) {
        status = "error";
        errorCode = fatalError instanceof AppError ? fatalError.code : "INTERNAL_ERROR";
      } else if (timedOut || streamFailure !== null || sawStreamError || providerFailed) {
        status = "error";
        errorCode = "AI_PROVIDER_ERROR";
      } else if (clientAborted) {
        status = "cancelled";
        errorCode = null;
      } else if (parts.length === 0) {
        status = "error";
        errorCode = "AI_PROVIDER_ERROR";
      }

      if (status === "error" && timedOut && !providerErrorText) {
        providerErrorText = "The AI model took too long to respond. Try again or choose another model.";
      }

      const finishedAt = new Date();
      const deletePlaceholder =
        status === "cancelled" && parts.length === 0 && proposalIds.length === 0;
      let finalMessageDto: ChatMessageDTO | null = null;

      if (deletePlaceholder) {
        try {
          await db.delete(messages).where(eq(messages.id, assistantId));
          assistantRowExists = false;
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to remove empty cancelled assistant message",
          );
        }
      } else {
        const textContent = parts
          .filter((part) => part.type === "text" && typeof part.text === "string")
          .map((part) => (part.text as string).trim())
          .filter((value) => value.length > 0)
          .join("\n\n");
        try {
          const [row] = await db
            .update(messages)
            .set({ parts, textContent, status, errorCode })
            .where(eq(messages.id, assistantId))
            .returning();
          if (row) finalMessageDto = toMessageDTO(row);
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to persist assistant message",
          );
        }
      }

      try {
        await db.update(conversations).set({ updatedAt: finishedAt }).where(eq(conversations.id, conversationId));
        await db.update(workspaces).set({ updatedAt: finishedAt }).where(eq(workspaces.id, workspaceId));
      } catch (error) {
        logger.error(
          { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
          "failed to update conversation timestamps",
        );
      }

      try {
        await db
          .insert(aiUsageEvents)
          .values({
            requestId: req.requestId,
            userId,
            workspaceId,
            conversationId,
            model: modelUsed,
            status: status === "complete" ? "success" : status === "cancelled" ? "cancelled" : "error",
            inputTokens,
            outputTokens,
            latencyMs: Math.max(0, Date.now() - startedAt),
            errorCode,
          })
          .onConflictDoNothing();
      } catch (error) {
        logger.error(
          { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
          "failed to record ai usage event",
        );
      }

      if (lockHeld) {
        try {
          await db
            .update(workspaces)
            .set({ aiGenerationStartedAt: null })
            .where(and(eq(workspaces.id, workspaceId), eq(workspaces.aiGenerationStartedAt, lockTime)));
          lockHeld = false;
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to release chat lock",
          );
        }
      }

      if (!res.writableEnded && !res.destroyed) {
        if (status === "error") {
          writeSse({
            type: "data-assistant-error",
            data: {
              message: finalMessageDto,
              code: errorCode ?? "AI_PROVIDER_ERROR",
              errorText: providerErrorText ?? GENERIC_FAILURE_TEXT,
            },
            transient: true,
          });
        } else {
          writeSse({
            type: "data-assistant-done",
            data: {
              message: finalMessageDto,
              proposal: finalProposal,
              applied: appliedInTurn,
            },
            transient: true,
          });
        }
        writeSse({ type: "finish" });
        writeRaw("data: [DONE]\n\n");
        try {
          res.end();
        } catch {
          // Connection already closed.
        }
      }

      logger.info(
        {
          requestId: req.requestId,
          workspaceId,
          model: modelUsed,
          requestedModel,
          status,
          errorCode,
          latencyMs: Math.max(0, Date.now() - startedAt),
          inputTokens,
          outputTokens,
          hadProposal: proposalIds.length > 0,
          applied: appliedInTurn,
        },
        "chat turn finished",
      );
    }
  }

  if (setupError) {
    throw setupError;
  }
}
