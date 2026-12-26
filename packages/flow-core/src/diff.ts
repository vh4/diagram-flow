import type { FlowDocument, FlowEdge, FlowNode, ProposalDiff } from "./types";

function stableDataKey(node: FlowNode): string {
  const data = node.data;
  return JSON.stringify({
    type: node.type,
    title: data.title,
    subtitle: data.subtitle ?? null,
    description: data.description ?? null,
    outputs: data.outputs ?? null,
    config: data.config ?? null,
  });
}

/** Semantic diff ignoring layout positions. */
export function diffDocuments(previous: FlowDocument, next: FlowDocument): ProposalDiff {
  const prevNodes = new Map(previous.nodes.map((node) => [node.id, node]));
  const nextNodes = new Map(next.nodes.map((node) => [node.id, node]));

  let addedNodes = 0;
  let removedNodes = 0;
  let updatedNodes = 0;

  for (const node of next.nodes) {
    const before = prevNodes.get(node.id);
    if (!before) {
      addedNodes += 1;
    } else if (stableDataKey(before) !== stableDataKey(node)) {
      updatedNodes += 1;
    }
  }
  for (const node of previous.nodes) {
    if (!nextNodes.has(node.id)) removedNodes += 1;
  }

  const prevEdges = new Map(previous.edges.map((edge) => [edge.id, edge]));
  const nextEdges = new Map(next.edges.map((edge) => [edge.id, edge]));

  let addedEdges = 0;
  let removedEdges = 0;

  for (const edge of next.edges) {
    const before = prevEdges.get(edge.id);
    if (!before) {
      addedEdges += 1;
    } else if (
      before.source !== edge.source ||
      before.target !== edge.target ||
      (before.sourceHandle ?? null) !== (edge.sourceHandle ?? null)
    ) {
      addedEdges += 1;
      removedEdges += 1;
    }
  }
  for (const edge of previous.edges) {
    if (!nextEdges.has(edge.id)) removedEdges += 1;
  }

  return {
    nodes: { added: addedNodes, removed: removedNodes, updated: updatedNodes },
    edges: { added: addedEdges, removed: removedEdges },
  };
}

export function totalDiffChanges(diff: ProposalDiff): number {
  return (
    diff.nodes.added +
    diff.nodes.removed +
    diff.nodes.updated +
    diff.edges.added +
    diff.edges.removed
  );
}

export function edgeSignature(edge: Pick<FlowEdge, "source" | "target" | "sourceHandle">): string {
  return `${edge.source}->${edge.target}:${edge.sourceHandle ?? ""}`;
}
