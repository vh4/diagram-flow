# 11 — Operations & Deployment

## 1. Environments

| Environment | Purpose | Data | AI | Auth |
|---|---|---|---|---|
| Local | Development | Docker Postgres, disposable | Fake model by default; real OpenAI optional with a personal dev key | Clerk development instance (`pk_test_`/`sk_test_`); missing keys run in degraded setup mode |
| CI | Automated tests | Ephemeral Postgres per run | Scripted fake model only; no network | Clerk test instance/test tokens or mocked auth fixtures; no live OAuth network calls |
| Staging | Pre-release verification, manual QA, evals | Separate Postgres; seeded/staging data only | Real OpenAI with a staging key/project; eval runs | Dedicated Clerk staging instance/application and staging keys |
| Production | Users | Managed Postgres with backups | Real OpenAI production project with budget limits | Clerk production instance (live keys), sign-in methods verified, allowed origins restricted to `APP_ORIGIN` |

Rules: no production data in lower environments; separate Clerk instances/keys (social provider credentials live in Clerk) and databases per environment; staging mirrors the production proxy topology (single origin, API under `/api/*`).

## 2. Reference topology

One public origin (`https://app.example.com`) terminates at a reverse proxy. The proxy sends `/api/*` to Express and everything else to Next.js. Postgres and the API are not publicly exposed.

```
Browser ──HTTPS──▶ Reverse proxy (Caddy / platform router)
                    ├─ /api/* ───────────────────────────▶ api:4000 (Express + Clerk auth)
                    │                                      └──▶ Postgres (private)
                    └─ everything else ────────────────▶ web:3000 (Next.js)
```

- The app exposes no `/api/auth/*` route. Clerk’s browser SDK talks to Clerk’s Frontend API; `/api/*` proxies to Express, while `/__clerk/*` is handled only by Next.js middleware and must not be proxied to Express.
- Chat streaming requires unbuffered proxying and a response-header/read timeout above the 60 s AI timeout (≥ 90 s).
- `trust proxy` on Express is set to exactly `1`; the API is reachable only through this proxy.
- Any CDN/WAF in front of the app must not buffer or transform `/api/v1/workspaces/*/chat` responses.

### 2.1 Caddy example (reference)

```caddyfile
app.example.com {
    handle /api/* {
        request_body {
            max_size 1MB
        }
        reverse_proxy api:4000 {
            flush_interval -1
        }
    }

    handle {
        encode zstd gzip
        reverse_proxy web:3000
    }

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        -Server
    }
}
```

- `flush_interval -1` tells Caddy to flush writes immediately; this is what keeps AI SDK UI message stream chunks arriving incrementally.
- `encode` is deliberately scoped to the web `handle` block, so API and stream responses are not compressed or buffered. A top-level `encode` would apply to `/api/*` too.
- Request body limits in Caddy are a coarse safety net; Express enforces the real limits (256 KB REST, 16 KB chat).
- TLS is automatic with a public domain. For a platform router (ALB, Cloud Run, Fly, Render, Railway, etc.), configure the equivalent path rules and confirm streaming behavior in staging.

### 2.2 Docker Compose shape (production-like staging)

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 20

  migrate:
    image: ${API_IMAGE}
    command: ["node", "dist/migrate.js"]   # wraps drizzle-kit migrate; packaged in API image
    env_file: [.env.production]
    depends_on:
      db: { condition: service_healthy }
    restart: "no"

  api:
    image: ${API_IMAGE}
    env_file: [.env.production]
    expose: ["4000"]
    depends_on:
      migrate: { condition: service_completed_successfully }
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:4000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 10s
      timeout: 5s
      retries: 10
    restart: unless-stopped

  web:
    image: ${WEB_IMAGE}
    expose: ["3000"]
    depends_on:
      api: { condition: service_healthy }
    restart: unless-stopped

  proxy:
    image: caddy:2-alpine
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on: [api, web]
    restart: unless-stopped

