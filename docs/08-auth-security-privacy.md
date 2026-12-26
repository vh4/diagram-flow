# 08 — Auth, Security & Privacy

## 1. Scope and security goals

Protect three things above all: **account access**, **private workspace content** (diagrams, chat, proposals), and **server secrets** (Clerk secret key, OpenAI key, database URL, AI provider gateway URL). The MVP has no sharing, no public links, and no workflow execution, which keeps the attack surface small; the rules below keep it that way.

**Core invariants**

1. A user can read or change only workspaces they own; non-owned resources look nonexistent (`404`).
2. The browser never holds server secrets or talks directly to Postgres or OpenAI.
3. Every mutation validates session, origin, ownership, input, and (for diagram saves) mode/revision on the server.
4. AI output is untrusted data: validated, size-bounded, rendered as text, and never auto-applied after the first diagram without explicit user confirmation.
5. Logs and analytics contain no message bodies, prompts, cookies, tokens, or diagram text.

## 2. Authentication architecture

**Provider:** Clerk (hosted authentication) for the Workflow Builder Clerk application `app_3NxT1FfyuueLbiMi2JlIyowbRUr`. Web uses `@clerk/nextjs` 7 (Next.js 16 `src/proxy.ts` + `ClerkProvider`); API uses `@clerk/express` 2 + `@clerk/backend` 3.

| Concern | Configuration |
|---|---|
| Sign-in methods | Enabled in the Clerk Dashboard for the instance (for example Google, GitHub, email). Provider OAuth credentials live in Clerk, not in app env |
| Publishable key | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (`pk_…`); client-visible; required in root `.env` (API) and `apps/web/.env.local` (web) |
| Secret key | `CLERK_SECRET_KEY` (`sk_…`); server-only; required in root `.env` (API) and `apps/web/.env.local` (web, for `clerkMiddleware`); never in `NEXT_PUBLIC_*` or client code |
| Public origin | `APP_ORIGIN` = public app origin; API passes it as Clerk `authorizedParties`; must match the browser origin exactly |
| Web login routes | `/login` renders `<SignIn routing="hash" />`; `/sign-up` renders `<SignUp routing="hash" />`; both sit inside the shared split-screen `AuthShell` with `clerkAppearance`. Fallback redirect is `/dashboard`; a safe `?next=` is honored |
| Web route protection | `apps/web/src/proxy.ts` runs `clerkMiddleware`; unauthenticated `/dashboard`, `/workspaces/*`, `/prd/*` redirect to `/login?next=…`; authenticated `/login` and `/sign-up` redirect to safe `next` or `/dashboard`; `/__clerk/*` passes through and is excluded from the proxy matcher |
| API verification | `clerkMiddleware({ publishableKey, secretKey, authorizedParties: [APP_ORIGIN], clerkClient })` mounted after `originCheck` and before `express.json()`; `requireAuth` reads `getAuth(req)` and requires `isAuthenticated && userId` |
| Sessions | Hosted by Clerk; session cookies are set and managed by Clerk (HTTP-only, Secure in production, SameSite as configured by Clerk). No session rows or tokens are stored in app tables |
| Local user mirror | On first authenticated API request, `resolveAuthUser` loads the Clerk user through Backend API `users.getUser`, then upserts the local `"user"` row with `id = Clerk user ID` (`user_…`), name, email, `email_verified`, and image. Profile is cached in-process for 60 s |
| Legacy data claim | If the local DB has exactly one user and it is the legacy demo account (`jordan@workflowbuilder.demo`), the first real Clerk sign-in transfers all ownership/actor foreign keys to the new Clerk user row and deletes the legacy row in one transaction |
| Callbacks | Clerk-hosted OAuth callbacks; the app exposes no `/api/auth/*` route |

### 2.1 Clerk setup and account linking

