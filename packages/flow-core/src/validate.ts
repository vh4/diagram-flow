import {
  BRANCH_LABEL_MAX,
  DESCRIPTION_MAX,
  FLOW_SCHEMA_VERSION,
  MAX_EDGES,
  MAX_NODES,
  MAX_OUTPUTS,
  MIN_OUTPUTS,
  POSITION_LIMIT,
  SUBTITLE_MAX,
  TITLE_MAX,
  type ConnectionCandidate,
  type ConnectionCheck,
  type FlowDocument,
  type FlowEdge,
  type FlowIssue,
  type FlowNode,
  type FlowNodeType,
  type FlowOutputSpec,
  type ValidationResult,
} from "./types";
import { NODE_DEFS, isBranchType } from "./node-defs";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const OUTPUT_KEY_RE = /^[A-Za-z0-9_-]{1,24}$/;
const VALID_TYPES = new Set<string>(Object.keys(NODE_DEFS));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function trimmedLength(value: string): number {
  return value.trim().length;
}

function validateNodeData(node: FlowNode, issues: FlowIssue[]): void {
  const push = (code: FlowIssue["code"], message: string, path: string) =>
    issues.push({ code, message, nodeId: node.id, path });

  const data: unknown = node.data;
  if (!isRecord(data)) {
    push("INVALID_DATA", "Node data must be an object.", `nodes[${node.id}].data`);
    return;
  }

  if (typeof data.title !== "string") {
    push("INVALID_TITLE", "Every node needs a title.", `nodes[${node.id}].data.title`);
  } else if (trimmedLength(data.title) === 0 || trimmedLength(data.title) > TITLE_MAX) {
    push(
      "INVALID_TITLE",
      `Title must be between 1 and ${TITLE_MAX} characters.`,
      `nodes[${node.id}].data.title`,
    );
  }

  if (data.subtitle !== undefined) {
    if (typeof data.subtitle !== "string" || trimmedLength(data.subtitle) > SUBTITLE_MAX) {
      push(
        "INVALID_DATA",
        `Subtitle must be at most ${SUBTITLE_MAX} characters.`,
        `nodes[${node.id}].data.subtitle`,
      );
    }
  }

  if (data.description !== undefined) {
    if (typeof data.description !== "string" || data.description.length > DESCRIPTION_MAX) {
      push(
        "INVALID_DATA",
        `Description must be at most ${DESCRIPTION_MAX} characters.`,
        `nodes[${node.id}].data.description`,
      );
    }
  }

  const branch = isBranchType(node.type);

  if (branch) {
    const outputs = data.outputs;
    if (!Array.isArray(outputs)) {
      push("INVALID_OUTPUTS", "Branch nodes need labeled outputs.", `nodes[${node.id}].data.outputs`);
    } else if (outputs.length < MIN_OUTPUTS || outputs.length > MAX_OUTPUTS) {
      push(
        "INVALID_OUTPUTS",
        `Branch nodes need between ${MIN_OUTPUTS} and ${MAX_OUTPUTS} outputs.`,
        `nodes[${node.id}].data.outputs`,
      );
    } else {
      const seenKeys = new Set<string>();
      outputs.forEach((raw, index) => {
        const path = `nodes[${node.id}].data.outputs[${index}]`;
        if (!isRecord(raw)) {
          push("INVALID_OUTPUTS", "Output must be an object with key and label.", path);
          return;
        }
        const output = raw as Partial<FlowOutputSpec>;
        if (typeof output.key !== "string" || !OUTPUT_KEY_RE.test(output.key)) {
          push("INVALID_OUTPUTS", "Output key is invalid.", `${path}.key`);
        } else if (seenKeys.has(output.key)) {
          push("DUPLICATE_ID", `Duplicate output key "${output.key}".`, `${path}.key`);
        } else {
          seenKeys.add(output.key);
        }
        if (
          typeof output.label !== "string" ||
          trimmedLength(output.label) === 0 ||
          trimmedLength(output.label) > BRANCH_LABEL_MAX
        ) {
          push(
            "INVALID_OUTPUTS",
            `Branch label must be between 1 and ${BRANCH_LABEL_MAX} characters.`,
            `${path}.label`,
          );
        }
      });

      if (node.type === "decision") {
        const keys = outputs.map((raw) => (isRecord(raw) ? raw.key : undefined));
        if (
          outputs.length !== 2 ||
          keys[0] !== "true" ||
          keys[1] !== "false"
        ) {
          push(
            "INVALID_OUTPUTS",
            'Decision nodes must have exactly two outputs: "true" then "false".',
            `nodes[${node.id}].data.outputs`,
          );
        }
      }
    }
  } else if (data.outputs !== undefined) {
    const outputs = data.outputs;
    const isEmpty = Array.isArray(outputs) && outputs.length === 0;
    if (!isEmpty) {
      push(
        "INVALID_OUTPUTS",
        "This node type has a single implicit output; do not define outputs.",
        `nodes[${node.id}].data.outputs`,
      );
    }
  }

  if (data.config !== undefined) {
    if (!isRecord(data.config)) {
      push("INVALID_CONFIG", "Config must be an object.", `nodes[${node.id}].data.config`);
    } else {
      const def = NODE_DEFS[node.type];
      const fields = new Map(def.configFields.map((field) => [field.key, field]));
      for (const [key, value] of Object.entries(data.config)) {
        const path = `nodes[${node.id}].data.config.${key}`;
        const field = fields.get(key);
        if (!field) {
          push("INVALID_CONFIG", `Unknown config field "${key}" for ${def.label}.`, path);
          continue;
        }
        if (field.kind === "text") {
          if (
            typeof value !== "string" ||
            trimmedLength(value) === 0 ||
            value.trim().length > field.maxLength
          ) {
            push(
              "INVALID_CONFIG",
              `${field.label} must be between 1 and ${field.maxLength} characters.`,
              path,
            );
          }
        } else if (field.kind === "select") {
          if (typeof value !== "string" || !field.options.some((option) => option.value === value)) {
            push("INVALID_CONFIG", `${field.label} has an unsupported value.`, path);
          }
        } else if (field.kind === "number") {
          if (
            !isFiniteNumber(value) ||
            !Number.isInteger(value) ||
            value < field.min ||
            value > field.max
          ) {
            push(
              "INVALID_CONFIG",
              `${field.label} must be a whole number between ${field.min} and ${field.max}.`,
              path,
            );
          }
        }
      }
      for (const field of def.configFields) {
        if (!field.optional && data.config[field.key] === undefined) {
          // Missing config values fall back to documented defaults.
          continue;
        }
      }
    }
  }
}

