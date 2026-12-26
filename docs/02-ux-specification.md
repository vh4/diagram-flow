# 02 — UX Specification

## 1. Design direction

The reference screenshot establishes the visual language: a calm light-gray canvas, white rounded node cards with soft borders, a compact icon tile per node type, pill-shaped branch labels on connectors, a persistent left library, and a right inspector with clear sections. We reuse that structure and feel while using our own brand mark, copy, and components.

**Adjectives:** precise, calm, legible, lightly technical, never cluttered.

**Principles**

- The diagram is always the visual center; panels support it and never crowd it.
- Mode is unmistakable. A user should never wonder whether a click can change the diagram.
- Chat answers are short and scannable: what changed, how the flow runs, what to do next.
- Motion explains flow; it never decorates idle UI. Respect reduced-motion preferences.
- Every icon-only action has a tooltip and accessible name.

## 2. Visual tokens

These are starting values; tune once against real screens.

| Token | Value | Use |
|---|---|---|
| `--font-sans` | Plus Jakarta Sans, weights 400/500/600/700 via `next/font/google` | All UI |
| `--color-canvas` | `#F3F5F9` | Flow canvas background |
| `--color-surface` | `#FFFFFF` | Panels, cards, node cards |
| `--color-surface-muted` | `#F8FAFC` | Secondary panels, message background |
| `--color-border` | `#E4E8F0` | Dividers, node borders |
| `--color-border-strong` | `#CBD2DF` | Hover borders, handles |
| `--color-ink` | `#101828` | Primary text |
| `--color-ink-muted` | `#667085` | Subtitles, meta text |
| `--color-primary` | `#3B6FF5` | Selection, primary buttons, playback pulse |
| `--color-primary-soft` | `#EAF0FF` | Selected node glow, user chat bubble, active states |
| `--color-success` | `#16A36A` | True branch badge, saved state |
| `--color-warning` | `#D97706` | Warnings, pending state |
| `--color-danger` | `#D93D42` | False branch badge, errors, destructive actions |
| Radius | 12 px cards/panels, 8 px controls, 999 px pills | Consistent roundness |
| Shadow — node | `0 1px 2px rgba(16,24,40,.05), 0 6px 16px rgba(16,24,40,.06)` | Node cards |
| Shadow — selected node | `0 0 0 3px rgba(59,111,245,.22)` | Read/edit selection ring |
| Node size | 236 × 68 px | Uniform cards; viewport padding 24 px |
| Canvas grid | Dots, 16 px gap, `#DDE3EE` at low opacity | Subtle orientation aid |

Node type icon tiles use a soft tinted square (36 × 36 px, radius 10 px) with a Lucide icon; color and icon differ per type, while text stays neutral for contrast.

## 3. Routes and information architecture

| Route | Access | Purpose |
|---|---|---|
| `/` | Public | Redirect to `/dashboard` when authenticated, otherwise `/login` |
| `/login` | Public | Clerk sign-in entry (`<SignIn />` in AuthShell); authenticated visitors redirect to safe `next` or `/dashboard` |
| `/sign-up` | Public | Clerk registration entry (`<SignUp />` in AuthShell); authenticated visitors redirect to safe `next` or `/dashboard` |
| `/dashboard` | Authenticated | Workspace list and creation entry points; protected by `clerkMiddleware` |
| `/workspaces/[workspaceId]` | Owner | Workspace shell: canvas, library, chat, inspector |
| Unknown route | Public | Minimal not-found page with link home |

No nested settings area in MVP. Account actions live in the dashboard header user menu.

## 4. Screen specifications

### 4.1 Login (`/login`) and Sign up (`/sign-up`)

**Layout (desktop):** two columns. Left 45%: dark brand panel with logo, one-line promise, animated flow illustration (static under reduced motion), and feature chips. Right 55%: centered white card, max width 420 px, dotted background; mobile shows the brand above the card.

