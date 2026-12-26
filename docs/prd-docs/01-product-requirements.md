# 01 — Product Requirements

## 1. Problem and vision

Founders, product managers, and small engineering teams often begin with a rough application idea but lack a coherent PRD and technical plan. Writing one manually is slow, and generic AI chat output is usually a wall of text: missing acceptance criteria, no real diagrams, no build sequence, and no lifecycle beyond "launch it."

**Vision:** one chat prompt produces a complete, internally consistent MVP planning package—PRD, technical architecture, sequence and flow diagrams, step-by-step build plan, and end-to-end technical lifecycle—that a team can read, refine, and export.

The feature extends Workflow Builder from *process visualization* to *product and technical planning*, while sharing the same account, visual language, AI provider, and safety model.

## 2. Target users

| User | Primary need | What success looks like |
|---|---|---|
| Founder / solo builder | Turn an app idea into a credible MVP scope and build plan | Receives a complete first draft in one chat session, can ask for changes, and exports a Markdown or PDF document |
| Product manager | Align scope, personas, stories, and success metrics before design | Can review structured PRD sections and use them as a conversation baseline |
| Engineer / tech lead | Understand architecture, data, APIs, flows, and delivery phases | Gets sequence diagrams, flow diagrams, endpoint/data-model tables, ordered build tasks, and lifecycle gates |
| Small agency / consultant | Produce a planning deliverable quickly for a client concept | Can iterate on the document and download a readable deliverable |

## 3. Jobs to be done

1. "When I have an app idea, I want a complete MVP PRD and technical plan quickly, so I can validate or start building without a blank page."
2. "When the first draft is close but not right, I want to ask for changes in plain language, so I can refine scope, features, or architecture without editing every section."
3. "When I need to review the plan, I want diagrams and step-by-step build stages, so the team shares the same picture of how the product works."
4. "When I am done, I want to export the plan as a document I can share, so the output is useful outside this app."

## 4. Product principles

1. **Complete, not verbose** — every required pillar must contain useful specifics; filler is worse than brevity.
2. **Structured by default** — PRD, diagrams, build plan, and lifecycle are typed data with dedicated renderers, not one markdown blob.
3. **Grounded in the user's idea** — output must reflect the prompt (domain, actors, core entities, constraints); generic interchangeable copy fails review.
4. **Safe iteration** — the first draft can apply automatically; every later change is a reviewable proposal.
5. **Readable by non-specialists and useful to engineers** — plain language prose plus precise tables, diagrams, IDs, and acceptance criteria.
6. **No dead ends** — generation failures preserve the previous document and chat history; users can retry or refine.

## 5. Menu integration and navigation

### 5.1 New menu entry

- Add **PRD Docs** as a top-level navigation destination next to **Workflows**.
- The signed-in header on `/dashboard` shows tabs: `Workflows` (active on `/dashboard`) and `PRD Docs` (active under `/prd/*`).
- PRD pages reuse the same account menu, brand mark, sign-out behavior, and visual tokens. The primary action on `/prd` is **New PRD**.
- The existing workspace canvas top bar gains a compact link to `/prd` in its back/navigation affordance, without changing canvas behavior.
- Unauthenticated access to any `/prd*` route redirects to `/login`, returning to `/prd` (or the requested project) after sign-in where supported by the existing auth redirect behavior.

### 5.2 Information architecture

```text
/prd                      PRD library: search, cards, New PRD, rename, archive
/prd/[projectId]          PRD workspace: chat + document reader (+ table of contents)
/prd/[projectId]/print    Clean print/PDF view of the current applied revision
```

PRD projects are independent of workflow workspaces. A PRD project has one document and one conversation, mirroring the one-diagram/one-conversation simplicity of the existing product.

## 6. Core user journeys

### 6.1 First PRD from an idea

1. User opens **PRD Docs** from the header and sees the library (or empty state).
2. User clicks **New PRD**. A project is created and the workspace opens with an empty document placeholder and chat input focused.
3. User describes the app idea, target users, and any constraints (for example, "A booking app for barbershops with deposits and reminders").
4. The assistant shows a generating state with the five pillars listed, then produces a complete document.
5. Because the project is untouched (revision `0`), the first valid document auto-applies as revision `1`. The chat shows an applied card and a short summary; the reader shows the full document.
6. User reads sections using the table of contents, opens diagrams, and views node descriptions.

