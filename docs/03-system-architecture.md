# 03 — System Architecture

## 1. Goals and constraints

- Deliver the MVP quickly with a stack the team knows: Next.js, Express, Drizzle + PostgreSQL, Clerk, Vercel AI SDK, React Flow.
- Keep the domain model in one shared TypeScript package so the editor, AI validation, and persistence agree.
- Make auth and streaming simple: one public origin, hosted Clerk authentication, no cross-origin credentialed API requests, no WebSocket infrastructure.
- Keep the number of stateful dependencies at one (PostgreSQL). Avoid Redis, queues, or object storage until a measured need appears.
- Enforce safety boundaries on the server: Read Mode, ownership, proposal application, revision concurrency.

## 2. Architecture principles

1. **Next.js renders the product; Express owns the API.** No business rules in Next.js route handlers or Server Actions.
2. **One public origin.** The browser talks to the app origin for the UI and `/api/*`; the API reaches Express through a proxy/rewrite, so cookies stay host-only and same-origin in every environment. Clerk’s browser SDK talks to Clerk’s Frontend API for hosted sign-in.
3. **Shared contracts over ad hoc types.** Flow schema, validation, layout, diff, and playback planning live in `packages/flow-core`; API schemas live in `packages/contracts`.
4. **AI proposes; the server validates; the user applies.** The model never writes to the database directly.
5. **Deterministic server-side layout.** The model emits logical nodes and edges without coordinates; layout is computed by code.
6. **Optimistic concurrency, explicit snapshots.** Every diagram has a monotonic revision; AI applications and manual edit sessions create version snapshots.
7. **No distributed systems before they are needed.** A single Postgres row lock and a workspace flag cover MVP concurrency needs.

## 3. System context

```mermaid
flowchart LR
    U[User browser] -->|HTTPS| W[Next.js web app]
    U -->|HTTPS /api/* via same origin| P[Reverse proxy or rewrite]
    P --> W
    P --> A[Express API]
    A -->|SQL| DB[(PostgreSQL)]
    A -->|session verification + user profile| C[Clerk hosted auth]
    U -->|hosted sign-in / session| C
    A -->|Chat + tool call| L[OpenAI API]
    A -->|Drizzle| DB
```

**Trust boundaries**

- Browser code and all user/AI content are untrusted.
- `apps/web` server code is trusted but holds no database credentials or AI keys; it uses the public Clerk publishable key and server-side `CLERK_SECRET_KEY` only for `clerkMiddleware`.
- `apps/api` holds the Clerk secret key, OpenAI key, and database URL, and is the only component that talks to Postgres and OpenAI. Clerk holds account credentials, sessions, and OAuth tokens.
- OpenAI responses are untrusted input until validated by `flow-core`.

## 4. Container / component view

```mermaid
flowchart TB
    subgraph Browser
        UI[Next.js client components<br/>React Flow, chat, inspector]
    end

    subgraph Web["apps/web — Next.js"]
        Routes[App Router pages<br/>/login, /sign-up, /dashboard, /workspaces, /prd]
        ClerkWeb[ClerkProvider + <SignIn/> + <SignUp/><br/>src/proxy.ts clerkMiddleware]
        Rewrites[Local rewrite / prod served behind proxy]
    end

    subgraph API["apps/api — Express"]
        ClerkMW[clerkMiddleware + getAuth]
        SessionMW[requireAuth + resolveAuthUser]
        WSRoutes[Workspace + diagram + PRD routes]
        ChatRoute[Chat streaming route]
        ProposalRoutes[Proposal apply/discard]
        RateLimit[Rate limit + quota middleware]
        AIService[AI service<br/>streamText + proposeFlow]
        Domain[flow-core / prd-core<br/>validate / layout / diff]
    end

    subgraph PG["PostgreSQL"]
        UserMirror[(user local mirror)]
        AppTables[(workspaces / diagrams / versions /<br/>conversations / messages / proposals / ai_usage_events / prd_*)]
    end

    OpenAI[OpenAI API]
    Clerk[Clerk hosted auth<br/>sessions, social providers, MFA]

    UI -->|relative /api/v1/*| WSRoutes
    UI -->|Clerk browser SDK| ClerkWeb
    Routes --> UI
    ClerkWeb <-->|hosted sign-in + session cookies| Clerk
    ClerkMW <-->|verify session, fetch profile| Clerk
    WSRoutes --> SessionMW --> UserMirror
    SessionMW --> AppTables
    ChatRoute --> SessionMW
    ChatRoute --> RateLimit
    ChatRoute --> AIService
    AIService --> Domain
    AIService --> OpenAI
    AIService --> AppTables
    ProposalRoutes --> SessionMW --> Domain
    ProposalRoutes --> AppTables
```

