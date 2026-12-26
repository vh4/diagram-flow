# 10 — Delivery Roadmap

## 1. How this plan is sized

**Planning estimate**

| Team | Calendar estimate | Notes |
|---|---|---|
| Two full-stack engineers | 4–5 weeks | Engineer A owns platform, API, auth, AI; Engineer B owns `flow-core`, editor, playback, UX. Both share integration and QA. |
| One full-stack engineer | 6–8 weeks | Sequence M0 → M1 → M2 → M3 → M4 → M5 → M6; M1 and M2 shrink by writing only the schema/features needed next. |

The estimate assumes the stack in this pack, no existing code, no realtime collaboration, no billing, and one owner per workspace. It is aggressive for the full P0 list; the cut lines in §5 protect the launch date. Re-estimate after M0, when the real cost of Clerk, proxy, and SDK integration is known.

Estimates are in **engineer-days (ed)** and include implementation tests and self-review, not manual QA or release sign-off.

## 2. Milestones

### M0 — Foundation and risk burn-down (2–3 ed, critical)

Prove the two riskiest integration paths before building features on top of them.

**Deliverables**

- Turborepo + pnpm workspace scaffold: `apps/web`, `apps/api`, `packages/db`, `packages/flow-core`, `packages/contracts`, `packages/ui`, `packages/config`. Typecheck, lint, test, build pipelines.
- Postgres via Docker Compose; Drizzle config and migration scripts; historical auth tables (`0001_auth`, now legacy) and app tables (`0002_app`).
- Clerk wired in web (`ClerkProvider`, `/login`, `/sign-up`, `src/proxy.ts`) and API (`clerkMiddleware`, `getAuth`, `resolveAuthUser`); `/api/v1/me`; local user mirror.
- Single-origin dev proxy: Next.js rewrites `/api/*` to Express; production-like proxy (Caddy or platform router) proven locally. No CORS.
- Minimal login/sign-up pages and protected `/dashboard` placeholder; Clerk hosted sign-in, logout, and session persistence work through the proxy.
- Fake AI model streamed from `POST /api/v1/workspaces/:id/chat` (or a throwaway test route) through the Next proxy to a browser client, proving incremental delivery (`X-Accel-Buffering: no`).

**Exit criteria**

- [ ] Clerk sign-in with enabled providers (Google/GitHub) completes end to end via the single public origin; first sign-in creates one local user mirror; repeat sign-in reuses it.
- [ ] Session cookie is `HttpOnly`, `SameSite=Lax`, host-only; `/api/v1/me` works from the browser; unauthenticated calls get 401.
- [ ] Migrations apply from scratch in CI and locally; schema drift check passes.
- [ ] A streamed response from Express reaches the browser incrementally through the proxy, not buffered.
- [ ] CI runs typecheck, lint, unit, and a build.

**Demo:** log in with Google and GitHub on a production-like origin, hit a protected API, and watch streamed chunks appear one by one.

---

### M1 — Flow domain (`packages/flow-core`) (3–4 ed, critical)

Build the shared contract before the editor or AI touches a diagram.

**Deliverables**

- `FlowDocumentV1` Zod schemas, node type registry (12 types), config allowlists, defaults, limits.
- `validateDraft`, `validateFlowStrict`, `canConnect`, `normalizeProposal`, `layoutFlow` (Dagre), `diffDocuments`, `buildPlaybackPlan`.
- Prompt builder (pure, snapshot-tested) and shared API DTO schemas/error codes in `packages/contracts`.
- Unit tests per Doc 09 §3, including deterministic layout snapshot and playback timing fixtures.

**Exit criteria**

- [ ] ≥ 90% branch coverage on `flow-core`; every rule in Doc 07 §5–§8 has a test.
- [ ] Validation errors are structured and usable in UI (`nodeId`, `edgeId`, `path`, `message`).
- [ ] Layout is deterministic for identical input and runs in ≤ 20 ms for 30 nodes in Node.
- [ ] Playback plan handles linear, branch, diamond, unequal-length join, multi-terminal, and loop flows.
- [ ] Package builds and is imported by both `apps/api` and `apps/web` with no Next-only assumptions.

**Demo:** CLI/test run that turns a JSON flow into validation results, laid-out coordinates, a diff, and a playback timetable.

---

### M2 — Data layer, API, and workspace shell (4–5 ed, critical; depends on M0)

**Deliverables**

