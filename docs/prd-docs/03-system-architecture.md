# 03 — System Architecture

## 1. Goals and constraints

The PRD & Technical Docs feature extends the existing modular monolith. It must:

- Reuse Clerk authentication, sessions, ownership checks, same-origin routing, error envelope, rate-limit primitives, OpenAI configuration, and design tokens.
- Keep the canonical document contract shared between API validation, web renderers, print view, Markdown export, and tests.
- Never let the browser send or mutate a document directly: the server produces and validates documents; clients apply proposals by ID and base revision.
- Fit inside existing runtime boundaries: one Next.js app, one Express API, one PostgreSQL database, one public origin, no Redis or background queue.
- Generate large structured output within one streamed request, with bounded size, timeout, and repair behavior.

## 2. Architecture principles

1. **One canonical schema, many consumers** — `@wb/prd-core` owns `PrdDocumentV1`, validation, diffing, sequence layout, and serialization. Nothing duplicates its rules.
2. **Server is the authority** — documents, revisions, proposals, and generated titles are persisted only after server-side schema and semantic validation.
3. **Structured AI output only** — the model returns data through one tool; no HTML, no executable code, no raw Mermaid stored as the source of truth.
4. **Feature isolation** — PRD projects use separate routes, tables, services, and store; existing workflow code paths are not modified except additive navigation and small shared helpers.
5. **Composable rendering** — each document pillar has a focused renderer; diagrams are derived from structured data in both app and print views.
6. **Defensive boundaries** — request bodies are tiny and Zod-validated; documents read from the database are re-validated before apply/export-sensitive use; AI output is untrusted input.

## 3. System context

```mermaid
flowchart LR
    U[User browser] -->|HTTPS single origin| W[Next.js web app]
    W -->|/api/* proxy| A[Express API]
    A -->|session verification + profile| CK[Clerk]
    A -->|SQL| DB[(PostgreSQL)]
    A -->|streamed chat + tool call| OAI[OpenAI GPT-4o]
    W -->|client-side Markdown/print| F[Download / print dialog]
    subgraph Shared packages
      C[@wb/prd-core]
      FC[@wb/flow-core]
      PA[@wb/prd-assistant]
    end
    A --> C
    A --> PA
    A --> FC
    W --> C
    W --> FC
    PA --> C
    C --> FC
```

- No browser request goes directly to PostgreSQL or OpenAI.
- No server secret or provider key is exposed to the browser (`NEXT_PUBLIC_*` unchanged).
- Export is fully client-side; no file storage or signed URL service is added.

## 4. Container / component view

