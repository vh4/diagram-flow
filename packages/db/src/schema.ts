import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type { FlowDocument, ProposalDiff } from "@wb/flow-core";
import type { PrdDocumentV1, PrdSectionKey } from "@wb/prd-core";

// ---------------------------------------------------------------------------
// Local user mirror + legacy auth tables (sessions/accounts are owned by Clerk)
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------------------------------------------------------------------------
// Application enums
// ---------------------------------------------------------------------------

export const workspaceCreationSourceEnum = pgEnum("workspace_creation_source", ["ai", "manual"]);
export const workspaceModeEnum = pgEnum("workspace_mode", ["read", "edit"]);
export const messageRoleEnum = pgEnum("message_role", ["user", "assistant"]);
export const messageStatusEnum = pgEnum("message_status", ["complete", "error", "cancelled"]);
export const proposalStatusEnum = pgEnum("proposal_status", ["pending", "applied", "discarded", "superseded"]);
export const diagramVersionSourceEnum = pgEnum("diagram_version_source", [
  "initial",
  "ai_create",
  "ai_apply",
  "manual_edit",
  "restore",
]);
export const aiUsageStatusEnum = pgEnum("ai_usage_status", ["success", "error", "cancelled"]);

export const EMPTY_DOCUMENT: FlowDocument = { schemaVersion: 1, nodes: [], edges: [] };

// ---------------------------------------------------------------------------
// Workspaces and diagrams
// ---------------------------------------------------------------------------

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 80 }).notNull().default("Untitled workflow"),
    creationSource: workspaceCreationSourceEnum("creation_source").notNull(),
    mode: workspaceModeEnum("mode").notNull(),
    aiGenerationStartedAt: timestamp("ai_generation_started_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workspaces_owner_idx").on(table.ownerId),
    index("workspaces_owner_active_idx")
      .on(table.ownerId, table.updatedAt.desc())
      .where(sql`${table.archivedAt} IS NULL`),
    check("workspaces_title_not_blank", sql`length(btrim(${table.title})) > 0`),
  ],
);

export const diagrams = pgTable(
  "diagrams",
  {
    workspaceId: uuid("workspace_id")
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    document: jsonb("document").$type<FlowDocument>().notNull().default(EMPTY_DOCUMENT),
    revision: integer("revision").notNull().default(0),
    lastMutationId: text("last_mutation_id"),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check("diagrams_revision_non_negative", sql`${table.revision} >= 0`),
    check(
      "diagrams_document_shape",
      sql`jsonb_typeof(${table.document}) = 'object' AND COALESCE(jsonb_typeof(${table.document} -> 'schemaVersion'), '') = 'number' AND COALESCE(jsonb_typeof(${table.document} -> 'nodes'), '') = 'array' AND COALESCE(jsonb_typeof(${table.document} -> 'edges'), '') = 'array'`,
    ),
  ],
);

export const diagramVersions = pgTable(
  "diagram_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: jsonb("document").$type<FlowDocument>().notNull(),
    source: diagramVersionSourceEnum("source").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("diagram_versions_workspace_revision_uq").on(table.workspaceId, table.revision),
    index("diagram_versions_workspace_revision_idx").on(table.workspaceId, table.revision.desc()),
    check("diagram_versions_revision_positive", sql`${table.revision} > 0`),
    check("diagram_versions_document_object", sql`jsonb_typeof(${table.document}) = 'object'`),
  ],
);

// ---------------------------------------------------------------------------
// Conversation, messages, proposals
// ---------------------------------------------------------------------------

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("conversations_workspace_uq").on(table.workspaceId)],
);

export interface StoredMessagePart {
  type: string;
  text?: string;
  toolCallId?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  [key: string]: unknown;
}

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    role: messageRoleEnum("role").notNull(),
    parts: jsonb("parts").$type<StoredMessagePart[]>().notNull(),
    textContent: text("text_content").notNull().default(""),
    status: messageStatusEnum("status").notNull().default("complete"),
    clientMessageId: text("client_message_id"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("messages_client_id_uq")
      .on(table.conversationId, table.clientMessageId)
      .where(sql`${table.clientMessageId} IS NOT NULL`),
    index("messages_conversation_created_idx").on(table.conversationId, table.createdAt, table.id),
    index("messages_workspace_created_idx").on(table.workspaceId, table.createdAt.desc()),
    check("messages_parts_array", sql`jsonb_typeof(${table.parts}) = 'array'`),
  ],
);

