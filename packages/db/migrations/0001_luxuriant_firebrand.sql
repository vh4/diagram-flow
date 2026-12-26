CREATE TYPE "public"."prd_version_source" AS ENUM('ai_create', 'ai_apply');--> statement-breakpoint
CREATE TABLE "prd_ai_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" text NOT NULL,
	"user_id" text,
	"project_id" uuid,
	"conversation_id" uuid,
	"model" varchar(80) NOT NULL,
	"status" "ai_usage_status" NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"latency_ms" integer,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prd_ai_usage_events_input_tokens_non_negative" CHECK ("prd_ai_usage_events"."input_tokens" IS NULL OR "prd_ai_usage_events"."input_tokens" >= 0),
	CONSTRAINT "prd_ai_usage_events_output_tokens_non_negative" CHECK ("prd_ai_usage_events"."output_tokens" IS NULL OR "prd_ai_usage_events"."output_tokens" >= 0),
	CONSTRAINT "prd_ai_usage_events_latency_non_negative" CHECK ("prd_ai_usage_events"."latency_ms" IS NULL OR "prd_ai_usage_events"."latency_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "prd_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prd_document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"source" "prd_version_source" NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prd_document_versions_revision_positive" CHECK ("prd_document_versions"."revision" > 0),
	CONSTRAINT "prd_document_versions_document_object" CHECK (jsonb_typeof("prd_document_versions"."document") = 'object')
);
--> statement-breakpoint
CREATE TABLE "prd_documents" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"document" jsonb,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prd_documents_revision_non_negative" CHECK ("prd_documents"."revision" >= 0),
	CONSTRAINT "prd_documents_revision_document_consistency" CHECK (("prd_documents"."revision" = 0 AND "prd_documents"."document" IS NULL) OR ("prd_documents"."revision" > 0 AND jsonb_typeof("prd_documents"."document") = 'object'))
);
--> statement-breakpoint
CREATE TABLE "prd_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"role" "message_role" NOT NULL,
	"parts" jsonb NOT NULL,
	"text_content" text DEFAULT '' NOT NULL,
	"status" "message_status" DEFAULT 'complete' NOT NULL,
	"client_message_id" text,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prd_messages_parts_array" CHECK (jsonb_typeof("prd_messages"."parts") = 'array')
);
--> statement-breakpoint
CREATE TABLE "prd_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"title" varchar(80) DEFAULT 'Untitled PRD' NOT NULL,
	"ai_generation_started_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prd_projects_title_not_blank" CHECK (length(btrim("prd_projects"."title")) > 0)
);
--> statement-breakpoint
CREATE TABLE "prd_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"assistant_message_id" uuid,
	"base_revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"summary" text NOT NULL,
	"changed_sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "proposal_status" DEFAULT 'pending' NOT NULL,
	"applied_revision" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	CONSTRAINT "prd_proposals_base_revision_non_negative" CHECK ("prd_proposals"."base_revision" >= 0),
	CONSTRAINT "prd_proposals_document_object" CHECK (jsonb_typeof("prd_proposals"."document") = 'object'),
	CONSTRAINT "prd_proposals_summary_not_blank" CHECK (length(btrim("prd_proposals"."summary")) > 0),
	CONSTRAINT "prd_proposals_changed_sections_array" CHECK (jsonb_typeof("prd_proposals"."changed_sections") = 'array'),
	CONSTRAINT "prd_proposals_applied_consistency" CHECK (("prd_proposals"."status" = 'applied') = ("prd_proposals"."applied_revision" IS NOT NULL)),
	CONSTRAINT "prd_proposals_resolved_consistency" CHECK (("prd_proposals"."status" = 'pending') = ("prd_proposals"."resolved_at" IS NULL)),
	CONSTRAINT "prd_proposals_applied_revision_after_base" CHECK ("prd_proposals"."applied_revision" IS NULL OR "prd_proposals"."applied_revision" > "prd_proposals"."base_revision"),
	CONSTRAINT "prd_proposals_pending_requires_document" CHECK ("prd_proposals"."status" <> 'pending' OR "prd_proposals"."base_revision" >= 1)
);
--> statement-breakpoint
ALTER TABLE "prd_ai_usage_events" ADD CONSTRAINT "prd_ai_usage_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_ai_usage_events" ADD CONSTRAINT "prd_ai_usage_events_project_id_prd_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."prd_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_ai_usage_events" ADD CONSTRAINT "prd_ai_usage_events_conversation_id_prd_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."prd_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_conversations" ADD CONSTRAINT "prd_conversations_project_id_prd_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."prd_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_conversations" ADD CONSTRAINT "prd_conversations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_document_versions" ADD CONSTRAINT "prd_document_versions_project_id_prd_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."prd_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_document_versions" ADD CONSTRAINT "prd_document_versions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_documents" ADD CONSTRAINT "prd_documents_project_id_prd_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."prd_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_documents" ADD CONSTRAINT "prd_documents_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_messages" ADD CONSTRAINT "prd_messages_conversation_id_prd_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."prd_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_messages" ADD CONSTRAINT "prd_messages_project_id_prd_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."prd_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_projects" ADD CONSTRAINT "prd_projects_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_proposals" ADD CONSTRAINT "prd_proposals_project_id_prd_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."prd_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_proposals" ADD CONSTRAINT "prd_proposals_conversation_id_prd_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."prd_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_proposals" ADD CONSTRAINT "prd_proposals_assistant_message_id_prd_messages_id_fk" FOREIGN KEY ("assistant_message_id") REFERENCES "public"."prd_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prd_proposals" ADD CONSTRAINT "prd_proposals_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prd_ai_usage_events_request_id_uq" ON "prd_ai_usage_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "prd_ai_usage_events_user_created_idx" ON "prd_ai_usage_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "prd_ai_usage_events_project_created_idx" ON "prd_ai_usage_events" USING btree ("project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "prd_conversations_project_uq" ON "prd_conversations" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prd_document_versions_project_revision_uq" ON "prd_document_versions" USING btree ("project_id","revision");--> statement-breakpoint
CREATE INDEX "prd_document_versions_project_revision_idx" ON "prd_document_versions" USING btree ("project_id","revision" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "prd_messages_client_id_uq" ON "prd_messages" USING btree ("conversation_id","client_message_id") WHERE "prd_messages"."client_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "prd_messages_conversation_created_idx" ON "prd_messages" USING btree ("conversation_id","created_at","id");--> statement-breakpoint
CREATE INDEX "prd_messages_project_created_idx" ON "prd_messages" USING btree ("project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "prd_projects_owner_idx" ON "prd_projects" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "prd_projects_owner_active_idx" ON "prd_projects" USING btree ("owner_id","updated_at" DESC NULLS LAST) WHERE "prd_projects"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "prd_projects_owner_created_idx" ON "prd_projects" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prd_proposals_one_pending_per_project" ON "prd_proposals" USING btree ("project_id") WHERE "prd_proposals"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "prd_proposals_project_created_idx" ON "prd_proposals" USING btree ("project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "prd_proposals_assistant_message_idx" ON "prd_proposals" USING btree ("assistant_message_id") WHERE "prd_proposals"."assistant_message_id" IS NOT NULL;