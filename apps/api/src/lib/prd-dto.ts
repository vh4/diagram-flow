import {
  PRD_SECTION_KEYS,
  sanitizeAskClarifyingQuestionsInput,
  type AskClarifyingQuestionsInput,
  type PrdDocumentV1,
  type PrdSectionKey,
} from "@wb/prd-core";
import type { prdDocuments, prdMessages, prdProjects, prdProposals } from "@wb/db";
import type { StoredMessagePart } from "@wb/db";

export type PrdProposalStatusDTO = "pending" | "applied" | "discarded" | "superseded";
export type PrdMessageStatusDTO = "streaming" | "complete" | "error" | "cancelled";
export type PrdToolStateDTO = "input-streaming" | "input-available" | "output-available" | "output-error";

export interface PrdProjectDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrdProjectStatsDTO {
  sequenceDiagrams: number;
  flowDiagrams: number;
  implementationPhases: number;
  tasks: number;
  lifecyclePhases: number;
}

export interface PrdProjectSummaryDTO extends PrdProjectDTO {
  hasDocument: boolean;
  revision: number;
  stats: PrdProjectStatsDTO | null;
}

export interface PrdDocumentDTO {
  document: PrdDocumentV1;
  revision: number;
  updatedAt: string;
}

export interface PrdProposalDTO {
  id: string;
  status: PrdProposalStatusDTO;
  summary: string;
  baseRevision: number;
  appliedRevision: number | null;
  changedSections: PrdSectionKey[];
  createdAt: string;
  resolvedAt: string | null;
}

export interface PrdProposalToolOutput {
  status: "applied" | "pending" | "unchanged" | "invalid";
  proposalId?: string;
  appliedRevision?: number;
  summary?: string;
  changedSections?: PrdSectionKey[];
  errors?: Array<{ path: string; message: string }>;
}

export interface PrdProposalResolvedPayload {
  proposal: PrdProposalDTO;
  applied: boolean;
  document?: PrdDocumentDTO;
  title?: string;
}

export interface PrdToolProposalPartDTO {
  type: "tool-proposePrdDocument";
  toolCallId: string;
  state: PrdToolStateDTO;
  input?: { summary?: string };
  output?: PrdProposalToolOutput;
}

export interface PrdClarifyingQuestionsPartDTO {
  type: "tool-askClarifyingQuestions";
  toolCallId: string;
  state: PrdToolStateDTO;
  input?: AskClarifyingQuestionsInput;
  output?: { status: "asked" };
}

export type PrdChatMessagePartDTO =
  | { type: "text"; text: string }
  | PrdToolProposalPartDTO
  | PrdClarifyingQuestionsPartDTO;

export interface PrdChatMessageDTO {
  id: string;
  role: "user" | "assistant";
  parts: PrdChatMessagePartDTO[];
  metadata: {
    status: PrdMessageStatusDTO;
    createdAt: string;
    errorCode: string | null;
    clientMessageId?: string;
  };
}

type ProjectRow = typeof prdProjects.$inferSelect;
type DocumentRow = typeof prdDocuments.$inferSelect;
type ProposalRow = typeof prdProposals.$inferSelect;
type MessageRow = typeof prdMessages.$inferSelect;

const SECTION_KEY_SET = new Set<string>(PRD_SECTION_KEYS);
const TOOL_STATES = new Set<string>([
  "input-streaming",
  "input-available",
  "output-available",
  "output-error",
]);
const OUTPUT_STATUSES = new Set(["applied", "pending", "unchanged", "invalid"]);
const PROPOSAL_STATUSES = new Set(["pending", "applied", "discarded", "superseded"]);

export function iso(date: Date): string {
  return date.toISOString();
}

