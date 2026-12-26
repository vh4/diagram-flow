# 05 — API Contracts

## 1. Conventions

- **Public base:** `https://{app-origin}`. Browser API calls are relative: `/api/v1/...`. Hosted authentication UI is at `/login` and `/sign-up`.
- **Resource API prefix:** `/api/v1`. Authentication is hosted by Clerk; the app exposes no `/api/auth/*` endpoints.
- **Content type:** `application/json; charset=utf-8` for REST; the chat endpoint responds with the AI SDK UI message stream (`text/event-stream`).
- **Authentication:** Clerk session cookie, set by Clerk and sent automatically by the browser to the same-origin API (proxied to Express). Express verifies it with `clerkMiddleware` + `getAuth`. No bearer tokens in MVP.
- **Identifiers:** UUID strings for app resources; Clerk text user IDs (`user_…`) for users, mirrored into the local `"user"` table.
- **Timestamps:** ISO-8601 UTC strings (for example `2026-12-24T09:30:00.000Z`).
- **Request IDs:** every response carries `X-Request-Id`; error bodies include it.
- **Validation:** Zod schemas from `packages/contracts` and `packages/flow-core` validate every request body, path param, and query param. Unknown top-level fields in request bodies are rejected (`.strict()`).
- **Authorization:** every resource handler resolves `req.authUser` from the Clerk session, then loads the resource with `owner_id = req.authUser.id` and `archived_at IS NULL`. Non-owned or missing resources return `404 NOT_FOUND`.
- **JSON serialization:** fields are camelCase. `null` is explicit; omitted optional fields mean “not set”.

## 2. Error envelope

All non-streaming errors use one shape:

```json
{
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "The diagram changed since it was loaded. Reload before saving again.",
    "details": { "currentRevision": 7 },
    "requestId": "req_01JHF8Z3M9VQ2D6Y7B1K4C5N0P"
  }
}
```

`message` is safe to show to users. `details` is optional and structured. Internal stacks and provider messages are never returned; they are logged with the request ID.

| HTTP | Code | When | Client behavior |
|---|---|---|---|
| 400 | `BAD_REQUEST` | Malformed JSON or missing required envelope field | Fix request / bug |
| 401 | `UNAUTHENTICATED` | No valid Clerk session, or Clerk user not found | Redirect to `/login?next=…` |
| 403 | `ORIGIN_REJECTED` | State-changing request from an untrusted origin | Show generic error; do not retry |
| 404 | `NOT_FOUND` | Resource missing, archived, or not owned | Show not-found state |
| 409 | `EDIT_MODE_REQUIRED` | Manual diagram save while workspace is in Read Mode | Reload workspace; manual save button should already be disabled |
| 409 | `REVISION_CONFLICT` | Save `baseRevision` is behind `diagrams.revision` | Stop autosave; show Reload modal |
| 409 | `CHAT_IN_PROGRESS` | A generation is already running for this workspace | Disable composer until current stream ends; show toast |
| 409 | `PROPOSAL_STALE` | Apply with stale revision, or proposal no longer pending | Update proposal card to stale/non-pending state |
| 409 | `PROPOSAL_NOT_PENDING` | Apply/discard on an applied, discarded, or superseded proposal | Refresh conversation/proposals |
| 409 | `PROPOSAL_INVALID` | Stored proposal document fails strict validation (defensive) | Show error; ask assistant to regenerate |
| 409 | `DUPLICATE_MESSAGE` | Chat send reuses a `clientMessageId` that was already accepted and no generation is currently running | Reload the transcript; do not resend |
| 413 | `PAYLOAD_TOO_LARGE` | JSON body exceeds route limit | Show concise error |
| 422 | `VALIDATION_ERROR` | Zod validation failed or draft document structurally invalid | Show field-level/linked errors; do not save |
| 429 | `RATE_LIMITED` | Burst or daily limit exceeded | Disable action and show reset hint (`details.retryAfterSeconds`) |
| 502 | `AI_PROVIDER_ERROR` | OpenAI timeout, 5xx, auth, or quota error before streaming | Show service error with retry guidance |
| 503 | `SERVICE_UNAVAILABLE` | Database unavailable, maintenance, or Clerk not configured in non-production | Show retry state |
| 500 | `INTERNAL_ERROR` | Unhandled server error | Show generic error with request ID |

