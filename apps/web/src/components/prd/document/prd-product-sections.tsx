"use client";

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Lightbulb,
  MinusCircle,
  Ruler,
  Target,
  User,
} from "lucide-react";
import {
  NFR_CATEGORY_LABELS,
  type PrdDocumentV1,
  type Persona,
} from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { CheckList, IdChip, PriorityBadge, PrdSection } from "./prd-shared";

function initialsOfName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function OverviewSection({ document }: { document: PrdDocumentV1 }) {
  const { overview, meta } = document;
  return (
    <PrdSection sectionKey="overview" index={1} title="Overview">
      <p className="max-w-[68ch] text-[14px] leading-relaxed text-ink">{meta.summary}</p>

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <div className="prd-avoid-break rounded-xl border border-line bg-white p-4">
          <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.06em] text-[#8a5208]">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-warning-soft text-warning">
              <AlertCircle className="h-3.5 w-3.5" />
            </span>
            Problem
          </h3>
          <p className="mt-2.5 text-[13px] leading-relaxed text-ink">{overview.problemStatement}</p>
        </div>
        <div className="prd-avoid-break rounded-xl border border-line bg-white p-4">
          <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.06em] text-primary">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <Lightbulb className="h-3.5 w-3.5" />
            </span>
            Proposed solution
          </h3>
          <p className="mt-2.5 text-[13px] leading-relaxed text-ink">{overview.proposedSolution}</p>
        </div>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="prd-avoid-break rounded-xl border border-line bg-white p-4">
          <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">Goals</h3>
          <CheckList items={overview.goals} tone="success" />
        </div>
        <div className="prd-avoid-break rounded-xl border border-line bg-muted/60 p-4">
          <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            Non-goals
          </h3>
          <CheckList items={overview.nonGoals} icon="minus" tone="muted" />
        </div>
      </div>
    </PrdSection>
  );
}

