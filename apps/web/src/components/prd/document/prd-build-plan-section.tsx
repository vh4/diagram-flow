"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Copy, Terminal } from "lucide-react";
import { toast } from "sonner";
import type { ImplementationPlan, ImplementationTask } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CheckList, PrdSection, SubHeading } from "./prd-shared";

interface IndexedTask {
  task: ImplementationTask;
  phaseNumber: number;
  taskNumber: number;
  label: string;
}

function TaskCommands({ commands }: { commands: string[] }) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const copy = async (command: string, index: number) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedIndex(index);
      toast.success("Command copied");
      window.setTimeout(() => setCopiedIndex((value) => (value === index ? null : value)), 1600);
    } catch {
      toast.error("Couldn't copy the command.");
    }
  };

  return (
    <div className="mt-3">
      <SubHeading>Commands</SubHeading>
      <div className="space-y-2">
        {commands.map((command, index) => (
          <div
            key={index}
            className="prd-avoid-break group relative overflow-hidden rounded-lg border border-[#1f2937] bg-[#0f172a]"
          >
            <div className="flex items-start gap-2 px-3 py-2.5">
              <Terminal className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[#7dd3fc]" aria-hidden="true" />
              <pre className="min-w-0 flex-1 overflow-x-auto scroll-thin whitespace-pre-wrap break-all font-mono text-[11.5px] leading-relaxed text-[#e2e8f0]">
                <code>{command}</code>
              </pre>
              <button
                type="button"
                onClick={() => void copy(command, index)}
                aria-label="Copy command"
                title="Copy command"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/5 text-[#cbd5e1] transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-primary/60 print:hidden"
              >
                {copiedIndex === index ? (
                  <Check className="h-3.5 w-3.5 text-[#4ade80]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TaskCard({
  entry,
  labelById,
}: {
  entry: IndexedTask;
  labelById: Map<string, string>;
}) {
  const { task, label } = entry;
  return (
    <article className="prd-avoid-break rounded-xl border border-line bg-white p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-5 items-center rounded-md bg-primary-soft px-1.5 font-mono text-[10.5px] font-bold text-primary">
          {label}
        </span>
        <h4 className="min-w-0 flex-1 basis-[180px] text-[13.5px] font-bold tracking-[-0.01em] text-ink">
          {task.title}
        </h4>
        {task.estimate ? (
          <span title="Relative effort">
            <Badge variant="neutral">Estimate {task.estimate}</Badge>
          </span>
        ) : null}
      </div>

      <p className="mt-2 text-[12.5px] leading-relaxed text-ink-muted">{task.description}</p>

      <div className="mt-3 grid gap-3.5 border-t border-line pt-3 md:grid-cols-2">
        <div>
          <h5 className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            Deliverables
          </h5>
          <CheckList items={task.deliverables} icon="dot" />
        </div>
        <div>
          <h5 className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            Done when
          </h5>
          <CheckList items={task.acceptanceCriteria} tone="success" />
        </div>
      </div>

      {task.dependsOn && task.dependsOn.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            Depends on
          </span>
          {task.dependsOn.map((depId) => (
            <span
              key={depId}
              className="rounded-full border border-line bg-muted px-2 py-0.5 text-[11px] font-semibold text-ink-muted"
            >
              {labelById.get(depId) ?? depId}
            </span>
          ))}
        </div>
      ) : null}

      {task.commands && task.commands.length > 0 ? <TaskCommands commands={task.commands} /> : null}
    </article>
  );
}

export function BuildPlanSection({
  plan,
  expandAll = false,
}: {
  plan: ImplementationPlan;
  expandAll?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const { phases, labelById, totalTasks } = useMemo(() => {
    const map = new Map<string, string>();
    let count = 0;
    const indexedPhases = plan.phases.map((phase, phaseIndex) => {
      const phaseNumber = phaseIndex + 1;
      const tasks: IndexedTask[] = phase.tasks.map((task, taskIndex) => {
        const label = `T${phaseNumber}.${taskIndex + 1}`;
        map.set(task.id, label);
        count += 1;
        return { task, phaseNumber, taskNumber: taskIndex + 1, label };
      });
      return { phase, phaseNumber, tasks };
    });
    return { phases: indexedPhases, labelById: map, totalTasks: count };
  }, [plan.phases]);

  const toggle = (phaseId: string) => {
    if (expandAll) return;
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(phaseId)) next.delete(phaseId);
      else next.add(phaseId);
      return next;
    });
  };

  return (
    <PrdSection
      sectionKey="implementationPlan"
      index={11}
      title="Step-by-step build plan"
      trailing={`${plan.phases.length} ${plan.phases.length === 1 ? "phase" : "phases"} · ${totalTasks} ${totalTasks === 1 ? "task" : "tasks"}`}
    >
      <p className="max-w-[72ch] text-[13px] leading-relaxed text-ink">{plan.overview}</p>

      <ol className="relative mt-5 space-y-4 border-l-2 border-line pl-4 sm:pl-5">
        {phases.map(({ phase, phaseNumber, tasks }) => {
          const isOpen = expandAll || !collapsed.has(phase.id);
          const panelId = `prd-phase-${phase.id}`;
          return (
            <li key={phase.id} className="relative">
              <span
                aria-hidden="true"
                className="absolute -left-[27px] top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-primary font-mono text-[9px] font-bold text-white shadow-[0_0_0_1px_rgba(59,111,245,0.25)] sm:-left-[31px]"
              >
                {phaseNumber}
              </span>
              <div className="prd-avoid-break overflow-hidden rounded-xl border border-line bg-white">
                <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-3.5">
                  <div className="min-w-0 flex-1 basis-[200px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10.5px] font-bold text-primary">
                        Phase {String(phaseNumber).padStart(2, "0")}
                      </span>
                      <h3 className="text-[14.5px] font-bold tracking-[-0.01em] text-ink">
                        {phase.title}
                      </h3>
                      <span className="text-[11px] font-semibold text-ink-muted">
                        {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">{phase.goal}</p>
                  </div>
                  {!expandAll ? (
                    <button
                      type="button"
                      onClick={() => toggle(phase.id)}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      aria-label={`${isOpen ? "Collapse" : "Expand"} phase ${phaseNumber}: ${phase.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-muted transition-colors hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-primary/40 print:hidden"
                    >
                      <ChevronDown
                        className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")}
                      />
                    </button>
                  ) : null}
                </div>
                {isOpen ? (
                  <div id={panelId} className="space-y-3 border-t border-line bg-muted/40 px-3 py-3.5 sm:px-4">
                    {tasks.map((entry) => (
                      <TaskCard key={entry.task.id} entry={entry} labelById={labelById} />
                    ))}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </PrdSection>
  );
}
