# 07 — Flow Editor & Playback

## 1. Scope

This document defines:

- The canonical flow document shared by the editor, AI pipeline, and database.
- Validation rules for drafts vs previewable flows.
- Deterministic top-down layout.
- The React Flow editor architecture: nodes, edges, connections, inspector, undo/redo, autosave, and mode enforcement.
- The animated playback model and implementation approach.

It does not define workflow execution. Every node is a visual planning object; configuration fields are labels on the diagram.

## 2. Canonical flow document (`FlowDocumentV1`)

Defined once in `packages/flow-core/src/schema.ts` using Zod; inferred types are exported. Version 1 is the only supported schema for MVP.

```ts
export const FLOW_SCHEMA_VERSION = 1 as const;
export const MAX_NODES = 30;
export const MAX_EDGES = 60;

export type FlowNodeType =
  | "trigger" | "action" | "notification" | "conditional" | "delay"
  | "user_task" | "loop" | "sub_process" | "parallel" | "decision"
  | "merge" | "exception";

export interface FlowOutputSpec {
  key: string;      // /^[a-zA-Z0-9_-]{1,24}$/, unique within node
  label: string;    // 1..32 chars
}

export type FlowConfigValue = string | number | boolean | null;

export interface FlowNodeData {
  title: string;                      // 1..80
  subtitle?: string;                  // 0..60
  description?: string;               // 0..300
  outputs?: FlowOutputSpec[];         // only conditional, decision, parallel
  config?: Record<string, FlowConfigValue>;
}

export interface FlowNode {
  id: string;                         // /^[a-zA-Z0-9_-]{1,64}$/, unique
  type: FlowNodeType;
  position: { x: number; y: number }; // finite, |x|,|y| <= 100_000
  data: FlowNodeData;
}

export interface FlowEdge {
  id: string;                         // /^[a-zA-Z0-9_-]{1,80}$/ or e_<uuid>, unique
  source: string;
  target: string;
  sourceHandle?: string;              // output key; omitted for single-output sources
}

export interface FlowDocument {
  schemaVersion: typeof FLOW_SCHEMA_VERSION;
  nodes: FlowNode[];
  edges: FlowEdge[];
}
```

**Design notes**

- `node.type` is the canonical type; React Flow’s `node.type` uses the same string so custom node registration maps one-to-one.
- There is no `end` node type. Terminal nodes are nodes with outdegree 0. All 12 types have at least one output except when the user leaves them unconnected in a draft.
- `sourceHandle` is the machine-readable branch key (`"true"`, `"false"`, `"urgent"`, `"branch_1"`). The visible label comes from the source node’s `outputs[]`, so edge labels cannot drift from branch labels.
- React Flow’s `targetHandle` is always the implicit `"in"` on the target node and is not stored canonically. Conversion helpers add/remove it.
- Positions are only for layout/rendering. AI tool input does not accept positions; AI proposals receive positions from `layoutFlow`.

### 2.1 Node output rules

| Node type | Outputs in canonical document | Output keys |
|---|---|---|
| `trigger`, `action`, `notification`, `delay`, `user_task`, `loop`, `sub_process`, `merge`, `exception` | `outputs` omitted; one implicit output `"out"` | — |
| `conditional`, `parallel` | Required; 2–4 items; unique keys and labels | Model-defined (`[a-zA-Z0-9_-]{1,24}`); normalizer defaults to `branch_1…` |
| `decision` | Required; exactly 2 items | Keys exactly `true` and `false`, in that order; labels default “Yes” / “No” |

Wire format for an implicit single output: `sourceHandle` is omitted. Internally, helpers use the constant `SINGLE_OUTPUT_KEY = "out"` when normalizing for validation, playback, and React Flow handles (`sourceHandle ?? "out"`). A React Flow connection that reports `sourceHandle: "out"` is converted to an edge with `sourceHandle` omitted.

### 2.2 Type-specific `config`

`config` is optional and validated against an allowlist per node type. Unknown keys are validation errors. Values are flat scalars (no nested objects/arrays). Everything here is descriptive metadata; nothing executes.

| Type | Allowed keys | Value rules | Default |
|---|---|---|---|
| `trigger` | `triggerType` | `"manual" \| "webhook" \| "schedule"` | `"manual"` |
| `action` | `system`, `operation` | string ≤ 80 each | — |
| `notification` | `channel` | `"email" \| "in_app" \| "slack" \| "webhook"` | `"email"` |
| `conditional` | `expression` | string ≤ 200 | — |
| `delay` | `durationValue`, `durationUnit` | integer 1–999; `"minutes" \| "hours" \| "days"` | `1`, `"hours"` |
| `user_task` | `assigneeRole` | string ≤ 80 | — |
| `loop` | `maxIterations` | integer 2–99 | `3` |
| `sub_process` | `ref` | string ≤ 80 | — |
| `parallel` | — | — | — |
| `decision` | `expression` | string ≤ 200 | — |
| `merge` | — | — | — |
| `exception` | `handling` | `"stop" \| "continue"` | `"stop"` |

Default `subtitle` when omitted: Trigger, Action, Notification, Conditional, Fixed Delay, User Task, Loop, Sub-process, Parallel, Decision, Merge, Exception.

