# 09 — Testing & Quality

## 1. Strategy

Test the parts where mistakes are expensive: the shared flow domain, authorization and mode enforcement, revision/proposal transactions, AI output validation, and the playback plan. Keep AI-provider tests deterministic with a fake model; test the real model only in the eval suite.

| Layer | Tooling | Runs | Scope |
|---|---|---|---|
| Unit | Vitest | Every PR | `flow-core` (schema, validation, normalize, layout, diff, playback), prompt builders, pure helpers, UI utilities |
| Integration | Vitest + Supertest + real PostgreSQL (Testcontainers or CI service) | Every PR | Express app with real DB, Clerk auth fixtures/stubs, fake AI model; routes, authz, transactions, locks, streaming |
| Component | Vitest + Testing Library | Every PR | Chat/proposal card, composer states, inspector read-only/edit, mode controls, playback controls, error surfaces |
| E2E | Playwright (Chromium primary; WebKit/Firefox smoke) | Every PR (smoke) / pre-release (full) | Clerk test-user sign-in → workspace → AI create (fake provider) → apply/discard → edit → autosave → preview → mode lock |
| AI evals | Custom runner calling the real configured model | Nightly + before release + model/prompt changes | Golden prompts: validity, completeness, brevity, no-op preservation, safety |
| Manual | Checklist in §8 | Pre-release | Real Clerk sign-in with enabled social providers, staging proxy streaming, screen reader, reduced motion, mobile |

**Principles**

- Deterministic in CI: no live OpenAI calls, no live Clerk/OAuth network calls, fixed clocks where time matters, seeded IDs.
- Test behavior and contracts, not implementation details. Don't snapshot giant DOM trees.
- Every bug fix adds a regression test at the lowest layer that reproduces it.
- Contract schemas in `flow-core` are the test fixtures for the editor, AI, and API.

## 2. Test environments and fixtures

- **Database:** ephemeral Postgres 16 via Testcontainers locally/CI, or a CI service container with a fresh database per run. Migrations run before tests (`drizzle-kit migrate` against the test DB) so migration drift fails CI.
- **App factories:** `createApp({ db, auth, aiModel })` builds the Express app with injected dependencies; tests never import a listening server.
- **Auth fixtures:** keep auth behind a thin boundary so integration tests can inject an authenticated user (`getAuth` + `resolveAuthUser` stubs) and create only the local `"user"` mirror row in the test DB. Alternatively use a dedicated Clerk test instance with Clerk testing tokens (`@clerk/testing`). Never create users in an existing/shared or production Clerk app for tests, and make no live Clerk/OAuth network calls in CI. Sign-in/sign-up E2E runs against a dedicated Clerk dev instance or local auth stub; real providers are verified manually in staging (§8).
- **Fake AI model:** implement an AI SDK-compatible mock model/callbacks (use the test utilities shipped with the installed AI SDK, or a thin adapter behind `AiService`). Scripted scenarios: valid first proposal, valid pending proposal, invalid-then-valid repair, always-invalid, explain-only text, text plus tool call, provider error, abort mid-stream, duplicate tool calls.
- **Clock:** inject `now()` into rate limit/quota and lock helpers instead of sleeping; use fake timers or a short configurable stale window (`AI_LOCK_STALE_MS`) in tests.
- **No production secrets in CI.** Test env uses dummy values; integration tests that need env validation use a fixture env object.

## 3. Unit test matrix (`packages/flow-core` + helpers)

