"use client";

import { Layers, ListChecks, MessageSquareText, Network, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";

const PILLARS = [
  {
    icon: ListChecks,
    title: "MVP PRD",
    description: "Problem, users, scope, stories, requirements, and metrics.",
  },
  {
    icon: Layers,
    title: "Technical architecture",
    description: "Stack, components, data model, and API endpoints.",
  },
  {
    icon: Network,
    title: "Sequence & flow diagrams",
    description: "How actors and services interact, step by step.",
  },
  {
    icon: MessageSquareText,
    title: "Step-by-step build plan",
    description: "Ordered phases, tasks, deliverables, and acceptance criteria.",
  },
  {
    icon: Repeat,
    title: "Technical lifecycle",
    description: "Discovery through operation and ongoing iteration.",
  },
] as const;

export function PrdEmptyDocument({ onFocusComposer }: { onFocusComposer: () => void }) {
  return (
    <div className="mx-auto w-full max-w-[640px] px-4 pb-24 pt-10 sm:px-8 sm:pt-16">
      <div className="anim-fade-up flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
        <Layers className="h-5 w-5" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-[22px] font-bold tracking-[-0.02em] text-ink">
        Your planning document will appear here
      </h2>
      <p className="mt-2 max-w-[54ch] text-[13.5px] leading-relaxed text-ink-muted">
        Describe your app idea in the assistant chat. It will draft a complete MVP PRD with
        architecture, diagrams, a build plan, and a technical lifecycle you can review and refine.
      </p>

      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {PILLARS.map((pillar, index) => {
          const Icon = pillar.icon;
          return (
            <li
              key={pillar.title}
              className={
                index === PILLARS.length - 1
                  ? "anim-fade-up rounded-xl border border-line bg-white p-4 sm:col-span-2 [animation-delay:80ms]"
                  : "anim-fade-up rounded-xl border border-line bg-white p-4"
              }
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="text-[13.5px] font-bold tracking-[-0.01em] text-ink">{pillar.title}</h3>
              </div>
              <p className="mt-2 text-[12.5px] leading-relaxed text-ink-muted">{pillar.description}</p>
            </li>
          );
        })}
      </ul>

      <Button variant="primary" className="mt-6" onClick={onFocusComposer}>
        <MessageSquareText className="h-4 w-4" />
        Describe your idea in chat
      </Button>
    </div>
  );
}