### 2.3 Example canonical document

```json
{
  "schemaVersion": 1,
  "nodes": [
    {
      "id": "n_start",
      "type": "trigger",
      "position": { "x": 322, "y": 40 },
      "data": { "title": "Start Workflow", "subtitle": "Trigger", "config": { "triggerType": "manual" } }
    },
    {
      "id": "n_check",
      "type": "conditional",
      "position": { "x": 322, "y": 240 },
      "data": {
        "title": "Check Client Source",
        "subtitle": "Conditional",
        "outputs": [
          { "key": "partner", "label": "Partner website" },
          { "key": "ours", "label": "Our website" }
        ]
      }
    },
    {
      "id": "n_confirm",
      "type": "action",
      "position": { "x": 80, "y": 440 },
      "data": { "title": "Confirm Request", "subtitle": "Action" }
    },
    {
      "id": "n_notify",
      "type": "action",
      "position": { "x": 564, "y": 440 },
      "data": { "title": "Notify Platform", "subtitle": "Action" }
    }
  ],
  "edges": [
    { "id": "e_1", "source": "n_start", "target": "n_check" },
    { "id": "e_2", "source": "n_check", "sourceHandle": "partner", "target": "n_confirm" },
    { "id": "e_3", "source": "n_check", "sourceHandle": "ours", "target": "n_notify" }
  ]
}
```

## 3. Validation

Two levels are exported from `flow-core`:

| Function | Used by | Purpose |
|---|---|---|
| `validateDraft(document)` | Manual save (`PUT /diagram`), editor on every commit | Structural integrity; incomplete flows allowed |
| `validateFlowStrict(document)` | Preview, AI strict validation, proposal apply defensive check | Adds graph semantics required for a complete, previewable flow |
| `canConnect(document, connection)` | React Flow `isValidConnection` and `onConnect` | Fast single-edge check without full validation |

Each returns `{ ok, errors, warnings }` with issues shaped as:

```ts
interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  path?: string;       // e.g. "nodes[3].data.outputs"
  nodeId?: string;
  edgeId?: string;
}
```

### 3.1 Structural rules (`validateDraft` errors)

- `schemaVersion === 1`.
- `nodes.length <= 30`, `edges.length <= 60`.
- Unique node IDs and unique edge IDs; IDs match allowed patterns.
- Node type is one of the 12 types; `data.title` 1–80 chars; subtitle ≤ 60; description ≤ 300; strings contain no disallowed control characters (allow `\n` in description; strip elsewhere).
- Positions finite and within ±100,000.
- `outputs`: present only on branching types; 2–4 items; unique keys and unique labels; key/label length rules; `decision` has exactly keys `true`, `false` in order.
- `config`: allowed keys for the type only; scalar types and ranges as in §2.2.
- Edges: source and target exist; no self-loop; duplicate semantic edge `(source, sourceHandle ?? "out", target)` is rejected; edge ID unique.
- `sourceHandle`: optional for single-output source, and if present must be `"out"`; required and valid output key for branching source. (The editor normalizes `"out"` away before saving.)
- Edges may not target a `trigger`.

### 3.2 Graph rules (`validateFlowStrict` errors)

- All structural rules pass.
- Exactly one `trigger` node.
- No cycles: the graph is a DAG. (Loops are modeled with a `loop` node, not back-edges.)
- Every node is reachable from the trigger. No orphan or disconnected subgraphs.
- At least one terminal node (outdegree 0); every node except the trigger has at least one incoming edge.
- Fan-out:
  - Every single-output node has at most one outgoing edge.
  - Every output key of a branching node has exactly one outgoing edge (no unused branch, no double-wired branch).
- Every branching node has its required outputs connected.

### 3.3 Warnings (non-blocking)

- More than 20 nodes: “Large flows can be hard to read. Consider splitting this into sub-processes.”
- A non-`merge` node with more than one incoming edge: “Multiple paths join here. Add a Merge node to make the join explicit.” (Playback still treats it as an AND-join.)
- Unspecified description on a branching node (informational only; not shown in MVP validation panel unless the flow has no other issues).
- Very similar duplicate sibling titles (informational, post-MVP).

### 3.4 Save vs preview behavior

- **Manual save:** `validateDraft` only. Drafts may have no trigger, disconnected nodes, unconnected branches, etc. Errors block the save (the editor uses the same validation before sending, so `422` indicates a bug or a stale client).
- **Preview:** requires `validateFlowStrict` to pass. If not, the Preview button opens the blocking-issue list; clicking an issue focuses the node/edge and opens Details.
- **AI proposal:** `normalizeProposal` must pass `validateFlowStrict` before any DB write. Warnings do not block an AI proposal.
- **Proposal apply (defensive):** re-run `validateFlowStrict`; failure returns `409 PROPOSAL_INVALID` and leaves the diagram untouched.

### 3.5 Connection validation (`canConnect`)

Editing a connection is allowed only when all are true:

