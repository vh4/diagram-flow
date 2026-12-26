# 09 — Testing & Quality

## 1. Strategy and environments

Test layers, from fastest to broadest:

1. **Unit** — `@wb/prd-core` (schema, semantic validation, diff, sequence layout, Markdown), `@wb/prd-assistant` (prompt builders, mock generator), web pure helpers, API service helpers.
2. **Integration (API + real PostgreSQL)** — route auth/ownership, transactions, locks, quotas, SSE framing, sanitization, proposal lifecycle, concurrency.
3. **Component (web)** — renderers, proposal cards, reader, TOC, workspace store, export/print helpers, keyboard/responsive states.
4. **End-to-end (Playwright)** — real browser flows against a running web + API + test database with deterministic mock provider (plus optional live-provider smoke in staging).
5. **AI evals** — deterministic contract checks in CI; live GPT-4o quality rubric on a scheduled/pre-release basis (Doc 07 §10).
6. **Manual/visual QA** — print output, cross-browser, long-content visual sweeps, accessibility spot checks.

Environments:

- **CI/local unit + integration**: dedicated local/test PostgreSQL database; migrations applied to an empty test database (or isolated schema). No shared dev data.
- **E2E**: test database + `AI_PROVIDER=mock`, Clerk auth test fixtures or a dedicated Clerk test instance, ephemeral server processes; tests create only their own temporary users/projects and never touch existing user workspaces or create users in the shared Clerk app. Developer environments must not point tests at personal workspaces; E2E may clean up only projects it created.
- **Staging live eval (optional/opt-in)**: real key via secret manager; synthetic prompts only; no real customer data.

## 2. Test data and fixtures

- Canonical document fixtures live in `@wb/prd-core` test fixtures (Doc 06 §9): complete booking SaaS doc, minimal valid doc, invalid schema/semantic variants, edge valid docs.
- API tests use a fixture builder to construct valid documents quickly (e.g., `makeValidPrdDocument({overrides})`), and mutate specific fields to hit each issue code.
- Mock provider tests cover recognized keywords, generic prompt, revision changes, question-only, and invalid-first/repair-succeeds simulated streams.
- Security payload set: `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `javascript:alert(1)`, SVG/`onload` strings, backtick fences (` ``` ` and ` ```` `), long unbroken strings for overflow, newline injections in labels.
- All test fixtures are synthetic; no secrets or real personal data.

## 3. Unit tests — `@wb/prd-core`

### 3.1 Schema and validation

- Valid complete and minimal fixtures pass; normalized output is stable across repeated runs.
- Boundary lengths and counts: for each bounded string and array, test min, max, one-below-min, one-above-max. Key collections:
  - Top-level: 1–4 personas, 3–10 inScope, 2–8 outOfScope, 4–10 user stories, 4–12 FRs, 4–10 NFRs, 3–6 metrics, 3–10 components, 2–8 entities, 2–12 fields/entity, 3–15 endpoints, 1–2 sequence diagrams, 2–7 participants, 3–30 leaf ops, 1–2 flow diagrams (3–20 nodes, 2–30 edges), 4–7 build phases, 2–6 tasks/phase, 12–30 total tasks, 2–6 risks, exactly 8 lifecycle stages.
- Semantic rules each have a failing fixture asserting the exact code/path:
  - duplicate/invalid IDs; missing persona reference; missing security/performance/mixed NFR categories; non-numeric metric target; duplicate component/entity/field/endpoint; endpoint path not starting `/`.
  - sequence: unknown participant, unused participant, depth 3, > 4 blocks, > 24 messages, > 30 leaf ops, single-branch alt, duplicate branch condition.
  - flow: invalid `validateFlowStrict` graph, node without description, > 20 nodes, > 30 edges; issue paths reference the diagram index.
  - build plan: dependency missing, self-dependency, forward-phase dependency, cycle, wrong phase/task counts; commands/estimates bounds.
  - lifecycle: missing stage, duplicate stage, wrong order, wrong count.
  - placeholder text matches (`lorem ipsum`, `TODO`, `TBD`, `[insert`, `{{`); legitimate words like "todos" not falsely rejected (word boundary check).
  - document serialized > 65,536 bytes rejected.