**Content**

- Shared `AuthShell`: heading “Turn a process into a flow.”, supporting line “Describe how work happens. Get a clear diagram, refine it in chat, and preview every branch.”
- `/login` hosts Clerk `<SignIn routing="hash" />` restyled with `clerkAppearance` (Plus Jakarta Sans, brand blue primary, rounded 12 px inputs, 44 px primary button, transparent card inside the shell card). Sign-in methods shown are those enabled in the Clerk Dashboard (for example email, Google, GitHub).
- `/sign-up` hosts Clerk `<SignUp routing="hash" />` with the same appearance and cross-links to `/login` (preserving `?next=`).
- Fine print: “By continuing, you agree to the Terms and Privacy Policy.” linking to `/legal#terms` and `/legal#privacy`.
- Clerk renders inline validation and error messages inside the hosted form; when Clerk keys are missing in development, a setup notice explains which env vars are needed instead of a broken form.

**Behavior:** Clerk handles sign-in, sign-up, verification, and redirects. If already authenticated, `/login` and `/sign-up` redirect to a safe same-origin `?next` path or `/dashboard`. `?next=/workspaces/...` is honored only for safe relative paths (not `/login`, `/sign-up`, `/api`, or external URLs). Sign-out uses `useClerk().signOut({ redirectUrl: "/login" })` and clears client state.

### 4.2 Dashboard (`/dashboard`)

**Header:** logo and product name left; “New workflow” primary split button (main action **New with AI**, menu item **Start blank**); avatar menu right (name, email, Sign out). On narrow screens the split button becomes one “New” button with a menu.

**Body**

- Page title “Workspaces” and count.
- If a previous workspace exists, optional secondary button “Start blank”.
- **Workspace grid:** cards in a responsive 1/2/3-column grid (min card width 300 px). Each card shows:
  - Title (one line, truncated, tooltip full title)
  - Mode badge: `Read mode` (neutral/blue outline) or `Edit mode` (amber outline)
  - Source badge: `AI` or `Blank`
  - Footer: “{n} nodes · Updated {relative time}”
  - Kebab menu: Rename (inline dialog), Archive (P1, confirm dialog)
  - Whole card is a link to the workspace.
- **Empty state:** centered card with a mini node illustration, heading “No workflows yet”, copy “Describe a process and let the assistant draw the first draft, or start from a blank canvas.”, buttons **New with AI** and **Start blank**.
- **Loading:** six skeleton cards. **Error:** inline error panel with Retry.

**Create with AI behavior:** creates the workspace via `POST /api/v1/workspaces { creationSource: "ai" }` and navigates to `/workspaces/:id`. No prompt modal on the dashboard; the workspace’s empty AI state is the prompt entry point.

### 4.3 Workspace shell (`/workspaces/[workspaceId]`)

**Desktop layout (≥ 1280 px)**

```
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ←  [Title]  [Read mode ▾]   Saved ✓          [▶ Preview] [Auto-arrange] [Edit]  ⋯ │
├───────────────┬──────────────────────────────────────────────┬─────────────────────┤
│ Nodes Library │                                              │ [Assistant] [Details]│
│               │                                              │                     │
│ ▸ Trigger     │              Flow canvas                     │  Chat messages /    │
│ ▸ Action      │        (React Flow, pan + zoom)              │  Proposal cards     │
│ ▸ Notification│                                              │                     │
│ ... 12 types  │                                              │  ───────────────    │
│               │                                              │  [ Ask the assistant]│
│ ── Templates  │                                              │  [        Send ↑   ] │
│ ── Help       │                                              │                     │
└───────────────┴──────────────────────────────────────────────┴─────────────────────┘
```

