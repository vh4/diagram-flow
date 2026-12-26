-- Workflow Builder — MVP application schema (PostgreSQL 16+)
-- Planning companion to docs/04-database-design.md.
--
-- IMPORTANT:
-- 1. Authentication is hosted by Clerk. The "user" table is a local profile
--    mirror keyed by Clerk user ID (text) for ownership and FK integrity.
--    Legacy Better Auth tables ("session", "account", "verification") remain
--    in migration 0001_auth unused. See docs/04-database-design.md.
-- 2. This file is the reviewed target shape for migration 0002_app. Runtime schema
--    lives in packages/db/src/schema and migrations are generated with drizzle-kit.
-- 3. gen_random_uuid() is built into PostgreSQL 13+; no extension is required.

BEGIN;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

CREATE TYPE workspace_creation_source AS ENUM ('ai', 'manual');
CREATE TYPE workspace_mode AS ENUM ('read', 'edit');
CREATE TYPE message_role AS ENUM ('user', 'assistant');
CREATE TYPE message_status AS ENUM ('complete', 'error', 'cancelled');
CREATE TYPE proposal_status AS ENUM ('pending', 'applied', 'discarded', 'superseded');
CREATE TYPE diagram_version_source AS ENUM ('initial', 'ai_create', 'ai_apply', 'manual_edit', 'restore');
CREATE TYPE ai_usage_status AS ENUM ('success', 'error', 'cancelled');

-- ---------------------------------------------------------------------------
-- Workspaces
-- ---------------------------------------------------------------------------

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  title varchar(80) NOT NULL DEFAULT 'Untitled workflow',
  creation_source workspace_creation_source NOT NULL,
  mode workspace_mode NOT NULL,
  ai_generation_started_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspaces_title_not_blank CHECK (length(btrim(title)) > 0)
);

CREATE INDEX workspaces_owner_idx ON workspaces (owner_id);
CREATE INDEX workspaces_owner_active_idx
  ON workspaces (owner_id, updated_at DESC)
  WHERE archived_at IS NULL;

-- ---------------------------------------------------------------------------
-- Current diagram (one per workspace)
-- ---------------------------------------------------------------------------

CREATE TABLE diagrams (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
  document jsonb NOT NULL DEFAULT '{"schemaVersion":1,"nodes":[],"edges":[]}'::jsonb,
  revision integer NOT NULL DEFAULT 0,
  last_mutation_id text,
  updated_by text REFERENCES "user" (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diagrams_revision_non_negative CHECK (revision >= 0),
  CONSTRAINT diagrams_document_shape CHECK (
    jsonb_typeof(document) = 'object'
    AND COALESCE(jsonb_typeof(document -> 'schemaVersion'), '') = 'number'
    AND COALESCE(jsonb_typeof(document -> 'nodes'), '') = 'array'
    AND COALESCE(jsonb_typeof(document -> 'edges'), '') = 'array'
  )
);

-- ---------------------------------------------------------------------------
-- Immutable diagram snapshots at meaningful checkpoints
-- ---------------------------------------------------------------------------

CREATE TABLE diagram_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  document jsonb NOT NULL,
  source diagram_version_source NOT NULL,
  created_by text REFERENCES "user" (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diagram_versions_revision_positive CHECK (revision > 0),
  CONSTRAINT diagram_versions_document_object CHECK (jsonb_typeof(document) = 'object'),
  CONSTRAINT diagram_versions_workspace_revision_uq UNIQUE (workspace_id, revision)
);

CREATE INDEX diagram_versions_workspace_revision_idx
  ON diagram_versions (workspace_id, revision DESC);

-- ---------------------------------------------------------------------------
-- Conversations (one per workspace in MVP)
-- ---------------------------------------------------------------------------

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  created_by text REFERENCES "user" (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversations_workspace_uq UNIQUE (workspace_id)
);

-- ---------------------------------------------------------------------------
-- Chat messages (AI SDK UIMessage-shaped parts)
-- ---------------------------------------------------------------------------

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  role message_role NOT NULL,
  parts jsonb NOT NULL,
  text_content text NOT NULL DEFAULT '',
  status message_status NOT NULL DEFAULT 'complete',
  client_message_id text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messages_parts_array CHECK (jsonb_typeof(parts) = 'array')
);

CREATE UNIQUE INDEX messages_client_id_uq
  ON messages (conversation_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

CREATE INDEX messages_conversation_created_idx
  ON messages (conversation_id, created_at ASC, id ASC);

CREATE INDEX messages_workspace_created_idx
  ON messages (workspace_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- AI flow proposals
-- ---------------------------------------------------------------------------

CREATE TABLE flow_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  assistant_message_id uuid REFERENCES messages (id) ON DELETE SET NULL,
  base_revision integer NOT NULL,
  document jsonb NOT NULL,
  summary text NOT NULL,
  suggested_title varchar(80),
  diff jsonb NOT NULL DEFAULT '{}'::jsonb,
  status proposal_status NOT NULL DEFAULT 'pending',
  applied_revision integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text REFERENCES "user" (id) ON DELETE SET NULL,
  CONSTRAINT flow_proposals_base_revision_non_negative CHECK (base_revision >= 0),
  CONSTRAINT flow_proposals_document_object CHECK (jsonb_typeof(document) = 'object'),
  CONSTRAINT flow_proposals_summary_not_blank CHECK (length(btrim(summary)) > 0),
  CONSTRAINT flow_proposals_applied_consistency CHECK (
    (status = 'applied') = (applied_revision IS NOT NULL)
  ),
  CONSTRAINT flow_proposals_resolved_consistency CHECK (
    (status = 'pending') = (resolved_at IS NULL)
  ),
  CONSTRAINT flow_proposals_applied_revision_after_base CHECK (
    applied_revision IS NULL OR applied_revision > base_revision
  )
);

-- At most one actionable proposal per workspace.
CREATE UNIQUE INDEX flow_proposals_one_pending_per_workspace
  ON flow_proposals (workspace_id)
  WHERE status = 'pending';

CREATE INDEX flow_proposals_workspace_created_idx
  ON flow_proposals (workspace_id, created_at DESC);

CREATE INDEX flow_proposals_assistant_message_idx
  ON flow_proposals (assistant_message_id)
  WHERE assistant_message_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- AI usage events (no prompt or message content)
-- ---------------------------------------------------------------------------

CREATE TABLE ai_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL,
  user_id text REFERENCES "user" (id) ON DELETE SET NULL,
  workspace_id uuid REFERENCES workspaces (id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  model varchar(80) NOT NULL,
  status ai_usage_status NOT NULL,
  input_tokens integer,
  output_tokens integer,
  latency_ms integer,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_usage_events_request_id_uq UNIQUE (request_id),
  CONSTRAINT ai_usage_events_input_tokens_non_negative CHECK (input_tokens IS NULL OR input_tokens >= 0),
  CONSTRAINT ai_usage_events_output_tokens_non_negative CHECK (output_tokens IS NULL OR output_tokens >= 0),
  CONSTRAINT ai_usage_events_latency_non_negative CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

CREATE INDEX ai_usage_events_user_created_idx
  ON ai_usage_events (user_id, created_at DESC);

CREATE INDEX ai_usage_events_workspace_created_idx
  ON ai_usage_events (workspace_id, created_at DESC);

COMMIT;
