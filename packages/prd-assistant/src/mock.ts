import type { FlowDocument, FlowNode } from "@wb/flow-core";
import {
  PRD_SCHEMA_VERSION,
  extractIntroBeforeClarifyingQuestions,
  parsePrdClarificationAnswersMessage,
  type AskClarifyingQuestionsInput,
  type PrdClarifyingQuestion,
  type PrdClarifyingQuestionOption,
  type PrdDocumentV1,
  type SequenceDiagram,
  type FlowDiagramKind,
} from "@wb/prd-core";
import { explicitlySkipsQuestions } from "./prompt";

const KEYWORD_TITLES: Array<[RegExp, string]> = [
  [/broiler|peternakan|ayam|unggas|poultry|kandang|doc\b/i, "Broiler Farm OS"],
  [/barber|salon|appointment|booking|reserv/i, "Booking Studio"],
  [/coffee|cafe|restaurant|food|menu|kopi|kafe|restoran/i, "Cafe Flow"],
  [/expense|reimburse|invoice|budget|finance|keuangan|kas\b/i, "ExpenseFlow"],
  [/habit|routine|journal|kebiasaan/i, "HabitLoop"],
  [/inventory|stock|warehouse|supply|gudang|stok/i, "StockPilot"],
  [/posyandu|puskesmas|balita|kader|stunting/i, "Posyandu Care"],
  [/clinic|patient|health|medical|klinik|pasien/i, "ClinicCare"],
  [/event|ticket|concert|festival|tiket|acara/i, "EventPass"],
  [/donation|nonprofit|charity|fundraise|donasi/i, "GiveWell"],
  [/gym|fitness|workout|class|kebugaran/i, "FitClass"],
  [/learn|course|lesson|python|study|belajar|kursus/i, "LearningPath"],
];

function sanitizeDerived(text: string, fallback: string, maxLength: number): string {
  let value = text
    .replace(/\s+/g, " ")
    .replace(/\blorem ipsum\b/gi, "sample")
    .replace(/\btodo\b/gi, "task")
    .replace(/\btbd\b/gi, "later")
    .replace(/\[insert/gi, "add ")
    .replace(/\{\{/g, "")
    .trim();
  if (!value) value = fallback;
  if (value.length > maxLength) value = value.slice(0, maxLength).trim();
  return value || fallback;
}

function deriveSnippet(prompt: string): string {
  const cleaned = sanitizeDerived(prompt, "requested workflow refinement", 160)
    .replace(/[?!.]+$/g, "")
    .trim();
  if (!cleaned) return "requested workflow refinement";
  return cleaned.length > 80 ? `${cleaned.slice(0, 77).trim()}...` : cleaned;
}

function deriveProjectTitle(prompt: string, projectTitle: string): string {
  const supplied = sanitizeDerived(projectTitle, "", 60);
  if (supplied && supplied.toLowerCase() !== "untitled prd") return supplied;
  const normalized = prompt.toLowerCase();
  for (const [pattern, title] of KEYWORD_TITLES) {
    if (pattern.test(normalized)) return title;
  }
  const words = sanitizeDerived(prompt, "", 120)
    .split(" ")
    .filter((word) => /^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(word))
    .filter((word) => word.length > 2)
    .filter(
      (word) =>
        !["the", "and", "for", "with", "that", "this", "build", "create", "make", "want", "need", "please", "app", "application"].includes(
          word.toLowerCase(),
        ),
    )
    .slice(0, 3);
  if (words.length === 0) return "Product Studio";
  const title = words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
  return sanitizeDerived(title, "Product Studio", 60);
}

function collectIds(document: PrdDocumentV1): Set<string> {
  const ids = new Set<string>();
  const add = (id: string) => ids.add(id);
  document.personas.forEach((item) => add(item.id));
  document.userStories.forEach((item) => add(item.id));
  document.functionalRequirements.forEach((item) => add(item.id));
  document.nonFunctionalRequirements.forEach((item) => add(item.id));
  document.sequenceDiagrams.forEach((item) => add(item.id));
  document.flowDiagrams.forEach((item) => add(item.id));
  document.implementationPlan.phases.forEach((phase) => {
    add(phase.id);
    phase.tasks.forEach((task) => add(task.id));
  });
  document.technicalLifecycle.phases.forEach((item) => add(item.id));
  document.risks.forEach((item) => add(item.id));
  return ids;
}

function nextId(base: string, existing: Set<string>, limit = 32): string {
  let candidate = base.slice(0, limit);
  let counter = 2;
  while (existing.has(candidate)) {
    const suffix = `-${counter}`;
    candidate = `${base.slice(0, limit - suffix.length)}${suffix}`;
    counter += 1;
  }
  existing.add(candidate);
  return candidate;
}

function buildUserJourneyFlow(): FlowDocument {
  const nodes: FlowNode[] = [
    {
      id: "start",
      type: "trigger",
      position: { x: 0, y: 0 },
      data: {
        title: "Start a new request",
        subtitle: "Trigger",
        description: "The customer opens the guided request form and begins a new submission.",
      },
    },
    {
      id: "intake",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: "Capture request details",
        subtitle: "Customer intake",
        description: "The customer enters the core details, reviews a summary, and confirms the information.",
      },
    },
    {
      id: "decision",
      type: "decision",
      position: { x: 0, y: 0 },
      data: {
        title: "Details valid?",
        subtitle: "Validation",
        description: "The system checks required fields and business rules before accepting the request.",
        outputs: [
          { key: "true", label: "Yes" },
          { key: "false", label: "No" },
        ],
      },
    },
    {
      id: "confirm",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: "Confirm and track",
        subtitle: "Success",
        description: "The request is saved, the customer sees a confirmation, and status tracking begins.",
      },
    },
    {
      id: "revise",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: "Fix highlighted fields",
        subtitle: "Recovery",
        description: "The customer corrects the highlighted fields and resubmits the same request form.",
      },
    },
  ];
  return {
    schemaVersion: 1,
    nodes,
    edges: [
      { id: "e1", source: "start", target: "intake" },
      { id: "e2", source: "intake", target: "decision" },
      { id: "e3", source: "decision", target: "confirm", sourceHandle: "true" },
      { id: "e4", source: "decision", target: "revise", sourceHandle: "false" },
    ],
  };
}

function buildSystemFlow(): FlowDocument {
  const nodes: FlowNode[] = [
    {
      id: "entry",
      type: "trigger",
      position: { x: 0, y: 0 },
      data: {
        title: "Request submitted",
        subtitle: "System event",
        description: "The intake screen sends a validated request to the API with the customer session.",
      },
    },
    {
      id: "receive",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: "Authenticate and receive",
        subtitle: "API service",
        description: "The API verifies the session, normalizes the payload, and records the incoming request.",
      },
    },
    {
      id: "validate",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: "Apply business rules",
        subtitle: "Domain service",
        description: "The service checks limits, duplicate submissions, and required eligibility rules.",
      },
    },
    {
      id: "check",
      type: "decision",
      position: { x: 0, y: 0 },
      data: {
        title: "Eligible for fulfillment?",
        subtitle: "Decision",
        description: "The workflow branches based on whether the request passes every eligibility rule.",
        outputs: [
          { key: "true", label: "Eligible" },
          { key: "false", label: "Needs review" },
        ],
      },
    },
    {
      id: "fulfill",
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: "Queue for fulfillment",
        subtitle: "Operations",
        description: "The request enters the operator queue with priority, ownership, and status tracking.",
      },
    },
    {
      id: "notify",
      type: "notification",
      position: { x: 0, y: 0 },
      data: {
        title: "Notify customer of review",
        subtitle: "Notification",
        description: "The customer receives a clear status update explaining what happens during manual review.",
      },
    },
  ];
  return {
    schemaVersion: 1,
    nodes,
    edges: [
      { id: "f1", source: "entry", target: "receive" },
      { id: "f2", source: "receive", target: "validate" },
      { id: "f3", source: "validate", target: "check" },
      { id: "f4", source: "check", target: "fulfill", sourceHandle: "true" },
      { id: "f5", source: "check", target: "notify", sourceHandle: "false" },
    ],
  };
}

function buildSequenceOne(): SequenceDiagram {
  return {
    id: "seq-1",
    title: "Customer submits and tracks a request",
    description: "The customer submits a request, receives validation feedback, and polls status until a decision is recorded.",
    participants: [
      { id: "customer", name: "Customer", kind: "actor" },
      { id: "web", name: "Web App", kind: "client" },
      { id: "api", name: "Request API", kind: "service" },
      { id: "db", name: "PostgreSQL", kind: "database" },
    ],
    steps: [
      { kind: "message", from: "customer", to: "web", label: "Submit primary request", style: "sync" },
      { kind: "message", from: "web", to: "api", label: "POST /api/requests", style: "sync" },
      { kind: "message", from: "api", to: "db", label: "Persist request record", style: "sync" },
      {
        kind: "alt",
        label: "Validation outcome",
        branches: [
          {
            condition: "request passes validation",
            steps: [
              { kind: "message", from: "api", to: "web", label: "201 created response", style: "return" },
              { kind: "message", from: "web", to: "customer", label: "Show confirmation and next step", style: "return" },
            ],
          },
          {
            condition: "request fails validation",
            steps: [
              { kind: "message", from: "api", to: "web", label: "422 validation errors", style: "return" },
              { kind: "message", from: "web", to: "customer", label: "Show inline field feedback", style: "return" },
            ],
          },
        ],
      },
      { kind: "note", participant: "web", text: "Keep form state and present clear guidance after errors." },
      {
        kind: "loop",
        label: "until final decision is recorded",
        steps: [
          { kind: "message", from: "web", to: "api", label: "Poll request status", style: "sync" },
          { kind: "message", from: "api", to: "db", label: "Read current status", style: "sync" },
          { kind: "message", from: "api", to: "web", label: "Status and available actions", style: "return" },
        ],
      },
    ],
  };
}

function buildSequenceTwo(): SequenceDiagram {
  return {
    id: "seq-2",
    title: "Operator review and async notification",
    description: "An operator updates a request while the API delegates notification delivery to a background worker.",
    participants: [
      { id: "operator", name: "Operator", kind: "actor" },
      { id: "api", name: "Request API", kind: "service" },
      { id: "worker", name: "Background Worker", kind: "service" },
    ],
    steps: [
      { kind: "message", from: "operator", to: "api", label: "Submit status update", style: "sync" },
      { kind: "message", from: "api", to: "worker", label: "Enqueue notification job", style: "async" },
      {
        kind: "opt",
        label: "Job requires retry",
        steps: [
          { kind: "message", from: "worker", to: "api", label: "Report transient failure", style: "async" },
          { kind: "message", from: "api", to: "worker", label: "Requeue with delay", style: "async" },
        ],
      },
      { kind: "message", from: "worker", to: "api", label: "Delivery receipt", style: "return" },
    ],
  };
}

type LifecycleBody = Omit<PrdDocumentV1["technicalLifecycle"]["phases"][number], "id" | "stage">;

