"use client";

import { useEffect, useId, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Database,
  Eye,
  GitBranch,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Workflow,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { cn } from "@/lib/utils";

let mermaidInitPromise: Promise<typeof import("mermaid").default> | null = null;

function loadMermaid() {
  if (!mermaidInitPromise) {
    mermaidInitPromise = import("mermaid").then((mod) => {
      const mermaid = mod.default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        themeVariables: {
          fontFamily: "var(--font-jakarta), ui-sans-serif, system-ui, -apple-system, sans-serif",
          fontSize: "13px",
          primaryColor: "#eef3ff",
          primaryBorderColor: "#4f7bf7",
          primaryTextColor: "#101828",
          secondaryColor: "#ffffff",
          secondaryBorderColor: "#cbd2df",
          tertiaryColor: "#f3f6fc",
          lineColor: "#5b78c7",
          textColor: "#101828",
          actorBkg: "#eef3ff",
          actorBorder: "#3b6ff5",
          actorTextColor: "#101828",
          actorLineColor: "#98b0e8",
          signalColor: "#3b6ff5",
          signalTextColor: "#101828",
          labelBoxBkgColor: "#eef3ff",
          labelBoxBorderColor: "#c9d8ff",
          loopTextColor: "#1b3f9e",
          noteBkgColor: "#fff8e6",
          noteBorderColor: "#f3d9a4",
          noteTextColor: "#8a5208",
          attributeBackgroundColorOdd: "#ffffff",
          attributeBackgroundColorEven: "#f8fafc",
        },
        flowchart: { curve: "basis", padding: 18, nodeSpacing: 46, rankSpacing: 52 },
        sequence: { useMaxWidth: true, actorMargin: 48, messageMargin: 36, mirrorActors: true },
        er: { useMaxWidth: true, layoutDirection: "TB" },
      });
      return mermaid;
    });
  }
  return mermaidInitPromise;
}

function detectDiagramMeta(chart: string): {
  label: string;
  subtitle: string;
  badgeClass: string;
  isFlow: boolean;
  icon: typeof Workflow;
} {
  const firstLine = chart.trim().split(/\r?\n/)[0]?.toLowerCase() ?? "";
  if (firstLine.startsWith("sequencediagram")) {
    return {
      label: "Sequence diagram",
      subtitle: "Service & actor timeline",
      badgeClass: "border-[#c9d8ff] bg-primary-soft text-primary",
      isFlow: true,
      icon: GitBranch,
    };
  }
  if (firstLine.startsWith("erdiagram")) {
    return {
      label: "ERD schema",
      subtitle: "Entities & relationships",
      badgeClass: "border-[#ddd0fb] bg-[#f1ebff] text-[#6d3fd1]",
      isFlow: false,
      icon: Database,
    };
  }
  return {
    label: "Flow diagram",
    subtitle: "End-to-end roadmap flow",
    badgeClass: "border-[#b7e6d0] bg-success-soft text-[#0f7a50]",
    isFlow: true,
    icon: Workflow,
  };
}