volumes:
  pgdata:
  caddy_data:
  caddy_config:
```

Notes:
- The API image contains the compiled migrations and a `migrate` entry point; migrations never run at API process start.
- In managed deployments, replace `migrate` with a one-shot release job and let the platform route `/api/*` to the API service.
- For managed Postgres, omit the `db` service and set `DATABASE_URL` to the managed connection string (with TLS as required).
- Only the proxy publishes ports in production. Postgres is bound to the private network.
- `restart: unless-stopped` plus health checks covers process crashes; readiness protects against routing to an API that lost its database.

## 3. Environment variables

Validated at API boot with Zod; the process refuses to start on missing/invalid required values. Never commit real values. The web app receives only `API_INTERNAL_URL` (server-side, dev) and public config — no secrets, no `NEXT_PUBLIC_*` server values.

| Variable | Scope | Required | Default | Secret | Notes |
|---|---|---|---|---|---|
| `NODE_ENV` | api, web | yes | `development` | no | `production` enforces HTTPS origin, Clerk keys, live AI config, and disables mock/degraded paths |
| `API_PORT` | api | no | `4000` | no | HTTP listen port inside the private network |
| `DATABASE_URL` | api, migrate | yes | — | **yes** | PostgreSQL connection string; API role has DML; a separate migration role can own DDL |
| `DATABASE_POOL_MAX` | api | no | `10` | no | Per-instance connection pool size; keep `instances × pool` below Postgres `max_connections` with headroom |
| `APP_ORIGIN` | api (web optional) | yes | — | no | Public origin exactly, e.g. `https://app.example.com`; no trailing slash; used for the `Origin` mutation check and Clerk `authorizedParties` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | api, web | yes in production | — | no | Clerk publishable key (`pk_…`), client-visible; set in root `.env` and `apps/web/.env.local` |
| `CLERK_SECRET_KEY` | api, web | yes in production | — | **yes** | Clerk secret key (`sk_…`), server-only; set in root `.env` and `apps/web/.env.local`; never `NEXT_PUBLIC_*` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | web | no | `/login` | no | Route hosting Clerk `<SignIn />` |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | web | no | `/sign-up` | no | Route hosting Clerk `<SignUp />` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | web | no | `/dashboard` | no | Fallback redirect after sign-in when no safe `next` is present |
| `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | web | no | `/dashboard` | no | Fallback redirect after sign-up when no safe `next` is present |
| `OPENAI_API_KEY` | api | yes (unless `AI_PROVIDER=mock` in non-prod) | — | **yes** | Server-side only |
| `OPENAI_MODEL` | api | no | `gpt-4o` | no | Confirm exact available model ID before M2 |
| `OPENAI_BASE_URL` | api | no | OpenAI default | no | Optional for a compatible gateway/proxy; leave empty for direct OpenAI |
| `AI_PROVIDER` | api | no | `openai` | no | `mock` allowed only when `NODE_ENV !== production`; production refuses `mock` |
| `AI_MAX_OUTPUT_TOKENS` | api | no | `6000` | no | Bounds cost and response size |
| `AI_TIMEOUT_MS` | api | no | `60000` | no | Abort wall-clock timeout; proxy timeout must exceed it (≥ 90 s) |
| `AI_LOCK_STALE_MS` | api | no | `120000` | no | A generation lock older than this may be taken over |
| `AI_DAILY_CHAT_LIMIT` | api | no | `50` | no | Chat generations per user per UTC day (DB-backed quota) |
| `CHAT_BURST_PER_MINUTE` | api | no | `6` | no | Per-user chat generations per minute (in-memory) |
| `API_BURST_PER_MINUTE` | api | no | `180` | no | Per-user general API requests per minute (in-memory) |
| `WORKSPACE_DAILY_LIMIT` | api | no | `20` | no | Workspace creations per user per UTC day |
| `LOG_LEVEL` | api | no | `info` | no | `debug` in dev only; never log request bodies |
| `SENTRY_DSN` | api | no | — | no (sensitive) | Optional error tracking; scrub PII and content |
| `API_INTERNAL_URL` | web | dev only | `http://localhost:4000` | no | Server-side destination for Next.js dev rewrite; in production the proxy routes `/api/*` directly |

Also configure outside the app: `POSTGRES_*` for local/staging Compose containers (not used when `DATABASE_URL` is set), and platform-level secrets.

**Config invariants checked at boot**

- `APP_ORIGIN` is a normalized origin; HTTPS is required in production.
- Both Clerk keys are present and prefixed `pk_` / `sk_`, or neither is set. Production requires both; non-production with neither runs in degraded setup mode (web shows a setup notice, `/api/v1/*` returns `503 SERVICE_UNAVAILABLE`).
- `OPENAI_API_KEY` present unless provider is `mock` in non-production.
- `AI_TIMEOUT_MS` < proxy timeout; limits are positive integers; `AI_LOCK_STALE_MS` > `AI_TIMEOUT_MS`.
- Production refuses `AI_PROVIDER=mock`, non-HTTPS origins, missing Clerk keys, and a missing OpenAI key.

## 4. Local bootstrap

```bash
# 1. Prerequisites: Node 22+, pnpm 9+, Docker
corepack enable
pnpm install

# 2. Start Postgres
docker compose up -d db

# 3. Configure environment
cp .env.example .env
# Fill DATABASE_URL, APP_ORIGIN=http://localhost:3000, AI settings, and OpenAI key.
# Add Clerk keys for the project's Clerk app to BOTH files (both gitignored):
#   .env                 -> API (loaded explicitly at apps/api/src/env.ts)
#   apps/web/.env.local  -> web (Next.js does not read the repo-root .env)
# Get keys from Clerk Dashboard -> API Keys, or after `pnpm dlx clerk@latest auth login`:
#   pnpm dlx clerk@latest env pull --app app_3NxT1FfyuueLbiMi2JlIyowbRUr

# 4. Migrate
pnpm --filter @wb/db db:migrate

# 5. Run web + api (Turbo)
pnpm dev                        # web http://localhost:3000, api http://localhost:4000
```

- The browser calls `http://localhost:3000/api/...`; Next rewrites to the API server-side, so Clerk session cookies set on `localhost` are forwarded to Express. The Clerk browser SDK talks directly to Clerk’s Frontend API.
- Sign-in methods are configured in the Clerk Dashboard (Social Connections / User & Authentication), not in env.
- There is no seed script. Existing legacy demo data is claimed once automatically when the first real Clerk user signs in and the local DB has exactly one user with the legacy demo email; otherwise a new Clerk user starts with an empty library.
- In local development without Clerk keys the app does not crash: `/login` and `/dashboard` show an auth setup notice and `/api/v1/*` returns `503 SERVICE_UNAVAILABLE`. Add the keys and restart both servers.
- `AI_PROVIDER=mock` returns scripted valid/invalid proposals for local UI and E2E work.

## 5. Clerk configuration

| Setting | Local | Staging | Production |
|---|---|---|---|
| App origin | `http://localhost:3000` | `https://staging.example.com` | `https://app.example.com` |
| Clerk application/instance | Development instance (`pk_test_`/`sk_test_`) | Dedicated staging instance/application | Production instance (`pk_live_`/`sk_live_`) |
| Keys | Root `.env` + `apps/web/.env.local` | Secret store + web build/runtime env | Secret store + web build/runtime env |
| Sign-in methods | Enabled in Clerk Dashboard for the dev instance | Mirror production methods | Google/GitHub and other chosen methods enabled; consented/published as needed |
| Allowed origins / authorized parties | Include `http://localhost:3000` | Include `https://staging.example.com` | Exactly `https://app.example.com` |
| Avatar domains | Clerk image hosts | same | same |

- Social provider credentials (Google/GitHub OAuth client ID and secret) are entered and stored in the Clerk Dashboard, not in app env.
- `APP_ORIGIN` must match the browser origin exactly (scheme, host, port, no trailing slash). The API passes it to Clerk as `authorizedParties`, and Clerk’s allowed origins must include it.
- Publish the Google consent screen in the provider console before production launch; ensure GitHub returns a verified email.
- After changing `APP_ORIGIN`, update Clerk allowed origins and app env together; host-only cookies do not carry to the new host, so users sign in again.
- Use separate Clerk instances/keys per environment; never use production keys locally. Do not create users in the shared Clerk app for automated tests without explicit approval.
- The production Clerk instance requires its custom domain DNS records (frontend API, accounts, mail, DKIM CNAMEs and the DMARC TXT record) at the domain's DNS provider. Obtain the exact records from Clerk Dashboard → Domains or `clerk api /domains`. Existing wildcard records can shadow the Clerk subdomains; confirm `https://clerk.<domain>/npm/@clerk/clerk-js@6/dist/clerk.browser.js` returns `200` before testing the app. Until those records propagate, a `pk_live_` key fails with `failed_to_load_clerk_js`.
- Both root `.env` and `apps/web/.env.local` must use the same instance's key pair locally. A live publishable key in the web env with test keys in the API env yields Clerk JS or `401` failures; production keys belong only in the deployment environment.

## 6. CI/CD and release process

### 6.1 Pull request pipeline

Per Doc 09 §10: frozen install, typecheck, lint, unit, integration (fresh migrated Postgres), component tests, build, migration-from-scratch check, and Playwright smoke against the built apps with the fake AI provider. Turborepo caches unaffected tasks.

### 6.2 Build and release

1. Merge to `main` after required checks pass.
2. Build immutable images: `api` (includes compiled migrations and `migrate` entry) and `web`; tag with the git commit SHA; push to the registry.
3. Deploy to staging automatically. Run smoke, synthetic streaming check, and (when AI config changed) evals.
4. Promote the **same image tags** to production after approval.
5. **Run migrations first**, as a single one-shot job using the migration role. It must complete successfully before the new API starts. Migrations are additive/backward-compatible with the previous app version (expand/contract).
6. Roll the API, then web (order is flexible because API contracts are backward compatible within a release; deploy API first when adding fields).
7. Run post-deploy checks: `/api/health/ready`, login page, a real sign-in, one chat request (if authorized), dashboard load, and error rate for 15 minutes.
8. Go/no-go: zero new 5xx spike, readiness green, chat streaming verified, errors not climbing.

### 6.3 Migration policy

- Generated SQL migrations are committed; `drizzle-kit push` is forbidden for staging/production.
- Never edit an applied migration. Fix forward with a new migration.
- Expand/contract for breaking schema changes (add nullable column → backfill → switch reads/writes → drop in a later release).
- Before a destructive migration, take an on-demand backup. Prefer a release that is safe to roll back by code alone.
- The migration job holds a single-run lock; never run two migration jobs concurrently.

### 6.4 Rollback

- **Code rollback:** redeploy the previous known-good image tags. Because migrations are backward compatible, no DB action is needed.
- **Migration rollback:** forward-fix in production; do not run down-migrations against live data.
- **Data restore:** last resort only, with explicit approval, after confirming the scope of loss. Restore into a new instance, verify, then cut over (see §9.6).
- Rollback triggers: sustained 5xx > 5%, auth broken, chat/streaming broken, data-integrity error in save/apply, or readiness failing after deploy.

### 6.5 CI/CD prerequisites and branch protection

- Required checks on `main`; no direct pushes; review at least one other engineer for schema, auth, and API changes (solo developer: self-review checklist + CI gates).
- Secrets (registry, deployment tokens, staging/production env) live in the CI/CD platform's secret store, scoped to environments; production secrets require manual approval if the platform supports it.
- Deploy logs never print env values.

## 7. Observability

### 7.1 Logs

Structured JSON via pino. Required fields: `timestamp`, `level`, `requestId`, `method`, `route` (pattern, not raw path with IDs), `status`, `durationMs`, `userId`, `workspaceId` when relevant, `errorCode`, `msg`.

Never log: cookies, Authorization headers, Clerk session tokens or keys, `CLERK_SECRET_KEY`, API keys, request/response bodies, prompts, chat text, diagram content, full provider error payloads. Configure redaction paths and test them. Client errors reported to Sentry strip message/diagram content and user email; attach `requestId` for correlation.

### 7.2 Metrics and dashboards

Derived from logs and DB, or from the hosting provider:

| Dashboard | Signals |
|---|---|
| API health | Request rate by route, 4xx/5xx rate, p50/p95 latency, readiness status, DB pool usage |
| AI pipeline | Chat requests, accepted auto-apply vs pending vs explain-only, invalid-tool rate, provider error rate, timeout/cancel rate, first-token latency p50/p95 (from client or stream instrumentation), tokens in/out, estimated cost, quota rejections |
| Reliability guards | `REVISION_CONFLICT` rate, `EDIT_MODE_REQUIRED` rate, `CHAT_IN_PROGRESS` rate, stale-lock takeovers, autosave failure rate |
| Auth | Clerk Dashboard sign-in success/failure (no tokens), API `401`/`503` rate |
| Database | Connections, slow queries, disk, backup status |

`ai_usage_events` provides per-request model, tokens, latency, status, and error code without content; it is the source for AI dashboards and daily quotas.

### 7.3 Alerts (initial)

| Alert | Condition | Severity |
|---|---|---|
| Readiness failing | `/api/health/ready` fails 2 min | Critical |
| 5xx rate | > 5% of API requests for 5 min | Critical |
| 5xx rate warning | > 2% for 5 min | Warning |
| AI provider failures | Provider/generation error rate > 10% over 15 min | Critical |
| AI latency | First-token p95 > 8 s over 15 min (or timeout rate > 5%) | Warning |
| OpenAI budget | Project spend reaches 70% / 90% of monthly limit | Warning / Critical |
| Auth failures | Elevated API `401`/`503` rate or Clerk sign-in failure spike over 15 min | Critical |
| DB saturation | Connections > 80% of pool or disk > 80% | Warning |
| Backup failure | Scheduled backup/PITR error | Critical |
| Autosave conflicts | `REVISION_CONFLICT` > 2% of saves over 30 min | Warning (product) |
| Stale locks | > 3 stale-lock takeovers in 15 min | Warning |
| Streaming synthetic | Staging first chunk > 5 s or absent | Warning |

Every alert links to the relevant runbook below. Alerts route to the on-call channel; no alert includes message content.

### 7.4 Health endpoints

- `GET /api/health` — liveness; returns `200 { status: "ok" }` when the process is running. No auth, no DB, no secrets.
- `GET /api/health/ready` — readiness; runs `SELECT 1` with a short timeout; `200` when ready, `503` otherwise. No auth, no version/commit/secret details.
- Load balancer uses readiness for routing and liveness for restart decisions. Express returns `503` with the standard error envelope on DB unavailability and keeps readiness failing until the pool recovers.

## 8. Backups, retention, and disaster recovery

| Area | Policy |
|---|---|
| Database backups | Managed Postgres automated daily backups plus continuous WAL/PITR where available; minimum daily snapshots with 7-day retention for MVP, 30 days preferred |
| RPO / RTO targets | RPO ≤ 24 h with daily snapshots (≤ 5 min with PITR); RTO ≤ 4 h for a full restore |
| Restore verification | Before launch and monthly thereafter, restore the latest backup into a fresh staging database, run migrations (no-op), boot API, sign in, open a workspace, and confirm data |
| Backup protection | Encrypted at rest; access limited to DB admins; backups contain user content and mirrored profiles — treat as production data. Clerk holds sessions and OAuth tokens outside the DB |
| On-demand backup | Before destructive migrations or risky releases |
| Local/staging data | Disposable; not backed up; never seeded from production |
| Log retention | 14–30 days per hosting platform; no content; error tracking 30 days |
| AI usage events | 180 days suggested, then purge or aggregate; no content |
| Account/workspace deletion | Post-MVP deletion UI; for support requests delete the Clerk user and the local `user` row (cascade removes workspaces, diagrams, messages, proposals, usage) and note that backups expire by retention |

**Restore procedure**

1. Declare the incident and confirm the target recovery point.
2. Create a new database instance from the backup or PITR timestamp; do not overwrite the live database.
3. Point staging at the restored database, run `migrate` (verify no pending migrations), start API, verify `/api/health/ready`, sign in, inspect a workspace and its messages/proposals.
4. Record the recovered point and data loss window.
5. For production cutover: put the app in maintenance/stop writes, update `DATABASE_URL` to the restored instance, start API, run smoke checks, reopen traffic.
6. Post-incident: reconcile any content created after the recovery point if it can be recovered from logs/support; schedule a backup verification.

## 9. Runbooks

### 9.1 Clerk sign-in failing

**Symptoms:** `/login` or `/sign-up` shows a Clerk error or setup notice, redirect loop, `/dashboard` bounces to `/login`, or `/api/v1/me` returns `401`/`503`; auth alert firing.

1. Confirm `APP_ORIGIN` exactly matches the browser origin (scheme, host, port, no trailing slash) and is listed in Clerk allowed origins.
2. Verify `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are both set in root `.env` (API) and `apps/web/.env.local` (web), belong to the same Clerk application/instance (`pk_test_` with `sk_test_`), and restart both servers after changes. Never print key values.
3. In the Clerk Dashboard, confirm the sign-in method/provider is enabled and its credentials are valid; check the user is not blocked and has a verified email.
4. Confirm the proxy forwards `/api/*` to Express and does not proxy or block `/__clerk/*`; verify the browser can reach Clerk’s Frontend API and `img.clerk.com`.
5. Check `trust proxy` is `1` and the proxy sets `X-Forwarded-Proto: https`; confirm system clock is correct.
6. Call `GET /api/v1/me` in the browser session: `503 SERVICE_UNAVAILABLE` means API keys are missing; `401` means no valid Clerk session reached Express; `200` confirms API auth but points to a web routing/redirect issue.
7. Production: confirm live keys and the production Clerk instance are in use (dev keys are not valid on the production host). If a recent deploy, key, or domain change preceded the failure, roll back or restore the previous Clerk/origin configuration.

### 9.2 OpenAI outage or elevated provider errors

**Symptoms:** chat turns end in `AI_PROVIDER_ERROR`, timeouts, or an error-rate alert.

1. Check the OpenAI status page and the project dashboard for rate limits, quota exhaustion, or billing holds.
2. Check API logs for provider status codes only (401/403 key issue, 429 rate limit, 5xx upstream) and `ai_usage_events` error breakdown.
3. Confirm `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL`, and limits have not changed; confirm the model ID is still available to the project.
4. If 429/quota: lower `AI_DAILY_CHAT_LIMIT` temporarily or wait for reset; verify no loop is retrying (the step cap bounds per-turn calls).
5. If key issue: rotate the key per §9.5 and redeploy; verify with a single staging chat.
6. If upstream outage: no user data is lost; users see error rows and can retry. Post a status note if the outage is prolonged. Do not auto-apply anything from failed turns.
7. After recovery, confirm the generation lock is not stuck (§9.4), error rate returns to baseline, and test one create + one follow-up proposal.

### 9.3 Database unavailable or connection exhausted

**Symptoms:** readiness 503, API 503s, slow queries, connection-pool saturation.

1. Check managed Postgres status, maintenance events, storage, CPU, and connection count.
2. Check API instance count and pool size against Postgres `max_connections`; a rolling deploy can temporarily double connections.
3. Look for long-running queries or lock waits (`pg_stat_activity`); terminate only clearly stuck idle-in-transaction sessions after confirming.
4. If connections are exhausted, restart/scale API instances or reduce pool size (`DATABASE_POOL_MAX`, default 10) and redeploy.
5. If storage is full, expand storage; investigate unexpected growth (for example an abusive workspace creation loop, though limits should prevent it).
6. If primary failover occurs, readiness should recover automatically; verify writes by creating and deleting a disposable test workspace only in staging, or by checking logs in production.
7. If unrecoverable, follow the restore procedure (§8).

### 9.4 Stuck chat generation ("already generating" persists)

**Symptoms:** `CHAT_IN_PROGRESS` persists longer than ~2 minutes after a failed turn.

1. Inspect the workspace: `SELECT id, ai_generation_started_at FROM workspaces WHERE id = '<id>';`
2. Confirm no active API request for the workspace in logs; locks older than `AI_LOCK_STALE_MS` (120 s) are taken over automatically on the next request, so a fresh row indicates an active or recently active turn, or a clock issue.
3. If the timestamp is stale and takeover is not happening, check API clock skew and that the lock-clear code path runs in `finally`/finish/error/abort handlers.
4. As a last resort, after confirming no active generation, release it:
   ```sql
   UPDATE workspaces
   SET ai_generation_started_at = NULL
   WHERE id = '<id>' AND ai_generation_started_at < now() - interval '2 minutes';
   ```
5. Verify the user's last message and assistant status; if a partial assistant row exists, it should remain `cancelled`/`error`. The user can send a new message.

### 9.5 Secret rotation

| Secret | Steps | Effect |
|---|---|---|
| `CLERK_SECRET_KEY` | Rotate in Clerk Dashboard → update secret store, root `.env`, and `apps/web/.env.local` → rolling restart API and web → verify sign-in/logout | Requests using the old key fail until all instances restart. Revoke sessions in Clerk separately if auth is implicated. |
| Social provider OAuth secret | Update in Clerk Dashboard (provider console) → verify sign-in → revoke the old secret | New OAuth exchanges use the new secret; valid Clerk sessions are unaffected. |
| `OPENAI_API_KEY` | Create new key in the same OpenAI project → update env → redeploy → verify one chat and usage → revoke old key | Old key stops working after revocation; in-flight streams finish or fail cleanly. |
| `DATABASE_URL` / DB password | Create/rotate role password in Postgres (keep old valid during overlap if possible) → update secret → restart API and migration job config → verify → revoke old credential | Brief connection churn; API reconnects via pool. |
| Clerk instance / `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `APP_ORIGIN` | Change is a config+console migration, not a rotation: add new origin in Clerk, update keys/env, deploy, verify, then remove old origin | Host-only cookies do not carry; users sign in on the new host. |

Rules: never log or paste secret values in tickets/chat; update the secret store first, then deploy; verify with staging before production when possible; record rotation date (not value).

### 9.6 Backup restore

Follow §8. Notify stakeholders of the recovery point and expected data-loss window before cutover; never restore over the live primary without explicit approval.

### 9.7 Deploy rollback

1. Identify the last known-good image tags and config.
2. Redeploy those images (API first if schema-reading behavior changed, then web).
3. Confirm readiness and run smoke: login, dashboard, open workspace, chat one message (if AI config unchanged).
4. If the new release applied a destructive migration, do not assume code rollback is sufficient — inspect migration compatibility and prefer forward-fix; restore only as a last resort.
5. Record what was rolled back and why; add a regression test before redeploying.

### 9.8 Chat streaming appears buffered after a proxy/CDN change

**Symptoms:** chat text appears all at once at the end, or first-token latency alert fires while API logs show normal stream duration.

1. Verify response headers from the public origin: `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`.
2. Test incrementally through the public origin:
   ```bash
   curl -N -sS -X POST "https://app.example.com/api/v1/workspaces/<id>/chat" \
     -H "Origin: https://app.example.com" -H "Content-Type: application/json" \
     -H "Cookie: <session cookie>" -d '{"clientMessageId":"<uuid>","text":"hi"}'
   ```
   Compare with calling the API directly from inside the private network.
3. Check proxy/CDN settings: response buffering off, compression disabled for `/api/*`, read/response-header timeout ≥ 90 s, no Lambda/edge body buffering.
4. Confirm Express still sets streaming headers and no middleware buffers the response (compression middleware must skip the chat route).
5. Fix proxy config, reload proxy, and repeat the incremental test before closing the incident.

### 9.9 Autosave conflict spike

**Symptoms:** `REVISION_CONFLICT` rate above guardrail, or user reports.

1. Confirm the conflict modal is working (expected behavior on real concurrent edits); check whether the spike correlates with a deploy, API latency, or duplicate tabs.
2. Verify saves are not being retried with a new `clientMutationId` after a timeout (retries must reuse the same ID) and that the web client sends its last accepted revision.
3. Check for API retries/proxy duplication of PUT requests; idempotent replay must return the current revision, not a conflict.
4. If caused by slow saves, investigate DB latency and autosave debounce/max-wait behavior; roll back the offending deploy if needed.
5. No data is silently overwritten; affected users reload the latest revision and reapply their changes.

## 10. Cost controls

- OpenAI project monthly budget with alert thresholds at 70% and 90%; consider a hard limit set slightly above expected spend to cap catastrophic usage.
- Per-user burst limit (6/min) and daily quota (50/day) bound abuse; workspace creation limit (20/day) bounds DB growth.
- `AI_MAX_OUTPUT_TOKENS=6000`, step cap 4, last-12-message history, 4,000-character user messages, 30-node diagrams.
- Track tokens and estimated cost per request in `ai_usage_events` (no content); review weekly during the first month.
- Eval runs are capped and run nightly/pre-release, not per PR.
- Image/artifact storage growth is minimal (no file uploads in MVP).

## 11. Scaling and capacity notes

- **MVP shape:** one API instance, one web instance, managed Postgres, single proxy. Adequate for launch volumes; streams are request-scoped and survive a single instance.
- **In-memory limits:** burst rate limits are per API instance. With more than one instance, move burst limiting to a shared store (Redis) or accept per-instance limits and lower the values; daily quotas and workspace limits already use the database.
- **Sessions and locks** live in Postgres and work across instances. Generation locks are DB rows, so a stream can run on any instance.
- **Long streams:** ensure proxy and load-balancer idle timeouts exceed 60 s; streaming connections can be long-lived. A dedicated worker is only needed if provider latency and concurrent stream count exhaust API connection slots.
- **Database:** scale vertically first; add indexes from query patterns (Doc 04 §9); archive/retention jobs post-MVP. Read replicas are unnecessary for MVP.
- **Web:** static assets are immutable and cacheable; dashboard/workspace are dynamic and user-specific. Keep the editor bundle within budget (Doc 09 §9).
- **Post-MVP triggers:** see Doc 03 §12.

## 12. First-week operational checklist

- [ ] Watch dashboards daily: 5xx, readiness, AI provider failures, first-token latency, token spend, quota rejections.
- [ ] Spot-check server logs for any accidental content (prompts, chat text, diagram labels) and remove if found.
- [ ] Confirm backups ran and check one restore in staging.
- [ ] Review OpenAI usage against budget; adjust limits if needed.
- [ ] Triage any user-reported Clerk sign-in or autosave issues using the runbooks above.