- `schemaVersion` other than 1 → `SCHEMA_ERROR`.
- Unknown fields rejected at every object level.
- Normalization: trims, collapses excess newlines, drops empty optional arrays, does not alter content semantics, re-layouts flow positions deterministically.

### 3.2 Diff

- `diffPrdSections(null, doc)` → all 13 canonical keys in order.
- Identical normalized docs → `[]`.
- Single-section change returns only that key; multiple changes ordered canonically; `meta` change excluded.
- Array order changes count as a section change; removed/added items detected.

### 3.3 Sequence layout

- Snapshot tests for: simple 3-participant diagram; self-message; 7 participants wide layout; nested alt with 2–3 branches; opt/loop; note wrapping; long labels (3-line clamp); long participant names (2-line clamp); max blocks.
- Invariants (property-style over fixtures):
  - Deterministic output for same input.
  - Participant columns ordered left-to-right by index; column spacing 184; width = max(participants*184 + 48, 640).
  - No element geometry exceeds diagram bounds; bottom padding 16; min gaps respect constants in Doc 02 §8.10.
  - Every message row increases y monotonically; block frames contain all nested rows; branch separators within frame.
  - Label wrapping respects max lines and adds ellipsis when clamped; no overflow beyond message label max width.
  - Depth ≤ 2 produces bounded frame indentation; layout returns a validation error or falls back safely if given deepest legal input.
- Rendering tests (web) confirm SVG uses layout coordinates, maps styles (`sync` filled arrow, `async` open arrow, `return` dashed), applies accessible labels/titles, and renders the accessible fallback step list.

### 3.4 Markdown export

- Golden snapshot for the complete fixture (all 15 sections, tables, checklists, build tasks with dependencies/commands, lifecycle stages, risks).
- Sequence Mermaid mapping for every step kind, nested blocks, self-message, notes, aliases; labels sanitized (backticks/semicolons/newlines/quotes).
- Flow Mermaid mapping: TD graph, aliases, escaped labels, edge labels from branch outputs, details list with descriptions.
- `safeFence`: content containing 3, 4, 10 backticks produces fence length respectively 4, 5, 11; nested fences safe.
- `markdownFilename`: unicode titles, spaces, punctuation, and titles with only punctuation/emoji falling back to slug `prd` → `prd-prd.md` (the title itself is validated non-empty); max 60-char slug.
- Determinism: repeated export identical.
- No raw HTML tags introduced by serializer; user text preserved as text; pipe characters escaped in tables.
- Download helper (web): correct MIME/filename, revokes object URL, handles empty-document disabled state.

### 3.5 Mock generator and prompt builders (`@wb/prd-assistant`)

- Mock docs validate for all keyword families and generic prompts; first generation vs revision behavior; question-only returns text/no tool; revision clone produces valid doc with non-empty diff; deterministic snapshots.
- System prompt snapshot includes all mandatory rule groups; state message snapshot for new project vs existing doc vs pending proposal; history/state never includes secrets or tool args.
- `formatPrdIssues` caps at 12, stable ordering, path + concise reason only.

## 4. API integration tests

Run against real PostgreSQL with migrations applied and the existing Clerk auth test fixtures/stubs (dedicated test instance or injected `getAuth` + `resolveAuthUser` boundary; never create users in the shared Clerk app). Every endpoint uses `requireAuth` and origin on mutations.

### 4.1 Projects

- `POST /prd-projects`: default title `Untitled PRD`; explicit title; trims/rejects empty/>80/unknown fields; returns 201 with `{project, document:null, conversation:{id}}` and creates conversation + empty `prd_documents` row.
- Daily project limit: creating up to 20 succeeds; 21st returns 429 details `{quota:"prd_projects", ...}`; archived projects still count toward same-day limit; next UTC day resets (freeze clock/fixture).
- `GET /prd-projects`: owner-only, excludes archived; summaries include `hasDocument`, `revision`, `stats` counts matching document (nulls when no document).
- `GET /prd-projects/:id`: owner 200 with document/conversation/pendingProposal (most recent pending only); rev0 doc null; unknown/other-user/archived/malformed ID → identical 404 envelope.
- `PATCH`: rename trims/validates; does not change document `meta.title`; ownership/404; archived 404; response `{project}`.
- `DELETE`: 204, sets `archived_at`, subsequent GET/chat/apply/PATCH/DELETE all 404; other user's project unchanged.

