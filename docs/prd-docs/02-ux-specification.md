# 02 — UX Specification

## 1. Design direction

PRD Docs feels like a calm, focused planning studio: a conversational assistant on the left and a well-typeset working document on the right. It inherits the existing Workflow Builder visual system—Plus Jakarta Sans, `#f3f5f9` canvas, white surfaces, `#3b6ff5` primary, soft borders, rounded cards, restrained motion—and adds editorial typography and diagram-specific components.

Three qualities guide every screen:

1. **Drafting momentum** — the user can start with one sentence; the empty state and composer invite action instead of presenting a form.
2. **Readable depth** — long technical content is scannable through grouping, section navigation, tables, checklists, and diagrams, not walls of text.
3. **Visible control** — generation progress, proposal status, revision number, and Apply/Discard actions are always unambiguous.

## 2. Visual tokens and typography

Reuse existing tokens from `apps/web/src/app/globals.css`:

| Token | Use in PRD Docs |
|---|---|
| `--color-canvas` `#f3f5f9` | Page background, diagram stage background |
| `--color-surface` `#ffffff` | Cards, chat panel, document paper |
| `--color-line` `#e4e8f0` | Dividers, card borders, tables |
| `--color-ink` `#101828` / `--color-ink-muted` `#667085` | Headings/body and secondary text |
| `--color-primary` `#3b6ff5` | Active nav, primary actions, links, selection, progress |
| `--color-success` / `--color-warning` / `--color-danger` | Applied, priority/estimate, error and risk badges |
| `--shadow-card`, `--shadow-pop` | Surfaces and floating menus/drawers |

**Editorial additions**

- Reader body text: 14.5–15px, line-height 1.65, max readable width 820px inside the reader column.
- Section headings: 22–24px bold, tracking `-0.02em`, with a 13px uppercase eyebrow label and subtle section divider.
- Titles: page/project title 30–36px; document cover title 34–40px on desktop.
- Monospace only for IDs, paths, HTTP methods, commands, and code snippets (`ui-monospace`, 12–13px).
- Cards use 12–16px radius; tables use the existing `wb-md`-like bordered wrapper pattern.
- Icons from `lucide-react`, consistent with the rest of the app.

**Diagram palette**

| Element | Color |
|---|---|
| Participant header | fill `#f8fafc`, stroke `#d6deeb`, text `#101828` |
| Lifeline | `#cbd5e5`, 1.5px dashed |
| Sync message | `#334155` solid, filled arrow |
| Async message | `#3b6ff5` solid, open arrow |
| Return message | `#667085` dashed, open arrow |
| `alt` frame | fill `rgba(59,111,245,0.04)`, stroke `#9bb7fb`, tag fill `#eaf0ff` |
| `opt` frame | fill `rgba(22,163,106,0.05)`, stroke `#8fd3b5`, tag fill `#e7f7ef` |
| `loop` frame | fill `rgba(124,92,255,0.05)`, stroke `#b8a7fb`, tag fill `#f1edff` |
| Note | fill `#fff8e6`, stroke `#f1d58a` |
| Flow diagram | Reuses existing React Flow node/edge tokens |

## 3. Routes and information architecture

| Route | Purpose | Access |
|---|---|---|
| `/prd` | PRD library: list, search, create, rename, archive | Signed-in |
| `/prd/[projectId]` | PRD workspace: chat + document reader | Owner only |
| `/prd/[projectId]/print` | Clean print/PDF layout of the applied revision | Owner only |

- Unauthenticated requests redirect to `/login`; unauthorized or archived project IDs show the not-found state (never reveal whether the ID exists for another user).
- The app header on `/dashboard` gains tabs: **Workflows** (`/dashboard`) and **PRD Docs** (`/prd`). The active tab uses primary text with a 2px bottom indicator and `aria-current="page"`.
- `/prd` reuses the same header shell and account menu. On `/dashboard`, all existing controls (New with AI, Start blank, account menu) remain unchanged.
- The PRD workspace has a focused workspace bar instead of the marketing-style library header:
  - Left: brand mark (links to `/prd`), breadcrumb `PRD Docs / <project title>` (editable title on click).
  - Right: revision badge, **Export** split/menu button, **Assistant** button (below `lg`), overflow menu with `Back to Workflows` and `Sign out`.