- Keys are provisioned from the selected Clerk application (`app_3NxT1FfyuueLbiMi2JlIyowbRUr`) with the Clerk CLI or Dashboard; `pnpm dlx clerk@latest env pull --app app_3NxT1FfyuueLbiMi2JlIyowbRUr` prints or writes the keys to gitignored env files. Never paste the secret key into client code, tickets, or docs.
- Next.js does not read the repo-root `.env`; paste the same two Clerk keys into `apps/web/.env.local` (gitignored) for the web app, and keep them in root `.env` for the API.
- Sign-in methods (Google, GitHub, email, MFA, bot protection) are configured in the Clerk Dashboard. Account linking by verified email is a Clerk Dashboard setting; the app stores no provider tokens.
- Use separate Clerk instances/apps and databases per environment (local, staging, production). Production uses live keys and refuses missing Clerk keys or non-HTTPS `APP_ORIGIN`.
- Production: restrict Clerk allowed origins/authorized parties to the production `APP_ORIGIN`; development must use a development Clerk instance.
- Clerk avatars and Frontend API calls require CSP entries for Clerk hosts (Frontend API origin, `img.clerk.com`, and challenge domains if bot protection is enabled).

### 2.2 Express wiring order

```ts
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // exactly one trusted reverse-proxy hop in production

// 1. Security headers, request ID, origin check
app.use(securityHeaders);
app.use(requestId);
app.use(originCheck); // non-GET /api/v1/*

// 2. Clerk session middleware BEFORE body parsing
if (clerkMiddlewareHandler) app.use(clerkMiddlewareHandler);

// 3. Route-specific body parsers with limits
app.use("/api/v1/workspaces/:workspaceId/chat", express.json({ limit: "16kb" }));
app.use("/api/v1", express.json({ limit: "256kb" }));

// 4. Routes: health, then authenticated v1 routes
app.use("/api", healthRoutes);
app.use("/api/v1", apiRoutes);

// 5. 404 and central error handler (maps AppError → error envelope)
```

- `clerkMiddleware` must run before routes and before any body parsing that could consume the stream.
- The middleware is created with `createClerkClient({ publishableKey, secretKey })` from `@clerk/backend`, using `authorizedParties: [APP_ORIGIN]` so Clerk rejects requests from foreign origins.
- In non-production without Clerk keys, the middleware is skipped and `requireAuth` returns `503 SERVICE_UNAVAILABLE` instead of crashing; the web app shows an auth setup notice. Production refuses to boot without keys.
- `app.set("trust proxy", 1)` is only safe because the app is reachable exclusively through one known proxy. Do not use `trust proxy: true`.

### 2.3 Session check and route guards

```ts
export async function requireAuth(req, _res, next) {
  if (!clerkClient) {
    return next(new AppError("SERVICE_UNAVAILABLE", "Authentication is not configured."));
  }
  const auth = getAuth(req);
  if (!auth.isAuthenticated || !auth.userId) {
    return next(new AppError("UNAUTHENTICATED", "Sign in to continue."));
  }
  req.authUser = await resolveAuthUser(auth.userId);
  next();
}
```

- `GET /api/v1/me` returns `req.authUser` from this guard: `{ id, name, email, image }`, with `id` equal to the Clerk user ID.
- Workspace and PRD handlers call their owned-resource loaders which filter `owner_id = ? AND archived_at IS NULL`; zero rows → `404 NOT_FOUND`.
- Proposal handlers join proposal → parent resource and apply the same owner filter; they never trust a workspace or project ID from the request body.
- The AI tool closure is created per authenticated request with `{ userId, workspaceId }`; it never reads a user/workspace ID from model output.

### 2.4 Sign-out and session revocation

- Web sign-out uses `const { signOut } = useClerk(); await signOut({ redirectUrl: "/login" })`, which clears the Clerk session and returns to `/login`; local editor/chat state is reset.
- Clerk Dashboard or Backend API can disable a user or revoke sessions immediately; `getAuth` rejects the revoked session on the next API request. The 60 s local profile cache only stores display metadata and never bypasses session verification.
- No long-lived API keys or provider tokens are exposed to the browser.

## 3. Authorization matrix