### 4.2 Conversation hydration

- Default limit 100; `limit=1..200`; returns messages oldest→newest last N; proposals newest-first max 50 with pending first by recency (assert order); after more than 50 proposals only newest 50; query >200/0/non-int → 422.
- Message parts shape: user text; assistant text; tool part has sanitized `input` with only `summary`, full `output` `PrdProposalToolOutput`; never any document content inside parts (assert serialized parts do not contain document field values).
- Error/cancelled message metadata and tool output variants hydrate correctly.
- Conversation fetch on other user's project → 404.

### 4.3 Chat pre-stream checks and concurrency

Order tests:

- 401 unauthenticated; 404 ownership/archived; 403 bad origin (no rows created); 413 >16 KB; 422 invalid body/clientMessageId non-UUID/text empty/>4000/unknown keys.
- Burst limiter: 3 requests pass, 4th within minute → 429 `prd_chat_burst` with retry seconds; reset/window behavior with test clock or separate limiter instance.
- Daily chat limit: seed 20 usage rows today (any status) → 429 `prd_chat_daily`; yesterday's rows don't count; rejected pre-stream requests don't add usage.
- Duplicate `clientMessageId`: first completes; replay returns 409 `DUPLICATE_MESSAGE` with no new rows/model call; replay while first active returns 409 `CHAT_IN_PROGRESS`.
- Lock: set `ai_generation_started_at` to now → concurrent chat 409 `CHAT_IN_PROGRESS`; lock older than stale threshold → acquired (old timestamp replaced), request proceeds.
- Model call not invoked for any rejected pre-stream request (spy provider).
- Concurrent valid requests to same project: exactly one proceeds, the other gets 409 `CHAT_IN_PROGRESS`; the loser's conditional lock update fails before message insertion or its transaction rolls back, so no orphan user/assistant messages exist—test no orphan rows.
- Concurrent requests to two projects of same user: allowed up to burst; both succeed with separate locks.

### 4.4 Generation and persistence behavior (fake/mock provider)

- First valid generation:
  - SSE events in order: `start`, `data-user`, text deltas, tool input (sanitized), tool output, `data-proposal` (applied true, proposal + document + title if changed), `data-assistant-done`, stream end.
  - DB: doc rev 1; version row `ai_create`; proposal status `applied`, `base_revision 0`, `applied_revision 1`, `resolved_at/by` set; title auto-updated only when still `Untitled PRD`; assistant message parts sanitized; usage row success recorded; project lock cleared.
  - If project title was custom before chat, it remains unchanged.
- Later valid change:
  - Doc unchanged rev 1; proposal pending base 1 with computed changed sections; version count unchanged; `data-proposal` applied false; usage recorded; lock cleared.
- Successive change supersedes prior pending: prior status `superseded`, resolved_at set; only one pending; unique index holds; new proposal references new assistant message.
- Unchanged candidate: no proposal doc/version changes; tool output `unchanged`; no `data-proposal`; assistant text stored; usage success.
- Semantic invalid then repair valid: model called with error feedback; valid second attempt applied/pending exactly once; finalized assistant parts contain only the final valid tool output (transient invalid repair output is not retained), with sanitized inputs and no candidate document content—test hydration shape and no leakage.
- Invalid on final attempt: no doc/proposal changes; assistant message `error` `AI_GENERATION_FAILED`; `data-assistant-error` emitted; usage error recorded; lock cleared.
- Schema-invalid tool input (InvalidToolInputError): raw args absent from DB/SSE/logs; repair path works; final failure marks error.
- Provider error before/after partial text: message error `AI_PROVIDER_ERROR`; partial text behavior matches contract; lock cleared; usage error; no proposal.
- Timeout: provider aborted at configured timeout; error event with safe code; lock cleared; usage error.
- Client abort/disconnect mid-stream: assistant message cancelled with partial text; no proposal if tool not committed; if auto-apply already committed, rev1 persists; lock cleared; usage cancelled.
- Drift scenario: simulate chat generation where document changes between pre-stream snapshot and tool execution? Lock prevents another chat, but direct DB revision injection during stream tests transactional re-read: candidate diff computed against new revision; pending `base_revision` equals new revision (or unchanged handled); test stale diff correctness.
- Generation lock cleared in all finish paths (`finally`), including thrown errors; test simulated thrown DB/provider error.
- Usage event has no content fields; token/latency nullable-safe.

