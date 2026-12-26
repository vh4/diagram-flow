"use client";

import { Clock, Info, Users, Wrench } from "lucide-react";
import {
  LIFECYCLE_STAGE_LABELS,
  type TechnicalLifecycle,
} from "@wb/prd-core";
import { CheckList, PrdSection, SubHeading } from "./prd-shared";

export function LifecycleSection({ lifecycle }: { lifecycle: TechnicalLifecycle }) {
  const phases = lifecycle.phases;
  const hasTools = phases.some((phase) => (phase.tools?.length ?? 0) > 0);

  return (
    <PrdSection
      sectionKey="technicalLifecycle"
      index={12}
      title="Technical lifecycle"
      trailing={`${phases.length} ${phases.length === 1 ? "stage" : "stages"}`}
    >
      <p className="max-w-[72ch] text-[13px] leading-relaxed text-ink">{lifecycle.overview}</p>

      <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#c9d8ff] bg-primary-soft/50 px-3.5 py-3 text-[12.5px] leading-relaxed text-[#1b3f9e]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Stage gates from discovery to ongoing iteration. Exit criteria define when a stage is
          complete, and the stages are a reference sequence rather than a progress tracker.
        </p>
      </div>

      <ol className="mt-5 space-y-3.5">
        {phases.map((phase, index) => (
          <li key={phase.id} className="prd-avoid-break">
            <article className="rounded-xl border border-line bg-white">
              <header className="flex items-start gap-3 px-4 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[linear-gradient(135deg,#5B8CFF,#2A54D5)] font-mono text-[12px] font-bold text-white">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[14.5px] font-bold tracking-[-0.01em] text-ink">
                      {phase.name}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary-soft px-2 py-[3px] text-[10.5px] font-bold uppercase tracking-[0.04em] leading-none text-primary">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {LIFECYCLE_STAGE_LABELS[phase.stage]}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">
                    {phase.purpose}
                  </p>
                </div>
              </header>

              <div className="grid gap-3.5 border-t border-line px-4 py-3.5 md:grid-cols-3">
                <div>
                  <SubHeading>Key activities</SubHeading>
                  <CheckList items={phase.activities} icon="dot" />
                </div>
                <div>
                  <SubHeading>Deliverables</SubHeading>
                  <CheckList items={phase.deliverables} tone="primary" />
                </div>
                <div>
                  <SubHeading>Exit criteria</SubHeading>
                  <CheckList items={phase.exitCriteria} tone="success" />
                </div>
              </div>

              <footer className="flex flex-wrap items-start gap-x-5 gap-y-2 border-t border-line bg-muted/40 px-4 py-3">
                <div className="flex min-w-0 items-start gap-1.5">
                  <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                      Owners
                    </span>
                    {phase.owners.map((owner, ownerIndex) => (
                      <span
                        key={ownerIndex}
                        className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-muted"
                      >
                        {owner}
                      </span>
                    ))}
                  </div>
                </div>
                {hasTools && phase.tools && phase.tools.length > 0 ? (
                  <div className="flex min-w-0 items-start gap-1.5">
                    <Wrench
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted"
                      aria-hidden="true"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                        Tools
                      </span>
                      {phase.tools.map((tool, toolIndex) => (
                        <span
                          key={toolIndex}
                          className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-muted"
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </footer>
            </article>
          </li>
        ))}
      </ol>
    </PrdSection>
  );
}