- **Top bar (56 px, white, bottom border)**
  - Left: back to dashboard, editable workspace title (click to edit; Enter saves, Esc cancels), mode badge/toggle.
  - Center-left: save status text with icon — “Saved”, “Saving…”, “Unsaved changes”, “Save failed — Retry”, “Conflict — Reload”.
  - Right: **Preview** (play icon; disabled with tooltip when flow has blocking errors), **Auto-arrange** in Edit Mode, primary mode action (**Edit** in Read Mode; **Done editing** in Edit Mode), overflow menu (Rename, Archive).
- **Left sidebar — Nodes Library (248 px, white, right border)**
  - Visible in Edit Mode. Header “Nodes Library” with collapse control. Scrollable list of 12 items; each is a draggable card with icon tile, name, one-line description, and a drag grip on hover.
  - Bottom links: “Templates” (disabled with “Coming soon” tooltip in MVP), “Help & Support” (opens a short help sheet with shortcuts and a link to docs).
  - In Read Mode the sidebar is hidden and the canvas expands; a slim read-only notice appears under the top bar: “Read mode — switch to Edit to change the canvas.” with an inline **Edit** link.
- **Center — Canvas**
  - React Flow viewport with dotted background, zoom/fit controls bottom-left, minimap bottom-right (hidden under 1024 px).
  - Empty AI workspace: centered empty-state card over the canvas: “Describe your workflow” + three clickable prompt starters:
    - “Customer support triage with urgent and normal queues”
    - “Employee onboarding with manager and IT approvals”
    - “Refund request review with an automatic approval limit”
    Clicking a starter fills the chat composer (does not auto-send).
  - Blank manual workspace already contains the starter Trigger node centered; helper hint “Drag a node from the library or select one to edit.”
  - Selection: single click selects; click canvas or Esc clears. Selected node shows primary ring (Read Mode: ring only; Edit Mode: ring plus active handles).
- **Right panel — tabs (360 px, white, left border)**
  - Tabs: **Assistant** and **Details**. Default tab on opening an AI-created workspace: Assistant. On opening a manual workspace: Details with workspace-level guidance if nothing is selected. Selecting a node while in Assistant switches to Details only when the user explicitly clicks a node in Edit Mode; in Read Mode selecting a node shows a small floating “View details” button instead of yanking the panel.
  - The panel can be collapsed on desktop to give the canvas full width; a floating button reopens it. Collapsed state is remembered locally.
  - **Details tab (inspector):** see §5. With no node selected, show workspace overview: title, source, mode explanation, node/edge counts, and a “Preview flow” button.
  - **Assistant tab:** see §6.

**Tablet (768–1279 px):** left library collapses to a 64 px icon rail (expandable overlay); right panel becomes a 340 px drawer over the canvas when open. Canvas always fills remaining width.

**Mobile (< 768 px):** top bar keeps back, title, mode badge, Preview, and mode action in a compact row; overflow holds Auto-arrange. Library opens as a bottom sheet (Edit Mode) with tap-to-add. Assistant and Details open as full-height bottom sheets (drag handle, close button). The canvas is read/pan/zoom friendly; drag-and-drop editing is supported but tap-to-add is the primary mobile editing path. Minimum supported width 360 px.

**Not found / no access:** full-page state “Workflow not found” with “Back to dashboard”. Do not reveal whether the workspace exists.

### 4.4 Empty and edge states

| Situation | UI |
|---|---|
| AI workspace, no diagram yet | Canvas empty-state card with prompt starters; chat composer focused; send button disabled until text is non-empty |
| AI generation in progress, no diagram yet | Canvas shows a subtle “Building your first draft…” skeleton nodes placeholder; chat shows streaming message and “Designing flow…” tool chip |
| AI generation fails before first diagram | Diagram stays empty; assistant message explains failure with Retry; composer stays available |
| No reachable diagram for Preview | Preview button disabled with tooltip; clicking it opens a validation list in a popover/panel with jump-to-node |
| First save fails | Top bar “Save failed — Retry”; persistent changes remain on canvas; no data loss until tab closes (optional `beforeunload` warning while dirty) |
| Revision conflict | Modal: “This workflow changed in another tab or window. Reload to get the latest version before editing.” Actions: Reload (primary). Editor becomes read-only until reload. |
| Stream interrupted | Assistant message shows partial content (if any) plus error row: “Response was interrupted.” Actions per state: Retry (P1) / Dismiss |
| Pending proposal exists on reload | Card restored in chat with status from server; canvas unchanged |
| Stale proposal on Apply | Card updates to “This proposal is out of date because the diagram changed. Ask the assistant to revise it.” Primary action becomes “Ask for revision” (prefills composer: “Revise your last proposal against the current diagram.”) or Dismiss |