export function toPrdProjectDTO(row: ProjectRow): PrdProjectDTO {
  return {
    id: row.id,
    title: row.title,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function arrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

export function computePrdDocumentStats(document: unknown): PrdProjectStatsDTO {
  const doc =
    document && typeof document === "object" && !Array.isArray(document)
      ? (document as Record<string, unknown>)
      : {};
  const plan =
    doc.implementationPlan && typeof doc.implementationPlan === "object"
      ? (doc.implementationPlan as Record<string, unknown>)
      : {};
  const phases = Array.isArray(plan.phases) ? plan.phases : [];
  let tasks = 0;
  for (const phase of phases) {
    if (phase && typeof phase === "object") {
      tasks += arrayLength((phase as Record<string, unknown>).tasks);
    }
  }
  const lifecycle = doc.technicalLifecycle;
  const lifecyclePhases =
    lifecycle && typeof lifecycle === "object"
      ? arrayLength((lifecycle as Record<string, unknown>).phases)
      : 0;
  return {
    sequenceDiagrams: arrayLength(doc.sequenceDiagrams),
    flowDiagrams: arrayLength(doc.flowDiagrams),
    implementationPhases: phases.length,
    tasks,
    lifecyclePhases,
  };
}

export function toPrdProjectSummary(
  project: ProjectRow,
  documentRow: Pick<DocumentRow, "document" | "revision"> | null | undefined,
): PrdProjectSummaryDTO {
  const revision = documentRow?.revision ?? 0;
  const raw = documentRow?.document ?? null;
  const hasDocument = revision >= 1 && raw !== null && typeof raw === "object";
  return {
    ...toPrdProjectDTO(project),
    hasDocument,
    revision: hasDocument ? revision : 0,
    stats: hasDocument ? computePrdDocumentStats(raw) : null,
  };
}

export function toPrdDocumentDTO(
  document: PrdDocumentV1,
  revision: number,
  updatedAt: Date,
): PrdDocumentDTO {
  return {
    document,
    revision,
    updatedAt: iso(updatedAt),
  };
}

export function toPrdProposalDTO(row: ProposalRow): PrdProposalDTO {
  const sections = Array.isArray(row.changedSections)
    ? row.changedSections.filter((key): key is PrdSectionKey => SECTION_KEY_SET.has(key))
    : [];
  const status = PROPOSAL_STATUSES.has(row.status)
    ? (row.status as PrdProposalStatusDTO)
    : "pending";
  return {
    id: row.id,
    status,
    summary: row.summary,
    baseRevision: row.baseRevision,
    appliedRevision: row.appliedRevision,
    changedSections: sections,
    createdAt: iso(row.createdAt),
    resolvedAt: row.resolvedAt ? iso(row.resolvedAt) : null,
  };
}

export function toPrdMessageDTO(row: MessageRow): PrdChatMessageDTO {
  const parts: PrdChatMessagePartDTO[] = [];
  if (Array.isArray(row.parts)) {
    for (const raw of row.parts as StoredMessagePart[]) {
      const part = toPrdMessagePart(raw);
      if (part) parts.push(part);
    }
  }
  return {
    id: row.id,
    role: row.role,
    parts,
    metadata: {
      status: row.status,
      createdAt: iso(row.createdAt),
      errorCode: row.errorCode,
      ...(row.clientMessageId ? { clientMessageId: row.clientMessageId } : {}),
    },
  };
}

function toPrdMessagePart(raw: StoredMessagePart): PrdChatMessagePartDTO | null {
  if (!raw || typeof raw !== "object") return null;
  if (raw.type === "text") {
    return { type: "text", text: typeof raw.text === "string" ? raw.text : "" };
  }
  if (raw.type === "tool-askClarifyingQuestions") {
    const state =
      typeof raw.state === "string" && TOOL_STATES.has(raw.state)
        ? (raw.state as PrdToolStateDTO)
        : "output-available";
    const input = raw.input !== undefined ? sanitizeAskClarifyingQuestionsInput(raw.input) : null;
    const rawOutput = raw.output;
    const output =
      rawOutput &&
      typeof rawOutput === "object" &&
      !Array.isArray(rawOutput) &&
      (rawOutput as Record<string, unknown>).status === "asked"
        ? ({ status: "asked" } as const)
        : undefined;
    return {
      type: "tool-askClarifyingQuestions",
      toolCallId: typeof raw.toolCallId === "string" ? raw.toolCallId : "",
      state,
      ...(input ? { input } : {}),
      ...(output ? { output } : {}),
    };
  }
  if (raw.type === "tool-proposePrdDocument" || raw.type.startsWith("tool-")) {
    const state =
      typeof raw.state === "string" && TOOL_STATES.has(raw.state)
        ? (raw.state as PrdToolStateDTO)
        : "output-available";
    const input = raw.input !== undefined ? sanitizePrdToolInput(raw.input) : undefined;
    const output = raw.output !== undefined ? sanitizePrdToolOutput(raw.output) : undefined;
    return {
      type: "tool-proposePrdDocument",
      toolCallId: typeof raw.toolCallId === "string" ? raw.toolCallId : "",
      state,
      ...(input !== undefined ? { input } : {}),
      ...(output !== undefined ? { output } : {}),
    };
  }
  return null;
}

export function sanitizePrdToolInput(input: unknown): { summary?: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const summary = (input as Record<string, unknown>).summary;
  return typeof summary === "string" ? { summary } : {};
}

export function sanitizePrdToolOutput(output: unknown): PrdProposalToolOutput | undefined {
  if (!output || typeof output !== "object" || Array.isArray(output)) return undefined;
  const raw = output as Record<string, unknown>;
  if (typeof raw.status !== "string" || !OUTPUT_STATUSES.has(raw.status)) return undefined;
  const result: PrdProposalToolOutput = {
    status: raw.status as PrdProposalToolOutput["status"],
  };
  if (typeof raw.proposalId === "string") result.proposalId = raw.proposalId;
  if (typeof raw.appliedRevision === "number" && Number.isInteger(raw.appliedRevision)) {
    result.appliedRevision = raw.appliedRevision;
  }
  if (typeof raw.summary === "string") result.summary = raw.summary;
  if (Array.isArray(raw.changedSections)) {
    result.changedSections = raw.changedSections.filter(
      (key): key is PrdSectionKey => typeof key === "string" && SECTION_KEY_SET.has(key),
    );
  }
  if (Array.isArray(raw.errors)) {
    const errors: Array<{ path: string; message: string }> = [];
    for (const item of raw.errors.slice(0, 12)) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.path === "string" && typeof entry.message === "string") {
        errors.push({ path: entry.path, message: entry.message });
      }
    }
    result.errors = errors;
  }
  return result;
}
