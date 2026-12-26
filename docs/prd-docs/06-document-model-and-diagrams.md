# 06 — Document Model & Diagrams

## 1. Purpose

`PrdDocumentV1` is the canonical, versioned contract for every PRD & Technical Docs output. It is owned by `@wb/prd-core` and consumed by the API validator, persistence layer, web renderer, print view, Markdown exporter, mock generator, and tests.

Design goals:

- Every promised pillar is **required and structured**; a document missing a pillar is invalid.
- Diagrams are typed data, not HTML or free-form Mermaid, so they render deterministically, export safely, and can be validated.
- Size and shape are bounded so generation fits one model response, rendering stays fast, and payloads remain small.
- The schema is explicit about version (`schemaVersion: 1`); any breaking change requires a version bump and a stored-document migration strategy.

Constants:

```ts
export const PRD_SCHEMA_VERSION = 1 as const;
export const PRD_MAX_DOCUMENT_BYTES = 65_536; // 64 KiB UTF-8 serialized JSON
export const REQUIRED_LIFECYCLE_STAGES = [
  "discovery", "planning", "design", "implementation",
  "testing", "release", "operations", "iteration",
] as const;
```

## 2. Top-level structure and section keys

```ts
interface PrdDocumentV1 {
  schemaVersion: 1;
  meta: {
    title: string;        // 1–80
    oneLiner: string;     // 20–240
    summary: string;      // 80–1200
  };
  overview: {
    problemStatement: string;  // 40–1200
    proposedSolution: string;  // 40–1200
    goals: string[];           // 2–6 items, 5–180 each
    nonGoals: string[];        // 1–5 items, 5–180 each
  };
  personas: Persona[];                // 1–4
  scope: {
    inScope: string[];                // 3–10 items, 5–180 each
    outOfScope: string[];             // 2–8 items, 5–180 each
  };
  userStories: UserStory[];           // 4–10
  functionalRequirements: FunctionalRequirement[];      // 4–12
  nonFunctionalRequirements: NonFunctionalRequirement[]; // 4–10
  successMetrics: SuccessMetric[];    // 3–6
  architecture: Architecture;
  sequenceDiagrams: SequenceDiagram[]; // 1–2
  flowDiagrams: PrdFlowDiagram[];      // 1–2
  implementationPlan: ImplementationPlan;
  technicalLifecycle: TechnicalLifecycle;
  risks: Risk[];                      // 2–6
}
```

Canonical section keys used for navigation, proposals, and diffs (in document order):

```ts
export const PRD_SECTION_KEYS = [
  "overview",
  "personas",
  "scope",
  "userStories",
  "functionalRequirements",
  "nonFunctionalRequirements",
  "successMetrics",
  "architecture",
  "sequenceDiagrams",
  "flowDiagrams",
  "implementationPlan",
  "technicalLifecycle",
  "risks",
] as const;
```

Human labels for UI (resolved in `@wb/prd-core`): Overview, Personas, Scope, User stories, Functional requirements, Non-functional requirements, Success metrics, Architecture & stack, Sequence diagrams, Flow diagrams, Build plan, Technical lifecycle, Risks.

**ID conventions**

- Every entity ID matches `/^[a-z][a-z0-9]*(?:-[a-z0-9]+){0,2}$/` (max 32 chars).
- Recommended stable prefixes: `persona-1`, `us-1`, `fr-1`, `nfr-1`, `seq-1`, `flow-1`, `impl-1`, `task-1-1`, `lc-1`, `risk-1`.
- IDs are globally unique across the document (all ID-bearing collections share one namespace) and are referenced exactly (`personaId`, `dependsOn`, participant IDs).
- All strings are plain text. No HTML, markdown syntax requirements, URLs, or executable content is interpreted; renderers escape all text.

## 3. Section schemas and limits

### 3.1 Personas

```ts
interface Persona {
  id: string;
  name: string;          // 2–60
  description: string;   // 20–320
  painPoints: string[];  // 1–4, 5–160 each
  goals: string[];       // 1–4, 5–160 each
}
```

### 3.2 User stories

```ts
type Priority = "must" | "should" | "could";

interface UserStory {
  id: string;
  personaId?: string;    // must reference an existing persona id
  title: string;         // 3–100
  story: string;         // 20–400, "As a ..., I want ..., so that ..."
  priority: Priority;
  acceptanceCriteria: string[]; // 2–5, 5–220 each
}
```