Once a chat stream has started, failures are delivered inside the stream and persisted as `messages.error_code` rather than as a JSON error envelope:

| Code | When | Client behavior |
|---|---|---|
| `AI_PROVIDER_ERROR` | Provider timeout, 5xx, auth, or quota error after streaming started (pre-stream failures still use HTTP 502) | Show assistant error row; allow retry |
| `AI_GENERATION_FAILED` | Model finished without a valid flow when a flow change was required; no diagram change is applied | Show any assistant text plus a brief hint; allow retry |
| `ALREADY_SUBMITTED` | Model attempted a second valid proposal in the same turn | Tool result informs the model; only the first proposal is shown |

## 3. Endpoint summary

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Liveness |
| `GET` | `/api/health/ready` | Public | Readiness (DB ping) |
| `GET` | `/api/v1/me` | Session | Current user |
| `GET` | `/api/v1/workspaces` | Session | List owner’s active workspaces |
| `POST` | `/api/v1/workspaces` | Session + origin | Create AI or manual workspace |
| `GET` | `/api/v1/workspaces/:workspaceId` | Session + owner | Workspace shell payload |
| `PATCH` | `/api/v1/workspaces/:workspaceId` | Session + owner + origin | Rename workspace |
| `PUT` | `/api/v1/workspaces/:workspaceId/mode` | Session + owner + origin | Switch Read / Edit Mode |
| `PUT` | `/api/v1/workspaces/:workspaceId/diagram` | Session + owner + origin | Save manual diagram edits (Edit Mode only) |
| `DELETE` | `/api/v1/workspaces/:workspaceId` | Session + owner + origin | Archive workspace (P1) |
| `GET` | `/api/v1/workspaces/:workspaceId/conversation` | Session + owner | Messages and proposals for the single conversation |
| `POST` | `/api/v1/workspaces/:workspaceId/chat` | Session + owner + origin | Send a message; stream assistant UI message |
| `POST` | `/api/v1/proposals/:proposalId/apply` | Session + owner + origin | Apply a pending proposal atomically |
| `POST` | `/api/v1/proposals/:proposalId/discard` | Session + owner + origin | Dismiss a pending proposal |

“Session” means a valid Clerk session verified by `clerkMiddleware` + `getAuth`; “Owner” means ownership of the target resource; “Origin” means mutating requests must pass the same-origin check described in Doc 08. Authentication itself (sign-in, sign-up, sign-out, session refresh) is hosted by Clerk and is not part of this API.

## 4. Authentication (Clerk-hosted)

Clerk hosts sign-in, sign-up, session cookies, social provider callbacks, email verification, and MFA. The app has no `/api/auth/*` route and stores no session or provider tokens.

| Concern | Where it lives | Web call |
|---|---|---|
| Sign in | `/login` page renders Clerk `<SignIn routing="hash" />` | `@clerk/nextjs` component; enabled methods come from the Clerk Dashboard |
| Sign up | `/sign-up` page renders Clerk `<SignUp routing="hash" />` | `@clerk/nextjs` component; cross-links with `/login` |
| Session state (client) | `ClerkProvider` in root layout | `useAuth()` / `useUser()`; `/` redirects to `/dashboard` or `/login` |
| Route protection | `apps/web/src/proxy.ts` (`clerkMiddleware`) | Unauthenticated protected paths → `/login?next=…`; authenticated `/login` or `/sign-up` → safe `next` or `/dashboard` |
| Current user (app-facing) | `GET /api/v1/me` | Calls the API; `401` redirects to `/login` |
| Sign out | Clerk session | `const { signOut } = useClerk(); await signOut({ redirectUrl: "/login" })` |

