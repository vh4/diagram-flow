# 10 — Delivery Roadmap

## 1. Planning assumptions

- Estimates are in **engineer-days (ed)** for an engineer familiar with the existing codebase, including implementation, unit/integration tests, and self-review; they exclude major scope changes discovered mid-build.
- Total effort: **20–26 ed**. With two engineers working in parallel (one backend/packages, one frontend/renderers after the contract foundation), wall-clock time is roughly **12–16 working days**, plus review/QA buffering.
- Planning is complete before implementation starts. After this pack is accepted, implementation begins with PRD-M0; no PRD frontend or backend code is written before the contracts in Docs 04–07 are frozen.
- Existing Workflows features must remain unaffected; the new feature is additive at the route, database, env, and navigation layers.
- Live GPT-4o evals require an API key and cost budget; mock-based development and CI must not depend on external calls.

## 2. Milestones

```mermaid
flowchart LR
    M0["PRD-M0<br/>Contracts & prd-core<br/>2–3 ed"] --> M1["PRD-M1<br/>DB & project API<br/>3–4 ed"]
    M1 --> M2["PRD-M2<br/>AI pipeline & proposals<br/>3–4 ed"]
    M0 --> M3["PRD-M3<br/>Web shell, library, workspace, chat<br/>4–5 ed"]
    M2 --> M3
    M3 --> M4["PRD-M4<br/>Renderers, diagrams, export<br/>5–6 ed"]
    M0 --> M4
    M2 --> M5["PRD-M5<br/>Hardening, E2E, launch readiness<br/>3–4 ed"]
    M4 --> M5
```

M2 depends on M1 (persistence and transactions) and M0 (validator/prompts). M3 can start against the frozen API contract and mock handlers as soon as M0 is done, then integrate against M2. Renderer components in M4 (sequence SVG, flow viewer, print) can start after M0 in parallel with M3, but final wiring depends on the workspace shell. M5 requires both M2 and M4 complete.

### PRD-M0 — Contract foundation and `@wb/prd-core` (2–3 ed)

**Goal:** Freeze the document contract and prove validation/layout/export before any persistence or UI depends on it.

Deliverables:

- Workspace packages `packages/prd-core` and `packages/prd-assistant` wired into pnpm/Turborepo, builds, lint, and test config; dependencies limited to `zod` + `@wb/flow-core` for `prd-core`.
- `PrdDocumentV1` types, limits, constants, strict Zod schemas, ID patterns, and `PRD_SECTION_KEYS` per Doc 06.
- `normalizePrdDocument`, `validatePrdDocument` with all semantic rules and issue codes, `formatPrdIssues`.
- `diffPrdSections`, `changedSectionLabels`.
- `layoutSequenceDiagram` implementing the geometry constants and wrapping/clamping rules in Doc 02 §8.10, with invariant tests.
- `prdDocumentToMarkdown`, `markdownFilename`, `safeFence` with golden snapshots and escaping tests.
- Canonical fixtures (complete, minimal, invalid schema/semantic matrix, max-edge/backtick) and unit test suite.
- If any small fix is needed in `@wb/flow-core` exports for validation/layout reuse, keep it backward-compatible and covered by its tests.
- Confirm open questions in Doc 12 that affect contracts (especially OQ-PRD-08 title behavior) before freezing.

**Exit criteria:** all `prd-core` tests green; complete fixture validates; every invalid fixture maps to the expected issue code/path; Markdown and layout snapshots reviewed; package typechecks and builds; contract docs 06 in sync.

### PRD-M1 — Persistence and project API (3–4 ed)

**Goal:** Store and serve owner-scoped PRD projects, documents, conversations, and proposals foundations with the API contract.

Deliverables:

- Drizzle schema additions for `prd_version_source` enum and seven `prd_*` tables with all constraints/indexes matching `database/prd-schema.sql`; named Drizzle migration generated and reviewed.
- Env additions in `apps/api/src/env.ts` with defaults, bounds, and `PRD_AI_LOCK_STALE_MS > PRD_AI_TIMEOUT_MS` validation; `.env.example` updates (non-secret defaults/comments; secret placeholders remain empty).
- `prd-project-service` and `prd-projects` router: `POST`, `GET` list, `GET` detail, `PATCH`, `DELETE`; conversation creation on project create; default title; stats for summaries; daily project limit.
- `GET /:projectId/conversation` hydration shape (messages/proposals queries, limit bounds, 50-proposal cap, sanitization DTO mapping) — returning empty collections until M2 writes data.
- DTOs, error codes, origin/auth wiring, malformed-ID 404 handling, owner/archived scoping helper reused by later services.
- API integration test harness and tests for project CRUD, ownership/404 indistinguishability, CSRF/origin, limits, stats, cascade, daily project quota, conversation hydration shape.
- Extract or reuse shared SSE helpers only as needed for M2 (no behavior change to workflow chat).

**Exit criteria:** migration applies cleanly to an empty and existing database; all project/hydration integration tests pass; unauth/non-owner/archived/origin cases verified; existing workflow tests remain green; no regression in existing endpoints.

### PRD-M2 — AI generation pipeline and proposal lifecycle (3–4 ed)

**Goal:** Turn chat into validated documents with safe auto-apply/proposal behavior, quotas, locks, and sanitized streaming.

Deliverables:

- `@wb/prd-assistant`: `buildPrdSystemPrompt`, `buildPrdStateMessage`, history formatting, `formatPrdIssues`, deterministic mock generator (first/revision/question/unchanged and invalid-repair test controls), prompt snapshots.
- `prd-tool-schema` and `proposePrdDocument` tool with Zod schema, validation/repair loop (max three tool attempts), step limit and tool disabling on final step, mock/OpenAI provider selection with existing env fallback rules.
- `prd-chat-service`: pre-stream check order (ownership, origin, body, burst, daily chat quota, duplicate/lock), transaction-safe message insertion, generation lock acquire/release/cleanup, SSE events matching Doc 05 including sanitized tool input and `tool-input-error` omission, `data-proposal`, `data-assistant-done`, `data-assistant-error`, usage recording without content.
- Proposal persistence transaction (auto-apply rev 1 + snapshot + applied proposal + conditional title update; later pending + supersede; unchanged no-op; drift re-read) and proposal service apply/discard with baseRevision check, revalidation on apply, idempotent discard, status errors.
- `proposals` routes: apply and discard.
- Rate limiters: PRD burst limiter, chat/day and project/day counting, per-project generation lock with stale threshold.
- Integration tests per Doc 09 §4.3–4.6 using fake/mock provider: stream sequence, persistence, repair, failure/timeout/cancel, lock/dup/quotas, apply/discard/stale, race conditions, sanitization, usage.
- Optional live-provider smoke run against GPT-4o (2–3 prompts) in staging with key; record validity and latency.

**Exit criteria:** all chat/proposal integration tests pass; no candidate document appears in message parts, SSE tool inputs, or logs; lock always released on all finish paths; first auto-apply and later pending behavior verified; failed turns leave prior document/proposal untouched; existing workflow chat tests pass.

### PRD-M3 — Web shell, library, workspace, and chat UI (4–5 ed)

**Goal:** Users can navigate to PRD Docs, manage projects, chat to create/revise, and resolve proposals.

Deliverables:

- Shared header tabs (`Workflows` → `/dashboard`, `PRD Docs` → `/prd`) consistent across dashboard/PRD pages, preserving existing dashboard controls; compact PRD Docs link in existing workflow canvas top bar; mobile navigation behavior per Doc 02.
- Web API client (`prd-client.ts`), PRD types, and `prd-workspace-store` with load/send/stop/apply/discard/rename, SSE handling/reconciliation, error states, reset.
- `/prd` library: loading/error/empty states; project cards with stats/timestamps; inline create (title optional, 429 handling), rename, delete confirmation, search; navigation to workspace.
- `/prd/[projectId]` workspace shell: focused workspace bar (editable title, revision badge, Export placeholder/new-tab actions, Back to Workflows, Sign out); desktop 3-column / tablet 2-column / mobile single-column + chat slide-over drawer with auto-open when no document; focus management.
- Chat panel: onboarding heading, suggestion chips filling composer only, composer with length limit/counter, send/stop, optimistic user message, streamed assistant text, generating card with five-pillar checklist, error/retry, mobile drawer behavior.
- Proposal review UI: pending banner/cards, summary, changed section chips, Apply/Discard with pending/applying/stale/superseded/discarded/invalid/unchanged states, resolution handling across tabs, stale 409 refetch flow.
- Store/component tests and initial E2E paths using M2 backend: sign-in → create → generate → apply/discard → refresh hydrate; cross-tab resolution is refetch-based (no realtime broadcast).
- Renderer placeholders behind the real document contract if M4 is not yet merged (no fake schema).

