# 05 — API Contracts

## 1. Conventions

- Base path: `/api/v1/prd-projects`. All endpoints are same-origin JSON unless noted as SSE.
- Authentication: Clerk session cookie verified by Express `clerkMiddleware` + `getAuth`. Missing/invalid session or unknown Clerk user → `401 UNAUTHENTICATED`; Clerk keys not configured in non-production → `503 SERVICE_UNAVAILABLE`.
- Ownership: every project lookup joins the resolved Clerk user (`req.authUser.id`) and `archived_at IS NULL`. Missing, archived, or other-user resources → `404 NOT_FOUND`.
- Mutating requests (`POST`, `PATCH`, `PUT`, `DELETE`) require `Origin: {APP_ORIGIN}` enforced by existing middleware; missing/mismatched origin → `403 ORIGIN_REJECTED`.
- Request bodies are JSON objects validated by strict Zod schemas; unknown fields are rejected. Chat requests use a `16kb` parser; other PRD endpoints use the existing `256kb` parser.
- Responses use ISO-8601 UTC timestamps. Authenticated API responses are `Cache-Control: no-store`.
- Error envelope matches the existing API:

```json
{
  "error": {
    "code": "PROPOSAL_STALE",
    "message": "This proposal was generated from an older document revision. Ask again for an updated proposal.",
    "details": { "currentRevision": 3 },
    "requestId": "req_01J..."
  }
}
```

- The client never sends document content, transcripts, tool arguments, or revision history. It only sends the newest message, titles, IDs, and base revisions.
- Model-generated document content is returned only after server validation. Streaming tool parts never include the full candidate document; only the summary and tool output are sent. The applied document is returned when it becomes current.

## 2. Endpoint summary

| Method | Path | Purpose | Auth |
|---|---|---|---|
| `GET` | `/api/v1/prd-projects` | List owner's active projects with summary stats | Session |
| `POST` | `/api/v1/prd-projects` | Create a project with empty document and conversation | Session + Owner + Origin |
| `GET` | `/api/v1/prd-projects/:projectId` | Project detail: metadata, current document, pending proposal, conversation id | Owner |
| `PATCH` | `/api/v1/prd-projects/:projectId` | Rename project | Owner + Origin |
| `DELETE` | `/api/v1/prd-projects/:projectId` | Archive project | Owner + Origin |
| `GET` | `/api/v1/prd-projects/:projectId/conversation` | Messages and proposals for hydration | Owner |
| `POST` | `/api/v1/prd-projects/:projectId/chat` | Send a message and stream assistant response (SSE) | Owner + Origin |
| `POST` | `/api/v1/prd-projects/:projectId/proposals/:proposalId/apply` | Apply a pending proposal atomically | Owner + Origin |
| `POST` | `/api/v1/prd-projects/:projectId/proposals/:proposalId/discard` | Discard a pending proposal | Owner + Origin |

No endpoint accepts a document body for writes. No public/share endpoints exist. `GET /api/v1/me`, auth routes, and health endpoints are unchanged.

## 3. Shared DTO shapes

### 3.1 Project DTOs

```ts
interface PrdProjectDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface PrdProjectStatsDTO {
  sequenceDiagrams: number;
  flowDiagrams: number;
  implementationPhases: number;
  tasks: number;
  lifecyclePhases: number;
}

interface PrdProjectSummaryDTO extends PrdProjectDTO {
  hasDocument: boolean;
  revision: number;              // 0 when no document
  stats: PrdProjectStatsDTO | null; // null when no document
}
```

### 3.2 Document DTO

```ts
interface PrdDocumentDTO {
  document: PrdDocumentV1;       // canonical schema; see Doc 06
  revision: number;              // >= 1
  updatedAt: string;
}
```

### 3.3 Proposal DTO

