"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  FileText,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Brand } from "@/components/brand/logo";
import { FlowCanvas } from "@/components/flow/flow-canvas";
import { Button } from "@/components/ui/button";
import { ConflictModal } from "@/components/workspace/conflict-modal";
import { HelpSheet } from "@/components/workspace/help-sheet";
import { NodeLibraryContent, NodeLibraryRail } from "@/components/workspace/node-library";
import { RightPanelContent } from "@/components/workspace/right-panel";
import { TopBar } from "@/components/workspace/top-bar";
import { ValidationPopover } from "@/components/workspace/validation-popover";
import { useMediaQuery } from "@/lib/hooks";
import { useWorkspaceStore, type PanelTab } from "@/lib/store/workspace-store";
import { cn, isEditableTarget } from "@/lib/utils";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useFocusTrap(open: boolean, containerRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      const target =
        container.querySelector<HTMLElement>("[data-sheet-close]") ??
        container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
        container;
      target.focus({ preventScroll: true });
    }, 40);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) => element.offsetParent !== null,
      );
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !container.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [open, containerRef]);
}

function WorkspaceSkeleton() {
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas" aria-busy="true" aria-label="Loading workspace">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-white px-3 sm:px-4">
        <div className="wb-skeleton h-8 w-8 rounded-[10px]" />
        <div className="wb-skeleton h-5 w-32 rounded-md sm:w-44" />
        <div className="wb-skeleton hidden h-7 w-24 rounded-full sm:block" />
        <div className="ml-auto flex items-center gap-2">
          <div className="wb-skeleton hidden h-8 w-24 rounded-[9px] sm:block" />
          <div className="wb-skeleton h-8 w-16 rounded-[9px]" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[248px] shrink-0 flex-col gap-2 border-r border-line bg-white p-3 xl:flex">
          <div className="wb-skeleton mb-1 h-4 w-20 rounded" />
          {Array.from({ length: 7 }).map((_, index) => (
            <div key={index} className="wb-skeleton h-11 rounded-[10px]" />
          ))}
        </div>
        <div className="relative flex min-w-0 flex-1 items-center justify-center bg-canvas">
          <div className="flex flex-col items-center gap-5">
            <div className="wb-skeleton h-[68px] w-[220px] rounded-[14px] shadow-node sm:w-[236px]" />
            <div className="wb-skeleton h-[68px] w-[220px] rounded-[14px] shadow-node sm:w-[236px]" />
            <div className="wb-skeleton h-[68px] w-[220px] rounded-[14px] shadow-node sm:w-[236px]" />
          </div>
        </div>
        <div className="hidden w-[360px] shrink-0 flex-col gap-3 border-l border-line bg-white p-4 xl:flex">
          <div className="wb-skeleton h-9 w-full rounded-[10px]" />
          <div className="wb-skeleton h-24 w-full rounded-[12px]" />
          <div className="wb-skeleton h-16 w-full rounded-[12px]" />
          <div className="wb-skeleton h-12 w-full rounded-[12px]" />
        </div>
      </div>
      <span className="sr-only" role="status">
        Loading workspace…
      </span>
    </div>
  );
}