Express wiring:

```ts
import { createClerkClient } from "@clerk/backend";
import { clerkMiddleware } from "@clerk/express";
import { getAuth } from "@clerk/express";

const clerkClient = createClerkClient({ publishableKey, secretKey });
app.use(clerkMiddleware({ publishableKey, secretKey, authorizedParties: [appOrigin], clerkClient }));

// In requireAuth:
const auth = getAuth(req);
if (!auth.isAuthenticated || !auth.userId) {
  throw new AppError("UNAUTHENTICATED", "Sign in to continue.");
}
req.authUser = await resolveAuthUser(auth.userId); // Clerk Backend users.getUser + local mirror upsert
```

- `clerkMiddleware` is mounted after `originCheck` and before `express.json()`.
- If Clerk keys are missing in non-production, the middleware is skipped and `requireAuth` returns `503 SERVICE_UNAVAILABLE`; production refuses to boot without keys.
- `resolveAuthUser` caches the Clerk profile in-process for 60 seconds; session validity is still checked by `getAuth` on every request.

## 5. Endpoint details

### 5.1 `GET /api/v1/me`

Returns the authenticated user.

```json
{
  "user": {
    "id": "user_2abc…",
    "name": "Maya Chen",
    "email": "maya@example.com",
    "image": "https://img.clerk.com/…"
  }
}
```

### 5.2 `GET /api/v1/workspaces`

Returns up to 100 active workspaces owned by the user, ordered by `updatedAt DESC`. No pagination in MVP.

```json
{
  "workspaces": [
    {
      "id": "6f0e0d0a-6a9d-4a0e-9a0e-5e7b2e1c4d11",
      "title": "Customer support triage",
      "creationSource": "ai",
      "mode": "read",
      "nodeCount": 9,
      "createdAt": "2026-12-24T09:10:00.000Z",
      "updatedAt": "2026-12-24T09:14:22.000Z"
    }
  ]
}
```

`nodeCount` is computed from `diagrams.document->'nodes'` length; 0 for a blank AI workspace.

### 5.3 `POST /api/v1/workspaces`

Creates a workspace, its diagram, its single conversation, and (for manual) the initial version snapshot.

**Request**

```json
{ "creationSource": "ai" }
```

| Field | Type | Rules |
|---|---|---|
| `creationSource` | `"ai" \| "manual"` | Required |
| `title` | string | Optional for `manual` (1–80 trimmed chars). Ignored for `ai`; AI workspace titles are set from the first generated diagram |

**Behavior**

- `ai`: workspace `mode = "read"`, `title = "Untitled workflow"`, diagram revision 0 with empty document; conversation created. The first valid AI diagram auto-applies (Doc 06).
- `manual`: workspace `mode = "edit"`, title as provided or `"Untitled workflow"`, diagram revision 1 with starter Trigger node; `diagram_versions` row `initial`; conversation created.

**Response `201`**

```json
{
  "workspace": {
    "id": "6f0e0d0a-6a9d-4a0e-9a0e-5e7b2e1c4d11",
    "title": "Untitled workflow",
    "creationSource": "ai",
    "mode": "read",
    "createdAt": "2026-12-24T09:10:00.000Z",
    "updatedAt": "2026-12-24T09:10:00.000Z"
  },
  "diagram": {
    "document": { "schemaVersion": 1, "nodes": [], "edges": [] },
    "revision": 0,
    "updatedAt": "2026-12-24T09:10:00.000Z"
  },
  "conversation": { "id": "b1b6b4d5-6c1b-4a49-8f37-7a4c4d4c9f20" }
}
```

**Errors:** `422 VALIDATION_ERROR`, `429 RATE_LIMITED` (workspace creation limit).

### 5.4 `GET /api/v1/workspaces/:workspaceId`

