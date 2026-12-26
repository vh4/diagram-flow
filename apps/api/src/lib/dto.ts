import type { FlowDocument, FlowNodeType, ProposalDiff, ProposalDiff as FlowProposalDiff } from "@wb/flow-core";
import type { diagrams, flowProposals, messages, user, workspaces } from "@wb/db";
import type { StoredMessagePart } from "@wb/db";

export type WorkspaceModeDTO = "read" | "edit";
export type WorkspaceCreationSourceDTO = "ai" | "manual";
export type ProposalStatusDTO = "pending" | "applied" | "discarded" | "superseded";
export type MessageStatusDTO = "complete" | "error" | "cancelled";

export interface WorkspaceDTO {
  id: string;
  title: string;
  creationSource: WorkspaceCreationSourceDTO;
  mode: WorkspaceModeDTO;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramDTO {
  document: FlowDocument;
  revision: number;
  updatedAt: string;
}

export interface ProposalDTO {
  id: string;
  status: ProposalStatusDTO;
  summary: string;
  baseRevision: number;
  appliedRevision: number | null;
  diff: ProposalDiff;
  createdAt: string;
  resolvedAt: string | null;
}

export interface PreviewData {
  nodes: Array<{ id: string; type: FlowNodeType; x: number; y: number }>;
  edges: Array<{ source: string; target: string }>;
}

export interface WorkspaceSummaryDTO extends WorkspaceDTO {
  nodeCount: number;
  preview?: PreviewData;
}

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export interface ToolProposalPartDTO {
  type: "tool-proposeFlow";
  toolCallId: string;
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: unknown;
  output?: unknown;
}

export type ChatMessagePartDTO = { type: "text"; text: string } | ToolProposalPartDTO;

export interface ChatMessageDTO {
  id: string;
  role: "user" | "assistant";
  parts: ChatMessagePartDTO[];
  metadata: {
    status: "streaming" | MessageStatusDTO;
    createdAt: string;
    errorCode: string | null;
    clientMessageId?: string;
  };
}

type WorkspaceRow = typeof workspaces.$inferSelect;
type DiagramRow = typeof diagrams.$inferSelect;
type ProposalRow = typeof flowProposals.$inferSelect;
type MessageRow = typeof messages.$inferSelect;
type UserRow = typeof user.$inferSelect;

export function iso(date: Date): string {
  return date.toISOString();
}

export function toWorkspaceDTO(row: WorkspaceRow): WorkspaceDTO {
  return {
    id: row.id,
    title: row.title,
    creationSource: row.creationSource,
    mode: row.mode,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toDiagramDTO(row: DiagramRow): DiagramDTO {
  return {
    document: row.document,
    revision: row.revision,
    updatedAt: iso(row.updatedAt),
  };
}

export function toProposalDTO(row: ProposalRow): ProposalDTO {
  return {
    id: row.id,
    status: row.status,
    summary: row.summary,
    baseRevision: row.baseRevision,
    appliedRevision: row.appliedRevision,
    diff: row.diff as FlowProposalDiff,
    createdAt: iso(row.createdAt),
    resolvedAt: row.resolvedAt ? iso(row.resolvedAt) : null,
  };
}

export function toUserDTO(row: Pick<UserRow, "id" | "name" | "email" | "image">): UserDTO {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image ?? null,
  };
}

const TOOL_STATES = new Set(["input-streaming", "input-available", "output-available", "output-error"]);

function toMessagePart(raw: StoredMessagePart): ChatMessagePartDTO | null {
  if (!raw || typeof raw !== "object") return null;
  if (raw.type === "text") {
    return { type: "text", text: typeof raw.text === "string" ? raw.text : "" };
  }
  if (raw.type === "tool-proposeFlow" || raw.type.startsWith("tool-")) {
    const state = typeof raw.state === "string" && TOOL_STATES.has(raw.state) ? raw.state : "output-available";
    return {
      type: "tool-proposeFlow",
      toolCallId: typeof raw.toolCallId === "string" ? raw.toolCallId : "",
      state: state as ToolProposalPartDTO["state"],
      ...(raw.input !== undefined ? { input: raw.input } : {}),
      ...(raw.output !== undefined ? { output: raw.output } : {}),
    };
  }
  return null;
}

export function toMessageDTO(row: MessageRow): ChatMessageDTO {
  const parts = Array.isArray(row.parts)
    ? (row.parts.map(toMessagePart).filter((part): part is ChatMessagePartDTO => part !== null))
    : [];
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

export function makePreview(document: FlowDocument): PreviewData | undefined {
  if (!document || !Array.isArray(document.nodes) || document.nodes.length === 0) return undefined;
  const nodes = document.nodes.map((node) => ({
    id: node.id,
    type: node.type,
    x: node.position.x,
    y: node.position.y,
  }));
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  return {
    nodes: nodes.map((node) => ({ ...node, x: node.x - minX, y: node.y - minY })),
    edges: document.edges.map((edge) => ({ source: edge.source, target: edge.target })),
  };
}

export function toWorkspaceSummary(row: WorkspaceRow, diagram: DiagramRow): WorkspaceSummaryDTO {
  return {
    ...toWorkspaceDTO(row),
    nodeCount: Array.isArray(diagram.document?.nodes) ? diagram.document.nodes.length : 0,
    preview: makePreview(diagram.document),
  };
}

export interface LatestVersionDTO {
  revision: number;
  source: string;
  createdAt: string;
}