function FullScreenMessage({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-canvas">
      <header className="flex h-14 shrink-0 items-center border-b border-line bg-white px-4">
        <Brand size={28} />
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-[420px] rounded-2xl border border-line bg-white p-8 text-center shadow-card anim-fade-up">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-muted text-ink-muted">
            {icon}
          </div>
          <h1 className="mt-4 text-[18px] font-bold tracking-[-0.02em] text-ink">{title}</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">{description}</p>
          <div className="mt-5 flex flex-col items-stretch justify-center gap-2 sm:flex-row sm:items-center">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}

function ReadNoticeBar() {
  const switchMode = useWorkspaceStore((state) => state.switchMode);
  const [busy, setBusy] = useState(false);

  async function handleEdit() {
    if (busy) return;
    setBusy(true);
    try {
      await switchMode("edit");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-9 shrink-0 items-center justify-center gap-2 border-b border-line bg-primary-soft/60 px-3 text-[12px] text-[#1b3f9e]">
      <Lock className="hidden h-3.5 w-3.5 shrink-0 text-primary sm:block" aria-hidden="true" />
      <span className="truncate">Read mode — switch to Edit to change the canvas.</span>
      <button
        type="button"
        onClick={handleEdit}
        disabled={busy}
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[#c9d8ff] bg-white px-2 text-[11.5px] font-semibold text-primary shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-colors hover:bg-primary hover:text-white focus-visible:ring-2 focus-visible:ring-primary/35 disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        ) : (
          <Pencil className="h-3 w-3" aria-hidden="true" />
        )}
        Edit
      </button>
    </div>
  );
}

function PanelOpeners() {
  const pendingProposalId = useWorkspaceStore((state) => state.pendingProposalId);

  function openPanel(tab: PanelTab) {
    const state = useWorkspaceStore.getState();
    if (window.matchMedia("(min-width: 1280px)").matches) {
      state.setPanelTab(tab);
      state.setPanelCollapsed(false);
    } else {
      state.setPanelSheetOpen(true, tab);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => openPanel("assistant")}
        className="absolute right-3 top-3 z-20 hidden h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-3 text-[12.5px] font-semibold text-ink shadow-node transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/35 xl:inline-flex"
      >
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        Assistant
      </button>

      <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5 xl:hidden">
        <button
          type="button"
          onClick={() => openPanel("assistant")}
          className="relative inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-2.5 text-[12px] font-semibold text-ink shadow-node transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/35"
        >
          <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
          Assistant
          {pendingProposalId ? (
            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-warning ring-2 ring-white" aria-hidden="true" />
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => openPanel("details")}
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-2.5 text-[12px] font-semibold text-ink shadow-node transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/35"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          Details
        </button>
      </div>
    </>
  );
}

export function WorkspaceShell({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();

  const status = useWorkspaceStore((state) => state.status);
  const loadError = useWorkspaceStore((state) => state.loadError);
  const title = useWorkspaceStore((state) => state.title);
  const mode = useWorkspaceStore((state) => state.mode);
  const panelCollapsed = useWorkspaceStore((state) => state.panelCollapsed);
  const panelSheetOpen = useWorkspaceStore((state) => state.panelSheetOpen);
  const librarySheetOpen = useWorkspaceStore((state) => state.librarySheetOpen);
  const libraryRailOpen = useWorkspaceStore((state) => state.libraryRailOpen);
  const loadWorkspace = useWorkspaceStore((state) => state.loadWorkspace);
  const resetWorkspace = useWorkspaceStore((state) => state.resetWorkspace);
  const reloadWorkspace = useWorkspaceStore((state) => state.reloadWorkspace);
  const setPanelCollapsed = useWorkspaceStore((state) => state.setPanelCollapsed);
  const setPanelSheetOpen = useWorkspaceStore((state) => state.setPanelSheetOpen);
  const setLibrarySheetOpen = useWorkspaceStore((state) => state.setLibrarySheetOpen);
  const setLibraryRailOpen = useWorkspaceStore((state) => state.setLibraryRailOpen);

  const isDesktop = useMediaQuery("(min-width: 1280px)");
  const panelRef = useRef<HTMLElement>(null);
  const librarySheetRef = useRef<HTMLDivElement>(null);
  const libraryRailRef = useRef<HTMLDivElement>(null);

  useFocusTrap(panelSheetOpen && !isDesktop, panelRef);
  useFocusTrap(librarySheetOpen, librarySheetRef);
  useFocusTrap(libraryRailOpen, libraryRailRef);

  useEffect(() => {
    void loadWorkspace(workspaceId);
    return () => {
      resetWorkspace();
    };
  }, [workspaceId, loadWorkspace, resetWorkspace]);

  useEffect(() => {
    if (status === "unauthorized") {
      router.replace("/login");
    }
  }, [status, router]);

  useEffect(() => {
    if (status === "ready" && title) {
      document.title = `${title} · Workflow Builder`;
    }
  }, [status, title]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const state = useWorkspaceStore.getState();
      if (state.status !== "ready") return;
      const target = event.target instanceof Element ? event.target : null;
      const editable = isEditableTarget(event.target);
      const inDialog = Boolean(target?.closest('[role="dialog"]'));
      const mod = event.metaKey || event.ctrlKey;

      if (mod && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (state.mode !== "edit" || state.conflictOpen) return;
        void state.flushSave().then(
          () => toast.success("Changes saved"),
          (error: unknown) =>
            toast.error(error instanceof Error ? error.message : "Couldn't save changes. Try again."),
        );
        return;
      }

      if (mod && !event.altKey && (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y")) {
        if (
          inDialog ||
          state.mode !== "edit" ||
          editable ||
          state.conflictOpen ||
          state.playback.status === "playing"
        ) {
          return;
        }
        event.preventDefault();
        const lower = event.key.toLowerCase();
        if (lower === "y" || event.shiftKey) state.redo();
        else state.undo();
        return;
      }

      if (event.key === "Escape") {
        if (state.helpOpen) {
          state.setHelpOpen(false);
          return;
        }
        if (state.validationOpen) {
          state.closeValidation();
          return;
        }
        if (state.librarySheetOpen) {
          state.setLibrarySheetOpen(false);
          return;
        }
        if (state.libraryRailOpen) {
          state.setLibraryRailOpen(false);
          return;
        }
        if (state.panelSheetOpen) {
          state.setPanelSheetOpen(false);
          return;
        }
        if (state.playback.status === "playing") {
          state.stopPlayback();
          return;
        }
        if (!editable && (state.selectedNodeId || state.selectedEdgeId)) {
          state.clearSelection();
        }
        return;
      }

      if (inDialog) return;

      if ((event.key === "Delete" || event.key === "Backspace") && !editable && !mod && !event.altKey) {
        if (
          state.mode === "edit" &&
          state.playback.status === "idle" &&
          !state.conflictOpen &&
          (state.selectedNodeId || state.selectedEdgeId)
        ) {
          event.preventDefault();
          state.deleteSelection();
        }
        return;
      }

      if (!mod && !event.altKey && event.key.toLowerCase() === "f" && !editable) {
        const onCanvas = target === document.body || Boolean(target?.closest(".react-flow"));
        if (onCanvas && state.playback.status === "idle") {
          event.preventDefault();
          state.requestFit();
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      const state = useWorkspaceStore.getState();
      if (
        state.status === "ready" &&
        state.mode === "edit" &&
        (state.dirty ||
          state.saveStatus === "error" ||
          state.saveStatus === "saving" ||
          state.saveStatus === "conflict" ||
          state.conflictOpen)
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  if (status === "idle" || status === "loading") {
    return <WorkspaceSkeleton />;
  }

  if (status === "unauthorized") {
    return (
      <FullScreenMessage
        icon={<Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />}
        title="Redirecting to sign in…"
        description="You need to sign in to open this workspace."
      />
    );
  }

  if (status === "not_found") {
    return (
      <FullScreenMessage
        icon={<FileText className="h-5 w-5" aria-hidden="true" />}
        title="Workflow not found"
        description="This workflow may have been archived, or the link is no longer valid."
      >
        <Button variant="primary" size="md" onClick={() => router.push("/dashboard")}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to dashboard
        </Button>
      </FullScreenMessage>
    );
  }

  if (status === "error") {
    return (
      <FullScreenMessage
        icon={<AlertTriangle className="h-5 w-5 text-[#b45309]" aria-hidden="true" />}
        title="We couldn't load this workflow"
        description={loadError ?? "Something went wrong while loading. Check your connection and try again."}
      >
        <Button variant="primary" size="md" onClick={() => void reloadWorkspace()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
        <Button variant="secondary" size="md" onClick={() => router.push("/dashboard")}>
          Back to dashboard
        </Button>
      </FullScreenMessage>
    );
  }

  const panelClassName = panelSheetOpen
    ? cn(
        "fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col rounded-t-2xl border-t border-line bg-white shadow-pop md:inset-x-auto md:inset-y-0 md:right-0 md:h-full md:w-[340px] md:rounded-none md:border-l md:border-t-0",
        !isDesktop && "anim-sheet-up md:anim-drawer-in",
        panelCollapsed
          ? "xl:hidden"
          : "xl:static xl:inset-auto xl:z-auto xl:h-full xl:w-[360px] xl:shrink-0 xl:border-l xl:border-t-0 xl:border-line xl:shadow-none",
      )
    : panelCollapsed
      ? "hidden"
      : "hidden xl:flex xl:h-full xl:w-[360px] xl:shrink-0 xl:flex-col xl:border-l xl:border-line xl:bg-white";

  const showPanelOpeners = panelSheetOpen ? panelCollapsed && isDesktop : panelCollapsed || !isDesktop;

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas">
      <TopBar />
      {mode === "read" ? <ReadNoticeBar /> : null}

      <div className="flex min-h-0 flex-1">
        {mode === "edit" ? (
          <>
            <aside
              aria-label="Nodes Library"
              className="hidden w-[248px] shrink-0 flex-col overflow-hidden border-r border-line bg-white xl:flex"
            >
              <NodeLibraryContent />
            </aside>
            <div className="hidden w-16 shrink-0 flex-col border-r border-line bg-white md:flex xl:hidden">
              <NodeLibraryRail />
            </div>
          </>
        ) : null}

        <main className="relative min-w-0 flex-1">
          <FlowCanvas />
          {showPanelOpeners ? <PanelOpeners /> : null}
        </main>

        <aside
          ref={panelRef}
          aria-label="Assistant and details"
          aria-modal={panelSheetOpen && !isDesktop ? true : undefined}
          role={panelSheetOpen && !isDesktop ? "dialog" : undefined}
          className={panelClassName}
        >
          <RightPanelContent />
        </aside>
      </div>

      {panelSheetOpen ? (
        <div
          className="anim-fade-in fixed inset-0 z-40 bg-[#101828]/35 backdrop-blur-[1px] xl:hidden"
          onClick={() => setPanelSheetOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      {libraryRailOpen ? (
        <div className="fixed inset-0 z-40 hidden md:block xl:hidden">
          <div
            className="anim-fade-in absolute inset-0 bg-[#101828]/35 backdrop-blur-[1px]"
            onClick={() => setLibraryRailOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={libraryRailRef}
            role="dialog"
            aria-modal="true"
            aria-label="Nodes Library"
            tabIndex={-1}
            className="anim-fade-in absolute inset-y-0 left-0 flex w-[300px] flex-col overflow-hidden border-r border-line bg-white shadow-pop outline-none"
          >
            <NodeLibraryContent onClose={() => setLibraryRailOpen(false)} />
          </div>
        </div>
      ) : null}

      {librarySheetOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="anim-fade-in absolute inset-0 bg-[#101828]/35 backdrop-blur-[1px]"
            onClick={() => setLibrarySheetOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={librarySheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Nodes Library"
            tabIndex={-1}
            className="anim-sheet-up absolute inset-x-0 bottom-0 flex h-[75dvh] flex-col overflow-hidden rounded-t-2xl border-t border-line bg-white shadow-pop outline-none"
          >
            <NodeLibraryContent
              showGrabber
              onClose={() => setLibrarySheetOpen(false)}
              onAfterAdd={() => setLibrarySheetOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <ValidationPopover />
      <HelpSheet />
      <ConflictModal />
    </div>
  );
}