**Exit criteria:** E2E happy path, follow-up pending/apply/discard, supersede, Q&A, and stale-across-tabs pass with mock provider; mobile drawer/keyboard basics pass; existing dashboard navigation unchanged; no unhandled error states.

### PRD-M4 — Document renderers, diagrams, and export (5–6 ed)

**Goal:** The generated document is readable, navigable, printable, and exportable with complete diagrams and build/lifecycle views.

Deliverables:

- Document cover (meta title/one-liner/summary, revision, updated date, AI-draft note) and reader with all 13 sections in canonical order; section error boundaries and safe empty/fallback states.
- TOC groups Product / Architecture / Delivery, anchor navigation, active-section tracking, responsive TOC behavior.
- Sequence diagram: `SequenceDiagramSvg` driven by `layoutSequenceDiagram`; message/note/block rendering and arrow styles; overflow container; Diagram/Steps toggle; accessible fallback list; Expand modal with focus trap/Escape/return focus.
- Flow diagram: read-only `@xyflow/react` viewer from embedded `FlowDocumentV1` + `layoutFlow`; `nodesDraggable=false`, `nodesConnectable=false`, fitView; default selected trigger node; 420px desktop / 360px mobile height; detail panel below (title/type/subtitle/description/outgoing); nodes-as-list disclosure; Expand modal 94vw×88vh; no editing affordances.
- Build plan: phase timeline, task cards with display IDs (`T{phase}.{task}`), estimate, deliverables, acceptance criteria, `Done when` mapping, dependency chips, command code blocks with copy.
- Lifecycle: eight-stage timeline/cards with purpose, activities, deliverables, exit criteria, owners, tools.
- Risks table; success metrics and NFR tables; architecture components/data model/API sections; personas/scope/user stories/FRs per Doc 02.
- `/prd/[projectId]/print`: print layout using static `FlowDiagramSvg` and pure SVG sequence diagrams, numbered legend, page-break CSS, `document.fonts.ready`, `window.print()` once when `autoprint=1`, disclaimer footer, Back to document/Print hidden on print; handles missing document and load errors.
- Export menu: Download Markdown (client-side blob, `{slug}-prd.md`, disabled when empty), Print / Save PDF opens print route in new tab; menu a11y.
- Component/visual tests: renderer snapshots, geometry/overflow checks, export/markdown tests at web level, print media checks; near-max fixture visual QA.
- Complete relevant E2E specs: diagrams toggle/expand/select, export download content, print route, long content, responsive checks.

**Exit criteria:** complete mock document renders every section with diagrams, build plan, lifecycle, risks; Markdown file downloads with valid headings/Mermaid/fences and no unsafe HTML; print view stays readable on A4 and Letter without interactive chrome; accessibility checks pass for core flows; performance budgets met.

### PRD-M5 — Hardening, E2E coverage, and launch readiness (3–4 ed)

**Goal:** Prove correctness, safety, performance, and operability; prepare staged rollout.

Deliverables:

