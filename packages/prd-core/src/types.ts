import type { FlowDocument } from "@wb/flow-core";

export const PRD_SCHEMA_VERSION = 1 as const;
export const PRD_MAX_DOCUMENT_BYTES = 65_536;
export const PRD_MAX_CHAT_PROMPT_CHARS = 4_000;
export const PRD_SUMMARY_MAX = 600;
export const PRD_MAX_REPAIR_ISSUES = 12;
export const PRD_MAX_VALIDATION_ISSUES = 20;
export const PRD_MODEL_HISTORY_MESSAGES = 8;
export const PRD_CONVERSATION_LIMIT_DEFAULT = 100;
export const PRD_CONVERSATION_LIMIT_MAX = 200;
export const PRD_PROPOSAL_HYDRATION_LIMIT = 50;
export const PRD_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+){0,2}$/;
export const PRD_ID_MAX_LENGTH = 32;
export const PRD_MAX_LABEL_LINES = 3;
export const PRD_MAX_NOTE_LINES = 4;
export const PRD_MAX_PARTICIPANT_NAME_LINES = 2;
export const PRD_MAX_BLOCK_LABEL_LINES = 2;

export const REQUIRED_LIFECYCLE_STAGES = [
  "discovery",
  "planning",
  "design",
  "implementation",
  "testing",
  "release",
  "operations",
  "iteration",
] as const;

export const PRD_SECTION_KEYS = [
  "overview",
  "personas",
  "scope",
  "userStories",
  "functionalRequirements",
  "nonFunctionalRequirements",
  "successMetrics",
  "architecture",
  "sequenceDiagrams",
  "flowDiagrams",
  "implementationPlan",
  "technicalLifecycle",
  "risks",
] as const;

export type PrdSectionKey = (typeof PRD_SECTION_KEYS)[number];

export const PRD_SECTION_LABELS: Record<PrdSectionKey, string> = {
  overview: "Overview",
  personas: "Personas",
  scope: "Scope",
  userStories: "User stories",
  functionalRequirements: "Functional requirements",
  nonFunctionalRequirements: "Non-functional requirements",
  successMetrics: "Success metrics",
  architecture: "Architecture & stack",
  sequenceDiagrams: "Sequence diagrams",
  flowDiagrams: "Flow diagrams",
  implementationPlan: "Build plan",
  technicalLifecycle: "Technical lifecycle",
  risks: "Risks",
};

export const PRD_SECTION_GROUPS = [
  {
    label: "Product",
    keys: [
      "overview",
      "personas",
      "scope",
      "userStories",
      "functionalRequirements",
      "nonFunctionalRequirements",
      "successMetrics",
    ] as PrdSectionKey[],
  },
  {
    label: "Architecture",
    keys: ["architecture", "sequenceDiagrams", "flowDiagrams"] as PrdSectionKey[],
  },
  {
    label: "Delivery",
    keys: ["implementationPlan", "technicalLifecycle", "risks"] as PrdSectionKey[],
  },
] as const;

export type Priority = "must" | "should" | "could";
export type NfrCategory =
  | "performance"
  | "security"
  | "scalability"
  | "reliability"
  | "usability"
  | "accessibility"
  | "observability"
  | "compliance"
  | "other";
export type LifecycleStage = (typeof REQUIRED_LIFECYCLE_STAGES)[number];
export type ParticipantKind = "actor" | "client" | "service" | "database" | "external";
export type MessageStyle = "sync" | "async" | "return";
export type FlowDiagramKind = "user_journey" | "system_flow" | "feature_flow";
export type ImpactLevel = "high" | "medium" | "low";
export type Estimate = "S" | "M" | "L";

export interface PrdMeta {
  title: string;
  oneLiner: string;
  summary: string;
}

export interface PrdOverview {
  problemStatement: string;
  proposedSolution: string;
  goals: string[];
  nonGoals: string[];
  assumptions?: string[];
}

export interface Persona {
  id: string;
  name: string;
  description: string;
  painPoints: string[];
  goals: string[];
}

export interface PrdScope {
  inScope: string[];
  outOfScope: string[];
}

export interface UserStory {
  id: string;
  personaId?: string;
  title: string;
  story: string;
  priority: Priority;
  acceptanceCriteria: string[];
}

export interface FunctionalRequirement {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  acceptanceCriteria: string[];
}

export interface NonFunctionalRequirement {
  id: string;
  category: NfrCategory;
  requirement: string;
  target: string;
}

export interface SuccessMetric {
  name: string;
  definition: string;
  target: string;
  measurement: string;
}

export interface TechStackItem {
  layer: string;
  choice: string;
  reason: string;
}

export interface ArchitectureComponent {
  name: string;
  responsibility: string;
  interactsWith: string[];
}

export interface DataModelField {
  name: string;
  type: string;
  notes?: string;
}

export interface DataModelEntity {
  entity: string;
  description: string;
  fields: DataModelField[];
  relationships: string[];
}

export interface ApiEndpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  purpose: string;
  auth: "required" | "public" | "optional";
}

