"use client";

import { useCallback, useEffect, useMemo, useRef, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeChangeset,
  type NodeTypes,
} from "@xyflow/react";
import {
  NODE_DEFS,
  NODE_HEIGHT,
  NODE_WIDTH,
  canConnect,
  getOutputLabel,
  isBranchType,
  isValidNodeType,
  validateFlowStrict,
  type FlowNodeType,
} from "@wb/flow-core";
import { AlertTriangle, Plus, SlidersHorizontal } from "lucide-react";
import { FlowEdgeComponent, type FlowRFEdge } from "@/components/flow/flow-edge";
import { FlowNodeCard, type FlowRFNode } from "@/components/flow/flow-node-card";
import { NodeIconTile } from "@/components/flow/node-visuals";
import { PlaybackControls, PlaybackDetailCard } from "@/components/flow/playback-controls";
import { usePrefersReducedMotion, useMediaQuery } from "@/lib/hooks";
import { registerCanvasBridge } from "@/lib/flow/canvas-bridge";
import { PROMPT_STARTERS } from "@/lib/prompts";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

const NODE_TYPES = {
  trigger: FlowNodeCard,
  action: FlowNodeCard,
  notification: FlowNodeCard,
  conditional: FlowNodeCard,
  delay: FlowNodeCard,
  user_task: FlowNodeCard,
  loop: FlowNodeCard,
  sub_process: FlowNodeCard,
  parallel: FlowNodeCard,
  decision: FlowNodeCard,
  merge: FlowNodeCard,
  exception: FlowNodeCard,
} as unknown as NodeTypes;

const EDGE_TYPES = {
  flow: FlowEdgeComponent,
} as unknown as EdgeTypes;

const FIT_PADDING = "10%";
const PLAYBACK_FOLLOW_ZOOM = 1.12;
const PLAYBACK_FOLLOW_DURATION_MS = 560;
const PLAYBACK_DETAIL_BREAKPOINT = 768;
const PLAYBACK_DETAIL_SIDE_RESERVE = 372;
const PLAYBACK_DETAIL_BOTTOM_RESERVE = 280;

