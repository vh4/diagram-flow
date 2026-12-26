# 11 — Operations & Environments

## 1. Runtime and infrastructure

No new infrastructure is introduced. The feature runs on the existing:

- **Web:** Next.js app serving `/prd`, `/prd/[projectId]`, `/prd/[projectId]/print` behind the single-origin proxy.
- **API:** Express service exposing `/api/v1/prd-projects/*`, using Clerk sessions (`clerkMiddleware` + `requireAuth` + `resolveAuthUser`), origin guard, pino logging, existing error envelope, existing OpenAI/AI SDK client configuration, and in-process burst limiter.
- **Database:** PostgreSQL with the additive `prd_*` migration.
- **AI provider:** OpenAI via `@ai-sdk/openai`, model from `OPENAI_MODEL` (default `gpt-4o`), or deterministic mock provider in non-production.

No Redis, queue, worker, separate document service, object storage, or server-side PDF renderer is required for MVP. The only stateful cross-request coordination is in PostgreSQL: per-project generation lock, revisions, proposals, and daily usage events.

## 2. Environment variables

### 2.1 New PRD settings (`apps/api/src/env.ts`)

All are optional with defaults; numeric values are integers and validated at startup (fail fast with the variable name, never values from secrets). Limits are read once at process start; changing them requires an API restart.

| Variable | Default | Allowed range | Purpose |
|---|---|---|---|
| `PRD_AI_MAX_OUTPUT_TOKENS` | `12000` | `1024`–`16000` | Max output tokens per PRD model call; must stay below the configured model's output limit (GPT-4o supports 16,384) |
| `PRD_AI_TIMEOUT_MS` | `120000` | `10000`–`300000` | Abort provider generation after this duration |
| `PRD_AI_LOCK_STALE_MS` | `300000` | `60000`–`900000` | A generation lock older than this can be reclaimed; **must be strictly greater than `PRD_AI_TIMEOUT_MS`** (startup validation error otherwise) |
| `PRD_AI_DAILY_CHAT_LIMIT` | `20` | `1`–`1000` | Max PRD chat turns per user per UTC day (counts recorded usage events) |
| `PRD_CHAT_BURST_PER_MINUTE` | `3` | `1`–`60` | In-process sliding-window burst limit per user for PRD chat |
| `PRD_DAILY_PROJECT_LIMIT` | `20` | `1`–`1000` | Max PRD projects created per user per UTC day (archived included) |

Document-size cap (`65,536` bytes), sequence/flow limits, and summary limit are code constants in `@wb/prd-core`, not env vars.

### 2.2 Existing variables used by this feature (unchanged semantics)

| Variable | Requirement for PRD | Notes |
|---|---|---|
| `AI_PROVIDER` | `openai` in production; `openai` or `mock` in dev/test | Production refuses `mock` |
| `OPENAI_API_KEY` | Required for live generation in production; optional in dev when falling back to mock | Server-only; never `NEXT_PUBLIC_*`; never logged |
| `OPENAI_MODEL` | Default `gpt-4o` | Confirm exact model ID/cost (OQ-PRD-02); changing models requires re-running evals |
| `DATABASE_URL` | Required | Server-only |
| `APP_ORIGIN` | Required, HTTPS in production; exact match for `Origin` on mutations and Clerk `authorizedParties` | e.g. `https://app.example.com` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` | Required in production | Set in root `.env` (API) and `apps/web/.env.local` (web); secret key is server-only and never `NEXT_PUBLIC_*`; social provider credentials are configured in Clerk Dashboard |
| `API_BURST_PER_MINUTE` | Existing global limiter unchanged | Separate from PRD chat burst |

### 2.3 `.env.example` and secret hygiene

- Commit only `.env.example`; `.env*` remains gitignored.
- Secret values (`OPENAI_API_KEY`, `DATABASE_URL`, `CLERK_SECRET_KEY`) stay empty placeholders in `.env.example`; never commit real values.
- For the six optional PRD settings, document defaults as commented lines (or empty with defaults in code); they are not secrets.
- No PRD env var is exposed with `NEXT_PUBLIC_*`; the web app needs none of these.

### 2.4 Production guards (must remain enforced)

API startup refuses to run in production when any of the following is true:

- `AI_PROVIDER=mock`
- `APP_ORIGIN` is not HTTPS
- Clerk keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`) are missing or malformed
- `OPENAI_API_KEY` is missing when provider is `openai`
- `PRD_AI_LOCK_STALE_MS <= PRD_AI_TIMEOUT_MS`

