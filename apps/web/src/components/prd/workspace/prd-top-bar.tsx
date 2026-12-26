"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Download,
  Ellipsis,
  LayoutGrid,
  Loader2,
  LogOut,
  Pencil,
  Printer,
  Sparkles,
} from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { usePrdWorkspaceStore } from "@/lib/store/prd-workspace-store";
import { cn } from "@/lib/utils";

export function PrdTopBar({
  onOpenAssistant,
  onExportMarkdown,
  onPrint,
  onSignOut,
}: {
  onOpenAssistant: () => void;
  onExportMarkdown: () => void;
  onPrint: () => void;
  onSignOut: () => void;
}) {
  const router = useRouter();
  const project = usePrdWorkspaceStore((state) => state.project);
  const documentDto = usePrdWorkspaceStore((state) => state.document);
  const streaming = usePrdWorkspaceStore((state) => state.streaming);
  const generationStage = usePrdWorkspaceStore((state) => state.generationStage);
  const renameProject = usePrdWorkspaceStore((state) => state.renameProject);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);
  const savingRef = useRef(false);
  const errorRef = useRef<string | null>(null);
  errorRef.current = titleError;

  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  useEffect(() => {
    setEditing(false);
    setTitleError(null);
    setSaving(false);
    savingRef.current = false;
  }, [project?.id]);

  const startEdit = () => {
    if (!project || savingRef.current) return;
    cancelledRef.current = false;
    setDraft(project.title);
    setTitleError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    cancelledRef.current = true;
    setEditing(false);
    setTitleError(null);
  };

  const commitEdit = async () => {
    if (cancelledRef.current || savingRef.current || !project) return;
    const trimmed = draft.trim();
    if (!trimmed) {
      setTitleError("Enter a name for this PRD.");
      return;
    }
    if (trimmed.length > 80) {
      setTitleError("Keep the name under 80 characters.");
      return;
    }
    if (trimmed === project.title) {
      setEditing(false);
      setTitleError(null);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setTitleError(null);
    const ok = await renameProject(trimmed);
    savingRef.current = false;
    setSaving(false);
    if (ok) {
      setEditing(false);
      setTitleError(null);
    } else {
      setTitleError("Couldn't save the title. Try again.");
    }
  };

  const title = project?.title ?? "Untitled PRD";

  return (
    <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-white/95 px-3 backdrop-blur-md print:hidden sm:gap-3 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <Link
          href="/prd"
          aria-label="Back to PRD Docs"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <LogoMark size={26} />
        </Link>
        <span className="hidden shrink-0 items-center gap-1.5 text-[12px] font-semibold text-ink-muted md:flex">
          <Link href="/prd" className="rounded transition-colors hover:text-ink">
            PRD Docs
          </Link>
          <span aria-hidden="true" className="text-line-strong">
            /
          </span>
        </span>

        {editing ? (
          <div className="relative min-w-0 flex-1">
            <input
              ref={inputRef}
              value={draft}
              readOnly={saving}
              onChange={(event) => {
                setDraft(event.target.value);
                if (errorRef.current) setTitleError(null);
              }}
              onBlur={() => void commitEdit()}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancelEdit();
                  event.currentTarget.blur();
                }
              }}
              aria-label="PRD title"
              aria-invalid={titleError ? true : undefined}
              className={cn(
                "h-8 w-full max-w-[340px] rounded-lg border bg-white px-2 text-[13.5px] font-bold tracking-[-0.01em] text-ink outline-none ring-2",
                titleError
                  ? "border-danger/60 ring-danger/15"
                  : "border-primary/50 ring-primary/15",
              )}
            />
            {saving ? (
              <Loader2
                className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-ink-muted"
                aria-hidden="true"
              />
            ) : null}
            {titleError ? (
              <p
                role="alert"
                className="anim-pop absolute left-0 top-[calc(100%+6px)] z-50 whitespace-nowrap rounded-lg border border-[#f5c2c4] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-danger shadow-pop"
              >
                {titleError}
              </p>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            title="Rename PRD"
            aria-label={`Rename PRD: ${title}`}
            className="group inline-flex min-w-0 max-w-[46vw] items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40 sm:max-w-[320px]"
          >
            <span className="truncate text-[13.5px] font-bold tracking-[-0.01em] text-ink">
              {title}
            </span>
            <Pencil
              className="h-3 w-3 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
              aria-hidden="true"
            />
          </button>
        )}

        <div className="hidden shrink-0 sm:block">
          {documentDto ? (
            <Badge variant="primary">Revision {documentDto.revision}</Badge>
          ) : (
            <Badge variant="neutral">Not generated</Badge>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={onOpenAssistant}
          aria-label={streaming ? "Assistant — generating" : "Assistant"}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[12px] font-semibold text-ink transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40 lg:hidden"
        >
          {streaming ? (
            <span
              className="wb-dot h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
              aria-hidden="true"
            />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">
            {streaming ? "Generating…" : "Assistant"}
          </span>
        </button>

        <Menu
          align="end"
          trigger={(props) => (
            <Button
              variant="secondary"
              size="sm"
              disabled={!documentDto}
              title={documentDto ? "Export document" : "Generate a PRD first"}
              aria-label="Export"
              {...props}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </Button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<Download />}
                close={close}
                onClick={onExportMarkdown}
              >
                Download Markdown (.md)
              </MenuItem>
              <MenuItem icon={<Printer />} close={close} onClick={onPrint}>
                Print / Save PDF
              </MenuItem>
            </>
          )}
        </Menu>

        <Menu
          align="end"
          trigger={(props) => (
            <button
              type="button"
              {...props}
              aria-label="More options"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Ellipsis className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<LayoutGrid />}
                close={close}
                onClick={() => router.push("/dashboard")}
              >
                Back to Workflows
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<LogOut />} close={close} onClick={onSignOut}>
                Sign out
              </MenuItem>
            </>
          )}
        </Menu>
      </div>
    </header>
  );
}