1. Source node exists and has the claimed output (`sourceHandle` is a valid output key, or implicit `"out"`).
2. That output is not already used by an existing outgoing edge.
3. Target exists, is not the source, and is not a `trigger`.
4. No existing edge has the same `(source, outputKey, target)`.
5. Adding the edge does not create a cycle: there is no directed path from target back to source in the current graph.

The same helper backs the React Flow `isValidConnection` predicate and the `onConnect` handler; `onConnect` also shows a specific toast when rejected (for example “That branch already leads somewhere. Remove the existing connection first.”). Cycles are rejected in the editor; AI strict validation rejects them independently.

## 4. Auto-layout (`layoutFlow`)

- Engine: `@dagrejs/dagre`, rank direction `TB`, `ranker: "network-simplex"`, `nodesep: 56`, `ranksep: 96`, `marginx: 40`, `marginy: 40`.
- Node footprint: 236 × 68 px (uniform for all types). React Flow measured dimensions should match; no dynamic height nodes in MVP.
- **Deterministic input order:** traverse from the trigger depth-first, following each node’s `outputs[]` order (or the single output). Append any remaining nodes (drafts) in document order. Add edges in source traversal order, then output order. This keeps left-to-right branch order deterministic and semantically ordered (first output appears left).
- After Dagre computes top-left positions, translate the whole graph so the minimum x/y is `(40, 40)`; round to integers.
- Determinism guarantee: the same logical document (ignoring input positions) yields identical positions across runs and environments. Unit-tested with a fixture snapshot.
- When layout runs:
  - Server: inside `proposeFlow` normalization, before diff/persist.
  - Client: Auto-arrange button in Edit Mode (pushes undo, marks dirty, autosaves).
  - Never on every render, on load, or after a manual drag. A saved manual layout is preserved across reloads and mode switches.
- AI apply repositions the entire proposal according to the layout (including unchanged nodes). If preserving manually positioned nodes during AI updates becomes a pain point, that is a post-MVP refinement.

## 5. Editor architecture (React Flow)

### 5.1 Component tree

```
WorkspacePage
└─ WorkspaceShell (loads workspace, conversation, pending proposal)
   ├─ TopBar (title, mode toggle, save status, Preview, Auto-arrange, Edit/Done)
   ├─ NodeLibrary (edit mode only; desktop sidebar / mobile sheet)
   ├─ FlowCanvas
   │  ├─ ReactFlow
   │  │  ├─ nodeTypes: { trigger: FlowNode, action: FlowNode, … 12 entries }
   │  │  ├─ edgeTypes: { flow: FlowEdge }
   │  │  ├─ Background, Controls, MiniMap
   │  │  └─ PlaybackOverlay classes driven by store
   │  ├─ EmptyAiCanvas / EmptyHints
   │  ├─ PlaybackControls
   │  └─ ValidationPopover
   └─ RightPanel (tabs: Assistant | Details)
      ├─ AssistantPanel (useChat, message list, ProposalCard, Composer)
      └─ InspectorPanel (node details; Ant Design inputs; read-only in Read Mode)
```

Editor state lives in a Zustand store scoped to the workspace page (`useWorkspaceEditor`), not in global app state. React Flow remains a controlled component: `nodes` and `edges` come from the store, and change events go through store actions.

### 5.2 Store shape

```ts
interface WorkspaceEditorState {
  // server-derived
  workspace: WorkspaceSummary;
  mode: "read" | "edit";
  revision: number;
  nodes: FlowNode[];
  edges: FlowEdge[];

  // ui / editing
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  dirty: boolean;
  saveStatus: "saved" | "dirty" | "saving" | "error" | "conflict";
  saveError: string | null;
  undoStack: FlowSnapshot[];   // max 50
  redoStack: FlowSnapshot[];
  mutationInFlight: { id: string; baseRevision: number } | null;

  // playback
  playback: {
    status: "idle" | "playing" | "complete";
    runId: number;
    plan: PlaybackPlan | null;
    revealedNodeIds: string[]; // reduced-motion mode only
    revealedEdgeIds: string[];
  };
}
```

Actions are explicit: `loadWorkspace`, `setTitle`, `addNode`, `updateNodeData`, `addBranch`, `removeBranch`, `moveNodes` (commit on drag stop), `connect`, `deleteSelection`, `autoArrange`, `undo`, `redo`, `markDirty`, `flushSave`, `switchMode`, `applyProposal`, `startPlayback`, `stopPlayback`, `completePlayback`. UI components dispatch actions; they never mutate store arrays directly.

### 5.3 React Flow conversion and rendering

**Nodes**