function buildLifecyclePhase(stage: PrdDocumentV1["technicalLifecycle"]["phases"][number]["stage"]): LifecycleBody {
  const table = {
    discovery: {
      name: "Discovery",
      purpose: "Validate the problem, target users, constraints, and current alternatives before committing build effort.",
      activities: ["Interview representative users and operators", "Map the current workflow and biggest friction points", "Confirm success signals and delivery constraints"],
      deliverables: ["Validated problem statement", "Persona and journey notes", "Success signal baseline"],
      exitCriteria: ["Problem and target users are validated", "Success signals and constraints are agreed"],
      owners: ["Product Lead", "Design Lead"],
      tools: ["User interviews", "Journey map"],
    },
    planning: {
      name: "Planning",
      purpose: "Shape the MVP scope, backlog, risks, team responsibilities, and milestone plan.",
      activities: ["Prioritize must-have user stories", "Define non-goals and release boundaries", "Estimate phases and dependencies"],
      deliverables: ["Prioritized backlog", "MVP scope and non-goals", "Milestone plan and risk register"],
      exitCriteria: ["Scope and non-goals are accepted", "Prioritized stories and milestones exist"],
      owners: ["Product Lead", "Engineering Lead"],
      tools: ["Backlog board", "Planning workshop"],
    },
    design: {
      name: "Design",
      purpose: "Define user flows, system architecture, data model, API contracts, and the security approach.",
      activities: ["Design primary screens and error states", "Review architecture and API contracts", "Run a lightweight threat model and accessibility review"],
      deliverables: ["Approved flow designs", "Architecture and API contract", "Threat model and accessibility notes"],
      exitCriteria: ["Key flows and contracts are reviewed", "Threat model and accessibility notes exist"],
      owners: ["Design Lead", "Engineering Lead"],
      tools: ["Design files", "Architecture diagram"],
    },
    implementation: {
      name: "Implementation",
      purpose: "Build the MVP iteratively in working increments with review and automated checks.",
      activities: ["Set up environments and continuous integration", "Implement stories in dependency order", "Review code and update tests with each change"],
      deliverables: ["Working MVP increment", "Green continuous integration pipeline", "Automated test suite"],
      exitCriteria: ["Core features meet acceptance criteria", "Continuous integration is green", "Automated tests cover primary flows"],
      owners: ["Engineering Lead", "Software Engineers"],
      tools: ["Version control", "Continuous integration"],
    },
    testing: {
      name: "Testing",
      purpose: "Verify correctness, usability, performance, accessibility, and security before release.",
      activities: ["Run unit, integration, and end-to-end suites", "Facilitate user acceptance testing", "Verify performance and security targets"],
      deliverables: ["Test report", "Resolved defect list", "User acceptance sign-off"],
      exitCriteria: ["Test plan is executed", "Critical defects are resolved", "Non-functional targets are verified"],
      owners: ["Quality Lead", "Product Lead"],
      tools: ["Test runner", "Staging environment"],
    },
    release: {
      name: "Release",
      purpose: "Deploy the verified build safely with migrations, observability, and a tested rollback path.",
      activities: ["Verify staging and production configuration", "Run migrations and deployment checklists", "Confirm dashboards, alerts, and rollback steps"],
      deliverables: ["Release checklist", "Production deployment", "Rollback verification record"],
      exitCriteria: ["Release checklist is complete", "Rollback is tested", "Monitoring dashboards are live"],
      owners: ["Engineering Lead", "Operations Lead"],
      tools: ["Deployment pipeline", "Release checklist"],
    },
    operations: {
      name: "Operations",
      purpose: "Keep the service reliable, observable, secure, and cost-aware after launch.",
      activities: ["Monitor availability, latency, and errors", "Triage incidents and maintain runbooks", "Review backups, access, and usage cost"],
      deliverables: ["Operational dashboards", "Incident runbooks", "Backup and restore verification"],
      exitCriteria: ["Alerts and runbooks are active", "Backup and restore are verified", "On-call path is defined"],
      owners: ["Operations Lead", "Engineering Lead"],
      tools: ["Monitoring", "Runbooks"],
    },
    iteration: {
      name: "Iteration",
      purpose: "Learn from real usage, measure outcomes, and prioritize the next improvements.",
      activities: ["Review product metrics and user feedback", "Prioritize the next iteration backlog", "Record decisions and deprecate outdated work"],
      deliverables: ["Metrics review", "Next iteration plan", "Decision log update"],
      exitCriteria: ["Metrics are reviewed", "Next iteration is prioritized", "Learnings are recorded"],
      owners: ["Product Lead", "Engineering Lead"],
      tools: ["Metrics dashboard", "Retrospective"],
    },
  };
  return table[stage];
}

