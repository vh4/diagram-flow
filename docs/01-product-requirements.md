# 01 — Product Requirements

## 1. Problem and vision

Teams describe processes in prose, then lose clarity when the process branches. Turning that prose into a diagram is slow in generic diagramming tools: users must choose shapes, place boxes, route connectors, and keep labels consistent. Generic AI chat tools can describe a process but produce text, not a diagram that can be inspected and edited.

**Vision:** describe a workflow once, get a clear diagram and a short explanation immediately, then refine it by conversation or by hand — with an explicit mode boundary that protects the diagram from accidental edits.

**Product promise:** *From a sentence to a flow in one prompt, with a preview that shows how work actually moves.*

## 2. Target users

| Persona | Context | Primary need |
|---|---|---|
| Operations lead (primary) | Designs onboarding, support triage, approvals, fulfillment processes | Turn a verbal process into a diagram quickly and share a clear mental model with the team |
| Product / project manager (primary) | Documents cross-team workflows for specs and reviews | Iterate on a flow in conversation, then make small manual corrections without redrawing it |
| Engineer / analyst (secondary) | Reviews a process before automation or system design | Inspect branch logic, edit exact node titles and branch labels, and preview all paths |

MVP is single-user: each user owns their workspaces. Collaboration and sharing are post-MVP.

## 3. Jobs to be done

1. **When** I need to explain a process to my team, **I want** to describe it in plain language and get a structured diagram with a short explanation, **so that** I can align on it without drawing boxes manually.
2. **When** a generated flow is almost right, **I want** to ask for specific changes in chat and review them before they replace my diagram, **so that** I stay in control of the source of truth.
3. **When** the flow needs precise wording, branches, or node types, **I want** to switch to Edit Mode and change the canvas directly, **so that** the diagram matches the real process.
4. **When** I present or verify a flow, **I want** an animated preview that travels every branch from start to end, **so that** I can see the whole path at a glance.
5. **When** I open someone else's or an AI-generated flow, **I want** it to be read-only by default, **so that** I do not change it by accident.

## 4. Product principles

- **Conversation first, canvas second.** The default new-workspace entry point is the AI assistant; manual editing is one deliberate click away.
- **Read before write.** AI-created workspaces open in Read Mode. Direct manipulation is disabled until the user chooses Edit Mode.
- **Propose, review, apply.** AI revisions after the first diagram never silently overwrite the canvas; they become pending proposals with Apply and Dismiss.
- **The diagram is the source of truth.** The model receives the current diagram, not just chat history. Unchanged content is preserved unless the user asks for a change.
- **The preview is honest.** Animation is a deterministic visualization of all branches, not a simulated execution and not a claim that integrations run.
- **Brief by default.** Every assistant response includes a compact flow summary and a short explanation; long essays are a failure mode.

## 5. Core user journeys

### 5.1 First AI-created workflow

1. Visitor lands on `/login`, chooses **Continue with Google** or **Continue with GitHub**, and grants basic profile/email access.
2. On first sign-in an account is created automatically; the user lands on the dashboard.
3. User chooses **New with AI**. A workspace is created with `creationSource = ai`, `mode = read`, an empty diagram (`revision = 0`), and an empty conversation. The app opens the workspace with the assistant composer focused and example prompts visible.
4. User writes, for example: *“Map our customer support triage process: a request arrives by email or chat, urgent requests go to the on-call agent, everything else goes to the queue, and customers get a confirmation.”*
5. The assistant streams a short response, calls the `proposeFlow` tool, and the server validates, lays out, and auto-applies the first diagram because the workspace has no diagram yet. The workspace title is set from the generated title.
6. The canvas shows the diagram in Read Mode with the assistant’s summary (2–4 bullets) and a short explanation. The user can press **Preview** to watch the flow.

### 5.2 Iterating with AI

1. In the same workspace (Read or Edit Mode), the user sends: *“Add a notification to the customer after the ticket is created and route VIP requests to a dedicated queue.”*
2. The assistant calls `proposeFlow` with the updated diagram. The server validates it and stores a **pending proposal**; the canvas does not change yet.
3. The chat shows a proposal card with a short summary and change counts. The user chooses **Apply to canvas** or **Dismiss**.
4. Apply creates a new diagram revision atomically, marks the proposal applied, and updates the canvas. Dismiss leaves the diagram untouched.
5. If the diagram changed after the proposal was generated, Apply is rejected as stale and the user is asked to ask the assistant again.