function validateEdges(document: FlowDocument, nodeMap: Map<string, FlowNode>, issues: FlowIssue[]): void {
  const seenEdgeIds = new Set<string>();
  const usedOutputs = new Map<string, number>();

  for (const edge of document.edges) {
    const basePath = `edges[${edge.id ?? "?"}]`;
    if (typeof edge.id !== "string" || !ID_RE.test(edge.id)) {
      issues.push({ code: "INVALID_EDGE", message: "Edge id is invalid.", path: `${basePath}.id` });
    } else if (seenEdgeIds.has(edge.id)) {
      issues.push({ code: "DUPLICATE_ID", message: `Duplicate edge id "${edge.id}".`, edgeId: edge.id });
    } else {
      seenEdgeIds.add(edge.id);
    }

    const source = nodeMap.get(edge.source);
    const target = nodeMap.get(edge.target);
    if (!source) {
      issues.push({
        code: "MISSING_NODE",
        message: `Connection starts from a step that does not exist ("${String(edge.source)}").`,
        edgeId: edge.id,
        nodeId: edge.source,
      });
    }
    if (!target) {
      issues.push({
        code: "MISSING_NODE",
        message: `Connection ends at a step that does not exist ("${String(edge.target)}").`,
        edgeId: edge.id,
        nodeId: edge.target,
      });
    }
    if (!source || !target) continue;

    if (edge.source === edge.target) {
      issues.push({
        code: "SELF_LOOP",
        message: "A step cannot connect to itself.",
        edgeId: edge.id,
        nodeId: source.id,
      });
      continue;
    }

    if (target.type === "trigger") {
      issues.push({
        code: "TRIGGER_INCOMING",
        message: "The trigger cannot have incoming connections.",
        edgeId: edge.id,
        nodeId: target.id,
      });
    }

    if (isBranchType(source.type)) {
      const outputs = source.data.outputs ?? [];
      if (typeof edge.sourceHandle !== "string" || edge.sourceHandle.length === 0) {
        issues.push({
          code: "INVALID_HANDLE",
          message: "Choose which branch this connection leaves from.",
          edgeId: edge.id,
          nodeId: source.id,
        });
        continue;
      }
      if (!outputs.some((output) => output.key === edge.sourceHandle)) {
        issues.push({
          code: "INVALID_HANDLE",
          message: `Branch "${edge.sourceHandle}" does not exist on "${source.data.title}".`,
          edgeId: edge.id,
          nodeId: source.id,
        });
        continue;
      }
      const usageKey = `${source.id}:${edge.sourceHandle}`;
      const count = usedOutputs.get(usageKey) ?? 0;
      if (count >= 1) {
        const label = outputs.find((output) => output.key === edge.sourceHandle)?.label ?? edge.sourceHandle;
        issues.push({
          code: "DUPLICATE_OUTPUT",
          message: `Branch "${label}" already has a next step. Each branch can connect to one step.`,
          edgeId: edge.id,
          nodeId: source.id,
        });
      }
      usedOutputs.set(usageKey, count + 1);
    } else {
      if (edge.sourceHandle !== undefined && edge.sourceHandle !== null) {
        issues.push({
          code: "INVALID_HANDLE",
          message: "This node type has a single output and does not take a branch handle.",
          edgeId: edge.id,
          nodeId: source.id,
        });
        continue;
      }
      const count = usedOutputs.get(`${source.id}:out`) ?? 0;
      if (count >= 1) {
        issues.push({
          code: "FAN_OUT",
          message: `"${source.data.title}" already connects to a next step. Add a branch node to split the flow.`,
          edgeId: edge.id,
          nodeId: source.id,
        });
      }
      usedOutputs.set(`${source.id}:out`, count + 1);
    }
  }
}