- Store `FlowNode[]` is adapted to React Flow `Node<FlowNodeData, FlowNodeType>[]` with `id`, `type`, `position`, `data`, and `selected` derived from `selectedNodeId`. `data` contains only serializable diagram data (no callbacks).
- One custom component, `FlowNodeCard`, is registered under all 12 type keys. It renders:
  - A 36 × 36 px icon tile with type-specific icon/color from a static `NODE_VISUALS` map in `packages/ui` or `apps/web/components/flow/node-visuals.ts`.
  - Title (600 weight, 13–14 px, one line with ellipsis, full title on tooltip), subtitle (11–12 px muted, one line).
  - Optional description preview: not shown on the card in MVP to keep 68 px height; description appears in details and tooltips.
  - Target handle: `id="in"`, `type="target"`, `position={Position.Top}`, centered; hidden visually when `mode === "read" || isPlaying` (still present in DOM for edge anchoring). Handle hit area 24 px in Edit Mode.
  - Source handles:
    - Single-output: one handle `id="out"`, `type="source"`, `position={Position.Bottom}`, centered.
    - Branching: one handle per output at left-to-right positions `((index + 1) / (outputs.length + 1)) * 100%` along the bottom edge, `id={output.key}`. Handles are visible in Edit Mode and hidden (but mounted) otherwise.
  - Selected: primary ring; active/visited playback states come from store selectors and CSS classes. Node components are memoized with `React.memo`; they subscribe only to the minimal selected/playback slices they need.
- Node dragging is enabled by React Flow (`nodesDraggable`); the store updates position live through `onNodesChange` (filtered to position/dimensions/select changes) and pushes one undo snapshot on `onNodeDragStart` / marks dirty on `onNodeDragStop`. Debounced autosave runs after drag stop, not on every pointer move.

**Edges**

- Custom edge `FlowEdge` registered as `edgeTypes.flow`. Computes path with `getSmoothStepPath({ borderRadius: 18, offset: 28 })` (rounded orthogonal feel like the reference), renders `<BaseEdge>` for the base line, an optional pulse overlay `<path>`, and labels via `<EdgeLabelRenderer>`.
- Edge display data is derived when nodes/edges change (helper `toReactFlowEdges(nodes, edges)`):
  - `label`: source output label for branching edges; undefined for single-output edges.
  - `tone`: `"true"` or `"false"` for `decision` branches (green check badge / red × badge near the target end, in addition to the label pill).
  - `labelX`, `labelY` come from the path helper; the label pill is positioned at the label point with a white background, 1 px border, 11 px muted text, non-interactive (`pointer-events: none`).
- Visual styles: base stroke `#5B6472` at 1.6 px; selected edge primary 2.4 px with soft halo; branch pills stay readable during playback. Edges are selectable in Edit Mode (Delete removes selected edge); selecting an edge does not open Details (edge delete via keyboard or inspector? keep simple: Delete/Backspace).
- Edges always connect to target handle `"in"`; conversion adds `targetHandle: "in"` to React Flow edge objects.

**Canvas**

- `<ReactFlow>` props (abridged):
  - `nodes`, `edges`, `nodeTypes`, `edgeTypes`, `onNodesChange`, `onEdgesChange`, `onConnect`, `isValidConnection`, `onNodeDragStart`, `onNodeDragStop`, `onNodesDelete`, `onEdgesDelete`, `onSelectionChange`, `fitView`, `fitViewOptions={{ padding: 0.22, maxZoom: 1.15 }}`, `minZoom={0.25}`, `maxZoom={1.75}`, `snapToGrid={false}`, `proOptions={{ hideAttribution: true }}` (requires React Flow Pro/attribution configuration; if not licensed, keep the default attribution and planned layout spacing), `colorMode="light"`.
  - Mode/playback props: `nodesDraggable={mode === "edit" && !isPlaying}`, `nodesConnectable={mode === "edit" && !isPlaying}`, `edgesReconnectable={mode === "edit" && !isPlaying}`, `elementsSelectable={!isPlaying}`, `deleteKeyCode={mode === "edit" && !isPlaying ? ["Backspace", "Delete"] : null}`, `panOnDrag`, `zoomOnScroll`, `selectionOnDrag={false}`.
  - `onMoveStart` / pointer down on nodes during `complete` resets visited styling to idle.
- Background: `<Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#DDE3EE" />`; `<Controls showInteractive={false} />` bottom-left; `<MiniMap pannable zoomable />` bottom-right (hidden < 1024 px), node colors by type.
- The wrapper handles `onDragOver`/`onDrop` for the node library and `onClick` on empty canvas to deselect.
- `fitView` is used on initial load only if the saved document has nodes and no viewport is stored (viewport persistence is post-MVP). After AI apply, keep the current viewport; if the applied graph’s bounds fall outside the viewport, show the “Fit view” hint/toast instead of jumping.

### 5.4 Adding nodes

- Library items set `dataTransfer.setData("application/x-wb-node", type)` and `effectAllowed = "copy"`.
- `onDrop` reads the type, validates it is one of the 12, calls `screenToFlowPosition({ x: event.clientX, y: event.clientY })` from `useReactFlow()`, subtracts half the node footprint (118, 34), and dispatches `addNode(type, position)`.
- `createDefaultNode(type)` in `flow-core` returns a fresh ID (`n_<random>` from `crypto.randomUUID()` sanitized to the allowed alphabet), default title/data/outputs/config from Doc 02 §5.1.
- Click/keyboard add: same action at the center of the visible viewport (`screenToFlowPosition` of the wrapper’s center), offset slightly (16 px per existing node) so repeated adds do not stack exactly.
- After adding: select the node, push undo, mark dirty; in Edit Mode the Details tab opens if it is not already active.
- Guard: ignore adds when `mode !== "edit"` or playback is active.

### 5.5 Connecting, deleting, and editing