### 5.3 Explaining an existing flow

1. User asks: *“Explain this flow to a new support agent.”* or *“What happens when a request is urgent?”*
2. The assistant answers from the current diagram only, with a one-sentence summary and 2–4 short bullets. No tool call, no proposal, no diagram change.

### 5.4 Reviewing in Read Mode

1. Workspace opens in Read Mode (persisted state).
2. User pans, zooms, fits the view, selects nodes to read details, and runs Preview. The node library, drag handles, inspector inputs, and delete actions are unavailable.
3. User presses **Edit** to switch modes (owner only). The switch is persisted and unlocks direct canvas editing.

### 5.5 Manual editing

1. User switches to Edit Mode. Left library and connection handles become active.
2. User drags a Conditional node onto the canvas, edits its title in the inspector, adds a third branch label, and connects branch handles to downstream nodes.
3. Changes auto-save after a short debounce. Undo/redo is available. **Auto-arrange** repositions nodes with the layout engine.
4. User presses **Done editing** to switch to Read Mode; pending saves flush first, a version snapshot is recorded if the revision changed, and the canvas is locked again.

### 5.6 Starting from a blank canvas

1. User chooses **Start blank** on the dashboard.
2. A workspace is created with `creationSource = manual`, `mode = edit`, one starter Trigger node (“Start Workflow”), and revision 1.
3. User builds manually or opens the assistant panel; AI edits to a non-empty diagram always become pending proposals.

## 6. Functional requirements

Priority: **P0** = required for MVP release; **P1** = should land if schedule allows; **P2** = post-MVP.

### 6.1 Authentication and account

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| AUTH-1 | P0 | Sign in / sign up with Clerk | `/login` renders Clerk `<SignIn />` and `/sign-up` renders Clerk `<SignUp />` inside the branded split-screen shell. Completing an enabled method (Google, GitHub, email, etc.) lands on `/dashboard` (or safe `next`). First sign-in creates exactly one local user mirror row keyed by Clerk user ID; repeat sign-in reuses it. |
| AUTH-2 | P0 | Social providers through Clerk | Google and GitHub (when enabled in the Clerk Dashboard) complete hosted OAuth and return a verified primary email; provider credentials live in Clerk, not app env. |
| AUTH-3 | P0 | Unified account identity | Clerk manages linked identities and verified emails per instance settings. The app never creates duplicate local user rows for the same Clerk user ID. |
| AUTH-4 | P0 | Session and logout | Clerk session survives reload; sign-out via `useClerk().signOut({ redirectUrl: "/login" })` clears the session and returns to `/login`. Unauthenticated access to `/dashboard`, `/workspaces/*`, or `/prd/*` redirects to `/login?next=…`; authenticated `/login` and `/sign-up` redirect to safe `next` or `/dashboard`. |
| AUTH-5 | P0 | Protected API | Every `/api/v1/*` endpoint returns `401 UNAUTHENTICATED` without a valid Clerk session; returns `503 SERVICE_UNAVAILABLE` when Clerk keys are not configured in non-production. |
| AUTH-6 | P1 | Account menu | Header shows avatar, name, email, and Sign out. |

Clerk’s hosted components handle sign-in and sign-up; the app stores no passwords, sessions, or OAuth tokens.

### 6.2 Workspaces and dashboard

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| WS-1 | P0 | Workspace list | `/dashboard` lists the owner’s non-archived workspaces, newest updated first, with title, mode badge, source badge, node count, and relative updated time. |
| WS-2 | P0 | Create with AI | Creates a workspace with `creationSource = ai`, `mode = read`, empty diagram (`revision = 0`), and one conversation; navigates to the workspace with chat ready. |
| WS-3 | P0 | Start blank | Creates a workspace with `creationSource = manual`, `mode = edit`, one Trigger node, `revision = 1`, initial version snapshot, and one conversation; navigates to the workspace. |
| WS-4 | P0 | Open workspace | Only the owner can read a workspace. Another authenticated user receives `404 NOT_FOUND` (not `403`) so workspace existence is not disclosed. |
| WS-5 | P0 | Rename | Owner can rename in either mode; 1–80 trimmed characters; reflected in header and dashboard. |
| WS-6 | P0 | Empty and error states | Dashboard has a first-run empty state; workspace has not-found and load-error states with retry. |
| WS-7 | P1 | Archive | Owner can archive from the dashboard after confirmation; archived workspaces disappear from the list and are not accessible by URL. |
| WS-8 | P2 | Search, folders, share links, restore | Not required for MVP. |