- Drizzle schema for `workspaces`, `diagrams`, `diagram_versions`, `conversations`, `messages`, `flow_proposals`, `ai_usage_events` matching Doc 04 and `docs/database/schema.sql`; indexes and constraints.
- Auth middleware (`requireAuth`), owner-scoped access returning 404, Origin check on mutating `/api/v1/*`, error envelope, request IDs, structured logging, rate-limit middleware.
- Endpoints: `/api/v1/me`, workspaces CRUD (list/create/detail/patch/mode/diagram/delete), conversation, proposal apply/discard, health; chat route skeleton returning `503 SERVICE_UNAVAILABLE` until M4.
- Transactional services: create AI workspace, create blank workspace, manual save with idempotency and revision check, mode transitions with `manual_edit` snapshot, apply/discard proposal.
- Web: login page, dashboard (list, empty state, create with AI, create blank, rename, archive if time), workspace route shell with header, mode badge, three-column layout skeleton, not-found/load-error states, logout/account menu.
- Integration tests for authz, saves, mode switches, workspace creation.

**Exit criteria**

- [ ] All Doc 05 workspace/mode/diagram endpoints pass integration tests including idempotent replay and `409` cases.
- [ ] Concurrent saves cannot lose updates; concurrent save vs. apply is serialized.
- [ ] Creating a workspace produces the exact `mode`, `revision`, starter node, conversation, and snapshot specified in Doc 04.
- [ ] Dashboard and workspace shell work on desktop and 390 px for read-only viewing.
- [ ] `DATABASE_URL` and other env vars validated at API boot; app refuses to start if required secrets are missing in production.

**Demo:** create both workspace kinds from the dashboard, rename, switch modes, and observe snapshots and revisions in the database.

---

### M3 — Canvas editor and modes (5–6 ed, critical; depends on M1, M2)

**Deliverables**

- React Flow canvas in `apps/web`: custom node cards for all 12 types, custom edge with branch badges/labels, hidden handles outside Edit Mode, selection, pan/zoom/fit.
- Zustand workspace store: document, selection, mode, dirty state, undo/redo history (≥ 50), autosave controller (800 ms debounce, 3 s max wait, idempotent retry, conflict stop).
- Left node library: drag-and-drop with screen-position → flow-position mapping, click-to-add at viewport center, keyboard add, Edit-Mode-only.
- `isValidConnection` backed by `canConnect` with visible rejection reasons; connect, delete node/edge, keyboard shortcuts, edge reconnection (P1 if time).
- Inspector: shadcn layout + Ant Design inputs (via `@ant-design/nextjs-registry`); read-only rows in Read Mode; Edit Mode title/subtitle/description/outputs/branch labels/config fields; live updates with validation.
- Mode control: Edit → Done editing flush + snapshot + lock; failure handling; server 409 `EDIT_MODE_REQUIRED` surfaced.
- Auto-arrange with undo entry; draft validation banner; Preview blocking-issues panel.
- Component tests and E2E scenarios E2E-4, E2E-5, E2E-6.

**Exit criteria**

- [ ] In Read Mode, no direct canvas mutation path exists through UI or store, and API rejects manual saves.
- [ ] In Edit Mode, every P0 edit operation in Doc 01 §6.5 works with mouse and keyboard alternatives.
- [ ] Autosave survives reload, retry, conflict, and mode switch without lost edits.
- [ ] 30 nodes / 60 edges remain smooth; no per-frame React state.
- [ ] Undo/redo resets on workspace load, AI apply, and conflict reload as documented.
- [ ] Inspector text and branch labels persist exactly across reload.

**Demo:** build a branching flow from blank by hand, edit labels, auto-arrange, reload, switch to Read Mode, and show locked controls.

---

### M4 — AI pipeline and proposals (4–5 ed, critical; depends on M1, M2)

**Deliverables**

- Chat route with Vercel AI SDK: model config from env, system prompt, history conversion, `proposeFlow` tool with Zod input, step limit, timeout, abort, rate/quota checks, generation lock, usage event, persistent user/assistant messages.
- Tool execution: normalize → strict validate → layout → diff → auto-apply at revision 0 with empty diagram (`ai_create`, title rule) or pending proposal (supersede prior), one accepted proposal per turn.
- Client chat: `useChat` + `DefaultChatTransport`, streaming text, restricted Markdown, tool part → proposal state, Stop, error/retry, composer states, example prompts.
- Proposal card: pending (Apply/Dismiss), applied, discarded, stale, superseded; hydration from transcript and proposal statuses; reload persistence.
- Apply/discard flows with `PROPOSAL_STALE` and optimistic concurrency handling on the client.
- Integration tests per Doc 09 §4.3–4.4 with fake model; first eval run against real model.