```ts
type PrdProposalStatus = "pending" | "applied" | "discarded" | "superseded";

interface PrdProposalDTO {
  id: string;
  status: PrdProposalStatus;
  summary: string;
  baseRevision: number;
  appliedRevision: number | null;
  changedSections: PrdSectionKey[];   // ordered canonical top-level keys
  createdAt: string;
  resolvedAt: string | null;
}
```

`changedSections` labels are resolved on the client from `@wb/prd-core` (`changedSectionLabels`), so API and UI stay aligned.

### 3.4 Chat message DTOs

```ts
type PrdChatMessagePart =
  | { type: "text"; text: string }
  | {
      type: "tool-proposePrdDocument";
      toolCallId: string;
      state: "input-streaming" | "input-available" | "output-available" | "output-error";
      input?: { summary?: string };          // sanitized; never includes document
      output?: PrdProposalToolOutput;
    };

interface PrdChatMessageDTO {
  id: string;
  role: "user" | "assistant";
  parts: PrdChatMessagePart[];
  metadata: {
    status: "streaming" | "complete" | "error" | "cancelled";
    createdAt: string;
    errorCode: string | null;
    clientMessageId?: string;
  };
}

interface PrdProposalToolOutput {
  status: "applied" | "pending" | "unchanged" | "invalid";
  proposalId?: string;
  appliedRevision?: number;
  summary?: string;
  changedSections?: PrdSectionKey[];
  errors?: Array<{ path: string; message: string }>; // status "invalid" only
}
```

`status: "invalid"` outputs are transient repair signals inside a streaming turn; if a later repair succeeds, the assistant message contains the final valid tool output and the proposal. Stored history never exposes full candidate documents inside message parts; candidates live only in `prd_proposals` and are returned as applied documents.

### 3.5 Proposal resolved SSE payload

```ts
interface PrdProposalResolvedPayload {
  proposal: PrdProposalDTO;
  applied: boolean;
  document?: PrdDocumentDTO; // present only when applied === true
  title?: string;            // present when auto-apply changed the default project title
}
```

## 4. Endpoint details

### 4.1 `GET /api/v1/prd-projects`

Returns the session owner's active projects, newest `updatedAt` first.

**Response `200`**

```json
{
  "projects": [
    {
      "id": "3c7a9d9e-6f9e-4b2a-9a5e-1f3d2c4b5a60",
      "title": "BarberHub",
      "hasDocument": true,
      "revision": 2,
      "stats": {
        "sequenceDiagrams": 2,
        "flowDiagrams": 2,
        "implementationPhases": 5,
        "tasks": 19,
        "lifecyclePhases": 8
      },
      "createdAt": "2026-12-25T08:10:00.000Z",
      "updatedAt": "2026-12-25T08:42:13.000Z"
    }
  ]
}
```

Empty list returns `{ "projects": [] }`. Invalid stored document stats are computed defensively and never throw; malformed docs yield zero counts/null stats as appropriate.

### 4.2 `POST /api/v1/prd-projects`

Creates a project, empty document row at revision `0`, and a conversation in one transaction.

**Request**

```json
{ "title": "BarberHub" }
```

| Field | Rules |
|---|---|
| `title` | Optional; trimmed 1–80 characters. Omitted/empty → `Untitled PRD`. |

**Response `201`**

```json
{
  "project": {
    "id": "3c7a9d9e-6f9e-4b2a-9a5e-1f3d2c4b5a60",
    "title": "BarberHub",
    "createdAt": "2026-12-25T08:10:00.000Z",
    "updatedAt": "2026-12-25T08:10:00.000Z"
  },
  "document": null,
  "conversation": { "id": "b8f7f2a1-0c0e-4c6e-8c0c-6a3f6f9e2d11" }
}
```

**Errors**

- `422 VALIDATION_ERROR` — title too long/blank after trimming or unknown fields.
- `429 RATE_LIMITED` — daily project creation limit reached. `details: { quota: "prd_projects", limit, retryAfterSeconds }`, `Retry-After` header set.

Daily limit default: `PRD_DAILY_PROJECT_LIMIT=20`, counted per user per UTC day using `prd_projects.created_at`, including archived projects.