function buildTemplateDocument(title: string, prompt: string): PrdDocumentV1 {
  const T = sanitizeDerived(title, "Product Studio", 60);
  const snippet = deriveSnippet(prompt);
  void snippet;

  return {
    schemaVersion: PRD_SCHEMA_VERSION,
    meta: {
      title: T,
      oneLiner: `${T} gives teams one guided workspace to capture demand, coordinate work, and deliver a reliable customer experience.`,
      summary: `${T} is an MVP planning package for a focused web application that turns a repeated request into a clear, trackable workflow. The product serves external customers who need a fast self-service path and internal operators who need visibility into every request. The MVP covers account access, request intake, validation, status tracking, notifications, and an operator queue, with security, performance, observability, and accessibility targets defined below. Delivery follows five phases from foundation through launch, and the technical lifecycle spans discovery through iteration.`,
    },
    overview: {
      problemStatement:
        "Customers and internal teams still coordinate the core request through scattered messages and manual tracking. Requests arrive with missing context, status is hard to see, and operators lack a single queue for ownership and next actions.",
      proposedSolution:
        `${T} provides a focused web application where customers submit a structured request, see clear validation and status, and receive timely notifications while operators manage the queue, update status, and resolve exceptions from one shared view.`,
      goals: [
        "Reduce the time to submit a complete, valid request",
        "Give customers transparent status and next steps",
        "Give operators a single prioritized queue with clear ownership",
        "Capture reliable operational and product metrics from day one",
      ],
      nonGoals: [
        "Native mobile applications in the first release",
        "Automated billing or subscription management",
        "Third-party marketplace integrations beyond email notifications",
      ],
      assumptions: [
        "The MVP launches as a responsive web application with email-based notifications.",
        "One organization and a small pilot cohort are supported before multi-tenant expansion.",
        "Core workflows are prioritized over advanced automation and reporting in the first release.",
      ],
    },
    personas: [
      {
        id: "persona-1",
        name: "Primary Customer",
        description: "An external user who needs a fast, predictable way to complete the core request without contacting support.",
        painPoints: [
          "Current steps are slow and unclear, causing repeated questions and abandoned requests.",
          "Status updates are difficult to find, so users cannot tell what happens next.",
        ],
        goals: [
          "Complete the core request in a few clear steps with immediate confirmation.",
          "Track progress and receive timely notifications at each meaningful change.",
        ],
      },
      {
        id: "persona-2",
        name: "Operations Lead",
        description: "An internal team member responsible for reviewing incoming requests, resolving exceptions, and keeping service quality consistent.",
        painPoints: [
          "Requests arrive without enough context, forcing manual follow-up before work can start.",
          "There is no single view of backlog age, ownership, and next action.",
        ],
        goals: [
          "See every active request with priority, owner, and next action.",
          "Resolve common exceptions quickly while keeping a clear audit trail.",
        ],
      },
    ],
    scope: {
      inScope: [
        "Account creation, sign-in, and session-protected access",
        "Guided request intake with server-side validation",
        "Customer request history and live status view",
        "Operator queue with assignment and status transitions",
        "Email or in-app notifications for meaningful status changes",
      ],
      outOfScope: [
        "Native mobile apps and offline mode",
        "Complex pricing, invoicing, and payment processing",
        "Custom reporting exports beyond the MVP dashboards",
      ],
    },
    userStories: [
      {
        id: "us-1",
        personaId: "persona-1",
        title: "Create an account and sign in",
        story: "As a primary customer, I want to create an account and sign in securely, so that my requests and history stay private to me.",
        priority: "must",
        acceptanceCriteria: [
          "A new user can create an account with a verified email address and reach the dashboard.",
          "Protected pages redirect unauthenticated visitors to sign in.",
        ],
      },
      {
        id: "us-2",
        personaId: "persona-1",
        title: "Submit a new request",
        story: "As a primary customer, I want to submit a structured request with clear guidance, so that I can get help quickly without back-and-forth messages.",
        priority: "must",
        acceptanceCriteria: [
          "The form validates required fields and shows actionable inline errors.",
          "A successful submission returns a confirmation and a tracked request id.",
        ],
      },
      {
        id: "us-3",
        personaId: "persona-1",
        title: "Track request status",
        story: "As a primary customer, I want to see the current status and timeline of my request, so that I know what is happening and what to expect next.",
        priority: "must",
        acceptanceCriteria: [
          "The request detail page lists status events in chronological order.",
          "Status labels are understandable and include a short explanation of next steps.",
        ],
      },
      {
        id: "us-4",
        personaId: "persona-2",
        title: "Review the request queue",
        story: "As an operations lead, I want a prioritized queue of active requests with owner and age, so that I can focus the team on what matters most.",
        priority: "should",
        acceptanceCriteria: [
          "The queue can be filtered by status and assigned owner.",
          "Each row shows priority, age, and the next required action.",
        ],
      },
      {
        id: "us-5",
        personaId: "persona-2",
        title: "Resolve an exception",
        story: "As an operations lead, I want to record a resolution note and update the request status, so that customers are informed and the audit trail stays complete.",
        priority: "should",
        acceptanceCriteria: [
          "A status change requires a valid target status and saves an audit event.",
          "The customer sees the new status and notification after the update.",
        ],
      },
      {
        id: "us-6",
        personaId: "persona-1",
        title: "Receive status notifications",
        story: "As a primary customer, I want to be notified when my request changes status, so that I do not need to keep refreshing the page.",
        priority: "could",
        acceptanceCriteria: [
          "A status transition queues one notification to the request owner.",
          "Notification failures are retried without duplicating successful messages.",
        ],
      },
    ],
    functionalRequirements: [
      {
        id: "fr-1",
        title: "Account authentication",
        description: "Users create an account, sign in, and maintain a secure session. Every protected API route enforces session ownership before returning or mutating data.",
        priority: "must",
        acceptanceCriteria: [
          "Unauthenticated API requests receive 401 and protected pages redirect to sign in.",
          "Users can only read and change requests they own or are authorized to operate.",
        ],
      },
      {
        id: "fr-2",
        title: "Request intake and validation",
        description: "Customers submit a request through a guided form. The API validates every field, rejects unknown input, and stores the request together with its initial status event.",
        priority: "must",
        acceptanceCriteria: [
          "Invalid submissions return field-level errors without creating a request.",
          "A valid submission creates the request and its timeline event in one transaction.",
        ],
      },
      {
        id: "fr-3",
        title: "Request status tracking",
        description: "The customer request page displays the current status, a chronological timeline, and clear next steps. Operators update status through validated transitions.",
        priority: "must",
        acceptanceCriteria: [
          "The status timeline renders newest events with timestamp and safe plain text.",
          "Only allowed status transitions are accepted by the API.",
        ],
      },
      {
        id: "fr-4",
        title: "Operator queue and assignment",
        description: "Operators view all active requests in a sortable queue, filter by status, and assign an owner. Queue queries are paginated and scoped to authorized staff.",
        priority: "should",
        acceptanceCriteria: [
          "The queue lists priority, status, owner, and age for each request.",
          "Assignment changes are recorded in the audit timeline.",
        ],
      },
      {
        id: "fr-5",
        title: "Notification delivery",
        description: "Meaningful status changes enqueue a notification for the affected customer. Delivery retries transient failures with bounded backoff and records the outcome.",
        priority: "should",
        acceptanceCriteria: [
          "Each notification is attempted at most once per delivery channel after confirmation.",
          "Permanent failures are visible to operators without exposing provider secrets.",
        ],
      },
      {
        id: "fr-6",
        title: "Audit timeline",
        description: "Every important state change records an audit event with actor, action, timestamp, and a safe note. The timeline is available to customers and operators.",
        priority: "could",
        acceptanceCriteria: [
          "Status and ownership changes append immutable audit events.",
          "Audit entries never render raw HTML or executable markup.",
        ],
      },
    ],
    nonFunctionalRequirements: [
      {
        id: "nfr-1",
        category: "security",
        requirement: "All user data is protected with authenticated access, server-side authorization checks, and encrypted transport for every request.",
        target: "100% of protected endpoints require a valid session and reject cross-user access.",
      },
      {
        id: "nfr-2",
        category: "performance",
        requirement: "Core pages and status updates respond quickly under normal launch traffic.",
        target: "95th percentile response under 800 ms for core API reads and writes.",
      },
      {
        id: "nfr-3",
        category: "reliability",
        requirement: "The service remains available and recovers cleanly from transient provider failures.",
        target: "99.5% monthly availability with retry and graceful error states.",
      },
      {
        id: "nfr-4",
        category: "accessibility",
        requirement: "All primary flows meet accessible interaction, labeling, and keyboard requirements.",
        target: "WCAG 2.2 AA checks pass for every primary screen.",
      },
      {
        id: "nfr-5",
        category: "observability",
        requirement: "Operational events, errors, and latency are visible without logging user content or secrets.",
        target: "100% of API errors carry a request id and appear on dashboards within 1 minute.",
      },
    ],
    successMetrics: [
      {
        name: "Activation rate",
        definition: "Share of new users who complete their first core request within one day.",
        target: "40% within 24 hours",
        measurement: "Tracked from account creation to first completed request event.",
      },
      {
        name: "Request completion time",
        definition: "Time from opening a new request form to successful confirmation.",
        target: "Median under 4 minutes",
        measurement: "Measured from client form start event to request created event.",
      },
      {
        name: "Operator resolution efficiency",
        definition: "Share of active requests resolved by the operations team within one business day.",
        target: "80% resolved within 1 business day",
        measurement: "Calculated weekly from request creation and terminal status timestamps.",
      },
      {
        name: "Request reliability",
        definition: "Share of request submissions and status updates that complete successfully.",
        target: "99.5% successful requests per month",
        measurement: "Derived from API outcome metrics excluding client validation errors.",
      },
    ],
    architecture: {
      overview:
        "The MVP uses a single-origin web application with a typed API service and PostgreSQL. Browser requests are authenticated with HTTP-only session cookies, validated at the API boundary, and persisted transactionally. A small background worker handles notification retries so user requests stay fast and predictable.",
      techStack: [
        { layer: "Web app", choice: "Next.js with React", reason: "Delivers fast server-rendered pages and a consistent component-driven interface." },
        { layer: "API", choice: "Express with TypeScript", reason: "Keeps request validation, authorization, and workflow logic in one typed service." },
        { layer: "Database", choice: "PostgreSQL with Drizzle ORM", reason: "Stores relational request data with explicit migrations and transactional updates." },
        { layer: "Auth", choice: "Clerk", reason: "Provides hosted sign-in, session management, and social providers with minimal custom credential handling." },
        { layer: "Hosting", choice: "Single-origin managed platform", reason: "Serves web and API under one origin to simplify cookies, security headers, and deployment." },
      ],
      components: [
        {
          name: "Web Application",
          responsibility: "Renders customer and operator screens, manages form state, and calls same-origin API routes with session cookies.",
          interactsWith: ["API Service"],
        },
        {
          name: "API Service",
          responsibility: "Authenticates requests, validates input, enforces authorization, and coordinates transactional workflow changes.",
          interactsWith: ["PostgreSQL", "Background Worker", "Notification Gateway"],
        },
        {
          name: "Background Worker",
          responsibility: "Processes queued notification jobs with bounded retries and records delivery outcomes for operators.",
          interactsWith: ["PostgreSQL", "Notification Gateway", "API Service"],
        },
        {
          name: "Notification Gateway",
          responsibility: "Delivers transactional email or in-app messages through a provider adapter and maps failures to safe codes.",
          interactsWith: ["API Service", "Background Worker"],
        },
      ],
      dataModel: [
        {
          entity: "Customer",
          description: "A registered person who owns requests and receives status notifications.",
          fields: [
            { name: "id", type: "uuid", notes: "Primary identifier." },
            { name: "email", type: "text", notes: "Unique sign-in address." },
            { name: "name", type: "text", notes: "Display name." },
            { name: "created_at", type: "timestamptz", notes: "Account creation time." },
          ],
          relationships: ["A customer owns many requests."],
        },
        {
          entity: "Request",
          description: "The core unit of work submitted by a customer and tracked through a lifecycle.",
          fields: [
            { name: "id", type: "uuid", notes: "Primary identifier." },
            { name: "customer_id", type: "uuid", notes: "References the owning customer." },
            { name: "title", type: "text", notes: "Short request summary." },
            { name: "status", type: "enum", notes: "Current lifecycle state." },
            { name: "created_at", type: "timestamptz", notes: "Submission time." },
          ],
          relationships: ["Each request belongs to one customer.", "Each request has many status events."],
        },
        {
          entity: "StatusEvent",
          description: "An immutable timeline entry describing a status change or operator note.",
          fields: [
            { name: "id", type: "uuid", notes: "Primary identifier." },
            { name: "request_id", type: "uuid", notes: "References the parent request." },
            { name: "status", type: "enum", notes: "Status after the event." },
            { name: "note", type: "text", notes: "Optional safe explanation." },
            { name: "created_at", type: "timestamptz", notes: "Event time." },
          ],
          relationships: ["Each status event belongs to one request."],
        },
      ],
      apiEndpoints: [
        { method: "GET", path: "/api/v1/health", purpose: "Report service liveness and database reachability for monitoring.", auth: "public" },
        { method: "POST", path: "/api/v1/requests", purpose: "Validate and create a new request with its initial status event.", auth: "required" },
        { method: "GET", path: "/api/v1/requests", purpose: "List the signed-in customer's requests with status and recent activity.", auth: "required" },
        { method: "GET", path: "/api/v1/requests/:requestId", purpose: "Return one owned request with its chronological status timeline.", auth: "required" },
        { method: "PATCH", path: "/api/v1/requests/:requestId/status", purpose: "Apply a validated status transition and enqueue notifications.", auth: "required" },
        { method: "GET", path: "/api/v1/notifications", purpose: "List recent notification outcomes for operator troubleshooting.", auth: "required" },
      ],
      securityNotes: [
        "Every API route authenticates the session and scopes queries by owner or staff role.",
        "Mutating requests require an exact Origin match and reject unknown body fields.",
        "Logs contain request ids and outcome codes only, never request content or secrets.",
      ],
      deploymentNotes: [
        "Deploy API migrations before the web release and verify health checks after rollout.",
        "Run web and API under one origin with HTTPS, secure cookies, and long enough streaming timeouts.",
      ],
    },
    sequenceDiagrams: [buildSequenceOne(), buildSequenceTwo()],
    flowDiagrams: [
      {
        id: "flow-1",
        title: "Customer request journey",
        description: "The customer starts a request, validates details, and reaches confirmation or a guided correction path.",
        kind: "user_journey" as FlowDiagramKind,
        document: buildUserJourneyFlow(),
      },
      {
        id: "flow-2",
        title: "Request processing system flow",
        description: "A submitted request is authenticated, validated, and routed to fulfillment or manual review.",
        kind: "system_flow" as FlowDiagramKind,
        document: buildSystemFlow(),
      },
    ],
    implementationPlan: {
      overview:
        "Delivery is split into five phases: foundation, core request flow, operations workflow, hardening, and launch. Each phase produces reviewable increments, depends on earlier work, and ends with concrete acceptance checks before the next phase begins.",
      phases: [
        {
          id: "impl-1",
          title: "Foundation",
          goal: "Establish the repository, database schema, authentication, and delivery checks needed by every later phase.",
          tasks: [
            {
              id: "task-1-1",
              title: "Set up the monorepo and quality checks",
              description: "Create the web and API workspace structure, shared TypeScript configuration, linting, and baseline scripts for local development.",
              deliverables: ["Working workspace scripts", "Shared TypeScript and lint configuration"],
              acceptanceCriteria: ["A new checkout installs and typechecks with one command.", "Web and API start locally against the development environment."],
              commands: ["pnpm install", "pnpm typecheck"],
              estimate: "S",
            },
            {
              id: "task-1-2",
              title: "Provision database and migrations",
              description: "Define the customer, request, and status event schema with constraints and generate the initial migration for local and staging databases.",
              deliverables: ["Database schema and migration", "Migration command documentation"],
              acceptanceCriteria: ["Migration applies cleanly to an empty database.", "Constraints reject invalid status and orphaned rows."],
              dependsOn: ["task-1-1"],
              commands: ["pnpm db:generate", "pnpm db:migrate"],
              estimate: "M",
            },
            {
              id: "task-1-3",
              title: "Configure authentication and session guard",
              description: "Integrate the authentication provider, session middleware, sign-in flow, and protected route helper shared by customer and operator pages.",
              deliverables: ["Working sign-in flow", "Reusable session guard"],
              acceptanceCriteria: ["Protected API routes reject missing sessions.", "Signed-in users reach the application shell."],
              dependsOn: ["task-1-1"],
              estimate: "M",
            },
          ],
        },
        {
          id: "impl-2",
          title: "Core request flow",
          goal: "Deliver the customer path from submitting a complete request through tracking its status and timeline.",
          tasks: [
            {
              id: "task-2-1",
              title: "Implement request data model and API",
              description: "Build validated create, list, and detail endpoints that scope every request to its owner and record the initial status event.",
              deliverables: ["Request API endpoints", "Server-side validation schemas"],
              acceptanceCriteria: ["Valid submissions persist request and timeline atomically.", "Other users receive not-found responses for unowned ids."],
              dependsOn: ["task-1-2"],
              estimate: "M",
            },
            {
              id: "task-2-2",
              title: "Build customer intake interface",
              description: "Create the guided request form with inline validation, a review summary, and a confirmation state that links to the new request.",
              deliverables: ["Request form screen", "Confirmation and error states"],
              acceptanceCriteria: ["A customer can submit a valid request end to end.", "Validation feedback appears next to the affected field."],
              dependsOn: ["task-2-1"],
              estimate: "M",
            },
            {
              id: "task-2-3",
              title: "Add status timeline to request detail",
              description: "Render the current status, chronological events, and next steps on the customer detail page with safe plain-text output.",
              deliverables: ["Request detail screen", "Status timeline component"],
              acceptanceCriteria: ["Timeline renders events in chronological order.", "Special characters in notes render as literal text."],
              dependsOn: ["task-2-2"],
              estimate: "S",
            },
          ],
        },
        {
          id: "impl-3",
          title: "Operations workflow",
          goal: "Give operators a prioritized queue, controlled status transitions, and reliable customer notifications.",
          tasks: [
            {
              id: "task-3-1",
              title: "Build operator queue",
              description: "Create the operator queue view with filters for status and owner, sorting by priority and age, and pagination for larger backlogs.",
              deliverables: ["Operator queue screen", "Role-scoped queue API"],
              acceptanceCriteria: ["Queue shows priority, status, owner, and age.", "Non-staff users cannot access the queue."],
              dependsOn: ["task-2-1"],
              estimate: "M",
            },
            {
              id: "task-3-2",
              title: "Add status transitions and audit events",
              description: "Implement allowed transition rules, assignment updates, and immutable audit events written in the same transaction as the request change.",
              deliverables: ["Transition service", "Audit event timeline"],
              acceptanceCriteria: ["Invalid transitions are rejected with clear errors.", "Every status change records an audit event."],
              dependsOn: ["task-3-1"],
              estimate: "M",
            },
            {
              id: "task-3-3",
              title: "Add notification delivery and retries",
              description: "Enqueue notifications on meaningful status changes and process them in a background worker with bounded retries and recorded outcomes.",
              deliverables: ["Notification worker", "Delivery outcome tracking"],
              acceptanceCriteria: ["A status change queues one notification per channel.", "Transient failures retry and permanent failures are visible."],
              dependsOn: ["task-3-2"],
              estimate: "M",
            },
          ],
        },
        {
          id: "impl-4",
          title: "Hardening",
          goal: "Raise confidence with automated coverage, security review, performance checks, and operational visibility.",
          tasks: [
            {
              id: "task-4-1",
              title: "Add automated test coverage",
              description: "Write unit, API integration, and end-to-end tests for sign-in, request submission, status transitions, and notification retries.",
              deliverables: ["Test suites for primary flows", "Continuous integration test job"],
              acceptanceCriteria: ["Primary flows are covered by automated tests.", "Continuous integration blocks failing changes."],
              dependsOn: ["task-2-3", "task-3-3"],
              commands: ["pnpm typecheck", "pnpm test"],
              estimate: "M",
            },
            {
              id: "task-4-2",
              title: "Complete security review",
              description: "Verify ownership checks, origin validation, input limits, secret handling, log redaction, and dependency audit results.",
              deliverables: ["Security checklist results", "Resolved high-priority findings"],
              acceptanceCriteria: ["Ownership and cross-user access tests pass.", "Logs contain no content or secret values."],
              dependsOn: ["task-4-1"],
              estimate: "S",
            },
            {
              id: "task-4-3",
              title: "Tune performance and observability",
              description: "Add request ids, latency and error metrics, dashboards, and alert thresholds, then verify core endpoint latency under representative load.",
              deliverables: ["Metrics and dashboards", "Initial alert rules"],
              acceptanceCriteria: ["Core reads and writes meet the latency target.", "Errors and latency are visible within one minute."],
              dependsOn: ["task-4-1"],
              estimate: "S",
            },
          ],
        },
        {
          id: "impl-5",
          title: "Launch",
          goal: "Prepare staging, validate with real users, and release with monitoring and a tested rollback path.",
          tasks: [
            {
              id: "task-5-1",
              title: "Prepare staging and release checklist",
              description: "Configure staging and production environments, run migrations, and document rollout, verification, and rollback steps.",
              deliverables: ["Staging environment", "Release and rollback checklist"],
              acceptanceCriteria: ["Staging mirrors production configuration.", "Rollback steps are verified on staging."],
              dependsOn: ["task-4-2"],
              estimate: "S",
            },
            {
              id: "task-5-2",
              title: "Run user acceptance testing",
              description: "Facilitate scripted acceptance sessions with target customers and operators, log defects, and confirm fixes before launch.",
              deliverables: ["Acceptance test report", "Prioritized defect fixes"],
              acceptanceCriteria: ["All must-have stories pass acceptance.", "No critical defects remain open."],
              dependsOn: ["task-5-1"],
              estimate: "M",
            },
            {
              id: "task-5-3",
              title: "Launch and monitor the first week",
              description: "Deploy to production, confirm health and dashboards, watch error and latency trends, and collect early feedback for the next iteration.",
              deliverables: ["Production launch record", "First-week monitoring summary"],
              acceptanceCriteria: ["Production health checks stay green after launch.", "First-week metrics and feedback are reviewed."],
              dependsOn: ["task-5-2"],
              estimate: "S",
            },
          ],
        },
      ],
    },
    technicalLifecycle: {
      overview:
        "The technical lifecycle covers eight stages from discovery through iteration. Each stage has clear activities, deliverables, exit criteria, and owners so the team can move forward deliberately and revisit decisions with evidence.",
      phases: (["discovery", "planning", "design", "implementation", "testing", "release", "operations", "iteration"] as const).map(
        (stage, index) => ({ id: `lc-${index + 1}`, stage, ...buildLifecyclePhase(stage) }),
      ),
    },
    risks: [
      {
        id: "risk-1",
        risk: "Requirements drift during build, adding scope beyond the MVP boundaries.",
        impact: "high",
        likelihood: "medium",
        mitigation: "Freeze must-have stories for the release, route new ideas to the next iteration, and review scope in each phase exit.",
      },
      {
        id: "risk-2",
        risk: "Notification provider failures leave customers without timely status updates.",
        impact: "medium",
        likelihood: "medium",
        mitigation: "Queue delivery with bounded retries, show status in-app regardless of delivery, and alert on sustained failure rates.",
      },
      {
        id: "risk-3",
        risk: "Low early adoption reduces the quality of operational metrics and feedback.",
        impact: "medium",
        likelihood: "low",
        mitigation: "Recruit a small pilot group before launch, instrument the key events, and review first-week findings in the iteration stage.",
      },
    ],
  };
}