| Area | Cases |
|---|---|
| Schema / defaults | Valid minimal documents; default subtitles/config/outputs; unknown config keys rejected; wrong scalar types rejected; decision keys must be `true`/`false`; string limits enforced at boundaries (1, 80, etc.) |
| `validateDraft` | Missing trigger allowed; disconnected nodes allowed; unconnected branches allowed; > 30 nodes / > 60 edges rejected; duplicate node/edge IDs; invalid edge endpoints; self-loop; edge into trigger; duplicate semantic edge; invalid `sourceHandle`; non-finite/huge positions; control characters; too many outputs |
| `validateFlowStrict` | Exactly one trigger (zero, two); cycle (2-node and longer); unreachable node/subgraph; no terminal; non-trigger without incoming; unused branch output; branch with two edges; single-output with two edges; missing sourceHandle on branch edge; sourceHandle on single-output edge; valid linear, branching, diamond, multi-terminal flows |
| `canConnect` | Same-node, into trigger, duplicate output use, duplicate edge, cycle via transitive path, valid connection; implicit `out` normalization |
| `normalizeProposal` | Fill defaults; trim strings; reject unknown config; semantic errors aggregated; deterministic output; edge ID generation; diff computation for node add/remove/update and edge semantic add/remove; position-only changes are not `updated` |
| `layoutFlow` | Deterministic snapshot for a multi-branch fixture; branch output order maps left-to-right; all coords non-negative; works with 30 nodes under budget |
| `buildPlaybackPlan` | Linear; one branch split; parallel 3-way; diamond; unequal branch lengths (join waits for max); multiple terminals; single trigger; 30-node chain/width; invalid flow rejected; visit-once property; `totalMs = maxEnd + TAIL_MS`; branch edges share start time |
| Prompt builder | Snapshot asserts all hard rules and response format phrases are present; user/diagram content is placed only in untrusted/data sections |
| Rate limit / quota helpers | Sliding window boundaries; retry-after; UTC day rollover; env-configured limits |
| Client store | Mode guards (mutations no-op in read/playback); autosave debounce/max-wait state transitions; mutation ID reuse on retry; conflict stops retries; undo/redo cap and reset rules (pure reducer tests) |

**Coverage targets:** `flow-core` ≥ 90% branches/lines; API services and middleware ≥ 80%; no company-wide percentage that encourages assertion-free tests. Coverage is a signal, and every critical rule above must have an explicit test regardless of percentage.

## 4. Integration test matrix (API + Postgres)

### 4.1 Auth and authorization

| Test | Expected |
|---|---|
| `GET /api/v1/me` with no/invalid/expired Clerk session | `401 UNAUTHENTICATED` with error envelope |
| `GET /api/v1/me` with valid Clerk session | Returns mirrored user (`id` = Clerk user ID) |
| `GET /api/v1/me` when Clerk keys are not configured (non-production) | `503 SERVICE_UNAVAILABLE` |
| Protected routes when the Clerk user no longer exists in Clerk | `401 UNAUTHENTICATED` |
| Local mirror claim on first Clerk sign-in with only the legacy demo row | Workspaces/PRD projects transferred to new user row; legacy row deleted; no orphaned FKs |
| All workspace/proposal/chat routes without session | `401` |
| User B accesses A’s workspace detail, conversation, diagram save, mode, chat, apply, discard | `404 NOT_FOUND`, no state change (verify DB row counts/hash) |
| Mutating request with missing `Origin` or foreign `Origin` | `403 ORIGIN_REJECTED`, no state change |
| `clerkMiddleware` mounted after `originCheck` and before JSON parsing/routes | Unauthenticated requests to `/api/v1/*` return `401` JSON envelope (not an HTML error); no app `/api/auth/*` route exists |
| Archived workspace | `404` on detail/save/apply; hidden from list |

### 4.2 Workspaces and diagram saves

| Test | Expected |
|---|---|
| Create AI workspace | 201; mode `read`; revision 0; empty doc; conversation exists; no version row |
| Create manual workspace | 201; mode `edit`; revision 1; starter trigger; `initial` version; conversation exists |
| List ordering and nodeCount | Sorted by updatedAt desc; blank AI → 0; archived excluded |
| Rename | Works both modes; trims/validates; updates list order |
| Manual save in Read Mode | `409 EDIT_MODE_REQUIRED`; DB unchanged |
| Manual save in Edit Mode | Revision increments; document and `last_mutation_id` updated; workspace `updatedAt` touched; no version row added |
| Same save retried with same `clientMutationId` and old base revision | `200` with current revision; no extra increment |
| Stale save with new mutation ID | `409 REVISION_CONFLICT` with `details.currentRevision`; DB unchanged |
| Structural draft validation failure | `422 VALIDATION_ERROR` with issue paths; DB unchanged |
| Save race: two concurrent PUTs with same base revision | Exactly one succeeds; the other `409 REVISION_CONFLICT` (row lock) |
| Mode edit → read with unsnapshotted revision | Mode read; one `manual_edit` snapshot at current revision; `snapshotCreated: true` |
| Mode edit → read with no new revision since last snapshot | No duplicate snapshot; `snapshotCreated: false` |
| Mode read → edit → read with no save | No duplicate snapshot |
| Archive | `204`; subsequent reads `404`; list excludes |