export const flowProposals = pgTable(
  "flow_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    assistantMessageId: uuid("assistant_message_id").references(() => messages.id, { onDelete: "set null" }),
    baseRevision: integer("base_revision").notNull(),
    document: jsonb("document").$type<FlowDocument>().notNull(),
    summary: text("summary").notNull(),
    suggestedTitle: varchar("suggested_title", { length: 80 }),
    diff: jsonb("diff").$type<ProposalDiff>().notNull().default({ nodes: { added: 0, removed: 0, updated: 0 }, edges: { added: 0, removed: 0 } }),
    status: proposalStatusEnum("status").notNull().default("pending"),
    appliedRevision: integer("applied_revision"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("flow_proposals_one_pending_per_workspace")
      .on(table.workspaceId)
      .where(sql`${table.status} = 'pending'`),
    index("flow_proposals_workspace_created_idx").on(table.workspaceId, table.createdAt.desc()),
    index("flow_proposals_assistant_message_idx")
      .on(table.assistantMessageId)
      .where(sql`${table.assistantMessageId} IS NOT NULL`),
    check("flow_proposals_base_revision_non_negative", sql`${table.baseRevision} >= 0`),
    check("flow_proposals_document_object", sql`jsonb_typeof(${table.document}) = 'object'`),
    check("flow_proposals_summary_not_blank", sql`length(btrim(${table.summary})) > 0`),
    check(
      "flow_proposals_applied_consistency",
      sql`(${table.status} = 'applied') = (${table.appliedRevision} IS NOT NULL)`,
    ),
    check("flow_proposals_resolved_consistency", sql`(${table.status} = 'pending') = (${table.resolvedAt} IS NULL)`),
    check(
      "flow_proposals_applied_revision_after_base",
      sql`${table.appliedRevision} IS NULL OR ${table.appliedRevision} > ${table.baseRevision}`,
    ),
  ],
);

export const aiUsageEvents = pgTable(
  "ai_usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: text("request_id").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    model: varchar("model", { length: 80 }).notNull(),
    status: aiUsageStatusEnum("status").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    latencyMs: integer("latency_ms"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("ai_usage_events_request_id_uq").on(table.requestId),
    index("ai_usage_events_user_created_idx").on(table.userId, table.createdAt.desc()),
    index("ai_usage_events_workspace_created_idx").on(table.workspaceId, table.createdAt.desc()),
    check("ai_usage_events_input_tokens_non_negative", sql`${table.inputTokens} IS NULL OR ${table.inputTokens} >= 0`),
    check(
      "ai_usage_events_output_tokens_non_negative",
      sql`${table.outputTokens} IS NULL OR ${table.outputTokens} >= 0`,
    ),
    check("ai_usage_events_latency_non_negative", sql`${table.latencyMs} IS NULL OR ${table.latencyMs} >= 0`),
  ],
);

// ---------------------------------------------------------------------------
// PRD & Technical Docs
// ---------------------------------------------------------------------------

export const prdVersionSourceEnum = pgEnum("prd_version_source", ["ai_create", "ai_apply"]);

export const prdProjects = pgTable(
  "prd_projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 80 }).notNull().default("Untitled PRD"),
    aiGenerationStartedAt: timestamp("ai_generation_started_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("prd_projects_owner_idx").on(table.ownerId),
    index("prd_projects_owner_active_idx")
      .on(table.ownerId, table.updatedAt.desc())
      .where(sql`${table.archivedAt} IS NULL`),
    index("prd_projects_owner_created_idx").on(table.ownerId, table.createdAt),
    check("prd_projects_title_not_blank", sql`length(btrim(${table.title})) > 0`),
  ],
);

export const prdDocuments = pgTable(
  "prd_documents",
  {
    projectId: uuid("project_id")
      .primaryKey()
      .references(() => prdProjects.id, { onDelete: "cascade" }),
    document: jsonb("document").$type<PrdDocumentV1 | null>(),
    revision: integer("revision").notNull().default(0),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check("prd_documents_revision_non_negative", sql`${table.revision} >= 0`),
    check(
      "prd_documents_revision_document_consistency",
      sql`(${table.revision} = 0 AND ${table.document} IS NULL) OR (${table.revision} > 0 AND jsonb_typeof(${table.document}) = 'object')`,
    ),
  ],
);

export const prdDocumentVersions = pgTable(
  "prd_document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => prdProjects.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: jsonb("document").$type<PrdDocumentV1>().notNull(),
    source: prdVersionSourceEnum("source").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("prd_document_versions_project_revision_uq").on(table.projectId, table.revision),
    index("prd_document_versions_project_revision_idx").on(table.projectId, table.revision.desc()),
    check("prd_document_versions_revision_positive", sql`${table.revision} > 0`),
    check("prd_document_versions_document_object", sql`jsonb_typeof(${table.document}) = 'object'`),
  ],
);

