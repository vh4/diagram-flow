"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { AlertTriangle, ArrowLeft, FileQuestion, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { PrdSectionKey } from "@wb/prd-core";
import { PrdDocumentReader } from "@/components/prd/document/prd-document-reader";
import { PrdToc } from "@/components/prd/document/prd-toc";
import { PrdChatPanel } from "@/components/prd/workspace/prd-chat-panel";
import { PrdTopBar } from "@/components/prd/workspace/prd-top-bar";
import { Button } from "@/components/ui/button";
import { downloadPrdMarkdown } from "@/lib/prd/export";
import { usePrdWorkspaceStore } from "@/lib/store/prd-workspace-store";
import { cn } from "@/lib/utils";

function PrdWorkspaceSkeleton() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas" aria-busy="true" aria-label="Loading PRD workspace">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-white px-4">
        <div className="wb-skeleton h-8 w-8 rounded-lg" />
        <div className="wb-skeleton h-4 w-40 rounded-md" />
        <div className="ml-auto flex items-center gap-2">
          <div className="wb-skeleton h-8 w-24 rounded-lg" />
          <div className="wb-skeleton h-8 w-8 rounded-lg" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[340px] shrink-0 flex-col gap-3 border-r border-line bg-white p-4 lg:flex xl:w-[360px]">
          <div className="wb-skeleton h-9 w-36 rounded-lg" />
          <div className="wb-skeleton ml-auto h-16 w-[78%] rounded-2xl" />
          <div className="wb-skeleton h-24 w-[86%] rounded-2xl" />
          <div className="wb-skeleton ml-auto h-14 w-[70%] rounded-2xl" />
          <div className="mt-auto space-y-2">
            <div className="wb-skeleton h-20 w-full rounded-xl" />
            <div className="wb-skeleton h-9 w-full rounded-xl" />
          </div>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-line bg-white px-4">
            <div className="wb-skeleton h-4 w-24 rounded-md" />
            <div className="flex gap-2">
              <div className="wb-skeleton h-6 w-20 rounded-lg" />
              <div className="wb-skeleton h-6 w-24 rounded-lg" />
            </div>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-hidden px-4 py-6 sm:px-8">
            <div className="mx-auto w-full max-w-[860px] space-y-5 rounded-2xl border border-line bg-white p-5 sm:p-8">
              <div className="wb-skeleton h-6 w-52 rounded-full" />
              <div className="wb-skeleton h-9 w-[72%] rounded-lg" />
              <div className="wb-skeleton h-4 w-[58%] rounded-md" />
              <div className="wb-skeleton h-20 w-full rounded-xl" />
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="space-y-2.5 border-t border-line pt-5">
                  <div className="wb-skeleton h-5 w-44 rounded-md" />
                  <div className="wb-skeleton h-3.5 w-full rounded-md" />
                  <div className="wb-skeleton h-3.5 w-[88%] rounded-md" />
                  <div className="wb-skeleton h-3.5 w-[64%] rounded-md" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="scroll-thin hidden w-[208px] shrink-0 space-y-2.5 border-l border-line bg-white p-4 xl:block">
          <div className="wb-skeleton h-3.5 w-20 rounded-md" />
          {Array.from({ length: 11 }).map((_, index) => (
            <div key={index} className="wb-skeleton h-5 w-full rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}

function PrdStateCard({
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
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="anim-fade-up w-full max-w-[440px] rounded-2xl border border-line bg-white p-6 text-center shadow-card sm:p-8">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-ink-muted">
          {icon}
        </div>
        <h1 className="mt-4 text-[19px] font-bold tracking-[-0.02em] text-ink">{title}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">{description}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div>
      </div>
    </div>
  );
}

export function PrdWorkspace({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { signOut } = useClerk();
  const status = usePrdWorkspaceStore((state) => state.status);
  const loadError = usePrdWorkspaceStore((state) => state.loadError);
  const project = usePrdWorkspaceStore((state) => state.project);
  const documentDto = usePrdWorkspaceStore((state) => state.document);
  const streaming = usePrdWorkspaceStore((state) => state.streaming);
  const mobileChatOpen = usePrdWorkspaceStore((state) => state.mobileChatOpen);
  const load = usePrdWorkspaceStore((state) => state.load);
  const reset = usePrdWorkspaceStore((state) => state.reset);
  const setMobileChatOpen = usePrdWorkspaceStore((state) => state.setMobileChatOpen);
  const requestScroll = usePrdWorkspaceStore((state) => state.requestScroll);

  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [focusSeq, setFocusSeq] = useState(0);

  const drawerRef = useRef<HTMLDivElement>(null);
  const autoOpenedRef = useRef(false);
  const prevRevisionRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    autoOpenedRef.current = false;
    prevRevisionRef.current = undefined;
    setActiveSection(null);
    setFocusSeq(0);
  }, [projectId]);

  useEffect(() => {
    void load(projectId);
    return () => reset();
  }, [load, reset, projectId]);

  useEffect(() => {
    if (status === "unauthorized") router.replace("/login");
  }, [status, router]);

  useEffect(() => {
    if (!project?.title) return;
    document.title = `${project.title} — PRD Docs`;
    return () => {
      document.title = "PRD & Technical Docs";
    };
  }, [project?.title]);

  useEffect(() => {
    if (
      status === "ready" &&
      !documentDto &&
      typeof window !== "undefined" &&
      window.innerWidth < 1024 &&
      !autoOpenedRef.current
    ) {
      autoOpenedRef.current = true;
      setMobileChatOpen(true);
    }
  }, [status, documentDto, setMobileChatOpen]);

  const revision = documentDto?.revision ?? 0;
  useEffect(() => {
    const previous = prevRevisionRef.current;
    if (
      previous === 0 &&
      revision >= 1 &&
      typeof window !== "undefined" &&
      window.innerWidth < 1024
    ) {
      setMobileChatOpen(false);
      requestScroll("cover");
    }
    prevRevisionRef.current = revision;
  }, [revision, setMobileChatOpen, requestScroll]);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileChatOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [setMobileChatOpen]);

  useEffect(() => {
    if (!mobileChatOpen) return;
    const panel = drawerRef.current;
    if (!panel) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      const target =
        panel.querySelector<HTMLElement>("textarea:not([disabled]), [data-autofocus]") ??
        panel.querySelector<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ??
        panel;
      target.focus({ preventScroll: true });
    }, 30);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMobileChatOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = originalOverflow;
      previousFocus?.focus({ preventScroll: true });
    };
  }, [mobileChatOpen, setMobileChatOpen]);

  const handleOpenAssistant = useCallback(() => {
    setFocusSeq((value) => value + 1);
    setMobileChatOpen(true);
  }, [setMobileChatOpen]);

  const handleFocusComposer = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileChatOpen(true);
    }
    setFocusSeq((value) => value + 1);
  }, [setMobileChatOpen]);

  const handleExportMarkdown = useCallback(() => {
    if (!documentDto) return;
    try {
      const filename = downloadPrdMarkdown(documentDto.document);
      toast.success("Markdown downloaded", { description: filename });
    } catch {
      toast.error("Couldn't build the Markdown export.");
    }
  }, [documentDto]);

  const handlePrint = useCallback(() => {
    window.open(`/prd/${projectId}/print?autoprint=1`, "_blank", "noopener,noreferrer");
  }, [projectId]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut({ redirectUrl: "/login" });
    } finally {
      router.replace("/login");
    }
  }, [router, signOut]);

  if (status === "not_found") {
    return (
      <PrdStateCard
        icon={<FileQuestion className="h-5 w-5" aria-hidden="true" />}
        title="PRD project not found"
        description="This PRD project doesn't exist, was archived, or isn't available to your account."
      >
        <Link
          href="/prd"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to PRD Docs
        </Link>
      </PrdStateCard>
    );
  }

  if (status === "error") {
    return (
      <PrdStateCard
        icon={<AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />}
        title="We couldn't load this PRD"
        description={loadError ?? "Check your connection and try again."}
      >
        <Button variant="primary" onClick={() => void load(projectId)}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Retry
        </Button>
        <Link
          href="/prd"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          Back to PRD Docs
        </Link>
      </PrdStateCard>
    );
  }

  if (status !== "ready" || !project) {
    return <PrdWorkspaceSkeleton />;
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      <PrdTopBar
        onOpenAssistant={handleOpenAssistant}
        onExportMarkdown={handleExportMarkdown}
        onPrint={handlePrint}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Assistant"
          className="hidden min-h-0 w-[340px] shrink-0 border-r border-line bg-white lg:flex xl:w-[360px]"
        >
          <PrdChatPanel focusSeq={focusSeq} />
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <PrdDocumentReader
            streaming={streaming}
            activeSection={activeSection}
            onActiveSectionChange={setActiveSection}
            onExportMarkdown={handleExportMarkdown}
            onPrint={handlePrint}
            onFocusComposer={handleFocusComposer}
          />
        </main>

        <aside
          aria-label="Contents"
          className="scroll-thin hidden w-[208px] shrink-0 overflow-y-auto border-l border-line bg-white xl:block"
        >
          <PrdToc
            markdown={documentDto?.document.markdownContent}
            activeKey={activeSection}
            onNavigate={(key) => requestScroll(key as PrdSectionKey)}
          />
        </aside>
      </div>

      {mobileChatOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="PRD assistant"
        >
          <button
            type="button"
            aria-label="Close assistant"
            tabIndex={-1}
            onClick={() => setMobileChatOpen(false)}
            className="absolute inset-0 h-full w-full cursor-default bg-[#101828]/45"
          />
          <div
            ref={drawerRef}
            tabIndex={-1}
            className={cn(
              "anim-drawer-in absolute inset-y-0 right-0 flex flex-col bg-white shadow-pop outline-none",
              documentDto ? "w-[min(100vw,420px)]" : "w-full",
            )}
          >
            <PrdChatPanel
              onClose={() => setMobileChatOpen(false)}
              focusSeq={focusSeq}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
