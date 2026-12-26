import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { and, count, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  InvalidToolInputError,
  streamText,
  tool,
  toUIMessageStream,
  type ModelMessage,
  type ToolSet,
  type UIMessageChunk,
} from "ai";
import {
  ASK_CLARIFYING_QUESTIONS_TOOL_DESCRIPTION,
  ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
  PROPOSE_PRD_TOOL_DESCRIPTION,
  PROPOSE_PRD_TOOL_NAME,
  buildMockPrdTurn,
  buildPrdMarkdownSystemPrompt,
  buildPrdStateMessage,
  buildPrdSystemPrompt,
  explicitlySkipsQuestions,
  isClarifyingQuestionResponse,
  type PrdClarificationStage,
} from "@wb/prd-assistant";
import {
  askClarifyingQuestionsInputSchema,
  buildPrdDocumentFromMarkdown,
  detectPrdClarifyingLocale,
  extractClarifyingQuestionsFromText,
  extractIntroBeforeClarifyingQuestions,
  proposePrdDocumentInputSchema,
  sanitizeAskClarifyingQuestionsInput,
  validatePrdDocument,
  type AskClarifyingQuestionsInput,
  type PrdDocumentV1,
  type ProposePrdDocumentInput,
} from "@wb/prd-core";
import {
  prdAiUsageEvents,
  prdConversations,
  prdDocuments,
  prdMessages,
  prdProjects,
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
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import {
  sanitizePrdToolInput,
  sanitizePrdToolOutput,
  toPrdMessageDTO,
  type PrdChatMessageDTO,
  type PrdProposalDTO,
  type PrdProposalResolvedPayload,
  type PrdProposalToolOutput,
} from "../lib/prd-dto";
import { SlidingWindowLimiter, secondsUntilUtcMidnight, startOfUtcDay } from "../lib/rate-limit";
import { chatTextSchema, parseBody, uuidSchema } from "../lib/validation";
import { handlePrdProposal, type PrdProposalTurnContext } from "./prd-proposal-service";
import {
  hasClarifyingQuestionsMessage,
  loadOwnedPrdProject,
  loadPendingProposalSummary,
  loadPrdModelHistory,
  type PrdModelHistoryMessage,
  type PrdPendingProposalSummary,
} from "./prd-project-service";

const chatBodySchema = z
  .object({
    clientMessageId: uuidSchema,
    text: chatTextSchema,
    model: z.string().trim().max(80).optional(),
  })
  .strict();

const prdChatBurstLimiter = new SlidingWindowLimiter(env.prdChatBurstPerMinute, 60_000);

const MAX_TOOL_ATTEMPTS = 3;
const FREE_MODEL_ATTEMPT_TIMEOUT_MS = 120_000;
const FREE_FALLBACK_ATTEMPT_TIMEOUT_MS = 90_000;

function isLikelyQuestionOnly(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !/\?\s*$/.test(trimmed)) return false;
  return !/\b(ubah|ganti|tambah|tambahkan|hapus|revisi|perbaiki|buatkan|bikin|update|add|change|remove|edit|revise|fix|rewrite)\b/i.test(
    trimmed,
  );
}