- The existing workflow canvas top bar adds a compact **PRD Docs** link in its navigation/back affordance without altering editing, mode, or playback controls.

## 4. PRD library (`/prd`)

### 4.1 Header and page intro

- Eyebrow chip: `AI planning studio`.
- H1: `PRD & Technical Docs`.
- Supporting line: "Describe an app idea once. Get a complete MVP PRD, diagrams, build plan, and technical lifecycle you can refine and export."
- Primary action: **New PRD** (sparkles icon). While creating, show spinner and disable repeated clicks.

### 4.2 Project cards

Grid 1 / 2 / 3 columns responsive, similar to dashboard cards.

Each card shows:

- Decorative mini-preview strip (static abstract document/diagram glyph; no heavy canvas in the library).
- Title (links to project).
- Status badge:
  - No document: `Not generated` (muted).
  - Document exists: `Revision N` (primary soft) and an `Applied` indicator.
- Stats row when a document exists: `{sequence + flow} diagrams · {phases} phases · {tasks} tasks` (omitted for empty projects).
- Updated relative time.
- Overflow menu (kebab): **Open**, **Rename**, **Archive** (danger, confirmation dialog).

Search filters by title, case-insensitive, with clear button. No filter tabs are required for MVP; if added later, keep search and counts consistent.

### 4.3 Empty state

Centered card with an illustration/abstract diagram glyph, heading `No PRDs yet`, short explanation, and **New PRD** primary button. Optionally show the five output pillars as compact chips below the copy.

### 4.4 Loading, error, and not-found states

- Loading: header skeleton, search skeleton, six card skeletons.
- Load failure: card with retry button ("We couldn't load your PRD projects.").
- No search results: dashed empty panel with **Clear search**.
- Archive confirmation: title, explanation ("This PRD project and its chat will be archived and hidden from your library."), cancel/archive buttons; disabled while busy; success toast.

## 5. PRD workspace (`/prd/[projectId]`)