export interface PrdArchitecture {
  overview: string;
  techStack: TechStackItem[];
  components: ArchitectureComponent[];
  dataModel: DataModelEntity[];
  apiEndpoints: ApiEndpoint[];
  securityNotes: string[];
  deploymentNotes: string[];
}

export interface SequenceParticipant {
  id: string;
  name: string;
  kind: ParticipantKind;
}

export interface SequenceMessage {
  kind: "message";
  from: string;
  to: string;
  label: string;
  style: MessageStyle;
}

export interface SequenceNote {
  kind: "note";
  participant: string;
  text: string;
}

export interface SequenceAlt {
  kind: "alt";
  label: string;
  branches: Array<{ condition: string; steps: SequenceStep[] }>;
}

export interface SequenceOpt {
  kind: "opt";
  label: string;
  steps: SequenceStep[];
}

export interface SequenceLoop {
  kind: "loop";
  label: string;
  steps: SequenceStep[];
}

export type SequenceLeaf = SequenceMessage | SequenceNote;
export type SequenceBlock = SequenceAlt | SequenceOpt | SequenceLoop;
export type SequenceStep = SequenceLeaf | SequenceBlock;

export interface SequenceDiagram {
  id: string;
  title: string;
  description: string;
  participants: SequenceParticipant[];
  steps: SequenceStep[];
}

export interface PrdFlowDiagram {
  id: string;
  title: string;
  description: string;
  kind: FlowDiagramKind;
  document: FlowDocument;
}

export interface ImplementationTask {
  id: string;
  title: string;
  description: string;
  deliverables: string[];
  acceptanceCriteria: string[];
  dependsOn?: string[];
  commands?: string[];
  estimate?: Estimate;
}

export interface ImplementationPhase {
  id: string;
  title: string;
  goal: string;
  tasks: ImplementationTask[];
}

export interface ImplementationPlan {
  overview: string;
  phases: ImplementationPhase[];
}

export interface LifecyclePhase {
  id: string;
  stage: LifecycleStage;
  name: string;
  purpose: string;
  activities: string[];
  deliverables: string[];
  exitCriteria: string[];
  owners: string[];
  tools?: string[];
}

export interface TechnicalLifecycle {
  overview: string;
  phases: LifecyclePhase[];
}

export interface Risk {
  id: string;
  risk: string;
  impact: ImpactLevel;
  likelihood: ImpactLevel;
  mitigation: string;
}

export interface PrdDocumentV1 {
  schemaVersion: typeof PRD_SCHEMA_VERSION;
  meta: PrdMeta;
  overview: PrdOverview;
  personas: Persona[];
  scope: PrdScope;
  userStories: UserStory[];
  functionalRequirements: FunctionalRequirement[];
  nonFunctionalRequirements: NonFunctionalRequirement[];
  successMetrics: SuccessMetric[];
  architecture: PrdArchitecture;
  sequenceDiagrams: SequenceDiagram[];
  flowDiagrams: PrdFlowDiagram[];
  implementationPlan: ImplementationPlan;
  technicalLifecycle: TechnicalLifecycle;
  risks: Risk[];
  /** Optional raw Gemini-style Markdown PRD (with Mermaid diagrams, ERD, API JSON examples). */
  markdownContent?: string;
}

export type PrdIssueCode =
  | "SCHEMA_ERROR"
  | "INVALID_ID"
  | "DUPLICATE_ID"
  | "MISSING_REFERENCE"
  | "INVALID_DEPENDENCY"
  | "CYCLE"
  | "SEQUENCE_INVALID"
  | "FLOW_INVALID"
  | "INVALID_DESCRIPTION"
  | "LIFECYCLE_STAGE_COVERAGE"
  | "PLACEHOLDER_TEXT"
  | "DOCUMENT_TOO_LARGE"
  | "SEMANTIC_RULE";

export interface PrdIssue {
  path: string;
  code: PrdIssueCode;
  message: string;
}

export type ValidateResult =
  | { ok: true; document: PrdDocumentV1 }
  | { ok: false; issues: PrdIssue[] };

export const PRIORITY_LABELS: Record<Priority, string> = {
  must: "Must",
  should: "Should",
  could: "Could",
};

export const NFR_CATEGORY_LABELS: Record<NfrCategory, string> = {
  performance: "Performance",
  security: "Security",
  scalability: "Scalability",
  reliability: "Reliability",
  usability: "Usability",
  accessibility: "Accessibility",
  observability: "Observability",
  compliance: "Compliance",
  other: "Other",
};

export const LIFECYCLE_STAGE_LABELS: Record<LifecycleStage, string> = {
  discovery: "Discovery",
  planning: "Planning",
  design: "Design",
  implementation: "Implementation",
  testing: "Testing",
  release: "Release",
  operations: "Operations",
  iteration: "Iteration",
};

export const FLOW_KIND_LABELS: Record<FlowDiagramKind, string> = {
  user_journey: "User journey",
  system_flow: "System flow",
  feature_flow: "Feature flow",
};

export const PARTICIPANT_KIND_LABELS: Record<ParticipantKind, string> = {
  actor: "Actor",
  client: "Client",
  service: "Service",
  database: "Database",
  external: "External",
};
