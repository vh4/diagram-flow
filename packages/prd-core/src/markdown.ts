import type { FlowDocument } from "@wb/flow-core";
import {
  FLOW_KIND_LABELS,
  LIFECYCLE_STAGE_LABELS,
  NFR_CATEGORY_LABELS,
  PRD_SCHEMA_VERSION,
  PRIORITY_LABELS,
  type PrdDocumentV1,
  type SequenceDiagram,
  type SequenceStep,
} from "./types";

export function safeFence(content: string): string {
  let longest = 0;
  const matches = content.match(/`+/g);
  if (matches) {
    for (const run of matches) longest = Math.max(longest, run.length);
  }
  return "`".repeat(Math.max(3, longest + 1));
}

function fenceBlock(content: string, lang = ""): string {
  const fence = safeFence(content);
  return `${fence}${lang}\n${content}\n${fence}`;
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function tableCell(value: string): string {
  return oneLine(value).replace(/\|/g, "\\|");
}

function table(headers: string[], rows: string[][]): string {
  const head = `| ${headers.map(tableCell).join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.map(tableCell).join(" | ")} |`);
  return [head, sep, ...body].join("\n");
}

function listItem(value: string): string {
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  const [first, ...rest] = lines;
  return [`- ${first ?? ""}`, ...rest.map((line) => `  ${line}`)].join("\n");
}

function numberedList(items: string[]): string {
  return items.map((item, index) => `${index + 1}. ${item.replace(/\n/g, "\n   ")}`).join("\n");
}

function mermaidText(value: string): string {
  return oneLine(value)
    .replace(/`/g, "")
    .replace(/;/g, ",")
    .replace(/"/g, "'")
    .replace(/[<>]/g, "");
}

function sequenceMermaid(diagram: SequenceDiagram): string {
  const alias = new Map<string, string>();
  diagram.participants.forEach((participant, index) => alias.set(participant.id, `p${index + 1}`));
  const lines: string[] = ["sequenceDiagram"];
  for (const participant of diagram.participants) {
    lines.push(`  participant ${alias.get(participant.id)} as ${mermaidText(participant.name)}`);
  }

  const arrowFor = (style: "sync" | "async" | "return") =>
    style === "sync" ? "->>" : style === "async" ? "-)" : "-->>";

  const emitSteps = (steps: SequenceStep[], indent: string) => {
    for (const step of steps) {
      if (step.kind === "message") {
        lines.push(
          `${indent}${alias.get(step.from)}${arrowFor(step.style)}${alias.get(step.to)}: ${mermaidText(step.label)}`,
        );
      } else if (step.kind === "note") {
        lines.push(`${indent}Note over ${alias.get(step.participant)}: ${mermaidText(step.text)}`);
      } else if (step.kind === "alt") {
        const firstCondition = step.branches[0]?.condition ?? "";
        lines.push(`${indent}alt ${mermaidText(step.label)} — ${mermaidText(firstCondition)}`);
        step.branches.forEach((branch, index) => {
          if (index > 0) lines.push(`${indent}else ${mermaidText(branch.condition)}`);
          emitSteps(branch.steps, `${indent}  `);
        });
        lines.push(`${indent}end`);
      } else if (step.kind === "opt") {
        lines.push(`${indent}opt ${mermaidText(step.label)}`);
        emitSteps(step.steps, `${indent}  `);
        lines.push(`${indent}end`);
      } else {
        lines.push(`${indent}loop ${mermaidText(step.label)}`);
        emitSteps(step.steps, `${indent}  `);
        lines.push(`${indent}end`);
      }
    }
  };

  emitSteps(diagram.steps, "  ");
  return lines.join("\n");
}

function sequenceStepList(diagram: SequenceDiagram): string[] {
  const participantName = new Map(diagram.participants.map((participant) => [participant.id, participant.name]));
  const nameOf = (id: string) => participantName.get(id) ?? id;
  const lines: string[] = [];
  let counter = 0;

  const emit = (steps: SequenceStep[], depth: number) => {
    const pad = "  ".repeat(depth);
    for (const step of steps) {
      if (step.kind === "message") {
        counter += 1;
        const arrow = step.style === "async" ? "→ (async)" : step.style === "return" ? "⇢ (return)" : "→";
        lines.push(`${pad}${counter}. **${nameOf(step.from)}** ${arrow} **${nameOf(step.to)}**: ${oneLine(step.label)}`);
      } else if (step.kind === "note") {
        counter += 1;
        lines.push(`${pad}${counter}. **Note (${nameOf(step.participant)})**: ${oneLine(step.text)}`);
      } else if (step.kind === "alt") {
        lines.push(`${pad}- **alt — ${oneLine(step.label)}**`);
        step.branches.forEach((branch, index) => {
          lines.push(`${pad}  - ${index === 0 ? "If" : "Else if"} _${oneLine(branch.condition)}_`);
          emit(branch.steps, depth + 2);
        });
      } else if (step.kind === "opt") {
        lines.push(`${pad}- **opt — ${oneLine(step.label)}**`);
        emit(step.steps, depth + 1);
      } else {
        lines.push(`${pad}- **loop — ${oneLine(step.label)}**`);
        emit(step.steps, depth + 1);
      }
    }
  };

  emit(diagram.steps, 0);
  return lines;
}

function flowMermaid(document: FlowDocument): string {
  const alias = new Map<string, string>();
  document.nodes.forEach((node, index) => alias.set(node.id, `n${index + 1}`));
  const lines: string[] = ["flowchart TD"];
  for (const node of document.nodes) {
    const title = mermaidText(node.data.title);
    lines.push(`  ${alias.get(node.id)}["${title} · ${node.type}"]`);
  }
  for (const edge of document.edges) {
    const source = document.nodes.find((node) => node.id === edge.source);
    const output = source?.data.outputs?.find((candidate) => candidate.key === edge.sourceHandle);
    const label = output ? mermaidText(output.label) : "";
    const from = alias.get(edge.source);
    const to = alias.get(edge.target);
    if (!from || !to) continue;
    if (label) {
      lines.push(`  ${from} -->|${label}| ${to}`);
    } else {
      lines.push(`  ${from} --> ${to}`);
    }
  }
  return lines.join("\n");
}

function flowDetails(diagram: PrdDocumentV1["flowDiagrams"][number]): string[] {
  const lines: string[] = [];
  const nodeLabel = new Map<string, string>();
  diagram.document.nodes.forEach((node, index) => nodeLabel.set(node.id, `n${index + 1}`));
  for (const node of diagram.document.nodes) {
    const ref = nodeLabel.get(node.id) ?? node.id;
    const subtitle = node.data.subtitle ? ` — ${oneLine(node.data.subtitle)}` : "";
    lines.push(`- **${ref} · ${oneLine(node.data.title)}** (${node.type})${subtitle}`);
    lines.push(`  - Description: ${oneLine(node.data.description ?? "")}`);
    const outgoing = diagram.document.edges.filter((edge) => edge.source === node.id);
    for (const edge of outgoing) {
      const output = node.data.outputs?.find((candidate) => candidate.key === edge.sourceHandle);
      const targetRef = nodeLabel.get(edge.target) ?? edge.target;
      const targetNode = diagram.document.nodes.find((candidate) => candidate.id === edge.target);
      const label = output ? `${oneLine(output.label)} → ` : "";
      lines.push(`  - Next: ${label}${targetRef} ${targetNode ? oneLine(targetNode.data.title) : ""}`.trimEnd());
    }
  }
  return lines;
}

export function markdownFilename(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "prd"}-prd.md`;
}

export function prdDocumentToMarkdown(document: PrdDocumentV1): string {
  if (document.markdownContent && document.markdownContent.trim().length > 0) {
    return `${document.markdownContent.trim()}\n`;
  }
  const out: string[] = [];
  const { meta } = document;

  out.push(`# ${oneLine(meta.title)}`);
  out.push(`> ${oneLine(meta.oneLiner)}`);
  out.push("");
  out.push("_AI-generated draft. Review and validate before sharing or implementation._");
  out.push("");
  out.push(meta.summary.trim());
  out.push("");

  // Overview
  out.push("## Overview");
  out.push("");
  out.push("### Problem statement");
  out.push("");
  out.push(document.overview.problemStatement.trim());
  out.push("");
  out.push("### Proposed solution");
  out.push("");
  out.push(document.overview.proposedSolution.trim());
  out.push("");
  out.push("### Goals");
  out.push("");
  out.push(document.overview.goals.map(listItem).join("\n"));
  out.push("");
  out.push("### Non-goals");
  out.push("");
  out.push(document.overview.nonGoals.map(listItem).join("\n"));
  out.push("");

  // Personas
  out.push("## Personas");
  out.push("");
  for (const persona of document.personas) {
    out.push(`### ${oneLine(persona.name)} (\`${persona.id}\`)`);
    out.push("");
    out.push(persona.description.trim());
    out.push("");
    out.push("**Pain points**");
    out.push("");
    out.push(persona.painPoints.map(listItem).join("\n"));
    out.push("");
    out.push("**Goals**");
    out.push("");
    out.push(persona.goals.map(listItem).join("\n"));
    out.push("");
  }

  // Scope
  out.push("## Scope");
  out.push("");
  out.push("### In scope");
  out.push("");
  out.push(document.scope.inScope.map((item) => `- [ ] ${oneLine(item)}`).join("\n"));
  out.push("");
  out.push("### Out of scope");
  out.push("");
  out.push(document.scope.outOfScope.map((item) => `- [ ] ${oneLine(item)}`).join("\n"));
  out.push("");

  // User stories
  out.push("## User Stories");
  out.push("");
  const personaNames = new Map(document.personas.map((persona) => [persona.id, persona.name]));
  for (const story of document.userStories) {
    out.push(`### ${story.id} — ${oneLine(story.title)}`);
    out.push("");
    const persona = story.personaId ? ` · Persona: ${oneLine(personaNames.get(story.personaId) ?? story.personaId)}` : "";
    out.push(`**Priority:** ${PRIORITY_LABELS[story.priority]}${persona}`);
    out.push("");
    out.push(story.story.trim());
    out.push("");
    out.push("**Acceptance criteria**");
    out.push("");
    out.push(story.acceptanceCriteria.map((item) => `- [ ] ${oneLine(item)}`).join("\n"));
    out.push("");
  }

  // Functional requirements
  out.push("## Functional Requirements");
  out.push("");
  for (const fr of document.functionalRequirements) {
    out.push(`### ${fr.id} — ${oneLine(fr.title)}`);
    out.push("");
    out.push(`**Priority:** ${PRIORITY_LABELS[fr.priority]}`);
    out.push("");
    out.push(fr.description.trim());
    out.push("");
    out.push("**Acceptance criteria**");
    out.push("");
    out.push(fr.acceptanceCriteria.map((item) => `- [ ] ${oneLine(item)}`).join("\n"));
    out.push("");
  }

  // NFRs
  out.push("## Non-Functional Requirements");
  out.push("");
  out.push(
    table(
      ["ID", "Category", "Requirement", "Target"],
      document.nonFunctionalRequirements.map((nfr) => [
        nfr.id,
        NFR_CATEGORY_LABELS[nfr.category],
        nfr.requirement,
        nfr.target,
      ]),
    ),
  );
  out.push("");

  // Success metrics
  out.push("## Success Metrics");
  out.push("");
  out.push(
    table(
      ["Metric", "Definition", "Target", "Measurement"],
      document.successMetrics.map((metric) => [metric.name, metric.definition, metric.target, metric.measurement]),
    ),
  );
  out.push("");

  // Architecture
  const arch = document.architecture;
  out.push("## Architecture");
  out.push("");
  out.push(arch.overview.trim());
  out.push("");
  out.push("### Tech stack");
  out.push("");
  out.push(table(["Layer", "Choice", "Why"], arch.techStack.map((item) => [item.layer, item.choice, item.reason])));
  out.push("");
  out.push("### Components");
  out.push("");
  for (const component of arch.components) {
    const interacts = component.interactsWith.length > 0 ? ` Interacts with: ${component.interactsWith.map(oneLine).join(", ")}.` : "";
    out.push(`- **${oneLine(component.name)}** — ${oneLine(component.responsibility)}${interacts}`);
  }
  out.push("");
  out.push("### Data model");
  out.push("");
  for (const entity of arch.dataModel) {
    out.push(`#### ${oneLine(entity.entity)}`);
    out.push("");
    out.push(entity.description.trim());
    out.push("");
    out.push(
      table(
        ["Field", "Type", "Notes"],
        entity.fields.map((field) => [field.name, field.type, field.notes ?? ""]),
      ),
    );
    out.push("");
    if (entity.relationships.length > 0) {
      out.push("**Relationships**");
      out.push("");
      out.push(entity.relationships.map(listItem).join("\n"));
      out.push("");
    }
  }
  out.push("### API endpoints");
  out.push("");
  out.push(
    table(
      ["Method", "Path", "Purpose", "Auth"],
      arch.apiEndpoints.map((endpoint) => [endpoint.method, endpoint.path, endpoint.purpose, endpoint.auth]),
    ),
  );
  out.push("");
  out.push("### Security notes");
  out.push("");
  out.push(arch.securityNotes.map(listItem).join("\n"));
  out.push("");
  out.push("### Deployment notes");
  out.push("");
  out.push(arch.deploymentNotes.map(listItem).join("\n"));
  out.push("");

  // Sequence diagrams
  out.push("## Sequence Diagrams");
  out.push("");
  for (const diagram of document.sequenceDiagrams) {
    out.push(`### ${oneLine(diagram.title)} (\`${diagram.id}\`)`);
    out.push("");
    out.push(diagram.description.trim());
    out.push("");
    out.push(fenceBlock(sequenceMermaid(diagram), "mermaid"));
    out.push("");
    out.push("**Steps**");
    out.push("");
    out.push(sequenceStepList(diagram).join("\n"));
    out.push("");
  }

  // Flow diagrams
  out.push("## Flow Diagrams");
  out.push("");
  for (const diagram of document.flowDiagrams) {
    out.push(`### ${oneLine(diagram.title)} (\`${diagram.id}\`)`);
    out.push("");
    out.push(`**Kind:** ${FLOW_KIND_LABELS[diagram.kind]}`);
    out.push("");
    out.push(diagram.description.trim());
    out.push("");
    out.push(fenceBlock(flowMermaid(diagram.document), "mermaid"));
    out.push("");
    out.push("**Flow details**");
    out.push("");
    out.push(flowDetails(diagram).join("\n"));
    out.push("");
  }

  // Build plan
  const plan = document.implementationPlan;
  out.push("## Step-by-Step Build Plan");
  out.push("");
  out.push(plan.overview.trim());
  out.push("");
  const taskLabels = new Map<string, string>();
  plan.phases.forEach((phase, phaseIndex) => {
    phase.tasks.forEach((task, taskIndex) => {
      taskLabels.set(task.id, `T${phaseIndex + 1}.${taskIndex + 1} — ${oneLine(task.title)}`);
    });
  });
  plan.phases.forEach((phase, phaseIndex) => {
    out.push(`### Phase ${phaseIndex + 1}: ${oneLine(phase.title)}`);
    out.push("");
    out.push(`**Goal:** ${oneLine(phase.goal)}`);
    out.push("");
    phase.tasks.forEach((task, taskIndex) => {
      out.push(`#### T${phaseIndex + 1}.${taskIndex + 1} — ${oneLine(task.title)}`);
      out.push("");
      out.push(`\`${task.id}\`${task.estimate ? ` · Estimate: ${task.estimate}` : ""}`);
      out.push("");
      out.push(task.description.trim());
      out.push("");
      out.push("**Deliverables**");
      out.push("");
      out.push(task.deliverables.map(listItem).join("\n"));
      out.push("");
      out.push("**Acceptance criteria**");
      out.push("");
      out.push(task.acceptanceCriteria.map((item) => `- [ ] ${oneLine(item)}`).join("\n"));
      out.push("");
      if (task.dependsOn && task.dependsOn.length > 0) {
        out.push(`**Depends on:** ${task.dependsOn.map((id) => taskLabels.get(id) ?? id).join("; ")}`);
        out.push("");
      }
      if (task.commands && task.commands.length > 0) {
        out.push("**Commands**");
        out.push("");
        for (const command of task.commands) {
          out.push(fenceBlock(command));
          out.push("");
        }
      }
    });
  });

  // Lifecycle
  const lifecycle = document.technicalLifecycle;
  out.push("## Technical Lifecycle");
  out.push("");
  out.push(lifecycle.overview.trim());
  out.push("");
  lifecycle.phases.forEach((phase, index) => {
    out.push(`### ${index + 1}. ${oneLine(phase.name)} (${LIFECYCLE_STAGE_LABELS[phase.stage]})`);
    out.push("");
    out.push(phase.purpose.trim());
    out.push("");
    out.push("**Activities**");
    out.push("");
    out.push(phase.activities.map(listItem).join("\n"));
    out.push("");
    out.push("**Deliverables**");
    out.push("");
    out.push(phase.deliverables.map(listItem).join("\n"));
    out.push("");
    out.push("**Exit criteria**");
    out.push("");
    out.push(phase.exitCriteria.map((item) => `- [ ] ${oneLine(item)}`).join("\n"));
    out.push("");
    out.push(`**Owners:** ${phase.owners.map(oneLine).join(", ")}`);
    out.push("");
    if (phase.tools && phase.tools.length > 0) {
      out.push(`**Tools:** ${phase.tools.map(oneLine).join(", ")}`);
      out.push("");
    }
  });

  // Risks
  out.push("## Risks");
  out.push("");
  out.push(
    table(
      ["Risk", "Impact", "Likelihood", "Mitigation"],
      document.risks.map((risk) => [risk.risk, risk.impact, risk.likelihood, risk.mitigation]),
    ),
  );
  out.push("");
  out.push("---");
  out.push("");
  out.push(
    `Generated with Workflow Builder${document.schemaVersion === PRD_SCHEMA_VERSION ? "" : ` (schema v${document.schemaVersion})`}. AI-generated drafts may contain mistakes; review before sharing.`,
  );
  out.push("");

  return out.join("\n");
}