function cleanMarkdownDraftOutput(raw: string): string {
  let text = raw.replace(/\r\n/g, "\n").trim();
  // Strip accidental wrapping triple-backtick markdown fence around the entire document.
  const wrapped = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i.exec(text);
  if (wrapped?.[1]) text = wrapped[1].trim();
  // Drop short conversational preamble before the first H1 heading.
  const h1Index = text.search(/^#\s+/m);
  if (h1Index > 0 && h1Index < 240) {
    text = text.slice(h1Index).trim();
  }
  return text;
}
type PrdToolName =
  | typeof PROPOSE_PRD_TOOL_NAME
  | typeof ASK_CLARIFYING_QUESTIONS_TOOL_NAME;

function toolPartType(toolName: PrdToolName): string {
  return `tool-${toolName}`;
}

function normalizeClarifyingOutput(output: unknown): { status: "asked" } | undefined {
  if (!output || typeof output !== "object" || Array.isArray(output)) return undefined;
  return (output as { status?: unknown }).status === "asked" ? { status: "asked" } : undefined;
}

function looksLikePrdCreationRequest(text: string): boolean {
  const value = text.trim().toLowerCase();
  if (!value) return false;
  if (/\b(prd|product requirements?( document)?)\b/i.test(value)) return true;
  const asksToCreate =
    /\b(buatkan|bikin|buat|susun|rancang|create|draft|generate|write|prepare|compose|plan|make|build|design)\b/i.test(
      value,
    );
  const namesProduct =
    /\b(aplikasi|app|application|sistem|system|platform|fitur|feature|produk|product|mvp|website|web|mobile|dokumen|document|toko|store|marketplace|layanan|service|usaha|bisnis|saas|dashboard|portal|posyandu|clinic|booking)\b/i.test(
      value,
    );
  return asksToCreate && namesProduct;
}

function parseJsonString(value: string): unknown {
  const trimmed = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

// Some free models return the document as a JSON string even though the tool schema asks for an object.
const proposePrdToolInputSchema = z.preprocess((input) => {
  if (!input || typeof input !== "object") return input;
  const record = input as Record<string, unknown>;
  if (typeof record.document !== "string") return input;
  return { ...record, document: parseJsonString(record.document) };
}, proposePrdDocumentInputSchema);

// Some free models stringify questions, pass string options, or slightly exceed limits on the first try.
const askClarifyingToolInputSchema = z.preprocess((input) => {
  if (!input || typeof input !== "object") return input;
  const record = input as Record<string, unknown>;
  const rawQuestions =
    typeof record.questions === "string" ? parseJsonString(record.questions) : record.questions;
  const candidate = { ...record, questions: rawQuestions };
  return sanitizeAskClarifyingQuestionsInput(candidate) ?? candidate;
}, askClarifyingQuestionsInputSchema);
const GENERIC_PROVIDER_ERROR_TEXT = "The assistant couldn't finish that response. Try again.";
const GENERATION_FAILED_ERROR_TEXT =
  "The assistant couldn't finish a valid planning document. Your previous document is unchanged. Try again.";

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

function isFreshLock(lock: Date | null, now = Date.now()): boolean {
  return lock instanceof Date && now - lock.getTime() < env.prdAiLockStaleMs;
}

function lockRetryAfterSeconds(lock: Date): number {
  return Math.max(1, Math.ceil((lock.getTime() + env.prdAiLockStaleMs - Date.now()) / 1000));
}

async function inProgressError(projectId: string): Promise<AppError> {
  let retryAfterSeconds = 5;
  try {
    const rows = await db
      .select({ lock: prdProjects.aiGenerationStartedAt })
      .from(prdProjects)
      .where(eq(prdProjects.id, projectId))
      .limit(1);
    const lock = rows[0]?.lock ?? null;
    if (lock) retryAfterSeconds = lockRetryAfterSeconds(lock);
  } catch {
    // Fall back to a conservative retry hint.
  }
  return new AppError("CHAT_IN_PROGRESS", "The assistant is already responding in this project.", {
    retryAfterSeconds,
  });
}

function errorTextFor(code: string | null, providerText: string | null = null): string {
  if (code === "AI_GENERATION_FAILED") return GENERATION_FAILED_ERROR_TEXT;
  if (code === "AI_PROVIDER_ERROR" && providerText) return providerText;
  return GENERIC_PROVIDER_ERROR_TEXT;
}

export async function streamPrdChat(
  req: Request,
  res: Response,
  userId: string,
  projectIdParam: string,
  rawBody: unknown,
): Promise<void> {
  const owned = await loadOwnedPrdProject(userId, projectIdParam);
  const projectId = owned.project.id;
  const conversationId = owned.conversation.id;

  const body = parseBody(chatBodySchema, rawBody ?? {});
  const text = body.text;
  const clientMessageId = body.clientMessageId;
  const resolvedModel = await resolveRequestedModel(body.model);
  let modelUsed = resolvedModel.id;
  const requestedModel = resolvedModel.id;

  const burst = prdChatBurstLimiter.consume(userId);
  if (!burst.allowed) {
    res.setHeader("Retry-After", String(burst.retryAfterSeconds));
    throw new AppError(
      "RATE_LIMITED",
      `You're sending messages too quickly. Try again in ${burst.retryAfterSeconds} seconds.`,
      {
        quota: "prd_chat_burst",
        limit: env.prdChatBurstPerMinute,
        retryAfterSeconds: burst.retryAfterSeconds,
      },
    );
  }

  const nowBefore = new Date();
  const dailyRows = await db
    .select({ value: count() })
    .from(prdAiUsageEvents)
    .where(
      and(
        eq(prdAiUsageEvents.userId, userId),
        gte(prdAiUsageEvents.createdAt, startOfUtcDay(nowBefore)),
      ),
    );
  const usedToday = Number(dailyRows[0]?.value ?? 0);
  if (usedToday >= env.prdAiDailyChatLimit) {
    const retryAfterSeconds = secondsUntilUtcMidnight(nowBefore);
    res.setHeader("Retry-After", String(retryAfterSeconds));
    throw new AppError(
      "RATE_LIMITED",
      "You've reached the daily limit for PRD AI responses. Try again tomorrow.",
      {
        quota: "prd_chat_daily",
        limit: env.prdAiDailyChatLimit,
        retryAfterSeconds,
      },
    );
  }

  const existingRows = await db
    .select({ id: prdMessages.id })
    .from(prdMessages)
    .where(
      and(
        eq(prdMessages.conversationId, conversationId),
        eq(prdMessages.clientMessageId, clientMessageId),
      ),
    )
    .limit(1);
  if (existingRows[0]) {
    const lockRows = await db
      .select({ lock: prdProjects.aiGenerationStartedAt })
      .from(prdProjects)
      .where(eq(prdProjects.id, projectId))
      .limit(1);
    if (isFreshLock(lockRows[0]?.lock ?? null)) {
      throw await inProgressError(projectId);
    }
    throw new AppError("DUPLICATE_MESSAGE", "This message was already sent. Reload the conversation.", {
      code: "DUPLICATE_MESSAGE",
    });
  }

  const lockAt = new Date();
  const staleBefore = new Date(lockAt.getTime() - env.prdAiLockStaleMs);
  const acquire = await db.transaction(async (tx) => {
    const locked = await tx
      .update(prdProjects)
      .set({ aiGenerationStartedAt: lockAt })
      .where(
        and(
          eq(prdProjects.id, projectId),
          eq(prdProjects.ownerId, userId),
          isNull(prdProjects.archivedAt),
          or(
            isNull(prdProjects.aiGenerationStartedAt),
            lt(prdProjects.aiGenerationStartedAt, staleBefore),
          ),
        ),
      )
      .returning({ id: prdProjects.id });
    if (locked.length === 0) {
      return { kind: "in_progress" as const };
    }

    const deleted = await tx
      .delete(prdMessages)
      .where(
        and(
          eq(prdMessages.projectId, projectId),
          eq(prdMessages.role, "assistant"),
          eq(prdMessages.status, "complete"),
          sql`jsonb_array_length(${prdMessages.parts}) = 0`,
          sql`length(btrim(${prdMessages.textContent})) = 0`,
          sql`NOT EXISTS (SELECT 1 FROM prd_proposals p WHERE p.assistant_message_id = ${prdMessages.id})`,
        ),
      )
      .returning({ id: prdMessages.id });
    if (deleted.length > 0) {
      logger.info(
        { projectId, orphanPlaceholdersRemoved: deleted.length },
        "cleaned orphaned prd assistant placeholders",
      );
    }

    const [userMessage] = await tx
      .insert(prdMessages)
      .values({
        id: randomUUID(),
        conversationId,
        projectId,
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
        .update(prdProjects)
        .set({ aiGenerationStartedAt: null })
        .where(and(eq(prdProjects.id, projectId), eq(prdProjects.aiGenerationStartedAt, lockAt)));
      return { kind: "duplicate" as const };
    }

    await tx
      .update(prdConversations)
      .set({ updatedAt: lockAt })
      .where(eq(prdConversations.id, conversationId));
    await tx.update(prdProjects).set({ updatedAt: lockAt }).where(eq(prdProjects.id, projectId));
    return { kind: "ok" as const, userMessage };
  });

  if (acquire.kind === "in_progress") {
    throw await inProgressError(projectId);
  }
  if (acquire.kind === "duplicate") {
    const lockRows = await db
      .select({ lock: prdProjects.aiGenerationStartedAt })
      .from(prdProjects)
      .where(eq(prdProjects.id, projectId))
      .limit(1);
    if (isFreshLock(lockRows[0]?.lock ?? null)) {
      throw await inProgressError(projectId);
    }
    throw new AppError("DUPLICATE_MESSAGE", "This message was already sent. Reload the conversation.", {
      code: "DUPLICATE_MESSAGE",
    });
  }

  const userRow = acquire.userMessage;
  const userMessageDto = toPrdMessageDTO(userRow);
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
  let revisionAtStart = 0;

  const parts: StoredMessagePart[] = [];
  const textParts = new Map<string, StoredMessagePart>();
  const toolParts = new Map<string, StoredMessagePart>();
  const toolNames = new Map<string, PrdToolName>();
  const attemptedToolCallIds = new Set<string>();
  const proposalIds: string[] = [];
  const pendingPayloads: PrdProposalResolvedPayload[] = [];
  const proposalPayloadById = new Map<string, PrdProposalResolvedPayload>();
  const flushedProposalIds = new Set<string>();
  let toolAttempts = 0;
  let invalidAttempt = false;
  let acceptedValid = false;
  let acceptedToolCallId: string | null = null;
  let acceptedOutput: PrdProposalToolOutput | null = null;
  let acceptedInputSummary: string | null = null;
  let acceptedClarificationToolCallId: string | null = null;
  let acceptedClarificationInput: AskClarifyingQuestionsInput | null = null;
  let recoveredClarificationFromText = false;
  let claimedTurnTool: "propose" | "clarify" | null = null;
  let finalProposal: PrdProposalDTO | null = null;
  let appliedInTurn = false;

  const toolCtx: PrdProposalTurnContext = {
    userId,
    projectId,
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

  const flushProposal = (payload: PrdProposalResolvedPayload): void => {
    if (flushedProposalIds.has(payload.proposal.id)) return;
    flushedProposalIds.add(payload.proposal.id);
    writeSse({ type: "data-proposal", data: payload, transient: true });
  };
  const flushPendingProposals = (): void => {
    for (const payload of pendingPayloads) flushProposal(payload);
  };

  let toolQueue: Promise<unknown> = Promise.resolve();
  const runProposalTool = (
    input: ProposePrdDocumentInput,
    toolCallId: string,
  ): Promise<PrdProposalToolOutput> => {
    if (claimedTurnTool === null) claimedTurnTool = "propose";
    if (claimedTurnTool !== "propose") {
      invalidAttempt = true;
      return Promise.resolve({
        status: "invalid",
        errors: [
          {
            path: "",
            message:
              "Clarifying questions were accepted for this turn. Do not also propose a document.",
          },
        ],
      });
    }
    const run = toolQueue.then(async () => {
      try {
        const result = await handlePrdProposal(input, toolCtx, (payload) => {
          pendingPayloads.push(payload);
          proposalPayloadById.set(payload.proposal.id, payload);
          finalProposal = payload.proposal;
          appliedInTurn = payload.applied;
          proposalIds.push(payload.proposal.id);
        });
        if (result.status === "applied" || result.status === "pending" || result.status === "unchanged") {
          acceptedValid = true;
          if (acceptedToolCallId === null) {
            acceptedToolCallId = toolCallId;
            acceptedOutput = result;
            acceptedInputSummary = input.summary.trim();
          }
        } else {
          invalidAttempt = true;
        }
        return result;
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

  const runClarifyingTool = (
    input: AskClarifyingQuestionsInput,
    toolCallId: string,
    allowed: boolean,
  ): Promise<{ status: "asked" } | { status: "not_asked" }> => {
    if (
      !allowed ||
      acceptedValid ||
      acceptedClarificationToolCallId !== null ||
      (claimedTurnTool !== null && claimedTurnTool !== "clarify")
    ) {
      return Promise.resolve({ status: "not_asked" });
    }
    const clean = sanitizeAskClarifyingQuestionsInput(input);
    if (!clean) return Promise.resolve({ status: "not_asked" });
    claimedTurnTool = "clarify";
    acceptedClarificationToolCallId = toolCallId;
    acceptedClarificationInput = clean;
    return Promise.resolve({ status: "asked" });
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

  const ensureToolPart = (toolCallId: string, toolName: PrdToolName): StoredMessagePart => {
    let part = toolParts.get(toolCallId);
    if (!part) {
      part = { type: toolPartType(toolName), toolCallId, state: "input-streaming" };
      toolParts.set(toolCallId, part);
      toolNames.set(toolCallId, toolName);
      parts.push(part);
    }
    return part;
  };

  const resolveToolName = (raw: LooseChunk, toolCallId: string): PrdToolName => {
    const rawName = typeof raw.toolName === "string" ? raw.toolName : "";
    if (rawName === ASK_CLARIFYING_QUESTIONS_TOOL_NAME) return ASK_CLARIFYING_QUESTIONS_TOOL_NAME;
    if (rawName === PROPOSE_PRD_TOOL_NAME) return PROPOSE_PRD_TOOL_NAME;
    return toolNames.get(toolCallId) ?? PROPOSE_PRD_TOOL_NAME;
  };

  const processChunk = (raw: LooseChunk): void => {
    const type = raw.type;
    if (!type) return;

    switch (type) {
      case "text-start": {
        const id = typeof raw.id === "string" ? raw.id : randomUUID();
        ensureTextPart(id);
        writeSse({ type: "text-start", id });
        return;
      }
      case "text-delta": {
        const id = typeof raw.id === "string" ? raw.id : "text";
        const part = ensureTextPart(id);
        const delta = typeof raw.delta === "string" ? raw.delta : "";
        part.text = `${typeof part.text === "string" ? part.text : ""}${delta}`;
        writeSse({ type: "text-delta", id, delta });
        return;
      }
      case "text-end": {
        writeSse({ type: "text-end", id: typeof raw.id === "string" ? raw.id : "" });
        return;
      }
      case "tool-input-start": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const toolName = resolveToolName(raw, toolCallId);
        const part = ensureToolPart(toolCallId, toolName);
        part.state = "input-streaming";
        delete part.input;
        delete part.output;
        if (!attemptedToolCallIds.has(toolCallId)) {
          attemptedToolCallIds.add(toolCallId);
          toolAttempts += 1;
        }
        writeSse({ type: "tool-input-start", toolCallId, toolName });
        return;
      }
      case "tool-input-delta":
        return;
      case "tool-input-available": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const toolName = resolveToolName(raw, toolCallId);
        const part = ensureToolPart(toolCallId, toolName);
        part.state = "input-available";
        const sanitized =
          toolName === ASK_CLARIFYING_QUESTIONS_TOOL_NAME
            ? sanitizeAskClarifyingQuestionsInput(raw.input)
            : sanitizePrdToolInput(raw.input);
        if (toolName === ASK_CLARIFYING_QUESTIONS_TOOL_NAME && !sanitized) {
          part.state = "output-error";
          delete part.input;
          delete part.output;
          invalidAttempt = true;
          // Hold back tool-input-error on clarifying calls; retry or text extraction may still succeed.
          return;
        }
        part.input = sanitized;
        writeSse({
          type: "tool-input-available",
          toolCallId,
          toolName,
          input: sanitized,
        });
        return;
      }
      case "tool-input-error": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const toolName = resolveToolName(raw, toolCallId);
        const part = ensureToolPart(toolCallId, toolName);
        part.state = "output-error";
        delete part.input;
        delete part.output;
        if (!attemptedToolCallIds.has(toolCallId)) {
          attemptedToolCallIds.add(toolCallId);
          toolAttempts += 1;
        }
        invalidAttempt = true;
        if (toolName !== ASK_CLARIFYING_QUESTIONS_TOOL_NAME) {
          writeSse({
            type: "tool-input-error",
            toolCallId,
            toolName,
            errorText: "Invalid tool input.",
          });
        }
        return;
      }
      case "tool-output-available": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const toolName = resolveToolName(raw, toolCallId);
        const part = ensureToolPart(toolCallId, toolName);
        part.state = "output-available";
        const output =
          toolName === ASK_CLARIFYING_QUESTIONS_TOOL_NAME
            ? normalizeClarifyingOutput(raw.output)
            : (sanitizePrdToolOutput(raw.output) ?? {
                status: "invalid" as const,
                errors: [{ path: "", message: "The tool output could not be read." }],
              });
        if (!output) {
          part.state = "output-error";
          writeSse({
            type: "tool-output-error",
            toolCallId,
            toolName,
            errorText: "The tool output could not be read.",
          });
          return;
        }
        part.output = output;
        writeSse({ type: "tool-output-available", toolCallId, toolName, output });
        if (toolName === PROPOSE_PRD_TOOL_NAME) {
          const proposalOutput = output as PrdProposalToolOutput;
          if (proposalOutput.status === "applied" || proposalOutput.status === "pending") {
            const payload = proposalOutput.proposalId
              ? proposalPayloadById.get(proposalOutput.proposalId)
              : undefined;
            if (payload) flushProposal(payload);
          }
        }
        return;
      }
      case "tool-output-error":
      case "tool-output-denied": {
        const toolCallId = typeof raw.toolCallId === "string" ? raw.toolCallId : "";
        if (!toolCallId) break;
        const toolName = resolveToolName(raw, toolCallId);
        const part = ensureToolPart(toolCallId, toolName);
        part.state = "output-error";
        writeSse({
          type: "tool-output-error",
          toolCallId,
          toolName,
          errorText: "The tool could not complete.",
        });
        return;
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
  };

  const runMockStream = async (
    projectTitle: string,
    currentDocument: PrdDocumentV1 | null,
    history: PrdModelHistoryMessage[],
    clarifyingAllowed: boolean,
    signal: AbortSignal,
  ): Promise<void> => {
    const turn = buildMockPrdTurn({
      prompt: text,
      currentDocument,
      projectTitle,
      history,
    });
    const replyText = turn.text;
    const toolCallId = `call_${randomUUID().replace(/-/g, "")}`;

    const streamReplyText = async (value: string): Promise<void> => {
      if (!value || value.trim().length === 0) return;
      const streamId = `text_${randomUUID().replace(/-/g, "")}`;
      processChunk({ type: "text-start", id: streamId });
      const tokens = value.split(/(\s+)/).filter((token) => token.length > 0);
      for (let i = 0; i < tokens.length; i += 2) {
        await abortableDelay(12, signal);
        processChunk({ type: "text-delta", id: streamId, delta: tokens.slice(i, i + 2).join("") });
      }
      processChunk({ type: "text-end", id: streamId });
    };

    if (turn.mode === "question") {
      await streamReplyText(replyText);
      return;
    }

    await streamReplyText(replyText);

    if (turn.mode === "questions") {
      const sanitizedInput = sanitizeAskClarifyingQuestionsInput(turn.clarifying);
      processChunk({
        type: "tool-input-start",
        toolCallId,
        toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
      });
      await abortableDelay(120, signal);
      if (!sanitizedInput) {
        processChunk({
          type: "tool-input-error",
          toolCallId,
          toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
        });
        invalidAttempt = true;
        logger.warn(
          { requestId: req.requestId, projectId, errorName: "MockClarifyingInputInvalid" },
          "mock clarifying questions rejected by schema",
        );
        return;
      }
      processChunk({
        type: "tool-input-available",
        toolCallId,
        toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
        input: sanitizedInput,
      });
      await abortableDelay(120, signal);
      const output = await runClarifyingTool(
        sanitizedInput,
        toolCallId,
        clarifyingAllowed,
      );
      processChunk({
        type: "tool-output-available",
        toolCallId,
        toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
        output,
      });
      return;
    }

    const rawInput = { summary: turn.summary, document: turn.document };
    const parsed = proposePrdToolInputSchema.safeParse(rawInput);
    processChunk({ type: "tool-input-start", toolCallId, toolName: PROPOSE_PRD_TOOL_NAME });
    await abortableDelay(120, signal);
    if (!parsed.success) {
      processChunk({ type: "tool-input-error", toolCallId, toolName: PROPOSE_PRD_TOOL_NAME });
      invalidAttempt = true;
      logger.warn(
        { requestId: req.requestId, projectId, errorName: "MockToolInputInvalid" },
        "mock prd tool input rejected by schema",
      );
      return;
    }
    const sanitizedInput = sanitizePrdToolInput(parsed.data);
    processChunk({
      type: "tool-input-available",
      toolCallId,
      toolName: PROPOSE_PRD_TOOL_NAME,
      input: sanitizedInput,
    });
    await abortableDelay(120, signal);
    const output = await runProposalTool(parsed.data, toolCallId);
    processChunk({ type: "tool-output-available", toolCallId, output });
  };

  const runLiveStream = async (
    stateInput: {
      projectTitle: string;
      revision: number;
      document: PrdDocumentV1 | null;
      pendingProposal: PrdPendingProposalSummary | null;
    },
    history: PrdModelHistoryMessage[],
    clarifyingAskedBefore: boolean,
    signal: AbortSignal,
    primaryModel: ResolvedAiModel,
  ): Promise<void> => {
    const fallbackModels = await getFreeFallbackModels(primaryModel);
    const candidates = [primaryModel, ...fallbackModels];
    const hasDocument = stateInput.revision >= 1 && stateInput.document !== null;
    const canAskClarifyingQuestions = !hasDocument && !clarifyingAskedBefore;
    const skipQuestionsRequested = explicitlySkipsQuestions(text);
    const forceClarifyFirst =
      canAskClarifyingQuestions && looksLikePrdCreationRequest(text) && !skipQuestionsRequested;
    const shouldDraftMarkdownPrd =
      (!hasDocument && (clarifyingAskedBefore || skipQuestionsRequested)) ||
      (hasDocument && !isLikelyQuestionOnly(text));
    const clarificationStage: PrdClarificationStage = hasDocument
      ? "fresh"
      : clarifyingAskedBefore
        ? "answered"
        : "fresh";
    const limitFor = (candidate: ResolvedAiModel): number =>
      candidate.maxCompletionTokens && candidate.maxCompletionTokens > 0
        ? Math.min(env.prdAiMaxOutputTokens, candidate.maxCompletionTokens)
        : env.prdAiMaxOutputTokens;

    const modelMessages: ModelMessage[] = [
      ...history.map((item): ModelMessage => ({ role: item.role, content: item.content })),
      { role: "user", content: text },
    ];

    // Fast, reliable Gemini-style Markdown PRD drafting path (no brittle 20KB nested JSON tool call).
    if (shouldDraftMarkdownPrd) {
      const indonesian =
        detectPrdClarifyingLocale(
          `${history.map((item) => item.content).join(" ")} ${text}`,
        ) === "id";
      const currentMarkdownNote =
        hasDocument && stateInput.document?.markdownContent
          ? `Current PRD document to revise (preserve unaffected sections and apply the requested change cleanly):\n\n${stateInput.document.markdownContent}`
          : hasDocument && stateInput.document
            ? `Current PRD title: ${stateInput.document.meta.title}. One-liner: ${stateInput.document.meta.oneLiner}. Summary: ${stateInput.document.meta.summary}. Produce an updated complete Markdown PRD incorporating the requested change.`
            : "This is the first PRD draft. Generate the complete MVP PRD & Technical Specification from the user's idea and clarifying answers.";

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
        let draftedMarkdown = "";
        let attemptFailed = false;
        let attemptError: unknown = null;
        let aborted = false;

        try {
          const result = streamText({
            model,
            instructions: [
              { role: "system", content: buildPrdMarkdownSystemPrompt() },
              { role: "system", content: currentMarkdownNote },
            ],
            messages: modelMessages,
            ...(providerOptions ? { providerOptions } : {}),
            maxOutputTokens: Math.min(limitFor(candidate), 10_000),
            maxRetries: 1,
            abortSignal: attemptController.signal,
          });

          for await (const chunk of result.textStream) {
            draftedMarkdown += chunk;
          }

          if (!attemptTimedOut && !signal.aborted) {
            try {
              const usage = await result.usage;
              inputTokens = typeof usage.inputTokens === "number" ? usage.inputTokens : null;
              outputTokens = typeof usage.outputTokens === "number" ? usage.outputTokens : null;
            } catch {
              // Ignore missing usage metadata.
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
        }

        if (attemptTimedOut && !clientAborted && !timedOut && !signal.aborted) {
          attemptFailed = true;
          attemptError = Object.assign(
            new Error(`Model attempt timed out after ${timeoutMs ?? 0}ms`),
            { name: "TimeoutError" },
          );
        }
        if (aborted) return;

        const cleanedMarkdown = cleanMarkdownDraftOutput(draftedMarkdown);
        const looksComplete =
          cleanedMarkdown.length >= 300 && /^#{1,2}\s+/m.test(cleanedMarkdown);

        if (!attemptFailed && looksComplete) {
          modelUsed = candidate.id;
          const document = buildPrdDocumentFromMarkdown({
            markdown: cleanedMarkdown,
            projectTitle: stateInput.projectTitle,
            prompt: text,
          });
          const summary = indonesian
            ? hasDocument
              ? `Memperbarui PRD & dokumentasi teknis ${document.meta.title} lengkap dengan diagram Mermaid, ERD, dan kontrak API.`
              : `Membuat PRD MVP & dokumentasi teknis lengkap untuk ${document.meta.title} (core features, diagram flow, sequence diagram, ERD, dan API contract).`
            : hasDocument
              ? `Updated the PRD & technical specification for ${document.meta.title} with Mermaid diagrams, ERD, and API contract.`
              : `Created a complete MVP PRD & technical specification for ${document.meta.title} (core features, flow & sequence diagrams, ERD, and API contract).`;
          const assistantReply = indonesian
            ? hasDocument
              ? `Saya sudah menyiapkan revisi PRD & spesifikasi teknis lengkap untuk **${document.meta.title}** (lengkap dengan diagram flow, sequence diagram, ERD, dan kontrak API). Tinjau ringkasan di bawah lalu terapkan jika sudah sesuai.`
              : `PRD MVP & spesifikasi teknis lengkap untuk **${document.meta.title}** sudah siap — mencakup RBAC, core features, diagram flow, sequence diagram, relasi database (ERD), dan API contract. Silakan baca di panel dokumen atau beri tahu bagian mana yang ingin diubah.`
            : hasDocument
              ? `I've prepared a revised PRD & technical specification for **${document.meta.title}** with flow & sequence diagrams, ERD, and API contract. Review the summary below and apply when ready.`
              : `Your complete MVP PRD & technical specification for **${document.meta.title}** is ready in the document reader — including RBAC, core features, flow & sequence diagrams, ERD, and API contract.`;

          const textId = `text_${randomUUID().replace(/-/g, "")}`;
          processChunk({ type: "text-start", id: textId });
          processChunk({ type: "text-delta", id: textId, delta: assistantReply });
          processChunk({ type: "text-end", id: textId });

          const toolCallId = `call_md_${randomUUID().replace(/-/g, "")}`;
          processChunk({ type: "tool-input-start", toolCallId, toolName: PROPOSE_PRD_TOOL_NAME });
          processChunk({
            type: "tool-input-available",
            toolCallId,
            toolName: PROPOSE_PRD_TOOL_NAME,
            input: { summary },
          });
          const output = await runProposalTool({ summary, document }, toolCallId);
          processChunk({
            type: "tool-output-available",
            toolCallId,
            toolName: PROPOSE_PRD_TOOL_NAME,
            output,
          });
          return;
        }

        const failure = describeProviderFailure(
          attemptError ?? new Error("Assistant returned an incomplete PRD draft."),
        );
        const nextCandidate = candidates[index + 1];
        const canFallback = nextCandidate !== undefined;

        logger.warn(
          {
            requestId: req.requestId,
            model: candidate.id,
            errorName: failure.errorName,
            statusCode: failure.statusCode,
            reason: failure.reason,
            draftChars: cleanedMarkdown.length,
            ...(canFallback ? { nextModel: nextCandidate.id } : {}),
          },
          canFallback
            ? "prd markdown draft failed; retrying next free model"
            : "prd markdown draft failed",
        );

        if (canFallback) {
          inputTokens = null;
          outputTokens = null;
          continue;
        }

        providerFailed = true;
        providerErrorText = failure.userMessage;
        return;
      }
      return;
    }

    const proposePrdTool = tool({
      description: PROPOSE_PRD_TOOL_DESCRIPTION,
      inputSchema: proposePrdToolInputSchema,
      execute: async (input: ProposePrdDocumentInput, options) => {
        const toolCallId =
          typeof options?.toolCallId === "string" && options.toolCallId.length > 0
            ? options.toolCallId
            : `call_${randomUUID().replace(/-/g, "")}`;
        return runProposalTool(input, toolCallId);
      },
    });
    const askClarifyingQuestionsTool = tool({
      description: ASK_CLARIFYING_QUESTIONS_TOOL_DESCRIPTION,
      inputSchema: askClarifyingToolInputSchema,
      execute: async (input: AskClarifyingQuestionsInput, options) => {
        const toolCallId =
          typeof options?.toolCallId === "string" && options.toolCallId.length > 0
            ? options.toolCallId
            : `call_${randomUUID().replace(/-/g, "")}`;
        return runClarifyingTool(input, toolCallId, canAskClarifyingQuestions);
      },
    });
    // Guarantee the first PRD creation request asks clarifying questions before drafting,
    // and guarantee replies after clarifying questions generate the PRD directly.
    const liveTools: ToolSet = forceClarifyFirst
      ? { [ASK_CLARIFYING_QUESTIONS_TOOL_NAME]: askClarifyingQuestionsTool }
      : {
          [PROPOSE_PRD_TOOL_NAME]: proposePrdTool,
          ...(canAskClarifyingQuestions && !skipQuestionsRequested
            ? { [ASK_CLARIFYING_QUESTIONS_TOOL_NAME]: askClarifyingQuestionsTool }
            : {}),
        };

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
          { role: "system", content: buildPrdSystemPrompt() },
          {
            role: "system",
            content: buildPrdStateMessage({ ...stateInput, clarificationStage }),
          },
        ],
        messages: modelMessages,
        tools: liveTools,
        stopWhen: ({ steps }) =>
          acceptedValid ||
          acceptedClarificationToolCallId !== null ||
          steps.length >= MAX_TOOL_ATTEMPTS + 1,
        prepareStep: ({ stepNumber }) => {
          if (
            acceptedValid ||
            acceptedClarificationToolCallId !== null ||
            toolAttempts >= MAX_TOOL_ATTEMPTS ||
            stepNumber >= MAX_TOOL_ATTEMPTS
          ) {
            return { toolChoice: "none" };
          }
          if (stepNumber === 0 && !hasDocument) {
            if (clarifyingAskedBefore) return { toolChoice: "required" };
            if (forceClarifyFirst) return { toolChoice: "required" };
            if (skipQuestionsRequested && looksLikePrdCreationRequest(text)) {
              return { toolChoice: "required" };
            }
          }
          return {};
        },
        ...(providerOptions ? { providerOptions } : {}),
        maxOutputTokens: forceClarifyFirst ? Math.min(limitFor(candidate), 4096) : limitFor(candidate),
        maxRetries: 1,
        abortSignal: attemptController.signal,
      });

      let attemptFailed = false;
      let attemptError: unknown = null;
      const uiStream = toUIMessageStream({
        stream: result.stream,
        tools: liveTools,
        sendStart: false,
        sendFinish: false,
        onError: (error) => {
          const errorName = error instanceof Error ? error.name : "UnknownError";
          const recoverable =
            error instanceof InvalidToolInputError ||
            errorName === "InvalidToolInputError" ||
            errorName === "AI_InvalidToolInputError";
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
      const emittedOutput =
        parts.length > 0 ||
        toolAttempts > 0 ||
        invalidAttempt ||
        acceptedValid ||
        proposalIds.length > 0 ||
        fatalError !== null;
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

  const buildFinalParts = (status: "complete" | "error" | "cancelled"): StoredMessagePart[] => {
    const result: StoredMessagePart[] = [];
    if (acceptedToolCallId) {
      let includedAccepted = false;
      const acceptedPart: StoredMessagePart = {
        type: toolPartType(PROPOSE_PRD_TOOL_NAME),
        toolCallId: acceptedToolCallId,
        state: "output-available",
      };
      if (acceptedInputSummary !== null) {
        acceptedPart.input = { summary: acceptedInputSummary };
      }
      if (acceptedOutput) acceptedPart.output = acceptedOutput;
      for (const part of parts) {
        if (part.type === "text") {
          result.push(part);
          continue;
        }
        if (
          part.type === toolPartType(PROPOSE_PRD_TOOL_NAME) &&
          part.toolCallId === acceptedToolCallId
        ) {
          result.push(acceptedPart);
          includedAccepted = true;
        }
      }
      if (!includedAccepted) result.push(acceptedPart);
      return result;
    }

    if (acceptedClarificationToolCallId) {
      const combinedText = parts
        .filter((part) => part.type === "text" && typeof part.text === "string")
        .map((part) => part.text as string)
        .join("\n")
        .trim();
      const introText = extractIntroBeforeClarifyingQuestions(combinedText);
      if (introText) {
        result.push({ type: "text", text: introText });
      }
      const acceptedPart: StoredMessagePart = {
        type: toolPartType(ASK_CLARIFYING_QUESTIONS_TOOL_NAME),
        toolCallId: acceptedClarificationToolCallId,
        state: "output-available",
        ...(acceptedClarificationInput ? { input: acceptedClarificationInput } : {}),
        output: { status: "asked" },
      };
      result.push(acceptedPart);
      return result;
    }

    const lastToolCallId = [...toolParts.keys()].at(-1) ?? null;
    const keepLastTool = status === "error" && lastToolCallId !== null;
    for (const part of parts) {
      if (part.type === "text") {
        result.push(part);
        continue;
      }
      const lastToolName = lastToolCallId ? toolNames.get(lastToolCallId) : undefined;
      if (
        keepLastTool &&
        lastToolName &&
        part.type === toolPartType(lastToolName) &&
        part.toolCallId === lastToolCallId
      ) {
        const errorPart: StoredMessagePart = {
          type: toolPartType(lastToolName),
          toolCallId: lastToolCallId,
          state: typeof part.state === "string" ? part.state : "output-error",
        };
        if (
          lastToolName === ASK_CLARIFYING_QUESTIONS_TOOL_NAME &&
          part.input !== undefined
        ) {
          const input = sanitizeAskClarifyingQuestionsInput(part.input);
          if (input) errorPart.input = input;
        } else if (part.input !== undefined) {
          errorPart.input = sanitizePrdToolInput(part.input);
        }
        if (part.output !== undefined) {
          if (lastToolName === ASK_CLARIFYING_QUESTIONS_TOOL_NAME) {
            const output = normalizeClarifyingOutput(part.output);
            if (output) errorPart.output = output;
          } else {
            const output = sanitizePrdToolOutput(part.output);
            if (output) errorPart.output = output;
          }
        }
        result.push(errorPart);
      }
    }
    return result;
  };

  try {
    const freshRows = await db
      .select({ project: prdProjects, documentRow: prdDocuments })
      .from(prdProjects)
      .innerJoin(prdDocuments, eq(prdDocuments.projectId, prdProjects.id))
      .where(
        and(
          eq(prdProjects.id, projectId),
          eq(prdProjects.ownerId, userId),
          isNull(prdProjects.archivedAt),
        ),
      )
      .limit(1);
    const fresh = freshRows[0];
    if (!fresh) {
      throw new AppError("NOT_FOUND", "PRD project not found.");
    }

    revisionAtStart = fresh.documentRow.revision;
    let currentDocument: PrdDocumentV1 | null = null;
    if (fresh.documentRow.revision > 0) {
      if (!fresh.documentRow.document) {
        throw new AppError("INTERNAL_ERROR", "Something went wrong on our side. Try again.");
      }
      const valid = validatePrdDocument(fresh.documentRow.document);
      if (!valid.ok) {
        logger.error(
          {
            requestId: req.requestId,
            projectId,
            issueCount: valid.issues.length,
            firstIssuePath: valid.issues[0]?.path ?? "",
          },
          "stored prd document failed validation before chat",
        );
        throw new AppError("INTERNAL_ERROR", "Something went wrong on our side. Try again.");
      }
      currentDocument = valid.document;
    }

    const history = await loadPrdModelHistory(conversationId, userRow.id);
    const pendingSummary = await loadPendingProposalSummary(projectId);
    const clarifyingAskedBefore =
      currentDocument === null
        ? history.some((item) => item.askedClarifyingQuestions) ||
          (await hasClarifyingQuestionsMessage(conversationId))
        : false;

    assistantCreatedAt = new Date(Math.max(Date.now(), lockAt.getTime() + 1));
    await db.insert(prdMessages).values({
      id: assistantId,
      conversationId,
      projectId,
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
    }, env.prdAiTimeoutMs);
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
      await runMockStream(
        fresh.project.title,
        currentDocument,
        history,
        currentDocument === null && !clarifyingAskedBefore,
        abortController.signal,
      );
    } else {
      await runLiveStream(
        {
          projectTitle: fresh.project.title,
          revision: fresh.documentRow.revision,
          document: currentDocument,
          pendingProposal: pendingSummary,
        },
        history,
        clarifyingAskedBefore,
        abortController.signal,
        resolvedModel,
      );
    }
    flushPendingProposals();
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
          projectId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "prd chat stream failed",
      );
    }
  } finally {
    if (timer) clearTimeout(timer);
    res.off("close", onClose);

    if (!headersSent) {
      if (assistantRowExists) {
        try {
          await db.delete(prdMessages).where(eq(prdMessages.id, assistantId));
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to clean up prd assistant placeholder",
          );
        }
      }
      if (lockHeld) {
        try {
          await db
            .update(prdProjects)
            .set({ aiGenerationStartedAt: null })
            .where(
              and(
                eq(prdProjects.id, projectId),
                eq(prdProjects.aiGenerationStartedAt, lockTime),
              ),
            );
          lockHeld = false;
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to release prd chat lock",
          );
        }
      }
    } else {
      let status: "complete" | "error" | "cancelled" = "complete";
      let errorCode: string | null = null;

      const finalTextBeforeDecision = parts
        .filter((part) => part.type === "text" && typeof part.text === "string")
        .map((part) => (part.text as string).trim())
        .filter((value) => value.length > 0)
        .join("\n\n");

      // If a free model failed JSON tool calling on turn 1 (or stalled after writing questions),
      // recover its plain-text clarifying questions directly into an interactive card.
      if (
        !clientAborted &&
        fatalError === null &&
        revisionAtStart === 0 &&
        !acceptedValid &&
        acceptedClarificationToolCallId === null &&
        finalTextBeforeDecision.length > 0
      ) {
        const recovered = extractClarifyingQuestionsFromText(finalTextBeforeDecision);
        if (recovered) {
          const recoveredCallId = `call_text_${randomUUID().replace(/-/g, "")}`;
          acceptedClarificationToolCallId = recoveredCallId;
          acceptedClarificationInput = recovered;
          recoveredClarificationFromText = true;
          providerFailed = false;
          sawStreamError = false;
          streamFailure = null;
          timedOut = false;
          logger.info(
            {
              requestId: req.requestId,
              projectId,
              model: modelUsed,
              questionCount: recovered.questions.length,
            },
            "recovered clarifying questions from assistant text",
          );
        }
      }

      if (fatalError !== null) {
        status = "error";
        const rawCode = fatalError instanceof AppError ? fatalError.code : "INTERNAL_ERROR";
        errorCode = rawCode === "AI_PROVIDER_ERROR" ? "AI_PROVIDER_ERROR" : "INTERNAL_ERROR";
      } else if (recoveredClarificationFromText || acceptedClarificationToolCallId !== null) {
        status = "complete";
        errorCode = null;
      } else if (timedOut || streamFailure !== null || sawStreamError || providerFailed) {
        status = "error";
        errorCode = "AI_PROVIDER_ERROR";
      } else if (clientAborted) {
        status = "cancelled";
        errorCode = null;
      } else {
        const hadAttempts = toolAttempts > 0 || invalidAttempt;
        if (acceptedValid) {
          status = "complete";
        } else if (revisionAtStart === 0) {
          if (!hadAttempts && isClarifyingQuestionResponse(finalTextBeforeDecision)) {
            status = "complete";
          } else {
            status = "error";
            errorCode = "AI_GENERATION_FAILED";
          }
        } else if (hadAttempts) {
          status = "error";
          errorCode = "AI_GENERATION_FAILED";
        } else if (parts.length === 0) {
          status = "error";
          errorCode = "AI_PROVIDER_ERROR";
        } else {
          status = "complete";
        }
      }

      if (status === "error" && timedOut && !providerErrorText) {
        providerErrorText = "The AI model took too long to respond. Try again or choose another model.";
      }

      const finishedAt = new Date();
      const finalParts = buildFinalParts(status);
      const deletePlaceholder =
        status === "cancelled" && finalParts.length === 0 && proposalIds.length === 0;
      let finalMessageDto: PrdChatMessageDTO | null = null;

      if (deletePlaceholder) {
        try {
          await db.delete(prdMessages).where(eq(prdMessages.id, assistantId));
          assistantRowExists = false;
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to remove empty cancelled prd assistant message",
          );
        }
      } else {
        const textContent = finalParts
          .filter((part) => part.type === "text" && typeof part.text === "string")
          .map((part) => (part.text as string).trim())
          .filter((value) => value.length > 0)
          .join("\n\n");
        try {
          const [row] = await db
            .update(prdMessages)
            .set({ parts: finalParts, textContent, status, errorCode })
            .where(eq(prdMessages.id, assistantId))
            .returning();
          if (row) finalMessageDto = toPrdMessageDTO(row);
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to persist prd assistant message",
          );
        }
      }

      try {
        await db
          .update(prdConversations)
          .set({ updatedAt: finishedAt })
          .where(eq(prdConversations.id, conversationId));
        await db.update(prdProjects).set({ updatedAt: finishedAt }).where(eq(prdProjects.id, projectId));
      } catch (error) {
        logger.error(
          { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
          "failed to update prd conversation timestamps",
        );
      }

      try {
        await db
          .insert(prdAiUsageEvents)
          .values({
            requestId: req.requestId,
            userId,
            projectId,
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
          "failed to record prd ai usage event",
        );
      }

      if (lockHeld) {
        try {
          await db
            .update(prdProjects)
            .set({ aiGenerationStartedAt: null })
            .where(
              and(
                eq(prdProjects.id, projectId),
                eq(prdProjects.aiGenerationStartedAt, lockTime),
              ),
            );
          lockHeld = false;
        } catch (error) {
          logger.error(
            { requestId: req.requestId, errorName: error instanceof Error ? error.name : "UnknownError" },
            "failed to release prd chat lock",
          );
        }
      }

      if (!res.writableEnded && !res.destroyed) {
        flushPendingProposals();
        if (
          recoveredClarificationFromText &&
          acceptedClarificationToolCallId &&
          acceptedClarificationInput
        ) {
          writeSse({
            type: "tool-input-start",
            toolCallId: acceptedClarificationToolCallId,
            toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
          });
          writeSse({
            type: "tool-input-available",
            toolCallId: acceptedClarificationToolCallId,
            toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
            input: acceptedClarificationInput,
          });
          writeSse({
            type: "tool-output-available",
            toolCallId: acceptedClarificationToolCallId,
            toolName: ASK_CLARIFYING_QUESTIONS_TOOL_NAME,
            output: { status: "asked" },
          });
        }
        if (status === "error") {
          writeSse({
            type: "data-assistant-error",
            data: {
              message: finalMessageDto,
              code: errorCode ?? "AI_PROVIDER_ERROR",
              errorText: errorTextFor(errorCode, providerErrorText),
            },
            transient: true,
          });
        } else {
          writeSse({
            type: "data-assistant-done",
            data: {
              message: finalMessageDto,
              ...(finalProposal ? { proposal: finalProposal, applied: appliedInTurn } : {}),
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
          projectId,
          model: modelUsed,
          requestedModel,
          status,
          errorCode,
          latencyMs: Math.max(0, Date.now() - startedAt),
          inputTokens,
          outputTokens,
          toolAttempts,
          hadProposal: proposalIds.length > 0,
          applied: appliedInTurn,
        },
        "prd chat turn finished",
      );
    }
  }

  if (setupError) {
    throw setupError;
  }
}