function detectCycle(document: FlowDocument, issues: FlowIssue[]): void {
  const adjacency = new Map<string, FlowEdge[]>();
  for (const node of document.nodes) adjacency.set(node.id, []);
  for (const edge of document.edges) {
    if (adjacency.has(edge.source) && adjacency.has(edge.target) && edge.source !== edge.target) {
      adjacency.get(edge.source)!.push(edge);
    }
  }
  const state = new Map<string, 0 | 1 | 2>();
  let cycleEdge: FlowEdge | null = null;

  const visit = (nodeId: string): boolean => {
    state.set(nodeId, 1);
    for (const edge of adjacency.get(nodeId) ?? []) {
      const next = state.get(edge.target) ?? 0;
      if (next === 1) {
        cycleEdge = edge;
        return true;
      }
      if (next === 0 && visit(edge.target)) return true;
    }
    state.set(nodeId, 2);
    return false;
  };

  for (const node of document.nodes) {
    if ((state.get(node.id) ?? 0) === 0 && visit(node.id)) break;
  }

  if (cycleEdge) {
    const edge = cycleEdge as FlowEdge;
    issues.push({
      code: "CYCLE",
      message: "Connections cannot loop back. Workflows must move forward.",
      edgeId: edge.id,
      nodeId: edge.source,
    });
  }
}

