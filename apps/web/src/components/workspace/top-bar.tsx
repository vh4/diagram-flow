"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Check,
  ChevronDown,
  Ellipsis,
  FileText,
  Keyboard,
  LayoutGrid,
  Loader2,
  Lock,
  Pencil,
  PencilLine,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Undo2,
} from "lucide-react";
import {
  FLOW_SCHEMA_VERSION,
  TITLE_MAX,
  validateFlowStrict,
  type FlowDocument,
} from "@wb/flow-core";
import { archiveWorkspace } from "@/lib/api/client";
import { useWorkspaceStore, type SaveStatus } from "@/lib/store/workspace-store";
import { cn, pluralize } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";

function SaveIndicator({ status }: { status: SaveStatus }) {
  const retrySave = useWorkspaceStore((state) => state.retrySave);
  const reloadWorkspace = useWorkspaceStore((state) => state.reloadWorkspace);
  const saveError = useWorkspaceStore((state) => state.saveError);

  if (status === "conflict") {
    return (
      <button
        type="button"
        onClick={() => void reloadWorkspace()}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[#f5c2c4] bg-danger-soft px-2.5 text-[11.5px] font-semibold text-danger transition-colors hover:bg-[#fbdcdc] focus-visible:ring-2 focus-visible:ring-danger/30"
        title={saveError ?? "Reload to get the latest version."}
      >
        <RefreshCw className="h-3 w-3" />
        <span>Conflict — Reload</span>
      </button>
    );
  }

  if (status === "error") {
    return (
      <button
        type="button"
        onClick={retrySave}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[#f5c2c4] bg-danger-soft px-2.5 text-[11.5px] font-semibold text-danger transition-colors hover:bg-[#fbdcdc] focus-visible:ring-2 focus-visible:ring-danger/30"
        title={saveError ?? "Couldn't save changes. Your edits are still on the canvas."}
      >
        <AlertTriangle className="h-3 w-3" />
        <span>Save failed — Retry</span>
      </button>
    );
  }

  if (status === "saving") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-ink-muted" title="Saving…">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
        <span className="hidden lg:inline">Saving…</span>
      </span>
    );
  }

  if (status === "dirty") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-ink-muted" title="Unsaved changes">
        <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />
        <span className="hidden lg:inline">Unsaved changes</span>
      </span>
    );
  }

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-success" title="Saved">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="hidden lg:inline">Saved</span>
    </span>
  );
}