Returns everything the workspace shell needs except the message transcript.

```json
{
  "workspace": {
    "id": "6f0e0d0a-6a9d-4a0e-9a0e-5e7b2e1c4d11",
    "title": "Customer support triage",
    "creationSource": "ai",
    "mode": "read",
    "createdAt": "2026-12-24T09:10:00.000Z",
    "updatedAt": "2026-12-24T09:14:22.000Z"
  },
  "diagram": {
    "document": {
      "schemaVersion": 1,
      "nodes": [
        {
          "id": "n_start",
          "type": "trigger",
          "position": { "x": 420, "y": 40 },
          "data": { "title": "Start Workflow", "subtitle": "Trigger", "config": { "triggerType": "manual" } }
        }
      ],
      "edges": []
    },
    "revision": 4,
    "updatedAt": "2026-12-24T09:14:22.000Z"
  },
  "conversation": { "id": "b1b6b4d5-6c1b-4a49-8f37-7a4c4d9f20" },
  "pendingProposal": {
    "id": "9d1e5a60-1d0e-4f3a-8a5e-2f6c7b8d9e01",
    "summary": "Add VIP routing and a customer confirmation notification.",
    "baseRevision": 4,
    "diff": {
      "nodes": { "added": 2, "removed": 0, "updated": 3 },
      "edges": { "added": 3, "removed": 1 }
    },
    "createdAt": "2026-12-24T09:15:02.000Z",
    "resolvedAt": null,
    "appliedRevision": null,
    "status": "pending"
  },
  "latestVersion": {
    "revision": 3,
    "source": "ai_apply",
    "createdAt": "2026-12-24T09:06:10.000Z"
  }
}
```

`pendingProposal` is `null` when none exists. `latestVersion` is `null` for a blank AI workspace (revision 0). The full proposal document is not included; the canvas only changes after Apply.

**Errors:** `404 NOT_FOUND` for missing, archived, or non-owned workspace.

### 5.5 `PATCH /api/v1/workspaces/:workspaceId`

Rename in any mode. Does not affect the diagram.

**Request:** `{ "title": "Refund review flow" }` — 1–80 characters after trimming; internal whitespace collapsed only for display? Store trimmed value as entered.

**Response `200`:**

```json
{
  "workspace": {
    "id": "6f0e0d0a-6a9d-4a0e-9a0e-5e7b2e1c4d11",
    "title": "Refund review flow",
    "creationSource": "ai",
    "mode": "read",
    "createdAt": "2026-12-24T09:10:00.000Z",
    "updatedAt": "2026-12-24T09:20:00.000Z"
  }
}
```

### 5.6 `PUT /api/v1/workspaces/:workspaceId/mode`

Switches the workspace mode and, on edit → read, snapshots unsnapshotted manual edits.

**Request:** `{ "mode": "read" }` or `{ "mode": "edit" }`

**Response `200`:**

```json
{
  "mode": "read",
  "revision": 7,
  "snapshotCreated": true
}
```

**Behavior**

- `edit`: sets `mode = edit`. Idempotent if already `edit`; returns `snapshotCreated: false`.
- `read`: sets `mode = read`; if `diagrams.revision` is greater than the latest `diagram_versions.revision`, inserts a `manual_edit` snapshot at the current revision and returns `snapshotCreated: true`; otherwise `false`. Idempotent if already `read`.
- Does not require any pending autosave to be acknowledged; the client is responsible for flushing first so the latest edits are included.

**Errors:** `404 NOT_FOUND`.

### 5.7 `PUT /api/v1/workspaces/:workspaceId/diagram`

Manual save of the current draft. Only valid in Edit Mode. Used by debounced autosave, Cmd/Ctrl+S, and Auto-arrange (which runs layout client-side and then saves).

**Request**

