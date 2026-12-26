import type {
  AskClarifyingQuestionsInput,
  PrdDocumentV1,
  PrdSectionKey,
} from "@wb/prd-core";

export type PrdProposalStatus = "pending" | "applied" | "discarded" | "superseded";
export type PrdMessageStatus = "streaming" | "complete" | "error" | "cancelled";
export type PrdToolState = "input-streaming" | "input-available" | "output-available" | "output-error";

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
  status: PrdProposalStatus;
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

export interface PrdToolProposalPart {
  type: "tool-proposePrdDocument";
  toolCallId: string;
  state: PrdToolState;
  input?: { summary?: string };
  output?: PrdProposalToolOutput;
}

export interface PrdClarifyingQuestionsPart {
  type: "tool-askClarifyingQuestions";
  toolCallId: string;
  state: PrdToolState;
  input?: AskClarifyingQuestionsInput;
  output?: { status: "asked" };
}

export type PrdChatMessagePart =
  | { type: "text"; text: string }
  | PrdToolProposalPart
  | PrdClarifyingQuestionsPart;

export interface PrdChatMessageDTO {
  id: string;
  role: "user" | "assistant";
  parts: PrdChatMessagePart[];
  metadata: {
    status: PrdMessageStatus;
    createdAt: string;
    errorCode: string | null;
    clientMessageId?: string;
  };
}

export interface PrdProjectDetailResponse {
  project: PrdProjectDTO;
  document: PrdDocumentDTO | null;
  conversation: { id: string };
  pendingProposal: PrdProposalDTO | null;
}

export interface PrdConversationResponse {
  conversation: { id: string; createdAt: string; updatedAt: string };
  messages: PrdChatMessageDTO[];
  proposals: PrdProposalDTO[];
}

export interface PrdCreateProjectResponse {
  project: PrdProjectDTO;
  document: null;
  conversation: { id: string };
}

export interface PrdApplyProposalResponse {
  document: PrdDocumentDTO;
  proposal: PrdProposalDTO;
}

export interface PrdDiscardProposalResponse {
  proposal: PrdProposalDTO;
}

export interface PrdChatStreamHandlers {
  onUserMessage?: (message: PrdChatMessageDTO) => void;
  onAssistantStart?: (message: PrdChatMessageDTO) => void;
  onTextUpdate?: (message: PrdChatMessageDTO) => void;
  onToolUpdate?: (message: PrdChatMessageDTO) => void;
  onProposalCreated?: (payload: PrdProposalResolvedPayload) => void;
  onDone?: (
    message: PrdChatMessageDTO | null,
    context: { proposal?: PrdProposalDTO; applied?: boolean },
  ) => void;
  onError?: (message: PrdChatMessageDTO | null, error: { code: string; message: string }) => void;
}

export interface PrdChatRequest {
  text: string;
  clientMessageId: string;
  model?: string;
  handlers: PrdChatStreamHandlers;
  signal?: AbortSignal;
}