### 3.3 Functional requirements

```ts
interface FunctionalRequirement {
  id: string;
  title: string;         // 3–100
  description: string;   // 20–500
  priority: Priority;
  acceptanceCriteria: string[]; // 1–4, 5–220 each
}
```

### 3.4 Non-functional requirements

```ts
type NfrCategory =
  | "performance" | "security" | "scalability" | "reliability"
  | "usability" | "accessibility" | "observability" | "compliance" | "other";

interface NonFunctionalRequirement {
  id: string;
  category: NfrCategory;
  requirement: string;   // 10–300
  target: string;        // 3–160, measurable where possible
}
```

### 3.5 Success metrics

```ts
interface SuccessMetric {
  name: string;          // 3–80
  definition: string;    // 10–240
  target: string;        // 3–120, must contain at least one digit
  measurement: string;   // 10–240
}
```

### 3.6 Architecture

```ts
interface Architecture {
  overview: string;      // 60–1400
  techStack: Array<{
    layer: string;       // 2–40
    choice: string;      // 2–80
    reason: string;      // 10–200
  }>;                    // 3–10
  components: Array<{
    name: string;        // 2–60
    responsibility: string; // 15–300
    interactsWith: string[]; // 0–6, 2–60 each (component or external system names)
  }>;                    // 3–10; unique names
  dataModel: Array<{
    entity: string;      // 2–60
    description: string; // 15–300
    fields: Array<{
      name: string;      // 1–60
      type: string;      // 1–40
      notes?: string;    // ≤160
    }>;                  // 2–12; unique field names per entity
    relationships: string[]; // 0–5, 5–200 each
  }>;                    // 2–8; unique entity names
  apiEndpoints: Array<{
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;        // 1–120, starts with "/"
    purpose: string;     // 10–220
    auth: "required" | "public" | "optional";
  }>;                    // 3–15; unique (method, path)
  securityNotes: string[];    // 1–5, 10–260 each
  deploymentNotes: string[];  // 1–5, 10–260 each
}
```

### 3.7 Sequence diagrams

```ts
type ParticipantKind = "actor" | "client" | "service" | "database" | "external";

interface SequenceParticipant {
  id: string;
  name: string;          // 2–30
  kind: ParticipantKind;
}

type SequenceLeaf =
  | {
      kind: "message";
      from: string;      // participant id
      to: string;        // participant id (may equal from for self-message)
      label: string;     // 2–80
      style: "sync" | "async" | "return";
    }
  | {
      kind: "note";
      participant: string; // participant id
      text: string;        // 5–200
    };

type SequenceStep =
  | SequenceLeaf
  | {
      kind: "alt";
      label: string;     // 5–80, e.g. "Payment authorization"
      branches: Array<{
        condition: string; // 5–120
        steps: SequenceStep[];
      }>;                  // 2–3 branches, each 1–8 steps
    }
  | {
      kind: "opt";
      label: string;     // 5–120, guard condition
      steps: SequenceStep[]; // 1–8
    }
  | {
      kind: "loop";
      label: string;     // 5–120, loop condition
      steps: SequenceStep[]; // 1–8
    };

interface SequenceDiagram {
  id: string;
  title: string;         // 3–80
  description: string;   // 20–400
  participants: SequenceParticipant[]; // 2–7, unique ids
  steps: SequenceStep[]; // top-level array
}
```

Limits and semantic rules:

- 1–2 diagrams; each has unique id, title, description, and at least 2 participants with unique ids.
- `steps` must contain at least 2 leaf operations; total messages across the diagram 3–24; total leaf operations (messages + notes) 3–30; total block nodes ≤ 4; block nesting depth ≤ 2 (top-level blocks may contain nested blocks; nested blocks contain only leaves).
- Every `from`, `to`, and `participant` references an existing participant id; every participant appears in at least one message or note somewhere in the diagram.
- Every `alt` has 2–3 branches with distinct conditions; `opt` and `loop` conditions and block labels are non-empty within bounds.
- Step labels/notes are plain text; no newlines inside labels (validator normalizes whitespace and rejects embedded newlines or strips them during normalization).

Example fragment:

