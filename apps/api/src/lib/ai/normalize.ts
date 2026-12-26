import { randomUUID } from "node:crypto";
import {
  NODE_DEFS,
  getDefaultOutputs,
  isBranchType,
  layoutFlow,
  validateFlowStrict,
  type FlowConfigValue,
  type FlowDocument,
  type FlowEdge,
  type FlowIssue,
  type FlowNode,
  type FlowOutputSpec,
} from "@wb/flow-core";
import type { ProposeFlowInput } from "./schema";

export interface ProposalToolError {
  code: string;
  message: string;
  nodeId?: string;
}

export type NormalizeProposalResult =
  | { ok: true; title: string; summary: string; document: FlowDocument }
  | { ok: false; errors: ProposalToolError[] };

const MAX_REPORTED_ERRORS = 12;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function stripControls(value: string): string {
  return value.replace(CONTROL_CHARS_RE, "");
}

function collapseLine(value: string): string {
  return stripControls(value).replace(/\s+/g, " ").trim();
}

function normalizeDescription(value: string): string {
  const cleaned = stripControls(value.replace(/\r\n?/g, "\n")).replace(/\t/g, " ").trim();
  return cleaned
    .split("\n")
    .map((line) => line.replace(/[ ]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

function normalizeConfig(
  type: keyof typeof NODE_DEFS,
  provided: ProposeFlowInput["diagram"]["nodes"][number]["data"]["config"],
): Record<string, FlowConfigValue> | undefined {
  const def = NODE_DEFS[type];
  const merged: Record<string, FlowConfigValue> = { ...(def.configDefaults ?? {}) };

  if (provided) {
    const fields = new Map(def.configFields.map((field) => [field.key, field]));
    for (const [key, raw] of Object.entries(provided)) {
      if (raw === null || raw === undefined) continue;
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        const field = fields.get(key);
        if (trimmed.length === 0) {
          if (field && field.kind === "text") continue;
          if (!field) continue;
          merged[key] = "";
          continue;
        }
        if (field?.kind === "select") {
          if (type === "delay" && key === "durationUnit") {
            merged[key] = trimmed;
            continue;
          }
          const lower = trimmed.toLowerCase();
          const alias = lower.replace(/[\s-]+/g, "_");
          const match = field.options.find(
            (option) =>
              option.value.toLowerCase() === lower ||
              option.value.toLowerCase() === alias ||
              option.label.toLowerCase() === lower,
          );
          if (match) {
            merged[key] = match.value;
          } else if (!def.configDefaults || !(key in def.configDefaults)) {
            delete merged[key];
          }
          continue;
        }
        if (field?.kind === "number") {
          const numeric = Number(trimmed);
          if (Number.isFinite(numeric)) {
            merged[key] = numeric;
            continue;
          }
        }
        merged[key] = trimmed;
      } else {
        merged[key] = raw;
      }
    }
  }

  if (type === "delay" && typeof merged.durationUnit === "string") {
    const unit = merged.durationUnit.trim().toLowerCase();
    const rawValue = merged.durationValue;
    const numericValue =
      typeof rawValue === "number" ? rawValue : typeof rawValue === "string" ? Number(rawValue) : 1;
    const value = Number.isFinite(numericValue) && numericValue > 0 ? numericValue : 1;
    const unitAliases: Record<string, string> = {
      minute: "minutes",
      minutes: "minutes",
      min: "minutes",
      mins: "minutes",
      hour: "hours",
      hours: "hours",
      hr: "hours",
      hrs: "hours",
      day: "days",
      days: "days",
      daily: "days",
    };
    const secondAliases = new Set(["second", "seconds", "sec", "secs"]);
    const dayMultipliers: Record<string, number> = {
      week: 7,
      weeks: 7,
      wk: 7,
      wks: 7,
      weekly: 7,
      biweekly: 14,
      fortnight: 14,
      fortnights: 14,
      month: 30,
      months: 30,
      mo: 30,
      monthly: 30,
      quarter: 90,
      quarters: 90,
      quarterly: 90,
      year: 365,
      years: 365,
      yr: 365,
      yrs: 365,
      annual: 365,
      annually: 365,
      yearly: 365,
    };
    let durationValue = value;
    if (secondAliases.has(unit)) {
      merged.durationUnit = "minutes";
      durationValue = Math.max(1, Math.round(value / 60));
    } else if (unitAliases[unit]) {
      merged.durationUnit = unitAliases[unit];
    } else if (dayMultipliers[unit]) {
      merged.durationUnit = "days";
      durationValue = Math.round(value * dayMultipliers[unit]);
    } else {
      const defaultUnit = def.configDefaults?.durationUnit;
      merged.durationUnit = typeof defaultUnit === "string" ? defaultUnit : "hours";
    }
    const numberField = def.configFields.find((field) => field.key === "durationValue");
    if (numberField?.kind === "number") {
      durationValue = Math.max(numberField.min, Math.min(numberField.max, Math.round(durationValue)));
    } else {
      durationValue = Math.max(1, Math.round(durationValue));
    }
    merged.durationValue = durationValue;
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

function normalizeOutputs(
  type: keyof typeof NODE_DEFS,
  provided: ProposeFlowInput["diagram"]["nodes"][number]["data"]["outputs"],
): FlowOutputSpec[] | undefined {
  if (isBranchType(type)) {
    if (!provided || provided.length === 0) {
      return getDefaultOutputs(type) ?? [];
    }
    return provided.map((output) => ({
      key: output.key.trim(),
      label: collapseLine(output.label).slice(0, 32) || output.key.trim(),
    }));
  }
  if (!provided || provided.length === 0) return undefined;
  return provided.map((output) => ({
    key: output.key.trim(),
    label: collapseLine(output.label).slice(0, 32) || output.key.trim(),
  }));
}

function handleAlias(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeDecisionOutputs(
  provided: ProposeFlowInput["diagram"]["nodes"][number]["data"]["outputs"],
  fallback: FlowOutputSpec[],
): { outputs: FlowOutputSpec[]; remap?: Map<string, string> } {
  const source =
    provided && provided.length > 0
      ? provided.map((output) => ({
          key: output.key.trim(),
          label: collapseLine(output.label).slice(0, 32) || output.key.trim(),
        }))
      : fallback;
  if (source.length !== 2) return { outputs: source };

  const first = source[0]!;
  const second = source[1]!;
  if (first.key === "true" && second.key === "false") {
    return { outputs: source };
  }
  const trueOutput = source.find((output) => output.key === "true");
  const falseOutput = source.find((output) => output.key === "false");
  if (trueOutput && falseOutput) {
    return { outputs: [trueOutput, falseOutput] };
  }

  const remap = new Map<string, string>();
  if (first.key !== "true") remap.set(first.key, "true");
  if (second.key !== "false") remap.set(second.key, "false");
  return {
    outputs: [
      { ...first, key: "true" },
      { ...second, key: "false" },
    ],
    remap: remap.size > 0 ? remap : undefined,
  };
}

function findCycleEdge(nodes: FlowNode[], edges: FlowEdge[]): FlowEdge | null {
  const adjacency = new Map<string, FlowEdge[]>();
  for (const node of nodes) adjacency.set(node.id, []);
  for (const edge of edges) {
    if (adjacency.has(edge.source) && adjacency.has(edge.target) && edge.source !== edge.target) {
      adjacency.get(edge.source)!.push(edge);
    }
  }
  const state = new Map<string, 0 | 1 | 2>();
  let found: FlowEdge | null = null;
  const visit = (nodeId: string): boolean => {
    state.set(nodeId, 1);
    for (const edge of adjacency.get(nodeId) ?? []) {
      const next = state.get(edge.target) ?? 0;
      if (next === 1) {
        found = edge;
        return true;
      }
      if (next === 0 && visit(edge.target)) return true;
    }
    state.set(nodeId, 2);
    return false;
  };
  for (const node of nodes) {
    if ((state.get(node.id) ?? 0) === 0 && visit(node.id)) break;
  }
  return found;
}

function repairCycles(nodes: FlowNode[], edges: FlowEdge[]): void {
  const guard = edges.length + 2;
  for (let attempt = 0; attempt < guard; attempt += 1) {
    const edge = findCycleEdge(nodes, edges);
    if (!edge) return;
    const source = nodes.find((node) => node.id === edge.source);
    const target = nodes.find((node) => node.id === edge.target);
    const sourceTitle = source?.data.title ?? "langkah sebelumnya";
    const isIndonesian = /(?:tidak|dan|yang|untuk|dengan|data|simpan|validasi|perbaiki|ulangi|tampilkan|pesan|kesalahan|kembali|proses|selesai|fitur|laporan|pengguna|aplikasi|hasil|masuk)/i.test(
      `${sourceTitle} ${target?.data.title ?? ""}`,
    );
    const existingIds = new Set(nodes.map((node) => node.id));
    const hasLeaf = nodes.some(
      (node) => node.id !== edge.source && !edges.some((item) => item.source === node.id),
    );
    if (hasLeaf && nodes.length >= 30) {
      const leaf = nodes
        .filter((node) => node.id !== edge.source && !edges.some((item) => item.source === node.id))
        .at(-1);
      if (leaf) {
        edge.target = leaf.id;
        continue;
      }
    }
    let autoId = `auto_leaf_${attempt + 1}`;
    while (existingIds.has(autoId)) autoId = `${autoId}_2`;
    const title = isIndonesian ? `Tindak lanjut: ${sourceTitle}` : `Follow-up: ${sourceTitle}`;
    const description = isIndonesian
      ? `Cabang ini berakhir sebagai langkah tindak lanjut setelah "${sourceTitle}". Pengguna menyelesaikan perbaikan atau mengulangi proses dari layar awal tanpa koneksi balik ke langkah sebelumnya; setelah itu status akhir diperbarui dan alur selesai.`
      : `This branch ends at a follow-up step after "${sourceTitle}". The user completes the correction or restarts the process from the initial screen without a back-connection to an earlier step; the final status is then updated and the flow finishes.`;
    nodes.push({
      id: autoId,
      type: "action",
      position: { x: 0, y: 0 },
      data: {
        title: title.slice(0, 80),
        subtitle: isIndonesian ? "Tindak lanjut" : "Follow-up",
        description,
      },
    });
    edge.target = autoId;
  }
}

function formatProposalErrors(issues: FlowIssue[], document: FlowDocument): ProposalToolError[] {
  return issues.slice(0, MAX_REPORTED_ERRORS).map((issue) => {
    if (issue.code === "CYCLE" && issue.edgeId) {
      const edge = document.edges.find((item) => item.id === issue.edgeId);
      if (edge) {
        const sourceTitle = document.nodes.find((node) => node.id === edge.source)?.data.title ?? edge.source;
        const targetTitle = document.nodes.find((node) => node.id === edge.target)?.data.title ?? edge.target;
        const handle = edge.sourceHandle ? ` [${edge.sourceHandle}]` : "";
        return {
          code: issue.code,
          message: `Connections cannot loop back: "${sourceTitle}"${handle} → "${targetTitle}" closes a cycle. Remove this connection and do NOT connect it to any earlier node. Route the branch to a NEW forward step (for example "Tampilkan pesan kesalahan dan panduan perbaikan" / "Show validation error and guidance") that ends as a terminal leaf with NO outgoing edge, or merge into a later step.`,
          nodeId: edge.source,
        };
      }
    }
    return {
      code: issue.code,
      message: issue.message,
      ...(issue.nodeId ? { nodeId: issue.nodeId } : {}),
    };
  });
}

export function normalizeProposal(
  input: ProposeFlowInput,
  _currentDocument: FlowDocument,
): NormalizeProposalResult {
  const title = collapseLine(input.title) || input.title.trim();
  const summary = collapseLine(input.summary) || input.summary.trim();

  const titleById = new Map(
    input.diagram.nodes.map((node) => [node.id, collapseLine(node.data.title) || node.id]),
  );
  const outgoingIndexesBySource = new Map<string, number[]>();
  input.diagram.edges.forEach((edge, index) => {
    const list = outgoingIndexesBySource.get(edge.source) ?? [];
    list.push(index);
    outgoingIndexesBySource.set(edge.source, list);
  });
  const autoBranchHandles = new Map<number, string>();
  const autoBranchOutputs = new Map<string, FlowOutputSpec[]>();
  const AUTO_BRANCH_TYPES = new Set<keyof typeof NODE_DEFS>([
    "action",
    "user_task",
    "notification",
    "delay",
    "loop",
    "sub_process",
    "exception",
  ]);

  const nodes: FlowNode[] = [];
  const handleRemaps = new Map<string, Map<string, string>>();
  const branches = new Map<string, { outputs: FlowOutputSpec[]; aliases: Map<string, string> }>();
  for (const node of input.diagram.nodes) {
    let nodeType: keyof typeof NODE_DEFS =
      node.type === "decision" && node.data.outputs && node.data.outputs.length > 2
        ? "conditional"
        : node.type;
    const outgoingIndexes = outgoingIndexesBySource.get(node.id) ?? [];
    if (AUTO_BRANCH_TYPES.has(nodeType) && outgoingIndexes.length >= 2 && outgoingIndexes.length <= 4) {
      nodeType = "conditional";
      const outputs: FlowOutputSpec[] = outgoingIndexes.map((edgeIndex, i) => {
        const edge = input.diagram.edges[edgeIndex]!;
        const targetTitle = titleById.get(edge.target) ?? `Opsi ${i + 1}`;
        const key = `branch_${i + 1}`;
        autoBranchHandles.set(edgeIndex, key);
        return { key, label: targetTitle.slice(0, 32) || `Opsi ${i + 1}` };
      });
      autoBranchOutputs.set(node.id, outputs);
    }
    const def = NODE_DEFS[nodeType];
    const data: FlowNode["data"] = {
      title: collapseLine(node.data.title) || def.defaultTitle,
      subtitle: node.data.subtitle ? collapseLine(node.data.subtitle) || def.defaultSubtitle : def.defaultSubtitle,
    };

    const description = node.data.description ? normalizeDescription(node.data.description) : "";
    if (description.length > 0) {
      data.description = description;
    }

    const autoOutputs = autoBranchOutputs.get(node.id);
    let outputs = autoOutputs ?? normalizeOutputs(nodeType, node.data.outputs);
    if (!autoOutputs && nodeType === "decision" && outputs) {
      const decision = normalizeDecisionOutputs(node.data.outputs, outputs);
      outputs = decision.outputs;
      if (decision.remap) handleRemaps.set(node.id, decision.remap);
    }
    if (outputs !== undefined) {
      data.outputs = outputs;
    }

    const config = autoOutputs ? undefined : normalizeConfig(nodeType, node.data.config);
    if (config !== undefined) {
      data.config = config;
    }

    nodes.push({
      id: node.id,
      type: nodeType,
      position: { x: 0, y: 0 },
      data,
    });

    if (isBranchType(nodeType) && outputs && outputs.length > 0) {
      const aliases = new Map<string, string>();
      for (const output of outputs) {
        aliases.set(output.key, output.key);
        aliases.set(handleAlias(output.key), output.key);
        aliases.set(handleAlias(output.label), output.key);
      }
      branches.set(node.id, { outputs, aliases });
    }
  }

  const edges: FlowEdge[] = [];
  const missingBySource = new Map<string, FlowEdge[]>();
  for (const [edgeIndex, edge] of input.diagram.edges.entries()) {
    let handle = autoBranchHandles.get(edgeIndex) ?? edge.sourceHandle?.trim();
    if (handle) {
      const remap = handleRemaps.get(edge.source);
      if (remap?.has(handle)) handle = remap.get(handle);
    }
    const branch = branches.get(edge.source);
    if (handle && branch) {
      const mapped = branch.aliases.get(handle) ?? branch.aliases.get(handleAlias(handle));
      if (mapped) handle = mapped;
    }
    const next: FlowEdge = {
      id: `e_${randomUUID()}`,
      source: edge.source,
      target: edge.target,
    };
    if (handle) {
      next.sourceHandle = handle;
    } else if (branch) {
      const list = missingBySource.get(edge.source) ?? [];
      list.push(next);
      missingBySource.set(edge.source, list);
    }
    edges.push(next);
  }

  for (const [sourceId, missing] of missingBySource) {
    const branch = branches.get(sourceId);
    if (!branch) continue;
    const usedHandles = new Set(
      edges
        .filter((edge) => edge.source === sourceId && edge.sourceHandle)
        .map((edge) => edge.sourceHandle as string),
    );
    const available = branch.outputs.map((output) => output.key).filter((key) => !usedHandles.has(key));
    if (available.length === 0 || missing.length !== available.length) continue;
    missing.forEach((edge, index) => {
      edge.sourceHandle = available[index]!;
    });
  }

  repairCycles(nodes, edges);

  const draft: FlowDocument = {
    schemaVersion: 1,
    nodes,
    edges,
  };

  const strict = validateFlowStrict(draft);
  if (!strict.ok) {
    return {
      ok: false,
      errors: formatProposalErrors(strict.issues, draft),
    };
  }

  let document: FlowDocument;
  try {
    document = layoutFlow(draft, { margin: 40 });
  } catch {
    return {
      ok: false,
      errors: [
        {
          code: "LAYOUT_FAILED",
          message: "The diagram could not be arranged automatically. Try simplifying the connections and try again.",
        },
      ],
    };
  }

  const recheck = validateFlowStrict(document);
  if (!recheck.ok) {
    return {
      ok: false,
      errors: formatProposalErrors(recheck.issues, document),
    };
  }

  return { ok: true, title, summary, document };
}