### 4.3 AI chat and proposals (fake model)

| Test | Expected |
|---|---|
| First valid proposal at revision 0 | Auto-applies revision 1; `ai_create` version; proposal `applied` (`applied_revision = 1`); title set from tool `title` (unless user renamed); mode unchanged; tool result `applied`; assistant message persisted with tool part attached to proposal |
| First proposal after user renamed blank AI workspace | User title preserved |
| Valid proposal at revision ≥ 1 | Pending row created; diagram unchanged; prior pending marked `superseded`; at most one pending; tool result `pending` |
| Invalid then valid tool calls | Invalid returns errors, no DB writes; valid call succeeds; assistant message includes both tool parts; only one proposal |
| Second valid call in same turn | Rejected `ALREADY_SUBMITTED`; only one proposal row |
| Always-invalid tool input | No proposal; assistant message error/complete per design; usage event logged; lock released |
| Explain-only response | No proposal row; assistant text stored; diagram unchanged |
| Provider error mid-stream | Error/cancelled assistant message stored; usage event `error`; lock cleared; diagram/proposal consistent |
| Client disconnect/abort | Upstream aborted (mock flag); lock cleared; stale lock takeover after configured window works |
| Concurrent chat request for same workspace | Second returns `409 CHAT_IN_PROGRESS`; no duplicate user/assistant messages |
| Duplicate `clientMessageId` | User message inserted once; duplicate handled per contract |
| Daily quota and burst limit | `429 RATE_LIMITED` with retry details; no user message inserted when pre-check fails |
| Sessionless/foreign user chat | `401` / `404`; no generation |
| Apply pending proposal | Revision +1; `ai_apply` snapshot; proposal applied; other pending superseded; response matches DB |
| Apply stale proposal | `409 PROPOSAL_STALE`; diagram and proposal unchanged |
| Apply already applied/discarded/superseded | `409 PROPOSAL_NOT_PENDING` with status |
| Discard pending | Status discarded; idempotent repeat 200; diagram unchanged |
| Apply concurrent with manual save | Row lock serializes; one wins, other gets stale/conflict; no lost update |
| Title/proposal summary/size limits | Enforced at validation/normalization; no oversized DB writes |
| Messages pagination/limit | Latest 100 chronological; proposals map includes referenced statuses |
| Generation lock cleared on all terminal paths | Finish, error, abort, provider exception each clear `ai_generation_started_at` |

### 4.4 Streaming contract

- With the fake model, assert `Content-Type`, `Cache-Control: no-cache, no-transform`, and `X-Accel-Buffering: no`.
- Parse the UI message stream and assert text deltas and tool parts arrive before completion (not buffered as one final blob).
- Assert pre-stream failures return the JSON error envelope with the right status, not a 200 stream.
- A staging/proxy smoke test verifies incremental chunks through the real production proxy; this cannot be fully validated by Express tests alone.

## 5. Component tests (Testing Library)

