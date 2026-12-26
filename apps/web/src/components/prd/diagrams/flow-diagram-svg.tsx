"use client";

import { useId, useMemo } from "react";
import {
  NODE_DEFS,
  NODE_HEIGHT,
  NODE_WIDTH,
  getOutputLabel,
  layoutFlow,
  type FlowNode,
  type FlowNodeType,
} from "@wb/flow-core";
import type { PrdFlowDiagram } from "@wb/prd-core";
import { NodeIconTile } from "@/components/flow/node-visuals";
import { cn } from "@/lib/utils";

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(1, max - 1))}…`;
}

function edgeLabelFor(nodes: FlowNode[], sourceId: string, sourceHandle: string | undefined): string | undefined {
  if (!sourceHandle) return undefined;
  const source = nodes.find((node) => node.id === sourceId);
  if (!source) return undefined;
  const label = getOutputLabel(source, sourceHandle);
  if (label) return label;
  if (sourceHandle === "true") return "Yes";
  if (sourceHandle === "false") return "No";
  return undefined;
}

export function FlowDiagramSvg({
  diagram,
  className,
}: {
  diagram: PrdFlowDiagram;
  className?: string;
}) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const layout = useMemo(() => layoutFlow(diagram.document), [diagram.document]);

  const bounds = useMemo(() => {
    if (layout.nodes.length === 0) return { x: 0, y: 0, width: 320, height: 120 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of layout.nodes) {
      minX = Math.min(minX, node.position.x);
      minY = Math.min(minY, node.position.y);
      maxX = Math.max(maxX, node.position.x + NODE_WIDTH);
      maxY = Math.max(maxY, node.position.y + NODE_HEIGHT);
    }
    const pad = 16;
    return {
      x: minX - pad,
      y: minY - pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    };
  }, [layout]);

  const nodeById = useMemo(() => new Map(layout.nodes.map((node) => [node.id, node])), [layout]);

  const edges = useMemo(() => {
    const rendered: Array<{
      id: string;
      path: string;
      label?: string;
      labelX: number;
      labelY: number;
    }> = [];
    for (const edge of layout.edges) {
      const source = nodeById.get(edge.source);
      const target = nodeById.get(edge.target);
      if (!source || !target) continue;
      const sx = source.position.x + NODE_WIDTH / 2;
      const sy = source.position.y + NODE_HEIGHT;
      const tx = target.position.x + NODE_WIDTH / 2;
      const ty = target.position.y;
      const dy = Math.max(26, Math.abs(ty - sy) * 0.42);
      const path = `M ${sx} ${sy} C ${sx} ${sy + dy} ${tx} ${ty - dy} ${tx} ${ty}`;
      const label = edgeLabelFor(layout.nodes, edge.source, edge.sourceHandle);
      rendered.push({
        id: edge.id,
        path,
        label,
        labelX: (sx + tx) / 2,
        labelY: (sy + ty) / 2,
      });
    }
    return rendered;
  }, [layout, nodeById]);

  return (
    <svg
      role="img"
      aria-label={`${diagram.title}. Flow diagram with ${layout.nodes.length} nodes and ${layout.edges.length} connections. A numbered node legend follows.`}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      preserveAspectRatio="xMidYMin meet"
      className={cn("block h-auto w-full", className)}
      style={{ fontFamily: "var(--font-sans)" }}
      data-prd-flow={diagram.id}
    >
      <defs>
        <marker
          id={`${uid}-arrow`}
          viewBox="0 0 10 10"
          refX={8.5}
          refY={5}
          markerWidth={7}
          markerHeight={7}
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 Z" fill="#94A3B8" />
        </marker>
      </defs>

      {edges.map((edge) => (
        <g key={edge.id}>
          <path
            d={edge.path}
            fill="none"
            stroke="#A9B6C9"
            strokeWidth={1.5}
            markerEnd={`url(#${uid}-arrow)`}
          />
          {edge.label ? (
            <g>
              <rect
                x={edge.labelX - (edge.label.length * 5.4 + 10) / 2}
                y={edge.labelY - 8}
                width={edge.label.length * 5.4 + 10}
                height={15}
                rx={4}
                fill="#FFFFFF"
                stroke="#E4E8F0"
              />
              <text
                x={edge.labelX}
                y={edge.labelY + 2.5}
                textAnchor="middle"
                fontSize={8.5}
                fontWeight={600}
                fill="#475467"
              >
                {truncate(edge.label, 22)}
              </text>
            </g>
          ) : null}
        </g>
      ))}

      {layout.nodes.map((node, index) => {
        const nodeType = node.type as FlowNodeType;
        const def = NODE_DEFS[nodeType] ?? NODE_DEFS.action;
        const x = node.position.x;
        const y = node.position.y;
        const title = truncate(node.data.title || def.defaultTitle, 24);
        const subtitle = truncate(node.data.subtitle || def.defaultSubtitle, 28);
        return (
          <g key={node.id}>
            <rect
              x={x}
              y={y}
              width={NODE_WIDTH}
              height={NODE_HEIGHT}
              rx={12}
              fill="#FFFFFF"
              stroke="#D5DDEC"
              strokeWidth={1.2}
            />
            <rect
              x={x + 10}
              y={y + 18}
              width={32}
              height={32}
              rx={9}
              fill={def.accentSoft}
            />
            <circle cx={x + 26} cy={y + 34} r={6.5} fill={def.accent} />
            <circle cx={x + 26} cy={y + 34} r={2.3} fill="#FFFFFF" />
            <text x={x + 50} y={y + 29} fontSize={11.5} fontWeight={700} fill="#101828">
              {title}
            </text>
            <text x={x + 50} y={y + 45} fontSize={9.5} fontWeight={500} fill="#667085">
              {subtitle}
            </text>
            <circle
              cx={x + NODE_WIDTH - 14}
              cy={y + 14}
              r={8.5}
              fill="#F1F4F9"
              stroke="#E4E8F0"
            />
            <text
              x={x + NODE_WIDTH - 14}
              y={y + 17}
              textAnchor="middle"
              fontSize={8.5}
              fontWeight={700}
              fill="#475467"
            >
              {index + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function FlowDiagramLegend({ diagram }: { diagram: PrdFlowDiagram }) {
  const layout = useMemo(() => layoutFlow(diagram.document), [diagram.document]);
  return (
    <ol className="grid gap-2 sm:grid-cols-2 print:grid-cols-2">
      {layout.nodes.map((node, index) => {
        const nodeType = node.type as FlowNodeType;
        const def = NODE_DEFS[nodeType] ?? NODE_DEFS.action;
        return (
          <li
            key={node.id}
            className="prd-avoid-break flex items-start gap-2.5 rounded-xl border border-line bg-white p-2.5"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-muted text-[10.5px] font-bold tabular-nums text-ink-muted">
              {index + 1}
            </span>
            <NodeIconTile type={nodeType} size={26} iconSize={13} radius={8} />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold leading-snug text-ink">
                {node.data.title || def.defaultTitle}
              </p>
              <p className="mt-0.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-primary/80">
                {def.label}
              </p>
              {node.data.description ? (
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                  {node.data.description}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