## 5. Inspector (Details tab)

Sections are collapsible; the first two open by default. All inputs are disabled in Read Mode and rendered as plain text rows instead of disabled form controls.

1. **Identity header** — node icon, editable title preview, node type label, kebab menu (Duplicate P1, Delete in Edit Mode).
2. **General information**
   - Title (required, 1–80 chars)
   - Subtitle (optional, ≤ 60 chars; defaults to a friendly type label such as “Conditional” or “Fixed Delay”)
   - Description (optional, ≤ 300 chars, multiline)
3. **Type settings** — fields from the node table in §5.1. Only meaningful fields for the selected type are shown. All are descriptive labels for the diagram; no external data connections.
4. **Branches** (Conditional, Decision, Parallel only)
   - Editable list of branch labels (each 1–32 chars). Conditional/Parallel: 2–4 branches, keys `branch_1…`; Decision: fixed keys `true`/`false`, default labels “Yes”/“No”, reorder not allowed.
   - “Add branch” available up to 4 for Conditional/Parallel. Removing a branch with a connected edge requires confirmation and removes that edge (undoable).
   - Help text: “Each branch can lead to one next step. Use a Merge node when branches rejoin.”
5. **Read Mode note:** a small lock row: “Read-only. Switch to Edit to change node settings.”

### 5.1 Node library

| Type | Library description | Default title / subtitle | Outputs | Inspector fields (beyond general) | Playback role |
|---|---|---|---|---|---|
| `trigger` | Initiate workflows | Start Workflow / Trigger | 1 (`out`) | Trigger type: Manual, Webhook, Schedule (label only) | Flow start; exactly one required for preview |
| `action` | Perform tasks | New action / Action | 1 | System (optional), Operation (optional) | Normal step |
| `notification` | Send alerts or notifications | Notify someone / Notification | 1 | Channel: Email, In-app, Slack, Webhook (label only) | Normal step |
| `conditional` | Branch the workflow | Check condition / Conditional | 2–4 labeled | Branch labels; optional expression text (≤ 200 chars) | All branch edges animate concurrently |
| `delay` | Pause the workflow | Wait and proceed / Fixed Delay | 1 | Duration value (1–999) + unit (minutes, hours, days) | Normal step; no real waiting |
| `user_task` | Assign tasks to users | Assign a task / User Task | 1 | Assignee role (optional) | Normal step |
| `loop` | Repeat a set of actions | Repeat steps / Loop | 1 | Max iterations (optional, 2–99); help: “Loop body editing is not available yet.” | Plays once; no graph cycle |
| `sub_process` | Embed another workflow within | Run sub-process / Sub-process | 1 | Reference label (≤ 80 chars, optional); no nested editor | Plays once as an atomic step |
| `parallel` | Run simultaneous branches | Run in parallel / Parallel | 2–4 labeled | Branch labels | All branch edges animate concurrently |
| `decision` | Route the workflow | Recurring Customer? / Decision | 2 (`true`, `false`) | True label, False label (defaults Yes / No); optional expression | Both branches animate concurrently; true edge gets green check badge, false edge red × badge |
| `merge` | Combine multiple branches | Merge branches / Merge | 1 | None | Waits for all incoming pulses; then continues |
| `exception` | Handle errors or exceptions | Handle exception / Exception | 1 | Handling note: “Stop flow” or “Continue flow” (label only) | Normal step |

