# 12 — Decisions & Open Questions

## 1. Architecture decision records (MVP)

Each ADR is locked unless superseded by a later decision recorded here. Contracts in Docs 04–07 derive from these choices.

### ADR-PRD-01 — Separate PRD area, tables, and navigation

**Decision:** Add a new top-level area **PRD Docs** (`/prd`, `/prd/[projectId]`, `/prd/[projectId]/print`) with its own `prd_*` tables, API router, packages, and store, rather than extending workflows/diagrams.

**Why:** A PRD document has different structure, revision semantics, rendering, and export needs than a workflow diagram. Separate namespaces keep the workflow product stable and let both evolve independently.

**Consequences:** Shared header tabs and duplicated small patterns (store/SSE client shape, lock/quota helpers) instead of a unified domain model. New packages `@wb/prd-core` and `@wb/prd-assistant`; API routes `/api/v1/prd-projects`.

### ADR-PRD-02 — One versioned `PrdDocumentV1` containing all five pillars

**Decision:** The generated artifact is a single structured JSON document (`schemaVersion: 1`) with required sections for overview, personas, scope, user stories, functional and non-functional requirements, success metrics, architecture, sequence diagrams, flow diagrams, implementation plan, technical lifecycle (eight stages), and risks.

**Why:** "PRD MVP technical docs" must be complete and consistent in one place; a typed schema makes completeness enforceable, renderable, exportable, diffable, and testable. Separate documents would complicate consistency and apply semantics.

**Consequences:** Large single model output (budgeted at ≤ 64 KB, 12k output tokens); any missing pillar invalidates the document; section-level generation remains a post-MVP optimization. One document per project in MVP (OQ-PRD-07).

### ADR-PRD-03 — Structured diagrams; no model-authored HTML or Mermaid

**Decision:** Sequence diagrams use a bounded recursive schema rendered by a pure layout + SVG. Flow diagrams embed the existing `FlowDocumentV1` and are rendered read-only with React Flow; print uses static SVG. Markdown export generates Mermaid deterministically from structured data.

**Why:** Deterministic, safe, accessible rendering and validation; avoids executing/rendering untrusted markup and keeps app, print, and exported output consistent. Reuses `@wb/flow-core` strict validation/layout for flows.

**Consequences:** Custom sequence layout/renderer must be built and tested; sequence expressiveness is bounded (messages, notes, alt/opt/loop, nesting ≤ 2, 7 participants, 30 leaf ops); model output must satisfy diagram schema limits.

### ADR-PRD-04 — Full-replacement candidate proposal, auto-apply only first, explicit Apply later, no manual editing in MVP

**Decision:** The AI tool returns the complete revised document. The first valid document on an untouched project applies immediately at revision 1. Every later valid change creates a pending proposal (`base_revision`, computed `changed_sections`) that requires explicit Apply or Discard; at most one pending proposal exists and a newer one supersedes it. Users cannot hand-edit document content in MVP; they refine by chat and export.

**Why:** Matches the existing safe-AI-iteration principle; avoids fragile patch merges and partial invalid states; keeps MVP scope focused on generation/read/export.

**Consequences:** Higher output token cost for revisions; users cannot tweak wording directly (they must ask the AI or edit the exported file); manual editing becomes a future feature with its own concurrency/proposal design.

### ADR-PRD-05 — Two-tool preflight (clarify, then propose), bounded repair, text-only Q&A

**Decision:** Use `askClarifyingQuestions({ questions })` and `proposePrdDocument({ summary, document })` through the same chat endpoint. Before the first PRD, the assistant asks one round of 1–4 multiple-choice questions (2–5 options each, one recommended) and stops without proposing a document. The client renders the questions as a question card and sends a normal `Clarification answers:` user message. After that round the ask tool is hidden and `proposePrdDocument` is required, so the assistant cannot ask a second round. The pipeline allows at most three proposal attempts (initial + up to two repairs driven by validation errors) via a step limit and disables tools after a valid proposal or accepted question call. Tool choice is auto for ordinary Q&A and is required for PRD creation/after answers so models cannot substitute unvalidated chat text for a tool call.

**Why:** Lets users choose product decisions before drafting, as in ChatGPT/Gemini-style clarifying turns, while preserving structured validation. Making the question round one-shot prevents repetitive interrogation; requiring a tool prevents a model from dumping an invalid PRD into chat. The existing streaming endpoint and persistence need no new table.

**Consequences:** The clarifying tool input and output are persisted as message parts and hydrated to the client; a submitted card is read-only once a later user message exists. If a proposal fails all repairs, the turn errors (prior state untouched). Tool choice is less flexible during creation, so prompt quality and evals must guide question quality and skipped-answer assumptions; the client never assumes a change without a proposal.