### 5.1 Desktop layout (≥ 1280px)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Workspace bar: brand · PRD Docs / Title        Revision N · Export · Account  │
├──────────────────┬───────────────────────────────────────┬───────────────────┤
│ Assistant (360px)│ Document reader (scrolls)              │ On this page      │
│ messages          │ Cover / sections / diagrams             │ (208px, sticky)   │
│ ...               │                                        │ Product           │
│ composer          │                                        │ Architecture      │
│                  │                                        │ Delivery          │
└──────────────────┴───────────────────────────────────────┴───────────────────┘
```

- Full-height below the 64px workspace bar; chat and reader scroll independently.
- Reader column background `--color-canvas`; document content sits on a white paper card (or flat white with borders) with max-width 860px and 32–40px padding.
- TOC rail hidden on narrower screens and available from a **Contents** dropdown/button in the reader toolbar.

### 5.2 Tablet layout (1024–1279px)

- Two columns: Assistant 340px + reader. TOC moves into a **Contents** popover anchored to a sticky reader toolbar.

### 5.3 Mobile layout (< 1024px)

- Reader is the page. The workspace bar shows title, revision badge, **Assistant** button, and export in overflow.
- Chat opens as a right-side slide-over drawer (`min(100vw, 420px)`), full height, with backdrop, focus trap, close button, and `Esc` support.
- When the project has no document yet, the assistant drawer opens by default and occupies the full width; the document pane behind shows the empty placeholder.
- When the first document is applied, the drawer closes automatically, a toast confirms `PRD ready — revision 1 applied`, and the reader scrolls to the cover.
- While generating and the drawer is closed, the **Assistant** button shows a small pulsing primary dot and accessible label `Assistant — generating`.
- Diagrams scroll horizontally inside their cards; expand buttons open fullscreen modals.

### 5.4 Workspace bar

- Title: inline editable; click or Enter opens an input; blur/Enter saves via `PATCH`; empty or >80 chars shows inline error; Escape cancels. While saving show a subtle spinner; success is silent.
- Revision badge: `Revision 0` / `Not generated` muted when empty, `Revision N` primary-soft after apply.
- **Export** menu:
  - `Download Markdown (.md)` — enabled only when a document exists.
  - `Print / Save PDF` — opens `/prd/[projectId]/print?autoprint=1` in a new tab; disabled when empty.
- Overflow menu: `Back to Workflows`, `Sign out`.

## 6. Assistant panel

### 6.1 Structure

- Header: `Assistant` title, small subtitle `PRD & technical docs copilot`, and a status line reflecting idle / generating / error.
- Message log: scrollable, `role="log"`, `aria-live="polite"`, `aria-relevant="additions text"`. Auto-scroll to newest message only when the user is already near the bottom.
- Composer fixed at the bottom of the panel.

### 6.2 Empty chat state

When there are no messages, show:

- Short heading: `What are we building?`
- Supporting copy: "Describe the app idea, who it is for, and the core flow. I'll generate the PRD, architecture, diagrams, build steps, and technical lifecycle."
- 3–4 suggestion chips (fill the composer on click, never auto-send):
  - `Booking app for barbershops with deposits and reminders`
  - `Coffee shop ordering app for pickup and loyalty`
  - `Internal expense approval tool for small teams`
  - `Mobile habit tracker with streaks and reminders`
- Composer focused on desktop; on mobile when the drawer opens.

### 6.3 Messages

- User bubble: right-aligned primary-soft surface, plain text, whitespace preserved, long words wrap, no markdown interpretation of user input.
- Assistant block: left-aligned, assistant icon, restricted markdown rendering (reuse existing safe `.wb-md` renderer where suitable) for short explanations/lists. No raw HTML.
- If a response has both text and a tool/proposal, render text and card in the order produced; cards appear inside the assistant message.
- Error row: warning icon, plain-language message (no raw provider errors), optional hint to retry by resending the prompt, which the UI can prefill into the composer if it is empty.
- Cancelled row: muted `Generation stopped` marker, no error styling.

### 6.4 Composer

- Auto-growing textarea, 1–5 visible lines, max 4,000 trimmed characters; character counter appears near 3,600+.
- Placeholder: `Describe your app idea or ask for a change…`
- `Enter` sends, `Shift+Enter` inserts newline; IME composition is respected.
- Send button disabled when empty, sending, generating, or project is read-only/archived; while generating, show a **Stop** button that aborts the stream.
- Below composer: persistent microcopy — "AI drafts can be wrong. Review before sharing. Don't include passwords, keys, or personal data."
- Client-side pre-validation mirrors the server's trim/length checks; API errors appear inline above the composer or as a toast.

### 6.5 Generating state

When a generation is in flight:

- A status card appears as the assistant message placeholder:
  - Animated indicator + title `Drafting your complete PRD`.
  - Five-row checklist with icons: `Product requirements`, `Technical architecture`, `Sequence & flow diagrams`, `Step-by-step build plan`, `Technical lifecycle`.
  - While streaming, rows use a subtle shimmer/bouncing-dot rhythm; completed rows get a check when the tool completes. (Rows represent required pillars, not exact token milestones; do not claim false granular progress.)
  - Footer: `Writing a full document revision — this can take up to a minute.` and a **Stop** button.
- Composer is replaced by a compact generating bar with Stop.
- If a document already exists, the reader remains usable and shows a small top banner: `Drafting a revision in chat…` (non-blocking, `role="status"`).
- On completion:
  - First apply: status card becomes an applied proposal card (`PRD created`), toast, and reader updates.
  - Pending revision: card becomes a pending proposal card; reader does not change.
  - No change: status card resolves to an inline text response or `No document changes needed`.
  - Error: status card becomes an error row; previous document stays intact.

### 6.6 Proposal cards

Card anatomy:

- Header row: icon + status label + timestamp.
- Summary text (1–3 sentences from the tool/proposal).
- Changed section chips (max 4 shown + `+N more`), using human labels (`Overview`, `Scope`, `User stories`, `Architecture`, `Sequence diagrams`, `Flow diagrams`, `Build plan`, `Lifecycle`, `Risks`).
- Action row.

| Card state | Visual | Actions |
|---|---|---|
| `applied` (initial create) | Success-soft badge `PRD created`; label `Applied as revision 1` | `View document` (scrolls reader to cover on desktop; closes drawer on mobile) |
| `applied` (revision) | Success-soft badge `Applied`; `Now at revision N` | `View changes` (scrolls to first changed section) |
| `pending` | Primary badge `Ready for review`; note `Your current document is unchanged until you apply.` | **Apply** primary, **Discard** secondary |
| `applying` | Buttons disabled with spinner | — |
| `stale` | Warning badge `Out of date`; copy explains the document changed after this proposal was drafted | **Discard**; hint to ask again |
| `discarded` | Muted badge `Discarded` | None |
| `superseded` | Muted badge `Replaced by newer proposal` | None |
| `invalid` / failed | Danger-soft badge `No valid update`; brief reason | None; suggest rephrasing |
| `unchanged` | Neutral badge `No changes` | None |

- Apply triggers `POST .../apply` with the proposal's `baseRevision` (which equals the current revision in normal flow). On success, replace document, revision, and proposal state from the response; mark other pending cards superseded if needed; toast `Revision N applied`.
- On `PROPOSAL_STALE`, switch the card to stale state (no document change) and show the explanation.
- On `PROPOSAL_NOT_PENDING`, refresh conversation/project state and reflect the actual status.
- Discard triggers `POST .../discard`, marks that proposal discarded locally, toast `Proposal discarded`.
- Only one pending card is actionable at a time; older pending cards become superseded.

## 7. Document reader

### 7.1 Cover

- Eyebrow badge: `AI-generated planning draft` (warning-neutral tint).
- Document title (`meta.title`), one-liner (`meta.oneLiner`), and summary paragraph (`meta.summary`).
- Meta row: `Revision N` · `Updated <relative time>` · `{sequence + flow} diagrams` · `{phases} build phases` · `8 lifecycle stages`.
- Actions duplicated accessibly: **Download Markdown** secondary button; **Print / Save PDF** ghost/secondary; also present in the workspace Export menu.
- When no document exists, the cover is replaced by the empty document state (Section 8.1).

### 7.2 Reader toolbar and table of contents

- Sticky reader toolbar below the workspace bar on scroll: left shows current section name (from scroll spy) and **Contents** menu on narrower screens; right shows export shortcuts.
- TOC groups:

| Group | Sections |
|---|---|
| Product | Overview, Personas, Scope, User stories, Functional requirements, Non-functional requirements, Success metrics |
| Architecture | Architecture & stack, Sequence diagrams, Flow diagrams |
| Delivery | Step-by-step build plan, Technical lifecycle, Risks |

- Each link scrolls smoothly (instant under reduced motion) with `scroll-margin-top: 84px`.
- Active link updates on scroll via `IntersectionObserver`, marked with `aria-current="location"` and a primary left bar.
- On mobile, TOC is a sheet/dropdown listing groups and sections; selecting closes it and scrolls.

## 8. Section renderers

### 8.1 Empty document state

Inside the reader before first generation:

- Centered panel with an abstract document/diagram illustration.
- Heading `Your planning document will appear here`.
- Five compact pillar cards with icon + title + one-line promise:
  1. **MVP PRD** — problem, users, scope, stories, requirements, metrics.
  2. **Technical architecture** — stack, components, data model, API endpoints.
  3. **Sequence & flow diagrams** — how actors and services interact.
  4. **Step-by-step build plan** — ordered phases, tasks, deliverables, acceptance criteria.
  5. **Technical lifecycle** — discovery through operation and iteration.
- CTA `Describe your idea in chat` (focuses composer; opens drawer on mobile).

### 8.2 Overview

- Summary lead paragraph.
- Two side-by-side cards: **Problem** and **Proposed solution**.
- **Goals** list with check/target icons; **Non-goals** list with muted minus icons.

### 8.3 Personas

- Responsive grid of cards (1–2 columns), each with initial avatar, name, description, `Pain points` bullets, `Goals` bullets.
- Persona ID shown in small mono text for cross-reference with user stories.

### 8.4 Scope

- Two-column split card: `In scope` (success-soft accent, check bullets) and `Out of scope` (muted/danger-soft accent, minus bullets). Stack on mobile.

### 8.5 User stories

- Stacked cards. Header: ID chip (`US-1`), title, priority badge (`Must`/`Should`/`Could` mapped to danger/primary/muted tones), linked persona chip when present.
- Story sentence in italic or bordered quote.
- `Acceptance criteria` checklist with check icons.

### 8.6 Functional requirements

- Table on desktop (columns: ID, Requirement, Priority, Acceptance criteria summary) or stacked cards on mobile. Prefer cards with internal layout for readability: each item shows ID + title + priority badge, description, and acceptance criteria bullets.
- A count summary appears in the section header (`8 requirements · 6 must`).

### 8.7 Non-functional requirements

- Table-like rows grouped by category chips, showing requirement and measurable target in a distinct mono/strong treatment.

### 8.8 Success metrics

- 2–3 column metric cards: metric name, target (large), definition, and measurement method.

### 8.9 Architecture & stack

- Architecture overview prose.
- **Tech stack** table: Layer, Choice, Why.
- **Components** cards/list: name, responsibility, interacts with (chips).
- **Data model** entity cards: entity name, description, fields table (Name, Type, Notes), relationships list. Collapse fields per entity only if more than 8; keep all visible by default for print.
- **API endpoints** table: method badge (color-coded GET/POST/PUT/PATCH/DELETE), path in mono, purpose, auth badge.
- **Security notes** and **Deployment notes** as compact two-column checklists.

### 8.10 Sequence diagrams

- Section header with count. Each diagram is a card:
  - Title, description, and toolbar: segmented toggle `Diagram` / `Steps` (default `Diagram`), **Expand** icon button.
  - Diagram viewport: horizontally scrollable container; SVG rendered from layout computed in `@wb/prd-core`; scrollbar visible when wider than card.
  - Steps view: ordered accessible representation—numbered messages with `from → to`, styled badges for `sync`, `async`, `return`; notes as callouts; `alt`/`opt`/`loop` blocks as nested labelled lists with branch conditions.
  - Footer helper (diagram mode): `Scroll horizontally to see all participants.` shown only when overflow exists.

**Layout specification (implemented in `@wb/prd-core` as pure functions, rendered by web):**

- Constants: column width `184`, participant box width `156`, header height `44`, left/right padding `24`, first row y `72`, message row height `46`, self-message row height `62`, note padding `10`, block header `30`, block inner padding `12`, branch separator `26`, bottom padding `16`.
- Participants are laid out left-to-right in declared order; each has a header rounded rect with name (wrapped to max 2 lines, truncated with ellipsis if still too long) and a kind icon/label; lifeline dashed from header bottom to near diagram bottom.
- Steps are laid out top-to-bottom:
  - Message: horizontal line between lifeline centers at row y; label pill/text centered above the line, wrapped to available width between adjacent lifelines (minimum 96px); sync uses filled arrow, async uses open arrow and primary stroke, return uses dashed stroke and open arrow. Self-message draws a right-side rectangular loop with label to the right or above; if near the right edge, loop flips left.
  - Note: rounded box spanning from the participant lifeline across to a width of `min(columnWidth * 1.5, remaining width)`, clamped within diagram bounds; wrapped text.
  - Blocks: a rounded frame spanning the leftmost to rightmost participant lifeline referenced anywhere inside the block (minimum width `220`); top-left tag (`alt`/`opt`/`loop`) with the block label; child steps inset; `alt` branches separated by a dashed horizontal divider with `[condition]` label; nested blocks add indentation and padding; depth max 2.
- Total SVG dimensions are computed from content; width is at least `participants.length * 184 + 48` and at least `640` for comfortable reading; height is cursor + bottom padding. The SVG scales to its intrinsic size and scrolls horizontally, never shrinks text below 11px.
- Long text wraps by measured character budget in the pure layout layer; the renderer applies final `textLength`-free truncation only as a safety net (max 3 lines for labels, 4 for notes, 2 for participant names, 40 for block labels).
- All text is rendered through React SVG `<text>` nodes (escaped), never raw HTML.

- **Accessibility:** in Diagram mode, the viewport has `role="img"` and an `aria-label` summarizing title, participant count, and step count, plus a hint to switch to Steps for full text. Toggle buttons use `aria-pressed`. Steps mode uses semantic ordered lists with clear nesting. **Expand** opens a modal (`role="dialog"`, `aria-modal="true"`) at 94vw × 88vh with the same toggle, scrollable diagram, close button, and Escape/focus trap.

### 8.11 Flow diagrams

- Section header with count. Each diagram card:
  - Title, description, kind badge (`User journey`, `System flow`, `Feature flow`).
  - Interactive read-only React Flow viewport (`ReactFlowProvider` local to the card/modal):
    - Nodes positioned from `layoutFlow(diagram.document)` and fitted with `fitView`.
    - `nodesDraggable={false}`, `nodesConnectable={false}`, `elementsSelectable` true, pan/zoom enabled, controls visible, dotted background.
    - Node rendering uses existing visual language from `NODE_DEFS` (icon, type label, title, subtitle) in a read-only card; no handles visible, no edit affordances.
    - Clicking or keyboard-activating a node selects it and updates a detail panel directly below the viewport: type badge, title, optional subtitle, full description (or muted `No description provided for this step.`).
    - Default selected node: the trigger node; selection is cleared when switching diagrams.
    - Viewport height 420px desktop / 360px mobile; cards do not auto-animate or play steps in MVP.
  - Toolbar: **Expand** opens a modal at 94vw × 88vh containing the same viewer and detail panel, with **Reset view** action.
  - **Table alternative**: a collapsible `View nodes as list` disclosure lists each node in layout order with type, title, description, and outgoing connections (`→ target title`). This provides a text alternative and supports print/screen readers.
- Empty-state guard: a valid flow always has at least 3 nodes; if a document somehow fails rendering validation, show an inline fallback with the nodes-as-list and a warning instead of crashing the reader.

### 8.12 Step-by-step build plan

- Section intro: overview paragraph + summary chips (`{phases} phases`, `{tasks} tasks`).
- Phase list as a vertical timeline: numbered circle `01`, phase title, goal, task count; phases are expanded by default and individually collapsible (`aria-expanded`).
- Each task card inside a phase:
  - Task ID chip (`T1.1` derived from phase/task position, while stable internal `id` remains hidden), title, optional estimate badge (`S`/`M`/`L` with title `Relative effort`).
  - Description paragraph.
  - Two compact columns: **Deliverables** (checklist) and **Done when** (acceptance criteria checklist).
  - Dependency chips (`Depends on T1.2`) resolved from task IDs; invalid references cannot pass validation.
  - Optional commands in a `<pre><code>` block with copy button; plain text, no syntax execution.
- On mobile, columns stack; dependency chips wrap.

### 8.13 Technical lifecycle

- Section intro paragraph + note: `Stage gates from discovery to ongoing iteration. Exit criteria define when a stage is complete.`
- Stage-gate vertical timeline with eight numbered stages; each stage card:
  - Stage icon + number + name + stage-kind badge (`Discovery`, `Planning`, `Design`, `Implementation`, `Testing`, `Release`, `Operations`, `Iteration`).
  - Purpose paragraph.
  - Grid: **Key activities**, **Deliverables**, **Exit criteria**, plus footer chips for **Owners** and **Tools** when present.
- Timeline rail uses primary-to-muted progression; current-state is not tracked in MVP (all stages are reference stages, not a checklist with progress).
- Print shows all stages sequentially with no collapsed content.

### 8.14 Risks

- Table/card list with risk, impact badge (high/medium/low), likelihood badge, and mitigation. Print-friendly.

## 9. Export and print

### 9.1 Markdown download

- Triggered from the workspace bar Export menu, cover action, or reader toolbar. Generates client-side from the applied document using `prdDocumentToMarkdown` from `@wb/prd-core`, then downloads via a temporary object URL.
- Filename: `{slug}-prd.md`, slug derived from `meta.title` (lowercase, alphanumeric + hyphens, max 60 chars, fallback `prd`).
- Structure: title, one-liner, metadata note, summary, then all sections in reader order with headings, tables, checklists, and Mermaid code fences for diagrams. Sequence diagrams serialize to `sequenceDiagram` Mermaid with participant aliases, messages, notes, and `alt`/`opt`/`loop` blocks. Flow diagrams serialize to `flowchart TD` Mermaid with escaped labels and edge labels.
- Fence safety: serializer chooses a fence longer than any backtick run inside the content (minimum three) so model-generated commands cannot break the Markdown file.
- Toast on success: `Markdown downloaded` with filename; on failure: `Couldn't build the Markdown export.`