## 5. Monorepo layout

Turborepo with pnpm workspaces. Package names use the `@wb/*` scope.

```
workflow-builder/
├─ apps/
│  ├─ web/                         # Next.js App Router UI
│  │  ├─ app/
│  │  │  ├─ login/page.tsx           # Clerk <SignIn /> in AuthShell
│  │  │  ├─ sign-up/page.tsx         # Clerk <SignUp /> in AuthShell
│  │  │  ├─ dashboard/page.tsx
│  │  │  └─ workspaces/[workspaceId]/page.tsx
│  │  ├─ proxy.ts                  # Next.js 16 clerkMiddleware route protection
│  │  ├─ components/
│  │  │  ├─ auth/                  # AuthShell, login/signup views, Clerk appearance
│  │  │  ├─ flow/                  # Canvas, nodes, edges, playback, library
│  │  │  ├─ chat/                  # Assistant panel, messages, proposal card
│  │  │  ├─ inspector/             # Details tab and Ant Design wrappers
│  │  │  └─ shell/                 # Top bar, dashboard chrome, user menu
│  │  ├─ lib/                      # API client, auth helpers, editor store
│  │  └─ next.config.ts            # dev rewrite: /api/* -> API_INTERNAL_URL
│  └─ api/                         # Express API
│     ├─ src/
│     │  ├─ index.ts               # listen(), graceful shutdown
│     │  ├─ app.ts                 # middleware order, routes, error handler
│     │  ├─ clerk.ts               # Clerk backend client + @clerk/express middleware
│     │  ├─ lib/middleware.ts      # originCheck, requireAuth, apiRateLimit, requestId
│     │  ├─ routes/                # workspaces, diagrams, mode, chat, proposals, prd, health
│     │  ├─ services/              # users (Clerk profile mirror), workspace, proposal, chat, AI
│     │  └─ lib/                   # errors, logger, env, usage, prompts
│     └─ test/
├─ packages/
│  ├─ db/                          # Drizzle schema, client factory, migrations
│  │  ├─ src/schema.ts             # local user mirror + legacy auth tables + app tables
│  │  ├─ src/client.ts
│  │  └─ drizzle/                  # generated SQL migrations + meta
│  ├─ flow-core/                   # Pure TS domain: no React, no DB, no network
│  │  └─ src/                      # schema, node-defs, validate, normalize, layout, diff, playback
│  ├─ contracts/                   # Zod request/response DTOs + error codes + shared types
│  ├─ ui/                          # shadcn primitives, Ant Design theme wrapper, tokens
│  └─ config/                      # tsconfig, eslint, tailwind preset, prettier
├─ docs/
├─ docker-compose.yml              # local Postgres (+ optional Caddy profile)
├─ turbo.json
├─ pnpm-workspace.yaml
└─ package.json
```

**Dependency direction**

```
apps/web  ──▶ packages/ui, packages/contracts, packages/flow-core
apps/api  ──▶ packages/db, packages/contracts, packages/flow-core
packages/contracts ──▶ packages/flow-core
packages/db ──▶ (drizzle only; imports flow types where useful)
packages/flow-core ──▶ zod, @dagrejs/dagre only
```

`flow-core` must not import from `apps/*`, `db`, React, or Node-only APIs (it runs in browser and server). It also runs without database access and is the most heavily unit-tested package.

## 6. Runtime topology

### 6.1 Local development