Errors list variable names only, not secret values.

## 3. Database migration and rollout

### 3.1 Migration steps

1. Add Drizzle definitions for `prd_version_source` and the seven `prd_*` tables in `packages/db/src/schema.ts` matching `docs/prd-docs/database/prd-schema.sql`.
2. Generate a named Drizzle migration (e.g., `prd_docs_init`) and review the SQL: enum creation, tables, checks, partial unique indexes, and FK `ON DELETE` behavior.
3. Apply on a fresh test DB and on a staging copy of the existing schema (the DDL assumes the existing auth/app schema from `docs/database/schema.sql`).
4. Run API integration tests and a staging smoke test with mock provider, then with live key.
5. Production rollout order:
   - Apply migration (additive, no locks on existing tables beyond brief catalog operations; no app downtime expected).
   - Deploy API with new env vars validated; verify health and a read-only `GET /api/v1/prd-projects` (401/200 as appropriate).
   - Deploy web with `/prd` routes and navigation tabs.
   - Run launch smoke checklist (Doc 10 §7).

Old web + new API is safe (old app ignores new tables/routes). New web requires the new API, so deploy API first. No existing table/column is altered.

### 3.2 Rollback

- **Web/API rollback:** redeploy the previous image; `prd_*` tables remain unused, existing functionality unaffected. Generation locks/rows do not affect Workflows.
- **Prompt/model rollback:** prompt version lives in code; redeploying previous API restores prior prompt/model config. Live eval baseline identifies the accepted version.
- **Migration rollback:** reversible SQL drops indexes/tables and enum in reverse dependency order; this deletes all PRD data, so it requires explicit data-loss approval and should occur only after app rollback if the feature must be removed. Prefer leaving tables dormant over dropping them.
- **Partial failure during rollout:** if API is healthy but web has an issue, previous web continues working; if new API has an issue, rollback API while migration remains (safe, additive).

## 4. Observability

### 4.1 Log events (content-free allowlist)

Structured pino events, one per significant action, with fields limited to: `requestId`, `route`, `action`, `userId` (opaque), `projectId`, `proposalId`, `model`, `attempt`, `status`, `errorCode`, `issueCount`, `firstIssueCode`, `firstIssuePath`, `changedSectionCount`, `inputTokens`, `outputTokens`, `latencyMs`, `httpStatus`.

Suggested events:

- `prd.project.create`, `prd.project.rename`, `prd.project.archive`
- `prd.chat.start`, `prd.chat.repair`, `prd.chat.complete`, `prd.chat.error`, `prd.chat.cancelled` (include `attempt`, counts, latency, errorCode; no text)
- `prd.generation.invalid` (`attempt`, `issueCount`, `firstIssueCode`, `firstIssuePath`)
- `prd.proposal.created` (`status: pending|applied|unchanged`, `changedSectionCount`)
- `prd.proposal.apply`, `prd.proposal.discard`, `prd.proposal.stale` (`errorCode`)
- `prd.lock.reclaimed` (stale lock detected)
- `prd.quota.rejected` (`quota: prd_chat_burst|prd_chat_daily|prd_projects`)

Never log: prompts, messages, assistant text, document JSON or field values, proposal summary, project title, commands, cookies, authorization headers, API keys, raw provider errors, raw malformed tool input. Validation issue logs include only code/path, never the offending value.

### 4.2 Metrics and dashboards

Derived from `prd_ai_usage_events` and logs (no content):

- Requests per day/hour (overall, per user top-N, per project), by `status` (`success`, `error`, `cancelled`).
- Latency p50/p95/p99 (`latency_ms`) for successful generations and all attempts.
- Input/output token averages and totals; estimated cost = `sum(input_tokens) * input_price + sum(output_tokens) * output_price` using the contracted OpenAI rate (keep price table in dashboard config, not code).
- Error breakdown by `error_code` (`AI_PROVIDER_ERROR`, `AI_GENERATION_FAILED`, `TIMEOUT` mapping, etc.).
- Proposal funnel: generated pending → applied / discarded / superseded / unchanged; stale conflict rate; pending age.
- Active generation locks older than expected; lock reclaim count.
- Quota rejection counts by quota type.

Useful SQL (no content; run read-only):

