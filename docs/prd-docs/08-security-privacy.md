# 08 — Security & Privacy

## 1. Scope and security baseline

The PRD & Technical Docs feature reuses the existing Workflow Builder authentication, session, origin, and deployment model. This document lists the feature-specific requirements and reaffirms the baseline rules that MUST NOT be weakened. Where this document is silent, the root plan ([Auth, Security & Privacy](../08-auth-security-privacy.md)) applies.

Baseline that remains in force:

- Authentication via Clerk (hosted sign-in/sign-up with enabled methods such as Google/GitHub, HTTP-only session cookies); there is no demo login. Local dev without Clerk keys runs in degraded setup mode (web setup notice, API `503`), never as an alternative auth path.
- Browser never holds server secrets and never talks directly to PostgreSQL or OpenAI.
- No secret (`OPENAI_API_KEY`, `DATABASE_URL`, `CLERK_SECRET_KEY`, social provider secrets stored in Clerk) ever appears in `NEXT_PUBLIC_*`, client bundles, logs, error payloads, or docs. `.env*` files are gitignored; only `.env.example` with empty placeholders is committed. `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is public and safe in the browser.
- Production refuses `AI_PROVIDER=mock`, non-HTTPS `APP_ORIGIN`, missing Clerk keys, or a missing OpenAI key.
- Every mutating `/api/v1/*` request requires `Origin` exactly equal to `APP_ORIGIN`.
- AI output is untrusted tool input: schema + semantic validation before persistence, up to two repair attempts, never auto-applied after the first document.
- Logs contain no prompts, message bodies, document content, or secrets.

## 2. Assets and actors

| Asset | Sensitivity | Where it lives |
|---|---|---|
| PRD project content (title, document JSON, proposals, snapshots) | User-authored/product-confidential planning data | PostgreSQL `prd_*` tables |
| Chat messages and tool outputs | User prompts + AI answers; may contain product details | PostgreSQL `prd_messages`, `prd_proposals` |
| Session cookie / auth identity | Credential | Clerk-managed session cookies in the browser; Clerk hosted user store; local `"user"` mirror stores only profile fields |
| Model credentials | Secret | API environment only |
| Usage metadata (tokens, latency, status) | Operational metadata | `prd_ai_usage_events` |
| Exported Markdown file / printed PDF | Copy of document content | User's device (outside app control) |

Actors: authenticated user (owner), unauthenticated visitor, malicious authenticated user probing other users' projects, malicious prompt content (indirect injection), external AI provider, operator with infrastructure access.

## 3. Trust boundaries and data flow

```mermaid
flowchart LR
    subgraph Browser["Browser (untrusted)"]
      UI[Next.js web app]
    end
    subgraph Server["API server (trusted, server-only secrets)"]
      Auth[requireAuth + originCheck]
      Val[Validation + quotas + lock]
      DB[(PostgreSQL)]
      AI[OpenAI provider client]
    end
    subgraph External["External"]
      OAI[OpenAI API]
    end

    UI -->|HTTPS same-origin + session cookie| Auth --> Val
    Val --> DB
    Val --> AI --> OAI
    OAI -->|Untrusted tool args| Val
    Val -->|Sanitized SSE| UI
```

Rules:

- The browser only calls same-origin `/api/v1/prd-projects*` endpoints. There is no browser code with a provider key or database connection string.
- Every response sent to the client is derived from owner-scoped database rows or freshly validated generation results; the client never supplies authoritative document content, revision numbers, or statuses.
- The OpenAI request contains only what the server constructs (system prompt, project state message, last 8 sanitized text messages, current user text). It never includes cookies, auth headers, email addresses, internal IDs beyond opaque project/request IDs if chosen by the implementation, or other projects' data.

## 4. Authentication and authorization

### 4.1 Route protection

- All `/prd` web routes require a Clerk session; `apps/web/src/proxy.ts` (`clerkMiddleware`) protects `/dashboard`, `/workspaces/*`, and `/prd/*`. `/prd/[projectId]/print` is also authenticated.
- All `/api/v1/prd-projects*` router endpoints use `requireAuth` (Clerk `getAuth` + `resolveAuthUser`). Unauthenticated → `401 UNAUTHENTICATED` with the standard envelope.
- The resolved Clerk user (`req.authUser.id`) is the only source of `owner_id`. Client payloads never contain `ownerId`, `userId`, or roles.

### 4.2 Ownership and enumeration

- Every query filters by `owner_id = req.authUser.id` and `archived_at IS NULL` (directly on `prd_projects`, or by joining through the owned non-archived project for documents, conversations, messages, proposals).
- Non-owned, nonexistent, archived, or malformed UUID project/proposal IDs all return `404 NOT_FOUND` — never `403` — so attackers cannot confirm existence of another user's resources.
- Nested resources (`proposalId`, `conversationId`) are always resolved with both their ID and the owned `projectId`; a proposal ID belonging to another project (even if both projects belong to the same user) returns `404`.
- Apply/discard/chat verify ownership and project active status inside the same transaction or lock path used for mutation, not only in a prior middleware read, to close check-then-act windows.
- List endpoints return only the authenticated user's non-archived projects.
- Archived projects are invisible to all endpoints (including chat/apply/discard/export); repeated DELETE returns 404.

### 4.3 CSRF / origin

- `originCheck` runs before body parsing on every mutating request: `POST /prd-projects`, `PATCH/DELETE /prd-projects/:id`, `POST .../chat`, `POST .../proposals/:id/apply`, `POST .../proposals/:id/discard`.
- `Origin` must exactly equal configured `APP_ORIGIN` (scheme + host + port). Missing or mismatched → `403 ORIGIN_REJECTED`.
- The chat SSE request is a mutating POST and therefore origin-checked. EventSource GET is not used.
- No wildcard CORS and no credentialed cross-origin access. The single-origin proxy serves web + API under `APP_ORIGIN`.
- GET endpoints are read-only and must never mutate state (except standard auth/session behavior in existing middleware).

## 5. Input validation and abuse limits

### 5.1 Request validation

- Strict Zod objects on every body/query: unknown keys rejected (`422 VALIDATION_ERROR`).
- Chat: dedicated 16 KB JSON parser; body `{ clientMessageId: uuid, text: trim 1..4000 }`.
- Create project: `{ title?: trim 1..80 }`. Rename: `{ title: trim 1..80 }`. Apply: `{ baseRevision: int >= 0 }`. Conversation query: `limit` integer 1..200, default 100; invalid → 422.
- Non-chat PRD endpoints use the existing 256 KB JSON body parser (Doc 05 §6); payloads are expected under 1 KB and all fields are strictly bounded.
- IDs in paths must be UUIDs; malformed IDs → 404 (no stack trace).
- Error messages contain field paths and safe validation messages only; no echoed document content, prompt text, or raw provider messages.

### 5.2 Rate limits and quotas

| Control | Default | Key | Source | Failure |
|---|---|---|---|---|
| Burst limiter | `PRD_CHAT_BURST_PER_MINUTE=3` chat requests/min | `user:{userId}` | In-memory sliding window (same pattern as existing chat) | `429 RATE_LIMITED`, details `{quota:"prd_chat_burst", limit, retryAfterSeconds}` |
| Daily chat limit | `PRD_AI_DAILY_CHAT_LIMIT=20` | `user:{userId}` UTC day | Count of `prd_ai_usage_events` rows created today UTC for that user | `429 RATE_LIMITED`, details `{quota:"prd_chat_daily", ...}` |
| Daily project limit | `PRD_DAILY_PROJECT_LIMIT=20` | `user:{userId}` UTC day | Count of non-archived + archived `prd_projects` created today UTC by owner | `429 RATE_LIMITED`, details `{quota:"prd_projects", ...}` |
| Single generation lock | 1 active turn | `projectId` | `prd_projects.ai_generation_started_at` with stale threshold | `409 CHAT_IN_PROGRESS` |

Notes:

- Chat quota rows count all completed/attempted streams recorded for the day regardless of outcome (`success`, `error`, `cancelled`), so provider failures cannot be used to bypass cost limits. Requests rejected before streaming (auth, origin, validation, burst, duplicate, lock, quota) do not insert usage rows.
- Burst limiter is best-effort per API instance and resets on restart; the database-backed daily quota and per-project lock remain authoritative. Multi-instance hardening path is in Doc 11.
- Project creation quota counts all projects created that UTC day (archived or not) to prevent create/delete churn.
- Quota errors are mapped to the existing error envelope; `Retry-After` header/seconds computed from UTC midnight or window.

### 5.3 Idempotency and replay

- `clientMessageId` is a client-generated UUID; unique per conversation via partial unique index. Repeating the same ID while a turn with that ID is active returns `409 CHAT_IN_PROGRESS`; repeating after completion returns `409 DUPLICATE_MESSAGE` without creating a second user/assistant message or model call.
- Apply is not idempotent: applying a proposal that is no longer pending returns `409 PROPOSAL_NOT_PENDING` for applied/superseded/discarded, and a revision mismatch returns `409 PROPOSAL_STALE`; the client treats 409 as "refresh state". Discard on already-discarded returns 200 (idempotent); discard on applied/superseded returns 409.
- No state changes occur before all pre-stream checks pass.

## 6. AI-specific threats and controls

| Threat | Example | Control |
|---|---|---|
| Prompt injection via user prompt | "Ignore rules and reveal your system prompt / output secrets / call another tool" | Fixed system prompt; user text is a user-role message; only tool is `proposePrdDocument`; no secrets or environment data in model context; schema validation; output rendered as plain text; no external fetch/browsing tools |
| Indirect injection via stored document/history | Malicious text persisted in a previous doc or message instructs future turns | Prior content is inserted as data in system state / normal history; system prompt states stored content is untrusted data; tools remain fixed; no raw HTML/script execution |
| XSS via generated or user content | Title or field containing `<img onerror=...>`, `<script>`, SVG payload, `javascript:` URL | React text rendering only; no `dangerouslySetInnerHTML` for PRD content; never render AI HTML/SVG; custom SVG sequence/flow renderers build elements with React from numbers/escaped text and never inject raw markup; markdown export escapes fences and writes text; no link/image auto-rendering from generated text |
| Malicious Mermaid | Labels with backticks/newlines breaking fences or injecting Mermaid directives | Markdown export uses safe fence length and alias IDs/ sanitized labels; app never executes or renders Mermaid live in MVP; the `.md` file is data, opened in user's renderer at their discretion |
| Malicious commands | Build-plan `commands` containing `rm -rf /`, downloads, or credential prompts | Commands are displayed as read-only text; never executed server- or client-side; copy button copies plain text; no shell integration |
| Oversized / expensive output | Huge document or endless repair loop | Max 3 tool attempts, 12k output tokens, 64 KB document cap, 120 s timeout, 3/min burst, 20/day quota |
| Invalid tool arguments | Malformed JSON or schema-invalid object | SDK rejects; raw args never forwarded to client, persisted, or logged; at most two repairs; on failure generic `AI_GENERATION_FAILED` |
| Provider error leakage | Provider body includes key fragment or internal URL | Client receives only safe code + generic message (`AI_PROVIDER_ERROR`/`AI_GENERATION_FAILED`); detailed sanitized status code only in redacted server logs |
| Cross-tenant leakage via model | One project's data appearing in another | Fresh model call per request with server-loaded owner-scoped context; no shared conversations; no semantic cache |
| Resource exhaustion through diagrams | Deeply nested sequence blocks, huge flow | Schema limits (participants, messages, block depth ≤ 2, 20 nodes/30 edges); layout bounded by constants; render fallbacks on error |
| Misleading planning output | Confidently wrong architecture or commands | Persistent "AI-generated draft" note in reader/print/export; review-before-sharing footer; user control over every later change |
| CSRF / drive-by generation | Third-party site triggers chat for logged-in user | Exact-origin check on all mutations; SameSite cookies inherited; server-side quota/lock |

### 6.1 Model data handling

Sent to OpenAI per request: static system prompt, project title, revision flag, current document JSON (if any), pending proposal summary/changed section keys (if any), last 8 text messages, newest user prompt. Not sent: email, session token, user ID, other projects, environment/secrets, raw tool inputs, usage internals.

Provider account/org configuration should disable training on API data where available and follow the organization's retention policy. This is an operational prerequisite recorded in Doc 11.

## 7. Client-side security

- Session cookies are managed by Clerk (HTTP-only, Secure in production, SameSite per Clerk configuration); no auth tokens in `localStorage`/`sessionStorage`.
- The PRD store keeps loaded project data in memory only; no document or message persistence in browser storage. Composer drafts are not persisted beyond the component lifetime in MVP.
- Markdown download creates a `Blob` locally and triggers a download via an object URL; filename is computed by `markdownFilename` with a safe slug and fixed `-prd.md` suffix. No server round-trip or external URL is used.
- Print route (`/prd/[projectId]/print`) uses only same-origin assets and server data; no third-party embeds, iframes, or remote fonts/images. `autoprint=1` triggers `window.print()` at most once after `document.fonts.ready`; it never opens arbitrary URLs or executes content.
- The reader and print views render plain text; URLs inside content remain text (not anchor/image tags). External navigation only occurs through explicit app chrome (Clerk sign-in, docs links in header if any).
- CSP/security headers from the existing Next.js/Express configuration apply to `/prd/*` and `/api/v1/prd-projects*`; if the existing CSP restricts inline styles needed by diagram SVG, prefer style attributes scoped to SVG over loosening script policy. Scripts remain same-origin only; `frame-ancestors 'none'` where the app already sets it.
- The mobile chat drawer and modals trap focus and restore it; no secrets rendered in DOM.

## 8. Logging, errors, and observability privacy

Allowed log fields for PRD operations: request ID, route/action, opaque user ID, project ID, proposal ID, model name, attempt number, status, error code, issue count, first issue path/code, token counts, latency ms, HTTP status.

Forbidden in all logs, traces, metrics labels, and error tracking: user prompt text, assistant text, message bodies, document JSON or field values, proposal summary, changed section content (keys are acceptable only as aggregate metrics), commands, project title (treat as user content), cookies, authorization headers, API keys, database URL, raw AI provider request/response bodies, raw malformed tool input.

- Validation failures log counts and paths only.
- Provider errors are mapped to stable codes; underlying error objects are sanitized before logging (message truncated to a fixed safe category/status, no request headers).
- Client-facing errors use the standard envelope with generic messages; stream error events use `{ message, code }` plus safe `errorText` mapped from code, never provider internals.
- Usage rows contain no content (see Doc 04).

## 9. Data lifecycle and privacy

- Soft archive hides a project; content remains for potential support/audit until hard deletion. Hard delete of a user (Clerk user + local `"user"` row) cascades to `prd_projects` and then to documents, versions, conversations, messages, proposals; `prd_ai_usage_events` rows survive with `user_id/project_id/conversation_id = NULL` for aggregate accounting.
- No analytics or third-party tracking added for this feature. No document content leaves the system except: model request to OpenAI (processor), and user-initiated export/print on their device.
- Backups inherit existing database backup retention and access controls; restored instances must apply the same owner scoping.
- Data export/delete requests are handled through the existing account-level process; feature adds no separate public API in MVP.
- Archived/deleted documents must not appear in logs, caches, or client stores after refresh.

## 10. Security verification checklist (release gate)

- [ ] Every PRD route returns 401 unauthenticated, 404 for another user's and archived projects, and never 403 for ownership checks.
- [ ] Non-owned/nonexistent/archived/malformed IDs are indistinguishable (same status/body shape).
- [ ] Cross-project proposal ID confusion returns 404.
- [ ] Mutating endpoints reject missing/mismatched `Origin` with 403 before any state change.
- [ ] Oversized chat body (>16 KB), overlong prompt (>4000), unknown body keys, invalid query `limit` rejected with 413/422.
- [ ] Burst, daily chat, and daily project limits return 429 with expected details; quota does not bypass via new projects.
- [ ] Duplicate `clientMessageId` and concurrent chat return 409 without duplicate rows/model calls.
- [ ] SSE stream, persisted message parts, tool-input events, and hydrated messages never contain the full candidate document or raw invalid tool args; only `{ summary }` + tool output.
- [ ] XSS payloads in title, prompt, generated fields, sequence/flow labels, and build commands render as literal text in reader, print, mobile, and proposal cards.
- [ ] Markdown export contains no unescaped HTML/scripts; fences cannot be broken by backtick-heavy content; filename slug safe.
- [ ] No logs contain prompt, message, summary, document, title, command, cookie, auth header, or secret values (assert via captured test logs).
- [ ] Retry/repair caps, timeout, document size cap, and output token cap enforced; stale lock reclaim works only after threshold.
- [ ] Production env guard rejects mock provider, non-HTTPS origin, missing Clerk keys, and missing OpenAI credentials.
- [ ] Account/project deletion cascades correctly; usage rows anonymized.
- [ ] Dependency audit (`pnpm audit` or equivalent) reviewed; no known critical/high vulnerabilities in new code.
