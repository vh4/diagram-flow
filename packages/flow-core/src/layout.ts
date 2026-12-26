import dagre from "@dagrejs/dagre";
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  type FlowDocument,
  type FlowNodeType,
} from "./types";
import { isBranchType } from "./node-defs";

export interface LayoutOptions {
  nodesep?: number;
  ranksep?: number;
  margin?: number;
}

const DEFAULT_NODESEP = 56;
const DEFAULT_RANKSEP = 84;
const DEFAULT_MARGIN = 32;

function typeRank(type: FlowNodeType): number {
  if (type === "trigger") return 0;
  if (type === "merge") return 2;
  return 1;
}

/**
 * Deterministic top-down layout. Returns a new document with positions in
 * top-left coordinates. Existing node order is preserved.
 */
export function layoutFlow(document: FlowDocument, options: LayoutOptions = {}): FlowDocument {
  if (document.nodes.length === 0) return document;

  const nodesep = options.nodesep ?? DEFAULT_NODESEP;
  const ranksep = options.ranksep ?? DEFAULT_RANKSEP;
  const margin = options.margin ?? DEFAULT_MARGIN;

  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({
    rankdir: "TB",
    nodesep,
    ranksep,
    marginx: margin,
    marginy: margin,
    ranker: "network-simplex",
    acyclicer: "greedy",
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const nodeIds = new Set(document.nodes.map((node) => node.id));
  for (const node of document.nodes) {
    graph.setNode(node.id, {
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      rank: typeRank(node.type),
    });
  }

  const outputIndex = (sourceHandle: string | undefined): number => {
    if (!sourceHandle) return 0;
    if (sourceHandle === "true") return 0;
    if (sourceHandle === "false") return 1;
    const match = /^branch_(\d+)$/.exec(sourceHandle);
    if (match) return Math.max(0, Number(match[1]) - 1);
    return 99;
  };

  const edges = document.edges
    .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target) && edge.source !== edge.target)
    .slice()
    .sort((a, b) => {
      if (a.source !== b.source) return a.source < b.source ? -1 : 1;
      const delta = outputIndex(a.sourceHandle) - outputIndex(b.sourceHandle);
      if (delta !== 0) return delta;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  for (const edge of edges) {
    const weight = isBranchType(
      document.nodes.find((node) => node.id === edge.source)?.type ?? "action",
    )
      ? 2
      : 1;
    graph.setEdge(edge.source, edge.target, { weight, minlen: 1 }, edge.id);
  }

  try {
    dagre.layout(graph);
  } catch {
    return document;
  }

  const placed: Array<{ id: string; x: number; y: number }> = [];
  for (const node of document.nodes) {
    const laid = graph.node(node.id) as { x?: number; y?: number } | undefined;
    if (!laid || typeof laid.x !== "number" || typeof laid.y !== "number") continue;
    placed.push({
      id: node.id,
      x: laid.x - NODE_WIDTH / 2,
      y: laid.y - NODE_HEIGHT / 2,
    });
  }
  if (placed.length === 0) return document;

  const minX = Math.min(...placed.map((item) => item.x));
  const minY = Math.min(...placed.map((item) => item.y));
  const shiftX = margin - minX;
  const shiftY = margin - minY;
  const positionById = new Map(
    placed.map((item) => [
      item.id,
      { x: Math.round((item.x + shiftX) * 10) / 10, y: Math.round((item.y + shiftY) * 10) / 10 },
    ]),
  );

  return {
    ...document,
    nodes: document.nodes.map((node) => ({
      ...node,
      position: positionById.get(node.id) ?? node.position,
    })),
  };
}

/** Bounding box size of a laid-out document, used for fitView padding. */
export function flowBounds(document: FlowDocument): { width: number; height: number } {
  if (document.nodes.length === 0) return { width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of document.nodes) {
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + NODE_WIDTH);
    maxY = Math.max(maxY, node.position.y + NODE_HEIGHT);
  }
  return { width: maxX - minX, height: maxY - minY };
}
