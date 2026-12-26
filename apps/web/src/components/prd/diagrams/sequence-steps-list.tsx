"use client";

import { Fragment, type ReactNode } from "react";
import { ArrowRight, MessageSquare, Repeat2, GitBranch, ShieldQuestion } from "lucide-react";
import type { SequenceDiagram, SequenceStep } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";

const STYLE_META: Record<string, { label: string; variant: "primary" | "amber" | "success" }> = {
  sync: { label: "Sync", variant: "primary" },
  async: { label: "Async", variant: "amber" },
  return: { label: "Return", variant: "success" },
};

function blockMeta(kind: "alt" | "opt" | "loop"): { label: string; icon: ReactNode } {
  if (kind === "alt") {
    return { label: "Alt", icon: <GitBranch className="h-3.5 w-3.5" /> };
  }
  if (kind === "opt") {
    return { label: "Opt", icon: <ShieldQuestion className="h-3.5 w-3.5" /> };
  }
  return { label: "Loop", icon: <Repeat2 className="h-3.5 w-3.5" /> };
}

function renderSteps(
  steps: SequenceStep[],
  nameById: Map<string, string>,
  counter: { value: number },
  keyPrefix: string,
): ReactNode {
  return steps.map((step, index) => {
    const key = `${keyPrefix}-${index}`;
    if (step.kind === "message") {
      counter.value += 1;
      const number = counter.value;
      const meta = STYLE_META[step.style] ?? STYLE_META.sync;
      const from = nameById.get(step.from) ?? step.from;
      const to = nameById.get(step.to) ?? step.to;
      return (
        <li key={key} className="rounded-[10px] border border-line bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted text-[10.5px] font-bold tabular-nums text-ink-muted">
              {number}
            </span>
            <span className="text-[12.5px] font-semibold text-ink">{from}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-label="to" />
            <span className="text-[12.5px] font-semibold text-ink">{to}</span>
            <Badge variant={meta.variant}>{meta.label}</Badge>
          </div>
          <p className="mt-1.5 pl-7 text-[12.5px] leading-relaxed text-ink-muted">{step.label}</p>
        </li>
      );
    }

    if (step.kind === "note") {
      const target = nameById.get(step.participant) ?? step.participant;
      return (
        <li
          key={key}
          className="rounded-[10px] border border-[#f0d6a0] bg-[#fff8e6] px-3 py-2 text-[12px] leading-relaxed text-[#6b4e16]"
        >
          <span className="mb-0.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.05em]">
            <MessageSquare className="h-3 w-3" />
            Note on {target}
          </span>
          {step.text}
        </li>
      );
    }

    const meta = blockMeta(step.kind);
    if (step.kind === "alt") {
      return (
        <li key={key} className="rounded-xl border border-line bg-muted/50 p-2.5">
          <div className="flex flex-wrap items-center gap-2 px-1 pb-1.5">
            <Badge variant="primary" icon={meta.icon}>
              {meta.label}
            </Badge>
            <span className="text-[12.5px] font-semibold text-ink">{step.label}</span>
          </div>
          <div className="space-y-2.5">
            {step.branches.map((branch, branchIndex) => (
              <div key={branchIndex}>
                <p className="mb-1.5 px-1 font-mono text-[11.5px] font-semibold text-primary">
                  [{branch.condition}]
                </p>
                <ol className="space-y-2">
                  {renderSteps(branch.steps, nameById, counter, `${key}-b${branchIndex}`)}
                </ol>
              </div>
            ))}
          </div>
        </li>
      );
    }

    return (
      <li key={key} className="rounded-xl border border-line bg-muted/50 p-2.5">
        <div className="flex flex-wrap items-center gap-2 px-1 pb-1.5">
          <Badge variant="primary" icon={meta.icon}>
            {meta.label}
          </Badge>
          <span className="text-[12.5px] font-semibold text-ink">{step.label}</span>
        </div>
        <ol className="space-y-2">{renderSteps(step.steps, nameById, counter, `${key}-s`)}</ol>
      </li>
    );
  });
}

export function SequenceStepsList({ diagram }: { diagram: SequenceDiagram }) {
  const nameById = new Map(diagram.participants.map((participant) => [participant.id, participant.name]));
  const counter = { value: 0 };
  return (
    <div>
      <ol className="space-y-2">{renderSteps(diagram.steps, nameById, counter, diagram.id)}</ol>
      <p className="mt-3 text-[11.5px] text-ink-muted">
        {counter.value} {counter.value === 1 ? "message" : "messages"} in this sequence.
      </p>
    </div>
  );
}