```text
apps/web (Next.js)
├── app/
│   ├── dashboard/page.tsx                 existing, header gains nav tabs
│   ├── prd/page.tsx                       PRD library
│   └── prd/[projectId]/
│       ├── page.tsx                       PRD workspace
│       └── print/page.tsx                 print/PDF view
├── components/
│   ├── app-header.tsx                     extracted shared header/nav (used by dashboard + PRD library)
│   └── prd/
│       ├── library/                       PrdLibraryView, PrdProjectCard, dialogs
│       ├── workspace/                     PrdWorkspace, PrdTopBar, PrdChatPanel, PrdComposer, PrdMessageList
│       ├── proposals/                     PrdProposalCard
│       ├── document/                      PrdDocumentReader, PrdCover, PrdToc, section components
│       ├── diagrams/                      SequenceDiagramCard/Svg/Steps, FlowDiagramCard/Viewer/Svg/List
│       └── export/                        markdown download helper, print view
├── lib/
│   ├── api/prd-client.ts                  REST calls + SSE chat stream reader for PRD
│   ├── api/prd-types.ts                   DTOs shared with API shape (client-side types)
│   └── store/prd-workspace-store.ts       workspace state (Zustand, same pattern as workspace-store)
└── app/globals.css                        minimal PRD/print additions

apps/api (Express)
├── routes/prd-projects.ts                 project CRUD, chat, conversation, proposal apply/discard
├── services/
│   ├── prd-project-service.ts             create/list/get/rename/archive
│   ├── prd-chat-service.ts                SSE chat, quotas, lock, tool execution, persistence
│   └── prd-proposal-service.ts            apply/discard/supersede transactions
├── lib/
│   ├── ai/prd-tool-schema.ts              model-facing tool input schema + validation adapter
│   ├── dto/prd-dto.ts                     DTO mappers
│   └── sse.ts                             shared SSE writer (extracted from chat-service with regression tests)
├── env.ts                                 new PRD env vars + validation
└── app.ts                                 mount router, 16kb JSON parser for PRD chat route

packages/prd-core (new, @wb/prd-core)
├── types.ts                               canonical TypeScript interfaces, schema version, limits
├── schema.ts                              Zod schemas for full document and diagrams
├── validate.ts                            structural + semantic validation, repair error formatting
├── diff.ts                                changed top-level section computation
├── sequence-layout.ts                     deterministic sequence geometry + text wrapping
├── markdown.ts                            Markdown/Mermaid serialization + filename slug
└── index.ts

packages/prd-assistant (new, @wb/prd-assistant)
├── prompt.ts                              system prompt, state message, repair hint formatting
├── mock.ts                                deterministic mock PrdDocumentV1 generator for dev/E2E
└── index.ts

packages/db
├── schema.ts                              append prd_* tables/enums
└── migrations/<next>_prd_docs.sql         additive migration generated by drizzle-kit

packages/flow-core (existing, unchanged)
└── used for FlowDocumentV1 validation and layout inside PRD flow diagrams
```

## 5. Shared package responsibilities

### 5.1 `@wb/prd-core`

| Module | Exports | Rules |
|---|---|---|
| `types.ts` | `PRD_SCHEMA_VERSION`, `PrdDocumentV1`, `SequenceDiagram`, `SequenceStep`, `PrdFlowDiagram`, `PrdSectionKey`, limits | Pure TypeScript, no runtime dependencies |
| `schema.ts` | `prdDocumentSchema`, `prdProposalToolInputSchema`, section schemas | Zod 4; strict objects; explicit min/max lengths and array counts |
| `validate.ts` | `validatePrdDocument(input)`, `normalizePrdDocument` (whitespace trim only), `formatPrdIssues` | Structural + semantic checks; returns all blocking issues (capped for model repair); never mutates invalid input |
| `diff.ts` | `diffPrdSections(previous, next)`, `changedSectionLabels` | Compares canonical top-level keys by deep equality; deterministic order |
| `sequence-layout.ts` | `layoutSequenceDiagram(diagram, options)` | Pure geometry; no DOM dependency; returns participant columns, positioned rows, block frames, total width/height |
| `markdown.ts` | `prdDocumentToMarkdown(document)`, `markdownFilename(title)`, `safeFence(content)` | Deterministic output; Mermaid serializers with escaping; safe fence sizing |
| `index.ts` | Re-exports everything | No side effects |

Dependencies: `zod`, `@wb/flow-core` (only for flow document types/validation). No React, Express, Drizzle, or Node-only modules.

### 5.2 `@wb/prd-assistant`

- **Prompt builders** — `buildPrdSystemPrompt()`, `buildPrdStateMessage({ projectTitle, currentDocument, hasDocument, currentRevision })`, `buildRepairHint(issues)`.
- **Mock generator** — `buildMockPrdDocument({ prompt, title })` returns a complete schema-valid document for `AI_PROVIDER=mock` and for E2E/unit fixtures. It adapts titles/labels to the user prompt while keeping fixed structure, IDs, and rich content covering every pillar.
- **No network or database access.** Depends on `@wb/prd-core` and `@wb/flow-core` (for valid embedded mock flow).
- Existing `@wb/flow-assistant` stays untouched; workflow mock behavior is unchanged.

## 6. API architecture

### 6.1 Router and middleware

