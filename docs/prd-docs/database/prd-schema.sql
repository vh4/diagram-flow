-- PRD & Technical Docs — application schema (PostgreSQL 16+)
-- Planning companion to docs/prd-docs/04-database-design.md.
--
-- IMPORTANT:
-- 1. This migration is additive and assumes the existing auth/app schema from
--    docs/database/schema.sql is already applied.
-- 2. It reuses the existing enums: message_role, message_status, proposal_status,
--    ai_usage_status. Only one new enum is introduced: prd_version_source.
-- 3. Runtime schema lives in packages/db/src/schema.ts; generate the actual
--    migration with drizzle-kit (the next migration after the existing baseline).
-- 4. No triggers are used for updated_at; services update timestamps explicitly,
--    matching the existing flow tables.

BEGIN;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

CREATE TYPE prd_version_source AS ENUM ('ai_create', 'ai_apply');

-- ---------------------------------------------------------------------------
-- PRD projects (owner-scoped, soft-archivable, one generation lock each)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  title varchar(80) NOT NULL DEFAULT 'Untitled PRD',
  ai_generation_started_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prd_projects_title_not_blank CHECK (length(btrim(title)) > 0)
);

CREATE INDEX prd_projects_owner_idx
  ON prd_projects (owner_id);

CREATE INDEX prd_projects_owner_active_idx
  ON prd_projects (owner_id, updated_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX prd_projects_owner_created_idx
  ON prd_projects (owner_id, created_at);

-- ---------------------------------------------------------------------------
-- Current PRD document (one per project; null until first auto-apply)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_documents (
  project_id uuid PRIMARY KEY REFERENCES prd_projects (id) ON DELETE CASCADE,
  document jsonb,
  revision integer NOT NULL DEFAULT 0,
  updated_by text REFERENCES "user" (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prd_documents_revision_non_negative CHECK (revision >= 0),
  CONSTRAINT prd_documents_revision_document_consistency CHECK (
    (revision = 0 AND document IS NULL)
    OR (revision > 0 AND jsonb_typeof(document) = 'object')
  )
);

-- ---------------------------------------------------------------------------
-- Immutable document snapshots (initial create and every applied proposal)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES prd_projects (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  document jsonb NOT NULL,
  source prd_version_source NOT NULL,
  created_by text REFERENCES "user" (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prd_document_versions_revision_positive CHECK (revision > 0),
  CONSTRAINT prd_document_versions_document_object CHECK (jsonb_typeof(document) = 'object'),
  CONSTRAINT prd_document_versions_project_revision_uq UNIQUE (project_id, revision)
);

CREATE INDEX prd_document_versions_project_revision_idx
  ON prd_document_versions (project_id, revision DESC);

-- ---------------------------------------------------------------------------
-- Conversations (one per PRD project)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES prd_projects (id) ON DELETE CASCADE,
  created_by text REFERENCES "user" (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prd_conversations_project_uq UNIQUE (project_id)
);

-- ---------------------------------------------------------------------------
-- PRD chat messages (AI SDK UIMessage-shaped parts)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES prd_conversations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES prd_projects (id) ON DELETE CASCADE,
  role message_role NOT NULL,
  parts jsonb NOT NULL,
  text_content text NOT NULL DEFAULT '',
  status message_status NOT NULL DEFAULT 'complete',
  client_message_id text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prd_messages_parts_array CHECK (jsonb_typeof(parts) = 'array')
);

CREATE UNIQUE INDEX prd_messages_client_id_uq
  ON prd_messages (conversation_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

CREATE INDEX prd_messages_conversation_created_idx
  ON prd_messages (conversation_id, created_at ASC, id ASC);

CREATE INDEX prd_messages_project_created_idx
  ON prd_messages (project_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- AI document proposals (auto-applied initial create or pending revision)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES prd_projects (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES prd_conversations (id) ON DELETE CASCADE,
  assistant_message_id uuid REFERENCES prd_messages (id) ON DELETE SET NULL,
  base_revision integer NOT NULL,
  document jsonb NOT NULL,
  summary text NOT NULL,
  changed_sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  status proposal_status NOT NULL DEFAULT 'pending',
  applied_revision integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text REFERENCES "user" (id) ON DELETE SET NULL,
  CONSTRAINT prd_proposals_base_revision_non_negative CHECK (base_revision >= 0),
  CONSTRAINT prd_proposals_document_object CHECK (jsonb_typeof(document) = 'object'),
  CONSTRAINT prd_proposals_summary_not_blank CHECK (length(btrim(summary)) > 0),
  CONSTRAINT prd_proposals_changed_sections_array CHECK (jsonb_typeof(changed_sections) = 'array'),
  CONSTRAINT prd_proposals_applied_consistency CHECK (
    (status = 'applied') = (applied_revision IS NOT NULL)
  ),
  CONSTRAINT prd_proposals_resolved_consistency CHECK (
    (status = 'pending') = (resolved_at IS NULL)
  ),
  CONSTRAINT prd_proposals_applied_revision_after_base CHECK (
    applied_revision IS NULL OR applied_revision > base_revision
  ),
  CONSTRAINT prd_proposals_pending_requires_document CHECK (
    status <> 'pending' OR base_revision >= 1
  )
);

-- At most one actionable proposal per project.
CREATE UNIQUE INDEX prd_proposals_one_pending_per_project
  ON prd_proposals (project_id)
  WHERE status = 'pending';

CREATE INDEX prd_proposals_project_created_idx
  ON prd_proposals (project_id, created_at DESC);

CREATE INDEX prd_proposals_assistant_message_idx
  ON prd_proposals (assistant_message_id)
  WHERE assistant_message_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- PRD AI usage events (no prompts, messages, summaries, or document content)
-- ---------------------------------------------------------------------------

CREATE TABLE prd_ai_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL,
  user_id text REFERENCES "user" (id) ON DELETE SET NULL,
  project_id uuid REFERENCES prd_projects (id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES prd_conversations (id) ON DELETE SET NULL,
  model varchar(80) NOT NULL,
  status ai_usage_status NOT NULL,
  input_tokens integer,
  output_tokens integer,
  latency_ms integer,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prd_ai_usage_events_request_id_uq UNIQUE (request_id),
  CONSTRAINT prd_ai_usage_events_input_tokens_non_negative CHECK (input_tokens IS NULL OR input_tokens >= 0),
  CONSTRAINT prd_ai_usage_events_output_tokens_non_negative CHECK (output_tokens IS NULL OR output_tokens >= 0),
  CONSTRAINT prd_ai_usage_events_latency_non_negative CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

CREATE INDEX prd_ai_usage_events_user_created_idx
  ON prd_ai_usage_events (user_id, created_at DESC);

CREATE INDEX prd_ai_usage_events_project_created_idx
  ON prd_ai_usage_events (project_id, created_at DESC);

COMMIT;