### 4.3 `GET /api/v1/prd-projects/:projectId`

Returns the project workspace bootstrap payload.

**Response `200`**

```json
{
  "project": {
    "id": "3c7a9d9e-6f9e-4b2a-9a5e-1f3d2c4b5a60",
    "title": "BarberHub",
    "createdAt": "2026-12-25T08:10:00.000Z",
    "updatedAt": "2026-12-25T08:42:13.000Z"
  },
  "document": {
    "document": { "schemaVersion": 1, "meta": { "title": "BarberHub" } },
    "revision": 2,
    "updatedAt": "2026-12-25T08:42:13.000Z"
  },
  "conversation": { "id": "b8f7f2a1-0c0e-4c6e-8c0c-6a3f6f9e2d11" },
  "pendingProposal": {
    "id": "e2a5e6f0-6a4a-4d9b-b6e0-7f8e9a0b1c2d",
    "status": "pending",
    "summary": "Adds a deposit payment flow and refund handling.",
    "baseRevision": 2,
    "appliedRevision": null,
    "changedSections": ["scope", "functionalRequirements", "sequenceDiagrams", "flowDiagrams", "implementationPlan"],
    "createdAt": "2026-12-25T08:41:00.000Z",
    "resolvedAt": null
  }
}
```

- When revision is `0`, `document` is `null` and `pendingProposal` is `null`.
- `pendingProposal` is the single pending proposal if one exists, else `null`.
- The document example is abbreviated; the real payload carries the complete validated `PrdDocumentV1`.
- The service re-validates the stored document when loading. If the stored JSONB fails current validation (defensive), log a safe error and return `500 INTERNAL_ERROR` rather than unvalidated content.

### 4.4 `PATCH /api/v1/prd-projects/:projectId`

**Request:** `{ "title": "BarberHub MVP" }` — strict, trimmed 1–80 characters.

**Response `200`:** `{ "project": PrdProjectDTO }` with updated `updatedAt`.

**Errors:** `404 NOT_FOUND`, `422 VALIDATION_ERROR`.

Rename never affects `meta.title` inside the document in MVP; project title and document title may diverge. The document title remains the generated title used for export filenames; the UI cover shows `meta.title`. (See open question OQ-PRD-08 in Doc 12.)

### 4.5 `DELETE /api/v1/prd-projects/:projectId`

Soft-archives the project (`archived_at = now()`, `updated_at = now()`). Pending proposals remain in storage but become inaccessible.

**Response `204`** (no body). Repeating on an already archived project returns `404 NOT_FOUND`.

### 4.6 `GET /api/v1/prd-projects/:projectId/conversation`

**Query parameters**

| Param | Rules |
|---|---|
| `limit` | Optional integer 1–200, default 100. Returns the most recent `limit` messages, ordered oldest → newest. |

**Response `200`**

```json
{
  "conversation": {
    "id": "b8f7f2a1-0c0e-4c6e-8c0c-6a3f6f9e2d11",
    "createdAt": "2026-12-25T08:10:00.000Z",
    "updatedAt": "2026-12-25T08:42:13.000Z"
  },
  "messages": [
    {
      "id": "8f0a4d2e-5b5c-4c2e-9a8b-2c6d7e8f9a01",
      "role": "user",
      "parts": [{ "type": "text", "text": "A booking app for barbershops with deposits and reminders." }],
      "metadata": {
        "status": "complete",
        "createdAt": "2026-12-25T08:11:00.000Z",
        "errorCode": null,
        "clientMessageId": "44e2a7b8-3a32-4f7e-9d8e-55e7f2a1c003"
      }
    },
    {
      "id": "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      "role": "assistant",
      "parts": [
        { "type": "text", "text": "I created a complete MVP planning package for BarberHub." },
        {
          "type": "tool-proposePrdDocument",
          "toolCallId": "call_9f8e7d6c",
          "state": "output-available",
          "input": { "summary": "Initial complete PRD package for BarberHub." },
          "output": { "status": "applied", "proposalId": "d1c2b3a4-...", "appliedRevision": 1 }
        }
      ],
      "metadata": {
        "status": "complete",
        "createdAt": "2026-12-25T08:11:02.000Z",
        "errorCode": null
      }
    }
  ],
  "proposals": [
    {
      "id": "d1c2b3a4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "status": "applied",
      "summary": "Initial complete PRD package for BarberHub.",
      "baseRevision": 0,
      "appliedRevision": 1,
      "changedSections": ["overview", "personas", "scope", "userStories", "functionalRequirements", "nonFunctionalRequirements", "successMetrics", "architecture", "sequenceDiagrams", "flowDiagrams", "implementationPlan", "technicalLifecycle", "risks"],
      "createdAt": "2026-12-25T08:11:02.000Z",
      "resolvedAt": "2026-12-25T08:11:02.000Z"
    }
  ]
}
```