```json
{
  "id": "seq-1",
  "title": "Booking a barber appointment",
  "description": "Customer books a slot, pays a deposit, and receives confirmation.",
  "participants": [
    { "id": "customer", "name": "Customer", "kind": "actor" },
    { "id": "web", "name": "Web App", "kind": "client" },
    { "id": "api", "name": "Booking API", "kind": "service" },
    { "id": "db", "name": "PostgreSQL", "kind": "database" },
    { "id": "pay", "name": "Stripe", "kind": "external" }
  ],
  "steps": [
    { "kind": "message", "from": "customer", "to": "web", "label": "Choose barber, service, and time", "style": "sync" },
    { "kind": "message", "from": "web", "to": "api", "label": "POST /bookings (hold slot)", "style": "sync" },
    { "kind": "message", "from": "api", "to": "db", "label": "Insert held booking (15 min expiry)", "style": "sync" },
    { "kind": "message", "from": "api", "to": "pay", "label": "Create deposit PaymentIntent", "style": "sync" },
    { "kind": "alt", "label": "Deposit authorization", "branches": [
      { "condition": "card authorized", "steps": [
        { "kind": "message", "from": "pay", "to": "api", "label": "payment_intent.succeeded", "style": "async" },
        { "kind": "message", "from": "api", "to": "db", "label": "Confirm booking", "style": "sync" },
        { "kind": "message", "from": "api", "to": "web", "label": "201 booking confirmed", "style": "return" }
      ]},
      { "condition": "payment fails", "steps": [
        { "kind": "message", "from": "pay", "to": "api", "label": "payment_intent.payment_failed", "style": "async" },
        { "kind": "message", "from": "api", "to": "db", "label": "Release held slot", "style": "sync" },
        { "kind": "message", "from": "api", "to": "web", "label": "402 payment required", "style": "return" }
      ]}
    ]},
    { "kind": "note", "participant": "api", "text": "Send confirmation email after commit." }
  ]
}
```

**Layout contract** — `layoutSequenceDiagram(diagram)` in `@wb/prd-core` returns deterministic geometry (columns, rows, wrapped lines, block frames, width, height) using the constants and rules in Doc 02 §8.10. The web renderer is a pure SVG projection; it performs no independent layout math beyond applying the returned coordinates. This keeps app and print diagrams identical and unit-testable.

### 3.8 Flow diagrams

```ts
interface PrdFlowDiagram {
  id: string;
  title: string;         // 3–80
  description: string;   // 20–400
  kind: "user_journey" | "system_flow" | "feature_flow";
  document: FlowDocumentV1; // embedded @wb/flow-core document
}
```

Rules:

- 1–2 diagrams; 3–20 nodes; 2–30 edges (stricter than flow-core's 30/60 global limits).
- `document` must pass `validateFlowStrict` from `@wb/flow-core`: exactly one trigger, valid edges/handles, reachable nodes, no cycles, at least one terminal, no unused required outputs.
- Every node must include a non-empty `data.description` of at least 10 characters so the reader can explain every step when selected.
- Positions are normalized server-side with `layoutFlow(document)` after strict validation; model-provided coordinates are ignored for display/storage, so generation does not need to calculate pixel layout.
- Node titles/subtitles/descriptions/branch labels follow `FlowDocumentV1` limits from `@wb/flow-core` (title ≤ 80, subtitle ≤ 60, description ≤ 1200, branch label ≤ 32).

### 3.9 Implementation plan

```ts
interface ImplementationPlan {
  overview: string;      // 60–1200
  phases: Array<{
    id: string;
    title: string;       // 3–80
    goal: string;        // 20–300
    tasks: Array<{
      id: string;
      title: string;     // 3–100
      description: string; // 25–500
      deliverables: string[];      // 1–4, 3–160 each
      acceptanceCriteria: string[]; // 1–4, 5–220 each
      dependsOn?: string[];        // 0–4 task ids
      commands?: string[];         // 0–3, 1–300 each
      estimate?: "S" | "M" | "L";
    }>;                  // 2–6 per phase
  }>;                    // 4–7 phases
}
```

Semantic rules:

- 4–7 phases; 12–30 total tasks; 2–6 tasks per phase; phase and task IDs globally unique.
- Every `dependsOn` entry references an existing task in the same or an earlier phase (phase index ≤ own phase index); no self-dependency; dependency graph must be acyclic (topological check).
- `commands` are plain text snippets (for example scaffold/migration/test commands). Renderers show them as text; no shell execution or variable interpolation occurs.
- `estimate` is a relative size, not a calendar commitment.

### 3.10 Technical lifecycle

```ts
type LifecycleStage =
  | "discovery" | "planning" | "design" | "implementation"
  | "testing" | "release" | "operations" | "iteration";

interface TechnicalLifecycle {
  overview: string;      // 50–1000
  phases: Array<{
    id: string;
    stage: LifecycleStage;
    name: string;        // 2–60
    purpose: string;     // 20–300
    activities: string[];    // 2–5, 5–160 each
    deliverables: string[];  // 2–4, 3–120 each
    exitCriteria: string[];  // 2–4, 5–180 each
    owners: string[];        // 1–3, 2–60 each (roles, not personal names)
    tools?: string[];        // 0–5, 2–40 each
  }>;                    // exactly 8, in required order
}
```

Required stage order and intent:

| # | Stage | Focus | Example exit criteria themes |
|---|---|---|---|
| 1 | `discovery` | Validate problem, users, constraints, current alternatives | Problem and target users validated; success signals and constraints agreed |
| 2 | `planning` | MVP scope, backlog, risks, team and milestone shape | Scope and non-goals accepted; prioritized stories and milestones exist |
| 3 | `design` | UX flows, architecture, data model, API contracts, security review | Key flows and contracts reviewed; threat model and accessibility notes exist |
| 4 | `implementation` | Environments, iterative build, code review, CI | Core features meet acceptance criteria; CI green; automated tests added |
| 5 | `testing` | Unit/integration/E2E, UAT, performance/security checks | Test plan executed; critical defects resolved; NFR targets verified |
| 6 | `release` | Staging verification, migration, rollout, rollback | Release checklist complete; rollback tested; monitoring dashboards live |
| 7 | `operations` | Monitoring, incident response, backups, cost/usage review | Alerts and runbooks active; backup/restore verified; on-call path defined |
| 8 | `iteration` | Feedback, metrics review, roadmap updates, deprecation | Metrics reviewed; next iteration prioritized; learnings recorded |

Semantic rule: `phases` has exactly 8 entries, and `phases[i].stage` equals `REQUIRED_LIFECYCLE_STAGES[i]`. No duplicate or missing stage is allowed.

### 3.11 Risks

```ts
interface Risk {
  id: string;
  risk: string;          // 10–240
  impact: "high" | "medium" | "low";
  likelihood: "high" | "medium" | "low";
  mitigation: string;    // 10–300
}
```

2–6 risks, unique ids.

## 4. Semantic validation rules (summary)

`validatePrdDocument(input)` runs in this order and returns all issues (capped at 20 for client; repair hints capped at 12):

1. **Schema parse** — `prdDocumentSchema.safeParse`; strict objects, exact `schemaVersion: 1`, string/array bounds, enums. Failure → `SCHEMA_ERROR` issues with paths.
2. **Global IDs** — every entity ID matches the pattern and is unique across the document (`DUPLICATE_ID`, `INVALID_ID`).
3. **References** — `userStories[].personaId` exists; sequence participant references exist; `dependsOn` tasks exist and are in same/earlier phase (`MISSING_REFERENCE`, `INVALID_DEPENDENCY`, `CYCLE`).
4. **Pillars present** — schema already guarantees required arrays; semantic rules add:
   - At least one `must` user story and at least two `must` functional requirements.
   - Non-functional categories include `security`, `performance`, and at least one of `reliability`, `scalability`, `observability`; at least 3 distinct categories.
   - Every success metric `target` contains a digit.
   - Architecture has unique component names, unique data entities, unique field names per entity, unique `(method, path)` endpoints, and every endpoint path starts with `/`.
5. **Sequence diagrams** — limits in §3.7; every participant referenced; `alt` branch conditions distinct; block depth/count/message limits (`SEQUENCE_INVALID`).
6. **Flow diagrams** — node/edge caps; `validateFlowStrict` passes; every node has meaningful description (`FLOW_INVALID`, `INVALID_DESCRIPTION`).
7. **Implementation plan** — phase/task counts; dependency rules and acyclic check.
8. **Technical lifecycle** — exactly 8 phases in required stage order (`LIFECYCLE_STAGE_COVERAGE`).
9. **Placeholder rejection** — reject obvious placeholders: case-insensitive whole-word `lorem ipsum`, `todo`, `tbd`, or strings containing `[insert` / `{{` (`PLACEHOLDER_TEXT`).
10. **Size cap** — serialized UTF-8 JSON length ≤ 65,536 bytes (`DOCUMENT_TOO_LARGE`).

Normalization (`normalizePrdDocument`) runs only after structural parse succeeds and before semantic validation/storage:

- Trim all strings; collapse internal runs of 3+ newlines to 2; replace tabs with spaces in prose fields.
- Trim leading/trailing whitespace in arrays and drop empty optional arrays (`dependsOn`, `commands`, `tools`, `interactsWith`, `relationships`).
- For each embedded flow diagram, normalize positions with `layoutFlow` only if `validateFlowStrict` already passes; otherwise leave the document untouched for semantic validation to report `FLOW_INVALID`.
- No length clamping, no inference, no filling missing content, no deduplicating IDs. Invalid content is rejected, not invented.

Pipeline order: structural parse (`prdDocumentSchema`) → if schema fails return `SCHEMA_ERROR`; else normalize (trims + flow layout when valid) → semantic validation → size cap check on the normalized document.

Validation output:

```ts
type PrdIssueCode =
  | "SCHEMA_ERROR" | "INVALID_ID" | "DUPLICATE_ID" | "MISSING_REFERENCE"
  | "INVALID_DEPENDENCY" | "CYCLE" | "SEQUENCE_INVALID" | "FLOW_INVALID"
  | "INVALID_DESCRIPTION" | "LIFECYCLE_STAGE_COVERAGE" | "PLACEHOLDER_TEXT"
  | "DOCUMENT_TOO_LARGE" | "SEMANTIC_RULE";

interface PrdIssue {
  path: string;   // e.g. "sequenceDiagrams[0].steps[3].from"
  code: PrdIssueCode;
  message: string; // concise, safe for tool feedback; never includes full content
}

type ValidateResult =
  | { ok: true; document: PrdDocumentV1 }
  | { ok: false; issues: PrdIssue[] };
```

## 5. Section diffing

`diffPrdSections(previous: PrdDocumentV1 | null, next: PrdDocumentV1): PrdSectionKey[]`

- Compares each canonical top-level key (`meta` excluded) using deep equality on normalized documents.
- Returns changed keys in canonical `PRD_SECTION_KEYS` order.
- When `previous` is `null` (initial create), returns all `PRD_SECTION_KEYS`.
- A proposal whose diff is empty is treated as `unchanged` and is not persisted.
- Proposal cards show human labels resolved from `changedSectionLabels(keys)`; the server never trusts model-provided change lists.

## 6. Markdown export contract

`prdDocumentToMarkdown(document)` produces a self-contained `.md` file:

1. `# {meta.title}`, one-liner as blockquote/em, generated-draft note, `meta.summary`.
2. `## Overview` — problem, solution, goals, non-goals.
3. `## Personas` — per persona subsections with pain points and goals.
4. `## Scope` — In scope / Out of scope checklists.
5. `## User Stories` — per story: ID, title, priority, persona, story text, acceptance criteria checklist.
6. `## Functional Requirements` — ID/title/priority, description, acceptance criteria.
7. `## Non-Functional Requirements` — table: ID, Category, Requirement, Target.
8. `## Success Metrics` — table: Metric, Definition, Target, Measurement.
9. `## Architecture` — overview, tech stack table, components, data model tables per entity, API endpoints table, security notes, deployment notes.
10. `## Sequence Diagrams` — per diagram: title, description, Mermaid `sequenceDiagram` code block, and a plain-text step list fallback.
11. `## Flow Diagrams` — per diagram: title, description, kind, Mermaid `flowchart TD` code block, and a node/edge details list with node descriptions.
12. `## Step-by-Step Build Plan` — per phase: heading, goal, numbered tasks with description, deliverables, acceptance criteria, dependencies (resolved to readable task labels), optional commands in fenced code blocks, estimate.
13. `## Technical Lifecycle` — per stage: heading with stage name, purpose, activities, deliverables, exit criteria, owners, tools.
14. `## Risks` — table: Risk, Impact, Likelihood, Mitigation.
15. Footer note: `Generated with Workflow Builder. AI-generated drafts may contain mistakes; review before sharing.`

**Escaping and safety**

- Document text is plain text, never passed through as raw HTML. In Markdown it is written as text; newlines inside list items are indented; pipes in table cells are escaped (`\|`); leading heading markers inside single-line values are preserved as text (no HTML).
- Code fences use `safeFence(content)`: fence length = `max(3, longestBacktickRunInContent + 1)`, using backticks. Commands and Mermaid blocks therefore cannot break out of their fences.
- Mermaid serializers use aliases (`p1`–`p7`, `n1`–`n20`) for participant/node IDs and sanitize labels: replace newlines/tabs with spaces, collapse whitespace, remove backticks and semicolons, replace double quotes with single quotes for flow labels; IDs are never derived from labels.
- Sequence mapping: `sync → ->>`, `async → -)`, `return -->>`; `note → Note over <alias>: text`; `alt` → `alt <label> — <first condition>` with `else <condition>` branches; `opt → opt <label>`; `loop → loop <label>`; each block closed with `end`. Blocks nest recursively.
- Flow mapping: `flowchart TD`; nodes as `nX["Title · Type"]` (sanitized); edge labels from source output labels (`Yes`/`No` for decision handles) when available: `n1 -->|Yes| n2` else `n1 --> n2`; self/extra edges follow same rule. A "Flow details" list underneath includes title, type, subtitle, description, and outgoing edges for every node.
- Filename: `markdownFilename(title)` → `{slug}-prd.md`; slug = Unicode NFKD normalize, lowercase, non-alphanumeric runs → `-`, trim hyphens, max 60 chars, fallback `prd`.

Markdown export is deterministic: same document → identical output. Snapshot tests lock the format.

## 7. Print rendering contract

- Print uses the same canonical document, not the Markdown file.
- Sequence diagrams reuse `layoutSequenceDiagram` + pure SVG; flow diagrams use `FlowDiagramSvg` built from `layoutFlow` positions/edges with a numbered node legend (node number, type, title, description).
- All sections render sequentially, expanded; interactive chrome hidden; page-break rules avoid splitting cards, diagrams, table rows, or stage headers.
- Print view has no mutation controls and is available only to the owner through the normal authenticated project fetch.

## 8. Shared package surface (implementation target)

```ts
// packages/prd-core/src/index.ts (target exports)
export * from "./types";              // types, constants, limits
export * from "./schema";             // zod schemas
export * from "./validate";           // normalizePrdDocument, validatePrdDocument, formatPrdIssues
export * from "./diff";               // diffPrdSections, changedSectionLabels
export * from "./sequence-layout";    // layoutSequenceDiagram
export * from "./markdown";           // prdDocumentToMarkdown, markdownFilename, safeFence
```

Dependency rules:

- `@wb/prd-core` depends on `zod` and `@wb/flow-core` only; no React/DOM/Node/Express/Drizzle imports.
- `@wb/flow-core` gains no PRD-specific code; embedded flow documents use its existing public API (`validateFlowStrict`, `layoutFlow`, types).
- Web and API import schemas/validators from `@wb/prd-core`; neither redefines field limits or section order.

## 9. Test fixtures (minimum)

`@wb/prd-core` ships at least these canonical fixtures covering every validator path:

1. **Complete valid document** — booking SaaS: 3 personas, 8 stories, 8 FRs, 6 NFRs, 5 metrics, 2 sequence diagrams (one with nested alt+loop), 2 flow diagrams (user journey + system flow, 12–18 nodes), 5 build phases / 18 tasks with dependencies and commands, 8 lifecycle stages, 4 risks.
2. **Minimal valid document** — boundary minimum counts (1 persona, 4 stories, 4 FRs, 4 NFRs, 3 metrics, 1 small sequence, 1 small flow, 4 phases/12 tasks, 8 lifecycle stages, 2 risks) and near-maximum string lengths on selected fields.
3. **Invalid schema fixture** — missing fields/wrong enum/overlong string.
4. **Invalid semantic fixtures** — duplicate IDs, broken persona reference, missing security NFR category, non-numeric metric target, sequence participant reference missing, block depth 3, flow with cycle/unreachable node, task dependency cycle/forward phase reference, wrong lifecycle order/missing stage, placeholder text, oversized document.
5. **Valid edge fixtures** — self-message sequence, 7 participants / 24 messages, 20-node flow, task commands containing triple backticks (exports safe fence).