**Exit criteria**

- [ ] First valid proposal auto-applies at revision 0; follow-up proposals never change the diagram until Apply.
- [ ] At most one pending proposal and one generation per workspace under concurrent requests.
- [ ] Every assistant turn returns streamed summary + explanation; provenance error/abort/cancel states are clean.
- [ ] Lock is released on finish, error, abort, and stale-lock recovery.
- [ ] Stale/superseded/not-pending proposal states are explained clearly in UI.
- [ ] E2E-1, E2E-2, E2E-3 pass; eval suite meets thresholds or has documented repairs.

**Demo:** create a flow from a prompt, iterate with a follow-up proposal, apply it, reload, and show a stale proposal rejection.

---

### M5 — Playback, accessibility, and polish (3–4 ed, high; depends on M3)

**Deliverables**

- Preview mode: fit view, validate strict, compute plan, control bar (Preview/Replay/Stop), status chip, `runId`-keyed CSS pulse overlay on nodes and edges, visited/completed states, auto reset.
- Reduced-motion stepwise highlights with `aria-live` announcements; keyboard-operable controls; focus management.
- Responsive workspace: mobile assistant sheet, library sheet with tap-to-add, playback controls reachable; inspector sheet or stacked panel.
- Empty, loading, error, conflict, offline, and rate-limit states; copy pass; Plus Jakarta Sans; visual tokens.
- Manual accessibility pass; performance measurement.

**Exit criteria**

- [ ] Branching/join/unequal-path/loop/terminal playback matches Doc 07 §9; replay is clean; playback never mutates the document.
- [ ] Reduced-motion path shows no travel animation and announces steps.
- [ ] Keyboard-only run through login, dashboard, AI create, Apply, Edit, Preview, Replay, Stop.
- [ ] No horizontal overflow at 390 px; essential actions reachable.
- [ ] Lighthouse accessibility ≥ 95 on login and dashboard.

**Demo:** run Preview on a multi-branch flow, stop and replay, then repeat with reduced motion enabled.

---

### M6 — Hardening, staging, and launch (3–5 ed; depends on M0–M5)

**Deliverables**

- Staging environment with production-like proxy, managed Postgres, dedicated Clerk staging instance/keys, real OpenAI key, backups enabled.
- Full Playwright suite on Chromium + WebKit/Firefox smoke; security checklist from Doc 08; cross-user and Read-Mode bypass tests; dependency audit.
- AI eval run on production model/prompt; manual QA checklist; any S3 fixes.
- Observability: error tracking, usage dashboard, alerts (5xx, AI failure rate, lock staleness, DB connections, readiness), OpenAI spend check.
- Runbooks from Doc 11 and a tested backup restore on staging; rollback rehearsal.
- P1 items if time allows: archive, account menu, edge reconnection, regenerate/retry.

**Exit criteria**

- [ ] All P0 acceptance criteria pass on staging.
- [ ] Real Clerk sign-in with enabled social providers verified on the production origin; Clerk allowed origins and staging instance configured.
- [ ] Eval thresholds met; zero open S1/S2 bugs.
- [ ] Backup restore and rollback rehearsed and recorded.
- [ ] Launch checklist in §7 complete; owner assigned for first-week monitoring.

**Demo:** production dry run from sign-up through AI creation, edit, preview, and logout, with monitoring dashboards open.

## 3. Suggested schedule

Two-engineer plan; each week ends with a demonstrable increment.

| Week | Engineer A (platform/API/AI) | Engineer B (flow-core/editor/UI) | Joint checkpoint |
|---|---|---|---|
| 1 | M0: scaffold, DB, auth, proxy, streaming spike | M1: `flow-core` schema, validation, layout, playback plan | Clerk + stream through proxy; flow-core unit tests green |
| 2 | M2: data API, workspace services, authz, dashboard APIs | M3 start: React Flow canvas, nodes/edges, library, store | First diagram rendered from seeded document |
| 3 | M4 start: chat route, tool, auto-apply/proposal service | M3 finish: inspector, autosave, modes, undo/redo, arrange | Manual edit → reload; Read Mode enforced server-side |
| 4 | M4 finish: chat client, proposal card, apply/discard, errors | M5: playback animation, reduced motion, accessibility, mobile | AI create + follow-up proposal + preview end to end |
| 5 (buffer) | M6: staging, evals, security, observability, backups | M6: E2E, visual polish, manual QA fixes | Release review |