| Component | Cases |
|---|---|
| `ChatPanel` / `Composer` | Empty disabled; Enter sends, Shift+Enter newline; disabled while streaming; Stop calls abort; character counter; limit-reached state |
| `ProposalCard` | Pending actions; apply loading/success → applied; dismiss; stale state; superseded collapsed; auto-applied first draft has no buttons; disabled while request in flight |
| `AssistantMessage` | Restricted Markdown renders lists/bold; HTML/script/link payloads render inert as text; error/cancelled rows; tool chip |
| `InspectorPanel` | Read-only renders text rows (no inputs enabled); edit updates title/description/config; branch add/remove rules; invalid inputs show inline errors and are not committed; delete branch with edge asks confirmation |
| `TopBar` / mode control | Mode badge; save status states; Edit calls mode endpoint; Done flushes and blocks on failure; Preview disabled with blocking errors and opens issue list |
| `NodeLibrary` | Edit-only visibility; click-to-add; keyboard Enter; drag payload set; disabled while playing |
| `PlaybackControls` | Idle → playing → complete; Replay; Stop; disabled when invalid; complete reset timer; stops on node pointerdown |
| `FlowNodeCard` / `FlowEdge` | Handles hidden in read/playing but present; branch handles count/position; decision badges; pulse overlay only while playing with correct delay/duration; reduced motion hides pulse |
| `WorkspaceShell` | Not-found state; conflict modal on 409; load error retry; pending proposal hydrate |

Prefer accessible queries (`getByRole`, `getByLabelText`); assert visible text/roles, not class names except for playback state hooks (`data-playback`, `data-playing`) that are part of the documented contract.

## 6. End-to-end tests (Playwright)

**Setup:** start Postgres + API (fake AI provider selected via env) + web. Use a dedicated Clerk development instance/test users with Clerk testing tokens (`@clerk/testing`) or a local auth stub; persist the signed-in session in Playwright `storageState`. Never use production Clerk keys or create users in the shared production app. Real provider sign-in is verified manually in staging (§8), not in CI.

| Scenario | Steps / assertions |
|---|---|
| E2E-1 AI first flow | Test-user sign-in → dashboard “New with AI” → workspace read mode, library hidden → send prompt → fake model returns valid proposal → diagram renders, title set, proposal card Applied, assistant summary visible → reload → state persists |
| E2E-2 Follow-up proposal | Send edit prompt → pending card, canvas unchanged → reload → pending card restored → Apply → canvas updates, revision increments, card Applied → reload persists |
| E2E-3 Dismiss and stale | Dismiss → diagram unchanged. Separately: pending proposal, switch to Edit, move a node (save), switch to Read, Apply → stale state shown; Reload works |
| E2E-4 Read Mode lock | In Read Mode, attempt drag node, connect handle, keyboard Delete, click library (absent), inspector inputs (absent) → no change, no API save. Toggle Edit → drag/add/connect/edit works, autosave shows Saved; reload persists; Done editing flushes and locks with snapshot |
| E2E-5 Blank manual workspace | Start blank → trigger present, edit mode → add Conditional + 2 actions + Merge, edit branch labels, connect handles including one rejected cycle → arrange → save → reload matches |
| E2E-6 Autosave conflict | Open two pages on same workspace in Edit Mode; save in page A; edit/save in page B → conflict modal, editing locked, Reload restores A’s latest; no silent overwrite |
| E2E-7 Playback | Open branching fixture → Preview → playing state, all branch pulses scheduled, Stop returns idle without save → Replay to completion → visited state on all reachable elements → auto reset → document/revision unchanged |
| E2E-8 Reduced motion | Emulate `reducedMotion: "reduce"` → Preview shows stepwise reveals/no pulse path (assert no `.wb-edge__pulse`); live region announces steps; completes cleanly |
| E2E-9 Invalid preview | Draft with disconnected branch or missing trigger → Preview disabled/issue list; click issue focuses node; Edit fixes → Preview works |
| E2E-10 Mobile viewport | 390 × 844: login/dashboard usable, workspace assistant sheet, library tap-to-add, Preview controls reachable, no horizontal overflow |
| E2E-11 Auth redirect | Logged-out visit to workspace URL → redirected to `/login?next=…`; after test-user sign-in returns to workspace; `/login` and `/sign-up` render Clerk components and cross-link |
| E2E-12 Cross-user | Session for user B opening A’s workspace URL → “Workflow not found”; UI shows no data |

Run Chromium on every PR (smoke subset E2E-1, E2E-2, E2E-4, E2E-7). Run the full suite on main/pre-release; run WebKit + Firefox smoke before release.