- `onConnect(connection)`:
  1. Guard edit mode and not playing.
  2. Normalize `sourceHandle`: if the source is single-output, treat `null | "out"` as implicit output; if branching, require one of its output keys; ignore `targetHandle` or require `null | "in"`.
  3. Call `canConnect(document, normalized)`. On failure show a toast with the returned reason; no state change.
  4. On success add edge with generated ID, push undo, mark dirty, select nothing.
- User can reconnect an existing edge by dragging its endpoint in Edit Mode (React Flow `onReconnect`, with `reconnectEdge` semantics and the same `canConnect` check excluding the edge being moved). P1 if schedule is tight; the core connect flow is P0.
- Deleting nodes removes incident edges in one store action; one undo snapshot covers both. Deleting the trigger is allowed; validation surfaces the consequence.
- Inspector edits call `updateNodeData(nodeId, patch)` on change. Inputs are local-controlled to avoid cursor jumps; history snapshot is pushed on focus/first change and autosave is scheduled on every valid change (800 ms debounce). Invalid local input (empty title, over-limit text) is shown inline and is **not** written to the node until valid; this keeps the canonical document always structurally valid.
- Branch labels edit the source node’s `outputs[i].label`; connected edges re-derive their label automatically. Adding a branch appends a new output with a fresh key; removing a branch with an edge asks for confirmation and removes that edge with undo. Branch keys never change after creation (except default keys for new branches), so connections stay stable.

### 5.6 Undo / redo

- Snapshot = deep copy of `{ nodes, edges }` (small: ≤ 30 nodes / 60 edges). Stack capped at 50; redo cleared on any new commit.
- A snapshot is pushed before a committed mutation: add node, delete, connect, reconnect, branch add/remove, completed drag (one per drag, from the pre-drag snapshot), layout via Auto-arrange, inspector commit group.
- Undo/redo restores the snapshot, clears transient selection if the selected element no longer exists, marks dirty, schedules autosave, and does not push history.
- History is cleared on workspace load, proposal apply, conflict reload, and mode switch to Read (restored fresh when entering Edit; no cross-session history).
- React Flow selection/dimension changes are not history entries.

### 5.7 Auto-arrange

- Available only in Edit Mode and when not playing. Calls `layoutFlow({ ...document, nodes: nodes.map(n => ({ ...n, position: { x: 0, y: 0 } })) })`; replaces positions, keeps data and edges; pushes undo; marks dirty; saves immediately (does not wait for debounce). Then calls `fitView({ padding: 0.22, duration: 250 })`.

## 6. Mode enforcement

Three layers; the server is authoritative.

| Layer | Read Mode | Edit Mode |
|---|---|---|
| React Flow props | `nodesDraggable=false`, `nodesConnectable=false`, `edgesReconnectable=false`, `deleteKeyCode=null` | Enabled unless playing |
| Store actions | `addNode`, `connect`, `deleteSelection`, `updateNodeData`, `autoArrange`, `undo`, `redo` return early and optionally log a guarded-action warning | Allowed unless playing |
| API | `PUT /diagram` returns `409 EDIT_MODE_REQUIRED` | Allowed with `baseRevision` check |

Additional rules:

- UI hides/disables edit affordances in Read Mode: library absent, handles hidden, inspector text-only, undo/redo/auto-arrange hidden. Pan, zoom, fit, select, details view, chat, proposal apply/discard, Preview, and rename remain available.
- `applyProposal` is allowed in both modes. If there are unsaved changes, it first awaits `flushSave()`. If `flushSave` fails, Apply stops and shows the error. After flush, Apply sends the current revision; a revision newer than the proposal’s base returns `PROPOSAL_STALE`. On success, replace nodes/edges, reset history, selection, dirty, save status; stop any playback; keep the viewport; toast “Diagram updated · v{n}”.
- Switching modes:
  - Read → Edit: `PUT /mode {edit}`. On success set mode; no document change. On failure stay in Read and toast.
  - Edit → Read: await `flushSave()`. If it fails (network/5xx/conflict), stay in Edit and show the error. If it succeeds, call `PUT /mode {read}`; on success clear selection, stop playback, discard undo/redo, set mode. The server decides whether to write a `manual_edit` snapshot.
- Toggling mode does not rewrite the document or change `revision` (the save flush might).

## 7. Autosave

### 7.1 State machine

```
saved ──(local commit)──▶ dirty ──(800ms debounce / max 3s / flush)──▶ saving
  ▲                         ▲                                             │
  │                         │                                success      │
  └─────────────────────────┴─────────────────────────────────────────────┤
                                                                           │
saving ──(network/5xx, retries exhausted)──▶ error ──(Retry / next edit)──┘
saving ──(409 REVISION_CONFLICT)───────────▶ conflict (editing locked → Reload)
```

