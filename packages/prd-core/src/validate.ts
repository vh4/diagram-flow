import { layoutFlow, validateFlowStrict } from "@wb/flow-core";
import { prdDocumentSchema } from "./schema";
import {
  PRD_ID_MAX_LENGTH,
  PRD_ID_PATTERN,
  PRD_MAX_DOCUMENT_BYTES,
  PRD_MAX_VALIDATION_ISSUES,
  PRD_SECTION_KEYS,
  REQUIRED_LIFECYCLE_STAGES,
  type PrdDocumentV1,
  type PrdIssue,
  type ValidateResult,
} from "./types";

const PROSE_KEYS = new Set([
  "problemStatement",
  "proposedSolution",
  "summary",
  "overview",
  "description",
  "goal",
  "story",
  "responsibility",
  "requirement",
  "definition",
  "measurement",
  "purpose",
  "risk",
  "mitigation",
  "text",
  "note",
  "markdownContent",
]);

const OPTIONAL_ARRAYS = new Set(["dependsOn", "commands", "tools"]);

const REQUIRED_NFR_CATEGORIES = ["security", "performance"] as const;
const RESILIENCE_CATEGORIES = ["reliability", "scalability", "observability"] as const;

function normalizeString(value: string, key: string): string {
  const unified = value.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  if (key === "markdownContent") {
    return unified.replace(/\n{4,}/g, "\n\n\n").trim();
  }
  if (key === "commands") {
    return unified
      .replace(/[ \u00a0]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  if (PROSE_KEYS.has(key)) {
    return unified.replace(/\n{3,}/g, "\n\n").trim();
  }
  return unified.replace(/\s+/g, " ").trim();
}

function normalizeNode(value: unknown, key: string): unknown {
  if (typeof value === "string") return normalizeString(value, key);
  if (Array.isArray(value)) {
    const items = value.map((item) => normalizeNode(item, key));
    if (OPTIONAL_ARRAYS.has(key)) {
      return items.filter((item) => item !== "");
    }
    return items;
  }
  if (typeof value === "object" && value !== null) {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(source)) {
      const normalized = normalizeNode(childValue, childKey);
      if (OPTIONAL_ARRAYS.has(childKey)) {
        if (Array.isArray(normalized) && normalized.length === 0) continue;
        if (normalized === undefined) continue;
      }
      if (normalized === undefined) continue;
      result[childKey] = normalized;
    }
    return result;
  }
  return value;
}

export function normalizePrdDocument(input: PrdDocumentV1): PrdDocumentV1 {
  const normalized = normalizeNode(input, "document") as PrdDocumentV1;
  for (const flow of normalized.flowDiagrams) {
    const check = validateFlowStrict(flow.document);
    if (check.ok) {
      flow.document = layoutFlow(flow.document);
    }
  }
  return normalized;
}

function formatPath(parts: Array<string | number>): string {
  let out = "";
  for (const part of parts) {
    if (typeof part === "number") out += `[${part}]`;
    else if (out === "") out = part;
    else out += `.${part}`;
  }
  return out || "document";
}

function isPlaceholder(text: string): boolean {
  return (
    /\blorem ipsum\b/i.test(text) ||
    /\btodo\b/i.test(text) ||
    /\btbd\b/i.test(text) ||
    /\[insert/i.test(text) ||
    /\{\{/.test(text)
  );
}

function hasDigit(text: string): boolean {
  return /\d/.test(text);
}

interface IdEntry {
  id: string;
  path: string;
}

function validateSemantics(document: PrdDocumentV1): PrdIssue[] {
  const issues: PrdIssue[] = [];
  const add = (path: string, code: PrdIssue["code"], message: string) => {
    issues.push({ path, code, message });
  };

  // Global IDs
  const entries: IdEntry[] = [];
  const pushId = (id: string, path: string) => entries.push({ id, path });
  document.personas.forEach((item, i) => pushId(item.id, `personas[${i}].id`));
  document.userStories.forEach((item, i) => pushId(item.id, `userStories[${i}].id`));
  document.functionalRequirements.forEach((item, i) => pushId(item.id, `functionalRequirements[${i}].id`));
  document.nonFunctionalRequirements.forEach((item, i) => pushId(item.id, `nonFunctionalRequirements[${i}].id`));
  document.sequenceDiagrams.forEach((item, i) => pushId(item.id, `sequenceDiagrams[${i}].id`));
  document.flowDiagrams.forEach((item, i) => pushId(item.id, `flowDiagrams[${i}].id`));
  document.implementationPlan.phases.forEach((phase, pi) => {
    pushId(phase.id, `implementationPlan.phases[${pi}].id`);
    phase.tasks.forEach((task, ti) => pushId(task.id, `implementationPlan.phases[${pi}].tasks[${ti}].id`));
  });
  document.technicalLifecycle.phases.forEach((phase, i) => pushId(phase.id, `technicalLifecycle.phases[${i}].id`));
  document.risks.forEach((item, i) => pushId(item.id, `risks[${i}].id`));

  const seen = new Map<string, string>();
  for (const entry of entries) {
    if (entry.id.length > PRD_ID_MAX_LENGTH || !PRD_ID_PATTERN.test(entry.id)) {
      add(entry.path, "INVALID_ID", `ID "${entry.id.slice(0, 40)}" must be lowercase kebab-case (max ${PRD_ID_MAX_LENGTH} chars).`);
      continue;
    }
    const existing = seen.get(entry.id);
    if (existing) {
      add(entry.path, "DUPLICATE_ID", `ID "${entry.id}" is already used at ${existing}.`);
    } else {
      seen.set(entry.id, entry.path);
    }
  }

  // Persona references
  const personaIds = new Set(document.personas.map((p) => p.id));
  document.userStories.forEach((story, i) => {
    if (story.personaId !== undefined && !personaIds.has(story.personaId)) {
      add(`userStories[${i}].personaId`, "MISSING_REFERENCE", `Unknown persona "${story.personaId}".`);
    }
  });

  // Pillar gates
  if (!document.userStories.some((story) => story.priority === "must")) {
    add("userStories", "SEMANTIC_RULE", "At least one user story must have priority \"must\".");
  }
  const mustFrCount = document.functionalRequirements.filter((fr) => fr.priority === "must").length;
  if (mustFrCount < 2) {
    add("functionalRequirements", "SEMANTIC_RULE", "At least two functional requirements must have priority \"must\".");
  }

  const categories = new Set(document.nonFunctionalRequirements.map((nfr) => nfr.category));
  for (const required of REQUIRED_NFR_CATEGORIES) {
    if (!categories.has(required)) {
      add("nonFunctionalRequirements", "SEMANTIC_RULE", `Missing required NFR category "${required}".`);
    }
  }
  if (!RESILIENCE_CATEGORIES.some((category) => categories.has(category))) {
    add(
      "nonFunctionalRequirements",
      "SEMANTIC_RULE",
      "NFR categories must include at least one of reliability, scalability, or observability.",
    );
  }
  if (categories.size < 3) {
    add("nonFunctionalRequirements", "SEMANTIC_RULE", "At least three distinct NFR categories are required.");
  }

  document.successMetrics.forEach((metric, i) => {
    if (!hasDigit(metric.target)) {
      add(`successMetrics[${i}].target`, "SEMANTIC_RULE", "Metric target must include a numeric value.");
    }
  });

  // Architecture uniqueness and endpoint shape
  const componentNames = new Set<string>();
  document.architecture.components.forEach((component, i) => {
    const key = component.name.toLowerCase();
    if (componentNames.has(key)) {
      add(`architecture.components[${i}].name`, "SEMANTIC_RULE", `Duplicate component name "${component.name}".`);
    }
    componentNames.add(key);
  });
  const entityNames = new Set<string>();
  document.architecture.dataModel.forEach((entity, i) => {
    const key = entity.entity.toLowerCase();
    if (entityNames.has(key)) {
      add(`architecture.dataModel[${i}].entity`, "SEMANTIC_RULE", `Duplicate entity name "${entity.entity}".`);
    }
    entityNames.add(key);
    const fieldNames = new Set<string>();
    entity.fields.forEach((field, fi) => {
      const fieldKey = field.name.toLowerCase();
      if (fieldNames.has(fieldKey)) {
        add(
          `architecture.dataModel[${i}].fields[${fi}].name`,
          "SEMANTIC_RULE",
          `Duplicate field name "${field.name}" in entity "${entity.entity}".`,
        );
      }
      fieldNames.add(fieldKey);
    });
  });
  const endpointKeys = new Set<string>();
  document.architecture.apiEndpoints.forEach((endpoint, i) => {
    if (!endpoint.path.startsWith("/")) {
      add(`architecture.apiEndpoints[${i}].path`, "SEMANTIC_RULE", "Endpoint path must start with \"/\".");
    }
    const key = `${endpoint.method} ${endpoint.path}`;
    if (endpointKeys.has(key)) {
      add(`architecture.apiEndpoints[${i}]`, "SEMANTIC_RULE", `Duplicate endpoint "${key}".`);
    }
    endpointKeys.add(key);
  });

  // Sequence diagrams
  document.sequenceDiagrams.forEach((diagram, di) => {
    const base = `sequenceDiagrams[${di}]`;
    const participantIds = new Set<string>();
    diagram.participants.forEach((participant, pi) => {
      if (!PRD_ID_PATTERN.test(participant.id) || participant.id.length > PRD_ID_MAX_LENGTH) {
        add(`${base}.participants[${pi}].id`, "SEQUENCE_INVALID", `Participant ID "${participant.id}" is not a valid lowercase ID.`);
      }
      if (participantIds.has(participant.id)) {
        add(`${base}.participants[${pi}].id`, "SEQUENCE_INVALID", `Duplicate participant ID "${participant.id}".`);
      }
      participantIds.add(participant.id);
    });

    let leaves = 0;
    let messages = 0;
    let blocks = 0;
    const referenced = new Set<string>();

    const walk = (steps: PrdDocumentV1["sequenceDiagrams"][number]["steps"], path: string, depth: number) => {
      steps.forEach((step, si) => {
        const stepPath = `${path}[${si}]`;
        if (step.kind === "message") {
          messages += 1;
          leaves += 1;
          for (const endpoint of ["from", "to"] as const) {
            const id = step[endpoint];
            if (!participantIds.has(id)) {
              add(`${stepPath}.${endpoint}`, "MISSING_REFERENCE", `Unknown participant "${id}".`);
            } else {
              referenced.add(id);
            }
          }
          return;
        }
        if (step.kind === "note") {
          leaves += 1;
          if (!participantIds.has(step.participant)) {
            add(`${stepPath}.participant`, "MISSING_REFERENCE", `Unknown participant "${step.participant}".`);
          } else {
            referenced.add(step.participant);
          }
          return;
        }
        const nextDepth = depth + 1;
        blocks += 1;
        if (nextDepth > 2) {
          add(stepPath, "SEQUENCE_INVALID", "Sequence blocks may be nested at most two levels deep.");
        }
        if (blocks > 4) {
          if (blocks === 5) add(base, "SEQUENCE_INVALID", "A sequence diagram may contain at most four blocks.");
        }
        if (step.kind === "alt") {
          const conditions = new Set<string>();
          step.branches.forEach((branch, bi) => {
            const condition = branch.condition.toLowerCase();
            if (conditions.has(condition)) {
              add(`${stepPath}.branches[${bi}].condition`, "SEQUENCE_INVALID", "Alt branch conditions must be distinct.");
            }
            conditions.add(condition);
            walk(branch.steps, `${stepPath}.branches[${bi}].steps`, nextDepth);
          });
        } else {
          walk(step.steps, `${stepPath}.steps`, nextDepth);
        }
      });
    };

    walk(diagram.steps, `${base}.steps`, 0);
    if (leaves < 2) add(`${base}.steps`, "SEQUENCE_INVALID", "Sequence diagram needs at least two leaf operations.");
    if (messages < 3 || messages > 24) {
      add(`${base}.steps`, "SEQUENCE_INVALID", "Sequence diagram must contain between 3 and 24 messages.");
    }
    if (leaves < 3 || leaves > 30) {
      add(`${base}.steps`, "SEQUENCE_INVALID", "Sequence diagram must contain between 3 and 30 leaf operations.");
    }
    if (blocks > 4) {
      add(base, "SEQUENCE_INVALID", "A sequence diagram may contain at most four blocks.");
    }
    for (const participant of diagram.participants) {
      if (!referenced.has(participant.id)) {
        add(`${base}.participants`, "SEQUENCE_INVALID", `Participant "${participant.id}" is never used in a message or note.`);
      }
    }
  });

  // Flow diagrams
  document.flowDiagrams.forEach((diagram, di) => {
    const base = `flowDiagrams[${di}]`;
    const nodeCount = diagram.document.nodes.length;
    const edgeCount = diagram.document.edges.length;
    if (nodeCount < 3 || nodeCount > 20) {
      add(`${base}.document.nodes`, "FLOW_INVALID", "Flow diagram must contain between 3 and 20 nodes.");
    }
    if (edgeCount < 2 || edgeCount > 30) {
      add(`${base}.document.edges`, "FLOW_INVALID", "Flow diagram must contain between 2 and 30 edges.");
    }
    const strict = validateFlowStrict(diagram.document);
    if (!strict.ok) {
      const first = strict.issues.slice(0, 3);
      for (const issue of first) {
        add(`${base}.document`, "FLOW_INVALID", issue.message || "Flow diagram failed strict validation.");
      }
    }
    diagram.document.nodes.forEach((node, ni) => {
      const description = node.data?.description?.trim() ?? "";
      if (description.length < 10) {
        add(
          `${base}.document.nodes[${ni}].data.description`,
          "INVALID_DESCRIPTION",
          `Node "${node.id}" needs a description of at least 10 characters.`,
        );
      }
    });
  });

  // Implementation plan dependencies
  const phaseRows = document.implementationPlan.phases;
  const taskPhase = new Map<string, { phase: number; path: string }>();
  phaseRows.forEach((phase, pi) => {
    phase.tasks.forEach((task, ti) => {
      taskPhase.set(task.id, { phase: pi, path: `implementationPlan.phases[${pi}].tasks[${ti}]` });
    });
  });
  let totalTasks = 0;
  const edges = new Map<string, string[]>();
  phaseRows.forEach((phase, pi) => {
    phase.tasks.forEach((task, ti) => {
      totalTasks += 1;
      const taskPath = `implementationPlan.phases[${pi}].tasks[${ti}]`;
      edges.set(task.id, []);
      (task.dependsOn ?? []).forEach((dependency, di) => {
        const target = taskPhase.get(dependency);
        if (!target) {
          add(`${taskPath}.dependsOn[${di}]`, "MISSING_REFERENCE", `Unknown task dependency "${dependency}".`);
          return;
        }
        if (dependency === task.id) {
          add(`${taskPath}.dependsOn[${di}]`, "INVALID_DEPENDENCY", "A task cannot depend on itself.");
          return;
        }
        if (target.phase > pi) {
          add(
            `${taskPath}.dependsOn[${di}]`,
            "INVALID_DEPENDENCY",
            `Task "${task.id}" cannot depend on later-phase task "${dependency}".`,
          );
          return;
        }
        edges.get(task.id)?.push(dependency);
      });
    });
  });
  if (totalTasks < 12 || totalTasks > 30) {
    add("implementationPlan.phases", "SEMANTIC_RULE", "Build plan must contain between 12 and 30 tasks in total.");
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  let cycleFound = false;
  const visit = (taskId: string, stack: string[]) => {
    if (cycleFound) return;
    if (visiting.has(taskId)) {
      cycleFound = true;
      add("implementationPlan.phases", "CYCLE", `Task dependency cycle detected: ${[...stack, taskId].join(" -> ")}.`);
      return;
    }
    if (visited.has(taskId)) return;
    visiting.add(taskId);
    for (const dependency of edges.get(taskId) ?? []) {
      visit(dependency, [...stack, taskId]);
    }
    visiting.delete(taskId);
    visited.add(taskId);
  };
  for (const taskId of edges.keys()) visit(taskId, []);

  // Technical lifecycle
  const lifecycle = document.technicalLifecycle.phases;
  const lifecycleOk =
    lifecycle.length === REQUIRED_LIFECYCLE_STAGES.length &&
    lifecycle.every((phase, i) => phase.stage === REQUIRED_LIFECYCLE_STAGES[i]);
  if (!lifecycleOk) {
    add(
      "technicalLifecycle.phases",
      "LIFECYCLE_STAGE_COVERAGE",
      `Expected exactly eight lifecycle stages in order: ${REQUIRED_LIFECYCLE_STAGES.join(", ")}.`,
    );
  }

  // Placeholders
  const scan = (value: unknown, path: string) => {
    if (typeof value === "string") {
      if (isPlaceholder(value)) {
        add(path, "PLACEHOLDER_TEXT", "Placeholder text is not allowed; replace lorem ipsum, TODO, TBD, or template markers with real content.");
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => scan(item, `${path}[${i}]`));
      return;
    }
    if (typeof value === "object" && value !== null) {
      for (const [key, child] of Object.entries(value)) {
        if (key === "schemaVersion" || key === "markdownContent") continue;
        const childPath = path ? `${path}.${key}` : key;
        if (PRD_SECTION_KEYS.includes(key as (typeof PRD_SECTION_KEYS)[number]) || path !== "") {
          scan(child, childPath);
        } else {
          scan(child, key);
        }
      }
    }
  };
  scan(document, "");

  // Size cap
  const bytes = new TextEncoder().encode(JSON.stringify(document)).length;
  if (bytes > PRD_MAX_DOCUMENT_BYTES) {
    add("document", "DOCUMENT_TOO_LARGE", `Document is ${bytes} bytes; the maximum is ${PRD_MAX_DOCUMENT_BYTES}.`);
  }

  return issues;
}

export function validatePrdDocument(input: unknown): ValidateResult {
  const parsed = prdDocumentSchema.safeParse(input);
  if (!parsed.success) {
    const issues: PrdIssue[] = parsed.error.issues.slice(0, PRD_MAX_VALIDATION_ISSUES).map((issue) => ({
      path: formatPath(issue.path.map((part) => (typeof part === "symbol" ? String(part) : part))),
      code: "SCHEMA_ERROR",
      message: issue.message,
    }));
    return { ok: false, issues };
  }
  const normalized = normalizePrdDocument(parsed.data);
  const reparsed = prdDocumentSchema.safeParse(normalized);
  if (!reparsed.success) {
    const issues: PrdIssue[] = reparsed.error.issues.slice(0, PRD_MAX_VALIDATION_ISSUES).map((issue) => ({
      path: formatPath(issue.path.map((part) => (typeof part === "symbol" ? String(part) : part))),
      code: "SCHEMA_ERROR",
      message: issue.message,
    }));
    return { ok: false, issues };
  }
  const semanticIssues = validateSemantics(reparsed.data);
  if (semanticIssues.length > 0) {
    return { ok: false, issues: semanticIssues.slice(0, PRD_MAX_VALIDATION_ISSUES) };
  }
  return { ok: true, document: reparsed.data };
}

export function formatPrdIssues(issues: PrdIssue[], max = 12): string {
  return issues
    .slice(0, max)
    .map((issue, index) => `${index + 1}. ${issue.path}: ${issue.message}`)
    .join("\n");
}