```json
{
  "document": { "schemaVersion": 1, "nodes": [], "edges": [] },
  "baseRevision": 6,
  "clientMutationId": "3f6c5d0e-2b1a-4c3d-9e8f-7a6b5c4d3e2f"
}
```

| Field | Rules |
|---|---|
| `document` | Structural draft shape (`FlowDocumentV1`); limits: ≤ 30 nodes, ≤ 60 edges, string limits per Doc 07 |
| `baseRevision` | Integer ≥ 0; must equal current `diagrams.revision` |
| `clientMutationId` | UUID string; unique per save attempt; reused on retries of the same attempt |

**Server order of checks**

1. Owner + active workspace (`404` otherwise).
2. Idempotent replay: if `clientMutationId === diagrams.last_mutation_id`, return the current revision as success **before** mode/revision checks (a retry after a mode switch should not fail spuriously).
3. Mode check: `mode === "edit"` else `409 EDIT_MODE_REQUIRED`.
4. Revision check: `baseRevision === diagrams.revision` else `409 REVISION_CONFLICT` with `details.currentRevision`.
5. Structural validation: `validateDraft(document)`; errors → `422 VALIDATION_ERROR` with `details.issues` (path, code, message, nodeId/edgeId where applicable).
6. Update document, `revision + 1`, `last_mutation_id`, `updated_by`, timestamps; return.

**Response `200`:**

```json
{
  "revision": 7,
  "savedAt": "2026-12-24T09:22:14.511Z"
}
```

**Errors:** `409 EDIT_MODE_REQUIRED`, `409 REVISION_CONFLICT`, `413 PAYLOAD_TOO_LARGE`, `422 VALIDATION_ERROR`.

### 5.8 `DELETE /api/v1/workspaces/:workspaceId` (P1)

Archives the workspace by setting `archived_at = now()`. Returns `204 No Content`. Idempotent from the client’s perspective: subsequent reads return `404 NOT_FOUND`. No hard delete in MVP.

### 5.9 `GET /api/v1/workspaces/:workspaceId/conversation`

Returns the workspace’s conversation, the latest messages in chronological order, and proposal statuses referenced by the UI.

**Query:** `limit` optional, 1–100, default 100 (oldest-to-newest of the most recent `limit` messages).

```json
{
  "conversation": {
    "id": "b1b6b4d5-6c1b-4a49-8f37-7a4c4d9f20",
    "createdAt": "2026-12-24T09:10:00.000Z",
    "updatedAt": "2026-12-24T09:15:04.000Z"
  },
  "messages": [
    {
      "id": "0c6f6a1e-8a5b-4c7e-9d2f-2b3c4d5e6f70",
      "role": "user",
      "parts": [{ "type": "text", "text": "Map our customer support triage process." }],
      "metadata": {
        "status": "complete",
        "createdAt": "2026-12-24T09:10:12.000Z",
        "errorCode": null
      }
    },
    {
      "id": "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      "role": "assistant",
      "parts": [
        {
          "type": "tool-proposeFlow",
          "toolCallId": "call_abc123",
          "state": "output-available",
          "input": { "…": "validated tool input as provided by the model" },
          "output": {
            "status": "applied",
            "proposalId": "9d1e5a60-1d0e-4f3a-8a5e-2f6c7b8d9e01",
            "appliedRevision": 1
          }
        },
        {
          "type": "text",
          "text": "Created a triage flow with separate urgent and standard queues.\n\n- Requests arrive through the Start Workflow trigger.\n- A Conditional splits urgent requests to the on-call agent.\n- Standard requests join the queue and both paths notify the customer.\n\nAssumption: urgent means a priority flag is present on the request."
        }
      ],
      "metadata": {
        "status": "complete",
        "createdAt": "2026-12-24T09:10:18.000Z",
        "errorCode": null
      }
    }
  ],
  "proposals": [
    {
      "id": "9d1e5a60-1d0e-4f3a-8a5e-2f6c7b8d9e01",
      "status": "applied",
      "summary": "Created a triage flow with urgent and standard queues.",
      "baseRevision": 0,
      "appliedRevision": 1,
      "diff": {
        "nodes": { "added": 6, "removed": 0, "updated": 0 },
        "edges": { "added": 6, "removed": 0 }
      },
      "createdAt": "2026-12-24T09:10:18.000Z",
      "resolvedAt": "2026-12-24T09:10:18.000Z"
    }
  ]
}
```

