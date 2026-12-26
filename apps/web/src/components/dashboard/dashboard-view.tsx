"use client";

import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  ChevronDown,
  Clock3,
  FilePlus2,
  FileText,
  Lock,
  Pencil,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { MiniFlow } from "@/components/dashboard/mini-flow";
import { Badge } from "@/components/ui/badge";
import { Button, IconSpinner } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Menu, MenuItem, MenuLabel } from "@/components/ui/menu";
import {
  ApiError,
  archiveWorkspace,
  createWorkspace,
  getSession,
  listWorkspaces,
  renameWorkspace,
} from "@/lib/api/client";
import type { User, WorkspaceSummary } from "@/lib/api/types";
import { cn, formatRelativeTime, pluralize } from "@/lib/utils";

type FilterKey = "all" | "ai" | "blank" | "edit";

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "ai", label: "AI" },
  { key: "blank", label: "Blank" },
  { key: "edit", label: "Edit mode" },
];

function ModeBadge({ mode }: { mode: WorkspaceSummary["mode"] }) {
  if (mode === "edit") {
    return (
      <Badge variant="amber" icon={<Pencil className="h-3 w-3" />}>
        Edit mode
      </Badge>
    );
  }
  return (
    <Badge variant="primary" icon={<Lock className="h-3 w-3" />}>
      Read mode
    </Badge>
  );
}

function SourceBadge({ source }: { source: WorkspaceSummary["creationSource"] }) {
  if (source === "ai") {
    return (
      <Badge variant="muted" icon={<Sparkles className="h-3 w-3 text-primary" />}>
        AI
      </Badge>
    );
  }
  return (
    <Badge variant="muted" icon={<FileText className="h-3 w-3" />}>
      Blank
    </Badge>
  );
}

