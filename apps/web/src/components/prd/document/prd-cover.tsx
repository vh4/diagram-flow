"use client";

import { Download, FileText, Printer, Sparkles } from "lucide-react";
import type { PrdDocumentV1 } from "@wb/prd-core";
import { Button } from "@/components/ui/button";
import { formatRelativeTime } from "@/lib/utils";

export function PrdCover({
  document,
  revision,
  updatedAt,
  onExportMarkdown,
  onPrint,
}: {
  document: PrdDocumentV1;
  revision: number;
  updatedAt: string;
  onExportMarkdown: () => void;
  onPrint: () => void;
}) {
  const diagramCount = document.sequenceDiagrams.length + document.flowDiagrams.length;
  const buildPhaseCount = document.implementationPlan.phases.length;
  const lifecycleStageCount = document.technicalLifecycle.phases.length;
  const meta = document.meta;

  return (
    <header id="prd-cover" className="scroll-mt-[84px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f3d9a4] bg-warning-soft px-2.5 py-1 text-[11px] font-bold leading-none text-[#8a5208]">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          AI-generated planning draft
        </span>
        <div className="flex items-center gap-2 print:hidden">
          <Button variant="secondary" size="sm" onClick={onExportMarkdown}>
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Download Markdown</span>
            <span className="sm:hidden">Markdown</span>
          </Button>
          <Button variant="primary" size="sm" onClick={onPrint}>
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Print / Save PDF</span>
            <span className="sm:hidden">Print</span>
          </Button>
        </div>
      </div>

      <h1 className="mt-4 text-[26px] font-bold leading-[1.15] tracking-[-0.03em] text-ink sm:text-[32px]">
        {meta.title}
      </h1>
      <p className="mt-2.5 max-w-[62ch] text-[15px] font-medium leading-relaxed text-ink-muted">
        {meta.oneLiner}
      </p>
      <p className="mt-4 max-w-[72ch] rounded-xl border border-line bg-muted/60 px-4 py-3 text-[13px] leading-relaxed text-ink">
        {meta.summary}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11.5px] font-semibold text-ink-muted">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1">
          <FileText className="h-3 w-3" aria-hidden="true" />
          Revision {revision}
        </span>
        <span aria-hidden="true" className="text-ink-muted/40">
          ·
        </span>
        <span>Updated {formatRelativeTime(updatedAt)}</span>
        <span aria-hidden="true" className="text-ink-muted/40">
          ·
        </span>
        <span>
          {diagramCount} {diagramCount === 1 ? "diagram" : "diagrams"}
        </span>
        <span aria-hidden="true" className="text-ink-muted/40">
          ·
        </span>
        <span>
          {buildPhaseCount} build {buildPhaseCount === 1 ? "phase" : "phases"}
        </span>
        <span aria-hidden="true" className="text-ink-muted/40">
          ·
        </span>
        <span>
          {lifecycleStageCount} lifecycle {lifecycleStageCount === 1 ? "stage" : "stages"}
        </span>
      </div>
    </header>
  );
}