### 9.2 Print / Save PDF

- Opens `/prd/[projectId]/print` in a new tab (with `?autoprint=1`). The page loads the applied document through the existing project endpoint, renders a clean print layout, waits for fonts (`document.fonts.ready`), then calls `window.print()` once if autoprint is set.
- Print view content:
  - Cover page/header: title, one-liner, revision, generated timestamp, short AI-draft disclaimer.
  - All sections sequentially with page-break rules: avoid breaking inside cards, tables rows, diagram cards, and phase headers; headings keep with next content.
  - Sequence diagrams rendered as static SVG scaled to page content width.
  - Flow diagrams rendered with a print-static SVG renderer (`FlowDiagramSvg`) built from `layoutFlow` positions and edges, fitted to the page width, with a numbered node legend underneath (node number, title, type, description) so text remains readable even when the diagram is dense.
  - Build plan expanded; lifecycle expanded; risks included.
  - Footer note: `Generated with Workflow Builder — review before sharing.`
- On screen, the print route shows the same layout on a white sheet with a visible **Print / Save PDF** button and **Back to document** link; both hide under `@media print`.
- If the user has no applied document, show a friendly empty state with a link back to the workspace.
- PDF is produced through the browser's print-to-PDF; no server PDF endpoint exists in MVP.

## 10. States and edge cases