### 6.3 AI assistant and diagram generation

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| AI-1 | P0 | Chat interface | Workspace has a persistent conversation panel. Messages stream; user can send with Enter and stop generation while streaming. Input is 1–4,000 characters. |
| AI-2 | P0 | First diagram generation | In an AI workspace with revision 0, the first valid `proposeFlow` result is auto-normalized, laid out, applied as revision 1 (`ai_create`), and the workspace title is taken from the proposal. Mode stays `read`. |
| AI-3 | P0 | Brief response contract | Every assistant turn includes a one-sentence outcome plus 2–4 bullets summarizing the flow; for pure questions, a brief explanation of the current diagram only. No long essays, no raw JSON or code fences. |
| AI-4 | P0 | Follow-up revisions become proposals | If the workspace has revision ≥ 1, a valid AI diagram is saved as a pending proposal. The current diagram is unchanged until Apply. Saving a new proposal supersedes any earlier pending proposal. |
| AI-5 | P0 | Proposal card | Proposal card shows a short summary and computed change counts (nodes/edges added, removed, updated). Buttons: **Apply to canvas** and **Dismiss**. State persists across reloads. |
| AI-6 | P0 | Apply proposal | Apply is atomic, requires `baseRevision` to equal the current diagram revision, increments the revision, writes an `ai_apply` version snapshot, and marks the proposal applied. |
| AI-7 | P0 | Stale proposal | If the diagram revision changed since the proposal was created, Apply fails with `PROPOSAL_STALE`; the diagram is untouched and the UI explains what to do. |
| AI-8 | P0 | Explain-only turns | Questions such as “explain this flow” or “what happens on the false branch?” never mutate the diagram or create a proposal. Unknown details are answered as “not specified in the diagram”. |
| AI-9 | P0 | Validation and repair | Invalid tool output is rejected with concrete errors; the model may retry within the step limit. After retries, the user sees a friendly failure and the diagram remains unchanged. |
| AI-10 | P0 | Concurrency | At most one assistant generation runs per workspace. A second request receives `409 CHAT_IN_PROGRESS`; a crashed generation lock expires automatically. |
| AI-11 | P1 | Regenerate / retry | After a failed or stopped generation, the user can retry the last prompt without duplicating the stored user message. |
| AI-12 | P2 | Multiple threads per workspace, attachments, templates | Not required for MVP. |

### 6.4 Read Mode and Edit Mode

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| MODE-1 | P0 | Explicit mode | `workspaces.mode` is `read` or `edit`; it is returned by the API and shown in the header at all times. |
| MODE-2 | P0 | Read Mode is read-only for direct manipulation | In Read Mode: no node library, no dragging nodes, no connecting/reconnecting edges, no node/edge deletion, no inspector inputs, no undo/redo, no auto-arrange. Pan, zoom, fit view, select, inspect read-only fields, Preview, and chat remain available. |
| MODE-3 | P0 | Server enforcement | `PUT /workspaces/:id/diagram` returns `409 EDIT_MODE_REQUIRED` when the workspace is in Read Mode, unless the save is idempotent replay of the last accepted mutation. UI restrictions alone are not trusted. |
| MODE-4 | P0 | Switch to Edit Mode | Owner can switch read → edit; the new mode is persisted. The switch does not alter the diagram. |
| MODE-5 | P0 | Switch to Read Mode | Switching edit → read flushes pending autosave first. If save succeeds, mode is persisted and, when the current revision is newer than the latest snapshot, a `manual_edit` version is written. If save fails, the UI stays in Edit Mode and shows the save error. |
| MODE-6 | P0 | AI apply in Read Mode | Explicit proposal Apply is allowed in Read Mode (it is a reviewed, versioned AI change) and does not change the mode. Direct canvas edits remain blocked. |
| MODE-7 | P1 | Mode per collaborator | Post-MVP; in MVP mode is workspace-level because there is one owner. |