- New router mounted at `/api/v1/prd-projects` after `requireAuth` and `apiRateLimit`, same as `/workspaces`.
- `originCheck` continues to guard all mutating `/api/v1/*` routes.
- JSON body parser: extend the existing chat-specific `16kb` rule to `POST /api/v1/prd-projects/:projectId/chat`; all other PRD endpoints use the existing `256kb` parser (actual payloads are tiny: create/rename/apply/discard).
- Errors use existing `AppError` codes (`NOT_FOUND`, `VALIDATION_ERROR`, `RATE_LIMITED`, `CHAT_IN_PROGRESS`, `DUPLICATE_MESSAGE`, `PROPOSAL_STALE`, `PROPOSAL_NOT_PENDING`, `PROPOSAL_INVALID`, `AI_PROVIDER_ERROR`, `INTERNAL_ERROR`). No new HTTP error codes are required.
- Every lookup is scoped by `owner_id = req.authUser.id` and `archived_at IS NULL`; nested proposals verify both project ownership and proposal project match.

### 6.2 Services

| Service | Responsibilities |
|---|---|
| `prd-project-service` | Create project + empty document + conversation in one transaction; list active projects with document stats; get detail with document, pending proposal, conversation id; rename; soft archive; enforce daily project creation limit |
| `prd-chat-service` | Validate request, burst/daily quota, idempotent user message insert, generation lock, history/current document loading, SSE streaming (mock or OpenAI), tool execution/validation/repair loop, auto-apply vs pending transaction, assistant message persistence, usage event, lock release |
| `prd-proposal-service` | Apply pending proposal at matching base revision in one transaction (document update, snapshot, proposal resolution, stale pending cleanup); discard idempotently; supersede helpers used by chat tool execution |

Shared helpers: `workflows` service patterns (`userIdOf`, `parseBody`, limiters, UTC day helpers, lock staleness) are reused directly rather than reimplemented. SSE framing helpers are extracted from `chat-service.ts` into `lib/sse.ts` with identical output; flow chat tests must confirm no protocol change.

### 6.3 AI orchestration

- Provider setup matches workflow chat: `createOpenAI({ apiKey, baseURL })` with `env.openaiModel` (default `gpt-4o`), or `env.aiProvider === "mock"` with the deterministic mock generator.
- Model call: `streamText` with system prompt + state message + bounded text history + current user text, one tool `proposePrdDocument`, `stopWhen: isStepCount(4)` and `prepareStep` disabling tools on the final repair step (at most three tool attempts: initial + up to two repairs).
- Tool `execute` performs:
  1. Schema parse via `prdProposalToolInputSchema` (already enforced by AI SDK; invalid input surfaces as a tool-input error so the model can retry).
  2. Normalization (trim/collapse whitespace only).
  3. `validatePrdDocument` (structure + semantics + embedded flow strict validation + limits).
  4. On failure before final step: return `{ status: "invalid", errors: [...] }` as tool output so the model sees compact, path-specific errors and retries in the same stream; on final failure mark assistant message error `AI_GENERATION_FAILED`, no persistence of document/proposal.
  5. On success: run transactional apply-or-propose and return `{ status, proposalId?, summary?, changedSections?, appliedRevision?, title? }` (plus signal for `data-proposal` event).
- `data-proposal` SSE event carries the resolved proposal payload; for first auto-apply it also carries the document DTO so the client can render immediately; for pending proposals it carries only proposal metadata.
- Usage event records model, status, token counts, latency, error code. It never records prompt, tool input, summary, or document content.
- Streaming timeout: `PRD_AI_TIMEOUT_MS`; generation lock with `PRD_AI_LOCK_STALE_MS`; client disconnect aborts upstream and releases lock; if first auto-apply already committed before abort, it remains (same behavior as flow first generation).

### 6.4 Validation layers

1. **Request body** — Zod route schemas (`clientMessageId` UUID, text 1–4000, title 1–80, baseRevision int ≥ 0).
2. **Model output** — `@wb/prd-core` schema + semantic validation + flow-core strict validation.
3. **Persistence** — database checks (shape, consistency, unique pending proposal).
4. **Apply** — re-run `validatePrdDocument` on the stored candidate before committing; failure returns `409 PROPOSAL_INVALID` and changes nothing (defensive against schema evolution or corrupt rows).
5. **Render** — web trust boundary: reader validates shape lightly before rendering; on failure shows safe fallback (nodes list) or not-found warning instead of crashing.

