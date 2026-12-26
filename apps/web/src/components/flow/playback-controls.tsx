"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, Play, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import {
  FLOW_SCHEMA_VERSION,
  NODE_DEFS,
  buildPlaybackPlan,
  validateFlowStrict,
  type FlowDocument,
} from "@wb/flow-core";
import { exportPreviewVideo } from "@/lib/export/preview-video";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

export function PlaybackControls({ previewable }: { previewable: boolean }) {
  const playbackStatus = useWorkspaceStore((state) => state.playback.status);
  const startPlayback = useWorkspaceStore((state) => state.startPlayback);
  const stopPlayback = useWorkspaceStore((state) => state.stopPlayback);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const handleDownload = useCallback(async () => {
    if (abortRef.current) return;
    const state = useWorkspaceStore.getState();
    if (!state.workspaceId || state.status !== "ready" || state.nodes.length === 0) {
      toast.error("There's no flow to export yet.");
      return;
    }

    const documentSnapshot: FlowDocument = {
      schemaVersion: FLOW_SCHEMA_VERSION,
      nodes: structuredClone(state.nodes),
      edges: structuredClone(state.edges),
    };
    const titleSnapshot = state.title;
    const validation = validateFlowStrict(documentSnapshot);
    if (!validation.ok) {
      toast.error(validation.issues[0]?.message ?? "Fix the flow validation issues before downloading a video.");
      return;
    }
    const plan = buildPlaybackPlan(documentSnapshot);
    if (!plan) {
      toast.error("This flow can't be played as a preview yet.");
      return;
    }

    if (state.playback.status !== "idle") state.stopPlayback();

    const controller = new AbortController();
    abortRef.current = controller;
    setExportProgress(0);
    try {
      const result = await exportPreviewVideo({
        document: documentSnapshot,
        title: titleSnapshot,
        plan,
        signal: controller.signal,
        onProgress: (progress) => {
          if (!controller.signal.aborted) setExportProgress(progress);
        },
      });
      if (controller.signal.aborted) return;

      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
      toast.success("MP4 video downloaded.", { description: result.filename });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        toast("Export canceled.");
        return;
      }
      toast.error(error instanceof Error ? error.message : "Couldn't export the preview video.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setExportProgress(null);
    }
  }, []);

  const handleCancelExport = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  if (!previewable && playbackStatus === "idle" && exportProgress === null) return null;

  const exporting = exportProgress !== null;
  const percent = Math.round((exportProgress ?? 0) * 100);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3">
      <div
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-white/95 p-1.5 pl-3.5 shadow-pop backdrop-blur-md anim-pop"
        role="group"
        aria-label="Flow preview controls"
      >
        {exporting ? (
          <>
            <span className="flex items-center gap-2 text-[12.5px] font-semibold text-ink" role="status" aria-live="polite">
              <Loader2 className="wb-spinner h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Exporting MP4… {percent}%
            </span>
            <button
              type="button"
              onClick={handleCancelExport}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35"
            >
              Cancel
            </button>
          </>
        ) : playbackStatus === "playing" ? (
          <>
            <span className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
              </span>
              Previewing flow…
            </span>
            <button
              type="button"
              onClick={stopPlayback}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          </>
        ) : playbackStatus === "complete" ? (
          <>
            <span className="text-[12.5px] font-semibold text-success">Flow complete</span>
            <button
              type="button"
              onClick={startPlayback}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-[12px] font-semibold text-white shadow-[0_4px_12px_-3px_rgba(59,111,245,.55)] transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Replay
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35"
            >
              <Download className="h-3.5 w-3.5" />
              Download MP4
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={startPlayback}
              className="inline-flex h-8 items-center gap-2 rounded-full bg-primary px-3.5 text-[12.5px] font-semibold text-white shadow-[0_4px_12px_-3px_rgba(59,111,245,.55)] transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Preview
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35"
            >
              <Download className="h-3.5 w-3.5" />
              Download MP4
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function PlaybackDetailCard({ detailsVisible }: { detailsVisible: boolean }) {
  const playbackStatus = useWorkspaceStore((state) => state.playback.status);
  const activeNodeId = useWorkspaceStore((state) => state.playback.activeNodeId);
  const plan = useWorkspaceStore((state) => state.playback.plan);
  const node = useWorkspaceStore((state) => {
    const id = state.playback.activeNodeId;
    return id ? state.nodes.find((item) => item.id === id) ?? null : null;
  });

  if (detailsVisible || playbackStatus !== "playing" || !activeNodeId || !node) return null;

  const step = plan?.stepNumber[activeNodeId] ?? 1;
  const total = plan?.order.length ?? 0;
  const def = NODE_DEFS[node.type] ?? NODE_DEFS.action;
  const subtitle = (node.data.subtitle ?? "").trim() || def.defaultSubtitle;
  const description = (node.data.description ?? "").trim();

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[122px] z-20 flex justify-center px-3 md:inset-x-auto md:bottom-auto md:right-3 md:top-3 md:block md:w-[360px] md:px-0">
      <div
        key={activeNodeId}
        className="pointer-events-auto w-full max-w-[460px] rounded-[16px] border border-primary/25 bg-white/95 px-4 py-3 shadow-pop backdrop-blur-md anim-fade-up md:max-w-none"
        role="region"
        aria-label="Current flow step"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-primary">
            <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
            </span>
            Step {step} of {total}
          </span>
          <span className="min-w-0 truncate text-[10.5px] font-medium text-ink-muted">{subtitle}</span>
        </div>
        <h3 className="mt-1 text-[14px] font-bold leading-snug tracking-[-0.01em] text-ink">
          {node.data.title || def.label}
        </h3>
        {description ? (
          <p className="scroll-thin mt-1 max-h-[22vh] overflow-y-auto whitespace-pre-wrap break-words pr-1 text-[12.5px] leading-relaxed text-ink-muted">
            {description}
          </p>
        ) : (
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-muted">No description provided for this step yet.</p>
        )}
      </div>
    </div>
  );
}