- `apps/web` on `http://localhost:3000`.
- `apps/api` on `http://localhost:4000`.
- Postgres via Docker Compose on `localhost:5432`.
- Next.js `rewrites()` sends `/api/:path*` to `http://localhost:4000/api/:path*`, so the browser calls `http://localhost:3000/api/...` and Clerk session cookies set on `localhost` are forwarded to Express.
- Clerk keys are set in both root `.env` (API) and `apps/web/.env.local` (web) because Next.js does not read the repo-root `.env`. In development without keys, the web app renders a setup notice and the API returns `503 SERVICE_UNAVAILABLE` on protected routes.
- React Flow and editor code run only in the browser; API base URL is always relative.

### 6.2 Production

Single public origin, for example `https://app.example.com`:

- Reverse proxy (Caddy in the reference Docker Compose, or the platform’s path router) sends:
  - `/api/*` → `api:4000` (streaming must not be buffered; disable proxy buffering / raise read timeout for `/api/v1/workspaces/*/chat`).
  - `/_next/*`, static assets, and everything else → `web:3000`.
- `APP_ORIGIN` is `https://app.example.com`; the API passes it to Clerk as `authorizedParties`, and the web app uses a Clerk production instance with live keys. `/__clerk/*` is handled by Next.js and never proxied to Express.
- Postgres is managed or a private container; only the API can reach it.
- The API is not exposed on a public port; the proxy is the only ingress.

**Why not web and API on separate public subdomains?** It forces cross-site cookie configuration, CORS with credentials, and a more complex Clerk session/cookie setup. If a future host requires separate hosts, configure Clerk allowed origins/cookie domain and API CORS explicitly, and update Docs 05 and 08 first. Separate origins are not part of the MVP baseline.

**Why not Next.js route handlers for everything?** The brief specifies Express and a separate API boundary; keeping AI streaming and business rules out of Next avoids duplicating auth/session logic and keeps the web app replaceable. The cost is a proxy hop and two deployables, accepted for MVP.

### 6.3 Request routing summary

| Browser path | Handled by | Notes |
|---|---|---|
| `/`, `/login`, `/sign-up`, `/dashboard`, `/workspaces/:id`, `/prd/*` | Next.js | `/login` and `/sign-up` host Clerk components; `src/proxy.ts` guards protected paths |
| `/__clerk/*` | Next.js (Clerk middleware) | Must not be proxied to Express |
| `/api/v1/*` | Express | Clerk session cookie verified by `clerkMiddleware` + `getAuth`, Zod validation, JSON or UI message stream |
| `/api/health`, `/api/health/ready` | Express | No auth; minimal info |
| `/_next/*`, `/assets/*` | Next.js | Long-lived immutable caching for hashed assets |

## 7. Technology stack

| Layer | Choice | Role / notes |
|---|---|---|
| Monorepo | Turborepo + pnpm | Task graph, caching, shared configs. Pin versions at M0. |
| Web | Next.js App Router + React + TypeScript | Pages, layout, client components. No DB/AI access. |
| Styling | Tailwind CSS + CSS variables | Tokens from Doc 02; Plus Jakarta Sans via `next/font/google`. |
| UI systems | shadcn/ui (primary) + Ant Design (inspector inputs) | Ownership table in Doc 02 §12. Ant Design loaded only for workspace route registry. |
| Canvas | `@xyflow/react` (React Flow 12) | Custom nodes/edges, pan/zoom, selection, connection validation, viewport helpers. |
| Layout | `@dagrejs/dagre` inside `flow-core` | Synchronous top-down layout for ≤ 30 nodes. |
| Editor state | Zustand store scoped to the workspace | Nodes/edges, selection, dirty state, undo/redo stack, playback state. |
| API | Express 5 + TypeScript + Zod | REST + streamed chat; error envelope; pino logging. |
| Auth | Clerk (`@clerk/nextjs`, `@clerk/express`, `@clerk/backend`) | Hosted sign-in/sign-up, social providers configured in Clerk Dashboard, hosted sessions; local `user` mirror keyed by Clerk user ID. |
| ORM / DB | Drizzle ORM + drizzle-kit + PostgreSQL 16+ | Schema in `packages/db`; SQL migrations committed; no `push` in production. |
| AI | Vercel AI SDK (`ai`, `@ai-sdk/react`, `@ai-sdk/openai`) | `streamText` with `proposeFlow` tool; UI message stream; `useChat` client. Planning verified against current AI SDK docs using `tool({ inputSchema, execute })`, `pipeUIMessageStreamToResponse`, `toUIMessageStream`, `convertToModelMessages`, `useChat` + `DefaultChatTransport`. Pin the installed version and follow its migration notes. |
| Model | OpenAI GPT-4o default via `OPENAI_MODEL` | Confirm available model ID at M0; no model hardcoding in UI. |
| Logging / errors | pino + optional Sentry | JSON logs with request IDs; no prompt/message bodies. |
| Tests | Vitest, Supertest, Testcontainers (or dedicated test DB), Testing Library, Playwright | See Doc 09. |