## 7. Web architecture

### 7.1 Routes and data loading

- `/prd`: client-rendered library view like `/dashboard`: protected by Next.js `clerkMiddleware` (`src/proxy.ts`), fetches session (`GET /api/v1/me` contract), redirects to `/login` on 401, loads `GET /api/v1/prd-projects`, renders cards and dialogs.
- `/prd/[projectId]`: client workspace loads `GET /api/v1/prd-projects/:id` (includes document, pending proposal) and `GET /api/v1/prd-projects/:id/conversation`; 404 shows not-found state.
- `/prd/[projectId]/print`: client print view loads project detail; renders print layout; calls `window.print()` when `autoprint=1` after fonts and diagrams are mounted.
- Dynamic document title (`document.title`) set to `{project.title} — PRD Docs`.

### 7.2 Client state (`usePrdWorkspaceStore`)

```ts
interface PrdWorkspaceState {
  project: PrdProjectDTO | null;
  document: PrdDocumentDTO | null;       // null when revision 0
  messages: PrdChatMessage[];
  proposals: Record<string, PrdProposalDTO>;
  pendingProposal: PrdProposalDTO | null;
  loading: boolean;
  notFound: boolean;
  loadError: string | null;
  streaming: boolean;
  generationStage: "idle" | "drafting" | "applying";
  abortController: AbortController | null;
  mobileChatOpen: boolean;
  // actions: load, sendMessage, stopStreaming, applyProposal, discardProposal,
  // renameProject, handleProposalEvent, reconcileFromServer, reset
}
```

- Server remains authoritative. SSE events update optimistic message state; on done or error, reconcile via project/conversation fetch if needed.
- Applying a proposal replaces `document` and `proposals[id]` from the response; marks any other pending proposal superseded locally and refreshes if mismatch.
- Store is instantiated per workspace page and reset on unmount/project change to avoid stale data across projects.

### 7.3 Chat streaming client

- New `apps/web/src/lib/api/prd-client.ts` implements `streamPrdChat({ projectId, text, clientMessageId, handlers, signal })` using the same fetch + SSE framing as existing `streamChat` (AI SDK UI message stream).
- Handles event types: `start`, `data-user`, text parts, tool parts (`tool-proposePrdDocument`), `data-proposal`, `data-assistant-done`, `data-assistant-error`.
- Validates `clientMessageId` generated via `crypto.randomUUID()` per send; disables composer while streaming; aborting calls `AbortController.abort()`.
- The existing flow chat client remains untouched; if shared wire parsing is extracted, flow-specific behavior is covered by regression tests.

### 7.4 Document rendering

- **Reader composition** — one section component per canonical key, mapped in fixed order. Text is always React-escaped; markdown-style inline formatting is not interpreted in generated fields (plain text with preserved paragraphs). Assistant prose uses the existing restricted markdown renderer.
- **Sequence diagrams** — `layoutSequenceDiagram` runs client-side from validated structured data (memoized per diagram); `SequenceDiagramSvg` renders pure SVG; `SequenceStepsList` renders the accessible alternative. Print route uses the same SVG.
- **Flow diagrams** — interactive cards use local `ReactFlowProvider` with read-only props, `layoutFlow` positions, custom read-only node type, and fit-view. No dependency on workspace store, editing, or playback.
- **Print flow diagrams** — `FlowDiagramSvg` renders static SVG from `layoutFlow` document positions/edges with numbered nodes and a legend. It shares data but not React Flow DOM, so print never depends on canvas measurement.
- **Performance** — memoize section components on document revision; lazy-load diagram cards below the fold is optional; keep initial render synchronous because documents are bounded (< 64 KB).

### 7.5 Export

- Markdown: `prdDocumentToMarkdown(document)` from `@wb/prd-core` → `Blob` (`text/markdown;charset=utf-8`) → anchor download → revoke URL after 15 s.
- Print: navigation to `/prd/[projectId]/print?autoprint=1`; print CSS hides interactive chrome and applies page-break rules. No document mutation is involved.