Every flow ends at its terminal nodes (nodes with no outgoing edges); there is no separate End node in MVP. The AI and validation tell users to end at an Action, Notification, User Task, Exception, or other leaf node.

## 6. Assistant panel

### 6.1 Layout

- Header: sparkle icon + “Assistant”, subtitle “Describe a process or ask about this flow.”
- Scrollable message list, newest at bottom, auto-scroll while pinned to bottom; a “Jump to latest” button appears when the user scrolls up during streaming.
- Composer pinned at the bottom: multiline textarea (max height 140 px, grows with content), character counter shown after 3,500, Send button (arrow) or Stop button while streaming. Enter sends; Shift+Enter inserts newline. Disabled while another generation runs, with helper text “Assistant is responding…”.
- Limit reached: composer disabled with “Daily assistant limit reached. Try again tomorrow.” (server returns reset time).
- Starter chips above the composer when the conversation has no assistant message yet.

### 6.2 Message rendering

- **User messages:** right-aligned soft-blue bubble, plain text, preserves line breaks.
- **Assistant messages:** left-aligned on white, small assistant mark, rendered as safe Markdown (bold, lists, inline code, paragraphs only; no raw HTML). Links are not auto-embedded from AI text; if present, render as plain text in MVP.
- **Required response shape** (from the system prompt):
  - One-sentence outcome: “Updated the flow to route VIP requests to a dedicated queue.”
  - 2–4 bullets under no heading or a bold “Flow summary” label, describing the end-to-end path.
  - Optional one short note (assumption or question), ≤ 2 sentences.
- **Tool activity chip:** while `proposeFlow` is running, show a small animated chip “Designing flow…”. After completion it collapses into the proposal card.
- **Error row:** neutral error surface with icon, short message, and an action (Retry if available, or Dismiss).

### 6.3 Proposal card

Appears in the assistant message that contains the applied/pending proposal.

```
┌──────────────────────────────────────────────┐
│ Diagram update                    [Pending] │
│ Add VIP routing and customer confirmation    │
│ +2 nodes  -0  ~3 changed  +3 edges           │
│ Preview the change on the canvas?            │
│ [ Apply to canvas ]        Dismiss           │
└──────────────────────────────────────────────┘
```

- **First diagram (auto-applied):** card shows `Applied` badge and text “First draft applied to the canvas.” No buttons. Applying happened before the explanation streamed.
- **Pending:** `Pending` amber badge; **Apply to canvas** primary; **Dismiss** quiet button. Buttons disable while the request is in flight. On success, card flips to `Applied` and shows “Applied as revision {n}.” The canvas updates immediately; if the user is viewing another part of the canvas, keep the viewport but briefly show a toast “Diagram updated · v{n}”.
- **Apply in Read Mode:** allowed. Helper text under buttons: “Applying updates the diagram but stays in Read Mode.”
- **Dismissed:** card collapses to one line “Proposal dismissed.” with a muted badge; no undo in MVP.
- **Superseded:** old card collapses to “Replaced by a newer proposal.”
- **Stale:** as described in §4.4.
- **Diff counts:** computed server-side by `packages/flow-core`: nodes added/removed/changed (title, type, config, outputs), edges added/removed. No visual diff overlay in MVP.

## 7. Preview controls and playback states

- **Control bar:** floating pill bottom-center above the canvas, visible when the flow is previewable or currently playing:
  - Idle: `▶ Preview` (icon + label).
  - Playing: progress label “Previewing flow…” + **Stop** button. No pause in MVP.
  - Complete: **Replay** button + text “Flow complete” for 2.5 s, then returns to `▶ Preview`.
