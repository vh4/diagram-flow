"use client";

import { useRef, type KeyboardEvent } from "react";
import { ChevronsRight, FileText, Sparkles, X } from "lucide-react";
import { AssistantPanel } from "@/components/workspace/assistant-panel";
import { InspectorPanel } from "@/components/workspace/inspector-panel";
import { useMediaQuery } from "@/lib/hooks";
import { useWorkspaceStore, type PanelTab } from "@/lib/store/workspace-store";
import { cn } from "@/lib/utils";

const TABS: Array<{ key: PanelTab; label: string }> = [
  { key: "assistant", label: "Assistant" },
  { key: "details", label: "Details" },
];

export function RightPanelContent() {
  const panelTab = useWorkspaceStore((state) => state.panelTab);
  const pendingProposalId = useWorkspaceStore((state) => state.pendingProposalId);
  const panelSheetOpen = useWorkspaceStore((state) => state.panelSheetOpen);
  const setPanelTab = useWorkspaceStore((state) => state.setPanelTab);
  const setPanelCollapsed = useWorkspaceStore((state) => state.setPanelCollapsed);
  const setPanelSheetOpen = useWorkspaceStore((state) => state.setPanelSheetOpen);

  const isDesktop = useMediaQuery("(min-width: 1280px)");
  const assistantTabRef = useRef<HTMLButtonElement>(null);
  const detailsTabRef = useRef<HTMLButtonElement>(null);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = TABS.findIndex((tab) => tab.key === panelTab);
    if (currentIndex === -1) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    setPanelTab(nextTab.key);
    (nextTab.key === "assistant" ? assistantTabRef : detailsTabRef).current?.focus();
  }

  function handleCollapse() {
    if (isDesktop) {
      setPanelCollapsed(true);
    } else {
      setPanelSheetOpen(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {panelSheetOpen ? (
        <div className="flex justify-center pb-0.5 pt-2.5 md:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-line-strong" />
        </div>
      ) : null}

      <div className="flex shrink-0 items-center gap-2 px-3 py-2.5">
        <div
          role="tablist"
          aria-label="Workspace panel"
          className="flex min-w-0 flex-1 items-center gap-0.5 rounded-[11px] border border-line bg-muted p-[3px]"
        >
          {TABS.map((tab) => {
            const active = panelTab === tab.key;
            return (
              <button
                key={tab.key}
                ref={tab.key === "assistant" ? assistantTabRef : detailsTabRef}
                type="button"
                role="tab"
                id={`wb-tab-${tab.key}`}
                aria-selected={active}
                aria-controls={`wb-tabpanel-${tab.key}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setPanelTab(tab.key)}
                onKeyDown={handleTabKeyDown}
                className={cn(
                  "relative flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[8px] px-2 text-[12px] font-semibold transition-all focus-visible:ring-2 focus-visible:ring-primary/35",
                  active
                    ? "bg-white text-ink shadow-[0_1px_2px_rgba(16,24,40,.08),0_1px_1px_rgba(16,24,40,.04)]"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                {tab.key === "assistant" ? (
                  <Sparkles
                    className={cn("h-3.5 w-3.5 shrink-0", active ? "text-primary" : "text-ink-muted")}
                    aria-hidden="true"
                  />
                ) : (
                  <FileText
                    className={cn("h-3.5 w-3.5 shrink-0", active ? "text-primary" : "text-ink-muted")}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{tab.label}</span>
                {tab.key === "assistant" && pendingProposalId ? (
                  <span
                    className="ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                    aria-hidden="true"
                  />
                ) : null}
                {tab.key === "assistant" && pendingProposalId ? (
                  <span className="sr-only">(pending proposal)</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-sheet-close
          onClick={handleCollapse}
          aria-label={isDesktop ? "Collapse panel" : "Close panel"}
          title={isDesktop ? "Collapse panel" : "Close panel"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
        >
          {isDesktop ? <ChevronsRight className="h-4 w-4" /> : <X className="h-4 w-4" />}
        </button>
      </div>

      <div
        role="tabpanel"
        id="wb-tabpanel-assistant"
        aria-labelledby="wb-tab-assistant"
        className={cn("min-h-0 flex-1 flex-col", panelTab === "assistant" ? "flex" : "hidden")}
      >
        <AssistantPanel />
      </div>
      <div
        role="tabpanel"
        id="wb-tabpanel-details"
        aria-labelledby="wb-tab-details"
        className={cn("min-h-0 flex-1 flex-col", panelTab === "details" ? "flex" : "hidden")}
      >
        <InspectorPanel />
      </div>
    </div>
  );
}