### 4.5 Apply and discard

- Apply pending at matching base revision: 200 `{document, proposal}`; rev+1; version `ai_apply`; proposal applied with `applied_revision`, `resolved_*`; document equals proposal document; title unchanged; transaction atomic (simulate failure → no partial changes).
- Apply stale `baseRevision` (mismatch current rev): 409 `PROPOSAL_STALE`; doc/proposal unchanged; response includes safe current info/refetch guidance.
- Apply superseded/discarded → 409 `PROPOSAL_NOT_PENDING`; apply applied → 409 `PROPOSAL_NOT_PENDING`.
- Apply unknown/non-owned/other-project/archived → 404; origin invalid → 403; body invalid → 422.
- Apply candidate invalid (inject corrupted pending proposal row): 409 `PROPOSAL_INVALID` with capped issue details; no writes/revision change; proposal remains pending and error surfaced.
- Apply concurrency: two simultaneous applies with same base revision → one 200, one 409 stale (or not pending); single new revision; version unique.
- Discard pending: 200 `{proposal}` status discarded, resolved fields set; doc unchanged; repeat discard → 200 idempotent; discard applied/superseded → 409; discard non-owned → 404.
- Stale-lock takeover cleanup: seed an orphaned empty assistant placeholder (empty parts/text, no proposal) with a stale lock; next chat deletes it, hydration never returns it, and stale cleanup cannot delete non-empty assistant messages or linked proposals.
- Chat commit vs apply race (controlled transactions): if a pending proposal P is applied while a chat turn generates a next candidate C, row locks serialize the two commits. Acceptable outcomes: (a) P applies (doc rev+1, P applied), then C's transaction re-reads the new revision and creates a pending proposal with `base_revision = new rev`; or (b) C's transaction supersedes P first, then apply P returns `409 PROPOSAL_NOT_PENDING`. Assert no lost updates, at most one applied revision per step, unique pending constraint never violated, and `prd_documents.revision` equals the latest applied snapshot revision.
- After apply 409 stale, refetch shows actual current doc/proposal state.

### 4.6 Cascade and retention

- Deleting user cascades projects, documents, versions, conversations, messages, proposals; usage rows keep with null FKs.
- Deleting a project row cascades children; archive does not delete.

## 5. Web component and store tests

- **Store** (`prd-workspace-store`): load states (`loading`/`notFound`/`loadError`); message send optimistic user message + stream; text/tool chunk updates; `data-proposal` applied updates document+revision+title and inserts applied proposal; pending sets `pendingProposal`; `data-assistant-done` finalizes message; `data-assistant-error` sets error; stop aborts and marks cancelled; duplicate/409/lock errors surface friendly banners and trigger refetch; apply sets applying state, success updates doc and proposal, 409 stale triggers refetch and notice; discard success updates proposal and clears pending; reset clears state on unmount; no full document stored inside messages. Cross-tab behavior is refetch-based: the acting tab updates from the apply/discard JSON response, and another tab sees the resolved state after refetch/reload or on its next stale-409 response (no realtime SSE broadcast).
- **Proposal card**: all visual states from Doc 02 §8.6 (initial applied, applied revision, pending, applying, stale, discarded, superseded, invalid, unchanged tool output); changed section labels; Apply disabled unless pending + baseRevision matches; Discard idempotent UI; keyboard access.
- **Reader**: empty state vs document; cover title/one-liner/summary/revision/date; all sections render canonical order with expected counts; build task display IDs (`T{phase}.{task}`), dependency chips, commands code block + copy; lifecycle timeline 8 stages; risks table; long text wraps; TOC groups jump + active-section tracking via IntersectionObserver mock; section fallback error boundary when a renderer fails (no blank page).
- **Sequence diagram**: renders layout SVG with participants/messages/notes/blocks; Diagram/Steps toggle; Expand modal (focus trap/Escape/close return focus); long labels wrap/clamp; accessible `<title>`/`desc` and step list; rejects/falls back on malformed (should not occur) data.
- **Flow viewer**: read-only React Flow (`nodesDraggable=false`, `nodesConnectable=false`, zoom/pan enabled), nodes-as-list disclosure, default selected trigger node, click node updates detail panel, Expand modal, mobile detail below; no editing handles; print static SVG path uses same nodes/edges and numbered legend; verify static fallback for print (no canvas dependency in print route).
- **Reader layout**: three-column at ≥1280, two at 1024–1279, drawer below 1024; chat auto-opens on desktop only when appropriate, does not auto-open over print route; panel resize clamps bounds; mobile drawer open/close focus management; Export menu items disabled appropriately (Markdown/Print disabled when no document); workspace bar title edit, revision badge, Back to Workspaces, Sign out.
- **Library**: loading/empty/error; card stats from summaries; create inline loading/error/429; rename inline validation; delete confirmation and 404 refresh; timestamps; animation respects reduced motion.
- **Export/print helpers**: Markdown download calls blob/anchor with correct name; Print opens `/prd/{id}/print?autoprint=1`; print layout route waits fonts, calls `window.print()` once, hides interactive chrome, shows disclaimer; no external resource requests in print snapshot test where feasible.