function buildIndonesianTemplateDocument(title: string, prompt: string): PrdDocumentV1 {
  const T = sanitizeDerived(title, "Produk Digital MVP", 60);
  const summaryTopic = sanitizeDerived(
    extractIntroBeforeClarifyingQuestions(prompt) || deriveSnippet(prompt),
    T,
    180,
  );
  const isBroiler = isChickenSalesPrompt(prompt) || /\b(peternakan|kandang|doc\b|pakan|panen)\b/i.test(prompt);
  const isPosyandu = isPosyanduPrompt(prompt);

  const actorPrimary = isBroiler ? "Peternak / Operator Kandang" : isPosyandu ? "Kader Posyandu" : "Pengguna Utama";
  const actorSecondary = isBroiler ? "Admin / Manajer Peternakan" : isPosyandu ? "Petugas Puskesmas" : "Admin Operasional";
  const coreEntity = isBroiler ? "SiklusKandang" : isPosyandu ? "KunjunganBalita" : "TransaksiUtama";
  const coreEntityDesc = isBroiler
    ? "Catatan siklus pemeliharaan ayam broiler dari persiapan kandang, DOC, pakan, obat/vitamin, pertumbuhan, hingga panen."
    : isPosyandu
      ? "Catatan kunjungan dan pemeriksaan tumbuh kembang balita, imunisasi, dan tindak lanjut."
      : "Catatan alur kerja utama yang dibuat, dipantau, dan diselesaikan melalui sistem.";

  const inScope = isBroiler
    ? [
        "Manajemen kandang, persiapan kandang, dan pencatatan pembelian DOC",
        "Pencatatan harian pakan, obat, vitamin, mortalitas, dan bobot ayam",
        "Monitoring pertumbuhan, estimasi FCR, dan pengingat jadwal vaksin",
        "Manajemen panen, penjualan ayam, dan riwayat pembayaran pembeli",
        "Dashboard ringkas dan laporan performa per siklus kandang untuk admin",
      ]
    : isPosyandu
      ? [
          "Registrasi dan profil balita serta data orang tua/wali",
          "Pencatatan kunjungan, berat/tinggi badan, imunisasi, dan vitamin",
          "Penjadwalan posyandu dan pengingat jadwal pemeriksaan berikutnya",
          "Pemantauan risiko stunting dan alur rujukan ke puskesmas",
          "Laporan rekap bulanan siap ekspor untuk petugas puskesmas",
        ]
      : [
          "Autentikasi akun, peran pengguna, dan proteksi akses data",
          "Formulir input dan pengelolaan alur kerja inti secara digital",
          "Pelacakan status secara real-time dengan riwayat aktivitas",
          "Antrean tinjauan admin dengan filter dan pembaruan status",
          "Notifikasi status penting dan laporan ringkas operasional",
        ];

  const outOfScope = [
    "Aplikasi native terpisah di luar cakupan platform MVP yang dipilih",
    "Otomasi analitik prediktif berbasis AI tingkat lanjut di rilis pertama",
    "Integrasi pihak ketiga yang belum disepakati pada tahap MVP",
  ];

  const idLifecycle = (
    [
      ["discovery", "Discovery", "Memvalidasi masalah lapangan, aktor utama, dan alur bisnis aktual sebelum mulai membangun."],
      ["planning", "Planning", "Menetapkan cakupan MVP, prioritas fitur, risiko utama, dan jadwal pengerjaan."],
      ["design", "Design", "Merancang alur layar, arsitektur sistem, model data, kontrak API, dan keamanan dasar."],
      ["implementation", "Implementation", "Membangun fitur MVP secara bertahap mengikuti urutan dependensi tugas."],
      ["testing", "Testing", "Memverifikasi fungsi inti, validasi data, keamanan akses, dan kinerja sistem."],
      ["release", "Release", "Meluncurkan aplikasi ke produksi dengan migrasi aman, monitoring, dan rencana rollback."],
      ["operations", "Operations", "Menjaga keandalan layanan, memantau error, dan menangani insiden operasional."],
      ["iteration", "Iteration", "Mengevaluasi metrik penggunaan dan memprioritaskan penyempurnaan rilis berikutnya."],
    ] as const
  ).map(([stage, name, purpose], index) => ({
    id: `lc-${index + 1}`,
    stage,
    name,
    purpose,
    activities: [
      `Melaksanakan kegiatan inti tahap ${name.toLowerCase()} bersama pemangku kepentingan`,
      `Mendokumentasikan keputusan dan temuan penting tahap ${name.toLowerCase()}`,
    ],
    deliverables: [
      `Ringkasan hasil tahap ${name.toLowerCase()}`,
      `Checklist verifikasi tahap ${name.toLowerCase()}`,
    ],
    exitCriteria: [
      `Seluruh target utama tahap ${name.toLowerCase()} telah ditinjau`,
      `Persetujuan lanjut ke tahap berikutnya sudah dicatat`,
    ],
    owners: ["Product Lead", "Engineering Lead"],
    tools: ["Dokumen PRD", "Papan tugas"],
  }));

  return {
    schemaVersion: PRD_SCHEMA_VERSION,
    meta: {
      title: T,
      oneLiner: `${T} mendigitalkan alur kerja utama secara terstruktur untuk ${actorPrimary.toLowerCase()} dan ${actorSecondary.toLowerCase()}.`,
      summary: `${T} adalah paket perencanaan MVP untuk kebutuhan: ${summaryTopic}. Dokumen ini mencakup ruang lingkup produk, persona, user story, kebutuhan fungsional dan non-fungsional, arsitektur teknis, diagram sequence dan flow, rencana build bertahap, siklus teknis delapan tahap, serta mitigasi risiko utama.`,
    },
    overview: {
      problemStatement: `Proses operasional masih banyak mengandalkan pencatatan manual yang tersebar, sehingga rawan salah hitung, sulit dipantau secara cepat oleh ${actorSecondary.toLowerCase()}, dan menyulitkan pengambilan keputusan berbasis data.`,
      proposedSolution: `${T} menyediakan ruang kerja digital terpadu bagi ${actorPrimary.toLowerCase()} untuk mencatat aktivitas harian secara cepat dan akurat, serta bagi ${actorSecondary.toLowerCase()} untuk memantau progres, memvalidasi data, dan menyusun laporan secara langsung.`,
      goals: [
        "Mempercepat pencatatan dan pelacakan alur kerja harian tanpa duplikasi data",
        "Memberikan visibilitas status dan laporan ringkas secara real-time",
        "Meminimalkan kesalahan input melalui validasi dan riwayat audit yang jelas",
        "Mengukur metrik keberhasilan produk dan keandalan layanan sejak hari pertama",
      ],
      nonGoals: [
        "Membangun seluruh fitur skala enterprise di luar prioritas MVP",
        "Mengganti seluruh sistem eksternal yang sudah berjalan tanpa tahap migrasi",
        "Menambahkan otomatisasi perangkat keras kompleks sebelum validasi operasional",
      ],
      assumptions: [
        "MVP dimulai dengan arsitektur web responsif yang mudah diakses dari desktop maupun perangkat mobile.",
        "Integrasi eksternal dan aturan khusus mengikuti jawaban klarifikasi pengguna pada tahap awal.",
        "Tahap rilis pertama difokuskan pada satu tim pilot untuk memvalidasi alur kerja inti.",
      ],
    },
    personas: [
      {
        id: "persona-1",
        name: actorPrimary,
        description: `Pengguna lapangan yang setiap hari mencatat data operasional dan menjalankan alur inti di ${T}.`,
        painPoints: [
          "Pencatatan manual memakan waktu dan mudah tercecer.",
          "Sulit memastikan data terbaru sudah tersimpan dan sesuai standar.",
        ],
        goals: [
          "Menginput aktivitas harian dengan cepat dan minim langkah.",
          "Melihat pengingat serta riwayat catatan sebelumnya dengan mudah.",
        ],
      },
      {
        id: "persona-2",
        name: actorSecondary,
        description: `Penanggung jawab pemantauan, validasi data, persetujuan, dan pelaporan operasional di ${T}.`,
        painPoints: [
          "Data dari lapangan terlambat direkap sehingga keputusan sering tertunda.",
          "Tidak ada satu tampilan terpusat untuk status, anomali, dan jejak audit.",
        ],
        goals: [
          "Memantau progres dan indikator utama dari satu dashboard.",
          "Menyusun laporan akurat dan menindaklanjuti kendala lebih cepat.",
        ],
      },
    ],
    scope: { inScope, outOfScope },
    userStories: [
      {
        id: "us-1",
        personaId: "persona-1",
        title: "Masuk ke aplikasi dengan aman",
        story: `Sebagai ${actorPrimary.toLowerCase()}, saya ingin masuk dengan akun terdaftar agar data operasional tetap aman.`,
        priority: "must",
        acceptanceCriteria: [
          "Pengguna terautentikasi dapat langsung membuka halaman kerja sesuai perannya.",
          "Permintaan tanpa sesi valid ditolak dan diarahkan ke halaman masuk.",
        ],
      },
      {
        id: "us-2",
        personaId: "persona-1",
        title: "Mencatat aktivitas inti",
        story: `Sebagai ${actorPrimary.toLowerCase()}, saya ingin menginput data utama dengan validasi jelas agar pencatatan akurat.`,
        priority: "must",
        acceptanceCriteria: [
          "Input tidak lengkap menampilkan pesan kesalahan yang spesifik per kolom.",
          "Data valid tersimpan beserta waktu pencatatan dan pembuatnya.",
        ],
      },
      {
        id: "us-3",
        personaId: "persona-1",
        title: "Memantau status dan riwayat",
        story: `Sebagai ${actorPrimary.toLowerCase()}, saya ingin melihat status terkini dan riwayat aktivitas agar mudah melakukan tindak lanjut.`,
        priority: "must",
        acceptanceCriteria: [
          "Halaman detail menampilkan riwayat perubahan secara kronologis.",
          "Status terkini tampil jelas dengan langkah berikutnya.",
        ],
      },
      {
        id: "us-4",
        personaId: "persona-2",
        title: "Mengelola daftar pemantauan",
        story: `Sebagai ${actorSecondary.toLowerCase()}, saya ingin memfilter dan meninjau seluruh catatan aktif agar bisa fokus pada prioritas.`,
        priority: "should",
        acceptanceCriteria: [
          "Daftar dapat difilter berdasarkan status dan periode.",
          "Ringkasan menampilkan jumlah item aktif dan item yang perlu perhatian.",
        ],
      },
      {
        id: "us-5",
        personaId: "persona-2",
        title: "Menyusun laporan ringkas",
        story: `Sebagai ${actorSecondary.toLowerCase()}, saya ingin melihat dan mengunduh rekap operasional agar pelaporan lebih cepat.`,
        priority: "should",
        acceptanceCriteria: [
          "Rekap menampilkan angka utama sesuai rentang tanggal yang dipilih.",
          "Data ekspor sesuai dengan tampilan yang dilihat di layar.",
        ],
      },
      {
        id: "us-6",
        personaId: "persona-1",
        title: "Menerima pengingat penting",
        story: `Sebagai ${actorPrimary.toLowerCase()}, saya ingin menerima notifikasi saat ada perubahan atau jadwal penting agar tidak terlewat.`,
        priority: "could",
        acceptanceCriteria: [
          "Perubahan status penting memicu satu notifikasi ke pengguna terkait.",
          "Kegagalan kirim diulang otomatis tanpa menggandakan pesan.",
        ],
      },
    ],
    functionalRequirements: [
      {
        id: "fr-1",
        title: "Autentikasi dan kontrol peran",
        description: "Sistem memverifikasi sesi pengguna dan membatasi akses fitur sesuai peran yang dimiliki.",
        priority: "must",
        acceptanceCriteria: [
          "Endpoint terlindungi mengembalikan 401 untuk permintaan tanpa sesi.",
          "Pengguna hanya dapat mengakses data yang sesuai kewenangannya.",
        ],
      },
      {
        id: "fr-2",
        title: "Pencatatan dan validasi data utama",
        description: "Sistem menerima input terstruktur, memvalidasi aturan bisnis di server, dan menyimpan transaksi beserta jejak audit.",
        priority: "must",
        acceptanceCriteria: [
          "Input tidak valid ditolak dengan kode error yang jelas tanpa menyimpan data parsial.",
          "Data valid tersimpan atomik bersama catatan riwayat awal.",
        ],
      },
      {
        id: "fr-3",
        title: "Pelacakan status dan riwayat",
        description: "Menampilkan progres terkini, transisi status yang diizinkan, serta log aktivitas kronologis.",
        priority: "must",
        acceptanceCriteria: [
          "Hanya transisi status valid yang diterima oleh API.",
          "Setiap perubahan status tercatat bersama aktor dan waktu perubahan.",
        ],
      },
      {
        id: "fr-4",
        title: "Dashboard dan filter admin",
        description: "Menyediakan ringkasan indikator utama serta pencarian dan filter bagi tim pengelola.",
        priority: "should",
        acceptanceCriteria: [
          "Query daftar mendukung paginasi dan filter status/periode.",
          "Akses dashboard dibatasi untuk peran pengelola.",
        ],
      },
      {
        id: "fr-5",
        title: "Notifikasi dan pengingat",
        description: "Mengirim pengingat atau pembaruan status melalui worker latar belakang dengan mekanisme coba ulang terbatas.",
        priority: "should",
        acceptanceCriteria: [
          "Pengiriman gagal sementara dicoba ulang otomatis.",
          "Status pengiriman dapat dipantau oleh admin.",
        ],
      },
      {
        id: "fr-6",
        title: "Laporan dan audit trail",
        description: "Menghasilkan rekap operasional periodik serta menjaga riwayat audit yang tidak bisa diubah.",
        priority: "could",
        acceptanceCriteria: [
          "Rekap sesuai dengan data transaksi tersimpan.",
          "Catatan audit selalu dirender sebagai teks aman.",
        ],
      },
    ],
    nonFunctionalRequirements: [
      {
        id: "nfr-1",
        category: "security",
        requirement: "Seluruh data dilindungi autentikasi sesi, otorisasi berbasis peran di server, dan transmisi terenkripsi.",
        target: "100% endpoint terlindungi memvalidasi sesi dan menolak akses lintas peran.",
      },
      {
        id: "nfr-2",
        category: "performance",
        requirement: "Halaman utama dan operasi API inti merespons cepat pada beban normal.",
        target: "Persentil ke-95 respons API di bawah 800 ms.",
      },
      {
        id: "nfr-3",
        category: "reliability",
        requirement: "Layanan tetap stabil dan pulih aman saat terjadi gangguan sementara.",
        target: "Ketersediaan minimal 99.5% per bulan dengan retry terbatas.",
      },
      {
        id: "nfr-4",
        category: "observability",
        requirement: "Error dan latensi tercatat tanpa membocorkan data sensitif atau kredensial.",
        target: "100% error API memiliki request id dan tampil di monitoring dalam 1 menit.",
      },
    ],
    successMetrics: [
      {
        name: "Tingkat adopsi pengguna",
        definition: "Persentase pengguna aktif yang menyelesaikan pencatatan inti pertama dalam 24 jam.",
        target: "70% dalam 24 jam",
        measurement: "Dihitung dari event aktivasi akun hingga transaksi pertama tersimpan.",
      },
      {
        name: "Waktu pencatatan",
        definition: "Rata-rata durasi dari membuka formulir hingga data berhasil disimpan.",
        target: "Median di bawah 3 menit",
        measurement: "Dilacak dari timestamp mulai input hingga konfirmasi sukses.",
      },
      {
        name: "Akurasi laporan",
        definition: "Persentase laporan periodik yang cocok dengan audit data lapangan.",
        target: "98% akurat per periode",
        measurement: "Dievaluasi setiap akhir siklus melalui rekonsiliasi sampel.",
      },
      {
        name: "Keandalan sistem",
        definition: "Persentase permintaan API inti yang berhasil tanpa error server.",
        target: "99.5% sukses per bulan",
        measurement: "Diambil dari metrik status respons API produksi.",
      },
    ],
    architecture: {
      overview:
        "Arsitektur MVP menggunakan aplikasi web responsif berbasis Next.js, layanan API bertipe dengan Express dan TypeScript, serta database PostgreSQL. Semua permintaan divalidasi di sisi server dan dicatat secara transaksional, dilengkapi worker ringan untuk notifikasi dan pengingat.",
      techStack: [
        { layer: "Web app", choice: "Next.js + React", reason: "Antarmuka cepat, responsif, dan mudah dikembangkan secara modular." },
        { layer: "API", choice: "Express + TypeScript", reason: "Validasi terpusat, logika bisnis terstruktur, dan aman secara tipe." },
        { layer: "Database", choice: "PostgreSQL + Drizzle ORM", reason: "Mendukung relasi data kuat, migrasi eksplisit, dan transaksi ACID." },
        { layer: "Auth", choice: "Clerk", reason: "Mengelola sesi dan login secara aman tanpa menyimpan kredensial manual." },
        { layer: "Hosting", choice: "Managed cloud single-origin", reason: "Menyederhanakan cookie sesi, keamanan header, dan deployment." },
      ],
      components: [
        {
          name: "Aplikasi Web",
          responsibility: "Menyediakan formulir pencatatan, tampilan status, dashboard admin, dan laporan.",
          interactsWith: ["Layanan API"],
        },
        {
          name: "Layanan API",
          responsibility: "Autentikasi, validasi skema, aturan bisnis, dan transaksi database.",
          interactsWith: ["PostgreSQL", "Worker Notifikasi"],
        },
        {
          name: "Worker Notifikasi",
          responsibility: "Menjalankan pengiriman pengingat asinkron dan mekanisme coba ulang.",
          interactsWith: ["PostgreSQL", "Layanan API"],
        },
      ],
      dataModel: [
        {
          entity: "Pengguna",
          description: "Akun terdaftar dengan peran operasional atau admin.",
          fields: [
            { name: "id", type: "uuid", notes: "Identifier utama." },
            { name: "email", type: "text", notes: "Alamat login unik." },
            { name: "role", type: "enum", notes: "Peran akses pengguna." },
            { name: "created_at", type: "timestamptz", notes: "Waktu dibuat." },
          ],
          relationships: ["Satu pengguna dapat mencatat banyak transaksi."],
        },
        {
          entity: coreEntity,
          description: coreEntityDesc,
          fields: [
            { name: "id", type: "uuid", notes: "Identifier utama." },
            { name: "owner_id", type: "uuid", notes: "Merujuk ke pengguna pencatat." },
            { name: "title", type: "text", notes: "Ringkasan catatan." },
            { name: "status", type: "enum", notes: "Status alur kerja terkini." },
            { name: "created_at", type: "timestamptz", notes: "Waktu pencatatan." },
          ],
          relationships: ["Dimiliki satu pengguna dan memiliki banyak log status."],
        },
        {
          entity: "LogStatus",
          description: "Riwayat perubahan status yang bersifat permanen untuk audit.",
          fields: [
            { name: "id", type: "uuid", notes: "Identifier utama." },
            { name: "record_id", type: "uuid", notes: "Merujuk ke catatan induk." },
            { name: "status", type: "enum", notes: "Status baru setelah perubahan." },
            { name: "note", type: "text", notes: "Catatan singkat perubahan." },
            { name: "created_at", type: "timestamptz", notes: "Waktu kejadian." },
          ],
          relationships: ["Setiap log status terhubung ke satu catatan utama."],
        },
      ],
      apiEndpoints: [
        { method: "GET", path: "/api/v1/health", purpose: "Mengecek status layanan dan konektivitas database.", auth: "public" },
        { method: "POST", path: "/api/v1/records", purpose: "Memvalidasi dan menyimpan catatan operasional baru.", auth: "required" },
        { method: "GET", path: "/api/v1/records", purpose: "Menampilkan daftar catatan sesuai peran dan filter.", auth: "required" },
        { method: "GET", path: "/api/v1/records/:id", purpose: "Menampilkan detail catatan beserta riwayat status.", auth: "required" },
        { method: "PATCH", path: "/api/v1/records/:id/status", purpose: "Memperbarui status secara tervalidasi dan mencatat audit.", auth: "required" },
        { method: "GET", path: "/api/v1/reports/summary", purpose: "Mengambil ringkasan indikator operasional.", auth: "required" },
      ],
      securityNotes: [
        "Semua route terlindungi memeriksa sesi valid dan hak akses peran di server.",
        "Permintaan mutasi menolak properti tidak dikenal dan memeriksa origin.",
        "Log server hanya mencatat request id dan status kode tanpa data sensitif.",
      ],
      deploymentNotes: [
        "Jalankan migrasi database sebelum rilis versi aplikasi terbaru.",
        "Aktifkan HTTPS, cookie aman, dan pemantauan health check otomatis.",
      ],
    },
    sequenceDiagrams: [
      {
        id: "seq-1",
        title: "Pencatatan dan validasi data utama",
        description: `${actorPrimary} menginput data melalui aplikasi web hingga tersimpan dan tampil pada status terkini.`,
        participants: [
          { id: "operator", name: actorPrimary, kind: "actor" },
          { id: "web", name: "Web App", kind: "client" },
          { id: "api", name: "API Service", kind: "service" },
          { id: "db", name: "PostgreSQL", kind: "database" },
        ],
        steps: [
          { kind: "message", from: "operator", to: "web", label: "Isi dan kirim data", style: "sync" },
          { kind: "message", from: "web", to: "api", label: "POST /api/v1/records", style: "sync" },
          { kind: "message", from: "api", to: "db", label: "Simpan catatan dan log awal", style: "sync" },
          {
            kind: "alt",
            label: "Hasil validasi",
            branches: [
              {
                condition: "data valid",
                steps: [
                  { kind: "message", from: "api", to: "web", label: "201 berhasil disimpan", style: "return" },
                  { kind: "message", from: "web", to: "operator", label: "Tampilkan konfirmasi", style: "return" },
                ],
              },
              {
                condition: "data tidak valid",
                steps: [
                  { kind: "message", from: "api", to: "web", label: "422 detail error kolom", style: "return" },
                  { kind: "message", from: "web", to: "operator", label: "Tampilkan panduan perbaikan", style: "return" },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "seq-2",
        title: "Tinjauan admin dan notifikasi",
        description: `${actorSecondary} memperbarui status dan memicu notifikasi asinkron.`,
        participants: [
          { id: "admin", name: actorSecondary, kind: "actor" },
          { id: "api", name: "API Service", kind: "service" },
          { id: "worker", name: "Worker Notifikasi", kind: "service" },
        ],
        steps: [
          { kind: "message", from: "admin", to: "api", label: "PATCH status catatan", style: "sync" },
          { kind: "message", from: "api", to: "worker", label: "Antrekan notifikasi", style: "async" },
          { kind: "message", from: "worker", to: "api", label: "Status pengiriman", style: "return" },
        ],
      },
    ],
    flowDiagrams: [
      {
        id: "flow-1",
        title: "Alur pencatatan pengguna",
        description: `Langkah utama ${actorPrimary.toLowerCase()} dari membuka form hingga konfirmasi tersimpan.`,
        kind: "user_journey" as FlowDiagramKind,
        document: {
          schemaVersion: 1,
          nodes: [
            { id: "n1", type: "trigger", position: { x: 0, y: 0 }, data: { title: "Buka form pencatatan", subtitle: "Mulai", description: "Pengguna membuka halaman input untuk memulai catatan baru." } },
            { id: "n2", type: "action", position: { x: 0, y: 0 }, data: { title: "Isi data operasional", subtitle: "Input", description: "Pengguna melengkapi kolom wajib sesuai aktivitas yang dilakukan." } },
            { id: "n3", type: "decision", position: { x: 0, y: 0 }, data: { title: "Data valid?", subtitle: "Validasi", description: "Sistem memeriksa kelengkapan dan aturan bisnis sebelum menyimpan.", outputs: [{ key: "true", label: "Ya" }, { key: "false", label: "Tidak" }] } },
            { id: "n4", type: "action", position: { x: 0, y: 0 }, data: { title: "Simpan & tampilkan status", subtitle: "Sukses", description: "Catatan tersimpan ke database dan pengguna melihat ringkasan terbaru." } },
            { id: "n5", type: "notification", position: { x: 0, y: 0 }, data: { title: "Tampilkan perbaikan input", subtitle: "Koreksi", description: "Sistem menyoroti kolom yang belum sesuai agar pengguna bisa memperbaiki." } },
          ],
          edges: [
            { id: "e1", source: "n1", target: "n2" },
            { id: "e2", source: "n2", target: "n3" },
            { id: "e3", source: "n3", target: "n4", sourceHandle: "true" },
            { id: "e4", source: "n3", target: "n5", sourceHandle: "false" },
          ],
        },
      },
      {
        id: "flow-2",
        title: "Alur pemrosesan sistem",
        description: "Pemrosesan server mulai dari autentikasi, validasi, hingga tindak lanjut admin.",
        kind: "system_flow" as FlowDiagramKind,
        document: {
          schemaVersion: 1,
          nodes: [
            { id: "s1", type: "trigger", position: { x: 0, y: 0 }, data: { title: "Request masuk ke API", subtitle: "Event", description: "Aplikasi web mengirimkan payload catatan baru ke layanan API." } },
            { id: "s2", type: "action", position: { x: 0, y: 0 }, data: { title: "Verifikasi sesi & aturan", subtitle: "Otorisasi", description: "API memvalidasi sesi pengguna, peran akses, serta format input." } },
            { id: "s3", type: "decision", position: { x: 0, y: 0 }, data: { title: "Perlu tinjauan admin?", subtitle: "Keputusan", description: "Menentukan apakah data langsung selesai atau masuk antrean tinjauan.", outputs: [{ key: "true", label: "Perlu" }, { key: "false", label: "Langsung" }] } },
            { id: "s4", type: "action", position: { x: 0, y: 0 }, data: { title: "Masuk antrean admin", subtitle: "Review", description: "Data muncul di dashboard admin untuk diperiksa dan disetujui." } },
            { id: "s5", type: "action", position: { x: 0, y: 0 }, data: { title: "Tandai aktif di ringkasan", subtitle: "Selesai", description: "Data langsung diperhitungkan pada laporan ringkas operasional." } },
          ],
          edges: [
            { id: "se1", source: "s1", target: "s2" },
            { id: "se2", source: "s2", target: "s3" },
            { id: "se3", source: "s3", target: "s4", sourceHandle: "true" },
            { id: "se4", source: "s3", target: "s5", sourceHandle: "false" },
          ],
        },
      },
    ],
    implementationPlan: {
      overview:
        "Implementasi dibagi menjadi lima fase terurut: fondasi, alur inti, dashboard & pelaporan, penguatan kualitas, dan peluncuran. Setiap fase menghasilkan increment yang bisa diuji dan memiliki kriteria penerimaan yang jelas.",
      phases: [
        {
          id: "impl-1",
          title: "Fondasi",
          goal: "Menyiapkan struktur proyek, database, migrasi, dan autentikasi pengguna.",
          tasks: [
            { id: "task-1-1", title: "Inisialisasi repositori dan konfigurasi", description: "Menyiapkan struktur monorepo, aturan lint, TypeScript, dan skrip pengembangan lokal.", deliverables: ["Struktur proyek siap pakai", "Konfigurasi TypeScript dan lint"], acceptanceCriteria: ["Instalasi dan typecheck berjalan tanpa error."], commands: ["pnpm install", "pnpm typecheck"], estimate: "S" },
            { id: "task-1-2", title: "Rancang skema database dan migrasi", description: "Membuat tabel pengguna, catatan inti, dan log status beserta indeks dan constraint.", deliverables: ["Skema database", "File migrasi awal"], acceptanceCriteria: ["Migrasi berjalan bersih pada database kosong."], dependsOn: ["task-1-1"], estimate: "M" },
            { id: "task-1-3", title: "Integrasi autentikasi dan peran", description: "Menghubungkan penyedia login serta middleware proteksi halaman dan API sesuai peran.", deliverables: ["Alur login & logout", "Guard otorisasi"], acceptanceCriteria: ["Endpoint terlindungi menolak permintaan tanpa sesi."], dependsOn: ["task-1-1"], estimate: "M" },
          ],
        },
        {
          id: "impl-2",
          title: "Alur Inti",
          goal: "Menyelesaikan alur pencatatan, validasi, dan pelacakan riwayat dari ujung ke ujung.",
          tasks: [
            { id: "task-2-1", title: "Bangun API pencatatan utama", description: "Implementasi endpoint create, list, detail, dan update status dengan validasi ketat.", deliverables: ["Endpoint API utama", "Skema validasi input"], acceptanceCriteria: ["Data tersimpan atomik bersama log status."], dependsOn: ["task-1-2"], estimate: "M" },
            { id: "task-2-2", title: "Bangun antarmuka input lapangan", description: "Membuat formulir responsif yang mudah dipakai dengan umpan balik validasi per kolom.", deliverables: ["Halaman input data", "State sukses dan error"], acceptanceCriteria: ["Pengguna dapat menyimpan catatan dari perangkat mobile/web."], dependsOn: ["task-2-1"], estimate: "M" },
            { id: "task-2-3", title: "Tambahkan tampilan riwayat dan status", description: "Menampilkan timeline status kronologis pada halaman detail catatan.", deliverables: ["Komponen timeline", "Halaman detail"], acceptanceCriteria: ["Urutan waktu dan teks catatan aman ditampilkan."], dependsOn: ["task-2-2"], estimate: "S" },
          ],
        },
        {
          id: "impl-3",
          title: "Dashboard & Notifikasi",
          goal: "Memberi admin tampilan pemantauan terpusat, laporan ringkas, dan pengingat otomatis.",
          tasks: [
            { id: "task-3-1", title: "Buat dashboard pemantauan admin", description: "Menyajikan daftar aktif dengan filter status, periode, serta ringkasan metrik.", deliverables: ["Halaman dashboard admin", "API filter dan ringkasan"], acceptanceCriteria: ["Hanya peran admin yang bisa membuka dashboard."], dependsOn: ["task-2-1"], estimate: "M" },
            { id: "task-3-2", title: "Tambahkan laporan ringkas operasional", description: "Membuat rekap periodik berdasarkan rentang tanggal dengan hasil akurat.", deliverables: ["Halaman laporan", "Endpoint summary"], acceptanceCriteria: ["Angka rekap cocok dengan data database."], dependsOn: ["task-3-1"], estimate: "M" },
            { id: "task-3-3", title: "Siapkan notifikasi asinkron", description: "Menjalankan worker pengingat dengan mekanisme retry terbatas dan logging aman.", deliverables: ["Worker notifikasi", "Catatan status kirim"], acceptanceCriteria: ["Gangguan sementara diulang otomatis tanpa duplikasi."], dependsOn: ["task-3-1"], estimate: "M" },
          ],
        },
        {
          id: "impl-4",
          title: "Penguatan Kualitas",
          goal: "Memastikan aplikasi aman, cepat, dan teruji sebelum rilis.",
          tasks: [
            { id: "task-4-1", title: "Tambahkan pengujian otomatis", description: "Menulis tes unit dan integrasi untuk autentikasi, input utama, dan transisi status.", deliverables: ["Suite pengujian otomatis"], acceptanceCriteria: ["Seluruh alur kritis lolos pengujian."], dependsOn: ["task-2-3", "task-3-2"], estimate: "M" },
            { id: "task-4-2", title: "Audit keamanan dan akses", description: "Memeriksa validasi input, otorisasi peran, proteksi origin, dan redaksi log.", deliverables: ["Checklist keamanan selesai"], acceptanceCriteria: ["Tidak ada celah akses lintas peran."], dependsOn: ["task-4-1"], estimate: "S" },
          ],
        },
        {
          id: "impl-5",
          title: "Peluncuran",
          goal: "Rilis produksi terkontrol dengan monitoring aktif dan uji pengguna awal.",
          tasks: [
            { id: "task-5-1", title: "Siapkan staging dan UAT", description: "Menjalankan uji coba bersama kelompok pilot untuk memverifikasi alur nyata.", deliverables: ["Laporan UAT", "Checklist rilis"], acceptanceCriteria: ["Seluruh user story must-have disetujui."], dependsOn: ["task-4-2"], estimate: "S" },
            { id: "task-5-2", title: "Deploy produksi dan monitoring", description: "Meluncurkan build produksi, memantau metrik minggu pertama, dan mengumpulkan masukan.", deliverables: ["Rilis produksi aktif", "Ringkasan monitoring minggu pertama"], acceptanceCriteria: ["Health check hijau dan alert aktif."], dependsOn: ["task-5-1"], estimate: "S" },
          ],
        },
      ],
    },
    technicalLifecycle: {
      overview:
        "Siklus teknis mencakup delapan tahap berurutan dari discovery hingga iteration dengan kriteria keluar dan penanggung jawab yang jelas.",
      phases: idLifecycle,
    },
    risks: [
      {
        id: "risk-1",
        risk: "Perubahan ruang lingkup selama pengembangan membuat rilis MVP mundur.",
        impact: "high",
        likelihood: "medium",
        mitigation: "Bekukan fitur must-have untuk rilis pertama dan pindahkan ide tambahan ke iterasi berikutnya.",
      },
      {
        id: "risk-2",
        risk: "Adopsi lapangan lambat bila formulir terlalu rumit untuk penggunaan harian.",
        impact: "medium",
        likelihood: "medium",
        mitigation: "Sederhanakan input utama, uji dengan pengguna awal, dan sediakan nilai default cerdas.",
      },
      {
        id: "risk-3",
        risk: "Kualitas data kurang konsisten akibat koneksi lemah atau kesalahan input manual.",
        impact: "medium",
        likelihood: "low",
        mitigation: "Terapkan validasi server yang jelas serta riwayat audit untuk memudahkan koreksi.",
      },
    ],
  };
}

export function buildMockPrdDocument(input: {
  prompt: string;
  currentDocument: PrdDocumentV1 | null;
  projectTitle: string;
}): PrdDocumentV1 {
  const snippet = deriveSnippet(input.prompt);
  if (!input.currentDocument) {
    const title = deriveProjectTitle(input.prompt, input.projectTitle);
    return isIndonesianPrompt(input.prompt)
      ? buildIndonesianTemplateDocument(title, input.prompt)
      : buildTemplateDocument(title, input.prompt);
  }

  const document = JSON.parse(JSON.stringify(input.currentDocument)) as PrdDocumentV1;
  const ids = collectIds(document);

  // Requirement change or addition
  if (document.functionalRequirements.length < 12) {
    const id = nextId("fr-extra", ids);
    document.functionalRequirements.push({
      id,
      title: `Support ${snippet}`.slice(0, 100),
      description: `Adds the requested capability: ${snippet}. Deliver it with validation, clear user feedback, and auditable state changes for the MVP.`.slice(0, 500),
      priority: "should",
      acceptanceCriteria: ["The requested behavior works end to end and is covered by an automated test."],
    });
  } else {
    const target = document.functionalRequirements[document.functionalRequirements.length - 1];
    target.description = `Extends the existing requirement to handle: ${snippet}. Keep validation and clear feedback consistent with current behavior.`.slice(0, 500);
  }

  // Build-plan task addition or update
  let totalTasks = document.implementationPlan.phases.reduce((sum, phase) => sum + phase.tasks.length, 0);
  const phase = document.implementationPlan.phases[document.implementationPlan.phases.length - 1];
  if (totalTasks < 30 && phase.tasks.length < 6) {
    const taskId = nextId("task-extra", ids);
    const previous = phase.tasks[phase.tasks.length - 1];
    phase.tasks.push({
      id: taskId,
      title: `Implement ${snippet}`.slice(0, 100),
      description: `Build and verify the requested change: ${snippet}. Include implementation notes, automated checks, and a review-ready summary for the team.`.slice(0, 500),
      deliverables: ["Working implementation and tests for the requested change."],
      acceptanceCriteria: ["The change meets its acceptance criteria and passes the full regression suite."],
      ...(previous ? { dependsOn: [previous.id] } : {}),
      estimate: "M",
    });
    totalTasks += 1;
  } else if (phase.tasks.length > 0) {
    const previous = phase.tasks[phase.tasks.length - 1];
    previous.description = `Extends the existing task to cover: ${snippet}. Verify the change with automated checks and a short review summary.`.slice(0, 500);
  }

  // Risk addition or update
  if (document.risks.length < 6) {
    const riskId = nextId("risk-extra", ids);
    document.risks.push({
      id: riskId,
      risk: `Scope grows while integrating ${snippet}`.slice(0, 240),
      impact: "medium",
      likelihood: "medium",
      mitigation: "Keep the change limited to the requested outcome, review it against MVP non-goals, and verify with automated tests before release.",
    });
  } else if (document.risks.length > 0) {
    const target = document.risks[document.risks.length - 1];
    target.mitigation = `${target.mitigation} Review the ${snippet} change against MVP non-goals before release.`.slice(0, 300);
  }

  return document;
}

export type MockPrdTurnResult =
  | { mode: "question"; text: string }
  | { mode: "questions"; text: string; clarifying: AskClarifyingQuestionsInput }
  | { mode: "tool"; text: string; summary: string; document: PrdDocumentV1 };

function isQuestionPrompt(prompt: string): boolean {
  return /\?\s*$/.test(prompt);
}

function isVagueInitialPrompt(prompt: string): boolean {
  const trimmed = prompt.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.length < 8) return true;
  return /^(hi|hello|hey|help|test)[!?. ]*$/.test(trimmed);
}

function isClarificationAnswerPrompt(prompt: string): boolean {
  return /^\s*Clarification answers:/i.test(prompt);
}

function mockOption(label: string, recommended = false): PrdClarifyingQuestionOption {
  return recommended ? { label, recommended: true } : { label };
}

function isIndonesianPrompt(prompt: string): boolean {
  return /\b(buatkan|bikin|buat|aplikasi|untuk|dengan|yang|saya|aku|kamu|dan|penjualan|ayam|posyandu|kader|balita|puskesmas|pasien|obat|kesehatan|pelanggan|stok|pemesanan|pembayaran|pengiriman|laporan|pengguna|apakah|berapa|siapa|ukuran|tim|integrasi|aturan|lokal|beragama|halal|keduanya|ketiganya|lewati|lanjut)\b/i.test(
    prompt,
  );
}

function isPosyanduPrompt(prompt: string): boolean {
  return /\b(posyandu|puskesmas|balita|stunting|kader|imunisasi|tumbuh kembang)\b/i.test(prompt);
}

function isChickenSalesPrompt(prompt: string): boolean {
  return /\b(ayam|broiler|poultry|chicken|unggas|penjualan ayam|jual ayam)\b/i.test(prompt);
}

function buildMockClarifyingQuestions(prompt: string): PrdClarifyingQuestion[] {
  const indonesian = isIndonesianPrompt(prompt);

  if (isPosyanduPrompt(prompt)) {
    return indonesian
      ? [
          {
            question: "Siapa yang paling banyak pakai aplikasi posyandu ini?",
            options: [
              mockOption("Kader posyandu", true),
              mockOption("Ibu atau orang tua balita"),
              mockOption("Petugas puskesmas"),
              mockOption("Ketiganya"),
            ],
          },
          {
            question: "Apakah Anda ingin mendukung web, mobile, atau keduanya sebagai platform utama?",
            options: [
              mockOption("Web responsif (mudah diakses tanpa install)", true),
              mockOption("Aplikasi mobile Android untuk kader"),
              mockOption("Web dan mobile sekaligus"),
              mockOption("PWA offline-first untuk area sinyal lemah"),
            ],
          },
          {
            question: "Apakah ada integrasi khusus yang diperlukan pada rilis pertama?",
            options: [
              mockOption("Belum ada — buat MVP mandiri dulu", true),
              mockOption("Integrasi laporan ke puskesmas atau SIMKES"),
              mockOption("Notifikasi dan pengingat jadwal lewat WhatsApp"),
              mockOption("Integrasi IoT timbangan digital atau alat ukur"),
            ],
          },
          {
            question: "Berapa ukuran tim yang akan mengembangkan MVP ini?",
            options: [
              mockOption("Tim kecil (1–3 developer)", true),
              mockOption("Tim menengah (4–6 developer)"),
              mockOption("Solo developer / prototipe cepat"),
              mockOption("Tim lintas fungsi dengan QA dan DevOps khusus"),
            ],
          },
          {
            question: "Apakah ada peraturan khusus (lokal, kesehatan, atau penggunaan obat/vitamin) yang wajib dipatuhi?",
            options: [
              mockOption("Standar pelaporan posyandu & privasi data balita", true),
              mockOption("Aturan Kemenkes terkait imunisasi, gizi, dan obat"),
              mockOption("Pelaporan stunting tingkat desa/kabupaten"),
              mockOption("Belum ada regulasi khusus tambahan"),
            ],
          },
        ]
      : [
          {
            question: "Who will use the posyandu app most in the first release?",
            options: [
              mockOption("Posyandu cadres", true),
              mockOption("Parents of toddlers"),
              mockOption("Puskesmas staff"),
              mockOption("All three groups"),
            ],
          },
          {
            question: "Do you want to support web, mobile, or both as the primary platform?",
            options: [
              mockOption("Responsive web app", true),
              mockOption("Android app for cadres"),
              mockOption("Both web and mobile"),
              mockOption("Offline-first progressive web app"),
            ],
          },
          {
            question: "Are there any special integrations needed for the MVP?",
            options: [
              mockOption("None yet — standalone MVP", true),
              mockOption("Puskesmas or SIMKES reporting integration"),
              mockOption("WhatsApp schedule reminders"),
              mockOption("IoT digital scale or measurement sensors"),
            ],
          },
          {
            question: "How large is the team building the MVP?",
            options: [
              mockOption("Small team (1–3 developers)", true),
              mockOption("Medium team (4–6 developers)"),
              mockOption("Solo developer / rapid prototype"),
              mockOption("Cross-functional team with dedicated QA/DevOps"),
            ],
          },
          {
            question: "Are there local, health, or medication regulations the MVP must follow?",
            options: [
              mockOption("Posyandu reporting standards and child-data privacy", true),
              mockOption("Health ministry rules for immunization and vitamins"),
              mockOption("Regional stunting reporting compliance"),
              mockOption("No extra regulatory constraints yet"),
            ],
          },
        ];
  }

  if (isChickenSalesPrompt(prompt)) {
    return indonesian
      ? [
          {
            question: "Apakah Anda ingin mendukung web, mobile, atau keduanya sebagai platform utama?",
            options: [
              mockOption("Web responsif", true),
              mockOption("Aplikasi mobile Android"),
              mockOption("Web dan mobile sekaligus"),
              mockOption("Web plus tautan pemesanan WhatsApp"),
            ],
          },
          {
            question: "Untuk penjualan ayam, apakah Anda membutuhkan modifikasi prosedur order-to-cash?",
            options: [
              mockOption("Pesanan, pembayaran, dan pengiriman standar", true),
              mockOption("Integrasi dengan sistem pengiriman atau kurir"),
              mockOption("Integrasi dengan marketplace online"),
              mockOption("Penjualan grosir dengan invoice & tempo pembayaran"),
            ],
          },
          {
            question: "Apakah ada integrasi khusus yang diperlukan (misalnya akuntansi, IoT sensor, atau ERP)?",
            options: [
              mockOption("Belum ada — catat manual dulu di MVP", true),
              mockOption("Sistem akuntansi atau invoicing"),
              mockOption("IoT sensor kandang/suhu atau timbangan digital"),
              mockOption("Sistem ERP atau manajemen stok gudang"),
            ],
          },
          {
            question: "Berapa ukuran tim yang akan mengembangkan MVP ini?",
            options: [
              mockOption("Tim kecil (1–3 developer)", true),
              mockOption("Tim menengah (4–6 developer)"),
              mockOption("Solo developer"),
              mockOption("Tim penuh dengan QA & DevOps"),
            ],
          },
          {
            question: "Apakah ada peraturan khusus (beragama/halal, lokal, kesehatan, atau obat ternak) yang harus dipatuhi?",
            options: [
              mockOption("Sertifikasi halal & standar kebersihan pangan lokal", true),
              mockOption("Pencatatan kesehatan ternak & penggunaan obat/vaksin"),
              mockOption("Keduanya (halal dan manajemen kesehatan ternak)"),
              mockOption("Belum ada regulasi khusus tambahan"),
            ],
          },
        ]
      : [
          {
            question: "Do you want to support web, mobile, or both as the primary platform?",
            options: [
              mockOption("Responsive web app", true),
              mockOption("Android mobile app"),
              mockOption("Both web and mobile"),
              mockOption("Web plus WhatsApp ordering links"),
            ],
          },
          {
            question: "For chicken sales, do you need modifications to the order-to-cash process?",
            options: [
              mockOption("Standard order, payment, and delivery", true),
              mockOption("Delivery/courier system integration"),
              mockOption("Marketplace integration"),
              mockOption("Wholesale invoicing and payment terms"),
            ],
          },
          {
            question: "Are any special integrations required (accounting, IoT sensors, or ERP)?",
            options: [
              mockOption("None yet — manage manually in MVP", true),
              mockOption("Accounting or invoicing software"),
              mockOption("IoT barn sensors or digital scales"),
              mockOption("ERP or warehouse inventory system"),
            ],
          },
          {
            question: "How large is the team building the MVP?",
            options: [
              mockOption("Small team (1–3 developers)", true),
              mockOption("Medium team (4–6 developers)"),
              mockOption("Solo developer"),
              mockOption("Full cross-functional team"),
            ],
          },
          {
            question: "Are there religious, local, or health/medication regulations to comply with?",
            options: [
              mockOption("Halal certification & local food safety standards", true),
              mockOption("Flock health & medication/vaccine compliance records"),
              mockOption("Both halal and flock health compliance"),
              mockOption("No extra regulatory constraints yet"),
            ],
          },
        ];
  }

  if (indonesian) {
    return [
      {
        question: "Siapa yang akan paling sering memakai aplikasi ini?",
        options: [
          mockOption("Staf operasional atau petugas lapangan", true),
          mockOption("Pelanggan atau pengguna akhir"),
          mockOption("Manajer dan supervisor"),
          mockOption("Semua kelompok sejak rilis pertama"),
        ],
      },
      {
        question: "Apakah Anda ingin mendukung web, mobile, atau keduanya sebagai platform utama?",
        options: [
          mockOption("Aplikasi web responsif", true),
          mockOption("Aplikasi mobile Android dan iOS"),
          mockOption("Web dan mobile sekaligus"),
          mockOption("PWA yang ramah mobile dan offline"),
        ],
      },
      {
        question: "Apakah ada integrasi khusus yang diperlukan pada MVP?",
        options: [
          mockOption("Belum ada — buat MVP mandiri dulu", true),
          mockOption("Sistem akuntansi atau pembayaran online"),
          mockOption("ERP, marketplace, atau layanan pengiriman"),
          mockOption("IoT sensor atau perangkat lapangan"),
        ],
      },
      {
        question: "Berapa ukuran tim yang akan mengembangkan MVP ini?",
        options: [
          mockOption("Tim kecil (1–3 developer)", true),
          mockOption("Tim menengah (4–6 developer)"),
          mockOption("Solo developer"),
          mockOption("Tim lintas fungsi lengkap"),
        ],
      },
      {
        question: "Apakah ada peraturan khusus (beragama, lokal, atau kepatuhan industri) yang harus dipatuhi?",
        options: [
          mockOption("Standar privasi data dan keamanan dasar", true),
          mockOption("Aturan lokal atau regulasi sektor kesehatan/keuangan"),
          mockOption("Standar kepatuhan khusus atau sertifikasi halal"),
          mockOption("Belum ada regulasi khusus tambahan"),
        ],
      },
    ];
  }

  return [
    {
      question: "Who will use this product most in day-to-day work?",
      options: [
        mockOption("Frontline staff / operators", true),
        mockOption("End customers or beneficiaries"),
        mockOption("Managers and supervisors"),
        mockOption("All of these from day one"),
      ],
    },
    {
      question: "Do you want to support web, mobile, or both as the primary platform?",
      options: [
        mockOption("Responsive web app", true),
        mockOption("Native mobile apps (iOS and Android)"),
        mockOption("Both web and mobile"),
        mockOption("Mobile-first progressive web app"),
      ],
    },
    {
      question: "Are any special integrations required for the MVP?",
      options: [
        mockOption("None yet — build a standalone MVP", true),
        mockOption("Accounting or payment gateway"),
        mockOption("ERP, marketplace, or delivery system"),
        mockOption("IoT sensors or external hardware"),
      ],
    },
    {
      question: "How large is the team building the MVP?",
      options: [
        mockOption("Small team (1–3 developers)", true),
        mockOption("Medium team (4–6 developers)"),
        mockOption("Solo developer"),
        mockOption("Cross-functional team with QA & DevOps"),
      ],
    },
    {
      question: "Are there any local, religious, or industry regulations the MVP must follow?",
      options: [
        mockOption("Standard data privacy and security baseline", true),
        mockOption("Local health, finance, or government reporting rules"),
        mockOption("Halal or specialized compliance requirements"),
        mockOption("No extra regulatory constraints yet"),
      ],
    },
  ];
}

function applyMockClarificationAnswers(
  document: PrdDocumentV1,
  prompt: string,
  indonesian: boolean,
): void {
  const parsed = parsePrdClarificationAnswersMessage(prompt);
  if (!parsed) return;

  const assumptions = [...(document.overview.assumptions ?? [])];
  const inScope = [...document.scope.inScope];
  const highlightedDecisions: string[] = [];

  for (const item of parsed) {
    const answerText =
      item.kind === "skipped"
        ? indonesian
          ? "Dilewati; gunakan default MVP yang direkomendasikan."
          : "Skipped; use the recommended MVP default."
        : item.answer;
    if (item.kind !== "skipped" && item.answer) {
      highlightedDecisions.push(item.answer);
      const scopeEntry = sanitizeDerived(
        indonesian ? `Dukungan pilihan: ${item.answer}` : `Selected choice: ${item.answer}`,
        item.answer,
        140,
      );
      if (inScope.length < 10 && !inScope.includes(scopeEntry)) {
        inScope.push(scopeEntry);
      }
    }
    const assumption = sanitizeDerived(
      `${indonesian ? "Klarifikasi" : "Clarified"}: ${item.question} — ${answerText}`,
      indonesian ? "Keputusan produk berdasarkan jawaban pengguna." : "Clarified requirement from the user's answers.",
      180,
    );
    if (!assumptions.includes(assumption)) assumptions.push(assumption);
  }

  document.overview.assumptions = assumptions.slice(0, 6);
  document.scope.inScope = inScope.slice(0, 10);
  if (highlightedDecisions.length > 0) {
    const addition = indonesian
      ? ` Keputusan utama yang dipilih pengguna mencakup: ${highlightedDecisions.slice(0, 4).join(", ")}.`
      : ` Key user-selected decisions include: ${highlightedDecisions.slice(0, 4).join(", ")}.`;
    document.overview.proposedSolution = `${document.overview.proposedSolution}${addition}`.slice(0, 1200);
  }
}

export function buildMockPrdTurn(input: {
  prompt: string;
  currentDocument: PrdDocumentV1 | null;
  projectTitle: string;
  history?: Array<{
    role: "user" | "assistant";
    content: string;
    askedClarifyingQuestions?: boolean;
  }>;
}): MockPrdTurnResult {
  const prompt = input.prompt.trim();
  const indonesian = isIndonesianPrompt(prompt);

  if (input.currentDocument) {
    if (isQuestionPrompt(prompt)) {
      return {
        mode: "question",
        text: indonesian
          ? "Dokumen saat ini sudah mencakup ruang lingkup produk, arsitektur, diagram, dan rencana pengerjaan di panel baca. Jika ingin mengubah sesuatu, sebutkan perubahannya dan saya akan siapkan proposal revisi yang bisa Anda terapkan."
          : "The current document already covers the product scope, architecture, and delivery plan in the reader. If you want a concrete revision, describe what should change and I will prepare a reviewable proposal for you to apply.",
      };
    }
    const document = buildMockPrdDocument(input);
    const snippet = deriveSnippet(prompt);
    return {
      mode: "tool",
      text: indonesian
        ? `Saya sudah menyiapkan proposal revisi untuk "${snippet}". Silakan tinjau ringkasannya lalu terapkan jika sudah sesuai.`
        : `I've prepared a revised planning package for "${snippet}". Review the summary and apply it if it matches your intent.`,
      summary: indonesian
        ? `Memperbarui rencana untuk: ${snippet}. Menambahkan kebutuhan fungsional, tugas implementasi, dan risiko dengan tetap menjaga bagian lain.`.slice(0, 600)
        : `Updates the plan to address: ${snippet}. Adds a functional requirement, build task, and risk while preserving the existing document.`.slice(0, 600),
      document,
    };
  }

  if (isVagueInitialPrompt(prompt)) {
    return {
      mode: "question",
      text: indonesian
        ? "Produk apa yang ingin Anda rencanakan? Ceritakan pengguna utama, alur inti, dan fitur wajibnya agar saya bisa menyiapkan pertanyaan klarifikasi dan menyusun PRD lengkap."
        : "What product would you like to plan? Share the audience, the core workflow, and the must-have features so I can ask quick clarifying questions and draft the complete PRD.",
    };
  }

  const history = input.history ?? [];
  const clarificationWasAsked = history.some(
    (message) =>
      message.askedClarifyingQuestions ||
      message.content.includes("Clarifying questions asked:"),
  );
  const answeredClarifications = isClarificationAnswerPrompt(prompt) || clarificationWasAsked;

  if (!answeredClarifications && !explicitlySkipsQuestions(prompt)) {
    return {
      mode: "questions",
      text: indonesian
        ? "Berikut beberapa pertanyaan singkat untuk mempersiapkan PRD yang tepat. Pilih salah satu opsi atau tulis jawabanmu sendiri sebelum PRD dibuat:"
        : "Here are a few quick questions to tailor the PRD accurately. Pick an option or write your own answer for each before I draft the document:",
      clarifying: { questions: buildMockClarifyingQuestions(prompt) },
    };
  }

  let originalPrompt = prompt;
  if (answeredClarifications) {
    const priorUser = [...history].reverse().find((message) => message.role === "user" && message.content.trim().length > 0 && !isClarificationAnswerPrompt(message.content));
    if (priorUser) originalPrompt = priorUser.content.trim();
  }
  const combinedPrompt = answeredClarifications ? `${originalPrompt}\n\n${prompt}` : originalPrompt;
  const responseInIndonesian = isIndonesianPrompt(originalPrompt) || indonesian;
  const document = buildMockPrdDocument({
    prompt: combinedPrompt,
    currentDocument: null,
    projectTitle: input.projectTitle,
  });
  if (answeredClarifications) applyMockClarificationAnswers(document, prompt, responseInIndonesian);
  return {
    mode: "tool",
    text: responseInIndonesian
      ? "Saya sudah menyusun paket PRD lengkap berdasarkan pilihanmu — mencakup kebutuhan produk, arsitektur, diagram sequence & flow, rencana build bertahap, dan siklus teknis. Tinjau hasilnya di panel dokumen atau beri tahu bagian mana yang ingin diubah."
      : "I've drafted a complete MVP planning package with the PRD, architecture, sequence and flow diagrams, build plan, and eight-stage technical lifecycle. Review it in the reader or tell me what to refine.",
    summary: responseInIndonesian
      ? `Menyusun paket PRD MVP lengkap untuk ${document.meta.title} berdasarkan jawaban klarifikasi pengguna.`.slice(0, 600)
      : `Creates a complete MVP planning package for ${document.meta.title}, covering product scope, architecture, diagrams, build plan, and technical lifecycle.`.slice(0, 600),
    document,
  };
}
