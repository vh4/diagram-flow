"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import {
  PRD_MAX_CHAT_PROMPT_CHARS,
  detectPrdClarifyingLocale,
  extractIntroBeforeClarifyingQuestions,
  parsePrdClarificationAnswersMessage,
} from "@wb/prd-core";
import { Button } from "@/components/ui/button";
import { ModelPicker } from "@/components/workspace/model-picker";
import type { PrdChatMessageDTO, PrdToolProposalPart } from "@/lib/api/prd-types";
import { usePrdWorkspaceStore } from "@/lib/store/prd-workspace-store";
import { cn } from "@/lib/utils";
import {
  PrdClarifyingQuestionsCard,
  PrdClarifyingQuestionsSkeleton,
} from "./prd-clarifying-questions-card";
import { PrdMarkdown } from "./prd-markdown";
import { PrdProposalCard, PrdProposalPlaceholder } from "./prd-proposal-card";

const SUGGESTIONS = [
  "Booking app for barbershops with deposits and reminders",
  "Coffee shop ordering app for pickup and loyalty",
  "Internal expense approval tool for small teams",
  "Mobile habit tracker with streaks and reminders",
];

const GENERATING_STEPS = [
  "Product requirements",
  "Technical architecture",
  "Sequence & flow diagrams",
  "Step-by-step build plan",
  "Technical lifecycle",
];

function userTextOf(message: PrdChatMessageDTO): string {
  return message.parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function previousUserText(messages: PrdChatMessageDTO[], assistantIndex: number): string | null {
  for (let index = assistantIndex - 1; index >= 0; index -= 1) {
    const candidate = messages[index];
    if (candidate.role !== "user") continue;
    const text = userTextOf(candidate);
    if (text) return text;
  }
  return null;
}

function followingUserText(messages: PrdChatMessageDTO[], assistantIndex: number): string | null {
  for (let index = assistantIndex + 1; index < messages.length; index += 1) {
    const candidate = messages[index];
    if (candidate.role !== "user") continue;
    const text = userTextOf(candidate);
    if (text) return text;
  }
  return null;
}

function assistantErrorMessage(errorCode: string | null): string {
  if (errorCode === "AI_GENERATION_FAILED") {
    return "The assistant couldn't finish a valid document. Your previous document is unchanged. Try again.";
  }
  return "The assistant couldn't finish that response. Try again.";
}

function InfoCard({
  tone,
  title,
  children,
}: {
  tone: "neutral" | "warning" | "danger";
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-3.5 py-3",
        tone === "warning"
          ? "border-[#f3d9a4] bg-[#fffbf2]"
          : tone === "danger"
            ? "border-[#f5c2c4] bg-danger-soft"
            : "border-line bg-muted/50",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1.5 text-[12px] font-bold",
          tone === "warning"
            ? "text-[#8a5208]"
            : tone === "danger"
              ? "text-danger"
              : "text-ink",
        )}
      >
        {tone === "neutral" ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {title}
      </p>
      <div className="mt-1 text-[12px] leading-relaxed text-ink-muted">{children}</div>
    </div>
  );
}

function ProposalOutput({
  output,
  proposals,
}: {
  output: NonNullable<PrdToolProposalPart["output"]>;
  proposals: ReturnType<typeof usePrdWorkspaceStore.getState>["proposals"];
}) {
  if (output.status === "unchanged") {
    return (
      <InfoCard tone="neutral" title="No changes">
        {output.summary ?? "The assistant reviewed the document and proposed no changes."}
      </InfoCard>
    );
  }
  if (output.status === "invalid") {
    return (
      <InfoCard tone="warning" title="No valid update">
        The assistant&apos;s draft didn&apos;t pass validation, so your document is unchanged. Try
        rephrasing your request.
      </InfoCard>
    );
  }
  const proposalId = output.proposalId;
  const proposal = proposalId ? proposals[proposalId] : undefined;
  if (!proposal) return <PrdProposalPlaceholder />;
  return <PrdProposalCard proposal={proposal} />;
}

