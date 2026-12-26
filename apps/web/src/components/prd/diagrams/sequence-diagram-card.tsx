"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";
import type { SequenceDiagram } from "@wb/prd-core";
import { DiagramLightbox } from "./diagram-lightbox";
import { SequenceDiagramSvg } from "./sequence-diagram-svg";
import { SequenceStepsList } from "./sequence-steps-list";
import { cn } from "@/lib/utils";

type SequenceView = "diagram" | "steps";

function SequenceToggle({
  view,
  onChange,
  label,
}: {
  view: SequenceView;
  onChange: (view: SequenceView) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-line bg-muted p-0.5"
    >
      {(["diagram", "steps"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
          className={cn(
            "h-7 rounded-md px-2.5 text-[12px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary/40",
            view === value
              ? "bg-white text-ink shadow-[0_1px_2px_rgba(16,24,40,.08)]"
              : "text-ink-muted hover:text-ink",
          )}
        >
          {value === "diagram" ? "Diagram" : "Steps"}
        </button>
      ))}
    </div>
  );
}

function SequenceViewport({ diagram }: { diagram: SequenceDiagram }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setOverflowing(el.scrollWidth > el.clientWidth + 4);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [diagram]);

  return (
    <div>
      <div
        ref={viewportRef}
        tabIndex={0}
        role="group"
        aria-label={`${diagram.title} diagram viewport, scroll horizontally to see all participants`}
        className="overflow-x-auto scroll-thin rounded-xl border border-line bg-muted/50 p-2.5 focus-visible:ring-2 focus-visible:ring-primary/35 sm:p-3.5"
      >
        <div className="w-max min-w-full">
          <div className="mx-auto w-max rounded-[10px] bg-white shadow-[0_1px_2px_rgba(16,24,40,.05)]">
            <SequenceDiagramSvg diagram={diagram} />
          </div>
        </div>
      </div>
      {overflowing ? (
        <p className="mt-2 text-[11.5px] text-ink-muted">Scroll horizontally to see all participants.</p>
      ) : null}
    </div>
  );
}

export function SequenceDiagramCard({
  diagram,
  index,
}: {
  diagram: SequenceDiagram;
  index: number;
}) {
  const [view, setView] = useState<SequenceView>("diagram");
  const [expanded, setExpanded] = useState(false);
  const titleId = `prd-sequence-title-${diagram.id}`;

  return (
    <article
      className="prd-card rounded-[14px] border border-line bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,.03)] sm:p-4"
      aria-labelledby={titleId}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 basis-[220px]">
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-ink-muted">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3 id={titleId} className="text-[14.5px] font-bold tracking-[-0.01em] text-ink">
              {diagram.title}
            </h3>
          </div>
          {diagram.description ? (
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">{diagram.description}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <SequenceToggle view={view} onChange={setView} label={`View ${diagram.title} as`} />
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={`Expand ${diagram.title}`}
            title="Expand diagram"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-3.5">
        {view === "diagram" ? <SequenceViewport diagram={diagram} /> : <SequenceStepsList diagram={diagram} />}
      </div>

      <DiagramLightbox
        open={expanded}
        onClose={() => setExpanded(false)}
        title={diagram.title}
        subtitle={diagram.description || undefined}
        actions={
          <SequenceToggle
            view={view}
            onChange={setView}
            label={`Expanded view of ${diagram.title} as`}
          />
        }
      >
        {view === "diagram" ? <SequenceViewport diagram={diagram} /> : <SequenceStepsList diagram={diagram} />}
      </DiagramLightbox>
    </article>
  );
}