## 6. Accessibility tests

- Automated axe checks on library (populated/empty), workspace (document, pending proposal, empty chat), expanded diagram modal, mobile drawer, print view (informational). Target: no serious/critical violations.
- Keyboard-only traversal: library actions, create/rename dialogs, chat composer/submit/stop, suggestion chips, proposal Apply/Discard, TOC links, Expand modal, Diagram/Steps toggle, flow node selection, Export menu, workspace bar.
- Focus visibility and focus order; modals/drawers trap focus and restore trigger; route changes announce/focus main heading; live regions for streaming status/errors and proposal resolution.
- Contrast for text, badges, diagram sequence styles (message labels, return/async arrows distinguished by dash/open arrow as well as color), block frames, table headers.
- Reduced motion: no mandatory animation; loading/spinner states still legible.
- Diagram semantics: `<svg role="img">` with `<title>`/`aria-label`; fallback ordered step/edge list; sequence note text readable; flow node list keyboard-selectable.
- Zoom 200% and narrow widths: no clipped essential controls; chat drawer scrolls; tables/diagrams have overflow containers.

## 7. End-to-end scenarios (Playwright)

Run with a Clerk test-user sign-in (dedicated Clerk dev instance or auth fixture) + mock provider + test DB; each test creates fresh user/project. Use deterministic mock keywords and assert no real workspaces are touched. Suggested specs:

1. **First PRD happy path**
   - Sign in via Clerk test user → header shows Workflows + PRD Docs → go to PRD Docs → empty library → create project inline (title optional) → workspace opens in read/empty state with chat onboarding suggestions visible (auto-open chat on mobile) → click a suggestion fills composer without sending → type app idea → send.
   - Assert user message optimistic, generating card with checklist visible, stop button enabled, assistant text streams, then document appears automatically (rev 1, title auto-updated if default), revision badge `Rev 1`, proposal card `applied` (initial), toast/status announced.
   - Assert all 13 sections present with headings; cover, TOC, counts; sequence diagram SVG visible with participants and toggle works; flow diagram shows trigger selected and detail panel content; build plan tasks + commands; lifecycle 8 stages; risks.
   - Refresh page → document/messages/proposal hydrate identically; no duplicate apply needed.
2. **Suggested prompt + custom title**
   - Create project with custom title → generation does not overwrite title; library card shows updated stats (2 sequence, 2 flow, phases/tasks).
3. **Follow-up change → pending → apply**
   - Send change prompt ("Add SMS reminders to the booking flow") → assistant explains, generating card, then pending proposal card with summary and changed section chips; revision remains 1; document unchanged.
   - Click Apply → card applying → reader updates (rev 2), new content visible (SMS requirement/task), toast; refresh shows rev 2 and proposal applied.
   - Verify `changedSections` chips match diff (e.g., scope/FR/build plan).
4. **Discard pending**
   - Send another change → pending → Discard → confirmation if designed → card discarded, pending banner cleared, doc stays rev 2; refresh consistent.
