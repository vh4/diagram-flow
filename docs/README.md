# Workflow Builder — MVP Technical Planning

| | |
|---|---|
| **Status** | Draft for implementation |
| **Version** | 1.0 |
| **Date** | 2026-12-24 |
| **Scope** | MVP — AI-assisted workflow diagrams with manual editing and animated playback |
| **Working name** | Workflow Builder (rename freely; packages use `@wb/*`) |

## 1. What we are building

A web app where a user describes a process in plain language and an AI assistant turns it into a clean, editable workflow diagram plus a short explanation. The diagram is rendered on an interactive canvas, can be refined by chatting with the assistant, can be edited by hand after explicitly switching to Edit Mode, and can play a smooth animated preview that travels through every branch from start to end.

The visual reference is `wb-overview._nn89qL3_Z25StCt.webp` in the repository root: a three-column workspace with a Nodes Library on the left, a top-down flow canvas in the center, and a node inspector on the right. We take the layout language and interaction model from it, not its brand assets or copyrighted content.

## 2. MVP non-negotiables

1. **Clerk authentication** — hosted sign-in and sign-up (`/login`, `/sign-up`) with Google, GitHub, or other methods enabled in the Clerk Dashboard.
2. **AI-first creation** — the user chats with an assistant that returns a brief flow summary, a short explanation, and a valid diagram.
3. **Read Mode and Edit Mode** — every workspace has an explicit mode. Workspaces created through AI start in **Read Mode**; direct canvas edits require **Edit Mode**.
4. **Manual diagram editing** — drag from the node library, connect nodes, edit properties, delete, undo/redo, auto-save, auto-arrange.
5. **Animated flow preview** — a play/replay animation that starts at the trigger, travels along edges, branches concurrently, converges at joins, and ends at terminal nodes.
6. **Safe AI iteration** — after the first diagram exists, AI changes are shown as proposals that the user must explicitly apply or dismiss.

## 3. Planning baseline (locked for MVP unless superseded by an ADR)

| Area | Decision |
|---|---|
| Monorepo | Turborepo + pnpm workspaces |
| Web app | Next.js App Router, React, Tailwind CSS, shadcn/ui, Ant Design for inspector inputs only |
| API | Express 5, TypeScript, Zod validation |
| Database | PostgreSQL + Drizzle ORM / drizzle-kit migrations |
| Auth | Clerk hosted authentication (`@clerk/nextjs` web, `@clerk/express` + `@clerk/backend` API); local `user` table mirrors the Clerk profile; Google/GitHub configured in Clerk Dashboard |
| AI | Vercel AI SDK (`streamText` + tool calling) and OpenAI GPT-4o by default (`OPENAI_MODEL` env) |
| Diagram | `@xyflow/react` (React Flow 12), custom nodes and edges, Dagre auto-layout |
| Shared domain | `packages/flow-core` — schema, validation, normalization, layout, diff, playback plan |
| Font | Plus Jakarta Sans |
| Public origin | Single origin: Next.js UI and `/api/*` routed to Express (proxy or Next rewrite) |
| Collaboration | None in MVP. Single owner per workspace; no WebSockets or realtime CRDT |
| Execution | None. Playback is a visualization, not workflow execution |

> **Model note:** the brief says “AI use GPT-o”. This plan interprets that as **OpenAI GPT-4o** and makes the model ID configuration-driven so it can be pointed at the current available OpenAI model without code changes. Confirm the exact model ID before implementation starts (see [Decisions & Open Questions](12-decisions-and-open-questions.md)).

## 4. Documentation map