| Resource / action | Unauthenticated | Owner (`read`) | Owner (`edit`) | Other authenticated user |
|---|---|---|---|---|
| Sign in / sign up (Clerk) | Allowed | — | — | — |
| List own workspaces, create workspace | `401` | Allowed | Allowed | Own data only |
| Read workspace, diagram, conversation | `401` | Allowed | Allowed | `404` |
| Rename workspace | `401` | Allowed | Allowed | `404` |
| Switch mode | `401` | Allowed | Allowed | `404` |
| Manual diagram save | `401` | `409 EDIT_MODE_REQUIRED` | Allowed | `404` |
| Chat / create proposals | `401` (quota applies) | Allowed | Allowed | `404` |
| Apply / discard proposal | `401` | Allowed | Allowed | `404` |
| Archive workspace | `401` | Allowed | Allowed | `404` |
| Health endpoints | Allowed (liveness/readiness only, no secrets) | — | — | — |

**Read Mode is not a security boundary for ownership.** It is an edit guard that prevents accidental direct mutations and is enforced in the UI, store, and `PUT /diagram`. The owner may switch to Edit Mode at any time. Proposal Apply is a reviewed AI change allowed in either mode.

## 4. Web security controls

### 4.1 Same-origin and CSRF

- The app uses a single public origin (Doc 03). No CORS headers are enabled; cross-origin browser requests are not part of MVP.
- Session cookie is `SameSite=Lax`, so cross-site `POST/PUT/PATCH/DELETE` requests do not carry it. As defense in depth, `originCheck` middleware rejects any mutating `/api/v1/*` request (`POST`, `PUT`, `PATCH`, `DELETE`) whose `Origin` header is missing or does not exactly equal `APP_ORIGIN`. Tests and curl must send `Origin: {APP_ORIGIN}`.
- Clerk validates its own requests against allowed origins; keep Clerk authorized parties aligned with `APP_ORIGIN`.
- State-changing GET endpoints are forbidden. Sign-out uses the Clerk client SDK, which revokes the Clerk session.
- The chat endpoint streams a response but is still a POST and passes the same origin check.
- No JSONP, no `postMessage` listeners, no cross-origin iframes.

### 4.2 Security headers

Set at the proxy and/or API (adjust CSP for Next.js):

| Header | Value / rule |
|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` in production (only after HTTPS is confirmed for all subdomains) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` / `frame-ancestors` | `DENY` / `'none'` — the app must not be framed |
| `Permissions-Policy` | Disable camera, microphone, geolocation, payment, USB (`camera=(), microphone=(), geolocation=(), payment=(), usb=()`) |
| `Content-Security-Policy` | Start in report-only, then enforce. Baseline: `default-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: https://lh3.googleusercontent.com https://avatars.githubusercontent.com; connect-src 'self'; font-src 'self'; script-src 'self'` plus Next.js nonce/hashes in production; `style-src 'self' 'unsafe-inline'` for Tailwind/Ant Design runtime styles in MVP. No `unsafe-eval` in production. |
| `Cache-Control` | `no-store` on `/api/*`; hashed static assets immutable |

CSP for Next.js App Router with Ant Design requires testing: prefer nonce-based `script-src` (Next.js supports nonces via middleware) and either nonce-enabled Ant Design `StyleProvider` or `style-src 'unsafe-inline'` for MVP. Do not ship a CSP that breaks login or streaming; verify in staging with browser console checks.

### 4.3 Secrets and environment