5. **Supersede**
   - Send change A → pending A → before applying, send change B → A becomes superseded, B pending; apply B → rev increments from correct base; both cards reflect final statuses after refresh.
6. **Unchanged + Q&A**
   - Question prompt ("Why is Stripe used?") → assistant text answer, no proposal card, revision unchanged.
   - If mock supports identical re-request/unchanged path, assert tool output rendered as "No changes" without proposal; otherwise covered in integration/component tests.
7. **Stale apply across tabs**
   - Tab A opens workspace with pending proposal base rev 1. Tab B (same user) opens same project and applies → rev 2. Tab A clicks Apply (stale base) → gets stale notice + automatic refresh showing rev 2/applied; no data loss; only rev 2 exists.
8. **Invalid/repair & failure states**
   - Use mock control (test-only prompt keywords available only with `AI_PROVIDER=mock`, or fake-provider test harness) to simulate invalid-then-repair → success; and invalid-final → error message with retry, no doc corruption; provider error → inline error + Retry preserves composer; lock/duplicate simulated via API → friendly message.
9. **Export**
   - Click Download Markdown → Playwright download event; filename `{slug}-prd.md`; inspect content: starts with `# title`, contains all section headings, Mermaid sequence/flow fences, build plan, lifecycle, risks, disclaimer; no `<script` / raw unsafe HTML; fences valid.
   - Click Print / Save PDF → navigates to print route; assert print content (cover, all sections, static diagrams with legend) and no chat/TOC interactivity; intercept `window.print` to assert called once after fonts ready (when autoprint=1); back navigation works.
10. **Library management**
    - Rename project inline (validation empty/>80), card updates; delete with confirmation → disappears; direct URL to archived project shows not-found state; Back to Workspaces works; create 429 shows friendly limit message (test hook or seeded count).
11. **Navigation integration**
    - Header tabs switch Workflows ↔ PRD Docs preserving expected pages; workflow workspace top bar link opens PRD Docs; existing workflow page still renders unaffected; sign out from PRD workspace returns to login; direct `/prd` unauthenticated redirects to login.
12. **Responsive + mobile**
    - At 390×844: library stacks; workspace single column; chat drawer opens/closes, backdrop/focus; document readable; sequence diagram horizontally scrolls or scales without clipping controls; flow viewer nodes-as-list disclosure shows details; proposal actions reachable; Expand modal fits.
    - At 1024×768 and 1280×800 and 1440×900 assert column arrangements and no overlap/clipped buttons.
13. **Long content**
    - Use a near-max fixture (7 participants/24 messages/20-node flow/long text) via seeded project or mock variant; verify reader performance, diagram height/scroll containers, print pagination/legibility, TOC scroll behavior.
14. **Abort/stop**
    - Send long mock stream (test-controlled delay) → Stop → generation card stops, message marked cancelled, composer re-enabled, lock released; immediate resend works.

E2E should use stable `data-testid` attributes for key regions/actions and avoid brittle text selectors where content varies.

## 8. Visual and manual QA matrix

| Viewport | Screens | Checks |
|---|---|---|
| 1440×900 | Library, workspace document + pending, expanded sequence/flow modals, print preview | Three-column proportions, TOC active state, long labels wrap, modals centered, proposal card actions, print pages |
| 1280×800 | Workspace with chat open, proposal pending, TOC | Minimum 3-column breakpoint, content readable width, no horizontal page overflow |
| 1024×768 | Workspace two-column, chat dock/toggle, diagrams | Layout per UX spec, diagrams fit/scroll, proposal actions visible |
| 390×844 | Library, empty workspace, chat drawer, document, proposal, modals | No overlap; sticky bars; touch targets ≥ 44px; Sequence/Flow expand usable; tables scroll |
| Print / PDF (A4 + Letter) | Complete and minimal docs | Cover, headings, page breaks avoid splitting cards/diagrams/tables; static diagrams legible; footer disclaimer; no clipped wide sequence diagrams (scale/rotate strategy per UX) |

Cross-browser: latest Chrome, Safari, Firefox (macOS) for reader, sequence SVG, print dialog sanity, download. Visual regressions: optional Playwright screenshots for key states after stabilization.