| Doc | What it answers |
|---|---|
| [01 — Product Requirements](01-product-requirements.md) | Who it is for, user journeys, functional and non-functional requirements, metrics, explicit non-goals |
| [02 — UX Specification](02-ux-specification.md) | Screens, layout, Read/Edit Mode behavior, node library, chat, playback controls, responsive and accessibility rules |
| [03 — System Architecture](03-system-architecture.md) | Monorepo layout, runtime topology, request flows, ownership boundaries, failure handling |
| [04 — Database Design](04-database-design.md) | ERD, tables, constraints, indexes, transactions, Drizzle conventions, retention |
| [05 — API Contracts](05-api-contracts.md) | REST endpoints, payloads, errors, streaming chat contract, concurrency and idempotency |
| [06 — AI Flow Generation](06-ai-flow-generation.md) | Prompt contract, `proposeFlow` tool, validation/repair, auto-apply vs proposals, safety, evals |
| [07 — Flow Editor & Playback](07-flow-editor-and-playback.md) | Flow document schema, validation rules, React Flow architecture, autosave, playback algorithm and animation |
| [08 — Auth, Security & Privacy](08-auth-security-privacy.md) | Clerk sign-in, sessions, authorization, CSRF, input safety, AI-specific threats, logging, privacy |
| [09 — Testing & Quality](09-testing-and-quality.md) | Unit/integration/E2E coverage, AI evals, manual QA, performance budgets, release gates |
| [10 — Delivery Roadmap](10-delivery-roadmap.md) | Milestones, estimates, dependencies, cut lines, risks, definition of done |
| [11 — Operations & Deployment](11-operations-and-deployment.md) | Environments, env vars, local setup, CI/CD, observability, backups, runbooks |
| [12 — Decisions & Open Questions](12-decisions-and-open-questions.md) | ADR log, assumptions, questions needing product confirmation, glossary |
| [Database DDL](database/schema.sql) | PostgreSQL DDL for app-owned tables, ready to translate into Drizzle migrations |

### Feature planning packs

| Pack | What it answers |
|---|---|
| [PRD & Technical Docs Planning Pack](prd-docs/README.md) | Planned new **PRD Docs** feature (`/prd`): AI chat generation of complete PRD + technical docs with architecture, sequence diagrams, flow diagrams, step-by-step build plan, and eight-stage technical lifecycle; includes UX, architecture, database, API, document model, AI pipeline, security, testing, roadmap, operations, and decisions |

## 5. MVP boundaries

**In scope**

- Clerk registration/sign-in (Google, GitHub, or other enabled methods), logout, protected routes.
- Dashboard: list, create with AI, create blank, rename, open, archive.
- AI chat that creates a diagram from a prompt, explains existing diagrams, and proposes revisions.
- Read Mode and Edit Mode with server-enforced manual edit locking.
- Manual canvas editing for the 12-node library from the reference, property inspector, undo/redo, auto-arrange, autosave.
- Animated preview at node/edge level with concurrent branches, join barriers, replay, reduced-motion fallback.
- Persistent conversations, diagram revisions, AI proposal records, version snapshots at meaningful checkpoints.
- Rate limits, usage logging, error states, accessibility baseline, CI and deployment pipeline.

**Out of scope for MVP**

- Real workflow execution, integrations, webhooks, outgoing notifications, live data sources.
- Multi-user sharing, invites, roles beyond owner, comments, realtime collaboration, public links.
- Nested sub-process authoring and loop-body authoring (both exist as diagram nodes only).
- Templates gallery, import/export, version-history restore UI, billing, organizations, API keys.
- Custom self-hosted auth, Auth0, SSO, localization, native mobile apps.
- Advanced AI inputs (file/image upload, browsing, autonomous agents).

## 6. Core flows at a glance

```mermaid
flowchart LR
    A[Visitor] -->|Clerk sign-in| B[Dashboard]
    B -->|New with AI| C[Workspace in Read Mode]
    C -->|Prompt| D[AI proposes diagram]
    D -->|First diagram: auto-apply| E[Diagram v1 + brief explanation]
    E -->|Follow-up prompt| F[Pending proposal]
    F -->|Apply| G[New revision + explanation]
    F -->|Dismiss| E
    E -->|Preview| H[Animated flow playback]
    E -->|Switch to Edit Mode| I[Manual canvas editing + autosave]
    I -->|Done editing| E
```

## 7. How to use this pack

- Read **01**, **02**, and **03** end to end before starting implementation.
- Implement `packages/flow-core` before or alongside the first canvas work; it is the contract shared by the editor, the AI pipeline, and tests.
- Treat **04** and **05** as the source of truth for persistence and HTTP behavior; update them in the same change as any contract change.
- Use **10** for sequencing and **09** for what “done” means.
- Open decisions that need a product answer are collected in [12 — Open Questions](12-decisions-and-open-questions.md). Defaults in this pack are usable if no answer is given.

## 8. Immediate next step

Confirm the open questions in Doc 12 (model ID, AI apply behavior in Read Mode, deployment target), then start Milestone M0 in [10 — Delivery Roadmap](10-delivery-roadmap.md): scaffold the monorepo, prove Clerk authentication through the single-origin proxy, and wire the database migration pipeline.