### ADR-PRD-06 — Server-side diff, optimistic apply, transactional locking, immutable snapshots

**Decision:** `changed_sections` and summaries are derived server-side in the persistence transaction. Proposal creation re-reads the current revision inside the lock; apply checks the client-supplied `baseRevision` against the current revision (409 `PROPOSAL_STALE` on mismatch), re-validates the proposal document, increments revision, and writes a `prd_document_versions` snapshot. Discard is idempotent; a unique partial index enforces at most one pending proposal. Snapshots exist but version-restore UI is out of MVP.

**Why:** Prevents stale or duplicate writes, guarantees auditability, and keeps apply/discard idempotent/safe under multi-tab use.

**Consequences:** Snapshots grow with applied revisions (bounded 64 KB each; monitor retention); clients must send `baseRevision` and handle 409 by refetching; restore UI deferred.

### ADR-PRD-07 — Dedicated PRD usage/quota tracking and per-project generation lock

**Decision:** Record model usage in `prd_ai_usage_events` (no content) and enforce env-configured daily chat, daily project, and burst limits, plus one generation lock per project stored on `prd_projects.ai_generation_started_at` with a stale threshold greater than the model timeout. Duplicate sends are prevented by a unique `(conversation_id, client_message_id)` index.

**Why:** Separates cost/reporting/quota policy from workflow chat; database-backed quotas and lock remain correct across API instances/restarts (unlike the in-memory burst limiter).

**Consequences:** Two usage tables and two quota systems to operate; burst limit is per-instance best-effort (documented caveat); lock recovery relies on stale threshold and `finally` cleanup.

### ADR-PRD-08 — Client Markdown export + browser print/PDF; no server PDF/DOCX

**Decision:** Markdown (`{slug}-prd.md`) is generated in the browser from the applied document via `@wb/prd-core`, with safe code fences and Mermaid diagram blocks. PDF is produced through `/prd/[projectId]/print` and the browser's Print / Save as PDF, with static diagrams and a numbered legend. No server PDF/DOCX endpoint.

**Why:** Avoids server-side browser/PDF infrastructure and new dependencies; gives instant local export; Markdown is portable and print gives consistent shareable PDF.

**Consequences:** PDF appearance depends on browser print settings; DOCX/Notion/Confluence exports are out of MVP; Mermaid rendering in third-party viewers depends on their support (fallback details list included in Markdown).

### ADR-PRD-09 — Deterministic mock provider with complete template documents

**Decision:** `@wb/prd-assistant` provides a mock generator that produces schema-valid complete documents and supports revision/question modes for local dev and E2E, matching the real SSE event contract.

**Why:** Enables deterministic tests and offline development; validates the entire pipeline without API cost; production already refuses mock mode.

**Consequences:** Mock output is template-quality, not intelligent; mock must be kept in sync with schema/limit changes via contract tests.

### ADR-PRD-10 — Reuse existing auth, single-origin proxy, SSE protocol, and provider config; no new infrastructure

**Decision:** Reuse Clerk sessions, `requireAuth` + `resolveAuthUser`, exact-origin mutation guard, error envelope, AI SDK `streamText` + UI message stream SSE conventions, OpenAI env configuration, pino logging, and PostgreSQL. No Redis/queue/workers/vector store.

**Why:** Minimal operational risk and consistency with the existing product; feature fits existing runtime patterns.

**Consequences:** Generation streams inside the HTTP request (proxy timeouts must allow up to ~150 s); burst limiter is in-memory per instance; post-MVP scaling path may add shared limiter/queue.

### ADR-PRD-11 — Sanitized chat parts and streaming; candidate documents live only in proposals/applied document

**Decision:** Stored message `parts` and SSE tool events expose only tool input `{ summary }` (never the full candidate) and sanitized tool output/DTOs. Invalid raw tool args are neither forwarded nor stored. Full candidate JSON is stored only in `prd_proposals.document` (and current/version documents once applied).

**Why:** Keeps chat payloads small, prevents leakage of rejected/unreviewed content into message history, and avoids duplicating large JSON in every message part.

**Consequences:** Hydration reconstructs proposal cards from `prd_proposals` (latest 50), not from tool input; user can only see candidate content through the proposal preview/apply flow, not raw tool arguments.

### ADR-PRD-12 — Dedicated web workspace store and reader-first layout

**Decision:** A dedicated `prd-workspace-store` manages project/document/messages/proposals/stream/actions. The workspace is reader-first: chat left, document reader center, TOC right on ≥ 1280; chat becomes a slide-over drawer with auto-open when there is no document on smaller screens. Loading/exports never depend on chat being open.

**Why:** Clear state ownership, simpler reconciliation, and a usable reading experience for long technical documents on varied screens.