### 6.5 Manual diagram editing

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| EDIT-1 | P0 | Node library | Edit Mode shows the 12 node types from the reference: Trigger, Action, Notification, Conditional, Delay, User Task, Loop, Sub-process, Parallel, Decision, Merge, Exception. Each has icon, name, and one-line description. |
| EDIT-2 | P0 | Add nodes | Dragging a library item onto the canvas adds a node at the drop position. Clicking a library item adds it at the viewport center (keyboard/touch alternative). |
| EDIT-3 | P0 | Connect nodes | Users connect a source branch handle to a target node’s input handle. Self-loops, duplicate edges, edges into Trigger, edges creating cycles, and second edges from an already-used output are rejected with a visible reason. |
| EDIT-4 | P0 | Select and inspect | Selecting a node opens its inspector with title, subtitle, description, type-specific fields, and branch labels where applicable. Edits update the node live. |
| EDIT-5 | P0 | Delete | Delete/Backspace removes selected nodes and their incident edges, or selected edges. Trigger deletion is allowed; Preview and strict validation then report the missing trigger. |
| EDIT-6 | P0 | Undo / redo | Committed edits can be undone and redone (minimum 50 steps) while in Edit Mode. History resets on workspace load, AI apply, or conflict reload. |
| EDIT-7 | P0 | Auto-arrange | Edit Mode offers Auto-arrange, which computes the top-down Dagre layout, preserves node data, pushes an undo entry, and autosaves. |
| EDIT-8 | P0 | Autosave | Committed changes save after 800 ms idle (max 3 s wait). Header shows Saving / Saved / Save failed / Conflict. Reload after “Saved” restores the exact nodes, positions, and data. |
| EDIT-9 | P0 | Draft tolerance | Incomplete drafts (disconnected nodes, unused branches, missing trigger) can be saved in Edit Mode. Preview and AI apply require a valid flow. |
| EDIT-10 | P1 | Edge reconnection and label editing | Reconnecting edges by drag; branch labels are edited on the source node, not independently on edges. |

### 6.6 Animated flow preview

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| PLAY-1 | P0 | Play from start | Pressing Preview validates the flow, fits the view, then animates from the single Trigger node along every reachable edge to terminal nodes. |
| PLAY-2 | P0 | Branching semantics | All outgoing edges from a Conditional, Decision, or Parallel node animate concurrently (preview shows the whole flow, not one chosen path). |
| PLAY-3 | P0 | Join semantics | A node with multiple incoming edges activates only after all reachable incoming pulses arrive (AND-join). A Merge node behaves the same way and is the recommended explicit join. |
| PLAY-4 | P0 | Visit each element once | Each reachable node and edge participates exactly once per run, regardless of fan-in. Loop nodes animate once. |
| PLAY-5 | P0 | Controls and states | Controls: Play / Replay, Stop. States: idle, playing, complete. Replay resets and reruns cleanly. Completing playback does not change the diagram or revision. |
| PLAY-6 | P0 | Invalid flow handling | Preview is disabled with a “Fix flow to preview” panel listing blocking errors when the flow is invalid (missing/duplicate trigger, cycle, unused branch, invalid handles, etc.). |
| PLAY-7 | P0 | Reduced motion | With `prefers-reduced-motion`, no traveling pulse is shown; nodes/edges are highlighted in deterministic order without motion, and the flow summary remains understandable. |
| PLAY-8 | P1 | Pause/resume, speed, step-through, playback in exported video | Post-MVP. |

### 6.7 Platform, quality, and operations

