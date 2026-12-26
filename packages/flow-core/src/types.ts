export const FLOW_SCHEMA_VERSION = 1 as const;
export const MAX_NODES = 30;
export const MAX_EDGES = 60;
export const MAX_OUTPUTS = 4;
export const MIN_OUTPUTS = 2;
export const TITLE_MAX = 80;
export const SUBTITLE_MAX = 60;
export const DESCRIPTION_MAX = 1200;
export const BRANCH_LABEL_MAX = 32;
export const POSITION_LIMIT = 100_000;

export const NODE_WIDTH = 236;
export const NODE_HEIGHT = 68;
export const SINGLE_OUTPUT_KEY = "out";

export type FlowNodeType =
  | "trigger"
  | "action"
  | "notification"
  | "conditional"
  | "delay"
  | "user_task"
  | "loop"
  | "sub_process"
  | "parallel"
  | "decision"
  | "merge"
  | "exception";

export interface FlowOutputSpec {
  key: string;
  label: string;
}

export type FlowConfigValue = string | number | boolean | null;

export interface FlowNodeData {
  title: string;
  subtitle?: string;
  description?: string;
  outputs?: FlowOutputSpec[];
  config?: Record<string, FlowConfigValue>;
}

export interface FlowPosition {
  x: number;
  y: number;
}

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  position: FlowPosition;
  data: FlowNodeData;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
}

export interface FlowDocument {
  schemaVersion: typeof FLOW_SCHEMA_VERSION;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export type FlowIssueCode =
  | "INVALID_DOCUMENT"
  | "LIMIT_EXCEEDED"
  | "DUPLICATE_ID"
  | "MISSING_NODE"
  | "INVALID_EDGE"
  | "SELF_LOOP"
  | "TRIGGER_INCOMING"
  | "INVALID_HANDLE"
  | "DUPLICATE_OUTPUT"
  | "FAN_OUT"
  | "CYCLE"
  | "MISSING_TRIGGER"
  | "DUPLICATE_TRIGGER"
  | "UNREACHABLE_NODE"
  | "NO_TERMINAL"
  | "UNUSED_OUTPUT"
  | "INVALID_TITLE"
  | "INVALID_DATA"
  | "INVALID_CONFIG"
  | "INVALID_OUTPUTS"
  | "INVALID_POSITION";

export interface FlowIssue {
  code: FlowIssueCode;
  message: string;
  nodeId?: string;
  edgeId?: string;
  path?: string;
  blocking?: boolean;
}

export interface ValidationResult {
  ok: boolean;
  issues: FlowIssue[];
}

export interface ConnectionCandidate {
  source: string | null;
  target: string | null;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface ConnectionCheck {
  ok: boolean;
  code?: FlowIssueCode;
  reason?: string;
}

export interface NodeDiffCounts {
  added: number;
  removed: number;
  updated: number;
}

export interface EdgeDiffCounts {
  added: number;
  removed: number;
}

export interface ProposalDiff {
  nodes: NodeDiffCounts;
  edges: EdgeDiffCounts;
}

export interface NodeRun {
  id: string;
  startMs: number;
  endMs: number;
}

export interface EdgeRun {
  id: string;
  startMs: number;
  endMs: number;
}

export interface PlaybackPlan {
  nodeRuns: Record<string, NodeRun>;
  edgeRuns: Record<string, EdgeRun>;
  order: string[];
  totalMs: number;
  terminalNodeIds: string[];
  stepNumber: Record<string, number>;
}

export class FlowError extends Error {
  code: FlowIssueCode;
  issues: FlowIssue[];

  constructor(message: string, issues: FlowIssue[] = [], code: FlowIssueCode = "INVALID_DOCUMENT") {
    super(message);
    this.name = "FlowError";
    this.code = code;
    this.issues = issues;
  }
}