| Situation | Behavior |
|---|---|
| Project loading | Workspace bar skeleton + split-pane skeleton (chat rows + document paper skeleton) |
| Project not found / archived / not owner | Centered not-found card with link to `/prd`; never leak existence |
| Empty project, no messages | Empty document placeholder + empty chat onboarding; mobile opens chat drawer |
| Prompt too vague | Assistant asks one concise clarifying question as text; no proposal, no error state |
| First generation invalid after repair | Chat error row with plain message; document remains empty; composer re-enabled; prompt can be retried/prefilled |
| Follow-up generation invalid after repair | Chat error row; previous document and revision unchanged; pending proposal (if any) unchanged |
| User stops first generation before tool completes | No document applied; assistant marked cancelled/removed if empty; user can send again |
| User stops after auto-apply committed | Document remains at revision 1; chat shows stopped marker; acceptable and documented |
| Pending proposal exists and user requests another change | New valid proposal supersedes older pending one; older card shows `Replaced by newer proposal` |
| Apply while another apply is in flight | Buttons disabled per card; server also guards terminal status and revision |
| Stale proposal | Card becomes `Out of date`; Apply disabled; Discard available; reader remains at current revision |
| Network drop mid-stream | Client marks assistant error, refetches project/conversation; document is reconciled from server truth (it may already contain an auto-applied revision 1) |
| Rate limited (burst/daily/project limit) | Inline error near composer with reset time / limit explanation; no partial state |
| Export before document exists | Actions disabled with tooltip `Generate a PRD first` |
| Extremely long generated text/tables | Reader wraps/scrolls; no horizontal page overflow; print tables wrap cells |
| Mobile keyboard open | Composer remains above the keyboard in the drawer; message log scrolls; drawer body height uses `100dvh` |