- On entering `dirty`, start an 800 ms debounce timer; a separate max-wait timer forces a save after 3 s of continuous changes. Only one request is in flight; edits made during a save queue one follow-up save after the response.
- Each save attempt gets a `clientMutationId` (UUID) when it becomes dirty-to-saving. Network/5xx retries (max 3, exponential 0.5 s / 1.5 s / 3 s) reuse the same ID, base revision, and document snapshot. If new edits arrive during retry backoff, they queue for after the current attempt resolves.
- On success (`200`): set `revision = response.revision`, `saveStatus = saved`, `dirty = false` only if no newer local edits arrived; otherwise the queued cycle continues with the new base revision.
- `409 REVISION_CONFLICT`: stop timers and retries, set `conflict`, lock editing (React Flow edit props off, guards on), show Reload modal. No automatic overwrite or merge. Reload re-fetches workspace + conversation.
- `409 EDIT_MODE_REQUIRED`: reload workspace state (it changed in another tab/tab or mode was toggled elsewhere); show toast “This workflow is now in Read Mode.”
- `401`: redirect to login. Other `4xx`: show `error` with server message; do not auto-retry. A client-side invariant failure is a bug; the raw document was already structurally valid, so do not send known-invalid data.
- `flushSave()`: cancels timers; if dirty or error, performs a save immediately (with retries disabled or one immediate attempt) and resolves on success / rejects on failure. Used by mode switch, Apply, and Cmd/Ctrl+S.
- `beforeunload`: if `dirty`, saving, or error, set `event.preventDefault()` and show the browser’s leave-site prompt. This is a best-effort guard, not a persistence guarantee.

### 7.2 What gets saved

- The canonical `FlowDocument` only. Mode, title, chat, and proposals have their own endpoints. Viewport, selection, open tab, and playback state are not persisted.
- New nodes from the library are valid drafts immediately (default data), so the document stays structurally valid at every commit. If an input is temporarily invalid, the canonical node keeps its last valid value (§5.5).

## 8. Animated playback

### 8.1 Semantics

Playback is a deterministic visualization of the current diagram:

- It starts at the single `trigger` node and visits every node reachable from it.
- It follows **all** outgoing edges. Conditional, Decision, and Parallel branches animate concurrently; playback never evaluates expressions or selects one branch.
- A node becomes active only when every reachable incoming edge has delivered its pulse (AND-join). This makes branches wait for the slowest path before continuing and gives `merge` nodes their natural meaning.
- Each reachable node and edge is visited exactly once per run. The graph is a DAG, so no visit counters are needed beyond a defensive cap.
- `loop` is a visual node and plays once. `sub_process` plays as one step. No real delays, notifications, or external actions occur.
- Terminal nodes (outdegree 0) are flow ends. Multiple terminal nodes are all animated.
- Playback does not modify the document, revision, dirty state, or save status.

The flow must pass `validateFlowStrict`; otherwise playback is unavailable and the Preview button opens the blocking-issue list.

### 8.2 Playback plan

`buildPlaybackPlan(document): PlaybackPlan` lives in `packages/flow-core/src/playback.ts` (pure, unit-tested).

```ts
export interface PlaybackRun {
  startMs: number;    // activation start
  endMs: number;      // activation end (node) or arrival (edge)
}

export interface PlaybackPlan {
  totalMs: number;                 // last arrival + TAIL_MS
  nodeRuns: Record<string, PlaybackRun>;
  edgeRuns: Record<string, PlaybackRun>;
  order: string[];                 // topological activation order (for a11y/reduced motion)
  reachableNodeIds: string[];
  reachableEdgeIds: string[];
}
```

**Constants (MVP):** `NODE_PULSE_MS = 240`, `EDGE_TRAVEL_MS = 780`, `TAIL_MS = 500`.

**Algorithm**

1. Run `validateFlowStrict`; on failure return an error result (the caller should not start playback).
2. Build `incoming[target] = Edge[]` and `outgoing[source] = Edge[]`; compute Kahn topological order starting from the trigger, preserving `outputs[]` order for outgoing edges (queue insertion order).
3. `triggerStart = 0`. For each node in topological order:
   - `start = trigger ? 0 : max(edgeRuns[incomingEdge].endMs for all incoming edges)`.
   - `nodeRuns[node.id] = { startMs: start, endMs: start + NODE_PULSE_MS }`.
   - For each outgoing edge in output order: `edgeRuns[edge.id] = { startMs: start + NODE_PULSE_MS, endMs: start + NODE_PULSE_MS + EDGE_TRAVEL_MS }`.
4. `order` is the node start order (ties broken by topological order); `totalMs = max(all edge/node endMs) + TAIL_MS`.
5. Defensive: if the topological sort does not include all nodes (should be impossible after strict validation), return an error rather than animate partially.

All edges have the same travel duration in MVP, so levels are evenly paced and concurrent branches stay visually aligned. Duration scaling by edge length is post-MVP.

**Worked example** (trigger → conditional → two parallel actions → merge → notification):

| Element | Start (ms) | End (ms) |
|---|---|---|
| Trigger node | 0 | 240 |
| Edge trigger → conditional | 240 | 1020 |
| Conditional node | 1020 | 1260 |
| Edge urgent → on-call action | 1260 | 2040 |
| Edge standard → queue action | 1260 | 2040 |
| Both action nodes | 2040 | 2280 |
| Edges from both actions → merge | 2280 | 3060 |
| Merge node (waits for both arrivals) | 3060 | 3300 |
| Edge merge → notification | 3300 | 4080 |
| Notification node | 4080 | 4320 |
| Total including 500 ms tail | — | 4820 |