export function TopBar() {
  const router = useRouter();

  const workspaceId = useWorkspaceStore((state) => state.workspaceId);
  const title = useWorkspaceStore((state) => state.title);
  const mode = useWorkspaceStore((state) => state.mode);
  const saveStatus = useWorkspaceStore((state) => state.saveStatus);
  const dirty = useWorkspaceStore((state) => state.dirty);
  const nodes = useWorkspaceStore((state) => state.nodes);
  const edges = useWorkspaceStore((state) => state.edges);
  const playbackStatus = useWorkspaceStore((state) => state.playback.status);
  const canUndo = useWorkspaceStore((state) => state.undoStack.length > 0);
  const canRedo = useWorkspaceStore((state) => state.redoStack.length > 0);
  const renameTitle = useWorkspaceStore((state) => state.renameTitle);
  const switchMode = useWorkspaceStore((state) => state.switchMode);
  const flushSave = useWorkspaceStore((state) => state.flushSave);
  const undo = useWorkspaceStore((state) => state.undo);
  const redo = useWorkspaceStore((state) => state.redo);
  const autoArrange = useWorkspaceStore((state) => state.autoArrange);
  const startPlayback = useWorkspaceStore((state) => state.startPlayback);
  const openValidation = useWorkspaceStore((state) => state.openValidation);
  const setLibrarySheetOpen = useWorkspaceStore((state) => state.setLibrarySheetOpen);
  const setHelpOpen = useWorkspaceStore((state) => state.setHelpOpen);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const cancelTitleRef = useRef(false);
  const committingRef = useRef(false);

  useEffect(() => {
    if (!editingTitle) return;
    const timer = window.setTimeout(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [editingTitle]);

  useEffect(() => {
    if (!editingTitle) setTitleDraft(title);
  }, [title, editingTitle]);

  const isEdit = mode === "edit";
  const isPlaying = playbackStatus === "playing";
  const isIdle = playbackStatus === "idle";

  const { previewable, blockingIssues } = useMemo(() => {
    const doc: FlowDocument = { schemaVersion: FLOW_SCHEMA_VERSION, nodes, edges };
    const result = validateFlowStrict(doc);
    const blocking = result.issues.filter((issue) => issue.blocking !== false);
    return {
      previewable: result.ok,
      blockingIssues: blocking.length > 0 ? blocking : result.issues,
    };
  }, [nodes, edges]);

  function startEditingTitle() {
    cancelTitleRef.current = false;
    setTitleDraft(title);
    setEditingTitle(true);
  }

  async function commitTitle() {
    if (committingRef.current) return;
    const next = titleDraft.trim();
    if (next.length === 0) {
      setTitleDraft(title);
      setEditingTitle(false);
      return;
    }
    if (next === title) {
      setEditingTitle(false);
      return;
    }
    committingRef.current = true;
    try {
      const ok = await renameTitle(next.slice(0, TITLE_MAX));
      if (ok) {
        setEditingTitle(false);
      } else {
        setTitleDraft(title);
        setEditingTitle(false);
      }
    } finally {
      committingRef.current = false;
    }
  }

  function onTitleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelTitleRef.current = true;
      setTitleDraft(title);
      setEditingTitle(false);
    }
  }

  async function handleBack() {
    if (leaving) return;
    setLeaving(true);
    try {
      const state = useWorkspaceStore.getState();
      if (
        state.mode === "edit" &&
        (state.dirty || state.saveStatus === "error" || state.saveStatus === "saving")
      ) {
        try {
          await flushSave();
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Couldn't save your changes. Try again before leaving.",
          );
          return;
        }
      }
      router.push("/dashboard");
    } finally {
      setLeaving(false);
    }
  }

  async function changeMode(target: "read" | "edit") {
    if (switchingMode || target === mode) return;
    setSwitchingMode(true);
    try {
      await switchMode(target);
    } finally {
      setSwitchingMode(false);
    }
  }

  function handlePreview() {
    if (isPlaying) return;
    if (previewable) {
      startPlayback();
    } else {
      openValidation(blockingIssues);
    }
  }

  async function confirmArchive() {
    if (!workspaceId || archiving) return;
    setArchiving(true);
    try {
      await archiveWorkspace(workspaceId);
      toast.success("Workflow archived.");
      router.push("/dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't archive this workflow. Try again.");
      setArchiving(false);
    }
  }

  return (
    <>
      <header className="relative z-30 flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-white px-2 sm:gap-2 sm:px-3.5">
        <button
          type="button"
          onClick={() => void handleBack()}
          disabled={leaving}
          aria-label="Back to workspaces"
          title="Back to workspaces"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35 disabled:opacity-50"
        >
          {leaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowLeft className="h-[18px] w-[18px]" />}
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5">
          {editingTitle ? (
            <input
              ref={titleInputRef}
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onKeyDown={onTitleKeyDown}
              onBlur={() => {
                if (cancelTitleRef.current) {
                  cancelTitleRef.current = false;
                  return;
                }
                void commitTitle();
              }}
              maxLength={TITLE_MAX}
              aria-label="Workflow title"
              className="h-8 w-[132px] min-w-0 rounded-lg border border-primary/50 bg-white px-2 text-[13.5px] font-bold tracking-[-0.01em] text-ink outline-none ring-2 ring-primary/15 sm:w-[220px] lg:w-[300px]"
            />
          ) : (
            <button
              type="button"
              onClick={startEditingTitle}
              title={`${title} — click to rename`}
              className="group flex h-8 min-w-0 max-w-[132px] items-center gap-1 rounded-lg px-1.5 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35 sm:max-w-[240px] lg:max-w-[320px]"
            >
              <span className="truncate text-[13.5px] font-bold tracking-[-0.01em] text-ink">{title || "Untitled workflow"}</span>
              <Pencil className="hidden h-3 w-3 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 sm:block" aria-hidden="true" />
            </button>
          )}

          <Menu
            className="shrink-0"
            trigger={(props) => (
              <button
                type="button"
                {...props}
                disabled={switchingMode}
                aria-label={`Mode: ${isEdit ? "Edit mode" : "Read mode"}. Change mode`}
                title={isEdit ? "Edit mode — click to change" : "Read mode — click to change"}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-2 text-[12px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/35 disabled:opacity-60 sm:pr-1.5",
                  isEdit
                    ? "border-[#f3d9a4] bg-warning-soft text-[#b45309] hover:bg-[#fdebc4]"
                    : "border-primary/20 bg-primary-soft text-primary hover:bg-[#dde7ff]",
                )}
              >
                {switchingMode ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isEdit ? (
                  <Pencil className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">{isEdit ? "Edit mode" : "Read mode"}</span>
                <ChevronDown className="hidden h-3 w-3 opacity-60 sm:block" aria-hidden="true" />
              </button>
            )}
          >
            {(close) => (
              <div className="w-[248px]">
                <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  Canvas access
                </div>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={!isEdit}
                  onClick={() => {
                    close();
                    if (isEdit) void changeMode("read");
                  }}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <Lock className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                      Read mode
                      {!isEdit ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-muted">
                      View, preview, and chat. The canvas is locked.
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={isEdit}
                  onClick={() => {
                    close();
                    if (!isEdit) void changeMode("edit");
                  }}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-[#b45309]">
                    <Pencil className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                      Edit mode
                      {isEdit ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-muted">
                      Edit nodes, connect steps, and changes save automatically.
                    </span>
                  </span>
                </button>
              </div>
            )}
          </Menu>

          <span className="sr-only" role="status" aria-live="polite">
            {title || "Untitled workflow"} · {isEdit ? "Edit mode" : "Read mode"}
          </span>

          {isEdit ? (
            <span aria-live="polite" className="flex min-w-0 items-center">
              <SaveIndicator status={saveStatus} />
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <Link
            href="/prd"
            title="PRD Docs"
            aria-label="Open PRD Docs"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
          >
            <FileText className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">PRD Docs</span>
          </Link>
          {isEdit && isIdle ? (
            <>
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                aria-label="Undo"
                title="Undo (Ctrl/⌘+Z)"
                className="hidden h-8 w-8 items-center justify-center rounded-[9px] text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35 disabled:pointer-events-none disabled:opacity-35 md:flex"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                aria-label="Redo"
                title="Redo (Shift+Ctrl/⌘+Z)"
                className="hidden h-8 w-8 items-center justify-center rounded-[9px] text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35 disabled:pointer-events-none disabled:opacity-35 md:flex"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <span className="mx-0.5 hidden h-5 w-px bg-line md:block" aria-hidden="true" />
            </>
          ) : null}

          <button
            type="button"
            onClick={handlePreview}
            aria-disabled={!previewable || isPlaying}
            aria-label={previewable ? "Preview" : "Preview — fix blocking errors first"}
            title={
              isPlaying
                ? "Preview is playing"
                : previewable
                  ? "Preview the flow"
                  : "Fix blocking errors to preview"
            }
            className={cn(
              "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[9px] border border-line bg-white px-2 text-[12.5px] font-semibold text-ink shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35 sm:px-3",
              isPlaying && "cursor-default opacity-55",
              !previewable && !isPlaying && "text-ink-muted",
            )}
          >
            <Play className={cn("h-3.5 w-3.5 fill-current", previewable ? "text-primary" : "text-ink-muted")} aria-hidden="true" />
            <span className="hidden sm:inline">Preview</span>
          </button>

          {isEdit && isIdle ? (
            <button
              type="button"
              onClick={autoArrange}
              disabled={nodes.length === 0}
              title="Auto-arrange"
              className="hidden h-8 items-center justify-center gap-1.5 rounded-[9px] border border-line bg-white px-3 text-[12.5px] font-semibold text-ink shadow-[0_1px_2px_rgba(16,24,40,.04)] transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35 disabled:pointer-events-none disabled:opacity-40 lg:inline-flex"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              Auto-arrange
            </button>
          ) : null}

          {isEdit ? (
            <button
              type="button"
              onClick={() => setLibrarySheetOpen(true)}
              aria-label="Add step"
              title="Add step"
              className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-line bg-white text-ink transition-colors hover:border-line-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/35 md:hidden"
            >
              <Plus className="h-4 w-4" />
            </button>
          ) : null}

          <Button
            variant="primary"
            size="sm"
            loading={switchingMode}
            onClick={() => void changeMode(isEdit ? "read" : "edit")}
            aria-label={isEdit ? "Done editing" : "Edit"}
            title={isEdit ? "Done editing" : "Switch to Edit mode"}
            className={cn("h-8", isEdit ? "px-2 sm:px-3.5" : "px-2 sm:px-3.5")}
          >
            {!switchingMode ? (
              isEdit ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            ) : null}
            <span className="hidden sm:inline">{isEdit ? "Done editing" : "Edit"}</span>
          </Button>

          <Menu
            className="shrink-0"
            align="end"
            trigger={(props) => (
              <button
                type="button"
                {...props}
                aria-label="More actions"
                title="More actions"
                className="flex h-8 w-8 items-center justify-center rounded-[9px] text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/35"
              >
                <Ellipsis className="h-4 w-4" />
              </button>
            )}
          >
            {(close) => (
              <div className="w-[224px]">
                <MenuItem icon={<PencilLine />} onClick={startEditingTitle} close={close}>
                  Rename
                </MenuItem>
                <div className="md:hidden">
                  <MenuItem
                    icon={<LayoutGrid />}
                    disabled={!isEdit || nodes.length === 0 || isPlaying}
                    onClick={autoArrange}
                    close={close}
                    hint={!isEdit ? "Edit mode only" : undefined}
                  >
                    Auto-arrange
                  </MenuItem>
                </div>
                <MenuItem
                  icon={<Keyboard />}
                  onClick={() => setHelpOpen(true)}
                  close={close}
                  hint="?"
                >
                  Keyboard shortcuts
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  icon={<Archive />}
                  danger
                  onClick={() => setArchiveOpen(true)}
                  close={close}
                >
                  Archive
                </MenuItem>
              </div>
            )}
          </Menu>
        </div>
      </header>

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => {
          if (!archiving) setArchiveOpen(false);
        }}
        onConfirm={() => void confirmArchive()}
        title="Archive this workflow?"
        description={`“${title || "Untitled workflow"}” will be removed from your dashboard${
          isEdit && (saveStatus === "dirty" || saveStatus === "saving" || saveStatus === "error")
            ? " along with any unsaved edits"
            : ""
        }. You can't undo this in the MVP.`}
        confirmLabel="Archive workflow"
        danger
        loading={archiving}
      />
    </>
  );
}

export function workspaceCountLabel(nodes: number, edges: number): string {
  return `${pluralize(nodes, "node")} · ${pluralize(edges, "edge")}`;
}
