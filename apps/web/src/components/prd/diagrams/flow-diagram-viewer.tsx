"use client";

import { memo, useEffect, useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import {
  NODE_DEFS,
  NODE_HEIGHT,
  NODE_WIDTH,
  getOutputLabel,
  layoutFlow,
  type FlowDocument,
  type FlowNode,
  type FlowNodeData,
  type FlowNodeType,
} from "@wb/flow-core";
import { NodeIcon, NodeIconTile } from "@/components/flow/node-visuals";
import { Badge } from "@/components/ui/badge";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { cn } from "@/lib/utils";

interface ReadOnlyFlowNodeData extends FlowNodeData {
  isSelected?: boolean;
  onSelect?: (nodeId: string) => void;
  [key: string]: unknown;
}

type ReadOnlyRFNode = Node<ReadOnlyFlowNodeData, FlowNodeType>;

interface ReadOnlyFlowEdgeData {
  [key: string]: unknown;
}

type ReadOnlyRFEdge = Edge<ReadOnlyFlowEdgeData>;

const ReadOnlyNode = memo(function ReadOnlyNode({ id, data, type }: NodeProps<ReadOnlyRFNode>) {
  const nodeType = (type ?? "action") as FlowNodeType;
  const def = NODE_DEFS[nodeType] ?? NODE_DEFS.action;
  const title = data.title || def.defaultTitle;
  const subtitle = (data.subtitle ?? "").trim() || def.defaultSubtitle;
  const selected = Boolean(data.isSelected);

  const select = () => data.onSelect?.(id);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${def.label}: ${title}`}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      }}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT, pointerEvents: "all" }}
      className={cn(
        "relative flex select-none items-center gap-2.5 rounded-xl border bg-white px-3 outline-none transition-[border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-primary/40",
        selected
          ? "border-primary shadow-[0_0_0_3px_rgba(59,111,245,0.16),0_4px_12px_rgba(16,24,40,0.08)]"
          : "border-line shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-line-strong",
      )}
    >
      <Handle
        id="in"
        type="target"
        position={Position.Top}
        isConnectable={false}
        style={{ width: 2, height: 2, opacity: 0, border: "none", background: "transparent", pointerEvents: "none" }}
      />
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
        style={{ backgroundColor: def.accentSoft, color: def.accent }}
      >
        <NodeIcon type={nodeType} size={18} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold leading-[1.25] text-ink">{title}</div>
        <div className="mt-0.5 truncate text-[11px] font-medium leading-[1.25] text-ink-muted">
          {subtitle}
        </div>
      </div>
      <Handle
        id="out"
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        style={{ width: 2, height: 2, opacity: 0, border: "none", background: "transparent", pointerEvents: "none" }}
      />
    </div>
  );
});

const NODE_TYPES = {
  trigger: ReadOnlyNode,
  action: ReadOnlyNode,
  notification: ReadOnlyNode,
  conditional: ReadOnlyNode,
  delay: ReadOnlyNode,
  user_task: ReadOnlyNode,
  loop: ReadOnlyNode,
  sub_process: ReadOnlyNode,
  parallel: ReadOnlyNode,
  decision: ReadOnlyNode,
  merge: ReadOnlyNode,
  exception: ReadOnlyNode,
} as unknown as NodeTypes;

function edgeLabel(source: FlowNode, sourceHandle: string | undefined): string | undefined {
  if (!sourceHandle) return undefined;
  const label = getOutputLabel(source, sourceHandle);
  if (label) return label;
  if (sourceHandle === "true") return "Yes";
  if (sourceHandle === "false") return "No";
  return undefined;
}

function ViewerInner({
  document,
  selectedId,
  onSelect,
  resetSignal = 0,
  className,
}: {
  document: FlowDocument;
  selectedId: string | null;
  onSelect: (nodeId: string) => void;
  resetSignal?: number;
  className?: string;
}) {
  const rf = useReactFlow();
  const reducedMotion = usePrefersReducedMotion();
  const layout = useMemo(() => layoutFlow(document), [document]);

  const rfNodes = useMemo<ReadOnlyRFNode[]>(
    () =>
      layout.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        position: node.position,
        draggable: false,
        connectable: false,
        selectable: false,
        focusable: false,
        data: {
          ...node.data,
          isSelected: node.id === selectedId,
          onSelect,
        },
      })),
    [layout, selectedId, onSelect],
  );

  const rfEdges = useMemo<ReadOnlyRFEdge[]>(() => {
    const nodeById = new Map(layout.nodes.map((node) => [node.id, node]));
    return layout.edges.map((edge) => {
      const source = nodeById.get(edge.source);
      const label = source ? edgeLabel(source, edge.sourceHandle) : undefined;
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceHandle: "out",
        targetHandle: "in",
        type: "smoothstep",
        label,
        style: { stroke: "#A9B6C9", strokeWidth: 1.6 },
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "#9AA8BC" },
        labelStyle: { fontSize: 10, fontWeight: 600, color: "#475467" },
        labelBgStyle: { backgroundColor: "#FFFFFF", border: "1px solid #E4E8F0" },
        labelBgPadding: [5, 3] as [number, number],
        labelBgBorderRadius: 5,
        selectable: false,
        focusable: false,
      };
    });
  }, [layout]);

  useEffect(() => {
    if (resetSignal <= 0) return;
    void rf.fitView({ padding: 0.14, duration: reducedMotion ? 0 : 280, maxZoom: 1.05 });
  }, [resetSignal, rf, reducedMotion]);

  return (
    <div className={cn("relative w-full overflow-hidden rounded-xl border border-line bg-white", className)}>
      <ReactFlow<ReadOnlyRFNode, ReadOnlyRFEdge>
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={NODE_TYPES}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        selectionOnDrag={false}
        panOnDrag
        zoomOnScroll
        zoomOnPinch
        minZoom={0.3}
        maxZoom={1.6}
        fitView
        fitViewOptions={{ padding: 0.14, maxZoom: 1.05 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#DDE3EE" />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </div>
  );
}

export function FlowDiagramViewer(props: {
  document: FlowDocument;
  selectedId: string | null;
  onSelect: (nodeId: string) => void;
  resetSignal?: number;
  className?: string;
}) {
  return (
    <ReactFlowProvider>
      <ViewerInner {...props} />
    </ReactFlowProvider>
  );
}

export function FlowNodeDetail({ node }: { node: FlowNode | null }) {
  if (!node) {
    return (
      <div className="rounded-xl border border-line bg-muted/50 px-3.5 py-3 text-[12.5px] text-ink-muted">
        Select a node in the diagram to see its details.
      </div>
    );
  }
  const nodeType = node.type as FlowNodeType;
  const def = NODE_DEFS[nodeType] ?? NODE_DEFS.action;
  const title = node.data.title || def.defaultTitle;
  const subtitle = (node.data.subtitle ?? "").trim() || def.defaultSubtitle;
  const description = (node.data.description ?? "").trim();

  return (
    <div className="prd-avoid-break rounded-xl border border-line bg-white p-3.5 sm:p-4" aria-live="polite">
      <div className="flex items-start gap-3">
        <NodeIconTile type={nodeType} size={36} iconSize={18} radius={10} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full border px-2 py-[3px] text-[10.5px] font-semibold leading-none"
              style={{
                backgroundColor: def.accentSoft,
                borderColor: `${def.accent}33`,
                color: def.accent,
              }}
            >
              {def.label}
            </span>
            <span className="text-[11px] font-medium text-ink-muted">{subtitle}</span>
          </div>
          <h4 className="mt-1.5 text-[14px] font-bold tracking-[-0.01em] text-ink">{title}</h4>
        </div>
      </div>
      {description ? (
        <p className="mt-2.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink-muted">
          {description}
        </p>
      ) : (
        <p className="mt-2.5 text-[12.5px] italic text-ink-muted">No description provided for this step.</p>
      )}
    </div>
  );
}

export function FlowNodesList({
  document,
  selectedId,
  onSelect,
}: {
  document: FlowDocument;
  selectedId?: string | null;
  onSelect?: (nodeId: string) => void;
}) {
  const layout = useMemo(() => layoutFlow(document), [document]);
  const nodeById = useMemo(() => new Map(layout.nodes.map((node) => [node.id, node])), [layout]);
  const outgoing = useMemo(() => {
    const map = new Map<string, FlowNode[]>();
    for (const edge of layout.edges) {
      const target = nodeById.get(edge.target);
      if (!target) continue;
      const list = map.get(edge.source) ?? [];
      list.push(target);
      map.set(edge.source, list);
    }
    return map;
  }, [layout, nodeById]);

  return (
    <ol className="space-y-2">
      {layout.nodes.map((node, index) => {
        const nodeType = node.type as FlowNodeType;
        const def = NODE_DEFS[nodeType] ?? NODE_DEFS.action;
        const title = node.data.title || def.defaultTitle;
        const targets = outgoing.get(node.id) ?? [];
        const selected = selectedId === node.id;
        return (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => onSelect?.(node.id)}
              aria-pressed={selected}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary/40",
                selected
                  ? "border-primary bg-primary-soft/40"
                  : "border-line bg-white hover:border-line-strong hover:bg-muted/60",
              )}
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-white text-[10.5px] font-bold tabular-nums text-ink-muted">
                {index + 1}
              </span>
              <NodeIconTile type={nodeType} size={26} iconSize={13} radius={8} className="mt-0.5" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[12.5px] font-semibold text-ink">{title}</span>
                  <Badge variant="neutral">{def.label}</Badge>
                </span>
                {node.data.description ? (
                  <span className="mt-1 block text-[12px] leading-relaxed text-ink-muted">
                    {node.data.description}
                  </span>
                ) : null}
                {targets.length > 0 ? (
                  <span className="mt-1.5 flex flex-wrap items-center gap-1">
                    {targets.map((target) => (
                      <span
                        key={target.id}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-muted px-2 py-0.5 text-[10.5px] font-medium text-ink-muted"
                      >
                        → {target.data.title || (NODE_DEFS[target.type as FlowNodeType] ?? NODE_DEFS.action).defaultTitle}
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
