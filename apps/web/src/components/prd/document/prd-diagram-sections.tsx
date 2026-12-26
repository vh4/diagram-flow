"use client";

import { FLOW_KIND_LABELS, type PrdFlowDiagram, type SequenceDiagram } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { FlowDiagramLegend, FlowDiagramSvg } from "../diagrams/flow-diagram-svg";
import { FlowDiagramCard } from "../diagrams/flow-diagram-card";
import { SequenceDiagramCard } from "../diagrams/sequence-diagram-card";
import { SequenceDiagramSvg, sequenceStepCount } from "../diagrams/sequence-diagram-svg";
import { PrdSection } from "./prd-shared";

export function SequenceSection({
  diagrams,
  print = false,
}: {
  diagrams: SequenceDiagram[];
  print?: boolean;
}) {
  return (
    <PrdSection
      sectionKey="sequenceDiagrams"
      index={9}
      title="Sequence diagrams"
      trailing={`${diagrams.length} ${diagrams.length === 1 ? "diagram" : "diagrams"}`}
    >
      {print ? (
        <div className="space-y-4">
          {diagrams.map((diagram) => (
            <article key={diagram.id} className="prd-avoid-break rounded-xl border border-line bg-white p-4">
              <h3 className="text-[14px] font-bold tracking-[-0.01em] text-ink">{diagram.title}</h3>
              {diagram.description ? (
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink-muted">{diagram.description}</p>
              ) : null}
              <div className="mt-3 overflow-hidden rounded-xl border border-line bg-white">
                <SequenceDiagramSvg diagram={diagram} fluid />
              </div>
              <p className="mt-2 text-[11.5px] text-ink-muted">
                {diagram.participants.length} participants · {sequenceStepCount(diagram)} steps
              </p>
            </article>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {diagrams.map((diagram, index) => (
            <SequenceDiagramCard key={diagram.id} diagram={diagram} index={index} />
          ))}
        </div>
      )}
    </PrdSection>
  );
}

export function FlowSection({
  diagrams,
  print = false,
}: {
  diagrams: PrdFlowDiagram[];
  print?: boolean;
}) {
  return (
    <PrdSection
      sectionKey="flowDiagrams"
      index={10}
      title="Flow diagrams"
      trailing={`${diagrams.length} ${diagrams.length === 1 ? "diagram" : "diagrams"}`}
    >
      {print ? (
        <div className="space-y-4">
          {diagrams.map((diagram) => (
            <article key={diagram.id} className="prd-avoid-break rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-bold tracking-[-0.01em] text-ink">{diagram.title}</h3>
                <Badge variant="neutral">{FLOW_KIND_LABELS[diagram.kind]}</Badge>
              </div>
              {diagram.description ? (
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink-muted">{diagram.description}</p>
              ) : null}
              <div className="mt-3 overflow-hidden rounded-xl border border-line bg-white p-2">
                <FlowDiagramSvg diagram={diagram} className="h-auto w-full" />
              </div>
              <div className="mt-3">
                <FlowDiagramLegend diagram={diagram} />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {diagrams.map((diagram, index) => (
            <FlowDiagramCard key={diagram.id} diagram={diagram} index={index} />
          ))}
        </div>
      )}
    </PrdSection>
  );
}