Notes:

- `messages[].parts` is the AI SDK UIMessage parts protocol. The exact tool part type string follows the AI SDK naming (`tool-proposeFlow` for a tool named `proposeFlow`); the frontend should use typed helpers from `ai` where available rather than string matching.
- `metadata` is app-added when converting rows to DTOs.
- `proposals` includes proposals referenced by these messages (status, summary, diff) so proposal cards render correctly after reload. Tool output stores only `proposalId` plus the status observed at creation; the UI overlays current status from `proposals`.
- Messages with `status = "error"` or `"cancelled"` are returned with a metadata status so the UI can render the error row.

### 5.10 `POST /api/v1/workspaces/:workspaceId/chat`

Sends one user message and streams the assistant response as an AI SDK UI message stream.

**Request**

```http
POST /api/v1/workspaces/6f0e0d0a-6a9d-4a0e-9a0e-5e7b2e1c4d11/chat
Content-Type: application/json
Accept: text/event-stream

{
  "clientMessageId": "f0e1d2c3-b4a5-4968-8778-99aabbccddee",
  "text": "Add a notification to the customer after the ticket is created."
}
```

| Field | Rules |
|---|---|
| `clientMessageId` | UUID string generated by the client per send attempt; duplicate sends with the same ID are not inserted twice |
| `text` | String, trimmed, 1–4,000 characters (Unicode code points counted after trimming) |

The client sends **only the new message**, not the transcript. The server loads conversation history from the database. This prevents prompt injection via forged history and keeps context bounded.

**Pre-stream checks (JSON error response if any fail)**

1. Clerk session + owner + active workspace (`401` / `404`).
2. Origin check (`403`).
3. Body validation (`413` / `422`).
4. Burst rate limit and daily quota (`429 RATE_LIMITED`, with `details.retryAfterSeconds` and `details.quota` when daily).
5. Insert the user message idempotently. If the `client_message_id` already exists: return `409 CHAT_IN_PROGRESS` when a generation is still active for this workspace, otherwise return `409 DUPLICATE_MESSAGE` (`details.code = "DUPLICATE_MESSAGE"`) so the client reloads the transcript instead of resending. In practice the composer disables resend after a successful send.
6. Acquire workspace generation lock (`409 CHAT_IN_PROGRESS` if held and fresh).
7. Load current diagram and last 12 text messages; build model input.

**Streaming response**

- Status `200`, `Content-Type: text/event-stream; charset=utf-8` (AI SDK UI message stream protocol), headers:
  - `Cache-Control: no-cache, no-transform`
  - `X-Accel-Buffering: no`
  - `X-Request-Id: <id>`
- Body: AI SDK UI message stream parts produced by `streamText` + `toUIMessageStream` and piped with `pipeUIMessageStreamToResponse` (Express). Text deltas stream as they arrive; the `proposeFlow` tool call and its output appear as tool parts.
- The server persists the assistant message and updates the proposal/message link, usage event, conversation timestamp, and releases the generation lock in finish/error/abort handling. Client disconnects abort the upstream model call.

**Stream error behavior**