function ClarificationAnswersBubble({ text }: { text: string }) {
  const parsed = parsePrdClarificationAnswersMessage(text);
  if (!parsed) {
    return (
      <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-[#1b3f9e]">
        {text}
      </div>
    );
  }
  const indonesian =
    detectPrdClarifyingLocale(parsed.map((item) => `${item.question} ${item.answer}`).join(" ")) ===
    "id";
  return (
    <div className="max-w-[92%] rounded-2xl rounded-br-md border border-primary/20 bg-primary-soft px-3.5 py-2.5 text-[#1b3f9e]">
      <p className="text-[11px] font-bold uppercase tracking-[0.04em] text-[#1b3f9e]/75">
        {indonesian ? "Jawaban klarifikasi" : "Clarification answers"}
      </p>
      <ul className="mt-2 space-y-1.5">
        {parsed.map((item, idx) => (
          <li key={`${item.question}-${idx}`} className="text-[12px] leading-snug">
            <span className="block font-medium text-[#1b3f9e]/75">
              {idx + 1}. {item.question}
            </span>
            <span
              className={cn(
                "mt-0.5 inline-block font-semibold",
                item.kind === "skipped" ? "italic text-[#1b3f9e]/60" : "text-[#1b3f9e]",
              )}
            >
              {item.kind === "skipped"
                ? indonesian
                  ? "Dilewati (pakai rekomendasi)"
                  : "Skipped (using recommended default)"
                : item.answer}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GeneratingCard({ onStop }: { onStop: () => void }) {
  return (
    <div
      role="status"
      className="anim-fade-up rounded-xl border border-[#c9d8ff] bg-primary-soft/40 p-3.5"
    >
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        <p className="text-[13px] font-bold tracking-[-0.01em] text-[#1b3f9e]">
          Drafting your complete PRD
        </p>
      </div>
      <ul className="mt-2.5 space-y-1.5 pl-0.5">
        {GENERATING_STEPS.map((step) => (
          <li key={step} className="flex items-center gap-2 text-[12px] font-medium text-[#1b3f9e]/90">
            <span className="wb-dot h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            {step}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#c9d8ff] pt-2.5">
        <p className="text-[11px] leading-relaxed text-[#1b3f9e]/75">
          Writing a full document revision — this can take up to a minute.
        </p>
        <Button variant="secondary" size="sm" onClick={onStop}>
          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
          Stop
        </Button>
      </div>
    </div>
  );
}

export function PrdChatPanel({
  onClose,
  focusSeq = 0,
}: {
  onClose?: () => void;
  focusSeq?: number;
}) {
  const messages = usePrdWorkspaceStore((state) => state.messages);
  const documentDto = usePrdWorkspaceStore((state) => state.document);
  const proposals = usePrdWorkspaceStore((state) => state.proposals);
  const pendingProposalId = usePrdWorkspaceStore((state) => state.pendingProposalId);
  const streaming = usePrdWorkspaceStore((state) => state.streaming);
  const generationStage = usePrdWorkspaceStore((state) => state.generationStage);
  const chatError = usePrdWorkspaceStore((state) => state.chatError);
  const composerPrefill = usePrdWorkspaceStore((state) => state.composerPrefill);
  const sendMessage = usePrdWorkspaceStore((state) => state.sendMessage);
  const stopStreaming = usePrdWorkspaceStore((state) => state.stopStreaming);
  const clearChatError = usePrdWorkspaceStore((state) => state.clearChatError);
  const prefillComposer = usePrdWorkspaceStore((state) => state.prefillComposer);
  const aiProvider = usePrdWorkspaceStore((state) => state.aiProvider);
  const availableModels = usePrdWorkspaceStore((state) => state.availableModels);
  const aiDefaultModel = usePrdWorkspaceStore((state) => state.aiDefaultModel);
  const selectedModel = usePrdWorkspaceStore((state) => state.selectedModel);
  const modelsLoading = usePrdWorkspaceStore((state) => state.modelsLoading);
  const modelsLoaded = usePrdWorkspaceStore((state) => state.modelsLoaded);
  const modelsError = usePrdWorkspaceStore((state) => state.modelsError);
  const loadModels = usePrdWorkspaceStore((state) => state.loadModels);
  const setSelectedModel = usePrdWorkspaceStore((state) => state.setSelectedModel);

  const [input, setInput] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pinnedRef = useRef(true);
  const lastPrefillSeq = useRef(0);
  const inputLatestRef = useRef("");

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const handleRetryModels = useCallback(() => {
    void loadModels(true);
  }, [loadModels]);

  const resizeTextarea = useCallback(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`;
  }, []);

  useEffect(() => {
    if (!composerPrefill || composerPrefill.seq === lastPrefillSeq.current) return;
    lastPrefillSeq.current = composerPrefill.seq;
    if (composerPrefill.mode === "ifEmpty" && inputLatestRef.current.trim().length > 0) return;
    inputLatestRef.current = composerPrefill.text;
    setInput(composerPrefill.text);
    const frame = requestAnimationFrame(() => {
      resizeTextarea();
      const element = textareaRef.current;
      if (!element) return;
      element.focus({ preventScroll: true });
      element.setSelectionRange(element.value.length, element.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [composerPrefill, resizeTextarea]);

  useEffect(() => {
    if (focusSeq <= 0) return;
    const frame = requestAnimationFrame(() => {
      textareaRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusSeq]);

  useEffect(() => {
    const element = logRef.current;
    if (!element || !pinnedRef.current) return;
    const frame = requestAnimationFrame(() => {
      element.scrollTop = element.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, streaming, pendingProposalId, chatError]);

  const handleLogScroll = () => {
    const element = logRef.current;
    if (!element) return;
    pinnedRef.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 80;
  };

  const renderedProposalIds = new Set<string>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type !== "tool-proposePrdDocument") continue;
      if (part.state !== "output-available" || !part.output) continue;
      if (part.output.status === "applied" || part.output.status === "pending") {
        if (part.output.proposalId) renderedProposalIds.add(part.output.proposalId);
      }
    }
  }
  const fallbackPendingProposal =
    pendingProposalId && !renderedProposalIds.has(pendingProposalId)
      ? proposals[pendingProposalId]
      : undefined;

  const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant");
  const streamingAssistant =
    lastAssistant && lastAssistant.metadata.status === "streaming" ? lastAssistant : null;
  const hasStreamingToolOutput =
    streamingAssistant?.parts.some(
      (part) =>
        (part.type === "tool-proposePrdDocument" ||
          part.type === "tool-askClarifyingQuestions") &&
        part.state === "output-available",
    ) ?? false;
  const hasStreamingText =
    streamingAssistant?.parts.some((part) => part.type === "text" && part.text.trim().length > 0) ??
    false;
  const priorAskedClarifying = messages.some(
    (message) =>
      message.role === "assistant" &&
      message.id !== streamingAssistant?.id &&
      message.parts.some((part) => part.type === "tool-askClarifyingQuestions"),
  );
  const draftingInitialPrd = !documentDto && priorAskedClarifying;
  const streamingRawText =
    streamingAssistant?.parts
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim() ?? "";
  const streamingHasClarifyingTool =
    streamingAssistant?.parts.some((part) => part.type === "tool-askClarifyingQuestions") ?? false;
  const streamingLooksLikeClarifyingIntro =
    streamingHasClarifyingTool ||
    /:\s*$/.test(streamingRawText) ||
    /\b(pertanyaan|clarifying|questions|jawab beberapa)\b/i.test(streamingRawText);
  const preparingClarifying =
    streaming &&
    !documentDto &&
    !priorAskedClarifying &&
    !hasStreamingToolOutput &&
    streamingLooksLikeClarifyingIntro;
  const showGenerating =
    streaming &&
    !hasStreamingToolOutput &&
    !preparingClarifying &&
    (!hasStreamingText || draftingInitialPrd);

  const trimmed = input.trim();
  const canSend = trimmed.length > 0 && !streaming;

  const handleSend = () => {
    if (!canSend) return;
    pinnedRef.current = true;
    inputLatestRef.current = "";
    setInput("");
    const element = textareaRef.current;
    if (element) element.style.height = "auto";
    void sendMessage(trimmed);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter") return;
    if (event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    handleSend();
  };

  const statusText = streaming
    ? generationStage === "applying"
      ? "Applying changes…"
      : draftingInitialPrd
        ? "Generating document…"
        : preparingClarifying
          ? "Preparing questions…"
          : "Thinking…"
    : chatError
      ? "Something went wrong"
      : "Ready";

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-white">
      <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-bold tracking-[-0.01em] text-ink">Assistant</p>
          <p className="text-[11.5px] font-medium text-ink-muted">PRD &amp; technical docs copilot</p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-ink-muted">
          <span
            aria-hidden="true"
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              streaming
                ? "wb-dot bg-primary"
                : chatError
                  ? "bg-danger"
                  : "bg-success",
            )}
          />
          <span className="sr-only">Assistant status: </span>
          {statusText}
        </span>
      </header>

      <div
        ref={logRef}
        onScroll={handleLogScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label="Assistant conversation"
        className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 && !streaming ? (
          <div className="anim-fade-up">
            <h3 className="text-[16px] font-bold tracking-[-0.02em] text-ink">
              What are we building?
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">
              Share your app idea. The assistant asks a few quick multiple-choice questions so
              the plan matches your choices, then drafts a complete MVP PRD with architecture,
              diagrams, a build plan, and a lifecycle. You can refine it with follow-up messages.
            </p>
            <div className="mt-4 space-y-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => prefillComposer(suggestion, "replace")}
                  className="block w-full rounded-xl border border-line bg-white px-3 py-2.5 text-left text-[12.5px] font-medium leading-snug text-ink transition-colors hover:border-primary/40 hover:bg-primary-soft/40 focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message, messageIndex) => {
              if (message.role === "user") {
                const text = userTextOf(message);
                if (!text) return null;
                return (
                  <div key={message.id} className="flex justify-end">
                    <ClarificationAnswersBubble text={text} />
                  </div>
                );
              }

              const isStreamingMessage = message.metadata.status === "streaming" && streaming;
              const lastPartIndex = message.parts.length - 1;
              const renderedParts = message.parts.filter((part) => {
                if (part.type === "text") return part.text.length > 0;
                if (part.state === "output-available" || part.state === "output-error") return true;
                return false;
              });
              const isError = message.metadata.status === "error";
              const isCancelled = message.metadata.status === "cancelled";
              if (renderedParts.length === 0 && !isError && !isCancelled) return null;

              const retryText = isError ? previousUserText(messages, messageIndex) : null;
              const followingAnswer = followingUserText(messages, messageIndex);
              const hasNonEmptyText = message.parts.some(
                (part) => part.type === "text" && part.text.trim().length > 0,
              );
              const hasClarifyingPart = message.parts.some(
                (part) => part.type === "tool-askClarifyingQuestions",
              );
              const hasValidClarifyingPart = message.parts.some(
                (part) =>
                  part.type === "tool-askClarifyingQuestions" &&
                  part.state === "output-available" &&
                  Boolean(part.input) &&
                  Boolean(part.output),
              );
              const hasValidProposalPart = message.parts.some(
                (part) =>
                  part.type === "tool-proposePrdDocument" &&
                  part.state === "output-available" &&
                  part.output &&
                  part.output.status !== "invalid",
              );
              const syncHoldClarifyingIntro =
                isStreamingMessage &&
                !documentDto &&
                !priorAskedClarifying &&
                !hasValidClarifyingPart &&
                preparingClarifying;
              const combinedClarifyingText = hasValidClarifyingPart
                ? message.parts
                    .filter((part): part is { type: "text"; text: string } => part.type === "text")
                    .map((part) => part.text)
                    .join("\n")
                : "";
              const cleanClarifyingIntro = hasValidClarifyingPart
                ? extractIntroBeforeClarifyingQuestions(combinedClarifyingText)
                : "";
              const waitingLocale = syncHoldClarifyingIntro
                ? detectPrdClarifyingLocale(
                    `${previousUserText(messages, messageIndex) ?? ""} ${streamingRawText}`,
                  )
                : "en";
              const orderedParts = hasClarifyingPart
                ? [
                    ...message.parts
                      .map((part, partIndex) => ({ part, partIndex }))
                      .filter((entry) => entry.part.type === "text"),
                    ...message.parts
                      .map((part, partIndex) => ({ part, partIndex }))
                      .filter((entry) => entry.part.type !== "text"),
                  ]
                : message.parts.map((part, partIndex) => ({ part, partIndex }));

              return (
                <div key={message.id} className="flex items-start gap-2.5">
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"
                    aria-hidden="true"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-2">
                    {syncHoldClarifyingIntro ? (
                      <PrdClarifyingQuestionsSkeleton locale={waitingLocale} />
                    ) : null}
                    {hasValidClarifyingPart && cleanClarifyingIntro ? (
                      <PrdMarkdown text={cleanClarifyingIntro} />
                    ) : null}
                    {orderedParts.map(({ part, partIndex }) => {
                      if (part.type === "text") {
                        if (hasValidClarifyingPart || syncHoldClarifyingIntro) return null;
                        if (!part.text) return null;
                        return (
                          <PrdMarkdown
                            key={`text-${partIndex}`}
                            text={part.text}
                            caret={isStreamingMessage && partIndex === lastPartIndex}
                          />
                        );
                      }
                      if (part.type === "tool-askClarifyingQuestions") {
                        if (part.state === "output-error") {
                          // Hide intermediate failed attempts while the assistant is still retrying or once a valid card succeeded.
                          if (isStreamingMessage || hasValidClarifyingPart) return null;
                          return (
                            <InfoCard
                              key={`tool-${partIndex}`}
                              tone="warning"
                              title="Questions unavailable"
                            >
                              The assistant couldn&apos;t prepare its clarifying questions.
                              Your document is unchanged. Send your idea again to retry.
                            </InfoCard>
                          );
                        }
                        if (
                          part.state !== "output-available" ||
                          !part.input ||
                          !part.output
                        ) {
                          return null;
                        }
                        return (
                          <PrdClarifyingQuestionsCard
                            key={`tool-${partIndex}`}
                            input={part.input}
                            toolCallId={part.toolCallId}
                            answered={followingAnswer !== null}
                            showIntro={hasValidClarifyingPart ? !cleanClarifyingIntro : !hasNonEmptyText}
                            disabled={streaming}
                            onSubmit={(answerText) => {
                              pinnedRef.current = true;
                              void sendMessage(answerText);
                            }}
                          />
                        );
                      }
                      if (part.type !== "tool-proposePrdDocument") return null;
                      if (part.state === "output-error") {
                        if (isStreamingMessage || hasValidProposalPart) return null;
                        return (
                          <InfoCard key={`tool-${partIndex}`} tone="warning" title="Drafting failed">
                            The assistant ran into a problem while drafting. Your document is
                            unchanged.
                          </InfoCard>
                        );
                      }
                      if (part.state !== "output-available" || !part.output) return null;
                      return (
                        <ProposalOutput
                          key={`tool-${partIndex}`}
                          output={part.output}
                          proposals={proposals}
                        />
                      );
                    })}

                    {isError ? (
                      <div
                        role="alert"
                        className="rounded-xl border border-[#f3d9a4] bg-[#fffbf2] px-3.5 py-3"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] leading-relaxed text-[#8a5208]">
                              {assistantErrorMessage(message.metadata.errorCode)}
                            </p>
                            {retryText ? (
                              <button
                                type="button"
                                onClick={() => prefillComposer(retryText, "replace")}
                                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#f3d9a4] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#8a5208] transition-colors hover:bg-warning-soft focus-visible:ring-2 focus-visible:ring-primary/40"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                Try again
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {isCancelled ? (
                      <p className="text-[12px] italic text-ink-muted">Generation stopped</p>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {fallbackPendingProposal ? (
              <div className="pl-[38px]">
                <PrdProposalCard proposal={fallbackPendingProposal} />
              </div>
            ) : null}

            {showGenerating ? <GeneratingCard onStop={stopStreaming} /> : null}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-line bg-white px-3.5 pb-3 pt-3">
        {chatError ? (
          <div
            role="alert"
            className="mb-2.5 flex items-start gap-2 rounded-xl border border-[#f5c2c4] bg-danger-soft px-3 py-2.5 text-[12px] leading-relaxed text-danger"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p>{chatError.message}</p>
              {chatError.retryAfterSeconds && chatError.retryAfterSeconds > 0 ? (
                <p className="mt-0.5 font-semibold">
                  Try again in {chatError.retryAfterSeconds}s.
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={clearChatError}
              aria-label="Dismiss error"
              className="-mr-1 -mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-danger/80 transition-colors hover:bg-white/60 hover:text-danger focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {streaming ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#c9d8ff] bg-primary-soft/60 px-3 py-2">
            <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-[#1b3f9e]">
              <span
                className="wb-dot h-2 w-2 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <span className="truncate">
                {generationStage === "applying" ? "Applying changes…" : "Generating response…"}
              </span>
            </span>
            <Button variant="secondary" size="sm" onClick={stopStreaming}>
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              Stop
            </Button>
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-white p-1.5 pl-3 shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
            <div className="flex items-center gap-1.5 pb-0.5 pl-0.5 empty:hidden">
              <ModelPicker
                provider={aiProvider}
                models={availableModels}
                selectedModel={selectedModel}
                defaultModel={aiDefaultModel}
                loading={modelsLoading}
                loaded={modelsLoaded}
                error={modelsError}
                disabled={streaming}
                onSelect={setSelectedModel}
                onRetry={handleRetryModels}
              />
            </div>
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(event) => {
                  inputLatestRef.current = event.target.value;
                  setInput(event.target.value);
                  resizeTextarea();
                }}
                onKeyDown={handleKeyDown}
                rows={1}
                maxLength={PRD_MAX_CHAT_PROMPT_CHARS}
                aria-label="Message to assistant"
                placeholder="Describe your app idea or ask for a change…"
                className="scroll-thin max-h-[132px] min-h-[38px] w-full flex-1 resize-none bg-transparent py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-muted/70"
              />
              <Button
                variant="primary"
                size="icon"
                onClick={handleSend}
                disabled={!canSend}
                aria-label="Send message"
                title="Send message (Enter)"
                className="h-9 w-9 shrink-0 rounded-lg"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {input.length >= 3600 ? (
              <p
                className={cn(
                  "pb-1 pr-1 text-right text-[10.5px] font-semibold tabular-nums",
                  input.length >= PRD_MAX_CHAT_PROMPT_CHARS ? "text-danger" : "text-ink-muted",
                )}
              >
                {input.length}/{PRD_MAX_CHAT_PROMPT_CHARS}
              </p>
            ) : null}
          </div>
        )}

        <p className="mt-2 text-[10.5px] leading-relaxed text-ink-muted">
          AI drafts can be wrong. Review before sharing. Don&apos;t include passwords, keys, or
          personal data.
        </p>
      </div>
    </div>
  );
}