With one engineer, follow the critical path M0 → M1 → M2 → M3 → M4 → M5 → M6 and defer all P1 scope.

## 4. Dependencies and critical path

```
M0 ─────────────► M2 ──────► M3 ──────► M5 ──────► M6
 │                 ▲           ▲
 └──► M1 ──────────┴──► M4 ───┘
```

- **M0 blocks M2** (auth, migrations, proxy) and de-risks M4 (streaming through the proxy).
- **M1 blocks M3 and M4.** Do not let the editor or AI define their own flow types.
- **M2 blocks M3 and M4** for persistence and workspace context. UI can build against fixtures before endpoints land.
- **M4 depends on M3 only for the final Apply → canvas refresh integration**; the chat panel and services can be built in parallel.
- **M5 depends on M3** for store and rendered nodes; playback plan itself comes from M1.
- **M6 cannot start in earnest until CI, E2E smoke, and staging exist** (M0 sets this up).

**External dependencies to obtain on day 1**

- Clerk account/application (`app_3NxT1FfyuueLbiMi2JlIyowbRUr` or per-environment instances) with provider connections configured in Clerk Dashboard.
- OpenAI API key with budget/usage limits and access to the chosen model.
- Staging hosting with a reverse proxy that supports streaming (no response buffering) and managed Postgres.
- Domain and HTTPS certificate for the staging/production origin.

## 5. Scope cut lines

If the schedule slips, cut in this order — never cut the safety or mode boundaries.

**Cut first (P1)**

1. Archive (WS-7) — keep hard-delete out of UI; workspace rows remain.
2. Edge reconnection (EDIT-10).
3. Regenerate/retry button (AI-11) — users can resend the prompt; duplicate-message handling remains server-side.
4. Account menu polish (AUTH-6) — keep a functional Sign out.

**Cut second (defer polish)**

5. Auto-arrange button (keep deterministic layout for AI; manual editing without it is still usable).
6. Mobile library tap-to-add beyond Read + chat + Preview; state a desktop-first editing caveat on mobile.
7. Example prompts and onboarding copy.
8. Multiple undo steps beyond 50 (keep 50).

**Do not cut**

- Clerk sign-in/sign-up (enabled providers), unified identity, logout.
- Server-side Read Mode enforcement and owner-scoped 404 authorization.
- Proposal-based AI iteration, stale checks, one pending proposal, one generation lock.
- Strict validation for AI and Preview, branch/join playback semantics, reduced-motion fallback.
- Idempotent autosave, revision conflict handling, mode-switch snapshot.
- Rate limits, quotas, error states, backups, health checks.

**If P0 itself does not fit:** the only defensible reduction is to move **manual editing (M3) to a fast-follow** and launch AI creation + proposals + Read Mode + Preview first. That still satisfies the core “chat with AI to make diagram flow” promise, but it breaks the manual-editing requirement — get explicit product sign-off before taking this cut.

## 6. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Clerk session cookies fail when UI and API are split across origins or subdomains | Medium | High | Single public origin; prove sign-in through the production-like proxy in M0 before feature work and align Clerk allowed origins with `APP_ORIGIN`. Fallback: run Next behind the same proxy with path routing. |
| Chat stream buffered by proxy/CDN | Medium | High | M0 streaming spike; `X-Accel-Buffering: no`, `Cache-Control: no-transform`, flush headers; staging proxy smoke test. Fallback: SSE-specific proxy settings or platform streaming support. |
| AI output invalidity or poor diagram quality | High | High | Strict schema + repair loop + eval suite; show validation errors back to the model; iterate prompt with golden set before M4 exit; friendly failure leaves diagram unchanged. |
| Model ID unavailable or renamed (“GPT-o” ambiguity) | Medium | Medium | Model is env-configured; confirm in Doc 12 before M2; abstract provider behind AI SDK; eval gates catch regressions on change. |
| SDK/API drift (Clerk Next/Express SDKs, AI SDK, React Flow majors) | Medium | Medium | Verify exact package versions and option names at M0; pin versions; keep adapters thin; M0 proves the critical APIs. |
| Ant Design + Tailwind/shadcn styling conflicts and bundle bloat | Medium | Medium | AntD limited to inspector inputs, CSR with `@ant-design/nextjs-registry`; tokens mapped to CSS variables; lazy-load AntD outside the canvas shell; bundle budget in CI. |
| Playback complexity (branch timing, CSS sync, replay) | Medium | Medium | Pure `buildPlaybackPlan` in `flow-core` with unit tests; CSS-only overlay driven by plan delays; no per-frame React; fallback to stepwise highlights if timing is unstable. |
| Underestimated scope | High | High | Cut lines above; weekly demos; P0 vs P1 explicit; re-estimate after M0. |
| Read Mode bypass or cross-user data leak | Low | Critical | Three enforcement layers; integration tests for every route; 404 ownership; security checklist before launch. |
| OpenAI outage, rate limit, or cost spike | Medium | Medium | Timeout, retries limited, friendly errors, lock release; daily per-user quota; usage events and spend dashboard; staging key budget alert. |
| Autosave conflicts frustrate users editing in two tabs | Medium | Medium | Conflict modal + reload latest; save idempotency; "last write wins" is explicitly rejected; guardrail metric in Doc 01. |
| Accessibility of canvas interactions | Medium | Medium | Keyboard alternative for adding nodes, accessible inspector controls, button-based preview, reduced-motion path; manual screen reader smoke in M5/M6. |

