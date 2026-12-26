"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, FileQuestion, Printer, RotateCcw, Sparkles } from "lucide-react";
import { Button, IconSpinner } from "@/components/ui/button";
import { getPrdProject } from "@/lib/api/prd-client";
import { ApiError } from "@/lib/api/client";
import type { PrdProjectDetailResponse } from "@/lib/api/prd-types";
import { ArchitectureSection } from "@/components/prd/document/prd-architecture-section";
import { BuildPlanSection } from "@/components/prd/document/prd-build-plan-section";
import { FlowSection, SequenceSection } from "@/components/prd/document/prd-diagram-sections";
import { LifecycleSection } from "@/components/prd/document/prd-lifecycle-section";
import { PrdMarkdownDocument } from "@/components/prd/document/prd-markdown-document";
import {
  FunctionalRequirementsSection,
  NonFunctionalRequirementsSection,
  OverviewSection,
  PersonasSection,
  ScopeSection,
  SuccessMetricsSection,
  UserStoriesSection,
} from "@/components/prd/document/prd-product-sections";
import { RisksSection } from "@/components/prd/document/prd-risks-section";

function PrintState({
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
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10 print:bg-white">
      <div className="w-full max-w-[440px] rounded-2xl border border-line bg-white p-6 text-center shadow-card sm:p-8 print:hidden">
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

export function PrdPrintView({
  projectId,
  autoprint,
}: {
  projectId: string;
  autoprint: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "empty" | "not_found" | "error">(
    "loading",
  );
  const [data, setData] = useState<PrdProjectDetailResponse | null>(null);
  const [attempt, setAttempt] = useState(0);
  const printedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    getPrdProject(projectId)
      .then((response) => {
        if (cancelled) return;
        setData(response);
        setState(response.document ? "ready" : "empty");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) {
          if (error.status === 401) {
            router.replace("/login");
            return;
          }
          if (error.status === 404) {
            setState("not_found");
            return;
          }
        }
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, projectId, router]);

  const projectTitle = data?.project.title;
  const hasDocument = Boolean(data?.document);

  useEffect(() => {
    if (!projectTitle || !hasDocument) return;
    window.document.title = `${projectTitle} — PRD`;
    return () => {
      window.document.title = "PRD & Technical Docs";
    };
  }, [projectTitle, hasDocument]);

  useEffect(() => {
    if (!autoprint || state !== "ready") return;
    let cancelled = false;
    let timer: number | undefined;

    const run = async () => {
      try {
        await window.document.fonts?.ready;
      } catch {
        // Ignore font loading failures and print with fallback fonts.
      }
      if (cancelled) return;
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      if (cancelled) return;
      timer = window.setTimeout(() => {
        if (cancelled || printedRef.current) return;
        printedRef.current = true;
        window.print();
      }, 350);
    };
    void run();

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [autoprint, state]);

  if (state === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas print:bg-white">
        <span className="flex flex-col items-center gap-2.5 text-[12.5px] font-medium text-ink-muted">
          <IconSpinner className="h-6 w-6 text-primary" />
          Preparing print view…
        </span>
      </div>
    );
  }

  if (state === "not_found") {
    return (
      <PrintState
        icon={<FileQuestion className="h-5 w-5" aria-hidden="true" />}
        title="PRD project not found"
        description="This PRD project doesn't exist, was archived, or isn't available to your account."
      >
        <Link
          href="/prd"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to PRD Docs
        </Link>
      </PrintState>
    );
  }

  if (state === "error") {
    return (
      <PrintState
        icon={<AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />}
        title="We couldn't prepare this print view"
        description="Check your connection and try again."
      >
        <Button variant="primary" onClick={() => setAttempt((value) => value + 1)}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Retry
        </Button>
        <Link
          href={`/prd/${projectId}`}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          Back to document
        </Link>
      </PrintState>
    );
  }

  if (state === "empty" || !data?.document) {
    return (
      <PrintState
        icon={<FileQuestion className="h-5 w-5" aria-hidden="true" />}
        title="Nothing to print yet"
        description="Generate a PRD in the workspace, then come back here to print or save it as a PDF."
      >
        <Link
          href={`/prd/${projectId}`}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to document
        </Link>
        <Link
          href="/prd"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          All PRD Docs
        </Link>
      </PrintState>
    );
  }

  const prdDoc = data.document.document;
  const revision = data.document.revision;
  const generatedDate = new Date(data.document.updatedAt).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const diagramCount = prdDoc.sequenceDiagrams.length + prdDoc.flowDiagrams.length;
  const phaseCount = prdDoc.implementationPlan.phases.length;
  const taskCount = prdDoc.implementationPlan.phases.reduce(
    (total, phase) => total + phase.tasks.length,
    0,
  );
  const lifecycleCount = prdDoc.technicalLifecycle.phases.length;

  return (
    <div className="min-h-dvh bg-canvas print:bg-white">
      <div className="sticky top-0 z-40 flex h-12 items-center justify-between gap-3 border-b border-line bg-white/95 px-4 backdrop-blur print:hidden">
        <Link
          href={`/prd/${projectId}`}
          className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[12.5px] font-semibold text-ink-muted transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to document
        </Link>
        <Button variant="primary" size="sm" onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
          Print / Save PDF
        </Button>
      </div>

      <div className="prd-print-sheet mx-auto my-5 w-full max-w-[900px] rounded-2xl border border-line bg-white px-5 py-8 shadow-card sm:px-10 sm:py-10 print:my-0 print:max-w-none print:rounded-none print:border-0 print:px-0 print:py-0 print:shadow-none">
        <header className="prd-avoid-break pb-2">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[#f3d9a4] bg-warning-soft px-2.5 py-1 text-[11px] font-bold leading-none text-[#8a5208]">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            AI-generated planning draft
          </p>
          <h1 className="mt-3.5 text-[27px] font-bold leading-[1.15] tracking-[-0.03em] text-ink">
            {prdDoc.meta.title}
          </h1>
          <p className="mt-2 max-w-[68ch] text-[14.5px] font-medium leading-relaxed text-ink-muted">
            {prdDoc.meta.oneLiner}
          </p>
          <p className="mt-3 max-w-[80ch] text-[13px] leading-relaxed text-ink">
            {prdDoc.meta.summary}
          </p>
          <p className="mt-3.5 text-[11.5px] font-semibold text-ink-muted">
            Revision {revision} · Generated {generatedDate} · {diagramCount}{" "}
            {diagramCount === 1 ? "diagram" : "diagrams"} · {phaseCount} build{" "}
            {phaseCount === 1 ? "phase" : "phases"} · {taskCount}{" "}
            {taskCount === 1 ? "task" : "tasks"} · {lifecycleCount} lifecycle{" "}
            {lifecycleCount === 1 ? "stage" : "stages"}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            AI-generated draft. Review every section with your team before sharing.
          </p>
        </header>

        {prdDoc.markdownContent ? (
          <PrdMarkdownDocument markdown={prdDoc.markdownContent} />
        ) : (
          <>
            <OverviewSection document={prdDoc} />
            <PersonasSection document={prdDoc} />
            <ScopeSection document={prdDoc} />
            <UserStoriesSection document={prdDoc} />
            <FunctionalRequirementsSection document={prdDoc} />
            <NonFunctionalRequirementsSection document={prdDoc} />
            <SuccessMetricsSection document={prdDoc} />
            <ArchitectureSection architecture={prdDoc.architecture} expandAll />
            <SequenceSection diagrams={prdDoc.sequenceDiagrams} print />
            <FlowSection diagrams={prdDoc.flowDiagrams} print />
            <BuildPlanSection plan={prdDoc.implementationPlan} expandAll />
            <LifecycleSection lifecycle={prdDoc.technicalLifecycle} />
            <RisksSection risks={prdDoc.risks} />
          </>
        )}

        <footer className="prd-avoid-break mt-10 border-t border-line pt-4 text-center text-[11px] text-ink-muted">
          Generated with Workflow Builder — review before sharing.
        </footer>
      </div>
    </div>
  );
}