- **Canvas states during playback:**
  - Idle: base styles; selection hidden or dimmed. Playback clears selection visually but does not change data.
  - Edge pulse: a 2–3 px primary-colored glowing segment travels along the edge path; the base edge stays visible; branch label pills remain readable.
  - Node active: primary border, soft ring, and icon tile pulse (scale 1 → 1.06 → 1) for the node’s active window.
  - Node visited: subtle primary-tinted border remains until the run ends, so the complete path is visible at the end.
  - At completion: all reachable nodes and edges remain in the visited state for 2.5 s or until the user interacts with the canvas, then reset to idle.
- **Interactions during playback:** pan and zoom remain enabled; node drag, connect, add, delete, and inspector edits are disabled regardless of mode until playback stops or completes. Selecting a node stops playback and restores idle.
- **Reduced motion:** no traveling pulse, scaling, or glow animation. Instead each reachable node and edge receives a static highlighted state in topological order using a short cross-fade (≤ 150 ms) or instant step; a visually hidden `aria-live` region announces “Step {i} of {n}: {node title}”. The control bar still shows Replay.
- **Invalid flow:** pressing Preview when blocking errors exist opens a popover above the button listing up to five errors; each row with a node reference focuses that node and switches to Details if needed.

## 8. Mode behavior summary

| Capability | Read Mode | Edit Mode |
|---|---|---|
| Pan, zoom, fit view | Yes | Yes |
| Select node / open details | View only | View + edit |
| Preview playback | Yes (if valid) | Yes (if valid) |
| Chat with assistant | Yes | Yes |
| Apply / dismiss AI proposal | Yes | Yes |
| Add nodes from library | No (library hidden) | Yes |
| Drag node / reconnect | No | Yes |
| Edit inspector fields | No | Yes |
| Delete nodes / edges | No | Yes |
| Undo / redo | No | Yes |
| Auto-arrange | No | Yes |
| Autosave diagram | N/A (no direct changes) | Yes |
| Rename workspace | Yes | Yes |
| Switch mode | Yes → Edit | Yes → Read (flush + snapshot) |

**Mode transition rules**

- Read → Edit: `PUT /workspaces/:id/mode { mode: "edit" }`. On failure, stay in Read Mode and show toast. First-time switch may show a one-time inline hint in the library: “Direct editing is on. Changes save automatically.”
- Edit → Read: flush the autosave queue. If the flush fails, remain in Edit Mode and show the save error. On success, call the mode endpoint; the server writes a `manual_edit` snapshot when the current revision is newer than the latest version. Then lock the canvas and hide the library with a short 150 ms panel transition.
- If a proposal is applied while in Edit Mode and there are unsaved local changes, **Apply first flushes the pending save**; if the flush produces a revision conflict or failure, Apply stops and reports it. The proposal’s `baseRevision` is checked against the flushed revision.

## 9. Interaction details and keyboard shortcuts

| Action | Shortcut / gesture |
|---|---|
| Send chat message | Enter (Shift+Enter newline) |
| Stop generation | Stop button in the composer; Esc stops only when focus is inside the composer and no menu is open |
| Delete selection (Edit Mode) | Delete / Backspace |
| Undo / redo (Edit Mode) | Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z |
| Save now (Edit Mode) | Cmd/Ctrl+S (flushes autosave; prevents browser save dialog) |
| Deselect / close overlay | Esc |
| Pan | Drag empty canvas or Space + drag |
| Zoom | Wheel / trackpad pinch; controls buttons |
| Fit view | Control button; `F` when canvas focused |
| Add node without drag | Click library item (adds at viewport center) or focus item + Enter |
| Switch panel tabs | Standard tab keyboard behavior |

Drag-and-drop from the library uses a custom MIME payload with the node type; dropping outside the canvas is ignored. Dropped nodes land centered on the pointer and become selected.

## 10. Copy guidelines

