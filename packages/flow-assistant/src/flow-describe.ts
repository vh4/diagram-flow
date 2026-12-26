import {
  isBranchType,
  validateFlowStrict,
  type FlowDocument,
  type FlowEdge,
  type FlowNode,
} from "@wb/flow-core";

export interface FlowPath {
  nodeIds: string[];
  titles: string[];
  branchLabels: string[];
  terminalId: string;
  terminalTitle: string;
}

function outputOrder(node: FlowNode, handle: string | undefined): number {
  if (!isBranchType(node.type)) return 0;
  const index = (node.data.outputs ?? []).findIndex((output) => output.key === handle);
  return index === -1 ? 99 : index;
}

function outputLabel(node: FlowNode, handle: string | undefined): string {
  if (!isBranchType(node.type)) return "";
  const outputs = node.data.outputs ?? [];
  return outputs.find((output) => output.key === handle)?.label ?? handle ?? "Branch";
}

export function enumeratePaths(document: FlowDocument, maxPaths = 24): FlowPath[] {
  const nodeMap = new Map(document.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, FlowEdge[]>();
  for (const edge of document.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    outgoing.get(edge.source)!.push(edge);
  }
  for (const [id, edges] of outgoing) {
    const source = nodeMap.get(id);
    edges.sort((a, b) => {
      if (!source) return 0;
      const delta = outputOrder(source, a.sourceHandle) - outputOrder(source, b.sourceHandle);
      if (delta !== 0) return delta;
      return a.id < b.id ? -1 : 1;
    });
  }

  const triggers = document.nodes.filter((node) => node.type === "trigger");
  if (triggers.length !== 1) return [];
  const trigger = triggers[0];
  const paths: FlowPath[] = [];

  const walk = (
    node: FlowNode,
    nodeIds: string[],
    titles: string[],
    branchLabels: string[],
    visiting: Set<string>,
  ): void => {
    if (paths.length >= maxPaths) return;
    const edges = outgoing.get(node.id) ?? [];
    if (edges.length === 0) {
      paths.push({
        nodeIds: [...nodeIds],
        titles: [...titles],
        branchLabels: [...branchLabels],
        terminalId: node.id,
        terminalTitle: node.data.title,
      });
      return;
    }
    for (const edge of edges) {
      const target = nodeMap.get(edge.target);
      if (!target || visiting.has(target.id)) continue;
      const isBranch = isBranchType(node.type);
      const nextBranchLabels = isBranch ? [...branchLabels, outputLabel(node, edge.sourceHandle)] : branchLabels;
      visiting.add(target.id);
      walk(target, [...nodeIds, target.id], [...titles, target.data.title], nextBranchLabels, visiting);
      visiting.delete(target.id);
    }
  };

  walk(trigger, [trigger.id], [trigger.data.title], [], new Set([trigger.id]));
  return paths;
}

export function describeNodeList(titles: string[], max = 8): string {
  if (titles.length <= max) return titles.join(" → ");
  return `${titles.slice(0, max).join(" → ")} → … → ${titles[titles.length - 1]}`;
}

export interface DescribeOptions {
  /** First sentence, e.g. "Created a customer support triage flow." */
  intro?: string;
  /** Optional short note appended after the bullets (max 2 sentences). */
  note?: string;
}

/**
 * Produces the brief assistant explanation format: one outcome sentence,
 * 2–4 bullets grounded in the actual diagram paths, and an optional note.
 */
export function describeFlow(document: FlowDocument, options: DescribeOptions = {}): string {
  if (document.nodes.length === 0) {
    return (
      options.intro ??
      "There isn't a diagram yet. Describe the process you have in mind — who or what starts it, the steps, and how it ends — and I'll draw the first draft."
    );
  }

  const strict = validateFlowStrict(document);
  const nodeMap = new Map(document.nodes.map((node) => [node.id, node]));
  const triggers = document.nodes.filter((node) => node.type === "trigger");
  const paths = strict.ok ? enumeratePaths(document) : [];

  if (!strict.ok || paths.length === 0) {
    const titles = document.nodes.slice(0, 8).map((node) => node.data.title);
    const bulletList = titles.map((title) => `- ${title}`);
    const intro =
      options.intro ??
      "The current diagram isn't complete yet, so here's what's on the canvas:";
    return [intro, "", ...bulletList].join("\n");
  }

  const trigger = triggers[0];
  const branchNodes = document.nodes.filter((node) => isBranchType(node.type));
  const hasBranches = paths.some((path) => path.branchLabels.length > 0);
  const bullets: string[] = [];

  if (!hasBranches) {
    const path = paths[0];
    bullets.push(`It starts at **${path.titles[0]}**.`);
    if (path.titles.length > 2) {
      bullets.push(`It runs through ${describeNodeList(path.titles.slice(1, -1), 7)}.`);
    } else if (path.titles.length === 2) {
      bullets.push(`It goes straight to **${path.titles[1]}**.`);
    }
    bullets.push(`It finishes at **${path.terminalTitle}**.`);
  } else {
    const firstBranchIndex = paths[0].nodeIds.findIndex((id) => {
      const node = nodeMap.get(id);
      return node ? isBranchType(node.type) : false;
    });
    const prefixTitles = firstBranchIndex >= 0 ? paths[0].titles.slice(0, firstBranchIndex + 1) : [trigger.data.title];
    if (prefixTitles.length > 1) {
      bullets.push(`It starts at **${prefixTitles[0]}**, then ${describeNodeList(prefixTitles.slice(1), 4)}.`);
    } else {
      bullets.push(`It starts at **${prefixTitles[0]}** and branches right away.`);
    }

    const remaining = Math.max(1, 4 - bullets.length);
    const shownPaths = paths.slice(0, remaining);
    for (const path of shownPaths) {
      const prefixLabel = path.branchLabels.join(" → ");
      const firstBranchIdx = path.nodeIds.findIndex((id) => {
        const node = nodeMap.get(id);
        return node ? isBranchType(node.type) : false;
      });
      // Skip nodes up to and including the first branch (already in the intro
      // bullet) plus repeated merge chains so each bullet stays scannable.
      const steps = path.titles.slice(firstBranchIdx + 1);
      const compact =
        steps.length > 6 ? [...steps.slice(0, 5), "…", steps[steps.length - 1]] : steps;
      const tail = compact.length > 0 ? ` → ${compact.join(" → ")}` : "";
      bullets.push(`**${prefixLabel}**:${tail}.`);
    }

    const remainingPaths = paths.length - shownPaths.length;
    if (remainingPaths > 0) {
      const lastIndex = bullets.length - 1;
      bullets[lastIndex] = `${bullets[lastIndex].replace(/\.$/, "")} (plus ${remainingPaths} more path${remainingPaths > 1 ? "s" : ""}).`;
    }

    if (bullets.length < 4) {
      const merges = document.nodes.filter((node) => node.type === "merge");
      if (merges.length > 0) {
        const mergeTitles = merges.slice(0, 2).map((node) => `**${node.data.title}**`).join(" and ");
        bullets.push(`${mergeTitles} wait${merges.length === 1 ? "s" : ""} for every incoming branch before continuing.`);
      }
    }
  }

  const branchTitles = branchNodes.slice(0, 2).map((node) => node.data.title);
  const defaultIntro = hasBranches
    ? branchTitles.length > 0
      ? `This flow has ${document.nodes.length} steps and ${paths.length} paths through ${branchTitles.map((t) => `**${t}**`).join(" and ")}.`
      : `This flow has ${document.nodes.length} steps and ${paths.length} paths.`
    : `This flow has ${document.nodes.length} step${document.nodes.length === 1 ? "" : "s"} in a single path.`;

  const lines = [options.intro ?? defaultIntro, "", ...bullets.map((bullet) => `- ${bullet}`)];
  if (options.note) {
    lines.push("", options.note);
  }
  return lines.join("\n");
}

/** Short one-line path summary, e.g. for stale proposal copy. */
export function terminalTitles(document: FlowDocument): string[] {
  if (document.nodes.length === 0) return [];
  const targets = new Set(document.edges.map((edge) => edge.target));
  return document.nodes.filter((node) => !targets.has(node.id)).map((node) => node.data.title);
}