> Apply the “verify at kickoff” rule to exact package versions and AI SDK API names: the SDK evolves (the current docs already describe v7-era APIs). The architecture depends on capabilities — typed tool calling, UI message streaming, persistence hooks — not on a specific minor version.

## 8. Key request flows

### 8.1 Clerk sign-in / registration

```mermaid
sequenceDiagram
    participant B as Browser
    participant N as Next.js (public origin)
    participant C as Clerk hosted auth
    participant A as Express + Clerk middleware
    participant DB as Postgres

    B->>N: GET /login
    N-->>B: ClerkProvider + <SignIn /> (AuthShell)
    B->>C: Complete enabled method (Google/GitHub/email)
    C-->>B: Set Clerk session cookies; redirect /dashboard (or safe next)
    B->>N: GET /dashboard (src/proxy.ts clerkMiddleware)
    N-->>B: Dashboard page
    B->>N: GET /api/v1/me (proxied to Express)
    N->>A: /api/v1/me with cookies
    A->>C: getAuth(req) verifies session
    A->>C: users.getUser(userId)
    A->>DB: upsert local user mirror (id = Clerk user ID)
    A-->>B: { user }
```

- `/login` renders Clerk `<SignIn routing="hash" />`; `/sign-up` renders `<SignUp routing="hash" />`; both honor a safe `?next=` and fall back to `/dashboard`.
- `apps/web/src/proxy.ts` redirects unauthenticated `/dashboard`, `/workspaces/*`, and `/prd/*` requests to `/login?next=…`, and redirects authenticated `/login` or `/sign-up` visits to safe `next` or `/dashboard`.
- The API mounts `clerkMiddleware` with `publishableKey`, `secretKey`, `authorizedParties: [APP_ORIGIN]`, and a shared `clerkClient`, after `originCheck` and before `express.json()`.
- Protected routes call `getAuth(req)`, require `isAuthenticated && userId`, then `resolveAuthUser(userId)` loads the Clerk profile via Backend API, mirrors it into the local `"user"` table, and sets `req.authUser`. Workspace queries remain scoped by `owner_id = req.authUser.id`.
- Sign-out uses `useClerk().signOut({ redirectUrl: "/login" })`; Clerk ends the session and the web app clears client state.
- Clerk keys are required in production; without them in dev, protected API routes return `503 SERVICE_UNAVAILABLE` and web pages show a setup notice.

### 8.2 AI chat turn with tool call

```mermaid
sequenceDiagram
    participant B as Browser (useChat)
    participant A as Express /chat
    participant DB as Postgres
    participant M as OpenAI (streamText)
    participant D as flow-core
    participant S as AI service

    B->>A: POST /workspaces/:id/chat { clientMessageId, text }
    A->>A: requireAuth + owner guard + rate limit
    A->>DB: Acquire generation lock, insert user message
    A->>DB: Load workspace diagram + recent messages
    A->>M: streamText(system + history, tools: proposeFlow)
    loop streamed turn
        M-->>B: text/tool parts (UI message stream via A)
        M->>S: tool execute proposeFlow(input)
        S->>D: normalize + validate + layout + diff
        alt invalid
            S-->>M: { status: "invalid", errors }
        else revision 0 (first diagram)
            S->>DB: TX: apply revision 1, version ai_create, title, proposal applied
            S-->>M: { status: "applied", proposalId, revision: 1 }
        else existing diagram
            S->>DB: TX: supersede pending, insert pending proposal
            S-->>M: { status: "pending", proposalId }
        end
        M-->>B: brief explanation text after tool result
    end
    A->>DB: Persist assistant message, usage event, release lock
```

