"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Loader2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { ProposalDiff } from "@wb/flow-core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModelPicker } from "@/components/workspace/model-picker";
import type { ChatMessage, ProposalDTO, ToolPart } from "@/lib/api/types";
import { PROMPT_STARTERS } from "@/lib/prompts";
import { isProposalStale, useWorkspaceStore } from "@/lib/store/workspace-store";
import { charCount, cn, pluralize } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Restricted markdown (paragraphs, bullet lists, bold, inline code only)
// ---------------------------------------------------------------------------

const INLINE_PATTERN = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;

function renderInline(text: string): ReactNode[] {
  const output: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  INLINE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null = INLINE_PATTERN.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      output.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      output.push(<strong key={`b-${key++}`}>{match[1]}</strong>);
    } else if (match[2] !== undefined) {
      output.push(<code key={`c-${key++}`}>{match[2]}</code>);
    }
    lastIndex = match.index + match[0].length;
    match = INLINE_PATTERN.exec(text);
  }
  if (lastIndex < text.length) {
    output.push(text.slice(lastIndex));
  }
  return output;
}

type MarkdownBlock =
  | { kind: "paragraph"; content: string }
  | { kind: "list"; items: string[] }
  | { kind: "ordered"; items: string[] }
  | { kind: "heading"; level: number; content: string }
  | { kind: "code"; language: string; content: string }
  | { kind: "table"; headers: string[]; rows: string[][] };

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function parseBlocks(text: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let ordered: string[] = [];
  let tableLines: string[] = [];
  let code: { language: string; lines: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", content: paragraph.join(" ") });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length > 0) {
      blocks.push({ kind: "list", items: list });
      list = [];
    }
  };
  const flushOrdered = () => {
    if (ordered.length > 0) {
      blocks.push({ kind: "ordered", items: ordered });
      ordered = [];
    }
  };
  const flushTable = () => {
    if (tableLines.length === 0) return;
    const lines = tableLines;
    tableLines = [];
    if (lines.length >= 2) {
      const headers = splitTableRow(lines[0]);
      const separator = splitTableRow(lines[1]);
      if (separator.length === headers.length && separator.every((cell) => /^:?-{2,}:?$/.test(cell))) {
        blocks.push({
          kind: "table",
          headers,
          rows: lines.slice(2).map(splitTableRow),
        });
        return;
      }
    }
    blocks.push({ kind: "paragraph", content: lines.join(" ") });
  };

  for (const rawLine of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trimEnd();
    const fence = /^\s*```([\w+-]*)\s*$/.exec(line);
    if (code) {
      if (fence) {
        blocks.push({ kind: "code", language: code.language, content: code.lines.join("\n") });
        code = null;
      } else {
        code.lines.push(rawLine);
      }
      continue;
    }
    if (fence) {
      flushParagraph();
      flushList();
      flushOrdered();
      flushTable();
      code = { language: fence[1] ?? "", lines: [] };
      continue;
    }
    if (line.trim() === "") {
      flushParagraph();
      flushList();
      flushOrdered();
      flushTable();
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 1) {
      flushParagraph();
      flushList();
      flushOrdered();
      tableLines.push(trimmed);
      continue;
    }
    flushTable();
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      flushList();
      flushOrdered();
      blocks.push({ kind: "heading", level: heading[1].length, content: heading[2] });
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      flushOrdered();
      list.push(bullet[1]);
      continue;
    }
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      flushParagraph();
      flushList();
      ordered.push(numbered[1]);
      continue;
    }
    flushList();
    flushOrdered();
    paragraph.push(trimmed);
  }
  if (code) {
    blocks.push({ kind: "code", language: code.language, content: code.lines.join("\n") });
  }
  flushParagraph();
  flushList();
  flushOrdered();
  flushTable();
  return blocks;
}

function Caret() {
  return <span className="wb-caret" aria-hidden="true" />;
}

function SafeMarkdown({ text, caret = false }: { text: string; caret?: boolean }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) {
    return caret ? (
      <div className="wb-md text-[13px] leading-relaxed text-ink">
        <p>
          <Caret />
        </p>
      </div>
    ) : null;
  }

  return (
    <div className="wb-md break-words text-[13px] leading-relaxed text-ink">
      {blocks.map((block, blockIndex) => {
        const isLastBlock = blockIndex === blocks.length - 1;
        if (block.kind === "paragraph") {
          return (
            <p key={blockIndex}>
              {renderInline(block.content)}
              {caret && isLastBlock ? <Caret /> : null}
            </p>
          );
        }
        if (block.kind === "heading") {
          return (
            <h4 key={blockIndex} className={block.level <= 2 ? "wb-md-heading" : "wb-md-subheading"}>
              {renderInline(block.content)}
              {caret && isLastBlock ? <Caret /> : null}
            </h4>
          );
        }
        if (block.kind === "code") {
          return (
            <pre key={blockIndex} data-language={block.language || undefined}>
              <code>{block.content}</code>
            </pre>
          );
        }
        if (block.kind === "table") {
          return (
            <div key={blockIndex} className="wb-md-table-wrap scroll-thin">
              <table>
                <thead>
                  <tr>
                    {block.headers.map((header, headerIndex) => (
                      <th key={headerIndex}>{renderInline(header)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {block.headers.map((_, cellIndex) => (
                        <td key={cellIndex}>{renderInline(row[cellIndex] ?? "")}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === "ordered") {
          return (
            <ol key={blockIndex}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  {renderInline(item)}
                  {caret && isLastBlock && itemIndex === block.items.length - 1 ? <Caret /> : null}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <ul key={blockIndex}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                {renderInline(item)}
                {caret && isLastBlock && itemIndex === block.items.length - 1 ? <Caret /> : null}
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Proposal card
// ---------------------------------------------------------------------------

function DiffCounts({ diff }: { diff: ProposalDiff }) {
  const parts: Array<{ label: string; className: string }> = [];
  if (diff.nodes.added > 0) {
    parts.push({
      label: `+${pluralize(diff.nodes.added, "node")}`,
      className: "text-[#0f7a50]",
    });
  }
  if (diff.nodes.removed > 0) {
    parts.push({
      label: `-${pluralize(diff.nodes.removed, "node")}`,
      className: "text-danger",
    });
  }
  if (diff.nodes.updated > 0) {
    parts.push({
      label: `~${diff.nodes.updated} changed`,
      className: "text-[#b45309]",
    });
  }
  if (diff.edges.added > 0) {
    parts.push({
      label: `+${pluralize(diff.edges.added, "edge")}`,
      className: "text-[#2b4fae]",
    });
  }
  if (diff.edges.removed > 0) {
    parts.push({
      label: `-${pluralize(diff.edges.removed, "edge")}`,
      className: "text-danger",
    });
  }
  if (parts.length === 0) {
    parts.push({ label: "No structural changes", className: "text-ink-muted" });
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] font-semibold">
      {parts.map((part) => (
        <span key={part.label} className={part.className}>
          {part.label}
        </span>
      ))}
    </div>
  );
}

function ProposalIconTile() {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-primary-soft text-primary">
      <Sparkles className="h-3 w-3" aria-hidden="true" />
    </span>
  );
}

function ProposalCard({ proposalId }: { proposalId: string }) {
  const proposal = useWorkspaceStore((state) =>
    state.proposals.find((item) => item.id === proposalId) ?? null,
  );
  const revision = useWorkspaceStore((state) => state.revision);
  const mode = useWorkspaceStore((state) => state.mode);
  const applyProposal = useWorkspaceStore((state) => state.applyProposal);
  const discardProposal = useWorkspaceStore((state) => state.discardProposal);
  const requestRevision = useWorkspaceStore((state) => state.requestRevision);

  const [busy, setBusy] = useState<"apply" | "discard" | null>(null);

  if (!proposal) {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-line bg-muted px-3 py-2 text-[11.5px] text-ink-muted">
        <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Proposal no longer available.</span>
      </div>
    );
  }

  async function handleApply(active: ProposalDTO) {
    if (busy) return;
    setBusy("apply");
    try {
      await applyProposal(active.id);
    } finally {
      setBusy(null);
    }
  }

  async function handleDiscard(active: ProposalDTO) {
    if (busy) return;
    setBusy("discard");
    try {
      await discardProposal(active.id);
    } finally {
      setBusy(null);
    }
  }

  if (proposal.status === "discarded") {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-line bg-muted px-3 py-2">
        <X className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-[11.5px] font-medium text-ink-muted">Proposal dismissed.</span>
        <Badge variant="muted">Dismissed</Badge>
      </div>
    );
  }

  if (proposal.status === "superseded") {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-line bg-muted px-3 py-2">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-[11.5px] font-medium text-ink-muted">
          Replaced by a newer proposal.
        </span>
        <Badge variant="muted">Replaced</Badge>
      </div>
    );
  }

  if (proposal.status === "applied") {
    const appliedText =
      proposal.baseRevision === 0
        ? "First draft applied to the canvas."
        : `Applied as revision ${proposal.appliedRevision ?? "—"}.`;
    return (
      <div
        className="rounded-[13px] border border-[#c9ead9] bg-[#fbfefc] p-3.5"
        aria-label="Applied diagram update"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-bold tracking-[-0.005em] text-ink">
            <ProposalIconTile />
            <span className="truncate">Diagram update</span>
          </span>
          <Badge variant="success" icon={<Check className="h-3 w-3" />}>
            Applied
          </Badge>
        </div>
        <p className="mt-2 text-[12.5px] font-medium leading-snug text-ink">{proposal.summary}</p>
        <div className="mt-2">
          <DiffCounts diff={proposal.diff} />
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] font-medium text-[#0f7a50]">
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {appliedText}
        </p>
      </div>
    );
  }

  // Pending or stale pending
  const stale = isProposalStale(proposal, revision);

  if (stale) {
    return (
      <div
        className="rounded-[13px] border border-[#f3d9a4] bg-[#fffdf7] p-3.5"
        aria-label="Out-of-date diagram update"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-bold tracking-[-0.005em] text-ink">
            <ProposalIconTile />
            <span className="truncate">Diagram update</span>
          </span>
          <Badge variant="amber">Out of date</Badge>
        </div>
        <p className="mt-2 text-[12.5px] font-medium leading-snug text-ink">{proposal.summary}</p>
        <div className="mt-2">
          <DiffCounts diff={proposal.diff} />
        </div>
        <p className="mt-2.5 text-[12px] leading-relaxed text-[#8a5a08]">
          This proposal is out of date because the diagram changed. Ask the assistant to revise it.
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <Button
            variant="primary"
            size="sm"
            onClick={requestRevision}
            disabled={busy !== null}
          >
            Ask for revision
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleDiscard(proposal)}
            disabled={busy !== null}
            loading={busy === "discard"}
          >
            Dismiss
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-[13px] border border-line bg-white p-3.5 shadow-card"
      aria-label="Pending diagram update"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-bold tracking-[-0.005em] text-ink">
          <ProposalIconTile />
          <span className="truncate">Diagram update</span>
        </span>
        <Badge variant="amber">
          <span className="mr-0.5 inline-block h-1.5 w-1.5 rounded-full bg-[#d97706]" aria-hidden="true" />
          Pending
        </Badge>
      </div>
      <p className="mt-2 text-[12.5px] font-medium leading-snug text-ink">{proposal.summary}</p>
      <div className="mt-2">
        <DiffCounts diff={proposal.diff} />
      </div>
      <p className="mt-2.5 text-[12px] text-ink-muted">Preview the change on the canvas?</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Button
          variant="primary"
          size="sm"
          onClick={() => void handleApply(proposal)}
          loading={busy === "apply"}
          disabled={busy !== null}
        >
          Apply to canvas
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void handleDiscard(proposal)}
          loading={busy === "discard"}
          disabled={busy !== null}
        >
          Dismiss
        </Button>
      </div>
      {mode === "read" ? (
        <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
          Applying updates the diagram but stays in Read Mode.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Message parts
// ---------------------------------------------------------------------------

function ErrorRow({
  message,
  onRetry,
  onDismiss,
  retryDisabled,
  retryLabel = "Retry",
}: {
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  retryDisabled?: boolean;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[10px] border border-line bg-muted px-3 py-2"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[11.5px] font-medium leading-snug text-ink">{message}</span>
      {onRetry || onDismiss ? (
        <div className="flex shrink-0 items-center gap-1">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              disabled={retryDisabled}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-primary/35 disabled:pointer-events-none disabled:opacity-45"
            >
              {retryLabel}
            </button>
          ) : null}
          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-ink-muted transition-colors hover:bg-white hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
            >
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ToolPartView({
  part,
  onDismiss,
  dismissed,
  onRetry,
  retryDisabled,
}: {
  part: ToolPart;
  onDismiss: (key: string) => void;
  dismissed: boolean;
  onRetry: () => void;
  retryDisabled: boolean;
}) {
  if (part.state === "input-streaming" || part.state === "input-available") {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-[#d6e2ff] bg-primary-soft/70 py-1.5 pl-2 pr-3 text-[11.5px] font-semibold text-[#2b4fae]">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        Designing flow…
      </div>
    );
  }

  if (part.state === "output-available") {
    const output = part.output;
    if (!output || output.status === "invalid") {
      const firstError = output?.errors?.[0];
      const detail =
        typeof firstError === "string" ? firstError : firstError?.message ?? null;
      return (
        <ErrorRow
          message={
            detail
              ? `Couldn't build a valid flow. ${detail}`
              : "The assistant couldn't build a valid diagram from that request."
          }
        />
      );
    }
    if (!output.proposalId) {
      return (
        <ErrorRow message="The assistant didn't return a diagram update. Try rephrasing your request." />
      );
    }
    return <ProposalCard proposalId={output.proposalId} />;
  }

  const key = `tool:${part.toolCallId}`;
  if (dismissed) {
    return (
      <div className="text-[11.5px] font-medium text-ink-muted">Designing flow was stopped.</div>
    );
  }
  return (
    <ErrorRow
      message="Designing flow failed."
      onRetry={onRetry}
      retryDisabled={retryDisabled}
      onDismiss={() => onDismiss(key)}
    />
  );
}

