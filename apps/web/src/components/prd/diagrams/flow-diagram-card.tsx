"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ListTree,
  Maximize2,
  RotateCcw,
} from "lucide-react";
import { validateFlowStrict } from "@wb/flow-core";
import { FLOW_KIND_LABELS, type PrdFlowDiagram } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DiagramLightbox } from "./diagram-lightbox";
import { FlowDiagramViewer, FlowNodeDetail, FlowNodesList } from "./flow-diagram-viewer";

function defaultSelectedId(diagram: PrdFlowDiagram): string | null {
  const nodes = diagram.document.nodes;
  if (nodes.length === 0) return null;
  const trigger = nodes.find((node) => node.type === "trigger");
  return trigger?.id ?? nodes[0].id;
}

export function FlowDiagramCard({
  diagram,
  index,
}: {
  diagram: PrdFlowDiagram;
  index: number;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(() => defaultSelectedId(diagram));
  const [expanded, setExpanded] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);

  useEffect(() => {
    setSelectedId(defaultSelectedId(diagram));
    setExpanded(false);
    setListOpen(false);
    setResetSignal(0);
  }, [diagram]);

  const validation = useMemo(() => validateFlowStrict(diagram.document), [diagram.document]);
  const selectedNode = useMemo(
    () => diagram.document.nodes.find((node) => node.id === selectedId) ?? null,
    [diagram.document.nodes, selectedId],
  );

  const titleId = `prd-flow-title-${diagram.id}`;
  const listId = `prd-flow-nodes-${diagram.id}`;

  return (
    <article
      className="prd-card rounded-[14px] border border-line bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,.03)] sm:p-4"
      aria-labelledby={titleId}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 basis-[220px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-ink-muted">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3 id={titleId} className="text-[14.5px] font-bold tracking-[-0.01em] text-ink">
              {diagram.title}
            </h3>
            <Badge variant="neutral">{FLOW_KIND_LABELS[diagram.kind]}</Badge>
          </div>
          {diagram.description ? (
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">{diagram.description}</p>
          ) : null}
        </div>
        {validation.ok ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={`Expand ${diagram.title}`}
            title="Expand diagram"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="mt-3.5 space-y-3">
        {validation.ok ? (
          <>
            <FlowDiagramViewer
              document={diagram.document}
              selectedId={selectedId}
              onSelect={setSelectedId}
              className="h-[360px] sm:h-[420px]"
            />
            <p className="text-[11.5px] text-ink-muted">
              Click a step to see its full description. Pan and zoom to explore the flow.
            </p>
            <FlowNodeDetail node={selectedNode} />
          </>
        ) : (
          <div className="space-y-3">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#f3d9a4] bg-warning-soft px-3.5 py-3 text-[12.5px] text-[#8a5208]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                We couldn&apos;t draw this diagram, but you can still read every step below as a list.
              </p>
            </div>
            <FlowNodesList
              document={diagram.document}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
            <FlowNodeDetail node={selectedNode} />
          </div>
        )}

        <div className="border-t border-line pt-3">
          <button
            type="button"
            onClick={() => setListOpen((open) => !open)}
            aria-expanded={listOpen}
            aria-controls={listId}
            className="inline-flex items-center gap-1.5 rounded-lg text-[12.5px] font-semibold text-ink-muted transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <ListTree className="h-3.5 w-3.5" />
            {listOpen ? "Hide nodes as list" : "View nodes as list"}
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform", listOpen && "rotate-180")}
            />
          </button>
          {listOpen ? (
            <div id={listId} className="mt-3">
              <FlowNodesList
                document={diagram.document}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            </div>
          ) : null}
        </div>
      </div>

      {validation.ok ? (
        <DiagramLightbox
          open={expanded}
          onClose={() => setExpanded(false)}
          title={diagram.title}
          subtitle={diagram.description || undefined}
          actions={
            <Button variant="secondary" size="sm" onClick={() => setResetSignal((value) => value + 1)}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset view
            </Button>
          }
        >
          <div className="flex flex-col gap-3">
            <FlowDiagramViewer
              document={diagram.document}
              selectedId={selectedId}
              onSelect={setSelectedId}
              resetSignal={resetSignal}
              className="h-[56vh] min-h-[300px] w-full"
            />
            <FlowNodeDetail node={selectedNode} />
          </div>
        </DiagramLightbox>
      ) : null}
    </article>
  );
}
