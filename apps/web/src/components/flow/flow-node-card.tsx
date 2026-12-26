"use client";

import { memo, type CSSProperties } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import {
  NODE_DEFS,
  NODE_HEIGHT,
  NODE_WIDTH,
  SINGLE_OUTPUT_KEY,
  isBranchType,
  type FlowNodeData,
  type FlowNodeType,
} from "@wb/flow-core";
import { NodeIcon } from "@/components/flow/node-visuals";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { cn } from "@/lib/utils";

export interface FlowRFNodeData extends FlowNodeData, Record<string, unknown> {}

export type FlowRFNode = Node<FlowRFNodeData, FlowNodeType>;

export const FlowNodeCard = memo(function FlowNodeCard({
  id,
  data,
  type,
  selected,
}: NodeProps<FlowRFNode>) {
  const nodeType: FlowNodeType = (type ?? "action") as FlowNodeType;
  const def = NODE_DEFS[nodeType] ?? NODE_DEFS.action;

  const mode = useWorkspaceStore((state) => state.mode);
  const playbackStatus = useWorkspaceStore((state) => state.playback.status);
  const playbackRunId = useWorkspaceStore((state) => state.playback.runId);
  const activeNodeId = useWorkspaceStore((state) => state.playback.activeNodeId);
  const plan = useWorkspaceStore((state) => state.playback.plan);
  const revealed = useWorkspaceStore((state) => state.playback.revealedNodeIds.includes(id));

  const run = plan?.nodeRuns[id];
  const playing = playbackStatus === "playing" && activeNodeId === id && Boolean(run);
  const visited =
    (playbackStatus === "complete" && Boolean(run)) ||
    (playbackStatus === "playing" && revealed && activeNodeId !== id);
  const handlesVisible = mode === "edit" && playbackStatus === "idle";
  const branching = isBranchType(nodeType);
  const outputs = branching ? (data.outputs ?? []) : [];
  const subtitle = (data.subtitle ?? "").trim() || def.defaultSubtitle;

  return (
    <div
      className="wb-node relative select-none"
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      data-playing={playing ? "true" : "false"}
      data-visited={visited ? "true" : "false"}
      data-revealed={revealed ? "true" : "false"}
      data-node-id={id}
      title={data.description ? `${data.title || def.label}\n${data.description}` : data.title}
    >
      <div
        key={playing ? `run-${playbackRunId}:${id}` : "idle"}
        className={cn(
          "wb-node__anim flex h-full w-full items-center gap-2.5 px-3",
          selected && "wb-node-cursor-selected",
        )}
        style={
          playing && run
            ? ({ "--node-duration": `${run.endMs - run.startMs}ms` } as CSSProperties)
            : undefined
        }
      >
        <div
          className="wb-node__icon flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
          style={{ backgroundColor: def.accentSoft, color: def.accent }}
        >
          <NodeIcon type={nodeType} size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-[1.25] text-ink">
            {data.title || def.label}
          </div>
          <div className="mt-0.5 truncate text-[11px] font-medium leading-[1.25] text-ink-muted">
            {subtitle}
          </div>
        </div>
      </div>

      <Handle
        type="target"
        id="in"
        position={Position.Top}
        isConnectable={handlesVisible}
        className={cn(!handlesVisible && "wb-handle-hidden")}
        style={{ backgroundColor: "#94A3B8" }}
      />

      {branching ? (
        outputs.map((output, index) => {
          const pct = ((index + 1) / (outputs.length + 1)) * 100;
          const isTrue = nodeType === "decision" && output.key === "true";
          const isFalse = nodeType === "decision" && output.key === "false";
          return (
            <Handle
              key={output.key}
              type="source"
              id={output.key}
              position={Position.Bottom}
              isConnectable={handlesVisible}
              className={cn(!handlesVisible && "wb-handle-hidden")}
              style={{
                left: `${pct}%`,
                backgroundColor: isTrue ? "#16A36A" : isFalse ? "#D93D42" : def.accent,
              }}
            />
          );
        })
      ) : (
        <Handle
          type="source"
          id={SINGLE_OUTPUT_KEY}
          position={Position.Bottom}
          isConnectable={handlesVisible}
          className={cn(!handlesVisible && "wb-handle-hidden")}
          style={{ backgroundColor: def.accent }}
        />
      )}
    </div>
  );
});
