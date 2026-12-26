# PRD & Technical Docs — Feature Planning Pack

| | |
|---|---|
| **Status** | Draft for implementation |
| **Version** | 1.0 |
| **Date** | 2026-12-25 |
| **Feature** | PRD MVP & Technical Docs generator through AI chat |
| **Navigation label** | PRD Docs (`/prd`) |
| **Parent pack** | [Workflow Builder — MVP Technical Planning](../README.md) |

## 1. What we are adding

A new top-level area of the product where a signed-in user describes an application idea in plain language and an AI assistant generates a complete, structured planning package:

1. **MVP PRD** — problem, solution, goals, personas, scope, user stories, functional and non-functional requirements, success metrics, risks.
2. **Technical architecture** — technical stack, components, data model, API endpoints, security and deployment notes.
3. **Sequence diagrams** — actor/service interactions rendered as real sequence diagrams.
4. **Flow diagrams** — user journey, system flow, and feature flow diagrams rendered as interactive read-only diagrams.
5. **Step-by-step build guide** — phased implementation plan with ordered tasks, deliverables, dependencies, acceptance criteria, and optional commands.
6. **Complete technical lifecycle** — discovery through planning, design, implementation, testing, release, operations, and iteration, with deliverables and exit criteria at every stage.

The output is persisted, versioned, revisable through chat, and exportable as Markdown and print-ready PDF. It is **not** a static text dump: every pillar has a dedicated schema and renderer, and every AI change is validated before it can touch the document.

## 2. Feature non-negotiables

1. **New visible menu entry** — signed-in users can reach **PRD Docs** from the app header on the dashboard and from PRD pages. The existing Workflows dashboard keeps working unchanged.
2. **Chat-first creation** — the user starts a PRD project, describes the idea in chat, and receives a complete document without filling a long form.
3. **Complete output on the first generation** — PRD, architecture, at least one sequence diagram, at least one flow diagram, a phased build plan, and all eight technical lifecycle stages are required. A partial document is rejected.
4. **Safe AI iteration** — the first valid document on an untouched project is auto-applied. Every later AI change is a pending proposal that requires an explicit **Apply** or **Discard**.
5. **Structured diagrams, not model HTML or Mermaid** — sequence diagrams use a bounded recursive schema; flow diagrams embed the existing canonical `FlowDocumentV1` and must pass `@wb/flow-core` strict validation.
6. **Owner-only and private** — every project, document, conversation, proposal, and export is scoped to its owner. Non-owned or archived resources return `404`.
7. **Revisions are durable** — applied documents are stored with an incrementing revision and an immutable snapshot; proposals are locked to the revision they were generated against.
8. **No new infrastructure** — PostgreSQL, Express, Next.js, Clerk, Vercel AI SDK, and the existing OpenAI configuration only. No Redis, no background queue, no separate document service.

## 3. Planning baseline

| Area | Decision |
|---|---|
| Navigation | Shared app header tabs: **Workflows** → `/dashboard`, **PRD Docs** → `/prd` |
| PRD routes | `/prd` (library), `/prd/[projectId]` (workspace), `/prd/[projectId]/print` (print/PDF view) |
| Shared domain package | New `@wb/prd-core` — schema, semantic validation, section diff, sequence layout, Markdown export, limits |
| AI helper package | New `@wb/prd-assistant` — prompt builders, mock document generator, repair hints |
| Renderers | Sequence: pure layout from `@wb/prd-core` + custom SVG. Flow: read-only React Flow in app, static SVG in print |
| Persistence | New `prd_*` tables in the existing PostgreSQL database; additive Drizzle migration |
| API | New `/api/v1/prd-projects/*` router using existing auth, origin check, error envelope, SSE chat pattern |
| AI tool | Single `proposePrdDocument` tool returning one complete `PrdDocumentV1` candidate |
| Apply policy | First valid document auto-applies at revision `0`; later changes become pending proposals |
| Manual editing | None in MVP; users refine through chat and take ownership via export |
| Export | Client-side Markdown (with Mermaid diagram blocks) and browser Print / Save as PDF |
| Auth & origin | Reuses Clerk sessions, Next.js `src/proxy.ts` protection, same-origin proxy, `Origin === APP_ORIGIN` mutation guard |
| Background work | None; generation streams in the request, guarded by a per-project lock |

## 4. Documentation map

