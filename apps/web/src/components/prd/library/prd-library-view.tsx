"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  Check,
  Ellipsis,
  FileText,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { ApiError, getSession } from "@/lib/api/client";
import { archivePrdProject, createPrdProject, listPrdProjects, renamePrdProject } from "@/lib/api/prd-client";
import type { PrdProjectSummaryDTO } from "@/lib/api/prd-types";
import type { User } from "@/lib/api/types";
import { cn, formatRelativeTime } from "@/lib/utils";

const PILLARS = ["MVP PRD", "Architecture", "Sequence & flow diagrams", "Build plan", "Technical lifecycle"];

function PrdPreview() {
  return (
    <div className="relative h-[96px] overflow-hidden rounded-[10px] border border-line bg-[linear-gradient(135deg,#f4f7ff_0%,#eef3ff_55%,#f9fbff_100%)]">
      <div className="absolute left-3 top-3 h-[132px] w-[104px] rotate-[-2deg] rounded-lg border border-white bg-white p-2.5 shadow-[0_3px_10px_rgba(16,24,40,.08)]">
        <div className="h-1.5 w-10 rounded-full bg-primary/70" />
        <div className="mt-1.5 h-2 w-16 rounded-full bg-[#c8d6fb]" />
        <div className="mt-2.5 space-y-1.5">
          <div className="h-1 w-full rounded-full bg-[#e4e9f5]" />
          <div className="h-1 w-[86%] rounded-full bg-[#e4e9f5]" />
          <div className="h-1 w-[92%] rounded-full bg-[#e4e9f5]" />
        </div>
        <div className="mt-2.5 h-7 rounded-md border border-[#dbe4fb] bg-[#f4f7ff]" />
      </div>
      <svg
        className="absolute right-2 top-1/2 h-[84px] w-[132px] -translate-y-1/2"
        viewBox="0 0 132 84"
        fill="none"
        aria-hidden="true"
      >
        <path d="M32 22H58M32 42H58M32 62H58" stroke="#C5D3F8" strokeWidth="1.4" strokeDasharray="3 3" />
        <path d="M58 22C74 22 74 42 90 42M58 42H90M58 62C74 62 74 42 90 42" stroke="#AFC2F4" strokeWidth="1.4" />
        <rect x="12" y="15" width="36" height="14" rx="5" fill="#FFFFFF" stroke="#B9CAF6" />
        <rect x="12" y="35" width="36" height="14" rx="5" fill="#FFFFFF" stroke="#B9CAF6" />
        <rect x="12" y="55" width="36" height="14" rx="5" fill="#FFFFFF" stroke="#B9CAF6" />
        <rect x="90" y="30" width="34" height="24" rx="7" fill="#3B6FF5" />
        <circle cx="30" cy="22" r="2.4" fill="#3B6FF5" />
        <circle cx="30" cy="42" r="2.4" fill="#7B9BF7" />
        <circle cx="30" cy="62" r="2.4" fill="#7B9BF7" />
        <path d="M99 39H115M99 45H110" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white/35 to-transparent" />
    </div>
  );
}

function StatsLine({ project }: { project: PrdProjectSummaryDTO }) {
  if (!project.hasDocument || !project.stats) return null;
  const diagrams = project.stats.sequenceDiagrams + project.stats.flowDiagrams;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  return (
    <p className="text-[12px] font-medium text-ink-muted">
      {plural(diagrams, "diagram")} · {plural(project.stats.implementationPhases, "phase")} ·{" "}
      {plural(project.stats.tasks, "task")}
    </p>
  );
}