**Consequences:** More custom layout/responsive CSS; cross-tab sync is refetch-based rather than realtime; store must carefully reconcile SSE proposal resolution and conversation hydration.

### ADR-PRD-13 — Model and prompt configuration reuse; live evals gate prompt/model changes

**Decision:** Use `OPENAI_MODEL` default `gpt-4o`, temperature 0.2, `PRD_AI_MAX_OUTPUT_TOKENS=12000`, timeout 120 s; prompt lives in `@wb/prd-assistant`; deterministic contract tests run in CI and a live GPT-4o eval suite (≥ 12 prompts) gates releases/prompt changes.

**Why:** Aligns with the requested "GPT-o" interpretation (GPT-4o) and existing provider setup while keeping model choice configurable; evals manage output quality risk from large schema generation.

**Consequences:** Live evals cost money/time and run opt-in/scheduled; changing model requires rerunning evals; prompt and schema changes need snapshot updates.

## 2. Open questions and working defaults

No open question blocks implementation; defaults below are used unless the user/product owner overrides before or during implementation. Answering an OQ updates this doc and any affected contract docs.

| ID | Question | Working default | Impact if changed |
|---|---|---|---|
| OQ-PRD-01 | Final product/page naming and navigation label | Page/area title **PRD & Technical Docs**; nav label **PRD Docs**; route `/prd` | Copy, routes, docs, nav |
| OQ-PRD-02 | Confirm model ID/cost interpretation of "GPT-o" | Use existing `OPENAI_MODEL`, default `gpt-4o`, via OpenAI provider; live evals on GPT-4o | Model config, token limits, prompt tuning, cost |
| OQ-PRD-03 | Where the new menu lives | Shared app header tabs: **Workflows** (`/dashboard`) and **PRD Docs** (`/prd`); workflow canvas top bar gets a compact PRD Docs link | Navigation architecture/UX |
| OQ-PRD-04 | Is manual document editing needed in MVP? | **No**; refine through chat, then export/edit externally. Manual editing and section-level diff review are post-MVP | Scope, state/concurrency model, M3/M4 effort |
| OQ-PRD-05 | Export formats | **Markdown** (client, with Mermaid blocks) and **Print / Save as PDF** only; no DOCX/Notion/Confluence/server PDF | Rendering/export infrastructure and dependencies |
| OQ-PRD-06 | Quota defaults | `PRD_AI_DAILY_CHAT_LIMIT=20`, `PRD_CHAT_BURST_PER_MINUTE=3`, `PRD_DAILY_PROJECT_LIMIT=20`; configurable by env | Cost profile, user experience; env only |
| OQ-PRD-07 | One document vs multiple documents per project | **One** `PrdDocumentV1` per project; multiple projects cover different products/versions | DB/API/UI structure |
| OQ-PRD-08 | Project title vs document `meta.title` divergence | **Decoupled:** `PATCH /prd-projects/:id` renames the project display/list title only and never changes the document's `meta.title` in MVP. Auto-updated to the generated title only when generation succeeds for the first time while the project title is still `'Untitled PRD'`. Workspace bar shows project title; document cover and export filename use `meta.title`. Project title and document title may diverge. | API behavior, UX copy, export naming; syncing them later is a small change but alters contract |
| OQ-PRD-09 | Always require 1–2 sequence diagrams, 1–2 flow diagrams, and all eight lifecycle stages? | **Yes**; complete package is non-negotiable. Product types that blend stages (e.g., no separate release) still describe them within the eight-stage contract | Validator/prompt/schema and output completeness |
| OQ-PRD-10 | UX when a valid revision produces no changes | Assistant explains no changes are needed; tool output `unchanged`; no proposal card is created (inline status only); revision unchanged | UI copy/store/events |
| OQ-PRD-11 | Animated playback / MP4 export for PRD flow diagrams | **Post-MVP (P1)**; PRD flow diagrams are interactive read-only viewer + static print SVG. Existing Workflows playback/MP4 remains unchanged | Renderer scope and shared playback work |
| OQ-PRD-12 | Generate PRD from existing workflow diagram (and vice versa) | **Post-MVP (P1)**; in MVP PRD projects start from chat prompts only | Input pipeline, cross-feature integration |
| OQ-PRD-13 | Retention and deletion expectations | Soft archive hides projects; no auto-purge in MVP; account deletion cascades and removes content; usage rows anonymized; snapshots retained while project exists | Storage growth, compliance, admin tooling |
| OQ-PRD-14 | Show partial document while streaming? | **No**; reader updates only after validation and commit (`data-proposal` applied or Apply). Streaming shows assistant text + generating checklist; avoids showing invalid/unreviewed content | Streaming architecture, UX expectations |
| OQ-PRD-15 | Print page size defaults | Print CSS supports A4 and US Letter (no forced paper size beyond margins); diagrams scale to printable width; user selects paper in browser dialog | Print layout testing and CSS |