### 6.2 Refining through chat

1. User asks for a change in chat (for example, "Add a Stripe payment step and an admin refund flow" or "Make the build plan suitable for a two-person team").
2. Assistant either answers a question with text only, or calls the generation tool and creates a **pending proposal** tied to the current revision.
3. Chat shows a proposal card with a summary and changed section chips (`Scope`, `Sequence diagrams`, `Build plan`).
4. **Apply** commits the proposal atomically: revision increments, a snapshot is stored, and the reader updates to the new document. **Discard** leaves the document unchanged.
5. If a newer proposal supersedes an older pending one, the older card is marked superseded and the newest pending proposal becomes actionable.

### 6.3 Asking questions without changing the document

1. After a document exists, user asks "Why is PostgreSQL used here?" or "Summarize phase 2 for me."
2. Assistant answers in chat without calling the tool. No proposal is created and the document revision does not change.

### 6.4 Exporting

1. User clicks **Download Markdown**; the browser saves `<slug>.md` generated from the applied document, including Mermaid diagram blocks.
2. User clicks **Print / Save PDF**; the print view opens with all sections and diagrams expanded, and the browser print dialog allows saving as PDF.

### 6.5 Managing projects

1. User returns to `/prd`, searches by title, renames a project inline, opens it, or archives it.
2. Archived projects disappear from the library and return `404` through the API.

## 7. Functional requirements

### 7.1 Navigation and library

| ID | Requirement | Priority |
|---|---|---|
| FR-NAV-1 | The signed-in header on `/dashboard` includes tabs for Workflows and PRD Docs; the active tab is visually and semantically indicated. | Must |
| FR-NAV-2 | `/prd` lists only the signed-in user's active PRD projects, newest updated first. | Must |
| FR-NAV-3 | `/prd` provides search by title, **New PRD**, rename, and archive actions matching dashboard patterns. | Must |
| FR-NAV-4 | Empty library shows a clear explanation of the five output pillars and a single primary **New PRD** action. | Must |
| FR-NAV-5 | Project cards show title, document status (`Not generated` or `Revision N`), content stats when available (diagrams, phases, tasks), and updated time. | Should |

### 7.2 Project creation and lifecycle

| ID | Requirement | Priority |
|---|---|---|
| FR-PROJ-1 | Creating a project initializes a project row, an empty document row at revision `0`, and one conversation. | Must |
| FR-PROJ-2 | New projects open at `/prd/[projectId]` with chat focused and an onboarding prompt suggestion area. | Must |
| FR-PROJ-3 | Project title defaults to `Untitled PRD`; a valid project title is 1–80 trimmed characters and can be renamed. | Must |
| FR-PROJ-4 | When the first document auto-applies and the project still has the default title, the project title updates to the generated document title. | Must |
| FR-PROJ-5 | Archiving removes the project from active lists and makes all project routes return `404`; archived data is retained for existing retention policy. | Must |
| FR-PROJ-6 | New projects are limited per user per UTC day (`PRD_DAILY_PROJECT_LIMIT`, default 20). | Should |

### 7.3 Chat and AI generation

| ID | Requirement | Priority |
|---|---|---|
| FR-AI-1 | The chat accepts messages of 1–4,000 trimmed characters through a streamed assistant response. | Must |
| FR-AI-2 | The first successful generation produces a complete document containing every required pillar defined in Doc 06; partial documents are rejected. | Must |
| FR-AI-3 | The first valid document on a revision-0 project auto-applies and creates revision `1`. | Must |
| FR-AI-4 | Once a document exists, document-changing responses create a pending proposal; they never mutate the applied document directly. | Must |
| FR-AI-5 | A question that does not require changing the document is answered in text with no proposal. | Must |
| FR-AI-6 | Invalid model output is never persisted as a document or proposal; the model gets bounded same-turn repair attempts and, if still invalid, the user sees an actionable error while the previous state remains intact. | Must |
| FR-AI-7 | A project supports at most one in-flight generation; concurrent sends return a clear "generation in progress" state. | Must |
| FR-AI-8 | Sending the same `clientMessageId` twice does not create duplicate messages or duplicate generations. | Must |
| FR-AI-9 | Chat history persists across reloads with user text, assistant text, tool status, and proposal cards. | Must |
| FR-AI-10 | A streaming response can be stopped by the user; stopping aborts the model call and leaves the previous document unchanged (unless the first auto-apply already committed before cancellation, matching existing behavior). | Should |
| FR-AI-11 | The assistant returns a brief explanation/summary with every response: what was created or changed, or the answer plus a short explanation; it does not return only a silent tool call. | Must |
| FR-AI-12 | At most one pending proposal exists per project; a newer proposal supersedes an older pending one. | Must |