export default function PrdLibraryView() {
  const router = useRouter();
  const { signOut } = useClerk();
  const [user, setUser] = useState<User | null>(null);
  const [projects, setProjects] = useState<PrdProjectSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");

  const [renameTarget, setRenameTarget] = useState<PrdProjectSummaryDTO | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState<PrdProjectSummaryDTO | null>(null);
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
      const result = await listPrdProjects();
      setProjects(result.projects);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError("We couldn't load your PRD projects.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSignOut = async () => {
    try {
      await signOut({ redirectUrl: "/login" });
    } finally {
      router.replace("/login");
    }
  };

  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const result = await createPrdProject();
      router.push(`/prd/${result.project.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      toast.error(err instanceof ApiError ? err.message : "Couldn't start a new PRD. Try again.");
      setCreating(false);
    }
  };

  const openRename = (project: PrdProjectSummaryDTO) => {
    setRenameTarget(project);
    setRenameValue(project.title);
    setRenameError(null);
  };

  const submitRename = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!renameTarget || renameBusy) return;
    const trimmed = renameValue.trim();
    if (trimmed.length === 0) {
      setRenameError("Enter a name for this PRD.");
      return;
    }
    if (Array.from(trimmed).length > 80) {
      setRenameError("Keep the name under 80 characters.");
      return;
    }
    setRenameBusy(true);
    try {
      const result = await renamePrdProject(renameTarget.id, trimmed);
      setProjects((current) =>
        current.map((item) =>
          item.id === renameTarget.id
            ? { ...item, title: result.project.title, updatedAt: result.project.updatedAt }
            : item,
        ),
      );
      setRenameTarget(null);
      toast.success("PRD renamed");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        toast.error("This PRD is no longer available.");
        setRenameTarget(null);
        void load();
        return;
      }
      setRenameError(err instanceof ApiError ? err.message : "Couldn't rename this PRD. Try again.");
    } finally {
      setRenameBusy(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || archiveBusy) return;
    setArchiveBusy(true);
    try {
      await archivePrdProject(archiveTarget.id);
      setProjects((current) => current.filter((item) => item.id !== archiveTarget.id));
      setArchiveTarget(null);
      toast.success("PRD archived");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        setProjects((current) => current.filter((item) => item.id !== archiveTarget?.id));
        setArchiveTarget(null);
        toast.success("PRD archived");
        return;
      }
      toast.error(err instanceof ApiError ? err.message : "Couldn't archive this PRD. Try again.");
    } finally {
      setArchiveBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((project) => project.title.toLowerCase().includes(q));
  }, [projects, query]);

  const hasQuery = query.trim().length > 0;

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader active="prd" user={user} onSignOut={() => void handleSignOut()} />

      <main className="mx-auto max-w-[1200px] px-4 pb-16 pt-8 sm:px-6 sm:pt-10 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#d6e2ff] bg-primary-soft/70 px-2.5 py-1 text-[11px] font-semibold text-primary">
              <Sparkles className="h-3 w-3" />
              AI planning studio
            </div>
            <h1 className="text-[28px] font-bold tracking-[-0.03em] text-ink sm:text-[32px]">
              PRD &amp; Technical Docs
            </h1>
            <p className="mt-1.5 max-w-[640px] text-[13.5px] leading-relaxed text-ink-muted">
              Describe an app idea once. Get a complete MVP PRD, diagrams, build plan, and technical
              lifecycle you can refine and export.
            </p>
          </div>
          <Button
            variant="primary"
            size="lg"
            onClick={() => void handleCreate()}
            loading={creating}
            className="self-start sm:self-auto"
          >
            {!creating ? <Plus className="h-4 w-4" /> : null}
            New PRD
          </Button>
        </div>

        {loading ? (
          <div aria-busy="true" aria-label="Loading PRD projects">
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="wb-skeleton h-10 w-full max-w-[340px] rounded-[10px]" />
              <div className="wb-skeleton h-4 w-24 rounded-full" />
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="rounded-[14px] border border-line bg-white p-4 shadow-card">
                  <div className="wb-skeleton h-[96px] w-full rounded-[10px]" />
                  <div className="mt-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="wb-skeleton h-4 w-3/5 rounded-full" />
                      <div className="wb-skeleton h-5 w-16 rounded-full" />
                    </div>
                    <div className="wb-skeleton h-3 w-2/3 rounded-full" />
                    <div className="flex items-center justify-between pt-1">
                      <div className="wb-skeleton h-3 w-24 rounded-full" />
                      <div className="wb-skeleton h-7 w-7 rounded-lg" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="mt-8 rounded-2xl border border-line bg-white px-6 py-14 text-center shadow-card">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-[16px] font-bold text-ink">Something went wrong</h2>
            <p className="mt-1.5 text-[13px] text-ink-muted">We couldn&apos;t load your PRD projects.</p>
            <Button variant="secondary" className="mt-5" onClick={() => void load()}>
              <RefreshCw className="h-4 w-4" />
              Retry
            </Button>
          </div>
        ) : projects.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-line-strong bg-white px-6 py-14 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <FileText className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-[17px] font-bold tracking-[-0.01em] text-ink">No PRDs yet</h2>
            <p className="mx-auto mt-1.5 max-w-[440px] text-[13px] leading-relaxed text-ink-muted">
              Describe an app idea in chat and get an MVP PRD, technical architecture, diagrams, a
              step-by-step build plan, and a full technical lifecycle.
            </p>
            <div className="mx-auto mt-5 flex max-w-[560px] flex-wrap justify-center gap-1.5">
              {PILLARS.map((pillar) => (
                <span
                  key={pillar}
                  className="rounded-full border border-line bg-muted px-2.5 py-1 text-[11.5px] font-semibold text-ink-muted"
                >
                  {pillar}
                </span>
              ))}
            </div>
            <Button variant="primary" size="lg" className="mt-6" onClick={() => void handleCreate()} loading={creating}>
              {!creating ? <Sparkles className="h-4 w-4" /> : null}
              New PRD
            </Button>
          </div>
        ) : (
          <>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full max-w-[340px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search PRDs"
                  aria-label="Search PRDs"
                  className="h-10 w-full rounded-[10px] border border-line bg-white pl-9 pr-9 text-[13px] text-ink shadow-[0_1px_2px_rgba(16,24,40,.04)] outline-none transition-colors placeholder:text-ink-muted/70 focus:border-primary/60 focus:ring-2 focus:ring-primary/15 [&::-webkit-search-cancel-button]:hidden"
                />
                {hasQuery ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <p className="text-[12px] font-medium text-ink-muted">
                {hasQuery
                  ? `${filtered.length} of ${projects.length} ${projects.length === 1 ? "project" : "projects"}`
                  : `${projects.length} ${projects.length === 1 ? "project" : "projects"}`}
              </p>
            </div>

            {filtered.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-line-strong bg-white/70 px-6 py-12 text-center">
                <p className="text-[14px] font-semibold text-ink">No PRDs match &ldquo;{query.trim()}&rdquo;</p>
                <p className="mt-1 text-[12.5px] text-ink-muted">Try a different name, or clear the search.</p>
                <Button variant="secondary" size="sm" className="mt-4" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              </div>
            ) : (
              <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((project) => (
                  <li key={project.id} className="min-w-0">
                    <article className="group relative flex h-full flex-col rounded-[14px] border border-line bg-white p-4 shadow-card transition-[border-color,box-shadow,transform] duration-150 hover:z-20 hover:-translate-y-0.5 hover:border-[#c9d7fb] hover:shadow-[0_10px_26px_-14px_rgba(16,24,40,.28)] focus-within:z-20">
                      <Link
                        href={`/prd/${project.id}`}
                        className="block rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                        aria-label={`Open ${project.title}`}
                      >
                        <PrdPreview />
                      </Link>

                      <div className="mt-3.5 flex items-start justify-between gap-2">
                        <h2 className="min-w-0 flex-1">
                          <Link
                            href={`/prd/${project.id}`}
                            className="line-clamp-2 rounded text-[14.5px] font-bold leading-snug tracking-[-0.01em] text-ink outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40"
                          >
                            {project.title}
                          </Link>
                        </h2>
                        <div className="flex shrink-0 items-center gap-1">
                          {project.hasDocument && project.revision > 0 ? (
                            <>
                              <Badge variant="primary">Revision {project.revision}</Badge>
                              <Badge variant="success" icon={<Check />}>
                                Applied
                              </Badge>
                            </>
                          ) : (
                            <Badge variant="neutral">Not generated</Badge>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 min-h-[18px]">
                        <StatsLine project={project} />
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                        <span className="text-[11.5px] text-ink-muted">
                          Updated {formatRelativeTime(project.updatedAt)}
                        </span>
                        <Menu
                          align="end"
                          menuClassName="min-w-[168px]"
                          trigger={(props) => (
                            <button
                              type="button"
                              {...props}
                              aria-label={`Actions for ${project.title}`}
                              className="-mr-1 flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
                            >
                              <Ellipsis className="h-4 w-4" />
                            </button>
                          )}
                        >
                          {(close) => (
                            <>
                              <MenuItem
                                icon={<FileText />}
                                onClick={() => router.push(`/prd/${project.id}`)}
                                close={close}
                              >
                                Open
                              </MenuItem>
                              <MenuItem
                                icon={<PencilLine />}
                                onClick={() => openRename(project)}
                                close={close}
                              >
                                Rename
                              </MenuItem>
                              <MenuSeparator />
                              <MenuItem
                                icon={<Archive />}
                                onClick={() => setArchiveTarget(project)}
                                close={close}
                                danger
                              >
                                Archive
                              </MenuItem>
                            </>
                          )}
                        </Menu>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>

      <Modal
        open={renameTarget !== null}
        onClose={() => {
          if (!renameBusy) setRenameTarget(null);
        }}
        title="Rename PRD"
        description="Use a short, recognizable name for this planning document."
        dismissible={!renameBusy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenameTarget(null)} disabled={renameBusy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void submitRename()} loading={renameBusy}>
              Save name
            </Button>
          </>
        }
      >
        <form onSubmit={(event) => void submitRename(event)}>
          <label htmlFor="prd-rename" className="mb-1.5 block text-[12.5px] font-semibold text-ink">
            PRD name
          </label>
          <input
            id="prd-rename"
            data-autofocus
            value={renameValue}
            onChange={(event) => {
              setRenameValue(event.target.value);
              if (renameError) setRenameError(null);
            }}
            maxLength={120}
            aria-invalid={renameError ? true : undefined}
            aria-describedby={renameError ? "prd-rename-error" : undefined}
            className={cn(
              "h-10 w-full rounded-[10px] border bg-white px-3 text-[13.5px] text-ink outline-none transition-colors focus:ring-2",
              renameError
                ? "border-danger/60 focus:border-danger focus:ring-danger/15"
                : "border-line focus:border-primary/60 focus:ring-primary/15",
            )}
          />
          {renameError ? (
            <p id="prd-rename-error" role="alert" className="mt-1.5 text-[12px] font-medium text-danger">
              {renameError}
            </p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={archiveTarget !== null}
        onClose={() => {
          if (!archiveBusy) setArchiveTarget(null);
        }}
        onConfirm={() => void confirmArchive()}
        title="Archive this PRD?"
        description="This PRD project and its chat will be archived and hidden from your library."
        confirmLabel="Archive PRD"
        danger
        loading={archiveBusy}
      >
        {archiveTarget ? (
          <p className="truncate rounded-lg border border-line bg-muted px-3 py-2 text-[12.5px] font-semibold text-ink">
            {archiveTarget.title}
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