| Doc | What it answers |
|---|---|
| [01 — Product Requirements](01-product-requirements.md) | Users, jobs, menu integration, journeys, functional requirements, acceptance criteria, scope boundaries, metrics |
| [02 — UX Specification](02-ux-specification.md) | PRD library, workspace layout, chat, generation states, proposal review, document sections, diagram viewers, responsive and accessibility rules |
| [03 — System Architecture](03-system-architecture.md) | Packages, runtime topology, request flows, rendering architecture, state ownership, failure handling |
| [04 — Database Design](04-database-design.md) | ERD, enums, seven new tables, indexes, transactions, retention, migration notes |
| [05 — API Contracts](05-api-contracts.md) | Project CRUD, chat SSE contract, proposal apply/discard, DTOs, errors, limits, concurrency and idempotency |
| [06 — Document Model & Diagrams](06-document-model-and-diagrams.md) | Canonical `PrdDocumentV1`, required sections, sequence schema and layout, flow embedding, lifecycle stages, validation, Markdown/export rules |
| [07 — AI Generation Pipeline](07-ai-generation-pipeline.md) | Model config, prompt contract, tool schema, token budget, validation/repair, auto-apply vs proposals, mock provider, evals |
| [08 — Security & Privacy](08-security-privacy.md) | Ownership, CSRF, input/output safety, prompt injection, logging, third-party processing, retention, pre-launch checklist |
| [09 — Testing & Quality](09-testing-and-quality.md) | Unit, integration, E2E, AI evals, visual QA, performance budgets, release gates |
| [10 — Delivery Roadmap](10-delivery-roadmap.md) | Milestones, estimates, dependencies, cut lines, risks, launch checklist, definition of done |
| [11 — Operations & Environments](11-operations-and-env.md) | New env vars, migration, observability, alerts, cost controls, runbooks, rollback |
| [12 — Decisions & Open Questions](12-decisions-and-open-questions.md) | ADR log, working defaults for open questions, glossary of PRD-domain terms |
| [Database DDL](database/prd-schema.sql) | PostgreSQL DDL for the new `prd_*` tables and indexes |

## 5. MVP boundaries

**In scope**

- PRD Docs menu entry on `/dashboard` and PRD pages; `/prd` library with create, search, rename, archive.
- Chat project creation with a prompt-driven assistant and streamed progress.
- Complete structured output: PRD, architecture, sequence diagrams, flow diagrams, step-by-step build plan, eight-phase technical lifecycle, risks.
- Custom sequence diagram renderer with accessible text alternative; read-only React Flow viewer with node detail descriptions; print-static diagrams.
- First-generation auto-apply, later pending proposals with section-level change summary, Apply/Discard, revision conflict handling.
- Persistent chat history, duplicate-send protection, per-project generation lock, daily quota and burst limits, usage accounting.
- Client-side Markdown download (diagrams serialized as Mermaid) and print/PDF view.
- Loading, empty, generation, error, stale-proposal, mobile drawer, reduced-motion, and keyboard states.

**Out of scope for MVP**

- Manual document editing, block editing, rich-text WYSIWYG, comments, or realtime collaboration.
- Version history restore UI (snapshots exist in the database for audit and future restore).
- Multi-user sharing, public links, teams, roles beyond owner.
- DOCX, Notion, Confluence, Jira, or GitHub integrations; server-side PDF rendering.
- Animated playback or MP4 download inside PRD flow diagrams (the existing flow playback remains a Workflows feature; reuse is a post-MVP candidate).
- Document templates beyond the single complete package, multi-document projects, or generating PRDs from an existing workflow diagram.
- File, image, or URL ingestion; browsing; autonomous agents.
- Inline character-level diff review; proposal review is section-level in MVP.

## 6. Core flow at a glance

```mermaid
flowchart LR
    A[Workflows / PRD Docs header] -->|PRD Docs tab| B[PRD library /prd]
    B -->|New PRD| C[Empty project workspace]
    C -->|Describe app idea| D[AI drafts complete PrdDocumentV1]
    D -->|Tool validation passes| E{Project untouched?}
    E -->|Yes: revision 0| F[Auto-apply revision 1 + snapshot]
    E -->|No| G[Pending proposal with changed sections]
    G -->|Apply| H[Revision +1 + snapshot]
    G -->|Discard| I[Document unchanged]
    F --> J[Read PRD, diagrams, build plan, lifecycle]
    H --> J
    J -->|Follow-up request| G
    J -->|Download Markdown| K[.md with Mermaid diagrams]
    J -->|Print / Save PDF| L[Print view]
```

## 7. How to use this pack

- Read **01**, **02**, and **06** first to understand the promised output and content contract.
- Implement `@wb/prd-core` before API persistence and UI renderers; both sides depend on its schemas and validators.
- Treat **04** and **05** as the source of truth for storage and HTTP behavior; update them in the same change as any contract change.
- Treat **07** as the source of truth for what the model receives, what it may return, and how invalid output is handled.
- Use **09** for acceptance evidence and **10** for sequencing.
- Open product decisions with safe defaults are in [12 — Decisions & Open Questions](12-decisions-and-open-questions.md).

## 8. Immediate next step

After this planning pack is reviewed, implement in the order defined in [10 — Delivery Roadmap](10-delivery-roadmap.md): scaffold `@wb/prd-core` with schemas/fixtures, add the additive database migration, build API + mock generation, then wire the UI and AI provider. Frontend and backend implementation must not start before the document model and API contract in this pack are accepted.