export default function DashboardView() {
  const router = useRouter();
  const { signOut } = useClerk();
  const [user, setUser] = useState<User | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState<"ai" | "manual" | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const [renameTarget, setRenameTarget] = useState<WorkspaceSummary | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState<WorkspaceSummary | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const session = await getSession();
      if (!session) {
        router.replace("/login");
        return;
      }
      setUser(session.user);
      const result = await listWorkspaces();
      setWorkspaces(result.workspaces);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError("We couldn't load your workspaces.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (source: "ai" | "manual") => {
    if (creating) return;
    setCreating(source);
    try {
      const result = await createWorkspace({ creationSource: source });
      router.push(`/workspaces/${result.workspace.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't create a workspace. Try again.");
      setCreating(null);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut({ redirectUrl: "/login" });
    } finally {
      router.replace("/login");
    }
  };

  const openRename = (workspace: WorkspaceSummary) => {
    setRenameTarget(workspace);
    setRenameValue(workspace.title);
    setRenameError(null);
  };

  const submitRename = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!renameTarget || renameBusy) return;
    const trimmed = renameValue.trim();
    if (trimmed.length === 0) {
      setRenameError("Enter a name for this workflow.");
      return;
    }
    if (Array.from(trimmed).length > 80) {
      setRenameError("Keep the name under 80 characters.");
      return;
    }
    setRenameBusy(true);
    try {
      const result = await renameWorkspace(renameTarget.id, trimmed);
      setWorkspaces((current) =>
        current.map((item) =>
          item.id === renameTarget.id
            ? { ...item, title: result.workspace.title, updatedAt: result.workspace.updatedAt }
            : item,
        ),
      );
      toast.success("Workflow renamed");
      setRenameTarget(null);
    } catch (err) {
      setRenameError(err instanceof ApiError ? err.message : "Couldn't rename this workflow. Try again.");
    } finally {
      setRenameBusy(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || archiveBusy) return;
    setArchiveBusy(true);
    try {
      await archiveWorkspace(archiveTarget.id);
      setWorkspaces((current) => current.filter((item) => item.id !== archiveTarget.id));
      toast.success("Workflow archived");
      setArchiveTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't archive this workflow. Try again.");
    } finally {
      setArchiveBusy(false);
    }
  };

  const counts = useMemo(() => {
    const ai = workspaces.filter((item) => item.creationSource === "ai").length;
    const edit = workspaces.filter((item) => item.mode === "edit").length;
    return { ai, blank: workspaces.length - ai, edit };
  }, [workspaces]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return workspaces.filter((workspace) => {
      if (needle && !workspace.title.toLowerCase().includes(needle)) return false;
      if (filter === "ai" && workspace.creationSource !== "ai") return false;
      if (filter === "blank" && workspace.creationSource !== "manual") return false;
      if (filter === "edit" && workspace.mode !== "edit") return false;
      return true;
    });
  }, [workspaces, query, filter]);

  const newMenu = (close: () => void) => (
    <>
      <MenuLabel>Start a workflow</MenuLabel>
      <MenuItem
        icon={<Sparkles className="h-4 w-4 text-primary" />}
        onClick={() => handleCreate("ai")}
        close={close}
        disabled={creating !== null}
      >
        New with AI
      </MenuItem>
      <MenuItem
        icon={<FilePlus2 className="h-4 w-4" />}
        onClick={() => handleCreate("manual")}
        close={close}
        disabled={creating !== null}
      >
        Start blank
      </MenuItem>
    </>
  );

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader active="workflows" user={user} onSignOut={() => void handleSignOut()}>
        <div className="hidden sm:block">
          <Menu
            align="end"
            trigger={(props) => (
              <div className="flex items-center">
                <Button
                  variant="primary"
                  className="rounded-r-none pr-3.5"
                  onClick={() => handleCreate("ai")}
                  loading={creating === "ai"}
                  disabled={creating !== null}
                >
                  {creating !== "ai" ? <Sparkles className="h-4 w-4" /> : null}
                  New with AI
                </Button>
                <span className="h-9 w-px bg-white/25" aria-hidden="true" />
                <button
                  type="button"
                  {...props}
                  aria-label="More ways to create a workflow"
                  className="flex h-9 w-8 items-center justify-center rounded-r-[10px] bg-primary text-white transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
            )}
          >
            {(close) => newMenu(close)}
          </Menu>
        </div>

        <div className="sm:hidden">
          <Menu
            align="end"
            trigger={(props) => (
              <Button variant="primary" {...props}>
                <Plus className="h-4 w-4" />
                New
              </Button>
            )}
          >
            {(close) => newMenu(close)}
          </Menu>
        </div>
      </AppHeader>

      <main className="mx-auto max-w-[1200px] px-4 pb-16 pt-8 sm:px-6 sm:pt-10 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#d6e2ff] bg-primary-soft/70 px-2.5 py-1 text-[11px] font-semibold text-primary">
              <Sparkles className="h-3 w-3" />
              {user ? `Welcome back, ${user.name.split(" ")[0]}` : "Welcome back"}
            </div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-[28px] font-bold tracking-[-0.03em] text-ink sm:text-[32px]">Workspaces</h1>
              {!loading && !error ? (
                <span className="mt-1 rounded-full border border-line bg-white px-2 py-0.5 text-[11.5px] font-bold text-ink-muted">
                  {workspaces.length}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[13.5px] text-ink-muted">
              Describe a process and let the assistant draft it, or refine a flow step by step.
            </p>
          </div>

          {!loading && !error && workspaces.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="hidden items-center gap-2 md:flex">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-[11.5px] font-medium text-ink-muted">
                  <Sparkles className="h-3 w-3 text-primary" /> {counts.ai} AI drafts
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-[11.5px] font-medium text-ink-muted">
                  <Pencil className="h-3 w-3 text-warning" /> {counts.edit} in edit mode
                </span>
              </div>
              <Button variant="secondary" onClick={() => handleCreate("manual")} loading={creating === "manual"} disabled={creating !== null}>
                {creating !== "manual" ? <FilePlus2 className="h-4 w-4" /> : null}
                Start blank
              </Button>
            </div>
          ) : null}
        </div>

        {loading ? (
          <div className="mt-8">
            <div className="mb-5 flex gap-2">
              <div className="wb-skeleton h-9 w-64 rounded-[10px]" />
              <div className="wb-skeleton h-9 w-20 rounded-full" />
              <div className="wb-skeleton h-9 w-20 rounded-full" />
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="overflow-hidden rounded-2xl border border-line bg-white shadow-card">
                  <div className="wb-skeleton h-[136px] w-full" />
                  <div className="space-y-3 p-4">
                    <div className="wb-skeleton h-4 w-2/3 rounded-md" />
                    <div className="flex gap-2">
                      <div className="wb-skeleton h-5 w-20 rounded-full" />
                      <div className="wb-skeleton h-5 w-12 rounded-full" />
                    </div>
                    <div className="wb-skeleton h-3 w-1/2 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="mt-8 rounded-2xl border border-line bg-white p-10 text-center shadow-card">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2 className="text-[17px] font-bold text-ink">Something went wrong</h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[13.5px] text-ink-muted">{error}</p>
            <Button variant="primary" className="mt-5" onClick={() => void load()}>
              <RefreshCw className="h-4 w-4" /> Retry
            </Button>
          </div>
        ) : workspaces.length === 0 ? (
          <div className="mx-auto mt-10 max-w-lg rounded-[20px] border border-line bg-white p-8 text-center shadow-card anim-fade-up sm:p-10">
            <div className="mx-auto mb-5 w-full max-w-[280px]">
              <svg viewBox="0 0 280 120" className="w-full" aria-hidden="true">
                <path d="M140 60 C 140 38, 92 50, 66 42" stroke="#CBD5E5" strokeWidth="1.6" strokeDasharray="4 5" fill="none" strokeLinecap="round" />
                <path d="M140 60 C 140 82, 188 70, 214 78" stroke="#CBD5E5" strokeWidth="1.6" strokeDasharray="4 5" fill="none" strokeLinecap="round" />
                <rect x="18" y="28" width="56" height="26" rx="8" fill="#F8FAFC" stroke="#DCE3EF" />
                <rect x="26" y="36" width="12" height="10" rx="3" fill="#E5EBF5" />
                <rect x="43" y="38" width="22" height="5" rx="2.5" fill="#D5DDEA" />
                <rect x="206" y="70" width="56" height="26" rx="8" fill="#F8FAFC" stroke="#DCE3EF" />
                <rect x="214" y="78" width="12" height="10" rx="3" fill="#E5EBF5" />
                <rect x="231" y="80" width="22" height="5" rx="2.5" fill="#D5DDEA" />
                <rect x="96" y="34" width="88" height="52" rx="14" fill="#FFFFFF" stroke="#C9D7FB" strokeWidth="1.5" />
                <rect x="108" y="47" width="26" height="26" rx="8" fill="#EAF0FF" />
                <path d="M121 54v12M115 60h12" stroke="#3B6FF5" strokeWidth="2" strokeLinecap="round" />
                <rect x="142" y="52" width="32" height="6" rx="3" fill="#C4CFE2" />
                <rect x="142" y="63" width="22" height="5" rx="2.5" fill="#DCE3EF" />
              </svg>
            </div>
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-ink">No workflows yet</h2>
            <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-ink-muted">
              Describe a process and let the assistant draw the first draft, or start from a blank canvas.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
              <Button variant="primary" size="lg" onClick={() => handleCreate("ai")} loading={creating === "ai"} disabled={creating !== null}>
                {creating !== "ai" ? <Sparkles className="h-4 w-4" /> : null}
                New with AI
              </Button>
              <Button variant="secondary" size="lg" onClick={() => handleCreate("manual")} loading={creating === "manual"} disabled={creating !== null}>
                {creating !== "manual" ? <FilePlus2 className="h-4 w-4" /> : null}
                Start blank
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-[280px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search workspaces…"
                  aria-label="Search workspaces"
                  className="h-9 w-full rounded-[10px] border border-line bg-white pl-9 pr-8 text-[13px] font-medium text-ink shadow-[0_1px_2px_rgba(16,24,40,.03)] outline-none transition-colors placeholder:text-[#98A2B3] focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted hover:bg-muted hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter workspaces">
                {FILTERS.map((item) => {
                  const active = filter === item.key;
                  const count =
                    item.key === "all"
                      ? workspaces.length
                      : item.key === "ai"
                        ? counts.ai
                        : item.key === "blank"
                          ? counts.blank
                          : counts.edit;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setFilter(item.key)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/30",
                        active
                          ? "border-primary/30 bg-primary-soft text-primary"
                          : "border-line bg-white text-ink-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {item.label}
                      <span className={cn("text-[10.5px] font-bold", active ? "text-primary/70" : "text-ink-muted/70")}>{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="mt-10 rounded-2xl border border-dashed border-line-strong bg-white/70 px-6 py-12 text-center">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-ink-muted">
                  <Search className="h-5 w-5" />
                </div>
                <h3 className="text-[15px] font-bold text-ink">No matching workspaces</h3>
                <p className="mt-1 text-[13px] text-ink-muted">Try a different search or clear the filters.</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {filtered.map((workspace, index) => (
                  <article
                    key={workspace.id}
                    className="anim-fade-up group relative overflow-hidden rounded-2xl border border-line bg-white shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-pop focus-within:ring-2 focus-within:ring-primary/30"
                    style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
                  >
                    <div className="relative h-[136px] overflow-hidden border-b border-line/80 bg-[radial-gradient(circle_at_1px_1px,#d9e1ee_1px,transparent_0)] [background-size:16px_16px] bg-[linear-gradient(140deg,#F8FAFF_0%,#EEF3FF_55%,#F8FAFC_100%)]">
                      <MiniFlow preview={workspace.preview} />
                    </div>

                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3
                          className="truncate text-[15px] font-bold tracking-[-0.01em] text-ink"
                          title={workspace.title}
                        >
                          {workspace.title}
                        </h3>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <ModeBadge mode={workspace.mode} />
                        <SourceBadge source={workspace.creationSource} />
                      </div>
                      <div className="mt-4 flex items-center gap-1.5 text-[12px] font-medium text-ink-muted">
                        <span>{pluralize(workspace.nodeCount, "node")}</span>
                        <span className="text-line-strong">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="h-3 w-3" />
                          Updated {formatRelativeTime(workspace.updatedAt)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => router.push(`/workspaces/${workspace.id}`)}
                      className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none"
                      aria-label={`Open ${workspace.title}`}
                    />

                    <div className="absolute right-2.5 top-2.5 z-20">
                      <Menu
                        align="end"
                        trigger={(props) => (
                          <button
                            type="button"
                            {...props}
                            aria-label={`Actions for ${workspace.title}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white/90 text-ink-muted opacity-100 shadow-[0_1px_3px_rgba(16,24,40,.08)] backdrop-blur-sm transition-all hover:border-line-strong hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/35 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                          >
                            <span className="flex flex-col gap-[3px]" aria-hidden="true">
                              <span className="h-[3px] w-[3px] rounded-full bg-current" />
                              <span className="h-[3px] w-[3px] rounded-full bg-current" />
                              <span className="h-[3px] w-[3px] rounded-full bg-current" />
                            </span>
                          </button>
                        )}
                      >
                        {(close) => (
                          <>
                            <MenuItem
                              icon={<PencilLine className="h-4 w-4" />}
                              close={close}
                              onClick={() => openRename(workspace)}
                            >
                              Rename
                            </MenuItem>
                            <MenuItem
                              icon={<Archive className="h-4 w-4" />}
                              close={close}
                              danger
                              onClick={() => setArchiveTarget(workspace)}
                            >
                              Archive
                            </MenuItem>
                          </>
                        )}
                      </Menu>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      <Modal
        open={renameTarget !== null}
        onClose={() => {
          if (!renameBusy) setRenameTarget(null);
        }}
        title="Rename workflow"
        description="Choose a name that's easy to spot on your dashboard."
        dismissible={!renameBusy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenameTarget(null)} disabled={renameBusy}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="rename-workspace-form" loading={renameBusy}>
              Save name
            </Button>
          </>
        }
      >
        <form id="rename-workspace-form" onSubmit={submitRename}>
          <label htmlFor="rename-workspace-input" className="mb-1.5 block text-[12px] font-semibold text-ink">
            Workflow name
          </label>
          <input
            id="rename-workspace-input"
            data-autofocus
            value={renameValue}
            onChange={(event) => {
              setRenameValue(event.target.value);
              if (renameError) setRenameError(null);
            }}
            maxLength={90}
            aria-invalid={renameError ? true : undefined}
            aria-describedby={renameError ? "rename-workspace-error" : undefined}
            className={cn(
              "h-10 w-full rounded-[10px] border bg-white px-3 text-[13.5px] font-medium text-ink outline-none transition-shadow placeholder:text-[#98A2B3]",
              renameError
                ? "border-danger focus:ring-2 focus:ring-danger/20"
                : "border-line-strong focus:border-primary focus:ring-2 focus:ring-primary/20",
            )}
            placeholder="e.g. Customer support triage"
          />
          <div className="mt-1.5 flex items-center justify-between gap-3">
            {renameError ? (
              <p id="rename-workspace-error" role="alert" className="text-[12px] font-medium text-danger">
                {renameError}
              </p>
            ) : (
              <span />
            )}
            <span className="text-[11px] text-ink-muted">{Array.from(renameValue.trim()).length}/80</span>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={archiveTarget !== null}
        onClose={() => {
          if (!archiveBusy) setArchiveTarget(null);
        }}
        onConfirm={() => void confirmArchive()}
        title={archiveTarget ? `Archive "${archiveTarget.title}"?` : "Archive workflow?"}
        description="It will be hidden from your dashboard. In this demo, archiving can't be undone."
        confirmLabel="Archive workflow"
        danger
        loading={archiveBusy}
      />
    </div>
  );
}