export const prdConversations = pgTable(
  "prd_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => prdProjects.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("prd_conversations_project_uq").on(table.projectId)],
);

export const prdMessages = pgTable(
  "prd_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => prdConversations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => prdProjects.id, { onDelete: "cascade" }),
    role: messageRoleEnum("role").notNull(),
    parts: jsonb("parts").$type<StoredMessagePart[]>().notNull(),
    textContent: text("text_content").notNull().default(""),
    status: messageStatusEnum("status").notNull().default("complete"),
    clientMessageId: text("client_message_id"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("prd_messages_client_id_uq")
      .on(table.conversationId, table.clientMessageId)
      .where(sql`${table.clientMessageId} IS NOT NULL`),
    index("prd_messages_conversation_created_idx").on(table.conversationId, table.createdAt, table.id),
    index("prd_messages_project_created_idx").on(table.projectId, table.createdAt.desc()),
    check("prd_messages_parts_array", sql`jsonb_typeof(${table.parts}) = 'array'`),
  ],
);

export const prdProposals = pgTable(
  "prd_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => prdProjects.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => prdConversations.id, { onDelete: "cascade" }),
    assistantMessageId: uuid("assistant_message_id").references(() => prdMessages.id, { onDelete: "set null" }),
    baseRevision: integer("base_revision").notNull(),
    document: jsonb("document").$type<PrdDocumentV1>().notNull(),
    summary: text("summary").notNull(),
    changedSections: jsonb("changed_sections").$type<PrdSectionKey[]>().notNull().default([]),
    status: proposalStatusEnum("status").notNull().default("pending"),
    appliedRevision: integer("applied_revision"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("prd_proposals_one_pending_per_project")
      .on(table.projectId)
      .where(sql`${table.status} = 'pending'`),
    index("prd_proposals_project_created_idx").on(table.projectId, table.createdAt.desc()),
    index("prd_proposals_assistant_message_idx")
      .on(table.assistantMessageId)
      .where(sql`${table.assistantMessageId} IS NOT NULL`),
    check("prd_proposals_base_revision_non_negative", sql`${table.baseRevision} >= 0`),
    check("prd_proposals_document_object", sql`jsonb_typeof(${table.document}) = 'object'`),
    check("prd_proposals_summary_not_blank", sql`length(btrim(${table.summary})) > 0`),
    check("prd_proposals_changed_sections_array", sql`jsonb_typeof(${table.changedSections}) = 'array'`),
    check(
      "prd_proposals_applied_consistency",
      sql`(${table.status} = 'applied') = (${table.appliedRevision} IS NOT NULL)`,
    ),
    check("prd_proposals_resolved_consistency", sql`(${table.status} = 'pending') = (${table.resolvedAt} IS NULL)`),
    check(
      "prd_proposals_applied_revision_after_base",
      sql`${table.appliedRevision} IS NULL OR ${table.appliedRevision} > ${table.baseRevision}`,
    ),
    check(
      "prd_proposals_pending_requires_document",
      sql`${table.status} <> 'pending' OR ${table.baseRevision} >= 1`,
    ),
  ],
);

export const prdAiUsageEvents = pgTable(
  "prd_ai_usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: text("request_id").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => prdProjects.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => prdConversations.id, { onDelete: "set null" }),
    model: varchar("model", { length: 80 }).notNull(),
    status: aiUsageStatusEnum("status").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    latencyMs: integer("latency_ms"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("prd_ai_usage_events_request_id_uq").on(table.requestId),
    index("prd_ai_usage_events_user_created_idx").on(table.userId, table.createdAt.desc()),
    index("prd_ai_usage_events_project_created_idx").on(table.projectId, table.createdAt.desc()),
    check(
      "prd_ai_usage_events_input_tokens_non_negative",
      sql`${table.inputTokens} IS NULL OR ${table.inputTokens} >= 0`,
    ),
    check(
      "prd_ai_usage_events_output_tokens_non_negative",
      sql`${table.outputTokens} IS NULL OR ${table.outputTokens} >= 0`,
    ),
    check(
      "prd_ai_usage_events_latency_non_negative",
      sql`${table.latencyMs} IS NULL OR ${table.latencyMs} >= 0`,
    ),
  ],
);