- `proposals` returns up to the 50 most recent proposals for the project (newest first) so the client can reconcile card status after reload or stale errors.
- `messages` are sanitized: tool inputs never include the full candidate document.
- Tool parts in stored messages may include transient `"invalid"` outputs only if part of a failed turn; UI ignores tool outputs not linked to a proposal in `proposals`.
- Archived/other-user project → `404`.

### 4.7 `POST /api/v1/prd-projects/:projectId/chat`

Sends one user message and streams the assistant response using the AI SDK UI message stream protocol—same framing and event naming as workflow chat, with PRD-specific tool name and payloads.

**Request**

```http
POST /api/v1/prd-projects/3c7a9d9e-6f9e-4b2a-9a5e-1f3d2c4b5a60/chat
Content-Type: application/json
Accept: text/event-stream
Origin: http://localhost:3000

{
  "clientMessageId": "5b7e9d1a-2c3f-4a6b-8d9e-0f1a2b3c4d5e",
  "text": "Add a Stripe deposit and an admin refund flow."
}
```

| Field | Rules |
|---|---|
| `clientMessageId` | UUID generated per send attempt by the client |
| `text` | String, trimmed, 1–4,000 Unicode code points |

**Pre-stream checks (JSON error response if any fail)**

1. Session/auth and owner + active project (`401` / `404`).
2. Origin (`403`, middleware).
3. Body size (`413`) and strict schema validation (`422`).
4. Burst limit (`429 RATE_LIMITED`, `details.quota = "prd_chat_burst"`, `retryAfterSeconds`, `Retry-After` header).
5. Daily AI quota (`429 RATE_LIMITED`, `details.quota = "prd_chat_daily"`, `limit`, `retryAfterSeconds`).
6. Duplicate `clientMessageId`:
   - If a generation is active for this project → `409 CHAT_IN_PROGRESS` (`details.retryAfterSeconds` optional).
   - Else if the user message already exists → `409 DUPLICATE_MESSAGE` (`details.code = "DUPLICATE_MESSAGE"`), prompting the client to reload the transcript.
7. Acquire generation lock on `prd_projects.ai_generation_started_at` using the stale rule. If another request holds a fresh lock → `409 CHAT_IN_PROGRESS` with `details.retryAfterSeconds`.
8. Insert user message (idempotent index) and assistant placeholder, load current document, last 8 text messages for model context, and the current pending proposal summary if any.

**Limits (env-driven defaults)**

| Limit | Default | Env |
|---|---|---|
| Burst | 3 messages / minute / user | `PRD_CHAT_BURST_PER_MINUTE` |
| Daily AI turns | 20 / UTC day / user (all `prd_ai_usage_events`) | `PRD_AI_DAILY_CHAT_LIMIT` |
| Model output tokens | 12,000 | `PRD_AI_MAX_OUTPUT_TOKENS` |
| Generation timeout | 120,000 ms | `PRD_AI_TIMEOUT_MS` |
| Lock stale | 300,000 ms (`> timeout` required) | `PRD_AI_LOCK_STALE_MS` |
| Model context history | Last 8 messages with non-empty `text_content` | code constant |
| Current document context | Serialized JSON ≤ 64 KB (same cap as validation) | code constant |