function FlowCanvasInner() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const rf = useReactFlow();
  const reducedMotion = usePrefersReducedMotion();
  const showMinimap = useMediaQuery("(min-width: 1024px)");
  const isDesktopPanel = useMediaQuery("(min-width: 1280px)");

  const nodes = useWorkspaceStore((state) => state.nodes);
  const edges = useWorkspaceStore((state) => state.edges);
  const mode = useWorkspaceStore((state) => state.mode);
  const workspace = useWorkspaceStore((state) => state.workspace);
  const selectedNodeId = useWorkspaceStore((state) => state.selectedNodeId);
  const selectedEdgeId = useWorkspaceStore((state) => state.selectedEdgeId);
  const playbackStatus = useWorkspaceStore((state) => state.playback.status);
  const playbackRunId = useWorkspaceStore((state) => state.playback.runId);
  const playbackActiveNodeId = useWorkspaceStore((state) => state.playback.activeNodeId);
  const playbackActiveEdgeIds = useWorkspaceStore((state) => state.playback.activeEdgeIds);
  const playbackAnnouncement = useWorkspaceStore((state) => state.playbackAnnouncement);
  const chatStreaming = useWorkspaceStore((state) => state.chatStreaming);
  const fitSeq = useWorkspaceStore((state) => state.fitSeq);
  const focusRequest = useWorkspaceStore((state) => state.focusRequest);
  const panelTab = useWorkspaceStore((state) => state.panelTab);
  const panelCollapsed = useWorkspaceStore((state) => state.panelCollapsed);
  const panelSheetOpen = useWorkspaceStore((state) => state.panelSheetOpen);

  const isPlaying = playbackStatus === "playing";
  const selectedNode = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) ?? null : null;
  const detailsVisible =
    panelTab === "details" && (isDesktopPanel ? !panelCollapsed : panelSheetOpen);

  const previewable = useMemo(() => {
    return validateFlowStrict({ schemaVersion: 1, nodes, edges }).ok;
  }, [nodes, edges]);

  const rfNodes = useMemo<FlowRFNode[]>(
    () =>
      nodes.map((node) => ({
        id: node.id,
        type: node.type,
        position: node.position,
        data: node.data as FlowRFNode["data"],
        selected: node.id === selectedNodeId,
        draggable: mode === "edit" && playbackStatus === "idle",
        connectable: mode === "edit" && playbackStatus === "idle",
      })),
    [nodes, selectedNodeId, mode, playbackStatus],
  );

  const rfEdges = useMemo<FlowRFEdge[]>(() => {
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));
    return edges.map((edge) => {
      const sourceNode = nodeMap.get(edge.source);
      let label: string | undefined;
      let tone: "true" | "false" | undefined;
      if (sourceNode && isBranchType(sourceNode.type)) {
        label =
          getOutputLabel(sourceNode, edge.sourceHandle) ??
          (edge.sourceHandle === "true" ? "Yes" : edge.sourceHandle === "false" ? "No" : undefined);
        if (sourceNode.type === "decision") {
          if (edge.sourceHandle === "true") tone = "true";
          else if (edge.sourceHandle === "false") tone = "false";
        }
      }
      const edgeData: FlowRFEdge["data"] = label || tone ? { label, tone } : {};
      return {
        id: edge.id,
        type: "flow",
        source: edge.source,
        target: edge.target,
        sourceHandle: edge.sourceHandle,
        targetHandle: "in",
        selected: edge.id === selectedEdgeId,
        selectable: mode === "edit" && playbackStatus === "idle",
        data: edgeData,
      };
    });
  }, [edges, nodes, selectedEdgeId, mode, playbackStatus]);

  const addAtViewportCenter = useCallback(
    (type: FlowNodeType) => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const state = useWorkspaceStore.getState();
      if (state.mode !== "edit" || state.playback.status === "playing" || state.conflictOpen) return;
      const rect = wrapper.getBoundingClientRect();
      const center = rf.screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      const offset = (state.nodes.length % 5) * 16;
      state.addNode(type, {
        x: center.x - NODE_WIDTH / 2 + offset,
        y: center.y - NODE_HEIGHT / 2 + offset,
      });
    },
    [rf],
  );

  useEffect(() => {
    return registerCanvasBridge({
      addNodeAtCenter: addAtViewportCenter,
      fitAll: (options) => {
        void rf.fitView({
          padding: FIT_PADDING,
          duration: reducedMotion ? 0 : options?.duration ?? 260,
          maxZoom: 1.1,
        });
      },
    });
  }, [addAtViewportCenter, rf, reducedMotion]);

  // Fit when the first draft arrives on an empty canvas.
  const previousCount = useRef(nodes.length);
  useEffect(() => {
    const previous = previousCount.current;
    previousCount.current = nodes.length;
    if (previous === 0 && nodes.length > 0) {
      const timer = setTimeout(() => {
        void rf.fitView({ padding: FIT_PADDING, duration: reducedMotion ? 0 : 320, maxZoom: 1.05 });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [nodes.length, rf, reducedMotion]);

  // Auto-arrange fit requests.
  const lastFitSeq = useRef(fitSeq);
  useEffect(() => {
    if (fitSeq === lastFitSeq.current) return;
    lastFitSeq.current = fitSeq;
    void rf.fitView({ padding: FIT_PADDING, duration: reducedMotion ? 0 : 260, maxZoom: 1.08 });
  }, [fitSeq, rf, reducedMotion]);

  // Playback preview: pan and zoom smoothly to follow the active step/edge.
  const playbackFocusNodeId = useMemo(() => {
    for (const edgeId of playbackActiveEdgeIds) {
      const edge = edges.find((item) => item.id === edgeId);
      if (edge) return edge.target;
    }
    return playbackActiveNodeId;
  }, [playbackActiveEdgeIds, edges, playbackActiveNodeId]);

  const lastFollowKey = useRef("");
  useEffect(() => {
    if (playbackStatus !== "playing" || !playbackFocusNodeId) {
      if (playbackStatus !== "playing") lastFollowKey.current = "";
      return;
    }
    const key = `${playbackRunId}:${playbackFocusNodeId}:${detailsVisible ? "panel" : "card"}`;
    if (key === lastFollowKey.current) return;
    const node = useWorkspaceStore.getState().nodes.find((item) => item.id === playbackFocusNodeId);
    if (!node) return;
    lastFollowKey.current = key;

    let shiftX = 0;
    let shiftY = 0;
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0 && !detailsVisible) {
      if (rect.width >= PLAYBACK_DETAIL_BREAKPOINT) {
        shiftX = -Math.min(PLAYBACK_DETAIL_SIDE_RESERVE, rect.width * 0.45) / 2;
      } else {
        shiftY = -Math.min(PLAYBACK_DETAIL_BOTTOM_RESERVE, rect.height * 0.45) / 2;
      }
    }

    void rf.setCenter(
      node.position.x + NODE_WIDTH / 2 - shiftX / PLAYBACK_FOLLOW_ZOOM,
      node.position.y + NODE_HEIGHT / 2 - shiftY / PLAYBACK_FOLLOW_ZOOM,
      {
        zoom: PLAYBACK_FOLLOW_ZOOM,
        duration: reducedMotion ? 0 : PLAYBACK_FOLLOW_DURATION_MS,
      },
    );
  }, [playbackStatus, playbackRunId, playbackFocusNodeId, detailsVisible, rf, reducedMotion]);

  // Jump-to-node requests from validation and inspector.
  const lastFocusSeq = useRef(focusRequest?.seq ?? 0);
  useEffect(() => {
    if (!focusRequest || focusRequest.seq === lastFocusSeq.current) return;
    lastFocusSeq.current = focusRequest.seq;
    const node = useWorkspaceStore.getState().nodes.find((item) => item.id === focusRequest.nodeId);
    if (!node) return;
    if (reducedMotion) {
      void rf.setCenter(node.position.x + NODE_WIDTH / 2, node.position.y + NODE_HEIGHT / 2, {
        zoom: 1.05,
        duration: 0,
      });
    } else {
      void rf.fitView({
        nodes: [{ id: node.id }],
        padding: "25%",
        maxZoom: 1.05,
        duration: 320,
      });
    }
  }, [focusRequest, rf, reducedMotion]);

  const handleNodesChange = useCallback((changes: NodeChangeset<FlowRFNode>) => {
    const state = useWorkspaceStore.getState();
    if (state.mode !== "edit" || state.playback.status === "playing") return;
    for (const change of changes) {
      if (change.type === "position" && change.position) {
        state.moveNodeLive(change.id, change.position);
      }
    }
  }, []);

  const handleConnect = useCallback(
    (connection: { source: string | null; target: string | null; sourceHandle: string | null; targetHandle: string | null }) => {
      useWorkspaceStore.getState().connect({
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle ?? null,
        targetHandle: connection.targetHandle ?? null,
      });
    },
    [],
  );

  const handleIsValidConnection = useCallback(
    (connection: { source: string | null; target: string | null; sourceHandle?: string | null; targetHandle?: string | null }) => {
      const state = useWorkspaceStore.getState();
      if (state.mode !== "edit" || state.playback.status !== "idle" || state.conflictOpen) return false;
      const check = canConnect(
        { schemaVersion: 1, nodes: state.nodes, edges: state.edges },
        {
          source: connection.source,
          target: connection.target,
          sourceHandle: connection.sourceHandle ?? null,
          targetHandle: connection.targetHandle ?? null,
        },
      );
      return check.ok;
    },
    [],
  );

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (mode !== "edit") return;
    if (!event.dataTransfer.types.includes("application/x-wb-node")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const state = useWorkspaceStore.getState();
    if (state.mode !== "edit" || state.playback.status === "playing" || state.conflictOpen) return;
    const rawType = event.dataTransfer.getData("application/x-wb-node");
    if (!isValidNodeType(rawType)) return;
    const position = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    state.addNode(rawType, {
      x: position.x - NODE_WIDTH / 2,
      y: position.y - NODE_HEIGHT / 2,
    });
  };

  const handlePointerDownCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest(".wb-node") || target.closest(".react-flow__edge")) {
      const state = useWorkspaceStore.getState();
      if (state.playback.status !== "idle") state.stopPlayback();
    }
  };

  const handleNodeClick = useCallback(
    (_event: unknown, node: { id: string }) => {
      const state = useWorkspaceStore.getState();
      state.setSelection(node.id, null, "canvas");
      state.setPanelTab("details");
      if (isDesktopPanel) {
        if (state.panelCollapsed) state.setPanelCollapsed(false);
      } else {
        state.setPanelSheetOpen(true, "details");
      }
    },
    [isDesktopPanel],
  );

  const handleEdgeClick = useCallback((_event: unknown, edge: { id: string }) => {
    useWorkspaceStore.getState().setSelection(null, edge.id, "canvas");
  }, []);

  const handlePaneClick = useCallback(() => {
    const state = useWorkspaceStore.getState();
    if (state.playback.status !== "idle") {
      state.stopPlayback();
      return;
    }
    if (state.selectedNodeId || state.selectedEdgeId) state.clearSelection();
  }, []);

  const isAiWorkspace = workspace?.creationSource === "ai";
  const isEmpty = nodes.length === 0;
  const showViewDetails = Boolean(selectedNode) && mode === "read" && playbackStatus === "idle" && !detailsVisible;

  return (
    <div
      ref={wrapperRef}
      className="relative h-full w-full overflow-hidden"
      data-playback={playbackStatus}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onPointerDownCapture={handlePointerDownCapture}
    >
      <ReactFlow<FlowRFNode, FlowRFEdge>
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={handleNodesChange}
        onConnect={handleConnect}
        isValidConnection={handleIsValidConnection}
        onNodeDragStart={() => useWorkspaceStore.getState().beginNodeDrag()}
        onNodeDragStop={(_event, node) => useWorkspaceStore.getState().endNodeDrag(node.id, node.position)}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        onMoveStart={() => useWorkspaceStore.getState().resetPlaybackIfComplete()}
        nodesDraggable={mode === "edit" && !isPlaying}
        nodesConnectable={mode === "edit" && !isPlaying}
        edgesReconnectable={false}
        elementsSelectable={!isPlaying}
        deleteKeyCode={null}
        selectionOnDrag={false}
        panOnDrag
        zoomOnScroll
        minZoom={0.25}
        maxZoom={1.75}
        snapToGrid={false}
        fitView
        fitViewOptions={{ padding: FIT_PADDING, maxZoom: 1.05 }}
        connectionLineStyle={{ stroke: "#3B6FF5", strokeWidth: 2, strokeDasharray: "5 4" }}
        proOptions={{ hideAttribution: true }}
        className={mode === "edit" && playbackStatus === "idle" ? "wb-canvas--editing" : undefined}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#DDE3EE" />
        <Controls showInteractive={false} position="bottom-left" />
        {showMinimap && nodes.length > 0 ? (
          <MiniMap
            pannable
            zoomable
            position="bottom-right"
            nodeStrokeWidth={2}
            nodeBorderRadius={5}
            nodeColor={(node) => {
              const type = (node.type ?? "action") as FlowNodeType;
              return (NODE_DEFS[type] ?? NODE_DEFS.action).accent;
            }}
            nodeStrokeColor={(node) => {
              const type = (node.type ?? "action") as FlowNodeType;
              return (NODE_DEFS[type] ?? NODE_DEFS.action).accent;
            }}
            maskColor="rgba(243, 245, 249, 0.72)"
            style={{ width: 148, height: 96 }}
            ariaLabel="Flow overview map"
          />
        ) : null}
      </ReactFlow>

      <div className="sr-only" aria-live="polite" role="status">
        {playbackAnnouncement}
      </div>

      {isEmpty && isAiWorkspace ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          {chatStreaming ? (
            <div className="anim-fade-in rounded-[16px] border border-line bg-white/95 px-5 py-5 shadow-card backdrop-blur-sm">
              <div className="mb-4 flex items-center justify-center gap-2 text-[12.5px] font-semibold text-ink">
                <span className="flex gap-1" aria-hidden="true">
                  <span className="wb-dot h-1.5 w-1.5 rounded-full bg-primary" style={{ animationDelay: "0ms" }} />
                  <span className="wb-dot h-1.5 w-1.5 rounded-full bg-primary" style={{ animationDelay: "140ms" }} />
                  <span className="wb-dot h-1.5 w-1.5 rounded-full bg-primary" style={{ animationDelay: "280ms" }} />
                </span>
                Building your first draft…
              </div>
              <div className="flex flex-col items-center gap-3">
                <div className="wb-skeleton h-[34px] w-[118px] rounded-lg" />
                <div className="flex gap-4">
                  <div className="wb-skeleton h-[34px] w-[118px] rounded-lg" />
                  <div className="wb-skeleton h-[34px] w-[118px] rounded-lg" />
                </div>
                <div className="wb-skeleton h-[34px] w-[118px] rounded-lg" />
              </div>
            </div>
          ) : (
            <div className="pointer-events-auto w-full max-w-[440px] rounded-[18px] border border-line bg-white/95 p-6 text-center shadow-card backdrop-blur-sm anim-fade-up">
              <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-[14px] bg-primary-soft text-primary">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"
                    fill="currentColor"
                    opacity="0.9"
                  />
                  <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" fill="currentColor" opacity="0.55" />
                </svg>
              </div>
              <h2 className="text-[18px] font-bold tracking-[-0.02em] text-ink">Describe your workflow</h2>
              <p className="mx-auto mt-1.5 max-w-[340px] text-[12.5px] leading-relaxed text-ink-muted">
                Tell the assistant what process you want to map. The first draft is applied to the canvas automatically.
              </p>
              <div className="mt-5 flex flex-col gap-2">
                {PROMPT_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => useWorkspaceStore.getState().prefillComposer(starter)}
                    className="group flex items-center gap-2.5 rounded-[11px] border border-line bg-white px-3 py-2.5 text-left text-[12.5px] font-medium text-ink transition-all hover:border-primary/40 hover:bg-primary-soft/40 hover:shadow-[0_2px_8px_rgba(59,111,245,.10)] focus-visible:ring-2 focus-visible:ring-primary/30"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-ink-muted transition-colors group-hover:bg-white group-hover:text-primary">
                      <Plus className="h-3.5 w-3.5" />
                    </span>
                    <span className="flex-1">{starter}</span>
                  </button>
                ))}
              </div>
              <p className="mt-4 text-[11px] text-ink-muted">Click a starter to fill the chat composer, then send it.</p>
            </div>
          )}
        </div>
      ) : null}

      {isEmpty && !isAiWorkspace ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          <div className="pointer-events-auto w-full max-w-[360px] rounded-[16px] border border-dashed border-line-strong bg-white/92 p-6 text-center shadow-card backdrop-blur-sm">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <NodeIconTile type="trigger" size={26} iconSize={14} radius={8} />
            </div>
            <h2 className="text-[15px] font-bold text-ink">This canvas is empty</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">
              Add a Trigger step to start your flow, or ask the assistant to draft one for you.
            </p>
            {mode === "edit" ? (
              <button
                type="button"
                onClick={() => addAtViewportCenter("trigger")}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-[12.5px] font-semibold text-white shadow-[0_4px_12px_-3px_rgba(59,111,245,.55)] transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
              >
                <Plus className="h-4 w-4" /> Add a Trigger
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {showViewDetails && selectedNode ? (
        <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 anim-pop max-md:bottom-[74px] max-md:top-auto">
          <button
            type="button"
            onClick={() => {
              const state = useWorkspaceStore.getState();
              state.setPanelTab("details");
              if (isDesktopPanel) state.setPanelCollapsed(false);
              else state.setPanelSheetOpen(true, "details");
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-semibold text-ink shadow-node transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/35"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
            View details
            <span className="max-w-[140px] truncate text-ink-muted">· {selectedNode.data.title}</span>
          </button>
        </div>
      ) : null}

      {mode === "read" && playbackStatus === "idle" && !previewable && nodes.length > 0 ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4 max-md:top-14">
          <div className="flex items-center gap-1.5 rounded-full border border-[#f3d9a4] bg-[#fffaf0]/95 px-3 py-1.5 text-[11.5px] font-medium text-[#b45309] shadow-[0_2px_8px_rgba(16,24,40,.06)]">
            <AlertTriangle className="h-3.5 w-3.5" />
            The flow isn&apos;t ready to preview yet. Open Details to see what to fix.
          </div>
        </div>
      ) : null}

      <PlaybackDetailCard detailsVisible={detailsVisible} />
      <PlaybackControls previewable={previewable} />
    </div>
  );
}

export function FlowCanvas() {
  return (
    <ReactFlowProvider>
      <FlowCanvasInner />
    </ReactFlowProvider>
  );
}