- Full Playwright suite per Doc 09 §7 (including failure/repair via mock control, abort, export, stale, mobile) on the target browser set.
- Live GPT-4o eval run on the ≥12-prompt suite (Doc 07 §10.2); record validity, latency, token usage, rubric scores; address prompt/schema issues found.
- Security verification checklist (Doc 08 §10) complete: ownership/404 matrix, origin tests, XSS payload sweep across reader/print/proposal cards, sanitization, log capture, env production guard, dependency audit.
- Performance profiling against Doc 09 §9 budgets; fix any long tasks/render issues.
- Operational readiness: env documentation, migration rehearsal on staging snapshot, rollback rehearsal, alert thresholds, dashboard/query for usage/latency/errors, runbooks reviewed.
- Docs reconciliation: update 04–07 for any implementation-driven contract nuance; update root docs README; finalize open-question answers or confirm defaults.
- Launch checklist and rollback plan sign-off; demo script for stakeholders.

**Exit criteria:** all blocking CI checks and E2E suite green; live eval gates met or deviations explicitly accepted; security and visual QA checklists signed off; staging migration + smoke test + rollback validated; no open critical/major defects.

## 3. Dependency and sequencing summary

| Workstream | Depends on | Notes |
|---|---|---|
| `@wb/prd-core` (schema, validation, layout, Markdown) | Existing `@wb/flow-core` public API | Critical path; freeze before API/UI merge |
| DB migration + project API | Contracts (Doc 04/05), env additions | Additive; independent of AI provider |
| AI pipeline + proposals | Validator, persistence, env/model config | Mock-first; live smoke optional |
| Web shell/chat | API contract + M2 endpoints | Store can start against contract/mocks |
| Renderers/diagrams/print/export | `@wb/prd-core` layout/export, workspace shell | Sequence SVG and print static flow can start after M0 |
| Hardening/launch | All | Requires staging environment + key for evals |

**Parallelization with two engineers:** Engineer A owns `prd-core` → migration/project API → AI pipeline; Engineer B builds header/library/workspace/chat shell against the contract, then renderers/print/export. Both join for E2E, evals, and hardening. A single engineer follows M0 → M1 → M2 → M3 → M4 → M5 sequentially.

## 4. Cut lines and scope discipline

Non-negotiable (cannot be cut without revising this planning pack): complete five-pillar `PrdDocumentV1` with validation; sequence and flow diagrams; build plan and eight-stage lifecycle; first auto-apply + later pending Apply/Discard; owner scoping/404/CSRF; quotas/locks/duplicate protection; sanitized tool content; Markdown and print/PDF export; mobile usability and accessibility basics; automated tests for critical paths and security checks.

If schedule pressure appears, these are safe reductions that preserve the feature promise:

- Replace TOC active-section scroll-spy with basic anchor highlighting (keep TOC navigation).
- Simplify card/entry animations and modal transitions; keep reduced-motion compliance.
- Trim library search to a simple case-insensitive title filter; keep create/rename/delete/stats.
- Use a minimal clean print stylesheet rather than elaborate print ornamentation; keep static diagrams/legend, page-break rules, and disclaimer.
- Reduce optional visual snapshots/benchmark tooling; keep geometry invariants, golden Markdown snapshots, and E2E coverage.
- Keep live eval suite to the minimum 12 prompts; defer expanded 30-prompt regression set.
- Defer nice-to-have copy/tooltips polish and visual diff preview (already out of scope).

Already out of scope (do not pull in): manual editing, WYSIWYG, version restore UI, sharing/collaboration, DOCX/Notion/integrations, server-side PDF rendering, animated playback/MP4 for PRD flow diagrams, workflow↔PRD conversion, file/URL ingestion, browser extension.