## 8. Key request flows

### 8.1 Create project and generate first document

```mermaid
sequenceDiagram
    actor User
    participant Web as Next.js web
    participant API as Express API
    participant DB as PostgreSQL
    participant AI as OpenAI GPT-4o

    User->>Web: Click New PRD
    Web->>API: POST /api/v1/prd-projects {}
    API->>DB: TX insert project, empty doc (rev 0), conversation
    DB-->>API: rows
    API-->>Web: 201 { project, document: null, conversation }
    Web->>User: /prd/:id workspace (empty state)
    User->>Web: Prompt idea
    Web->>API: POST /:id/chat { clientMessageId, text }
    API->>DB: Check quotas, insert user message, acquire lock
    API->>AI: streamText(prompt + history, tool proposePrdDocument)
    AI-->>API: text deltas + tool call(PrdDocumentV1)
    API->>API: Schema + semantic + flow validation
    alt First valid document, revision 0
        API->>DB: TX update doc rev 1, snapshot, applied proposal, title if default
        API-->>Web: SSE tool output + data-proposal {applied:true, document}
    end
    API-->>Web: data-assistant-done, release lock, usage event
    Web->>User: Render document, applied card, toast
```

### 8.2 Follow-up revision

```mermaid
sequenceDiagram
    participant Web
    participant API
    participant DB
    participant AI
    Web->>API: POST /:id/chat "Add refund flow"
    API->>AI: current revision + current document JSON + recent history
    AI-->>API: tool call with full candidate document
    API->>API: Validate candidate
    API->>DB: TX supersede old pending, insert pending proposal (base_revision = current)
    API-->>Web: SSE data-proposal {applied:false, proposal}
    Web->>User: Pending proposal card (document unchanged)
    User->>Web: Apply
    Web->>API: POST /:id/proposals/:pid/apply { baseRevision }
    API->>DB: TX lock doc, check rev, validate candidate, update doc rev+1, snapshot, resolve proposal
    API-->>Web: 200 { document, proposal }
    Web->>User: Reader updates, toast
```

### 8.3 Export

```mermaid
flowchart LR
    A[Reader with applied doc] -->|Download Markdown| M[prdDocumentToMarkdown]
    M --> B[Blob URL download]
    A -->|Print / Save PDF| C[/prd/:id/print?autoprint=1]
    C --> D[Fetch project detail]
    D --> E[Render print layout + static diagrams]
    E --> F[window.print after fonts ready]
    F --> G[Browser Save as PDF]
```

## 9. State ownership and consistency

| State | Owner | Notes |
|---|---|---|
| Project metadata, title | PostgreSQL | Optimistic UI rename; server returns canonical title |
| Applied document + revision | PostgreSQL | Single writer path: auto-apply or proposal apply; transaction + row lock |
| Document versions | PostgreSQL | Immutable snapshots; no UI in MVP |
| Conversation + messages | PostgreSQL | Server-loaded history; client sends only newest message |
| Pending proposal | PostgreSQL | Unique partial index enforces at most one; newer supersedes older in the same transaction |
| Generation lock | PostgreSQL (`prd_projects.ai_generation_started_at`) | Conditional acquisition; stale after `PRD_AI_LOCK_STALE_MS` |
| Burst limits | In-process sliding window | Same pattern as flow chat; single API instance assumption for MVP |
| Daily quotas | PostgreSQL | `prd_ai_usage_events` and project `created_at` counts |
| Chat streaming state | Client store | Reconciled from server after completion/error |
| Export output | Client memory | Never persisted server-side |

**Concurrency rules**

