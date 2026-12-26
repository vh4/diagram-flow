"use client";

import type { DragEvent } from "react";
import {
  CATEGORY_LABELS,
  NODE_DEFS,
  NODE_TYPE_ORDER,
  type FlowNodeType,
  type NodeCategory,
} from "@wb/flow-core";
import {
  ChevronsRight,
  GripVertical,
  LayoutTemplate,
  LifeBuoy,
  Sparkles,
  X,
} from "lucide-react";
import { NodeIconTile } from "@/components/flow/node-visuals";
import { getCanvasBridge } from "@/lib/flow/canvas-bridge";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { cn } from "@/lib/utils";

export const NODE_DRAG_MIME = "application/x-wb-node";

const CATEGORY_ORDER: NodeCategory[] = ["start", "steps", "logic", "advanced"];

function startNodeDrag(event: DragEvent<HTMLElement>, type: FlowNodeType, disabled: boolean) {
  if (disabled) {
    event.preventDefault();
    return;
  }
  event.dataTransfer.setData(NODE_DRAG_MIME, type);
  event.dataTransfer.setData("text/plain", NODE_DEFS[type].label);
  event.dataTransfer.effectAllowed = "copy";
}

function addNodeFromLibrary(type: FlowNodeType, disabled: boolean, onAfterAdd?: () => void) {
  if (disabled) return;
  getCanvasBridge()?.addNodeAtCenter(type);
  onAfterAdd?.();
}

export function NodeLibraryContent({
  onAfterAdd,
  onClose,
  showGrabber = false,
}: {
  onAfterAdd?: () => void;
  onClose?: () => void;
  showGrabber?: boolean;
}) {
  const disabled = useWorkspaceStore(
    (state) => state.playback.status === "playing" || state.conflictOpen,
  );
  const firstEditHintSeen = useWorkspaceStore((state) => state.firstEditHintSeen);
  const dismissFirstEditHint = useWorkspaceStore((state) => state.dismissFirstEditHint);
  const setHelpOpen = useWorkspaceStore((state) => state.setHelpOpen);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {showGrabber ? (
        <div className="flex justify-center pb-1 pt-2.5 md:hidden">
          <span className="h-1 w-9 rounded-full bg-line-strong" aria-hidden="true" />
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4">
        <div>
          <h2 className="text-[13.5px] font-bold tracking-[-0.01em] text-ink">Nodes Library</h2>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            <span className="hidden md:inline">Drag onto the canvas or click to add.</span>
            <span className="md:hidden">Tap a step to add it to the canvas.</span>
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            data-sheet-close
            onClick={onClose}
            aria-label="Close node library"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {!firstEditHintSeen ? (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded-[10px] border border-[#d6e2ff] bg-primary-soft/70 px-2.5 py-2 text-[11.5px] leading-snug text-[#2b4fae] anim-fade-in">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="flex-1">Direct editing is on. Changes save automatically.</span>
          <button
            type="button"
            onClick={dismissFirstEditHint}
            aria-label="Dismiss editing hint"
            className="-mr-0.5 rounded p-0.5 text-[#2b4fae]/60 transition-colors hover:bg-white/70 hover:text-[#2b4fae]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : null}

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
        {CATEGORY_ORDER.map((category) => {
          const types = NODE_TYPE_ORDER.filter((type) => NODE_DEFS[type].category === category);
          if (types.length === 0) return null;
          return (
            <div key={category} className="mb-3 last:mb-0">
              <div className="px-2 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.11em] text-[#98a2b3]">
                {CATEGORY_LABELS[category]}
              </div>
              <div className="flex flex-col gap-0.5">
                {types.map((type) => {
                  const def = NODE_DEFS[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      draggable={!disabled}
                      onDragStart={(event) => startNodeDrag(event, type, disabled)}
                      onClick={() => addNodeFromLibrary(type, disabled, onAfterAdd)}
                      disabled={disabled}
                      title={`${def.label} — ${def.description}`}
                      aria-label={`Add ${def.label}: ${def.description}`}
                      className={cn(
                        "group flex w-full cursor-grab items-center gap-2.5 rounded-[10px] border border-transparent px-2 py-2 text-left transition-all active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-primary/30",
                        disabled
                          ? "cursor-not-allowed opacity-50"
                          : "hover:border-line hover:bg-muted hover:shadow-[0_1px_2px_rgba(16,24,40,.04)]",
                      )}
                    >
                      <NodeIconTile type={type} size={32} iconSize={15} radius={9} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-semibold leading-tight text-ink">
                          {def.label}
                        </span>
                        <span className="mt-0.5 block truncate text-[10.5px] leading-tight text-ink-muted">
                          {def.description}
                        </span>
                      </span>
                      <GripVertical
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 text-line-strong transition-opacity",
                          disabled ? "opacity-0" : "opacity-0 group-hover:opacity-100",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="shrink-0 border-t border-line p-2.5">
        <div className="flex flex-col gap-0.5">
          <div
            className="flex cursor-not-allowed items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-[12px] font-medium text-[#98a2b3]"
            title="Templates are coming soon."
          >
            <LayoutTemplate className="h-4 w-4" />
            <span className="flex-1">Templates</span>
            <span className="rounded-full border border-line bg-muted px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-ink-muted">
              Soon
            </span>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left text-[12px] font-medium text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <LifeBuoy className="h-4 w-4" />
            <span className="flex-1">Help &amp; Support</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function NodeLibraryRail() {
  const disabled = useWorkspaceStore(
    (state) => state.playback.status === "playing" || state.conflictOpen,
  );
  const setLibraryRailOpen = useWorkspaceStore((state) => state.setLibraryRailOpen);
  const setHelpOpen = useWorkspaceStore((state) => state.setHelpOpen);

  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-1 py-2">
      <button
        type="button"
        onClick={() => setLibraryRailOpen(true)}
        aria-label="Expand node library"
        title="Expand node library"
        className="mb-1 flex h-10 w-10 items-center justify-center rounded-[11px] border border-line bg-white text-ink-muted shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-colors hover:border-line-strong hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <ChevronsRight className="h-4 w-4" />
      </button>

      <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-1 py-1">
        {CATEGORY_ORDER.map((category, categoryIndex) => {
          const types = NODE_TYPE_ORDER.filter((type) => NODE_DEFS[type].category === category);
          return (
            <div key={category} className="flex flex-col items-center gap-1">
              {categoryIndex > 0 ? <span className="my-1 h-px w-6 bg-line" aria-hidden="true" /> : null}
              {types.map((type) => {
                const def = NODE_DEFS[type];
                return (
                  <button
                    key={type}
                    type="button"
                    draggable={!disabled}
                    onDragStart={(event) => startNodeDrag(event, type, disabled)}
                    onClick={() => addNodeFromLibrary(type, disabled)}
                    disabled={disabled}
                    title={`${def.label} — ${def.description}`}
                    aria-label={`Add ${def.label}: ${def.description}`}
                    className={cn(
                      "flex h-10 w-10 items-center justify-center rounded-[11px] transition-all focus-visible:ring-2 focus-visible:ring-primary/30",
                      disabled
                        ? "cursor-not-allowed opacity-45"
                        : "cursor-grab hover:bg-muted hover:shadow-[0_1px_2px_rgba(16,24,40,.04)] active:cursor-grabbing",
                    )}
                  >
                    <NodeIconTile type={type} size={34} iconSize={16} radius={10} />
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setHelpOpen(true)}
        aria-label="Help and shortcuts"
        title="Help & shortcuts"
        className="mt-1 flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <LifeBuoy className="h-4 w-4" />
      </button>
    </div>
  );
}