### Questions to confirm first (highest leverage)

1. **OQ-PRD-02** — model ID/cost (GPT-4o) and whether a different OpenAI model should be used.
2. **OQ-PRD-08** — confirm project-title vs document-title decoupling.
3. **OQ-PRD-04 / OQ-PRD-05** — confirm no manual editing and export formats for MVP.
4. **OQ-PRD-06** — confirm quota defaults.
5. **OQ-PRD-11 / OQ-PRD-12** — confirm playback/MP4 and workflow↔PRD generation are post-MVP.

If no feedback is received, implement with the working defaults and record the confirmation in the implementation PR notes.

## 3. Assumptions

- The existing app's auth, single-origin proxy, error envelope, SSE chat streaming, env validation, and database migration workflow are already working and are reused as described in the root pack.
- GPT-4o can reliably emit a ~6,000–9,000-token structured document with at most two repairs for well-formed prompts; this is validated by live evals during M5 (and earlier smoke tests in M2) before launch.
- Users primarily create PRDs for software products/apps and understand that outputs are AI-generated drafts requiring review.
- Team size is 1–2 engineers familiar with the codebase; estimates in Doc 10 are engineering days, not calendar commitments.
- English UI/content for MVP; generated content follows the user's prompt language? **Default:** prompts may be in any language, but the schema field names and UI copy are English; the model should respond in the language of the user's prompt, with English used in examples/ID prefixes. (If monolingual English output is preferred, instruct in the prompt; no contract change.)
- No real-time collaboration or multi-user project access in MVP; only the owner can access or export.

## 4. Glossary

| Term | Meaning |
|---|---|
| **PRD Docs** | Navigation label and area for creating and reading PRD & technical documents |
| **PRD project** | Owner-scoped container for one document, one conversation, and proposals (`prd_projects`) |
| **`PrdDocumentV1`** | Canonical versioned structured document contract in `@wb/prd-core` |
| **Pillar** | One of the required deliverables: MVP PRD, architecture, sequence diagrams, flow diagrams, build plan, technical lifecycle (risks/success metrics are required sections too) |
| **Section key** | One of 13 canonical top-level document keys used for navigation and diffing (`PRD_SECTION_KEYS`) |
| **Revision** | Integer version of the applied document; 0 means no document yet, 1+ means applied |
| **Snapshot / document version** | Immutable full copy of an applied document (`prd_document_versions`) |
| **Proposal** | Candidate document record (`prd_proposals`) with `summary`, `changed_sections`, `base_revision`, and status |
| **Auto-apply** | First valid document applying automatically to an untouched project (rev 0 → rev 1) |
| **Pending proposal** | A later valid change awaiting explicit Apply or Discard; at most one per project |
| **Superseded** | A pending proposal replaced by a newer valid proposal before it was resolved |
| **Stale proposal apply** | Apply rejected with 409 `PROPOSAL_STALE` because the document revision changed after the proposal was created |
| **Generation lock** | Per-project server lock (`ai_generation_started_at`) preventing concurrent AI turns |
| **Duplicate message** | Replayed `clientMessageId` rejected with 409 without regenerating |
| **Sequence diagram** | Ordered interaction diagram between participants using the bounded `SequenceStep` schema |
| **Flow diagram** | Embedded `FlowDocumentV1` graph (user journey, system flow, feature flow) rendered read-only |
| **Build plan** | Phased step-by-step implementation plan with tasks, dependencies, deliverables, acceptance criteria, optional commands |
| **Technical lifecycle** | Exactly eight stages from discovery through iteration with activities, deliverables, exit criteria, owners, tools |
| **TOC** | Table of contents of the document reader, grouped Product / Architecture / Delivery |
| **Reader** | Center document view in the PRD workspace; the primary read-only presentation |
| **Print route** | `/prd/[projectId]/print?autoprint=1` clean layout for browser Print / Save as PDF |
| **Markdown export** | Client-generated `{slug}-prd.md` with deterministic Mermaid diagrams and safe fences |
| **Mock provider** | Deterministic AI substitute (`AI_PROVIDER=mock`) for dev/tests; refused in production |
| **Eval** | Live-model quality test suite (`@wb/prd-assistant` prompts + rubric) run pre-release |
| **Unchanged** | Valid candidate equal to the current document; no proposal created |
| **PRD-M0..M5** | Delivery milestones in Doc 10 |
| **OQ-PRD-xx** | Open question ID in this document |

## 5. Document history

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-25 | Initial PRD & Technical Docs planning pack: product, UX, architecture, database, API, document model/diagrams, AI pipeline, security, testing, roadmap, operations, decisions/open questions |
