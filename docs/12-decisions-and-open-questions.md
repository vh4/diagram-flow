# 12 — Decisions & Open Questions

## 1. How to read this log

Architecture Decisions Records (ADRs) here are **Accepted** as the MVP baseline. Changing one requires updating the affected docs in the same change. Open questions in §3 have a working default so implementation can proceed without blocking; confirm or override them at the milestone noted.

## 2. ADR log

### ADR-001 — Clerk for hosted authentication
**Status:** Accepted (supersedes the initial Better Auth choice)  
**Context:** The brief listed “Better Auth / Clerk” (and mentioned Auth0). We need sign-up/sign-in with social providers, secure sessions, and straightforward integration with Next.js, Express, Drizzle, and PostgreSQL. The project has a provisioned Clerk application (`app_3NxT1FfyuueLbiMi2JlIyowbRUr`), and the user approved migrating fully from Better Auth to Clerk.  
**Decision:** Use **Clerk** as the hosted authentication provider. Web uses `@clerk/nextjs` (`ClerkProvider`, `<SignIn />` at `/login`, `<SignUp />` at `/sign-up`, `clerkMiddleware` in `src/proxy.ts`); API uses `@clerk/express` + `@clerk/backend` (`clerkMiddleware`, `getAuth`, Backend API `users.getUser`). Clerk owns credentials, sessions, OAuth tokens, email verification, MFA, and provider configuration. The local `"user"` table is a mirror keyed by the Clerk user ID for display and foreign-key integrity.  
**Why:** Offloads sensitive auth flows (OAuth token handling, sessions, bot protection) to a managed provider, matches the brief’s named option, and reduces custom security code in Express/Next.  
**Consequences:** Auth depends on Clerk availability and keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`) in both API and web env; production must use a Clerk production instance and an HTTPS origin. Sign-in methods are configured in the Clerk Dashboard. Local dev without keys runs in a degraded setup mode (setup notice + `503` on API) rather than crashing. Legacy Better Auth `session`/`account`/`verification` tables remain in the schema unused; existing single-user demo data is auto-claimed by the first real Clerk user when the local DB contains only that legacy demo row.  
**Revisit if:** Clerk pricing or availability no longer fits, or a self-hosted/enterprise SSO requirement forces a different provider.

### ADR-002 — Next.js UI and separate Express API in a Turborepo
**Status:** Accepted  
**Context:** The brief specifies Next.js + Turborepo and Express.js; AI streaming and business rules need a long-lived Node server.  
**Decision:** Monorepo with `apps/web` (Next.js App Router) and `apps/api` (Express 5), sharing `@wb/flow-core`, `@wb/contracts`, `@wb/db`, `@wb/ui`. Business logic, auth, persistence, and AI live only in the API.  
**Consequences:** Two deployables and an internal HTTP hop; no duplicated auth or flow rules. Next.js route handlers are not used for business APIs. `flow-core` stays pure TypeScript so both sides can use it.

### ADR-003 — Single public origin with path-based routing
**Status:** Accepted  
**Context:** Splitting web and API across different origins complicates OAuth callbacks, session cookies, CSRF, and CORS.  
**Decision:** One public origin: reverse proxy routes `/api/*` to Express and everything else to Next.js (including `/__clerk/*` for the web middleware). Locally, Next.js rewrites `/api/*` to the API. No CORS in MVP. Clerk session cookies are host-only (`SameSite=Lax`, `Secure` in production).  
**Consequences:** Need proxy streaming configuration (`flush_interval -1`, no buffering, timeout ≥ 90 s) proven in M0. If a host forces separate hosts, update Docs 05 and 08 first and configure cookies/CORS/trusted origins explicitly.

### ADR-004 — React Flow (`@xyflow/react`) canvas with shared deterministic Dagre layout
**Status:** Accepted  
**Context:** We need custom node cards, handles, connections, pan/zoom, top-down layout, and animation overlays similar to the reference.  
**Decision:** Use `@xyflow/react` (React Flow 12) with custom node and edge components. Layout uses `@dagrejs/dagre` inside `packages/flow-core`, run only for AI proposals and manual **Auto-arrange**, never on every render.  
**Consequences:** Canvas state is managed by a workspace-scoped store; node/edge positions are canonical in the document, so layout is not recomputed on load. Dagre handles ≤ 30 nodes synchronously; larger diagrams would need ELK/worker (post-MVP).

### ADR-005 — Canonical `FlowDocumentV1` schema with 12 node types
**Status:** Accepted  
**Context:** The editor, AI tool, validation, layout, diff, playback, and persistence all need one contract.  
**Decision:** A versioned JSON document (`schemaVersion: 1`) with `nodes` (id, type, position, data) and `edges` (id, source, target, sourceHandle?). 12 node types from the reference: trigger, action, notification, conditional, delay, user_task, loop, sub_process, parallel, decision, merge, exception. No separate `end` node (terminal = outdegree 0). Branch nodes expose 2–4 labeled outputs (`decision` fixed `true`/`false`); single-output nodes use implicit `"out"` (omitted canonically). Limits: 30 nodes / 60 edges.  
**Consequences:** AI output omits positions and edge IDs; the server normalizes, validates, and lays out. Unknown config keys and over-limit documents are rejected. Schema changes require a new schema version and migration plan.

### ADR-006 — AI returns a structured tool proposal; auto-apply only the first diagram
**Status:** Accepted  
**Context:** Silent AI overwrites would surprise users; forcing Apply on the very first diagram adds friction to the core “describe it, get a flow” moment.  
**Decision:** The only way the model changes a diagram is the `proposeFlow` tool. On a valid first proposal at revision 0 with an empty diagram, the server auto-applies (`ai_create`). Every later valid proposal is stored pending and requires explicit **Apply** or **Dismiss**; a new proposal supersedes an earlier pending one. The model receives the current diagram; the server normalizes, validates strictly, lays out, and diffs. One accepted proposal per turn.  
**Consequences:** Invalid output never touches the diagram; the model gets structured validation errors to repair within the step limit. Stale proposals fail with `PROPOSAL_STALE`. Explain-only turns make no tool call. First-turn auto-apply may complete before a client cancel; the diagram is visible on reload.

### ADR-007 — Workspace-level Read/Edit Mode, enforced in UI, store, and API
**Status:** Accepted  
**Context:** The brief requires read/edit modes and says AI-created workspaces default to Read Mode. Manual editing must not happen by accident.  
**Decision:** `workspaces.mode` is `read` or `edit` and is workspace-level (single owner in MVP). AI-created workspaces start `read`; manual blank workspaces start `edit`. Read Mode blocks direct canvas manipulation in UI and store, and `PUT /diagram` returns `409 EDIT_MODE_REQUIRED` (except idempotent replay). Explicit **Apply** of a reviewed AI proposal is allowed in Read Mode and does not change mode. Switching Edit → Read flushes autosave and snapshots changed work.  
**Consequences:** Mode state is persisted and visible in the header. Direct edits always require switching to Edit Mode. Per-user roles/modes are post-MVP with sharing.

### ADR-008 — Optimistic revision concurrency with idempotent saves; no realtime collaboration
**Status:** Accepted  
**Context:** MVP is single-owner. Two tabs, retries, and AI Apply can race; silent last-write-wins would lose edits.  
**Decision:** Monotonic `diagrams.revision`; every manual save sends `baseRevision` and `clientMutationId`; replay of the last accepted mutation returns success; other stale saves return `409 REVISION_CONFLICT`. Saves and proposal applies lock the diagram row. One pending proposal per workspace (partial unique index) and one generation per workspace via `ai_generation_started_at` with a 120 s stale takeover. No WebSockets, CRDT, or live cursors.  
**Consequences:** Concurrent edits in two tabs surface a conflict modal and reload; users never lose accepted saves. Realtime sync is deferred until sharing exists.

### ADR-009 — Version snapshots at meaningful checkpoints, no restore UI
**Status:** Accepted  
**Context:** We want recoverability and an audit trail without building a full version-history feature in MVP.  
**Decision:** Write `diagram_versions` rows for `initial` (blank workspace), `ai_create`, `ai_apply`, and the first `manual_edit` snapshot after an unsnapshotted revision when leaving Edit Mode. Snapshots store title, document, revision, and actor. No restore/list UI in MVP.  
**Consequences:** The data exists for a fast-follow restore feature; routine autosaves do not bloat history. Restoring would create a new revision rather than rewinding history.

### ADR-010 — Playback is a deterministic client-side visualization of all branches
**Status:** Accepted  
**Context:** The brief asks for an animation flowing through branches from start to end, similar to the reference video. The product does not execute workflows.  
**Decision:** A pure `buildPlaybackPlan` computes start/end times from the strict-valid flow: trigger starts at 0; all outgoing branch edges run concurrently; a node starts at the maximum incoming arrival (AND-join); each node and edge is visited once; loops play once; terminal nodes end the run. Fixed constants (`NODE_PULSE_MS=240`, `EDGE_TRAVEL_MS=780`, `TAIL_MS=500`). Rendering uses CSS/SVG overlays with per-element animation delays, keyed by `runId`; no per-frame React state. Controls: Preview/Replay/Stop (no pause). Reduced motion swaps travel for stepwise static highlights with `aria-live` announcements. Playback never saves or changes the revision.  
**Consequences:** Preview is disabled with a blocking-issue list when the flow is not strictly valid. Users understand branches run concurrently; it is not a simulation of runtime conditions.

### ADR-011 — shadcn/ui + Tailwind primary, Ant Design for inspector inputs only
**Status:** Accepted  
**Context:** The brief lists “Shadcn + Tailwind CSS + Ant Design Modern UI”. Using two full design systems everywhere would conflict visually and bloat the bundle.  
**Decision:** shadcn/ui + Tailwind (with Plus Jakarta Sans and documented tokens) owns the shell, navigation, chat, buttons, modals, and canvas chrome. Ant Design (v5, CSS-in-JS via `@ant-design/nextjs-registry`, lazy-loaded) is limited to inspector form inputs (inputs, selects, switches, number fields) and themed to the same tokens. No other Ant Design components.  
**Consequences:** One primary visual language; AntD adds a workspace-route dependency that must be code-split and checked against bundle budgets. “Modern UI” is interpreted as Ant Design 5 theme tokens, not a separate library.

### ADR-012 — Model is configuration, defaulting to OpenAI GPT-4o
**Status:** Accepted  
**Context:** The brief says “AI use GPT-o”, which is ambiguous and may refer to a model that gets renamed.  
**Decision:** Use the Vercel AI SDK with OpenAI configured by `OPENAI_MODEL`, defaulting to `gpt-4o`; optional `OPENAI_BASE_URL` supports a compatible gateway. Model IDs are never hardcoded in UI or prompts. Temperature 0.2, max 6000 output tokens, 60 s timeout, 12-message history, 4 tool steps.  
**Consequences:** Switching models is an env change plus an eval run, not a code change. Confirm the exact production model ID before M2 (Q1). Quality is guarded by the golden eval suite.

### ADR-013 — No Redis or background queue in MVP
**Status:** Accepted  
**Context:** Daily quotas, generation locks, and idempotency need shared state; streaming runs in the request.  
**Decision:** Use Postgres for quotas (`ai_usage_events`), workspace/ generation locks, and idempotency. Burst limits are in-memory per API instance. No Redis, job queue, or worker process in MVP.  
**Consequences:** MVP runs as a single API instance; scaling to multiple instances requires moving burst limits to a shared store (or accepting per-instance limits). Long AI calls happen inline in the chat request, bounded by timeout and step limit.

### ADR-014 — One diagram and one conversation per workspace
**Status:** Accepted  
**Context:** Simplifies ownership, revisions, proposal base checks, persistence, and UI for the core use case.  
**Decision:** `diagrams.workspace_id` is the primary key (1:1) and `conversations.workspace_id` is unique (1:1 in MVP). Multiple conversations or diagrams per workspace are post-MVP.  
**Consequences:** Chat for a workspace always targets its single diagram; proposal uniqueness per workspace is simple. A future multiple-thread feature drops the conversation unique constraint and passes a conversation ID.

### ADR-015 — Shared Zod schemas and pinned dependency versions
**Status:** Accepted  
**Context:** The stack spans fast-moving libraries (Clerk SDKs, AI SDK, React Flow) and both client/server must enforce the same flow rules.  
**Decision:** Schemas and constants live in `flow-core` and `contracts`; exact versions are pinned and verified during M0 against current documentation. No feature work builds on unverified SDK APIs.  
**Consequences:** Requires an explicit M0 spike and version pin; upgrades are deliberate and covered by unit, integration, and AI eval tests.

## 3. Open questions and working defaults

Answer these before the milestone listed; if no answer arrives, proceed with the default and record the decision here.

| # | Question | Working default | Why it matters | Decide by |
|---|---|---|---|---|
| Q1 | Which exact OpenAI model does “GPT-o” mean — `gpt-4o`, or a newer/other model? | `gpt-4o` via `OPENAI_MODEL` | Prompt/eval tuning, cost, latency, availability | M2 |
| Q2 | Should explicit AI proposal **Apply** be allowed in Read Mode? | Yes — reviewed, versioned action; mode stays Read. Direct canvas edits remain blocked. | Core Read Mode behavior and tests | M3 exit |
| Q3 | Deployment target and host? (Vercel for Next? Where do Express streaming and Postgres live?) | Any host with containers + reverse proxy supporting unbuffered streaming, and managed Postgres. Next.js and API deployed together behind one origin. | Proxy streaming, Clerk allowed origins, cost, ops | M0 / before M6 |
| Q4 | Direct OpenAI API or a gateway/Azure/enterprise proxy? | Direct OpenAI; `OPENAI_BASE_URL` optional for compatible gateways | Auth, model names, data residency, logging | M2 |
| Q5 | What does “Ant Design Modern UI” mean — Ant Design 5, Ant Design Pro, or something else? | Ant Design 5 for inspector inputs only, themed to our tokens; shadcn/Tailwind elsewhere | Scope and bundle size | M1 |
| Q6 | Is version-history restore needed in MVP? | No — snapshots are recorded, restore UI is post-MVP | Scope of M3/M6 | M1 |
| Q7 | Should the UI and AI responses support languages other than English in MVP? | English only; prompt can still handle non-English user input and reply in the user’s language if trivial, but UI copy is English | Copy, evals, accessibility | M2 |
| Q8 | Do we need a separate register page distinct from sign-in? | Yes — `/login` hosts Clerk `<SignIn />` and `/sign-up` hosts Clerk `<SignUp />`; both cross-link and honor safe `next` | UX and tests | M0 |
| Q9 | Any sharing, public links, or viewer roles in MVP? | No — single owner; workspace-level mode | Auth model, schema, security | M1 |
| Q10 | Should Preview loop until stopped, or play once? | One-shot with explicit Replay | Playback UX and tests | M5 |
| Q11 | Should AI overwrite a workspace title the user renamed? | No — set title only when it is the placeholder `Untitled workflow` | User trust; Doc 04/06 SQL rule | M4 |
| Q12 | Are the default limits right for launch (50 chats/day, 6/min, 20 workspaces/day)? | Use defaults; adjust via env before launch | Cost/abuse vs usability | M6 |
| Q13 | What retention and account-deletion behavior is promised to users? | Retention per Doc 11 §8; deletion handled via support until a self-serve UI exists; publish privacy policy before launch | Privacy compliance | Before launch |
| Q14 | Is the first AI diagram always auto-applied, or should it also require Apply? | Auto-apply only at revision 0 with an empty diagram, per ADR-006 | First-run friction vs control | M4 |
| Q15 | Do we need a real-time “assistant is typing” indicator/streaming draft diagram during generation? | No — stream text; show animated thinking/status while the tool runs; diagram appears on completion/apply | UX expectations and complexity | M4 |

## 4. Validated assumptions

- Users can sign in through a method enabled in the Clerk Dashboard (Google/GitHub and/or email); social providers return a verified email; OAuth scopes are basic profile + email only.
- “AI use GPT-o” does not require a specific proprietary model beyond what `OPENAI_MODEL` points to; the product cares about structured, valid output.
- Workflows are illustrative diagrams; there is no runtime execution, no external integrations, and no real notification sending.
- 30 nodes / 60 edges covers realistic prompts and manual edits for the target personas; diagrams are top-down left-to-right enough for Dagre to produce readable layouts.
- One active conversation per workspace is sufficient; users do not need multiple threads.
- Single-owner workspaces mean workspace-level mode is acceptable; collaborators are not part of MVP.
- A single API instance is sufficient at launch; multi-instance burst limits can move to Redis later.
- English-only UI is acceptable at launch.
- The reference screenshot informs layout and node taxonomy only; brand assets, copy, and media are not copied.

## 5. Deferred options (not chosen for MVP)

| Option | Why deferred | When to reconsider |
|---|---|---|
| Auth0 / self-hosted Better Auth | Additional vendor or custom auth maintenance; Clerk already selected and integrated | Clerk pricing/availability no longer fits, or self-hosting becomes a hard requirement |
| Separate web/API origins | Cookie/CORS/OAuth complexity | Host forces it; then update Docs 05/08 |
| WebSockets/CRDT (Yjs, Liveblocks) | No collaboration in MVP | When sharing/co-editing is built |
| Redis / job queue / worker | Single instance can hold burst limits in memory; AI runs inline | Multiple API instances or background jobs |
| ELK / Web Worker layout | Dagre handles 30 nodes synchronously | > ~30 nodes or layout lag |
| Full version-history UI + restore | Snapshots suffice for safety | First post-MVP iteration |
| Workflow execution engine | Product is diagramming, not automation | If users ask to run flows |
| Mocking OpenAI with a custom LLM proxy | Direct OpenAI + env base URL is enough | Enterprise gateway requirement (Q4) |
| Use Ant Design for the entire UI | Conflicts with shadcn/Tailwind and reference styling | Design direction changes |
| Multiple diagrams/conversations per workspace | 1:1 covers core journey | Templates, version variants, multi-thread chat |

## 6. Glossary

| Term | Meaning |
|---|---|
| **Workspace** | The unit users create and open: one title, one diagram, one conversation, one mode. Owned by one user. |
| **Read Mode** | Workspace state where direct canvas changes are disabled; pan/zoom/select/inspect/Preview/chat/Apply are available. |
| **Edit Mode** | Workspace state where the node library, handles, inspector inputs, undo/redo, and Auto-arrange are available and manual saves are accepted. |
| **Flow document (`FlowDocumentV1`)** | Canonical persisted JSON for nodes, edges, positions, and node data. The single source of truth. |
| **Canonical form** | Normalized document with defaults filled, implicit `"out"` handles omitted, trimmed strings, and deterministic ordering. |
| **Draft validation** | Structural validation used for manual saves; allows incomplete flows (missing trigger, disconnected nodes, unused branches). |
| **Strict validation** | Full validation required by Preview and AI proposals: one trigger, acyclic, all nodes reachable, ≥ 1 terminal, every branch output used exactly once, valid handles, no incoming edges to trigger. |
| **Branch output / handle** | A labeled output on a branch node (2–4 outputs) that accepts exactly one outgoing edge. Decision outputs are `true` and `false`. |
| **Proposal** | A validated, laid-out candidate diagram produced by the AI, stored until applied, dismissed, superseded, or found stale. |
| **Auto-apply** | Initial AI creation at revision 0 on an empty diagram, applied immediately as `ai_create`. |
| **Pending proposal** | A proposal awaiting explicit Apply or Dismiss; at most one per workspace. |
| **Stale proposal** | A pending proposal whose `base_revision` is older than the current diagram revision; Apply returns `PROPOSAL_STALE`. |
| **Superseded proposal** | An earlier pending proposal invalidated by a newer valid proposal in the same workspace. |
| **Revision** | Monotonic integer on the diagram, incremented on manual save (once per accepted mutation) and on each AI apply. |
| **Client mutation ID** | UUID generated per manual save attempt; reused on retries so the server can replay an already-accepted save. |
| **Generation lock** | `workspaces.ai_generation_started_at` timestamp preventing concurrent chat generations for one workspace; stale after 120 s. |
| **Snapshot / version** | A row in `diagram_versions` captured at `initial`, `ai_create`, `ai_apply`, or `manual_edit` checkpoints. |
| **Playback plan** | Deterministic timetable of node and edge start/end times computed from a strictly valid flow for the Preview animation. |
| **AND-join** | Playback rule where a node starts only after all incoming branch pulses have arrived (maximum arrival time). |
| **Terminal node** | A reachable node with no outgoing edges; a natural end of a playback path. |
| **Implicit `"out"`** | The single output of a non-branching node; stored as `undefined` in canonical edges and defaulted during validation. |
| **Auto-arrange** | User-triggered top-down Dagre layout in Edit Mode; pushes an undo entry and autosaves. |
| **Preview** | Strict validation, fit view, and animated playback of the current diagram; never mutates the document. |
| **Reduced motion** | The `prefers-reduced-motion` presentation: stepwise static highlights and announcements instead of traveling pulses. |
| **Usage event** | A row in `ai_usage_events` recording model, tokens, latency, status, and error code without content. |