function validateDraftInternal(document: FlowDocument): FlowIssue[] {
  const issues: FlowIssue[] = [];

  if (!isRecord(document)) {
    return [{ code: "INVALID_DOCUMENT", message: "Flow document must be an object." }];
  }
  if (document.schemaVersion !== FLOW_SCHEMA_VERSION) {
    issues.push({
      code: "INVALID_DOCUMENT",
      message: "Unsupported flow schema version.",
      path: "schemaVersion",
    });
  }
  if (!Array.isArray(document.nodes)) {
    issues.push({ code: "INVALID_DOCUMENT", message: "Flow nodes must be an array.", path: "nodes" });
  }
  if (!Array.isArray(document.edges)) {
    issues.push({ code: "INVALID_DOCUMENT", message: "Flow edges must be an array.", path: "edges" });
  }
  if (issues.length > 0 && (!Array.isArray(document.nodes) || !Array.isArray(document.edges))) {
    return issues;
  }

  if (document.nodes.length > MAX_NODES) {
    issues.push({
      code: "LIMIT_EXCEEDED",
      message: `A workflow can have at most ${MAX_NODES} steps (currently ${document.nodes.length}).`,
    });
  }
  if (document.edges.length > MAX_EDGES) {
    issues.push({
      code: "LIMIT_EXCEEDED",
      message: `A workflow can have at most ${MAX_EDGES} connections (currently ${document.edges.length}).`,
    });
  }

  const nodeMap = new Map<string, FlowNode>();
  for (const node of document.nodes) {
    const raw = node as unknown;
    if (!isRecord(raw)) {
      issues.push({ code: "INVALID_DOCUMENT", message: "Each node must be an object." });
      continue;
    }
    const candidate = node as FlowNode;
    if (typeof candidate.id !== "string" || !ID_RE.test(candidate.id)) {
      issues.push({
        code: "INVALID_DOCUMENT",
        message: "Node id is missing or has an invalid format.",
        nodeId: typeof candidate.id === "string" ? candidate.id : undefined,
      });
      continue;
    }
    if (nodeMap.has(candidate.id)) {
      issues.push({
        code: "DUPLICATE_ID",
        message: `Duplicate node id "${candidate.id}".`,
        nodeId: candidate.id,
      });
      continue;
    }
    nodeMap.set(candidate.id, candidate);

    if (typeof candidate.type !== "string" || !VALID_TYPES.has(candidate.type)) {
      issues.push({
        code: "INVALID_DATA",
        message: `Unknown node type "${String(candidate.type)}".`,
        nodeId: candidate.id,
      });
      continue;
    }
    const position = candidate.position as unknown;
    if (
      !isRecord(position) ||
      !isFiniteNumber(position.x) ||
      !isFiniteNumber(position.y) ||
      Math.abs(position.x) > POSITION_LIMIT ||
      Math.abs(position.y) > POSITION_LIMIT
    ) {
      issues.push({
        code: "INVALID_POSITION",
        message: "Node position is invalid.",
        nodeId: candidate.id,
        path: `nodes[${candidate.id}].position`,
      });
    }
    validateNodeData(candidate, issues);
  }

  validateEdges(document, nodeMap, issues);
  detectCycle(document, issues);
  return issues;
}

/** Structural validation used for autosave. Flows may still be incomplete. */
export function validateDraft(document: FlowDocument): ValidationResult {
  const issues = validateDraftInternal(document);
  return { ok: issues.length === 0, issues };
}

/** Full validation required before Preview, AI apply, or finalization. */
export function validateFlowStrict(document: FlowDocument): ValidationResult {
  const issues = validateDraftInternal(document);
  const nodeMap = new Map(document.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, FlowEdge[]>();
  for (const edge of document.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source)!.push(edge);
  }

  const triggers = document.nodes.filter((node) => node.type === "trigger");
  if (triggers.length === 0) {
    issues.push({ code: "MISSING_TRIGGER", message: "Add a Trigger step to start the workflow." });
  } else if (triggers.length > 1) {
    for (const extra of triggers.slice(1)) {
      issues.push({
        code: "DUPLICATE_TRIGGER",
        message: `Only one Trigger is allowed ("${extra.data.title || extra.id}" is extra).`,
        nodeId: extra.id,
      });
    }
  }

  const trigger = triggers[0];
  if (trigger) {
    const reachable = new Set<string>([trigger.id]);
    const queue: string[] = [trigger.id];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of outgoing.get(current) ?? []) {
        if (!nodeMap.has(edge.target)) continue;
        if (!reachable.has(edge.target)) {
          reachable.add(edge.target);
          queue.push(edge.target);
        }
      }
    }

    for (const node of document.nodes) {
      if (!reachable.has(node.id)) {
        issues.push({
          code: "UNREACHABLE_NODE",
          message: `"${node.data?.title || node.id}" is not connected to the Trigger.`,
          nodeId: node.id,
        });
      }
    }

    let terminalCount = 0;
    for (const node of document.nodes) {
      if (!reachable.has(node.id)) continue;
      const edges = outgoing.get(node.id) ?? [];
      if (isBranchType(node.type)) {
        const outputs = node.data.outputs ?? [];
        for (const output of outputs) {
          const count = edges.filter((edge) => edge.sourceHandle === output.key).length;
          if (count === 0) {
            issues.push({
              code: "UNUSED_OUTPUT",
              message: `Connect the "${output.label}" branch of "${node.data.title}" to a next step.`,
              nodeId: node.id,
              path: `nodes[${node.id}].data.outputs.${output.key}`,
            });
          }
        }
      } else if (edges.length === 0) {
        terminalCount += 1;
      }
    }

    if (terminalCount === 0 && !issues.some((issue) => issue.code === "CYCLE")) {
      issues.push({
        code: "NO_TERMINAL",
        message: "Every path should finish at a step with no outgoing connection.",
      });
    }
  }

  return { ok: issues.length === 0, issues };
}