function PersonaCard({ persona }: { persona: Persona }) {
  return (
    <article className="prd-avoid-break rounded-xl border border-line bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#5B8CFF,#2A54D6)] text-[12px] font-bold text-white">
          {initialsOfName(persona.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-bold tracking-[-0.01em] text-ink">{persona.name}</h3>
            <IdChip>{persona.id}</IdChip>
          </div>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">{persona.description}</p>
        </div>
      </div>
      <div className="mt-3.5 grid gap-3.5 border-t border-line pt-3.5 sm:grid-cols-2">
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            <AlertTriangle className="h-3 w-3 text-warning" />
            Pain points
          </h4>
          <CheckList items={persona.painPoints} icon="dot" />
        </div>
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            <Target className="h-3 w-3 text-success" />
            Goals
          </h4>
          <CheckList items={persona.goals} tone="success" />
        </div>
      </div>
    </article>
  );
}

export function PersonasSection({ document }: { document: PrdDocumentV1 }) {
  return (
    <PrdSection sectionKey="personas" index={2} title="Personas">
      <div className="grid gap-3 md:grid-cols-2">
        {document.personas.map((persona) => (
          <PersonaCard key={persona.id} persona={persona} />
        ))}
      </div>
    </PrdSection>
  );
}

export function ScopeSection({ document }: { document: PrdDocumentV1 }) {
  const { scope } = document;
  return (
    <PrdSection sectionKey="scope" index={3} title="Scope">
      <div className="prd-avoid-break grid overflow-hidden rounded-xl border border-line md:grid-cols-2">
        <div className="bg-[#f4fbf7] p-4">
          <h3 className="mb-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#0f7a50]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            In scope
          </h3>
          <CheckList items={scope.inScope} tone="success" />
        </div>
        <div className="border-t border-line bg-muted/70 p-4 md:border-l md:border-t-0">
          <h3 className="mb-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            <MinusCircle className="h-3.5 w-3.5" />
            Out of scope
          </h3>
          <CheckList items={scope.outOfScope} icon="minus" tone="muted" />
        </div>
      </div>
    </PrdSection>
  );
}

export function UserStoriesSection({ document }: { document: PrdDocumentV1 }) {
  const personaById = new Map(document.personas.map((persona) => [persona.id, persona]));
  return (
    <PrdSection sectionKey="userStories" index={4} title="User stories">
      <div className="space-y-3">
        {document.userStories.map((story) => {
          const persona = story.personaId ? personaById.get(story.personaId) : undefined;
          return (
            <article key={story.id} className="prd-avoid-break rounded-xl border border-line bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <IdChip>{story.id}</IdChip>
                <h3 className="min-w-0 flex-1 text-[13.5px] font-bold tracking-[-0.01em] text-ink">
                  {story.title}
                </h3>
                <PriorityBadge priority={story.priority} />
                {persona ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-muted px-2 py-[3px] text-[11px] font-semibold leading-none text-ink-muted">
                    <User className="h-3 w-3" />
                    {persona.name}
                  </span>
                ) : null}
              </div>
              <blockquote className="mt-3 rounded-r-lg border-l-2 border-primary/50 bg-primary-soft/30 px-3 py-2 text-[13px] italic leading-relaxed text-ink">
                &ldquo;{story.story}&rdquo;
              </blockquote>
              <h4 className="mb-2 mt-3.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Acceptance criteria
              </h4>
              <CheckList items={story.acceptanceCriteria} tone="success" />
            </article>
          );
        })}
      </div>
    </PrdSection>
  );
}

export function FunctionalRequirementsSection({ document }: { document: PrdDocumentV1 }) {
  const requirements = document.functionalRequirements;
  const mustCount = requirements.filter((item) => item.priority === "must").length;
  return (
    <PrdSection
      sectionKey="functionalRequirements"
      index={5}
      title="Functional requirements"
      trailing={`${requirements.length} ${requirements.length === 1 ? "requirement" : "requirements"} · ${mustCount} must`}
    >
      <div className="space-y-3">
        {requirements.map((requirement) => (
          <article
            key={requirement.id}
            className="prd-avoid-break rounded-xl border border-line bg-white p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <IdChip>{requirement.id}</IdChip>
              <h3 className="min-w-0 flex-1 text-[13.5px] font-bold tracking-[-0.01em] text-ink">
                {requirement.title}
              </h3>
              <PriorityBadge priority={requirement.priority} />
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">{requirement.description}</p>
            <h4 className="mb-2 mt-3.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              Acceptance criteria
            </h4>
            <CheckList items={requirement.acceptanceCriteria} tone="success" />
          </article>
        ))}
      </div>
    </PrdSection>
  );
}

export function NonFunctionalRequirementsSection({ document }: { document: PrdDocumentV1 }) {
  const requirements = document.nonFunctionalRequirements;
  return (
    <PrdSection
      sectionKey="nonFunctionalRequirements"
      index={6}
      title="Non-functional requirements"
      trailing={`${requirements.length} ${requirements.length === 1 ? "requirement" : "requirements"}`}
    >
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {requirements.map((requirement) => (
          <div
            key={requirement.id}
            className="prd-avoid-break grid gap-2 p-3.5 sm:grid-cols-[150px_1fr] sm:gap-4"
          >
            <div className="flex flex-wrap items-center gap-1.5 sm:flex-col sm:items-start">
              <Badge variant="neutral">{NFR_CATEGORY_LABELS[requirement.category]}</Badge>
              <IdChip>{requirement.id}</IdChip>
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-medium leading-relaxed text-ink">{requirement.requirement}</p>
              <p className="mt-1 text-[12.5px] text-ink-muted">
                Measurable target:{" "}
                <span className="font-semibold text-ink">{requirement.target}</span>
              </p>
            </div>
          </div>
        ))}
      </div>
    </PrdSection>
  );
}

export function SuccessMetricsSection({ document }: { document: PrdDocumentV1 }) {
  const metrics = document.successMetrics;
  return (
    <PrdSection
      sectionKey="successMetrics"
      index={7}
      title="Success metrics"
      trailing={`${metrics.length} ${metrics.length === 1 ? "metric" : "metrics"}`}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map((metric, index) => (
          <article
            key={index}
            className="prd-avoid-break flex flex-col rounded-xl border border-line bg-white p-4"
          >
            <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              {metric.name}
            </h3>
            <p className="mt-1.5 text-[20px] font-bold tracking-[-0.02em] text-primary">{metric.target}</p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-muted">{metric.definition}</p>
            <p className="mt-3 flex items-start gap-1.5 border-t border-line pt-2.5 text-[11.5px] leading-relaxed text-ink-muted">
              <Ruler className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                <span className="font-semibold text-ink">Measured by:</span> {metric.measurement}
              </span>
            </p>
          </article>
        ))}
      </div>
    </PrdSection>
  );
}