**Streaming response**

- Status `200`, `Content-Type: text/event-stream; charset=utf-8`, headers:
  - `Cache-Control: no-cache, no-transform`
  - `Connection: keep-alive`
  - `X-Accel-Buffering: no`
  - `X-Request-Id: <id>`
  - `x-vercel-ai-ui-message-stream: v1`
- Event sequence (representative):

```text
data: {"type":"start","messageId":"1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f"}
data: {"type":"data-user","data":{"message":{...}}}
data: {"type":"text-start","id":"txt-1"}
data: {"type":"text-delta","id":"txt-1","delta":"I drafted a revised package..."}
data: {"type":"text-end","id":"txt-1"}
data: {"type":"tool-input-start","toolCallId":"call_1","toolName":"proposePrdDocument"}
data: {"type":"tool-input-available","toolCallId":"call_1","toolName":"proposePrdDocument","input":{"summary":"Adds Stripe deposits and admin refunds."}}
data: {"type":"tool-output-available","toolCallId":"call_1","output":{"status":"pending","proposalId":"e2a5e6f0-...","summary":"Adds Stripe deposits and admin refunds.","changedSections":["scope","functionalRequirements","sequenceDiagrams","flowDiagrams","implementationPlan","risks"]}}
data: {"type":"data-proposal","data":{"proposal":{...},"applied":false}}
data: {"type":"data-assistant-done","data":{"message":{...},"proposal":{...},"applied":false}}
```

- `tool-input-available.input` is **sanitized** to `{ summary }`; the full generated document is consumed server-side and never streamed as an input part. `tool-input-error` omits raw invalid input.
- On first-generation auto-apply:

```json
{
  "type": "data-proposal",
  "data": {
    "proposal": {
      "id": "d1c2b3a4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "status": "applied",
      "summary": "Initial complete PRD package for BarberHub.",
      "baseRevision": 0,
      "appliedRevision": 1,
      "changedSections": ["overview", "personas", "scope", "userStories", "functionalRequirements", "nonFunctionalRequirements", "successMetrics", "architecture", "sequenceDiagrams", "flowDiagrams", "implementationPlan", "technicalLifecycle", "risks"],
      "createdAt": "2026-12-25T08:11:02.000Z",
      "resolvedAt": "2026-12-25T08:11:02.000Z"
    },
    "applied": true,
    "document": {
      "document": { "schemaVersion": 1 },
      "revision": 1,
      "updatedAt": "2026-12-25T08:11:02.000Z"
    },
    "title": "BarberHub"
  }
}
```

- `title` is included only if auto-apply changed the default project title.
- For a `"unchanged"` tool result, no `data-proposal` event is sent; the final tool output and assistant text are delivered, and `data-assistant-done` includes no proposal.
- For invalid output that fails after repair, no `data-proposal` is sent; the assistant message is persisted with `status = "error"`, `errorCode = "AI_GENERATION_FAILED"`, and the stream ends with `data-assistant-error`:

```json
{
  "type": "data-assistant-error",
  "data": {
    "message": { "...": "assistant message DTO or null" },
    "code": "AI_GENERATION_FAILED",
    "errorText": "The assistant couldn't finish a valid planning document. Your previous document is unchanged. Try again."
  }
}
```

- Provider/timeout failures after headers: `data-assistant-error` with `code: "AI_PROVIDER_ERROR"` (or `AI_GENERATION_FAILED` for valid-format failure) and generic `errorText`.
- If the provider fails before headers (e.g., setup validation/quota or immediate provider failure), a normal JSON error envelope is returned when possible; otherwise the stream error event is sent.
- Client cancellation aborts the request; server aborts upstream, releases lock, and persists `status = "cancelled"` if parts exist. If the first auto-apply already committed before cancellation, it remains applied (documented in Doc 02).
- `data-assistant-done` always closes a non-error stream: `{ "message": PrdChatMessageDTO, "proposal"?: PrdProposalDTO, "applied"?: boolean }`.