### 7.4 Document content and reading

| ID | Requirement | Priority |
|---|---|---|
| FR-DOC-1 | The reader displays all PRD sections: overview, personas, scope, user stories, functional requirements, non-functional requirements, success metrics, risks. | Must |
| FR-DOC-2 | The reader displays technical architecture: overview, stack, components, data model, API endpoints, security notes, deployment notes. | Must |
| FR-DOC-3 | The reader displays each sequence diagram as a real sequence diagram with lifelines, ordered messages, notes, and `alt`/`opt`/`loop` frames, plus an accessible step-list alternative. | Must |
| FR-DOC-4 | The reader displays each flow diagram as a read-only diagram with zoom/pan/fit and node detail descriptions. | Must |
| FR-DOC-5 | The build guide displays phases in order with numbered tasks, descriptions, deliverables, acceptance criteria, dependency references, optional commands, and relative size estimates when present. | Must |
| FR-DOC-6 | The technical lifecycle displays all eight stages in order with purpose, activities, deliverables, exit criteria, owners, and optional tools. | Must |
| FR-DOC-7 | A table of contents links to every major section and highlights the section in view. | Should |
| FR-DOC-8 | The reader shows the current revision and last-updated time and updates without a full page reload after an auto-apply or proposal apply. | Must |

### 7.5 Proposal review

| ID | Requirement | Priority |
|---|---|---|
| FR-PROP-1 | A pending proposal card shows the assistant summary and the list of top-level sections that changed. | Must |
| FR-PROP-2 | **Apply** commits atomically against the proposal's base revision; **Discard** leaves the document untouched. | Must |
| FR-PROP-3 | If the document revision no longer matches the proposal's base revision, Apply fails with a stale-proposal state and no partial mutation; the UI explains that the proposal is out of date and offers discard. | Must |
| FR-PROP-4 | Apply and Discard are idempotent or return the existing terminal status predictably; repeated clicks cannot double-increment the revision. | Must |
| FR-PROP-5 | A no-op AI proposal (identical document) produces no pending proposal and the assistant explains that no change is needed. | Should |

### 7.6 Export

| ID | Requirement | Priority |
|---|---|---|
| FR-EXP-1 | **Download Markdown** exports the applied document as a `.md` file with the generated title slug as filename. | Must |
| FR-EXP-2 | Markdown export includes all sections and serializes sequence and flow diagrams as safe Mermaid code blocks. | Must |
| FR-EXP-3 | **Print / Save PDF** opens a dedicated print view containing all sections and diagrams in sequence; diagrams are not clipped or hidden in print. | Must |
| FR-EXP-4 | Export works client-side from the loaded document and never exposes another user's data. | Must |
| FR-EXP-5 | Export buttons are disabled or hidden while there is no applied document. | Must |

### 7.7 Platform and quality

| ID | Requirement | Priority |
|---|---|---|
| FR-Q-1 | The feature uses existing authentication; no separate sign-up or anonymous access. | Must |
| FR-Q-2 | All mutating `/api/v1/prd-projects/*` requests require `Origin === APP_ORIGIN` and a valid session. | Must |
| FR-Q-3 | Logs and usage events never contain prompts, messages, document content, commands, cookies, or secrets. | Must |
| FR-Q-4 | The UI supports desktop, tablet, and mobile widths, keyboard navigation, screen readers, and reduced motion. | Must |
| FR-Q-5 | Production refuses mock AI mode, non-HTTPS origins, and missing OpenAI credentials (inherited from the existing env checks). | Must |

## 8. Non-functional requirements