## 11. Responsive rules

- Breakpoints follow the app's Tailwind usage: `<640` mobile, `640–1023` tablet, `1024–1279` small desktop, `≥1280` full desktop.
- No horizontal page scroll at 360px width; only diagram viewports and code/table wrappers scroll horizontally inside their cards.
- Touch targets for primary actions, tabs, TOC links, and icon buttons are at least 40×40px with spacing; composer Send/Stop are 44px high.
- Workspace bar collapses export into an overflow menu on mobile while keeping **Assistant** visible.
- Print layout ignores dark/interactive chrome and renders black-on-white.

## 12. Accessibility requirements

1. Landmarks: `header`, `nav` (with `aria-label="Primary"`), `main`, `aside` for chat/TOC, and logical heading order (`h1` project/page title, `h2` major sections, `h3` subsections/cards).
2. Tabs (`Workflows` / `PRD Docs`, diagram tabs, Diagram/Steps toggle) use proper `aria-current` or pressed/selected semantics and keyboard arrow behavior where they are true tab widgets.
3. Chat log announces new assistant text and status changes without announcing every token; use `aria-live="polite"` on a status region and keep token streaming non-live or debounced.
4. Generating status uses `role="status"` with text that changes at meaningful milestones only.
5. Proposal actions have explicit accessible names (`Apply proposal: add payment step`), disabled reasons are announced or described.
6. Mobile chat drawer and diagram expand modal trap focus, restore focus to the trigger on close, close on Escape/backdrop, and set `aria-modal="true"`.
7. Sequence diagrams provide the Steps alternative; flow diagrams provide the nodes-as-list disclosure; both toggles are keyboard reachable.
8. Color is never the only signal: priority and impact use text labels; active nav uses text weight + underline + `aria-current`.
9. Focus rings use the existing primary ring tokens and remain visible on canvas/table surfaces.
10. Under `prefers-reduced-motion: reduce`, disable shimmer/spinner rotation (use static progress text), smooth scrolling, and transition animations; no animated diagram playback exists in MVP.
11. Document zoom to 200% and 320px viewport reflow do not lose actions or trap content; tables scroll within wrappers.
12. Print output uses readable contrast and includes diagram legends.

