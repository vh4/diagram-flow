import type { CSSProperties } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { Check, X } from "lucide-react";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

export interface FlowEdgeData extends Record<string, unknown> {
  label?: string;
  tone?: "true" | "false";
}

export type FlowRFEdge = Edge<FlowEdgeData, "flow">;

export function FlowEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}: EdgeProps<FlowRFEdge>) {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 18,
    offset: 28,
  });

  const playbackStatus = useWorkspaceStore((state) => state.playback.status);
  const playbackRunId = useWorkspaceStore((state) => state.playback.runId);
  const plan = useWorkspaceStore((state) => state.playback.plan);
  const activeEdgeIds = useWorkspaceStore((state) => state.playback.activeEdgeIds);
  const revealed = useWorkspaceStore((state) => state.playback.revealedEdgeIds.includes(id));
  const reducedMotion = usePrefersReducedMotion();

  const run = plan?.edgeRuns[id];
  const active = playbackStatus === "playing" && activeEdgeIds.includes(id) && Boolean(run);
  const animated = active && !reducedMotion;
  const visited =
    (playbackStatus === "complete" && Boolean(run)) ||
    (playbackStatus === "playing" && revealed && !active);
  const hasLabel = Boolean(data?.label || data?.tone);
  const motionStyle =
    active && run
      ? ({
          "--pulse-delay": "0ms",
          "--pulse-duration": `${run.endMs - run.startMs}ms`,
        } as CSSProperties)
      : undefined;

  return (
    <>
      <g
        className="wb-edge"
        data-visual-state={active ? "active" : visited ? "visited" : revealed ? "revealed" : "idle"}
        data-visited={visited ? "true" : "false"}
        data-revealed={revealed ? "true" : "false"}
      >
        <BaseEdge id={id} path={edgePath} interactionWidth={22} className="wb-edge__base" />
        {animated ? (
          <>
            <path
              key={`${playbackRunId}:${id}:draw`}
              d={edgePath}
              pathLength={100}
              className="wb-edge__draw"
              style={motionStyle}
            />
            <path
              key={`${playbackRunId}:${id}:flow`}
              d={edgePath}
              pathLength={100}
              className="wb-edge__flow"
              style={motionStyle}
            />
          </>
        ) : null}
      </g>
      {hasLabel ? (
        <EdgeLabelRenderer>
          <div
            className="pointer-events-none absolute flex items-center gap-1 rounded-full border border-line bg-white px-2 py-[3px] text-[10.5px] font-semibold leading-none text-ink-muted shadow-[0_2px_6px_rgba(16,24,40,0.08)]"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            data-edge-label={selected ? "selected" : undefined}
          >
            {data?.tone === "true" ? (
              <span className="wb-edge__badge wb-edge__badge--true">
                <Check size={10} strokeWidth={3.2} />
              </span>
            ) : null}
            {data?.tone === "false" ? (
              <span className="wb-edge__badge wb-edge__badge--false">
                <X size={10} strokeWidth={3.2} />
              </span>
            ) : null}
            <span className="max-w-[132px] truncate">
              {data?.label ?? (data?.tone === "true" ? "Yes" : data?.tone === "false" ? "No" : "")}
            </span>
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