function AssistantMessage({
  message,
  chatStreaming,
  isLastMessage,
  dismissed,
  onDismiss,
  onRetry,
}: {
  message: ChatMessage;
  chatStreaming: boolean;
  isLastMessage: boolean;
  dismissed: Set<string>;
  onDismiss: (key: string) => void;
  onRetry: () => void;
}) {
  const isStreaming = message.metadata.status === "streaming" && chatStreaming;
  const showCaret = isStreaming && isLastMessage;
  const parts = message.parts;
  const lastPartIndex = parts.length - 1;
  const status = message.metadata.status;
  const hasAcceptedProposal = parts.some(
    (part) =>
      part.type !== "text" &&
      part.state === "output-available" &&
      Boolean(part.output) &&
      part.output?.status !== "invalid" &&
      Boolean(part.output?.proposalId),
  );

  return (
    <div className="anim-fade-up flex items-start gap-2.5" data-message-id={message.id}>
      <span
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#d6e2ff] bg-primary-soft text-primary"
        aria-hidden="true"
      >
        <Sparkles className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        {parts.length === 0 && isStreaming ? (
          <div className="flex items-center gap-1 py-1.5" aria-label="Assistant is thinking">
            {[0, 1, 2].map((index) => (
              <span
                key={index}
                className="wb-dot h-1.5 w-1.5 rounded-full bg-[#98a2b3]"
                style={{ animationDelay: `${index * 140}ms` }}
              />
            ))}
          </div>
        ) : null}

        {parts.map((part, index) => {
          if (part.type === "text") {
            if (part.text.length === 0 && !(showCaret && index === lastPartIndex)) return null;
            return (
              <SafeMarkdown
                key={`text-${index}`}
                text={part.text}
                caret={showCaret && index === lastPartIndex}
              />
            );
          }
          if (hasAcceptedProposal) {
            const failed =
              part.state === "output-error" ||
              (part.state === "output-available" &&
                (!part.output || part.output.status === "invalid" || !part.output.proposalId));
            if (failed) return null;
          }
          return (
            <ToolPartView
              key={`tool-${part.toolCallId}`}
              part={part}
              onDismiss={onDismiss}
              dismissed={dismissed.has(`tool:${part.toolCallId}`)}
              onRetry={onRetry}
              retryDisabled={chatStreaming}
            />
          );
        })}

        {(status === "error" || status === "cancelled") && !dismissed.has(message.id) ? (
          <ErrorRow
            message={status === "cancelled" ? "Response stopped." : "Response was interrupted."}
            onRetry={onRetry}
            retryDisabled={chatStreaming}
            onDismiss={() => onDismiss(message.id)}
          />
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assistant panel
// ---------------------------------------------------------------------------

export function AssistantPanel() {
  const workspaceId = useWorkspaceStore((state) => state.workspaceId);
  const messages = useWorkspaceStore((state) => state.messages);
  const chatStreaming = useWorkspaceStore((state) => state.chatStreaming);
  const composerPrefill = useWorkspaceStore((state) => state.composerPrefill);
  const sendChat = useWorkspaceStore((state) => state.sendChat);
  const stopChat = useWorkspaceStore((state) => state.stopChat);
  const retryLastMessage = useWorkspaceStore((state) => state.retryLastMessage);
  const prefillComposer = useWorkspaceStore((state) => state.prefillComposer);
  const aiProvider = useWorkspaceStore((state) => state.aiProvider);
  const availableModels = useWorkspaceStore((state) => state.availableModels);
  const aiDefaultModel = useWorkspaceStore((state) => state.aiDefaultModel);
  const selectedModel = useWorkspaceStore((state) => state.selectedModel);
  const modelsLoading = useWorkspaceStore((state) => state.modelsLoading);
  const modelsLoaded = useWorkspaceStore((state) => state.modelsLoaded);
  const modelsError = useWorkspaceStore((state) => state.modelsError);
  const loadModels = useWorkspaceStore((state) => state.loadModels);
  const setSelectedModel = useWorkspaceStore((state) => state.setSelectedModel);

  const [input, setInput] = useState("");
  const [pinned, setPinned] = useState(true);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pinnedRef = useRef(true);
  const lastPrefillSeqRef = useRef(0);
  const lastPrefillWorkspaceRef = useRef<string | null>(null);

  pinnedRef.current = pinned;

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
    const nextHeight = Math.max(40, Math.min(element.scrollHeight, 140));
    element.style.height = `${nextHeight}px`;
    element.style.overflowY = element.scrollHeight > 140 ? "auto" : "hidden";
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [input, resizeTextarea]);

  // Apply composer prefills (starter chips, "Ask for revision", "Ask about this flow").
  useEffect(() => {
    if (!composerPrefill) {
      lastPrefillWorkspaceRef.current = workspaceId;
      return;
    }
    if (lastPrefillWorkspaceRef.current !== workspaceId) {
      lastPrefillWorkspaceRef.current = workspaceId;
      lastPrefillSeqRef.current = 0;
    }
    if (composerPrefill.seq <= lastPrefillSeqRef.current) return;
    lastPrefillSeqRef.current = composerPrefill.seq;
    setInput(composerPrefill.text);
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus({ preventScroll: true });
      const end = element.value.length;
      try {
        element.setSelectionRange(end, end);
      } catch {
        // ignore selection failures
      }
      resizeTextarea();
    });
  }, [composerPrefill, workspaceId, resizeTextarea]);

  // Auto-scroll while pinned to the bottom.
  useEffect(() => {
    if (!pinnedRef.current) return;
    const element = listRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [messages, chatStreaming]);

  const handleScroll = useCallback(() => {
    const element = listRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const nextPinned = distance < 56;
    setPinned(nextPinned);
    pinnedRef.current = nextPinned;
  }, []);

  const scrollToLatest = useCallback(() => {
    const element = listRef.current;
    if (!element) return;
    setPinned(true);
    pinnedRef.current = true;
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, []);

  const dismiss = useCallback((key: string) => {
    setDismissed((previous) => {
      if (previous.has(key)) return previous;
      const next = new Set(previous);
      next.add(key);
      return next;
    });
  }, []);

  const trimmed = input.trim();
  const trimmedLength = charCount(trimmed);
  const rawLength = charCount(input);
  const tooLong = trimmedLength > 4000;
  const canSend = trimmed.length > 0 && !tooLong && !chatStreaming;

  async function handleSend() {
    if (!canSend) return;
    const text = trimmed;
    setInput("");
    setPinned(true);
    pinnedRef.current = true;
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    await sendChat(text);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSend();
      return;
    }
    if (event.key === "Escape" && chatStreaming) {
      event.preventDefault();
      event.stopPropagation();
      stopChat();
    }
  }

  const handleRetry = useCallback(() => {
    void retryLastMessage();
  }, [retryLastMessage]);

  const hasAssistantMessage = messages.some((message) => message.role === "assistant");
  const showStarters = !hasAssistantMessage && !chatStreaming;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex items-center gap-2.5 px-4 pb-2.5 pt-3.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
          <Sparkles className="h-[17px] w-[17px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-bold leading-tight tracking-[-0.01em] text-ink">Assistant</h2>
          <p className="mt-0.5 truncate text-[11px] text-ink-muted">
            Describe a process or ask about this flow.
          </p>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          onScroll={handleScroll}
          role="log"
          aria-label="Conversation with the assistant"
          className="scroll-thin absolute inset-0 overflow-y-auto px-4 pb-3 pt-1"
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-3 py-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-3 text-[14px] font-bold tracking-[-0.01em] text-ink">
                Describe a process, get a flow
              </h3>
              <p className="mt-1.5 max-w-[236px] text-[12px] leading-relaxed text-ink-muted">
                Tell me who or what starts it, the steps in between, and how it ends. I&apos;ll draw the
                first draft and explain how it runs.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((message, index) => {
                if (message.role === "user") {
                  const text = message.parts
                    .map((part) => (part.type === "text" ? part.text : ""))
                    .join("");
                  return (
                    <div key={message.id} className="anim-fade-up flex justify-end" data-message-id={message.id}>
                      <div className="max-w-[86%] whitespace-pre-wrap break-words rounded-2xl rounded-br-[6px] bg-primary-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-[#1b3f9e]">
                        {text}
                      </div>
                    </div>
                  );
                }
                return (
                  <AssistantMessage
                    key={message.id}
                    message={message}
                    chatStreaming={chatStreaming}
                    isLastMessage={index === messages.length - 1}
                    dismissed={dismissed}
                    onDismiss={dismiss}
                    onRetry={handleRetry}
                  />
                );
              })}
            </div>
          )}
        </div>

        {!pinned && chatStreaming ? (
          <button
            type="button"
            onClick={scrollToLatest}
            className="anim-pop absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-[11.5px] font-semibold text-ink shadow-pop transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            Jump to latest
          </button>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-line bg-white p-3">
        {showStarters ? (
          <div className="mb-2.5">
            <div className="mb-1.5 px-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[#98a2b3]">
              Try asking
            </div>
            <div className="flex flex-col gap-1.5">
              {PROMPT_STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => prefillComposer(starter)}
                  className="group flex w-full items-center gap-2 rounded-[10px] border border-line bg-muted/60 px-2.5 py-2 text-left text-[11.5px] font-medium leading-snug text-ink transition-all hover:border-primary/30 hover:bg-primary-soft/60 focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary/70 transition-colors group-hover:text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{starter}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div
          className={cn(
            "rounded-[14px] border bg-white shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-[border-color,box-shadow]",
            chatStreaming
              ? "border-line"
              : "border-line focus-within:border-primary/50 focus-within:shadow-[0_0_0_3px_rgba(59,111,245,.12)]",
          )}
        >
          <label htmlFor="assistant-composer" className="sr-only">
            Message the assistant
          </label>
          <textarea
            id="assistant-composer"
            ref={textareaRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleComposerKeyDown}
            disabled={chatStreaming}
            rows={1}
            placeholder={chatStreaming ? "Assistant is responding…" : "Ask the assistant…"}
            aria-describedby={chatStreaming ? "assistant-streaming-status" : undefined}
            className="scroll-thin block w-full resize-none rounded-t-[14px] bg-transparent px-3.5 pb-1 pt-3 text-[13px] leading-relaxed text-ink outline-none placeholder:text-[#98a2b3] disabled:cursor-not-allowed disabled:opacity-70"
            style={{ height: 40, overflowY: "hidden" }}
          />
          <div className="flex items-center gap-1.5 px-2.5 pb-0.5 pt-0.5 empty:hidden">
            <ModelPicker
              provider={aiProvider}
              models={availableModels}
              selectedModel={selectedModel}
              defaultModel={aiDefaultModel}
              loading={modelsLoading}
              loaded={modelsLoaded}
              error={modelsError}
              disabled={chatStreaming}
              onSelect={setSelectedModel}
              onRetry={handleRetryModels}
            />
          </div>
          <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
            <div className="min-w-0 flex-1 pl-1">
              {chatStreaming ? (
                <span
                  id="assistant-streaming-status"
                  aria-live="polite"
                  className="flex items-center gap-1.5 text-[11px] font-medium text-ink-muted"
                >
                  <Loader2 className="h-3 w-3 animate-spin text-primary" aria-hidden="true" />
                  Assistant is responding…
                </span>
              ) : rawLength > 3500 ? (
                <span
                  className={cn(
                    "text-[10.5px] tabular-nums",
                    tooLong ? "font-semibold text-danger" : "text-ink-muted",
                  )}
                >
                  {rawLength.toLocaleString()}/4,000
                </span>
              ) : (
                <span className="text-[10.5px] leading-snug text-[#98a2b3]">
                  <kbd className="font-sans font-semibold">Enter</kbd> to send ·{" "}
                  <kbd className="font-sans font-semibold">Shift+Enter</kbd> for a new line
                </span>
              )}
            </div>

            {chatStreaming ? (
              <button
                type="button"
                onClick={stopChat}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!canSend}
                aria-label="Send message"
                title="Send message (Enter)"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-[0_4px_12px_-3px_rgba(59,111,245,.55)] transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40 disabled:shadow-none"
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {tooLong ? (
          <p role="alert" className="mt-1.5 px-1 text-[11px] font-medium text-danger">
            Messages can be up to 4,000 characters.
          </p>
        ) : null}
        <span className="sr-only" role="status" aria-live="polite">
          {chatStreaming ? "Assistant is responding" : ""}
        </span>
      </div>
    </div>
  );
}