export function PrdMermaidBlock({ chart }: { chart: string }) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const reducedMotion = usePrefersReducedMotion();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const [animate, setAnimate] = useState(!reducedMotion);
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);

  const meta = detectDiagramMeta(chart);
  const Icon = meta.icon;

  useEffect(() => {
    setAnimate(!reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    setSvg(null);
    loadMermaid()
      .then(async (mermaid) => {
        if (cancelled) return;
        const renderId = `prd-mmd-${rawId}-${Math.random().toString(36).slice(2, 7)}`;
        const { svg: rendered } = await mermaid.render(renderId, chart);
        if (!cancelled) setSvg(rendered);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [chart, rawId]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(chart);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  };

  const adjustZoom = (delta: number) => {
    setZoom((current) => Math.max(0.6, Math.min(1.8, Math.round((current + delta) * 10) / 10)));
  };

  return (
    <>
      <figure className="prd-avoid-break anim-fade-up my-4 overflow-hidden rounded-2xl border border-line bg-white shadow-[0_2px_10px_rgba(16,24,40,.04)] transition-shadow hover:shadow-[0_6px_22px_-8px_rgba(16,24,40,.1)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-muted/75 px-3.5 py-2.5 print:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.05em]",
                meta.badgeClass,
              )}
            >
              <Icon className="h-3 w-3" aria-hidden="true" />
              {meta.label}
            </span>
            <span className="hidden truncate text-[11.5px] font-medium text-ink-muted sm:inline">
              {meta.subtitle}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {!error && !showSource && meta.isFlow ? (
              <button
                type="button"
                onClick={() => setAnimate((value) => !value)}
                title={animate ? "Pause flow animation" : "Play flow animation"}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors",
                  animate
                    ? "border-[#c9d8ff] bg-primary-soft text-primary"
                    : "border-transparent text-ink-muted hover:border-line hover:bg-white hover:text-ink",
                )}
              >
                {animate ? (
                  <Pause className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{animate ? "Live" : "Play"}</span>
              </button>
            ) : null}

            {!error && !showSource ? (
              <div className="hidden items-center rounded-lg border border-line bg-white px-0.5 sm:inline-flex">
                <button
                  type="button"
                  onClick={() => adjustZoom(-0.2)}
                  aria-label="Zoom out diagram"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-muted hover:text-ink"
                >
                  <Minus className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="w-10 text-center font-mono text-[10.5px] font-semibold tabular-nums text-ink-muted">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => adjustZoom(0.2)}
                  aria-label="Zoom in diagram"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-muted hover:text-ink"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
                {zoom !== 1 ? (
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    aria-label="Reset zoom"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-muted hover:text-ink"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : null}

            {!error ? (
              <button
                type="button"
                onClick={() => setShowSource((value) => !value)}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-transparent px-2 text-[11px] font-semibold text-ink-muted transition-colors hover:border-line hover:bg-white hover:text-ink"
              >
                {showSource ? (
                  <>
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Diagram</span>
                  </>
                ) : (
                  <>
                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Source</span>
                  </>
                )}
              </button>
            ) : null}

            {!error && !showSource && svg ? (
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                aria-label="Expand diagram"
                title="Expand diagram"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-ink-muted transition-colors hover:border-line hover:bg-white hover:text-ink"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-transparent px-2 text-[11px] font-semibold text-ink-muted transition-colors hover:border-line hover:bg-white hover:text-ink"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  <span className="hidden sm:inline">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {showSource || error ? (
          <pre className="scroll-thin overflow-x-auto bg-[#0f172a] p-4 font-mono text-[12px] leading-relaxed text-slate-100 print:bg-[#f6f8fc] print:text-[#1f2937]">
            <code>{chart}</code>
          </pre>
        ) : svg ? (
          <div className="scroll-thin relative overflow-x-auto bg-[radial-gradient(#d8e0ef_1px,transparent_1px),linear-gradient(180deg,#fafcff_0%,#f4f7fc_100%)] bg-[length:20px_20px,100%_100%] p-5 print:bg-white print:p-2">
            <div
              data-animated={animate && meta.isFlow ? "true" : "false"}
              className="prd-mermaid-svg mx-auto flex origin-top justify-center transition-transform duration-200"
              style={{ transform: zoom === 1 ? undefined : `scale(${zoom})`, width: zoom > 1 ? `${Math.round(zoom * 100)}%` : "100%" }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
        ) : (
          <div className="p-5">
            <div className="wb-skeleton h-48 w-full rounded-xl" aria-label="Rendering diagram" />
          </div>
        )}
      </figure>

      <Modal
        open={fullscreen}
        onClose={() => setFullscreen(false)}
        title={meta.label}
        size="lg"
      >
        <div className="scroll-thin max-h-[75vh] overflow-auto rounded-xl border border-line bg-[radial-gradient(#d8e0ef_1px,transparent_1px),linear-gradient(180deg,#fafcff_0%,#f4f7fc_100%)] bg-[length:20px_20px,100%_100%] p-6">
          {svg ? (
            <div
              data-animated={animate && meta.isFlow ? "true" : "false"}
              className="prd-mermaid-svg mx-auto flex justify-center"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : null}
        </div>
      </Modal>
    </>
  );
}