## 13. Copy guidelines

- Direct, calm, specific. Avoid hype and anthropomorphic claims.
- Status copy states what happened and what is true now:
  - `PRD created — revision 1 applied.`
  - `Proposal ready. Your current document is unchanged until you apply.`
  - `This proposal is out of date because the document changed. Discard it and ask again.`
  - `The assistant couldn't finish a valid document. Your previous document is unchanged. Try again.`
- Never show raw JSON, provider error messages, stack traces, model names, token counts, or internal codes in primary UI.
- Export and draft labels always make clear the content is AI-generated and requires review.
- Sentence case for buttons and labels (`New PRD`, `Download Markdown`, `Save as PDF` via print dialog).

## 14. Component ownership

| Area | Components | Libraries |
|---|---|---|
| App header/nav | Shared header shell extracted from dashboard header; tabs `Workflows` / `PRD Docs` | React, Tailwind, shadcn-style buttons/menus, lucide |
| Library | `PrdLibraryView`, `PrdProjectCard`, rename/archive dialogs | Existing `Modal`, `ConfirmDialog`, `Menu`, `Badge`, `Button` |
| Workspace | `PrdWorkspace`, `PrdTopBar`, `PrdChatPanel`, `PrdComposer`, `PrdMessageList` | Tailwind, existing UI primitives |
| Proposals | `PrdProposalCard` inside message stream | Existing Badge/Button, Tailwind |
| Document | `PrdDocumentReader`, `PrdCover`, `PrdToc`, section components | Tailwind, lucide |
| Sequence diagram | `SequenceDiagramCard`, `SequenceDiagramSvg`, `SequenceStepsList` | SVG in React; layout from `@wb/prd-core` |
| Flow diagram | `FlowDiagramCard`, `FlowDiagramViewer`, `FlowDiagramSvg`, `FlowNodesList` | `@xyflow/react`, `@wb/flow-core` |
| Export | `prd-markdown.ts` wrapper calling `@wb/prd-core`; `/prd/[projectId]/print` | Browser Blob/download; print CSS |

No new UI library is introduced. Ant Design remains limited to the existing workspace inspector and is not used for PRD Docs.

## 15. UX acceptance checklist

- [ ] Dashboard header shows Workflows / PRD Docs tabs; active state and keyboard navigation work.
- [ ] `/prd` empty, loading, list, search, rename, archive, and error states match spec.
- [ ] New project opens with empty placeholder, focused composer on desktop, and chat drawer auto-open on mobile.
- [ ] First generation shows the five-pillar status and results in an applied document without page reload.
- [ ] Follow-up change creates a pending proposal; Apply updates the reader and revision; Discard leaves it unchanged.
- [ ] Stale proposal, invalid output, rate limit, and network error states preserve the document and offer recovery.
- [ ] All PRD, architecture, sequence, flow, build plan, lifecycle, and risk sections render with long-content wrapping.
- [ ] Sequence diagram Steps alternative and flow nodes-as-list alternative are complete and keyboard accessible.
- [ ] Markdown download produces a well-formed `.md` with Mermaid blocks; print view is complete and unclipped.
- [ ] Mobile drawer, modals, focus management, reduced motion, and 200% zoom pass manual QA.