function reaches(document: FlowDocument, from: string, to: string): boolean {
  if (from === to) return true;
  const adjacency = new Map<string, string[]>();
  for (const edge of document.edges) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    adjacency.get(edge.source)!.push(edge.target);
  }
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const next of adjacency.get(current) ?? []) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return false;
}

export function normalizeSourceHandle(
  sourceNode: FlowNode,
  sourceHandle: string | null | undefined,
): { ok: true; sourceHandle?: string } | { ok: false; reason: string } {
  if (isBranchType(sourceNode.type)) {
    const key = typeof sourceHandle === "string" ? sourceHandle : "";
    if (!key || !(sourceNode.data.outputs ?? []).some((output) => output.key === key)) {
      return { ok: false, reason: "Choose a valid branch to connect from." };
    }
    return { ok: true, sourceHandle: key };
  }
  if (sourceHandle !== undefined && sourceHandle !== null && sourceHandle !== "" && sourceHandle !== "out") {
    return { ok: false, reason: "This step has a single output." };
  }
  return { ok: true };
}

export function canConnect(document: FlowDocument, candidate: ConnectionCandidate): ConnectionCheck {
  const { source, target, sourceHandle } = candidate;
  if (!source || !target) {
    return { ok: false, code: "INVALID_EDGE", reason: "Both ends of a connection need a step." };
  }
  if (source === target) {
    return { ok: false, code: "SELF_LOOP", reason: "A step cannot connect to itself." };
  }
  const sourceNode = document.nodes.find((node) => node.id === source);
  const targetNode = document.nodes.find((node) => node.id === target);
  if (!sourceNode || !targetNode) {
    return { ok: false, code: "MISSING_NODE", reason: "That step no longer exists." };
  }
  if (targetNode.type === "trigger") {
    return { ok: false, code: "TRIGGER_INCOMING", reason: "The trigger cannot have incoming connections." };
  }
  if (document.edges.length >= MAX_EDGES) {
    return {
      ok: false,
      code: "LIMIT_EXCEEDED",
      reason: `A workflow can have at most ${MAX_EDGES} connections.`,
    };
  }

  const handle = normalizeSourceHandle(sourceNode, sourceHandle);
  if (!handle.ok) {
    return { ok: false, code: "INVALID_HANDLE", reason: handle.reason };
  }

  if (isBranchType(sourceNode.type)) {
    const key = handle.sourceHandle!;
    const existing = document.edges.some(
      (edge) => edge.source === source && edge.sourceHandle === key,
    );
    if (existing) {
      const label = sourceNode.data.outputs?.find((output) => output.key === key)?.label ?? key;
      return {
        ok: false,
        code: "DUPLICATE_OUTPUT",
        reason: `Branch "${label}" already connects to a step.`,
      };
    }
  } else {
    const existing = document.edges.some((edge) => edge.source === source);
    if (existing) {
      return {
        ok: false,
        code: "FAN_OUT",
        reason: `"${sourceNode.data.title}" already connects to a step. Add a branch to split the flow.`,
      };
    }
  }

  if (document.edges.some((edge) => edge.source === source && edge.target === target && (edge.sourceHandle ?? "") === (handle.sourceHandle ?? ""))) {
    return { ok: false, code: "DUPLICATE_OUTPUT", reason: "Those steps are already connected." };
  }

  if (reaches(document, target, source)) {
    return { ok: false, code: "CYCLE", reason: "This connection would create a loop." };
  }

  return { ok: true };
}

export function isValidNodeType(value: unknown): value is FlowNodeType {
  return typeof value === "string" && VALID_TYPES.has(value);
}
