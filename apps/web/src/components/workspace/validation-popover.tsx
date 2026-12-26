"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, ChevronRight, X } from "lucide-react";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

const MAX_VISIBLE_ISSUES = 5;

export function ValidationPopover() {
  const validationOpen = useWorkspaceStore((state) => state.validationOpen);
  const validationIssues = useWorkspaceStore((state) => state.validationIssues);
  const nodes = useWorkspaceStore((state) => state.nodes);
  const closeValidation = useWorkspaceStore((state) => state.closeValidation);
  const focusNode = useWorkspaceStore((state) => state.focusNode);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!validationOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        closeValidation();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeValidation();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [validationOpen, closeValidation]);

  if (!validationOpen || validationIssues.length === 0) return null;

  const visible = validationIssues.slice(0, MAX_VISIBLE_ISSUES);
  const remaining = validationIssues.length - visible.length;

  function handleIssueClick(nodeId: string) {
    focusNode(nodeId);
    if (window.matchMedia("(max-width: 1279px)").matches) {
      useWorkspaceStore.getState().setPanelSheetOpen(true, "details");
    }
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Preview issues"
      className="fixed right-3 top-[62px] z-[60] w-[min(360px,calc(100vw-16px))] rounded-[14px] border border-line bg-white p-3 shadow-pop anim-pop"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-warning-soft text-[#b45309]">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-bold tracking-[-0.01em] text-ink">Can&apos;t preview yet</h3>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
            Fix {validationIssues.length === 1 ? "this issue" : "these issues"} on the canvas, then preview again.
          </p>
        </div>
        <button
          type="button"
          onClick={closeValidation}
          aria-label="Close preview issues"
          className="-mr-0.5 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ul className="mt-2.5 flex flex-col gap-1">
        {visible.map((issue, index) => {
          const nodeId = issue.nodeId && nodes.some((node) => node.id === issue.nodeId) ? issue.nodeId : null;
          if (nodeId) {
            return (
              <li key={`${issue.code}-${issue.nodeId}-${index}`}>
                <button
                  type="button"
                  onClick={() => handleIssueClick(nodeId)}
                  className="group flex w-full items-start gap-2 rounded-[10px] border border-transparent bg-muted px-2.5 py-2 text-left transition-colors hover:border-[#f3d9a4] hover:bg-[#fffaf0] focus-visible:ring-2 focus-visible:ring-primary/35"
                >
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
                  <span className="flex-1 text-[12px] leading-snug text-ink">{issue.message}</span>
                  <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-ink-muted transition-colors group-hover:text-primary">
                    Show
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </button>
              </li>
            );
          }
          return (
            <li
              key={`${issue.code}-${index}`}
              className="flex items-start gap-2 rounded-[10px] bg-muted px-2.5 py-2"
            >
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
              <span className="flex-1 text-[12px] leading-snug text-ink">{issue.message}</span>
            </li>
          );
        })}
      </ul>

      {remaining > 0 ? (
        <p className="mt-2 px-1 text-[11.5px] text-ink-muted">
          and {remaining} more {remaining === 1 ? "issue" : "issues"}
        </p>
      ) : null}
    </div>
  );
}
