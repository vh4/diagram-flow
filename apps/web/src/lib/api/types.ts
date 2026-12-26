import type { FlowDocument, FlowNodeType, ProposalDiff } from "@wb/flow-core";

export type WorkspaceMode = "read" | "edit";
export type WorkspaceCreationSource = "ai" | "manual";

export interface User {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

export interface PreviewData {
  nodes: Array<{ id: string; type: FlowNodeType; x: number; y: number }>;
  edges: Array<{ source: string; target: string }>;
}

export interface WorkspaceSummary {
  id: string;
  title: string;
  creationSource: WorkspaceCreationSource;
  mode: WorkspaceMode;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
  preview?: PreviewData;
}

export interface WorkspaceDTO {
  id: string;
  title: string;
  creationSource: WorkspaceCreationSource;
  mode: WorkspaceMode;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramDTO {
  document: FlowDocument;
  revision: number;
  updatedAt: string;
}

export type ProposalStatus = "pending" | "applied" | "discarded" | "superseded";

export interface ProposalDTO {
  id: string;
  status: ProposalStatus;
  summary: string;
  baseRevision: number;
  appliedRevision: number | null;
  diff: ProposalDiff;
  createdAt: string;
  resolvedAt: string | null;
}

export interface TextPart {
  type: "text";
  text: string;
}

export interface ProposalToolError {
  code: string;
  message: string;
  nodeId?: string;
}

export interface ProposalToolOutput {
  status: "applied" | "pending" | "invalid";
  proposalId?: string;
  appliedRevision?: number;
  baseRevision?: number;
  summary?: string;
  errors?: Array<string | ProposalToolError>;
}

export interface ToolPart {
  type: "tool-proposeFlow";
  toolCallId: string;
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: unknown;
  output?: ProposalToolOutput;
}

export type MessagePart = TextPart | ToolPart;

export interface ChatMetadata {
  status: "streaming" | "complete" | "error" | "cancelled";
  createdAt: string;
  errorCode: string | null;
  clientMessageId?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  parts: MessagePart[];
  metadata: ChatMetadata;
}

export interface WorkspaceDetailResponse {
  workspace: WorkspaceDTO;
  diagram: DiagramDTO;
  conversation: { id: string };
  pendingProposal: ProposalDTO | null;
  latestVersion: { revision: number; source: string; createdAt: string } | null;
}

export interface ConversationResponse {
  conversation: { id: string; createdAt: string; updatedAt: string };
  messages: ChatMessage[];
  proposals: ProposalDTO[];
}

export interface ApplyProposalResponse {
  diagram: DiagramDTO;
  proposal: ProposalDTO;
}

export interface SaveDiagramResponse {
  revision: number;
  savedAt: string;
}

export interface ProposalResolvedPayload {
  proposal: ProposalDTO;
  applied: boolean;
  diagram?: DiagramDTO;
  title?: string;
}

export interface ChatStreamHandlers {
  onUserMessage?: (message: ChatMessage) => void;
  onAssistantStart?: (message: ChatMessage) => void;
  onToolUpdate?: (message: ChatMessage) => void;
  onProposalCreated?: (payload: ProposalResolvedPayload) => void;
  onTextUpdate?: (message: ChatMessage) => void;
  onDone?: (message: ChatMessage | null, context: { proposal?: ProposalDTO; applied?: boolean }) => void;
  onError?: (message: ChatMessage | null, error: { code: string; message: string }) => void;
}

export type AiProvider = "openrouter" | "openai" | "mock";

export interface AiModelPricing {
  promptPerMillion: number | null;
  completionPerMillion: number | null;
}

export interface AiModelOption {
  id: string;
  name: string;
  provider: string;
  contextLength: number | null;
  maxCompletionTokens: number | null;
  pricing: AiModelPricing | null;
  recommended: boolean;
}

export interface AiModelCatalogResponse {
  provider: AiProvider;
  defaultModel: string;
  models: AiModelOption[];
}

export interface ChatRequest {
  text: string;
  clientMessageId: string;
  model?: string;
  handlers: ChatStreamHandlers;
  signal?: AbortSignal;
}
