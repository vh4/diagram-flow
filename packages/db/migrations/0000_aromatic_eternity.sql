CREATE TYPE "public"."ai_usage_status" AS ENUM('success', 'error', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."diagram_version_source" AS ENUM('initial', 'ai_create', 'ai_apply', 'manual_edit', 'restore');--> statement-breakpoint
CREATE TYPE "public"."message_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TYPE "public"."message_status" AS ENUM('complete', 'error', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('pending', 'applied', 'discarded', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."workspace_creation_source" AS ENUM('ai', 'manual');--> statement-breakpoint
CREATE TYPE "public"."workspace_mode" AS ENUM('read', 'edit');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" text NOT NULL,
	"user_id" text,
	"workspace_id" uuid,
	"conversation_id" uuid,
	"model" varchar(80) NOT NULL,
	"status" "ai_usage_status" NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"latency_ms" integer,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_events_input_tokens_non_negative" CHECK ("ai_usage_events"."input_tokens" IS NULL OR "ai_usage_events"."input_tokens" >= 0),
	CONSTRAINT "ai_usage_events_output_tokens_non_negative" CHECK ("ai_usage_events"."output_tokens" IS NULL OR "ai_usage_events"."output_tokens" >= 0),
	CONSTRAINT "ai_usage_events_latency_non_negative" CHECK ("ai_usage_events"."latency_ms" IS NULL OR "ai_usage_events"."latency_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diagram_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"source" "diagram_version_source" NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diagram_versions_revision_positive" CHECK ("diagram_versions"."revision" > 0),
	CONSTRAINT "diagram_versions_document_object" CHECK (jsonb_typeof("diagram_versions"."document") = 'object')
);
--> statement-breakpoint
CREATE TABLE "diagrams" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"document" jsonb DEFAULT '{"schemaVersion":1,"nodes":[],"edges":[]}'::jsonb NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"last_mutation_id" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diagrams_revision_non_negative" CHECK ("diagrams"."revision" >= 0),
	CONSTRAINT "diagrams_document_shape" CHECK (jsonb_typeof("diagrams"."document") = 'object' AND COALESCE(jsonb_typeof("diagrams"."document" -> 'schemaVersion'), '') = 'number' AND COALESCE(jsonb_typeof("diagrams"."document" -> 'nodes'), '') = 'array' AND COALESCE(jsonb_typeof("diagrams"."document" -> 'edges'), '') = 'array')
);
--> statement-breakpoint
CREATE TABLE "flow_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"assistant_message_id" uuid,
	"base_revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"summary" text NOT NULL,
	"suggested_title" varchar(80),
	"diff" jsonb DEFAULT '{"nodes":{"added":0,"removed":0,"updated":0},"edges":{"added":0,"removed":0}}'::jsonb NOT NULL,
	"status" "proposal_status" DEFAULT 'pending' NOT NULL,
	"applied_revision" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	CONSTRAINT "flow_proposals_base_revision_non_negative" CHECK ("flow_proposals"."base_revision" >= 0),
	CONSTRAINT "flow_proposals_document_object" CHECK (jsonb_typeof("flow_proposals"."document") = 'object'),
	CONSTRAINT "flow_proposals_summary_not_blank" CHECK (length(btrim("flow_proposals"."summary")) > 0),
	CONSTRAINT "flow_proposals_applied_consistency" CHECK (("flow_proposals"."status" = 'applied') = ("flow_proposals"."applied_revision" IS NOT NULL)),
	CONSTRAINT "flow_proposals_resolved_consistency" CHECK (("flow_proposals"."status" = 'pending') = ("flow_proposals"."resolved_at" IS NULL)),
	CONSTRAINT "flow_proposals_applied_revision_after_base" CHECK ("flow_proposals"."applied_revision" IS NULL OR "flow_proposals"."applied_revision" > "flow_proposals"."base_revision")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"role" "message_role" NOT NULL,
	"parts" jsonb NOT NULL,
	"text_content" text DEFAULT '' NOT NULL,
	"status" "message_status" DEFAULT 'complete' NOT NULL,
	"client_message_id" text,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_parts_array" CHECK (jsonb_typeof("messages"."parts") = 'array')
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"title" varchar(80) DEFAULT 'Untitled workflow' NOT NULL,
	"creation_source" "workspace_creation_source" NOT NULL,
	"mode" "workspace_mode" NOT NULL,
	"ai_generation_started_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_title_not_blank" CHECK (length(btrim("workspaces"."title")) > 0)
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagram_versions" ADD CONSTRAINT "diagram_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagram_versions" ADD CONSTRAINT "diagram_versions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagrams" ADD CONSTRAINT "diagrams_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagrams" ADD CONSTRAINT "diagrams_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_proposals" ADD CONSTRAINT "flow_proposals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_proposals" ADD CONSTRAINT "flow_proposals_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_proposals" ADD CONSTRAINT "flow_proposals_assistant_message_id_messages_id_fk" FOREIGN KEY ("assistant_message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flow_proposals" ADD CONSTRAINT "flow_proposals_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_events_request_id_uq" ON "ai_usage_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "ai_usage_events_user_created_idx" ON "ai_usage_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ai_usage_events_workspace_created_idx" ON "ai_usage_events" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_workspace_uq" ON "conversations" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "diagram_versions_workspace_revision_uq" ON "diagram_versions" USING btree ("workspace_id","revision");--> statement-breakpoint
CREATE INDEX "diagram_versions_workspace_revision_idx" ON "diagram_versions" USING btree ("workspace_id","revision" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "flow_proposals_one_pending_per_workspace" ON "flow_proposals" USING btree ("workspace_id") WHERE "flow_proposals"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "flow_proposals_workspace_created_idx" ON "flow_proposals" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "flow_proposals_assistant_message_idx" ON "flow_proposals" USING btree ("assistant_message_id") WHERE "flow_proposals"."assistant_message_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "messages_client_id_uq" ON "messages" USING btree ("conversation_id","client_message_id") WHERE "messages"."client_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "messages_conversation_created_idx" ON "messages" USING btree ("conversation_id","created_at","id");--> statement-breakpoint
CREATE INDEX "messages_workspace_created_idx" ON "messages" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "workspaces_owner_idx" ON "workspaces" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "workspaces_owner_active_idx" ON "workspaces" USING btree ("owner_id","updated_at" DESC NULLS LAST) WHERE "workspaces"."archived_at" IS NULL;