- Buttons are verbs: “Apply to canvas”, “Done editing”, “Start blank”, “New with AI”, “Replay”.
- Avoid “Generate” for AI revisions; use “Proposal” and “Apply” so the user understands nothing changed yet.
- Errors say what happened and what to do next, without blame or stack traces.
- Distinguish “Read mode” (viewing/locked) from “Preview” (animation). Never call playback “Run” or “Execute”.
- AI explanations describe the diagram, never claim real actions happened (“sends an email” → “includes an Email notification step”).

## 11. Accessibility requirements

- **Target:** WCAG 2.1 AA for all core flows.
- **Contrast:** body text ≥ 4.5:1; large text and icons ≥ 3:1; mode and branch states never conveyed by color alone (text labels plus icons: check/×, Read/Edit badges).
- **Keyboard:** Clerk sign-in/sign-up form controls, dashboard cards, tabs, inspector fields, composer, proposal actions, playback controls, and mode toggle are reachable in DOM order with visible focus rings. Library items add via Enter/Space. React Flow nodes are focusable; Enter selects and opens Details.
- **Focus management:** opening mobile sheets or the conflict modal moves focus inside and traps it; closing returns focus to the trigger. Switching tabs keeps focus on the active tab.
- **Live regions:** streaming assistant status (“Assistant is responding”), save status, playback step announcements, and proposal results use `aria-live="polite"`; errors use `role="alert"`.
- **Motion:** all non-essential animation respects `prefers-reduced-motion`; playback has a non-motion mode (§7). No flashing above 3 Hz.
- **Forms:** labels are real `<label>` elements, errors linked via `aria-describedby`, disabled states use `aria-disabled` where helpful, character counters are associated with inputs.
- **Touch targets:** minimum 40 × 40 px on mobile; node handles at least 14 px visual with 24 px hit area in Edit Mode.
- **Zoom:** layout remains usable at 200% browser zoom on desktop; no content clipped behind fixed panels.

## 12. Component ownership (shadcn/ui + Ant Design + Tailwind)

Two component systems can drift. We assign ownership explicitly:

| Surface | Owner | Components |
|---|---|---|
| App shell, buttons, badges, menus, dialogs, sheets, tabs, tooltips, skeletons, toasts, scroll areas | **shadcn/ui + Tailwind** | Button, Dialog, AlertDialog, Sheet, Tabs, DropdownMenu, Tooltip, Badge, Skeleton, Sonner, ScrollArea, Avatar |
| Inspector form controls | **Ant Design** | `Select`, `InputNumber`, `AutoComplete`, `Switch`, `Form` validation and labels; wrapped in `packages/ui` with a `ConfigProvider` theme mapped to our CSS variables |
| Canvas and node cards | **React Flow + custom Tailwind components** | Custom nodes/edges, handles, labels, playback overlay |
| Chat | **shadcn/ui + AI SDK primitives** | Message list, composer (Textarea + Button), proposal card |

Rules: never render two versions of the same primitive on one surface; Ant Design styles are loaded only in the workspace route via the `@ant-design/nextjs-registry` style registry to avoid FOUC and keep the dashboard bundle small; both systems consume the same token values (font, primary color, radius). `tailwindcss-animate` or CSS transitions handle micro-interactions; no additional animation library is required for MVP.

## 13. UX acceptance checklist

- [ ] A new user can sign in, create an AI workspace, send a prompt, and see a diagram + brief explanation in under two minutes.
- [ ] Read Mode visibly and functionally locks every direct manipulation path on desktop and mobile.
- [ ] Switching Edit → Read never loses or silently drops unsaved work.
- [ ] A pending proposal is recognizable as not-yet-applied on the card and does not alter the canvas.
- [ ] Preview shows every branch, waits at joins, ends at terminal nodes, and Replay is clean.
- [ ] Reduced-motion mode communicates the same flow without traveling motion.
- [ ] Long titles, 30 nodes, 3,000-character messages, and narrow 360 px screens do not break layout.
- [ ] Every core action is usable by keyboard, and focus is visible at all times.
