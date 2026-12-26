"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, List, Loader2, Printer } from "lucide-react";
import {
  PRD_SECTION_KEYS,
  PRD_SECTION_LABELS,
  extractPrdMarkdownHeadings,
  type PrdSectionKey,
} from "@wb/prd-core";
import { Modal } from "@/components/ui/modal";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { usePrdWorkspaceStore } from "@/lib/store/prd-workspace-store";
import { cn } from "@/lib/utils";
import { ArchitectureSection } from "./prd-architecture-section";
import { BuildPlanSection } from "./prd-build-plan-section";
import { PrdCover } from "./prd-cover";
import { FlowSection, SequenceSection } from "./prd-diagram-sections";
import { PrdEmptyDocument } from "./prd-empty-document";
import { LifecycleSection } from "./prd-lifecycle-section";
import { PrdMarkdownDocument } from "./prd-markdown-document";
import {
  FunctionalRequirementsSection,
  NonFunctionalRequirementsSection,
  OverviewSection,
  PersonasSection,
  ScopeSection,
  SuccessMetricsSection,
  UserStoriesSection,
} from "./prd-product-sections";
import { RisksSection } from "./prd-risks-section";
import { PrdToc } from "./prd-toc";

export function PrdDocumentReader({
  streaming,
  activeSection,
  onActiveSectionChange,
  onExportMarkdown,
  onPrint,
  onFocusComposer,
}: {
  streaming: boolean;
  activeSection: string | null;
  onActiveSectionChange: (key: string | null) => void;
  onExportMarkdown: () => void;
  onPrint: () => void;
  onFocusComposer: () => void;
}) {
  const documentDto = usePrdWorkspaceStore((state) => state.document);
  const scrollRequest = usePrdWorkspaceStore((state) => state.scrollRequest);
  const requestScroll = usePrdWorkspaceStore((state) => state.requestScroll);
  const reducedMotion = usePrefersReducedMotion();

  const scrollRef = useRef<HTMLDivElement>(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  const lastScrollSeq = useRef(0);

  const document = documentDto?.document ?? null;
  const revision = documentDto?.revision ?? 0;

  const scrollToTarget = useCallback(
    (target: PrdSectionKey | "cover", smooth: boolean) => {
      const container = scrollRef.current;
      if (!container) return;
      if (target === "cover") {
        container.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
        return;
      }
      const element =
        container.querySelector<HTMLElement>(`#${CSS.escape(target)}`) ??
        container.querySelector<HTMLElement>(`#section-${target}`);
      if (!element) return;
      const top =
        element.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        12;
      container.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
    },
    [],
  );

  useEffect(() => {
    if (!scrollRequest || scrollRequest.seq === lastScrollSeq.current) return;
    lastScrollSeq.current = scrollRequest.seq;
    if (!document) return;
    scrollToTarget(scrollRequest.target, !reducedMotion);
  }, [scrollRequest, document, reducedMotion, scrollToTarget]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !document) {
      if (!document) onActiveSectionChange(null);
      return;
    }

    const markdownHeadings = document.markdownContent
      ? extractPrdMarkdownHeadings(document.markdownContent)
      : null;

    let frame = 0;
    const updateFromScroll = () => {
      frame = 0;
      const { scrollHeight, scrollTop, clientHeight } = container;
      if (markdownHeadings && markdownHeadings.length > 0) {
        if (scrollHeight - (scrollTop + clientHeight) <= 4) {
          onActiveSectionChange(markdownHeadings[markdownHeadings.length - 1]?.id ?? null);
          return;
        }
        const containerTop = container.getBoundingClientRect().top;
        let current: string | null = null;
        for (const heading of markdownHeadings) {
          const element = container.querySelector<HTMLElement>(`#${CSS.escape(heading.id)}`);
          if (!element) continue;
          const offset = element.getBoundingClientRect().top - containerTop;
          if (offset <= 120) current = heading.id;
          else break;
        }
        onActiveSectionChange(current);
        return;
      }
      if (scrollHeight - (scrollTop + clientHeight) <= 4) {
        onActiveSectionChange("risks");
        return;
      }
      const containerTop = container.getBoundingClientRect().top;
      let current: PrdSectionKey | null = null;
      for (const key of PRD_SECTION_KEYS) {
        const element = container.querySelector<HTMLElement>(`#section-${key}`);
        if (!element) continue;
        const offset = element.getBoundingClientRect().top - containerTop;
        if (offset <= 120) current = key;
        else break;
      }
      onActiveSectionChange(current);
    };

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateFromScroll);
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    updateFromScroll();
    return () => {
      container.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [document, revision, onActiveSectionChange]);

  useEffect(() => {
    if (!document) setContentsOpen(false);
  }, [document]);

  const markdownHeadingMap = document?.markdownContent
    ? new Map(extractPrdMarkdownHeadings(document.markdownContent).map((h) => [h.id, h.text]))
    : null;
  const currentLabel = activeSection
    ? (markdownHeadingMap?.get(activeSection) ??
        PRD_SECTION_LABELS[activeSection as PrdSectionKey] ??
        "Document")
    : "Document";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-white/95 px-4 backdrop-blur print:hidden sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          {document ? (
            <button
              type="button"
              onClick={() => setContentsOpen(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40 xl:hidden"
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              Contents
            </button>
          ) : null}
          <span
            className="truncate text-[12.5px] font-semibold text-ink"
            aria-live="polite"
          >
            {document ? currentLabel : "Empty document"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onExportMarkdown}
            disabled={!document}
            aria-label="Download Markdown"
            title={document ? "Download Markdown" : "Generate a PRD first"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-muted"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Markdown</span>
          </button>
          <button
            type="button"
            onClick={onPrint}
            disabled={!document}
            aria-label="Print / Save PDF"
            title={document ? "Print / Save PDF" : "Generate a PRD first"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-muted"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Print / Save PDF</span>
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {streaming && document ? (
          <div
            role="status"
            className="sticky top-0 z-10 flex items-center justify-center gap-2 border-b border-[#c9d8ff] bg-primary-soft/95 px-4 py-2 text-[12px] font-semibold text-[#1b3f9e] backdrop-blur print:hidden"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Drafting a revision in chat…
          </div>
        ) : null}

        {!document ? (
          <PrdEmptyDocument onFocusComposer={onFocusComposer} />
        ) : (
          <div className="mx-auto w-full max-w-[860px] px-3 pb-24 pt-5 sm:px-8 sm:pt-6">
            <div
              className={cn(
                "rounded-2xl border border-line bg-white p-5 shadow-card sm:p-8",
                streaming && "opacity-[0.98]",
              )}
            >
              <PrdCover
                document={document}
                revision={revision}
                updatedAt={documentDto?.updatedAt ?? ""}
                onExportMarkdown={onExportMarkdown}
                onPrint={onPrint}
              />

              {document.markdownContent ? (
                <PrdMarkdownDocument markdown={document.markdownContent} />
              ) : (
                <>
                  <OverviewSection document={document} />
                  <PersonasSection document={document} />
                  <ScopeSection document={document} />
                  <UserStoriesSection document={document} />
                  <FunctionalRequirementsSection document={document} />
                  <NonFunctionalRequirementsSection document={document} />
                  <SuccessMetricsSection document={document} />
                  <ArchitectureSection architecture={document.architecture} />
                  <SequenceSection diagrams={document.sequenceDiagrams} />
                  <FlowSection diagrams={document.flowDiagrams} />
                  <BuildPlanSection plan={document.implementationPlan} />
                  <LifecycleSection lifecycle={document.technicalLifecycle} />
                  <RisksSection risks={document.risks} />
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <Modal
        open={contentsOpen}
        onClose={() => setContentsOpen(false)}
        title="Contents"
        size="sm"
      >
        <div className="-mx-4 max-h-[65vh] overflow-y-auto scroll-thin sm:-mx-5">
          <PrdToc
            markdown={document?.markdownContent}
            activeKey={activeSection}
            onNavigate={(key) => {
              setContentsOpen(false);
              requestScroll(key as PrdSectionKey);
            }}
          />
        </div>
      </Modal>
    </div>
  );
}