## 7. Launch checklist

**Product**
- [ ] All P0 requirements verified against Doc 01 acceptance criteria.
- [ ] Copy reviewed: no placeholder text, consistent “flow/workflow”, “Read Mode/Edit Mode”, “Preview”.
- [ ] Empty, error, loading, offline, rate-limit, not-found, conflict states checked.

**Engineering**
- [ ] CI green on main: typecheck, lint, unit, integration, component, build, E2E smoke, migration check.
- [ ] Full E2E on Chromium; smoke on WebKit and Firefox.
- [ ] Security checklist in Doc 08 complete; secrets only in the platform secret store; no secrets in client bundles or logs.
- [ ] Production origin Clerk sign-in verified with enabled providers, allowed origins restricted, provider consent screens published.
- [ ] Rate limits and daily quota configured; OpenAI project spend limit and alert set.
- [ ] Error tracking and structured logs receiving events; no message/diagram bodies present.
- [ ] Health endpoints wired to the load balancer; readiness verified with DB up and down.

**Operations**
- [ ] Managed Postgres backups enabled; restore rehearsed on staging; retention documented.
- [ ] Rollback procedure tested (revert deploy; migration policy confirmed).
- [ ] Runbooks accessible to on-call; who to contact for OpenAI and hosting issues.
- [ ] Dashboard for AI latency, failure rate, lock staleness, 5xx rate, DB health.

**Quality**
- [ ] Manual QA checklist (Doc 09 §8) signed off.
- [ ] AI eval suite at threshold on the production model and prompt.
- [ ] Performance budgets measured and recorded; no unresolved S1/S2.
- [ ] Accessibility smoke with keyboard and screen reader completed.

## 8. Definitions of Ready and Done

**Ready** — a work item is ready when it has: user-visible outcome, acceptance criteria (or requirement ID), linked contract/schema in Docs 04–07, clear mode rules (Read/Edit/Playback), error states, and test notes. Unknowns that would change the schema or API are resolved or explicitly deferred.

**Done** — a work item is done when: implementation merged; unit/integration/component tests as appropriate; typecheck and lint clean; error and empty states handled; accessible name/label and keyboard path verified; no new secret or content logging; docs updated if a contract changed; demoed on staging; product owner accepts against acceptance criteria. P0 items also need E2E coverage or documented manual verification.

## 9. Post-MVP backlog (prioritized candidates)

1. **Version history UI + restore** (data already snapshotted): list versions with type/time, preview read-only, restore as a new revision.
2. **Sharing and view-only links**: role model (`owner`, `editor`, `viewer`), per-user mode or capability flags (replaces workspace-level mode).
3. **Realtime collaboration**: live cursors, presence, conflict resolution — only after sharing; evaluate Yjs or similar.
4. **Templates / starting points** and duplicate workspace.
5. **Export**: PNG/SVG/PDF, Mermaid/JSON export, and playback video/animated export.
6. **Richer editing**: nested sub-process authoring, loop body editing, multi-select/marquee, alignment tools, edge waypoint styling.
7. **AI improvements**: streaming intermediate diagram drafts, multi-turn plan explanations, diagram-aware Q&A on selected node, alternative layout directions, language selection (UI + AI output).
8. **Billing and organizations**, usage plans, SSO.
9. **Playback enhancements**: speed control, step-through, pause/resume, highlight-only-one-path option.
10. **Observability/product analytics**: privacy-preserving funnel events, AI quality feedback (thumbs), in-app feedback.