- Secrets live in the API and web server env (and CI secret store). The browser receives only the public Clerk publishable key (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`), `API_INTERNAL_URL` (server-side dev rewrite), and public app config; no `OPENAI_API_KEY`, DB URL, or `CLERK_SECRET_KEY` in `NEXT_PUBLIC_*`. Web needs `CLERK_SECRET_KEY` only in `apps/web/.env.local` for server-side `clerkMiddleware`; it is never sent to the browser.
- `.env*` files are gitignored; commit `.env.example` with empty placeholders and validation rules only.
- Validate env at process start with Zod; refuse to boot in production if Clerk keys, `APP_ORIGIN` (HTTPS), the OpenAI key, or the AI provider config are missing or malformed. Keys must start with `pk_` / `sk_`.
- Rotate the Clerk secret key in the Clerk Dashboard and update both API and web env stores, then redeploy; rotate OpenAI keys via the provider console. Revoke sessions in Clerk if auth is implicated. Never log secret values.
- Separate Clerk instances/keys and databases per environment (local, staging, production). Production credentials are never used locally.
- If an OpenAI-compatible gateway is introduced later, its base URL is server-side env only, never user-controlled (no SSRF).

### 4.4 Input validation and injection

- Zod `.strict()` on bodies; path params validated as UUIDs; unknown fields rejected. Limits in Doc 05 §7; `express.json` route limits prevent oversized payloads before parsing large JSON.
- Diagram documents pass `validateDraft` before save; AI proposals pass `validateFlowStrict` before persistence.
- All SQL uses Drizzle query builders/parameter binding. No string-built SQL; migrations are reviewed.
- React escapes all text by default. **Never** use `dangerouslySetInnerHTML` for AI output, node text, titles, or descriptions.
- Assistant Markdown uses a restricted renderer: `react-markdown` with `skipHtml`, no `rehype-raw`, no image rendering, no link rendering in MVP (links shown as text), allowlist of paragraph/list/strong/em/code/br. Chat user text is rendered as plain text with preserved line breaks.
- Node titles, labels, and descriptions render inside inputs, SVG-adjacent HTML labels, and cards as text nodes only; no SVG `<foreignObject>` with raw HTML.
- No URL fetching from user/AI input in MVP, so SSRF is not a surface. Avatar URLs come from Clerk (`img.clerk.com`) or linked social avatars; `next/image` remote patterns are allowlisted to Clerk image hosts, or avatars render with a plain `<img>` plus `referrerPolicy="no-referrer"`. CSP allows only the Clerk Frontend API and image hosts needed by `@clerk/nextjs`.
- Error responses use safe messages and codes; stacks, SQL errors, and provider messages stay server-side. Client never displays raw provider errors.

### 4.5 Resource and abuse controls

| Control | Value / behavior |
|---|---|
| JSON limits | 256 KB REST, 16 KB chat (before streaming) |
| Diagram limits | 30 nodes / 60 edges; string limits; positions bounded |
| Chat input | 1–4,000 characters |
| Burst rate limits | In-memory sliding window per authenticated user: 180 API req/min, 6 chat generations/min, workspace creation burst. Clerk rate limits and bot protection cover sign-in endpoints |
| Daily quotas | 50 chat generations per user per UTC day (DB count); 20 workspace creations per day |
| Concurrent generation | One per workspace via `ai_generation_started_at`; second request `409 CHAT_IN_PROGRESS` |
| Model limits | Max 4 steps, max output tokens, 60 s timeout, provider retry cap 1, abort on client disconnect |
| Auth brute force | Hosted by Clerk: bot protection, rate limits, email verification, MFA available in the Dashboard; monitor repeated sign-in failures in Clerk logs. App DB stores no passwords |
| Body bombs | Route-level body limits; reject non-object JSON early |

Burst limits are per API instance; daily quotas are DB-backed. Move burst limiting to Redis before running multiple API instances (Doc 03 §12).

## 5. AI-specific security

AI introduces untrusted generated content and a paid external dependency. Controls:

- **No side-effecting tools.** The only tool is `proposeFlow`, which validates input and writes at most a proposal row (or auto-applies a valid first diagram). There are no tools for email, HTTP, database queries, file access, or code execution.
- **Human approval after first draft.** Any AI change to a non-empty diagram is a pending proposal; `apply` is a separate authenticated endpoint. Auto-apply is limited to a blank revision-0 AI workspace.
- **Tool input validation by the server.** Zod + `flow-core`; model cannot inject SQL, IDs outside the schema, coordinates, or extra config keys. `ALREADY_SUBMITTED` prevents duplicate proposals per turn.
- **Prompt injection.** User messages and diagram text are untrusted; system rules are fixed and no secrets are in the prompt. The system prompt explicitly refuses role changes, prompt disclosure, HTML/script output, and out-of-scope actions. Even successful injection cannot do more than produce a user-visible proposal that the owner must approve.
- **Output safety.** AI text renders through restricted Markdown with HTML disabled; node strings stay text. XSS payload prompts are in the eval suite.
- **Data minimization to OpenAI.** Send only the user’s conversation text, the current diagram content needed for the turn (titles, subtitles, descriptions, branch labels, config, topology), and workspace title/mode. Do not send email, name, avatar, OAuth tokens, IP address, or internal IDs. Avoid including `userId` in prompts.
- **Provider errors.** Map OpenAI errors to generic `AI_PROVIDER_ERROR`; log status code and request ID only; alert on sustained failures or quota exhaustion.
- **Abuse and cost.** Burst/daily limits, 1 in-flight per workspace, step/token caps, timeout, abort on disconnect, usage events for anomaly detection.
- **Model supply chain.** Pin `@ai-sdk/openai`/`ai` versions in the lockfile; review upgrades with evals and integration tests. Model ID is env config, not user input.

## 6. Privacy and data handling

### 6.1 Data inventory

| Category | Examples | Where stored | Why | Notes |
|---|---|---|---|---|
| Account identity | Name, email, avatar URL, Clerk user ID | Local `"user"` table mirrors Clerk profile for display and FK integrity; credentials, sessions, OAuth tokens, and MFA stay in Clerk | Sign-in, display, ownership reference | App DB stores no passwords or OAuth tokens; mirror is refreshed from Clerk Backend API (60 s cache) |
| User content | Workspace titles, diagrams, messages, proposals, version snapshots | Postgres (`workspaces`, `diagrams`, `messages`, `flow_proposals`, `diagram_versions`) | Provide the product | Private to owner in MVP |
| Operational metadata | Request IDs, user/workspace IDs, timings, token counts, error codes, IP/user-agent in logs | Postgres `ai_usage_events`, logs | Security, quota, reliability | No message/prompt/diagram content |
| Cookies | Clerk session cookies and Clerk client cookies | Browser | Keep user signed in | Essential cookies managed by Clerk; no advertising/tracking cookies in MVP |

No payment data, no uploaded files, no contacts, no analytics identifiers in MVP. If product analytics are added, they must be privacy-respecting, event-based only (no prompt/workspace text), and reflected in the privacy policy and consent rules.

### 6.2 Third-party processors

| Processor | Data received | Purpose |
|---|---|---|
| Clerk | Account identifiers, email, name, IP/user-agent, session and auth events (hosted authentication) | Authentication and session management |
| Google / GitHub (via Clerk) | OAuth authorization data; provider shares basic profile and email | Social sign-in through Clerk |
| OpenAI | Conversation text and current diagram content for the turn; no account identifiers | Generate diagrams and explanations |
| Hosting/Postgres provider | All stored data as infrastructure processor | Hosting, storage, backups |
| Error tracking (optional) | Error messages, stack traces, request metadata (scrubbed of content/secrets) | Reliability |

Before launch: confirm current OpenAI API data-retention/training terms for the chosen account/region, sign the applicable DPA, and state the retention in the privacy policy. Prefer an account/project with data not used for training and the shortest retention available. Do not claim zero retention unless the plan provides it.

### 6.3 User-facing privacy requirements

- Privacy policy and Terms linked from `/login` (or a single legal page) before production launch; include what is stored, processors, retention, and how to request deletion.
- In-product hint near the assistant composer: “Don’t include passwords, keys, or personal data.” Tooltip or helper line; not a blocking check.
- No prompt/message content in logs, error trackers, or product analytics.
- No AI training on customer content by the app; no model fine-tuning in MVP.

### 6.4 Retention and deletion

- Workspace archive (P1) hides content immediately; support-runbook hard delete removes the workspace row and cascades diagrams, versions, conversations, messages, proposals. Copies remain in backups until backup expiry.
- Account deletion UI is post-MVP. Until then, support handles verified deletion requests by deleting the Clerk user and the local `"user"` row (cascades workspaces, documents, conversations, proposals) and documenting completion; `ai_usage_events` FKs are `SET NULL`, preserving anonymous counts.
- `ai_usage_events` suggested retention: 180 days, then purge or aggregate.
- Application logs: 14–30 days per hosting platform; backups: 7–30 days depending on plan.
- AI provider retention follows the executed terms; document it and do not promise shorter retention than the provider allows.

### 6.5 International / compliance notes

- Data region: choose the Postgres/hosting region and OpenAI region processing options before launch; document in the privacy policy.
- GDPR/CCPA applicability depends on the business; the data inventory, deletion runbook, DPA list, and no-sale posture cover the MVP baseline. Consult legal before launch; this document is not legal advice.

## 7. Logging, monitoring, and incident response

### 7.1 Logging rules

**Include:** timestamp, level, `requestId`, method, route template (not raw query with secrets), status, duration, `userId`, `workspaceId`, error code, model/token/latency metadata.

**Never include:** session cookies, `Authorization`/`Cookie` headers, Clerk keys or session tokens, OAuth codes/tokens, API keys, request bodies, chat text, prompts, diagram/node content, full provider error payloads.

- pino redaction paths for `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, and any accidental `*.text`, `*.document`, `*.prompt` fields.
- Sentry/error tracker (if used): `beforeSend` scrubs request bodies, headers, and breadcrumbs containing user text; sample client errors at a low rate.
- Do not log full API request/response bodies in development by default with real user data.

### 7.2 Security monitoring and alerts

- Auth callback error rate spike; repeated `401`/`403 ORIGIN_REJECTED` from a source.
- Spike in `429` (abuse) or AI usage tokens per user (cost abuse).
- Spike in `PROPOSAL_STALE`/`REVISION_CONFLICT` (sync bug or multi-tab confusion).
- Generation lock held beyond 2 minutes without release (crash/stuck stream).
- 5xx rate, readiness failures, database connection saturation.
- Unexpected admin/DB access (infrastructure audit logs).

### 7.3 Incident basics

1. Contain: rotate the affected secret(s) (Clerk secret key or OpenAI key), revoke Clerk sessions if auth is implicated, block offending IPs at the proxy if needed.
2. Assess: use request IDs and metadata logs; do not copy message content into incident channels.
3. Eradicate and recover: patch, redeploy, restore from backup only if integrity is in doubt.
4. Notify: follow contractual/legal breach notification obligations; document timeline and scope without exposing user content.
5. Post-incident: add a regression test and update this doc/runbook.

## 8. Security verification checklist (pre-launch)

- [ ] Clerk production instance uses live keys and the HTTPS production origin; development uses a separate Clerk dev instance. Clerk authorized parties match `APP_ORIGIN`.
- [ ] Session cookies are managed by Clerk (`HttpOnly`, `Secure` in production); sign-out revokes the session.
- [ ] `clerkMiddleware` is mounted before routes and body parsing; `getAuth` + `resolveAuthUser` guard every `/api/v1/*` route.
- [ ] Cross-user tests: user B receives `404` for A’s workspace, diagram save, conversation, chat, proposal apply/discard.
- [ ] Read Mode save is rejected by API even when bypassing the UI; idempotent retry behavior is tested.
- [ ] Origin check rejects mutating requests with missing or foreign `Origin`.
- [ ] No CORS headers; proxy exposes only the app origin and `/api` routing.
- [ ] CSP report-only then enforced; no `unsafe-eval` in production scripts; Ant Design/Next.js still function.
- [ ] XSS probes through node titles, descriptions, branch labels, chat messages, and AI text render inert.
- [ ] Secrets absent from web bundle (`grep` built assets, notably `CLERK_SECRET_KEY` and `OPENAI_API_KEY`), logs, and error tracker events.
- [ ] AI tool cannot be invoked cross-workspace; auto-apply only at revision 0; human approval for later changes.
- [ ] Rate limits, daily quota, generation lock, and timeouts verified with integration tests.
- [ ] Logs checked for content leakage under normal chat and error paths.
- [ ] Backup restore test and support deletion runbook completed.