If one branch has an extra step, the merge start is the maximum incoming edge end, so the shorter branch’s visited state remains highlighted while it waits.

### 8.3 Playback state and controller

`usePlaybackController` in `apps/web/components/flow/playback/`:

- `startPlayback()`:
  1. If playing, stop first. Validate strictly; if invalid, return issues to open the validation popover.
  2. Build plan synchronously; call `fitView({ padding: 0.22, duration: 280 })` and clear selection (selection changes only visual focus).
  3. Increment `runId`, set `playback = { status: "playing", runId, plan, revealed…: [] }`.
  4. Schedule timers:
     - At each node’s `startMs` (and each edge’s `startMs` in reduced-motion mode), update screen-reader announcements and, in reduced-motion mode, add IDs to `revealedNodeIds`/`revealedEdgeIds`.
     - At `plan.totalMs`, call `completePlayback()`: status `complete`, all reachable IDs become visited; keep the state for 2.5 s or until a canvas interaction stops/resets it.
  5. Timers are stored in a ref and cleared on stop, unmount, replay, or apply/mode switch.
- `stopPlayback()`: clears timers, removes playback classes, sets status `idle`, plan null. Does not alter the document.
- Starting playback while playing is equivalent to Replay: stop (clear timers/classes), increment `runId`, restart.
- Interactions: while `status === "playing"`, mode props and store guards block direct edits; pointerdown/selection on the canvas stops playback and returns to idle. Proposal apply and mode switch call `stopPlayback()` first. Pan and zoom remain available.
- Completion styling: nodes/edges render visited classes while `status === "complete"`; a 2.5 s timer resets to `idle`; any node click/pointerdown cancels the reset and returns to idle with selection working.
- `aria-live="polite"` region: announce “Preview started. Step 1 of N: {title}.” at each node activation in `order` (using timers). On completion: “Preview complete. N steps visited.” Announcements continue in both motion and reduced-motion modes.

### 8.4 Visual implementation

**Root flag:** the canvas wrapper sets `data-playback={status}` and `data-playback-run={runId}`; CSS custom properties on node/edge elements carry timing:

```tsx
// Simplified edge overlay inside the custom edge component
{status === "playing" && edgeRun && (
  <path
    key={`${runId}:${id}`}
    d={edgePath}
    className="wb-edge__pulse"
    pathLength={100}
    style={{
      "--pulse-delay": `${edgeRun.startMs}ms`,
      "--pulse-duration": `${edgeRun.endMs - edgeRun.startMs}ms`,
    } as CSSProperties}
  />
)}
```

```css
.wb-edge__pulse {
  fill: none;
  stroke: var(--color-primary);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-dasharray: 14 100;
  opacity: 0;
  filter: drop-shadow(0 0 4px rgba(59, 111, 245, 0.55));
  animation: wb-edge-pulse var(--pulse-duration) linear var(--pulse-delay) both;
}

@keyframes wb-edge-pulse {
  0%   { stroke-dashoffset: 14; opacity: 0; }
  6%   { opacity: 1; }
  92%  { opacity: 1; }
  100% { stroke-dashoffset: 0; opacity: 0; }
}
```

The exact dash values are tuned visually in implementation; the key properties are: `pathLength` normalizes path length, the animation is delayed by the plan, `both` fill keeps the pulse hidden before its start and after it ends, and keying by `runId` guarantees a clean replay. The base edge remains visible the whole time.

**Nodes:** each node card wraps its animated visuals in an element keyed by `runId` with CSS variables `--node-delay: {startMs}ms` and `--node-duration: {NODE_PULSE_MS}ms`. When `status === "playing"` and a node run exists:

```css
.wb-node[data-playing="true"] .wb-node__anim {
  animation:
    wb-node-pulse var(--node-duration) ease-out var(--node-delay) both,
    wb-node-visited 1ms linear calc(var(--node-delay) + var(--node-duration)) forwards;
}

@keyframes wb-node-pulse {
  0%   { box-shadow: 0 0 0 0 rgba(59, 111, 245, 0); }
  45%  { box-shadow: 0 0 0 6px rgba(59, 111, 245, 0.20); }
  100% { box-shadow: 0 0 0 0 rgba(59, 111, 245, 0); }
}

@keyframes wb-node-visited {
  to { border-color: var(--color-primary); background: #f7f9ff; }
}
```

The icon tile gets a synchronized `scale(1 → 1.06 → 1)` keyframe. `data-playing` is only set on nodes present in `nodeRuns`, so unreachable nodes (never present in a valid flow) stay idle. Branch label pills remain on top and unchanged.

**Completion:** with `status === "complete"`, every reachable node/edge receives `.is-visited` (primary-tinted border/edge). Completion state is applied as a class, not by replaying the pulse animation.

**Reduced motion:** `usePrefersReducedMotion()` (media query `(prefers-reduced-motion: reduce)`). When true:

- Do not render `.wb-edge__pulse`, node pulse, or visited animations.
- At each node’s `startMs` and each edge’s `startMs`, add IDs to `revealedNodeIds`/`revealedEdgeIds`; revealed nodes/edges get a static highlighted style (primary border or edge stroke). Average reveal interval is ≥ 240 ms because node pulse durations separate levels; overlapping branch arrivals reveal together.
- `aria-live` announces each node step as in normal mode.
- No `fitView` animation (`duration: 0`); jump to fit.

**Performance:** no `requestAnimationFrame` React state loop. During normal playback, React re-renders only at start, at scheduled `aria-live`/reduced-motion updates (≤ node count), and at complete. Visual motion runs entirely in CSS/SVG. Memoized node/edge components keep replay/stop cheap at the 30-node/60-edge limit. `prefers-reduced-motion` changes are observed live.

### 8.5 Playback edge cases

| Case | Expected behavior |
|---|---|
| Single trigger only | Trigger pulses 0–240 ms; total 740 ms; complete. Valid? Strict validation requires a terminal node — a lone trigger is also terminal, so it is valid and previews as one step. |
| Missing / duplicate trigger | Strict validation blocks Preview; issue list opens. |
| Cycle | Blocked by strict validation (cycles cannot be created in the editor and AI rejects them). |
| Unused branch / two edges from one output | Blocked by strict validation. |
| Diamond with unequal branch lengths | Shorter branch finishes early and stays visited; join node waits for the longest incoming edge. |
| Multiple terminal nodes | All terminal nodes activate and remain visited at completion. |
| Node with multiple incoming (not a Merge node) | Allowed; behaves as an AND-join; warning suggests adding a Merge node. |
| Loop node | Pulses once like any node; no body or repetition animation. |
| Sub-process node | Pulses once; no nested playback. |
| User presses Stop mid-run | All playback classes/timers cleared immediately; idle controls restored; document untouched. |
| User selects a node mid-run | Playback stops, idle restored, selection applies normally (if Read Mode, details view only). |
| Replay after completion | `runId` increments; pulse animations restart from the trigger; visited classes reset for the new run. |
| Proposal applied during playback | Apply stops playback first; canvas updates. |
| Reduced motion | No traveling pulse; static stepwise highlights + live announcements. |
| Background tab | Timers throttle; animations may lag. Acceptable in MVP; completing on return or next interaction resets cleanly. No persistence of playback state. |

## 9. Implementation file map

| Path | Responsibility |
|---|---|
| `packages/flow-core/src/schema.ts` | Zod schemas, constants, types, node definitions/defaults (`createDefaultNode`, `NODE_DEFS`) |
| `packages/flow-core/src/validate.ts` | `validateDraft`, `validateFlowStrict`, `canConnect`, issue codes |
| `packages/flow-core/src/normalize.ts` | AI proposal normalization, config validation, defaults |
| `packages/flow-core/src/layout.ts` | Deterministic Dagre layout |
| `packages/flow-core/src/diff.ts` | Proposal diff by node ID and semantic edge identity |
| `packages/flow-core/src/playback.ts` | `buildPlaybackPlan` |
| `apps/web/components/flow/FlowCanvas.tsx` | React Flow wrapper, DnD, mode props |
| `apps/web/components/flow/FlowNodeCard.tsx` | Shared custom node and handles |
| `apps/web/components/flow/FlowEdge.tsx` | Custom edge, labels, pulse overlay |
| `apps/web/components/flow/playback/usePlaybackController.ts` | Plan execution, timers, announcements |
| `apps/web/components/flow/NodeLibrary.tsx` | Draggable list, click-to-add |
| `apps/web/lib/editor/useWorkspaceEditor.ts` | Zustand store, autosave, mode, undo/redo, apply |
| `apps/web/components/inspector/InspectorPanel.tsx` | Details form, Ant Design inputs, read-only rendering |

## 10. Acceptance checklist

- [ ] `flow-core` unit tests cover draft vs strict validation, `canConnect` cycle/fan-out rejections, normalization, deterministic layout, diff, and playback plans for linear, branching, diamond, unequal-branch, multiple-terminal, and invalid flows.
- [ ] A Node added by drag lands centered under the pointer; click-to-add works at viewport center and via keyboard.
- [ ] Invalid connections (cycle, duplicate, second edge from one output, edge into trigger, self-loop) are rejected in the UI and produce no save.
- [ ] Read Mode leaves pan, zoom, selection, details, chat, rename, preview, and proposal Apply working while every direct canvas mutation is blocked in UI and API.
- [ ] Edit → Read flushes save, creates at most one `manual_edit` snapshot when needed, and never drops unsaved work on failure.
- [ ] Autosave survives a lost success response using `clientMutationId`; a real conflict stops writing and shows Reload.
- [ ] Preview on a branching flow animates all branches concurrently, waits at joins, visits every node/edge once, supports Replay/Stop, and never changes the document or revision.
- [ ] Reduced-motion mode shows stepwise static highlights with live announcements and no traveling pulse.
- [ ] Playback and editing are mutually exclusive; starting playback stops selection/edit affordances; selecting or pressing Stop returns to idle cleanly.
- [ ] Canvas with 30 nodes / 60 edges drags smoothly and playback does not drive per-frame React renders.