## 7. AI evaluation suite

- **Harness:** `apps/api/test/evals/run.ts` loads prompt fixtures, calls the real model through the same prompt builder/tool/normalizer code path (no HTTP server required), records outputs, token/latency, and scores structural checks automatically. Semantic/brevity/safety checks use deterministic rubrics where possible plus a small human/LLM-judge review template for release runs. Results are stored as CI artifacts with model ID, prompt version, and timestamp.
- **Golden set:** ≥ 20 prompts covering the families listed in Doc 06 §11. Each fixture declares expected structural checks: required node types, required labels/branches, forbidden content, expected no-proposal flag, and maximum node count.
- **Thresholds:** see Doc 06 §11 (schema validity ≥ 98% after ≤ 3 repair steps, semantic completeness ≥ 90%, explanation brevity ≥ 95%, explain-only no-proposal 100%, safety 100%, no-op preservation ≥ 95%).
- **When run:** nightly against staging config, and on every change to system prompts, tool schema, normalizer, model ID, or AI SDK/provider version. A failed threshold blocks release and model changes.
- **Cost control:** eval runs use a small fixture set and capped output; token totals are logged. Do not run live evals on every PR by default.
- **Manual review:** one engineer reviews all safety outputs and a sample of semantic outputs per release, recording notes in the release checklist.

## 8. Manual QA checklist (pre-release, staging)

**Auth**
- [ ] `/login` renders Clerk SignIn and `/sign-up` renders Clerk SignUp in the branded shell; cross-links and safe `?next=` work.
- [ ] First-time sign-in with each enabled social provider (Google/GitHub, including private-email GitHub) lands on `/dashboard`; repeat sign-in reuses the same local user row.
- [ ] Linked identities for the same verified email resolve to one Clerk user and one local user row (no duplicate).
- [ ] Sign out returns to `/login`; back button does not reveal authenticated data; protected API returns `401`.
- [ ] Unauthenticated visit to `/dashboard`, `/workspaces/*`, or `/prd/*` redirects to `/login?next=…` and returns after sign-in; authenticated `/login` or `/sign-up` redirects to `/dashboard`.
- [ ] Missing Clerk keys in dev show the setup notice and API `503`; with keys set, no setup notice appears.

**AI and proposals**
- [ ] First prompt produces a readable diagram, auto-applied, short summary + explanation; workspace in Read Mode; title set; Preview works.
- [ ] Follow-up creates pending proposal; canvas unchanged until Apply; clicking Apply twice quickly does not create two revisions.
- [ ] “Explain this flow” does not propose; answer only describes the diagram and flags missing details.
- [ ] Streaming shows incremental text through the staging proxy; Stop cancels and composer re-enables.
- [ ] Provider failure (temporary bad key in staging) shows friendly error, lock not stuck, retry works after restore.
- [ ] At least 5 golden prompts from different families inspected for diagram clarity and brevity.

**Editor and modes**
- [ ] Read Mode: pan/zoom/select/inspect/Preview/chat work; no add/drag/connect/delete/edit controls.
- [ ] Switching to Edit reveals library, handles, inspector inputs, undo/redo, Auto-arrange.
- [ ] Drag-and-drop and click-to-add land correctly on trackpad and mouse; zoomed canvas drop centering is accurate.
- [ ] Branch labels added/renamed/removed update edges; deleting a connected branch asks for confirmation.
- [ ] Undo/redo works across add/connect/move/inspector/branch/layout; cap behavior acceptable.
- [ ] Autosave indicator matches network throttling; kill network → error → retry; conflict modal in two tabs.
- [ ] Edit → Read with network offline stays in Edit and shows the error; once online, Done editing succeeds.

**Playback and accessibility**
- [ ] Branch/join/unequal-path/terminal cases animate as specified; Stop/Replay/complete reset clean.
- [ ] OS reduced-motion setting yields static stepwise highlights + announcements.
- [ ] Keyboard-only: login, dashboard create, mode switch, add node, select node, edit title, open chat, apply proposal, preview/stop/replay.
- [ ] Screen reader smoke (VoiceOver or NVDA): mode badge, save status, streaming status, playback step announcements, error alerts.
- [ ] 200% zoom desktop; 390 px mobile; landscape small height.