**Client contract**

- Hydrate from `GET /:id` and `GET /:id/conversation`.
- Send only `{ clientMessageId, text }`; parse SSE into the store; handle `data-proposal` by updating `document` (if provided), `proposals`, and `pendingProposal`; after done/error reconcile via `GET /:id` (and conversation if message mismatch).
- Not supported in MVP: editing prior messages, regenerating an assistant message, resuming an interrupted stream, concurrent generations, client-supplied document context.

### 4.8 `POST /api/v1/prd-projects/:projectId/proposals/:proposalId/apply`

Applies a pending proposal atomically.

**Request**

```json
{ "baseRevision": 2 }
```

| Field | Rules |
|---|---|
| `baseRevision` | Integer ≥ 0; must equal both the stored proposal's `baseRevision` and the current document revision |

**Response `200`**

```json
{
  "document": {
    "document": { "schemaVersion": 1, "meta": { "title": "BarberHub" } },
    "revision": 3,
    "updatedAt": "2026-12-25T08:45:30.000Z"
  },
  "proposal": {
    "id": "e2a5e6f0-6a4a-4d9b-b6e0-7f8e9a0b1c2d",
    "status": "applied",
    "summary": "Adds a deposit payment flow and refund handling.",
    "baseRevision": 2,
    "appliedRevision": 3,
    "changedSections": ["scope", "functionalRequirements", "sequenceDiagrams", "flowDiagrams", "implementationPlan"],
    "createdAt": "2026-12-25T08:41:00.000Z",
    "resolvedAt": "2026-12-25T08:45:30.000Z"
  }
}
```

**Errors**

- `404 NOT_FOUND` — project missing/archived/not owned, proposal missing, or proposal belongs to another project.
- `409 PROPOSAL_STALE` — request `baseRevision` ≠ proposal `baseRevision`, or current document revision ≠ proposal `baseRevision`. `details: { currentRevision }`. No writes.
- `409 PROPOSAL_NOT_PENDING` — proposal already applied, discarded, or superseded. `details: { status, appliedRevision }`. No writes.
- `409 PROPOSAL_INVALID` — stored candidate fails `validatePrdDocument` at apply time. `details: { issues: [{ path, message }] }` capped at 10. No writes; logged safely.
- `422 VALIDATION_ERROR` — invalid body.
- Database unavailable → existing `503 SERVICE_UNAVAILABLE`.

Atomicity: row locks on proposal and document; revision increment, snapshot insert, proposal resolution, and project timestamp update commit together. A failed or concurrent second apply cannot increment revision twice.

### 4.9 `POST /api/v1/prd-projects/:projectId/proposals/:proposalId/discard`

**Request:** no body or `{}`.

**Response `200`**

```json
{
  "proposal": {
    "id": "e2a5e6f0-6a4a-4d9b-b6e0-7f8e9a0b1c2d",
    "status": "discarded",
    "summary": "Adds a deposit payment flow and refund handling.",
    "baseRevision": 2,
    "appliedRevision": null,
    "changedSections": ["scope", "functionalRequirements"],
    "createdAt": "2026-12-25T08:41:00.000Z",
    "resolvedAt": "2026-12-25T08:46:02.000Z"
  }
}
```

**Behavior**

- Pending → discarded, `resolved_at = now()`, `resolved_by = owner`.
- Already discarded → `200` with existing proposal (idempotent).
- Applied or superseded → `409 PROPOSAL_NOT_PENDING` with `details.status` and `details.appliedRevision`.
- Missing/not owned/wrong project → `404 NOT_FOUND`.

## 5. Error reference