Manual checklist items that automation cannot fully cover: printed PDF legibility on A4/Letter, font loading in print, Mermaid exported file rendering in a standard viewer (GitHub/VS Code preview), screen reader pass for diagrams, long-document scroll/TOC comfort, reduced-motion.

## 9. Performance budgets

| Path | Budget | Measurement |
|---|---|---|
| Library initial load (warm API) | ≤ 2.0 s LCP on desktop local/prod-like; ≤ 3.0 s on mid mobile | Lighthouse/Playwright timing |
| Workspace open with existing doc | Document interactive ≤ 2.0 s; messages hydration ≤ 1.5 s | Timing marks; API p95 fetch ≤ 500 ms local/prod-like |
| Reader render large doc (near max 64 KB) | ≤ 200 ms scripting after data available; no long task > 200 ms | Performance marks/Profiler |
| Sequence layout + SVG render (30 ops, 7 participants, depth 2) | Layout ≤ 5 ms; render ≤ 100 ms | Unit benchmark/Playwright |
| Flow viewer (20 nodes, 30 edges) | First render + fitView ≤ 300 ms | Component benchmark/Playwright |
| Markdown export (max doc) | ≤ 50 ms main-thread; download triggers immediately | Performance marks |
| Chat streaming UI | User message appears ≤ 100 ms after send; tokens render without layout thrash; scroll stable | E2E timing/Profiler |
| Generation latency (mock) | End-to-end happy path test completes within a few seconds | E2E budget |
| Generation latency (live) | p50 ≤ 60 s; p90 ≤ 110 s; timeout 120 s | Eval metrics from usage rows/logs |
| API chat pre-stream validation | p95 ≤ 50 ms excluding DB pool wait | Integration timing/logs |

Treat regressions beyond budgets as release blockers unless explicitly waived with rationale.

## 10. CI and release gates

Per pull request (blocking):

- Typecheck all packages (`@wb/prd-core`, `@wb/prd-assistant`, `@wb/api`, `@wb/web`, `@wb/db`), lint, format check.
- Unit tests for `prd-core`, `prd-assistant`, web helpers/store/components.
- API integration tests on PostgreSQL service + migrations.
- Build web and API.
- Security-oriented automated checks from Doc 08 §10 where automatable (auth/ownership matrix, sanitization, log capture, XSS rendering, markdown fence tests).

Pre-release / staging (blocking for launch, may be manual/scheduled):

- Full E2E suite (mock provider) green on Chromium; smoke on WebKit/Firefox.
- Live GPT-4o eval suite met gates in Doc 07 §10.2; latency/tokens recorded.
- Visual QA matrix complete; print PDF checked on A4 + Letter; Mermaid export viewed in a standard Markdown preview.
- Accessibility checks (axe + manual keyboard/screen reader smoke).
- Security checklist Doc 08 §10 complete; migration tested forward/rollback on staging copy; production env guard verified.
- Performance budgets verified on staging.

Definition of done for any PRD feature slice: tests added for new behavior and edge cases, no content in logs, schema/contract docs updated when changed, mock path updated, and any new env var added to `.env.example` with empty placeholder plus `env.ts` validation.

## 11. Known testing risks and mitigations

| Risk | Mitigation |
|---|---|
| Mock documents drift from real model output shape | Mock uses the same Zod schema and validator; CI validates both; live evals catch realism gaps |
| SSE/streaming timing makes tests flaky | Fake provider emits deterministic chunks; await explicit stream end markers; avoid fixed sleeps except controlled mock delay via test config |
| Concurrency tests are hard to make reproducible | Use DB-level coordination/latches in integration tests (pause after lock acquisition or before commit via test hook) rather than timing races |
| Print rendering depends on browser/OS | Assert DOM/styles at print media via Playwright `emulateMedia({media:"print"})`; manual PDF check on target browsers; avoid canvas-based flow in print |
| AI evaluation variance/cost | Deterministic contract layer blocks CI; live evals scheduled/manual with fixed prompt set and recorded baseline; judge rubric plus concrete validation metrics |
| Long-content visual regressions | Dedicated near-max fixtures in component/E2E/visual QA; geometry invariant tests for diagrams |
| Test data leaking into developer DB | Dedicated test database; E2E cleanup scoped to created IDs; never run cleanup against unknown workspaces |