- If the provider fails **after** headers are sent, the stream carries an error part/terminates; the persisted assistant message has `status = "error"` and `errorCode` set (for example `AI_PROVIDER_ERROR`). The UI shows an error row; the user message remains.
- If no assistant text and no tool call were produced before failure, the persisted assistant row still records the error so reload shows what happened.
- `AI_GENERATION_FAILED` is recorded when the model finishes without producing a valid proposal in a situation where the user asked for a flow change; the assistant text (if any) is still shown. The server sets a `tool` result `{ status: "invalid", errors }` during generation so the model can retry within the step limit.
- If the client cancels while editing the first diagram: the initial auto-apply may already be committed (tool ran before cancellation). The user sees the diagram on reload; this is acceptable and documented. The assistant message is saved as `cancelled` if any parts exist.
- The generation lock is always cleared; if the process crashes, a lock older than 2 minutes is treated as stale and may be taken over.

**Client contract (`useChat`)**

- Use `useChat` with `DefaultChatTransport` and `prepareSendMessagesRequest` so the request body is `{ clientMessageId, text }` (latest user text only), with credentials included (same-origin default).
- Hydrate initial messages from `GET /conversation`; on completion, refetch `GET /workspaces/:id/conversation` and `GET /workspaces/:id` (or use stream tool output + update local proposal state, then reconcile).
- `stop()` aborts the fetch; the server releases the lock.

**Not supported in MVP:** editing a previous user message, regenerating an assistant message, `resume` of an interrupted stream, multiple concurrent generations.

### 5.11 `POST /api/v1/proposals/:proposalId/apply`

Applies a pending proposal atomically.

**Request:** `{ "baseRevision": 4 }`

**Response `200`:**

```json
{
  "diagram": {
    "document": { "schemaVersion": 1, "nodes": [], "edges": [] },
    "revision": 5,
    "updatedAt": "2026-12-24T09:16:40.210Z"
  },
  "proposal": {
    "id": "9d1e5a60-1d0e-4f3a-8a5e-2f6c7b8d9e01",
    "status": "applied",
    "summary": "Add VIP routing and a customer confirmation notification.",
    "baseRevision": 4,
    "appliedRevision": 5,
    "diff": {
      "nodes": { "added": 2, "removed": 0, "updated": 3 },
      "edges": { "added": 3, "removed": 1 }
    },
    "createdAt": "2026-12-24T09:15:02.000Z",
    "resolvedAt": "2026-12-24T09:16:40.210Z"
  }
}
```

**Errors**

- `404 NOT_FOUND` — proposal missing or workspace not owned.
- `409 PROPOSAL_STALE` — proposal is pending but `baseRevision !== current revision` (or `baseRevision` in the request does not match the stored `base_revision`). `details.currentRevision` is included.
- `409 PROPOSAL_NOT_PENDING` — already applied, discarded, or superseded. `details.status` and `details.appliedRevision` are included.
- `409 PROPOSAL_INVALID` — defensive check failed for the stored document.

**Client rule:** in Edit Mode, flush pending autosave before calling Apply. If the save produces a new revision, send that revision as `baseRevision` (the proposal’s base revision did not change, so the server will return `PROPOSAL_STALE` if the user edited after the proposal was generated — expected). Apply is allowed in Read Mode and does not change mode.

### 5.12 `POST /api/v1/proposals/:proposalId/discard`

**Request:** no body (or `{}`).

**Response `200`:**

```json
{
  "proposal": {
    "id": "9d1e5a60-1d0e-4f3a-8a5e-2f6c7b8d9e01",
    "status": "discarded",
    "summary": "Add VIP routing and a customer confirmation notification.",
    "baseRevision": 4,
    "appliedRevision": null,
    "diff": { "nodes": { "added": 2, "removed": 0, "updated": 3 }, "edges": { "added": 3, "removed": 1 } },
    "createdAt": "2026-12-24T09:15:02.000Z",
    "resolvedAt": "2026-12-24T09:17:01.000Z"
  }
}
```

**Behavior:** pending → discarded. If already discarded, return `200` with the proposal (idempotent). If applied or superseded, return `409 PROPOSAL_NOT_PENDING`.

### 5.13 Health endpoints