| HTTP | Code | When |
|---|---|---|
| 401 | `UNAUTHENTICATED` | No valid session |
| 403 | `ORIGIN_REJECTED` | Missing/mismatched `Origin` on mutation |
| 404 | `NOT_FOUND` | Project, proposal, or message context missing/archived/not owned |
| 409 | `CHAT_IN_PROGRESS` | A generation lock is active or duplicate send while streaming |
| 409 | `DUPLICATE_MESSAGE` | `clientMessageId` already persisted and no active generation |
| 409 | `PROPOSAL_STALE` | Proposal base revision no longer matches current revision/request |
| 409 | `PROPOSAL_NOT_PENDING` | Proposal already applied/discarded/superseded |
| 409 | `PROPOSAL_INVALID` | Stored candidate failed validation at apply time |
| 413 | `PAYLOAD_TOO_LARGE` | Request body exceeds parser limit |
| 422 | `VALIDATION_ERROR` | Invalid body/query (`details.issues` safe fields only) |
| 429 | `RATE_LIMITED` | Burst, daily AI quota, or daily project limit; includes quota details and `Retry-After` where applicable |
| 502 | `AI_PROVIDER_ERROR` | Provider failure before streaming could start |
| 503 | `SERVICE_UNAVAILABLE` | Database unavailable |
| 500 | `INTERNAL_ERROR` | Unexpected server error (generic message only) |

Stream-only error codes inside `data-assistant-error` / message `errorCode`: `AI_PROVIDER_ERROR`, `AI_GENERATION_FAILED`, `INTERNAL_ERROR`. These are assistant message codes, not new HTTP envelope codes.

## 6. Limits summary

| Item | Limit |
|---|---|
| Chat message | 1–4,000 trimmed Unicode code points |
| Project title | 1–80 trimmed Unicode code points |
| Chat request body | 16 KB (parser) |
| Other PRD request bodies | 256 KB (parser); payloads expected < 1 KB |
| Proposal summary | 1–600 characters |
| Document JSON | ≤ 64 KB serialized; budgets in Doc 06 |
| Projects per user per UTC day | 20 (`PRD_DAILY_PROJECT_LIMIT`) |
| PRD chat burst | 3 / minute / user (`PRD_CHAT_BURST_PER_MINUTE`) |
| PRD AI turns per UTC day | 20 (`PRD_AI_DAILY_CHAT_LIMIT`) |
| Model output tokens | 12,000 (`PRD_AI_MAX_OUTPUT_TOKENS`) |
| Generation timeout | 120 s (`PRD_AI_TIMEOUT_MS`) |
| Lock stale | 300 s (`PRD_AI_LOCK_STALE_MS`) |
| Conversation page | 1–200 messages (default 100) |
| Proposals returned on hydrate | 50 most recent |
| Model history | Last 8 text messages |
| Global API burst | Existing `API_BURST_PER_MINUTE` unchanged |

`429` responses set `Retry-After` seconds; daily quota reset uses UTC midnight; burst reset uses the in-process sliding window retry value.

## 7. Caching and headers

- All PRD API responses: `Cache-Control: no-store` (via existing authenticated API conventions). No ETag or conditional GET.
- SSE responses use the no-cache/no-transform headers listed in 4.7.
- No CORS headers are added; no cross-origin access.
- Security headers remain from existing middleware (`securityHeaders`).
- No public CDN caching; exports are generated locally in the browser.

## 8. Contract change process

- `@wb/prd-core` types/Zod schemas are the single source of contract; API DTO types in `apps/api/src/lib/dto/prd-dto.ts` and web types in `apps/web/src/lib/api/prd-types.ts` must be updated in the same change.
- Any change to request/response fields, error codes, status transitions, or limits updates this document and the database design/DDL if relevant.
- Adding a required document field requires bumping `PRD_SCHEMA_VERSION` and defining migration/normalization behavior for stored documents before enabling new generation. MVP has only version `1`.
- Existing workflow endpoints and DTOs are unaffected; new client types are separate (`prd-types.ts`) to avoid coupling.
