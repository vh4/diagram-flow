import type { FlowDocument, FlowEdge, FlowNode, PlaybackPlan } from "./types";

export const NODE_PULSE_MS = 1800;
export const EDGE_TRAVEL_MS = 900;
export const TAIL_MS = 900;
const NODE_HOLD_MAX_MS = 2600;

function nodeHoldMs(node: FlowNode): number {
  const length = node.data.description?.trim().length ?? 0;
  const paced = Math.round(1200 + length * 2.5);
  return Math.min(NODE_HOLD_MAX_MS, Math.max(NODE_PULSE_MS, paced));
}

/**
 * Deterministic presentation plan. Steps play one at a time in left-to-right
 * visual order: a branch plays fully before the next branch to its right,
 * joins wait for every incoming branch, and each node holds long enough to
 * read its detail. Returns null when the flow is structurally invalid.
 */
export function buildPlaybackPlan(document: FlowDocument): PlaybackPlan | null {
  const nodes = document.nodes;
  if (nodes.length === 0) return null;

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const triggers = nodes.filter((node) => node.type === "trigger");
  if (triggers.length !== 1) return null;
  const trigger = triggers[0];

  const outgoing = new Map<string, FlowEdge[]>();
  const incoming = new Map<string, FlowEdge[]>();
  for (const node of nodes) {
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }
  for (const edge of document.edges) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) return null;
    if (edge.source === edge.target) return null;
    outgoing.get(edge.source)!.push(edge);
    incoming.get(edge.target)!.push(edge);
  }

  const reachable = new Set<string>([trigger.id]);
  const stack = [trigger.id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const edge of outgoing.get(current) ?? []) {
      if (!reachable.has(edge.target)) {
        reachable.add(edge.target);
        stack.push(edge.target);
      }
    }
  }
  for (const node of nodes) {
    if (!reachable.has(node.id)) return null;
  }

  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const byVisualOrder = (a: FlowNode, b: FlowNode): number => {
    if (Math.abs(a.position.x - b.position.x) > 1) return a.position.x - b.position.x;
    if (Math.abs(a.position.y - b.position.y) > 1) return a.position.y - b.position.y;
    return index.get(a.id)! - index.get(b.id)!;
  };

  const indegree = new Map<string, number>();
  for (const node of nodes) indegree.set(node.id, incoming.get(node.id)!.length);
  const ready: FlowNode[] = nodes.filter((node) => indegree.get(node.id) === 0).sort(byVisualOrder);
  const topo: FlowNode[] = [];
  while (ready.length > 0) {
    const current = ready.shift()!;
    topo.push(current);
    for (const edge of outgoing.get(current.id) ?? []) {
      const next = indegree.get(edge.target)! - 1;
      indegree.set(edge.target, next);
      if (next === 0) ready.push(nodeMap.get(edge.target)!);
    }
    ready.sort(byVisualOrder);
  }
  if (topo.length !== nodes.length) return null;

  const nodeRuns: PlaybackPlan["nodeRuns"] = {};
  const edgeRuns: PlaybackPlan["edgeRuns"] = {};
  let cursor = 0;

  for (const node of topo) {
    let startMs = 0;
    if (node.id !== trigger.id) {
      const incomingEdges = incoming.get(node.id) ?? [];
      if (incomingEdges.length === 0) return null;
      startMs = cursor + EDGE_TRAVEL_MS;
      for (const edge of incomingEdges) {
        edgeRuns[edge.id] = { id: edge.id, startMs: cursor, endMs: startMs };
      }
    }
    const endMs = startMs + nodeHoldMs(node);
    nodeRuns[node.id] = { id: node.id, startMs, endMs };
    cursor = endMs;
  }

  const terminalNodeIds = nodes
    .filter((node) => (outgoing.get(node.id) ?? []).length === 0)
    .map((node) => node.id);

  const order = topo.map((node) => node.id);
  const stepNumber: Record<string, number> = {};
  order.forEach((id, i) => {
    stepNumber[id] = i + 1;
  });

  return {
    nodeRuns,
    edgeRuns,
    order,
    totalMs: cursor + TAIL_MS,
    terminalNodeIds,
    stepNumber,
  };
}

/** Total duration from trigger start to final arrival (without tail). */
export function playbackArrivalMs(plan: PlaybackPlan): number {
  return Math.max(0, ...Object.values(plan.edgeRuns).map((run) => run.endMs), ...Object.values(plan.nodeRuns).map((run) => run.endMs));
}

export function formatDurationMs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