| Endpoint | Response |
|---|---|
| `GET /api/health` | `200 { "status": "ok" }` — process liveness, no dependency checks, no version/commit information |
| `GET /api/health/ready` | `200 { "status": "ready", "checks": { "database": "ok" } }` or `503 { "status": "not_ready", "checks": { "database": "error" } }` |

## 6. Shared DTO shapes

Defined in `packages/contracts`; selected core shapes:

```ts
type WorkspaceMode = "read" | "edit";
type WorkspaceCreationSource = "ai" | "manual";

interface WorkspaceSummary {
  id: string;
  title: string;
  creationSource: WorkspaceCreationSource;
  mode: WorkspaceMode;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

interface DiagramDTO {
  document: FlowDocument; // canonical FlowDocumentV1 from flow-core
  revision: number;
  updatedAt: string;
}

interface ProposalDiff {
  nodes: { added: number; removed: number; updated: number };
  edges: { added: number; removed: number };
}

interface ProposalDTO {
  id: string;
  status: "pending" | "applied" | "discarded" | "superseded";
  summary: string;
  baseRevision: number;
  appliedRevision: number | null;
  diff: ProposalDiff;
  createdAt: string;
  resolvedAt: string | null;
  // Full document is only returned by internal service calls, not list/detail DTOs.
}
```

## 7. Limits and rate limits

| Limit | Value | Enforced at |
|---|---|---|
| JSON body — REST routes | 256 KB | Express `json({ limit })` per route |
| JSON body — chat | 16 KB | Chat route parser (before streaming) |
| Chat text | 1–4,000 characters (trimmed) | `contracts` schema |
| Workspace title | 1–80 characters (trimmed) | `contracts` + DB |
| Diagram | ≤ 30 nodes, ≤ 60 edges | `flow-core` |
| Node title / subtitle / description | 80 / 60 / 300 characters | `flow-core` |
| Branch outputs per branch node | 2–4 | `flow-core` |
| Branch label | 1–32 characters | `flow-core` |
| Proposal summary | 1–280 characters | `contracts` / AI normalizer |
| Conversation history sent to model | Last 12 text messages + current diagram (no positions) | AI service |
| History returned to UI | Last 100 messages | Conversation endpoint |
| General API burst | 180 requests / minute / user (in-memory) | Rate limit middleware |
| Workspace creation | 20 / day / user (DB count) | Middleware |
| Chat burst | 6 generations / minute / user (in-memory) | Chat route |
| Chat daily quota | 50 generations / UTC day / user (DB count, env-configurable) | Chat route |
| AI generation wall clock | 60 s default (`AI_TIMEOUT_MS`); proxy read timeout ≥ 90 s | AI service + proxy |
| Max tool steps per turn | 4 (`stopWhen: isStepCount(4)`) | AI service |

Limits are read from validated env config where noted; values above are MVP defaults. Burst limiter state is per API instance; daily quotas use `ai_usage_events` so they hold across instances. When the API scales beyond one instance, move burst limiting to Redis (Doc 03 §12).

## 8. Caching and headers

- All `/api/*` responses: `Cache-Control: no-store` (private user data; avoids stale workspace/diagram reads).
- `ETag`/conditional GET is not used in MVP; concurrency relies on diagram revision.
- Mutating requests require `Origin` to match `APP_ORIGIN` (same-origin policy); cross-site `POST`/`PUT`/`PATCH`/`DELETE` with a missing or different `Origin` are rejected with `403 ORIGIN_REJECTED`. Non-browser clients without an `Origin` header are also rejected on mutating routes in MVP.
- AI stream response adds `X-Accel-Buffering: no` and `no-transform`.

## 9. Contract change process

1. Change Zod schema in `packages/flow-core` or `packages/contracts`.
2. Update API handlers and web client types in the same PR.
3. Update this document and, if persistence is affected, Doc 04 + a migration.
4. Add or update integration tests for the changed endpoint (including error codes).
5. Breaking changes require a version note in the PR and a coordinated web/API deploy; there is no external API consumer in MVP.