```sql
-- Daily request volume and latency by status
SELECT date_trunc('day', created_at AT TIME ZONE 'UTC') AS day,
       status, count(*) AS requests,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50_ms,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95_ms,
       sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens
FROM prd_ai_usage_events
WHERE created_at >= now() - interval '14 days'
GROUP BY 1, 2
ORDER BY 1 DESC, 2;

-- Error breakdown
SELECT error_code, count(*) AS errors
FROM prd_ai_usage_events
WHERE created_at >= now() - interval '24 hours' AND status <> 'success'
GROUP BY 1 ORDER BY 2 DESC;

-- Projects with long-held locks (should normally be 0; locks clear in finally)
SELECT count(*) AS active_locks
FROM prd_projects
WHERE archived_at IS NULL AND ai_generation_started_at IS NOT NULL;
```

### 4.3 Alerts (initial thresholds; tune after baseline)

| Signal | Threshold | Action |
|---|---|---|
| Provider/generation error rate | > 10% of PRD chat requests over 15 min with ≥ 10 requests | Investigate provider status/keys/model; check error codes; consider temporary quota/communication |
| Timeout rate | > 5% over 15 min (≥ 10 requests) | Check latency p95 and provider health; review prompt/output sizes |
| Invalid-after-repair rate | > 20% of tool turns over 30 min (≥ 5 turns) | Check prompt/model version, recent prompt changes, evals; rollback prompt if needed |
| 5xx rate on PRD routes | > 1% over 5 min | Standard API incident; check DB/pool/logs |
| Stale lock reclaims | > 5 in 10 min or active locks persist > stale threshold | Check for hung streams/process crashes; see runbook |
| Daily quota rejection spike | > 3× 7-day baseline per hour | Evaluate limit appropriateness/abuse; communicate limit to users |
| OpenAI spend | > configured budget threshold (50%/80%/100%) | Billing alert; reduce limits or investigate abuse |
| DB storage growth of `prd_*` | > forecast/budget | Review retention and large project counts |

### 4.4 Tracing / correlation

- Reuse existing request ID propagation; SSE responses include request ID headers/logs so client-reported errors can be correlated without content.
- Never attach prompt/document payloads to traces or error trackers; scrub provider error bodies.

## 5. Cost controls and capacity

- Per-turn limits: max output 12k tokens, 64 KB document, 4,000-char prompt, 8 history messages, at most 3 tool attempts.
- Per-user limits: 3 chat/min burst, 20 chat turns/day, 20 projects/day.
- Operational limits: OpenAI project spend limits and billing alerts; model configured via env.
- Expected usage profile: first generation is the heaviest (full document); revisions are also full-document outputs (largest cost driver). Track token p50/p95 by status and by revision to refine limits post-launch.
- No automatic retries beyond one provider-level retry; timeout aborts the stream and releases the lock.
- If quota limits need changing, update env only (restart API); no migration needed. Product should confirm defaults (OQ-PRD-06).

## 6. Runbooks

### 6.1 Stuck generation lock (`409 CHAT_IN_PROGRESS` after apparent crash)

Symptoms: a project always returns `CHAT_IN_PROGRESS`; `ai_generation_started_at` is old.

1. Confirm whether a stream is genuinely still active (logs by projectId, API instance stream state); wait if active and under timeout.
2. Locks older than `PRD_AI_LOCK_STALE_MS` are reclaimed automatically by the next chat request; if the threshold is acceptable, no action is needed. Verify clocks/timezone correctness.
3. If manual intervention is required after confirming no active stream and incident approval:

```sql
UPDATE prd_projects
SET ai_generation_started_at = NULL, updated_at = now()
WHERE id = '<project-uuid>'
  AND ai_generation_started_at IS NOT NULL
  AND ai_generation_started_at < now() - interval '5 minutes';
```

4. A crashed stream leaves at most an empty assistant placeholder (`parts = []`, empty text, no proposal) because parts are written on finalization; hydration ignores it and the next stale-lock takeover deletes it automatically. The persisted user message remains and the user can resend; no background repair job is needed. Partial text is only persisted on handled completion/error/abort, not on process crash.

### 6.2 Provider timeout or outage

1. Verify error code split (`AI_PROVIDER_ERROR` vs `AI_GENERATION_FAILED`) and provider status page.
2. Users receive a friendly error with Retry in chat; prior document/proposals remain unchanged; lock is released.
3. During an outage, no config change is strictly required; if prolonged, optionally lower daily limits to control retries or disable the PRD entry via web config/feature flag only if one exists — otherwise rely on error messaging and provider recovery. Never switch production to `AI_PROVIDER=mock` (blocked by guard).
4. After recovery, monitor timeout/error rates and check p95 latency.