| ID | Pri | Requirement | Acceptance criteria |
|---|---|---|---|
| SYS-1 | P0 | Single origin | Browser sees one origin for UI and API; Clerk session cookies work in local and production without CORS credentials. Clerk’s browser SDK talks to Clerk’s Frontend API, and `/api/*` is proxied to Express. |
| SYS-2 | P0 | Validation | All request bodies, params, and AI tool inputs are validated with shared Zod schemas; limits are enforced server-side. |
| SYS-3 | P0 | Rate limits and quotas | Per-user burst limits on chat and general API, plus a DB-backed daily chat request quota. Exceeding returns `429 RATE_LIMITED` with retry guidance. |
| SYS-4 | P0 | Observability | Structured logs with request ID (no message bodies or secrets), AI usage events with tokens/latency/status, health endpoints, error tracking hook. |
| SYS-5 | P0 | Backups | Managed Postgres daily backups with documented restore procedure; restore verified before launch. |
| SYS-6 | P0 | Accessibility | WCAG 2.1 AA target for login, dashboard, chat, inspector, and playback controls; keyboard-accessible node adding and mode switching. |

## 7. Non-functional requirements

| Category | Target |
|---|---|
| Performance — CRUD API | p95 ≤ 300 ms server time (excluding AI) in the primary region |
| Performance — autosave | p95 ≤ 500 ms end-to-end on a normal connection |
| Performance — AI | First streamed text ≤ 3 s p50, ≤ 8 s p95 (provider-dependent); full single-flow generation ≤ 30 s p95 |
| Performance — canvas | 30 nodes / 60 edges: smooth pan, zoom, and drag on a mid-tier laptop; no per-frame React state updates during playback |
| Reliability | No lost accepted save; proposal apply is all-or-nothing; one in-flight generation per workspace |
| Security | Owner-scoped authorization on every resource; Clerk secret key and AI keys server-only; no HTML injection from AI content |
| Privacy | No message bodies or prompts in standard logs; AI provider receives only conversation and diagram content needed to answer |
| Compatibility | Latest two stable versions of Chrome, Edge, Safari, Firefox; responsive from 360 px (read + chat) with desktop-first editing |
| Maintainability | Shared schema/contracts in packages; migration-based DB changes; CI typecheck, lint, unit, integration, and E2E |

## 8. Success metrics

For the first 30 days after launch, measured with privacy-respecting product events (no prompt content):

| Metric | Definition | Initial target |
|---|---|---|
| Activation | New user creates a workspace and gets a first diagram within 10 minutes | ≥ 50% |
| Time to first diagram | Median time from workspace creation to first applied diagram | ≤ 2 minutes |
| AI success rate | Chat turns ending with a valid applied or pending diagram, or a successful explanation | ≥ 90% |
| Proposal apply rate | Pending proposals that are applied rather than dismissed or abandoned | ≥ 40% (directional) |
| Preview engagement | Workspaces with at least one completed Preview run | ≥ 35% |
| Edit conversion | AI workspaces switched to Edit Mode at least once | ≥ 25% (directional) |
| Guardrail: save conflicts | Manual saves failing with `REVISION_CONFLICT` | < 0.5% |
| Guardrail: AI errors | Chat turns ending in provider/generation failure | < 5% |
| Guardrail: performance | Chat first-token p95 | ≤ 8 s |

## 9. Assumptions and constraints

- “GPT-o” means **GPT-4o**; model ID is env-configured and confirmed before M2.
- Diagram node configuration is descriptive metadata only; nothing is executed or connected to external systems.
- One workspace = one diagram + one conversation thread in MVP.
- Mode is a workspace-level state because workspaces have a single owner in MVP.
- AI apply is allowed in Read Mode only through explicit proposal confirmation; Read Mode blocks direct canvas manipulation. (Confirm in Doc 12, Q2.)
- Social provider scopes are basic profile and email only; no Google Workspace or GitHub organization data. Provider credentials are managed in Clerk.
- English-only UI for MVP.
- Timeline assumes one to two full-stack engineers; see Doc 10.

## 10. MVP release criteria

The MVP is releasable when:

1. All **P0** requirements above pass their acceptance criteria in staging.
2. Clerk sign-in and sign-up work end to end on the production origin with enabled providers, including first-time registration, repeat login, and logout.
3. The AI pipeline passes the golden eval suite at the threshold in Doc 9 using the configured production model.
4. Read Mode cannot be bypassed through the UI or the API; cross-user access tests pass.
5. Playback passes the branch/join/replay/reduced-motion checks in Doc 9.
6. Backups, health checks, error tracking, rate limits, and the rollback procedure in Doc 11 are in place.