The client never receives an API key. Tool execution happens server-side inside the Express request. The browser receives only UI message stream parts and later reads canonical workspace state from the API.

### 8.3 Manual edit autosave

```mermaid
sequenceDiagram
    participant B as Editor store
    participant A as Express PUT /diagram
    participant D as flow-core
    participant DB as Postgres

    B->>B: Commit change -> dirty, push undo snapshot
    B->>B: Debounce 800ms (max 3s)
    B->>A: PUT /diagram { document, baseRevision, clientMutationId }
    A->>A: requireAuth + owner guard
    A->>DB: Load workspace + diagram (FOR UPDATE)
    alt mode != edit and mutation id is not a replay
        A-->>B: 409 EDIT_MODE_REQUIRED
    else baseRevision != revision
        A-->>B: 409 REVISION_CONFLICT { currentRevision }
    else valid
        A->>D: validateDraft(document)
        D-->>A: ok / errors
        A->>DB: revision++, document = ..., last_mutation_id = clientMutationId, update workspace.updated_at
        A-->>B: 200 { revision, savedAt }
        B->>B: saved
    end
```

Idempotent retry: if the same `clientMutationId` equals `diagrams.last_mutation_id`, the server returns the current revision without incrementing, so a lost response does not create a false conflict. If the tab is in Read Mode, no manual autosave runs.

### 8.4 Proposal apply / discard

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Express /proposals
    participant DB as Postgres
    participant D as flow-core

    B->>A: POST /proposals/:id/apply { baseRevision }
    A->>DB: BEGIN; lock diagram row; load proposal (pending)
    alt stale baseRevision
        A-->>B: 409 PROPOSAL_STALE { currentRevision }
    else valid
        A->>D: validateFlow(proposal.document)
        A->>DB: revision++, document = proposal.document, insert version ai_apply
        A->>DB: proposal.status = applied, resolved_at, applied_revision; other pending -> superseded
        A->>DB: update workspace.updated_at; COMMIT
        A-->>B: 200 { workspace, diagram, proposal }
    end