- Apply transaction locks the project/document row (`SELECT ... FOR UPDATE`) before checking `base_revision` and proposal status; revision increment, snapshot insert, and proposal resolution commit atomically.
- If `base_revision !== current revision` or request `baseRevision !== proposal.base_revision` → `409 PROPOSAL_STALE`, no writes.
- Re-applying an applied proposal returns `409 PROPOSAL_NOT_PENDING` with `details.status` and `appliedRevision`; client refreshes and displays actual state.
- A chat generation that finishes after another request changed the revision cannot happen while the project lock is active for mutations; if the doc revision changed before proposal persistence, the proposal transaction uses the current revision and computed diff against current doc to avoid stale base (only apply can change revision, and it does not require the chat lock, so this case is possible: proposal created from candidate against old doc after an apply). Mitigation: inside the proposal transaction, read currentRevision; if it differs from the revision used in the prompt, re-validate candidate and compute `changed_sections` against currentRevision, store `base_revision = currentRevision`; if candidate equals current document → return unchanged. This keeps proposals applicable to the state they will be reviewed against. (Apply only changes document, not model context mid-stream; drift handled deterministically.)

## 10. Failure modes and degradation

| Failure | Detection | Behavior |
|---|---|---|
| OpenAI timeout | `PRD_AI_TIMEOUT_MS` timer aborts fetch | Assistant error row, no proposal/doc change, lock released, usage recorded with error |
| Provider error mid-stream | stream error chunk / exception | Same as timeout; partial assistant text may be persisted with error status |
| Invalid tool input or semantic failure | Zod parse or `validatePrdDocument` | Tool returns compact errors; model repairs once; final failure marks `AI_GENERATION_FAILED`, no persistence |
| OpenAI model returns no tool call when change required | Finish with text only after prompt requiring change | If no valid proposal and prompt clearly requested creation/update, mark error `AI_GENERATION_FAILED`; if user asked a question, text answer is valid. First generation with no proposal is always an error |
| Client disconnect | `res.close` | Abort upstream; release lock; persist cancelled/partial assistant state; auto-apply already committed remains |
| Process crash during generation | Stale lock on next request | Lock older than `PRD_AI_LOCK_STALE_MS` may be taken over |
| Apply race / stale | Row lock + revision check | `409 PROPOSAL_STALE`, no mutation |
| Database unavailable | Query error | Existing `SERVICE_UNAVAILABLE` / error envelope behavior; no partial state |
| Export failure (fonts/diagram issue) | Client error | Toast; reader remains usable; Markdown export independent of DOM |
| Corrupt stored document | Render/apply validation | Render shows safe fallback/warning; apply rejects `PROPOSAL_INVALID` |

## 11. Security and observability touchpoints

- Same-origin only; no CORS headers; Clerk session cookies (`SameSite=Lax`, `Secure` in production); `originCheck` on mutations; Clerk hosts auth and the app exposes no `/api/auth/*` routes (`/__clerk/*` stays on Next.js).
- Owner-scoped queries on every route; archived projects behave as `404`.
- No raw HTML rendering; no external URL fetch from document content; commands render as text.
- Logs: `requestId`, `projectId`, `proposalId`, `model`, `status`, `errorCode`, token counts, latency, issue counts/paths (non-content). Never prompts, message text, document JSON, summaries, commands, titles, cookies, or secrets.
- Metrics derived from usage events and logs: generation volume, success/error/cancel rate, invalid-tool rate, repair success, generation latency, token usage, apply/discard counts, stale conflicts, lock timeouts.
- Existing health endpoints unchanged; no new dependencies to check.

## 12. Scaling path (post-MVP triggers)

- If generation latency/limits become a bottleneck: split generation into staged outline + section calls or a background job with polling/SSE resume; introduce a queue and resumable stream storage.
- If API runs multiple instances: move sliding-window burst limiter to PostgreSQL/Redis-backed store; keep DB-backed daily quotas and locks.
- If documents grow beyond single-call output limits: move to patch-based section proposals with explicit merge validation; versioned schema migration path via `PRD_SCHEMA_VERSION`.
- If realtime collaboration is added: replace proposal-only writes with CRDT/OT or per-section editing and server-side merge conflict handling.
- If server-side PDF/DOCX is required: add a sandboxed render worker from the canonical document, not from arbitrary HTML.

All of these are explicitly out of MVP; the current design keeps canonical structured data so each path is possible without re-architecting storage.