## 5. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Model output often violates complex schema, causing repair failures | Medium | High | Prompt includes explicit limits/IDs; validation errors fed back precisely; up to two repairs; schema/limits stress-tested with GPT-4o evals before UI freeze; consider trimming optional fields if invalid rate is high (contract change) |
| First generation latency too long (>60 s typical) or token cap truncates | Medium | High | Document targets concise content; max output tokens 12k; prompt prioritizes completeness over prose; generating card sets expectations; timeout/error UX; measure p50/p90 in evals; future section-staged generation noted post-MVP |
| Sequence SVG layout bugs/overlap with long labels or 7 participants | Medium | Medium | Pure deterministic layout in core with constants and invariant tests; wrap/clamp rules; horizontal scroll container; visual QA with max fixtures; print scaling |
| Proposal drift/race bugs (apply vs generate vs supersede) | Medium | High | Single generation lock; transactional re-read on proposal creation; optimistic `baseRevision` on apply; conditional updates; unique partial pending index; concurrency integration tests |
| Scope creep into document editing or richer export | High | Medium | Clear out-of-scope list and cut lines; manual editing deferred; review requests against this pack |
| Content leakage into logs or message parts | Low/Medium | High | Sanitized DTO/tool parts by construction; tests assert no document content in parts/streams/logs; security checklist |
| Browser print differences (headers/footers, page breaks, diagram width) | Medium | Medium | Explicit `@media print` rules, static SVG, break-avoid, test in target browsers with A4/Letter; user-facing Print/Save PDF instructions |
| GPT-4o model availability/deprecation or cost changes | Low/Medium | Medium | Model via `OPENAI_MODEL` env; reuse existing provider config; evals record token/cost trends; swap model after validation; billing alerts |
| Existing Workflows regression from navigation/API changes | Low | High | Shared header/components tested; additive routes/tables/env; existing unit/E2E suite must stay green in CI |
| Test/runtime environment issues (DB, mock timing) | Low | Medium | Dedicated test DB; deterministic mock with test-controlled delays; transactional helpers; never use personal workspaces |
| Unclear product answers block contracts | Low | Medium | All OQs have working defaults in Doc 12; proceed with defaults unless user overrides |

## 6. Definition of done (feature)

- All FRs in Doc 01 implemented and verified by tests/manual checks; all five pillars present in generated documents; complete-package validation enforced.
- API contract and schema docs match implementation; migration committed and tested; `.env.example` updated; no secrets committed.
- Existing app functionality and tests unaffected.
- Security checklist passed; no content in logs/usage; production guards intact.
- Quality gates in Doc 09 met: unit/integration/E2E green, live eval thresholds met, visual/accessibility/performance checks completed.
- Operations ready: alerts/runbooks, staging migration/rollback rehearsal, model data controls/billing alerts configured.
- User-facing copy/disclaimer clear; README/docs updated.

## 7. Launch checklist

- [ ] Planning answers/defaults for OQ-PRD-01..15 confirmed (defaults accepted if no changes).
- [ ] `@wb/prd-core`, `@wb/prd-assistant` builds/tests green; contract version `PRD_SCHEMA_VERSION=1` frozen.
- [ ] Drizzle migration reviewed, applied on staging copy, and rollback rehearsal recorded.
- [ ] API env vars configured in staging/production; production guard rejects mock/demo/insecure origin/missing keys; OpenAI org spend limits and data controls set.
- [ ] Mock and live GPT-4o eval suites meet thresholds; latency/token baselines recorded.
- [ ] E2E suite green on target browsers; security/XSS/log checks signed off; accessibility and performance budgets met.
- [ ] Print PDF verified on A4 + Letter; Markdown export verified in a standard Markdown viewer; export filename/content checked.
- [ ] Existing Workflows regression suite green; header navigation verified across dashboard and PRD pages.
- [ ] Alerts/dashboards/runbooks active; on-call owner named; rollback plan approved.
- [ ] Release notes/demo prepared; stakeholders notified of AI-draft disclaimer and quota behavior.
- [ ] Staging smoke: sign in, create project, generate, follow-up apply, discard, stale conflict, export Markdown, print PDF, delete project, usage appears in metrics.

## 8. Post-MVP candidates (not scheduled)

- Section-level patch generation and incremental streaming into the reader (reduces latency/tokens).
- Manual inline editing and block editing with proposal review for edits.
- Version history restore UI using existing `prd_document_versions`.
- Animated flow playback and MP4 download for PRD flow diagrams (reuse Workflows playback engine).
- Generate PRD from an existing workflow diagram and generate workflow diagrams from PRD flow diagrams.
- DOCX export, share links, team workspaces, comments.
- Multi-document projects (PRD + separate tech spec) and templates.
- Richer proposal diff preview (inline section before/after).