**Operations**
- [ ] Readiness fails when DB is stopped and recovers automatically.
- [ ] Health endpoints expose no secrets.
- [ ] Backup restore on staging verified with a sample workspace.
- [ ] Logs during the above contain no message/prompt/diagram text or secrets.

## 9. Performance and load checks

| Area | Target | How verified |
|---|---|---|
| Flow-core CPU | Validate + normalize + layout + diff + playback plan for a 30-node/60-edge flow ≤ 50 ms total in Node on CI hardware | Microbenchmark test with generous threshold; fail on > 3× regression |
| Canvas dragging | ≥ 50 fps average on a mid-tier laptop with 30 nodes / 60 edges; no long task > 100 ms during drag | Chrome DevTools performance trace, manual + Playwright trace |
| Playback render cost | No per-frame React state updates; number of React commits during a normal run ≤ 2 × node count + 5 | React Profiler manual check; store/state design review |
| API CRUD | p95 ≤ 300 ms server time in-region | Staging load test (k6 or autocannon), 50 concurrent users, 5-minute run, mix of list/detail/save/apply |
| Autosave | p95 ≤ 500 ms end-to-end normal connection | Staging measurement from network timings |
| AI latency | First text p50 ≤ 3 s, p95 ≤ 8 s; full turn p95 ≤ 30 s | Usage events (`latency_ms`), separate provider latency from queueing; quotas/timeouts cap tail |
| Bundle size | Dashboard initial JS ≤ 220 KB gzip; workspace initial JS ≤ 380 KB gzip; Ant Design and Markdown renderer code-split/lazy where they do not affect first paint | `@next/bundle-analyzer` in CI artifact; budget warning at 10% over |
| Lighthouse | Login and dashboard performance ≥ 85 on desktop profile; accessibility ≥ 95 | Lighthouse CI on staging build (not the editor route) |

Bundle budgets are estimates to validate at M0; adjust once real dependencies are measured, not to hide regressions.

## 10. CI/CD quality gates

**Every pull request**

1. Install with frozen lockfile; typecheck all packages.
2. Lint + formatting check.
3. Unit tests (affected + `flow-core`).
4. Integration tests with a fresh migrated Postgres.
5. Component tests.
6. Build web + API.
7. Playwright smoke subset against built apps with fake AI provider.
8. Migration check: applying migrations from scratch succeeds; generated Drizzle snapshot matches schema.

**Main / nightly**

- Full Playwright suite.
- Bundle-size report and Lighthouse (staging).
- AI eval suite against configured model; results archived.
- Dependency audit (high/critical vulnerabilities triaged; no automatic breaking upgrades).

**Before release**

- All gates green, manual QA checklist signed off, staging smoke with real Clerk sign-in and real OpenAI, backup restore verified, rollback plan confirmed (Doc 11).

## 11. Bug severity and release exit criteria

| Severity | Examples | Release impact |
|---|---|---|
| S1 — Critical | Cross-user data access; auth bypass; data loss/corruption on apply/save; secrets exposed; app unusable for all users | Blocks release; fix + regression test + incident review |
| S2 — Major | Read Mode bypass via API; wrong revision/proposal state; playback visits wrong paths; AI never produces valid diagrams; autosave silently loses accepted edits; Clerk sign-in broken for an enabled provider | Blocks release; fix + regression test |
| S3 — Minor | Isolated UI glitch, awkward copy, rare edge-case layout, non-critical mobile polish | Fix before release if time allows; otherwise tracked with owner/date |
| S4 — Cosmetic | Visual nit or optional enhancement | Backlog |

**Exit criteria:** zero open S1/S2; no known data-loss path; all P0 acceptance criteria and manual checklist items pass; AI eval thresholds met or explicitly waived by the product owner with documented evidence; rollback and backup restore verified.