### 6.3 Spike in invalid generations / repair failures

1. Check alert context: model name, recent prompt/schema deployment, `issueCount`/`firstIssueCode`/`firstIssuePath` logs.
2. Compare against last live eval baseline; if caused by a recent prompt/schema change, roll back the API deployment to the last known-good prompt version.
3. If model provider behavior changed, consider pinning/updating `OPENAI_MODEL` after running live evals.
4. Do not inspect or log document content to debug; reproduce with synthetic prompts and the eval suite instead.

### 6.4 Stale proposal / apply conflicts reported

1. `PROPOSAL_STALE` is expected when a document changed after the proposal was generated; client refreshes and prompts the user to regenerate.
2. Verify `prd_proposals.base_revision` and `prd_documents.revision` are consistent; ensure a newer pending proposal exists or the user can request changes again.
3. If users report persistent stale conflicts on a project, inspect metadata (revision, proposal statuses/timestamps) via read-only SQL; do not edit documents manually.

### 6.5 Duplicate message / burst errors

- `DUPLICATE_MESSAGE`: client retried with the same `clientMessageId` after completion; UI should refresh conversation. No server action needed.
- Burst/quota 429: expected enforcement; verify env limits and `Retry-After`; explain daily UTC reset.

### 6.6 Database migration issue

1. Stop rollout (do not deploy new web).
2. If migration partially applied, inspect migration state; DDL is wrapped in a transaction in `prd-schema.sql`; Drizzle migration should be transactional.
3. Fix forward with a new migration if safe; otherwise restore from staged backup/snapshot per standard DB restore and roll back API/web.
4. Never drop `prd_*` tables while projects contain user data without incident approval and backup.

### 6.7 Backup and restore

- `prd_*` tables are included in existing PostgreSQL backups/PITR; no external storage.
- Restore drill should include: project owner scoping after restore, document revision/version consistency, unique pending proposal index, and lock columns cleared for any in-flight rows after point-in-time recovery (a restored active lock will age out by stale threshold).
- Usage events restore for accounting continuity; null FKs handled.

## 7. Scaling notes and limitations

- **Lock and quota correctness** are database-backed; they remain correct across multiple API instances. The generation lock is a conditional row update; daily quotas count rows.
- **Burst limiter** is in-process per API instance (same pattern as existing chat). With N instances, effective burst can reach N× per user and resets on restart/deploy; daily quota and lock still bound total cost. For stricter multi-instance burst limits, replace with a shared store (e.g., Redis) later; out of scope for MVP.
- **Long-running requests:** generation streams in the API request for up to 120 s; reverse proxy/load balancer timeouts and idle timeouts must exceed `PRD_AI_TIMEOUT_MS` plus margin (recommended ≥ 150 s read timeout for `/chat`). If infrastructure cannot support long streams, future path is a background job + polling/SSE reconnection (post-MVP, requires architecture change).
- **Payload sizes:** `prd_projects`, `prd_documents`, proposals, and versions store ≤ 64 KB JSON documents; indexes avoid indexing document body. Fine for expected user counts; monitor table/index growth and archive retention.
- **Render performance:** documents bounded to 64 KB and diagram caps keep client rendering predictable; print static SVG avoids canvas in headless print.
- **Provider rate limits:** per-user quotas keep concurrency low; if OpenAI tier limits are hit, tune quotas/model or request higher limits.
- **No realtime multi-tab sync:** the acting tab updates from the apply/discard JSON response; other tabs reconcile on refetch/reload or when a stale-409 response triggers a refresh. SSE broadcast is not used.

## 8. Local development checklist

1. Root `.env` (gitignored) has `DATABASE_URL`, `APP_ORIGIN=http://localhost:3000`, Clerk keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`), and either `AI_PROVIDER=mock` or `AI_PROVIDER=openai` + `OPENAI_API_KEY` + `OPENAI_MODEL=gpt-4o`. `apps/web/.env.local` has the same Clerk publishable + secret keys (Next.js does not read root `.env`).
2. Optional PRD vars can be omitted; defaults apply.
3. Apply migrations to the local database (including the new `prd` migration once implemented).
4. Run API and web; open `/prd` while signed in; verify header tab and creation with mock provider.
5. Run unit/integration tests against a separate test database; E2E uses mock provider and cleans up only its own test projects. Do not target personal workspaces or real keys in tests.
6. To test live generation locally, use a dev key with low spend limits; never print the key; logs must remain content-free.