```

Discard is a short transaction that marks a pending proposal discarded; discarding an already-discarded proposal is idempotent.

### 8.5 Mode switch and snapshotting

- `PUT /workspaces/:id/mode` is a single transaction.
- Target `edit`: verify owner, set `mode = edit`, update timestamp. No snapshot.
- Target `read`: verify owner, read diagram revision; if current revision is greater than the latest `diagram_versions.revision`, insert snapshot with source `manual_edit` at the current revision; set `mode = read`; commit. If a snapshot already exists at that revision (for example, no edits occurred since the last AI apply), skip insertion.
- The client flushes autosave before calling this endpoint when leaving Edit Mode; the server does not depend on that for correctness.

## 9. State ownership and consistency

| State | Owner | Persistence | Notes |
|---|---|---|---|
| Workspace metadata, mode | Postgres | Immediate on change | `updated_at` drives dashboard order |
| Current diagram + revision | Postgres (`diagrams`) | Debounced/committed saves | Authoritative copy |
| Editor nodes/edges before save | Browser Zustand store | Memory | Cleared on conflict reload |
| Undo/redo stack | Browser (in-memory) | None | Not persisted across reloads |
| Chat transcript | Postgres (`messages.parts`) | On user send and assistant finish | UIMessage parts JSON |
| Pending AI proposal | Postgres (`flow_proposals`) | At tool execution | One pending per workspace |
| Version snapshots | Postgres (`diagram_versions`) | Initial, AI create/apply, edit-session close | Restore UI post-MVP |
| Playback state/timeline | Browser | None | Derived from current document; never saved |
| Generation lock | Postgres (`workspaces.ai_generation_started_at`) | Set/cleared per turn | Stale after 2 minutes |
| Rate limit counters | Process memory (burst) + Postgres (`ai_usage_events` for daily quota) | Partial | Move to Redis when horizontally scaling |

**Concurrency model**

- All diagram mutations (`save`, `apply`) lock the `diagrams` row with `SELECT … FOR UPDATE` inside a transaction and compare `baseRevision`.
- A stale client never overwrites; it receives `REVISION_CONFLICT`, stops autosave, and asks the user to reload.
- AI generation lock: `UPDATE workspaces SET ai_generation_started_at = now() WHERE id = $1 AND (ai_generation_started_at IS NULL OR ai_generation_started_at < now() - interval '2 minutes') RETURNING id`. No row → `CHAT_IN_PROGRESS`. Cleared in stream finish/error/abort callbacks; stale timeout covers crashes.
- One pending proposal per workspace enforced by a partial unique index; creating a new proposal supersedes the old one in the same transaction.

## 10. Failure modes and degradation

| Failure | User impact | Behavior |
|---|---|---|
| OpenAI timeout / 5xx | Chat turn fails | User message remains; assistant error row; lock cleared; diagram unchanged; usage event `error`; Retry available (P1) |
| OpenAI returns invalid tool input repeatedly | No diagram applied | Tool returns validation errors, up to step limit; final assistant message explains it could not produce a valid diagram; no DB writes from invalid input |
| Client disconnects mid-stream | Partial response | Stream aborted; lock cleared; partial assistant message stored as `cancelled` if parts exist; any initial auto-apply that already committed remains (user sees diagram on reload) |
| Postgres unavailable | All API reads/writes fail | Health readiness fails; API returns `503`; web shows load/save error with Retry; no in-memory fallback |
| Autosave conflict | Edits not saved | Editor switches to conflict state; Reload modal; in-memory changes preserved until reload (user may copy text manually) |
| Clerk misconfiguration | Login fails or `/api/v1/*` returns 401/503 | Web setup notice or Clerk error; API logs error code only (no secrets); runbook in Doc 11 |
| Malicious / accidental huge diagram | API rejects | Zod + structural limits (30 nodes / 60 edges / 4,000-char messages) return `422` or `413` |
| Proxy buffers SSE | Chat appears stuck then dumps at end | Disable response buffering on `/api/v1/workspaces/*/chat`; staging test verifies incremental chunks |

## 11. Security and observability touchpoints

- All authorization is owner-scoped in the API; non-owned resources return `404`. Details in Doc 08.
- Structured logs: `requestId`, `route`, `method`, `status`, `durationMs`, `userId`, `workspaceId` where relevant. Never log cookies, tokens, prompts, message bodies, or diagram descriptions.
- AI usage is recorded per chat request (model, tokens, latency, status, error code) in `ai_usage_events` without content.
- Health endpoints: `/api/health` (process alive) and `/api/health/ready` (`SELECT 1` against Postgres). Details in Doc 11.

## 12. Scaling path (post-MVP triggers)

| Trigger | Change |
|---|---|
| More than one API instance | Move burst rate limits and locks that rely on process memory to Redis or keep DB-backed; proxy sticky sessions not required for streams because SSE is request-scoped |
| Many concurrent long streams | Ensure proxy idle timeouts > 60 s; consider a dedicated chat worker only if provider latency and connection count demand it |
| Diagrams beyond ~30 nodes | Replace Dagre with ELK in a Web Worker; paginate/lazy-render; move layout to worker in browser |
| Multiple collaborators | Add `workspace_members`, per-user mode, row-level authorization via membership, then consider realtime sync (Yjs/Liveblocks) only when needed |
| Multiple conversations per workspace | Drop the unique constraint on `conversations.workspace_id`; chat route takes `conversationId` |

None of these are required for MVP, and none change the canonical flow document contract.