| Category | Requirement |
|---|---|
| Performance | Document viewer becomes interactive within 2 s after data load on a mid-tier laptop; sequence diagram with 30 operations lays out and renders within 100 ms; 20-node flow diagram fits and renders within 300 ms; Markdown export generates within 50 ms |
| AI latency | First generation target p50 ≤ 60 s; hard timeout `PRD_AI_TIMEOUT_MS` default 120 s; timeout returns a clean error preserving state |
| Reliability | No partial applies; document revision and version snapshot are committed in one transaction; generation locks are always released on success, error, timeout, or disconnect, and stale locks are recoverable |
| Consistency | Applied document is the single source of truth for UI, proposals, and export; proposal base revision and apply check prevent lost updates |
| Security | Owner-scoped access, strict schemas, no raw HTML rendering, no client-supplied document in apply requests, no secrets in client bundle |
| Accessibility | WCAG 2.2 AA baseline for structure, focus, contrast, keyboard operation, diagram alternatives, and status announcements |
| Observability | Structured logs with request/project IDs and error codes only; usage records capture model, tokens, latency, status, error code—never content |
| Maintainability | Document schema and validators live in `@wb/prd-core`; web and API import the same contract; schema version is explicit |
| Portability | Model ID and provider stay configuration-driven through existing `OPENAI_MODEL` / `AI_PROVIDER`; no vendor-specific document logic in the UI |

## 9. Success metrics

| Metric | Definition | MVP target |
|---|---|---|
| First-generation success rate | Chat turns that produce a valid, persisted document/proposal ÷ generation attempts | ≥ 95% on evaluation fixtures; ≥ 90% in production |
| Time to first complete PRD | Median time from first prompt to applied revision `1` | ≤ 60 s p50; ≤ 110 s p90 |
| Completion rate | New projects that reach revision `1` ÷ projects with at least one prompt | ≥ 70% |
| Refinement acceptance | Applied proposals ÷ resolved proposals (applied + discarded) | ≥ 55% |
| Export adoption | Projects with at least one Markdown or print export ÷ projects with applied document | ≥ 30% |
| Schema integrity | Invalid documents persisted as applied revisions | 0 |
| Reliability | Generation turns ending in provider/timeout/invalid errors | ≤ 5% (excluding user cancellation) |
| Safety | Owner-scoped authorization regressions or XSS findings | 0 |

## 10. Assumptions and constraints

- The user has an idea or at least a product domain in mind; the assistant asks one brief clarifying question only when the prompt is too ambiguous to produce a specific document, otherwise it makes reasonable MVP assumptions and states them in the document.
- The generated document is an MVP planning artifact, not legal, financial, or security certification advice. A short note appears in the print footer and export metadata.
- The existing OpenAI model is GPT-4o by default; output limits and pricing may change, so token budgets and daily quotas are configurable.
- The app remains single-owner; nothing in this feature requires sharing or realtime collaboration.
- No background jobs are introduced; everything completes inside a streaming HTTP request.

## 11. Out of scope for MVP

- Manual document editing, inline text editing, drag-reordering, comment threads, and tracked changes.
- Version history browsing and restore UI.
- Sharing, public links, team workspaces, approvals, and role-based access.
- File/image/URL upload ingestion, web browsing, or code repository analysis.
- Generating code or deploying applications; "step-by-step build" is a planning guide, not an executable scaffold.
- Server-rendered PDF/DOCX and third-party document sync.
- Animated playback or MP4 export for PRD flow diagrams.
- Localization and native apps.

## 12. Acceptance criteria (feature-level)

The feature is accepted for MVP when:

1. A signed-in user can reach **PRD Docs** from the dashboard header, create a project, send an idea prompt, and receive a complete applied document with all five pillars rendered.
2. The generated document passes schema and semantic validation, includes at least one sequence diagram, one flow diagram, four or more build phases, and all eight lifecycle stages.
3. A follow-up request creates a pending proposal with changed-section chips; Apply increments revision and updates the reader; Discard leaves revision unchanged.
4. A stale proposal cannot be applied; attempting to do so leaves the document unchanged and shows a clear recovery action.
5. Markdown download contains every section and Mermaid diagram blocks; print view shows all sections and diagrams without clipping.
6. Library search, rename, archive, empty, loading, error, mobile drawer, keyboard, and reduced-motion states behave as specified in Doc 02.
7. Ownership, CSRF, rate-limit, no-content-logging, and invalid-output tests in Docs 08–09 pass.
