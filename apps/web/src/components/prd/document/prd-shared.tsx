"use client";

import { Check, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { PRIORITY_LABELS, type Priority } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function PrdSection({
  sectionKey,
  index,
  title,
  trailing,
  children,
}: {
  sectionKey: string;
  index: number;
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const headingId = `prd-heading-${sectionKey}`;
  return (
    <section
      id={`section-${sectionKey}`}
      aria-labelledby={headingId}
      className="prd-scroll-section mt-9 border-t border-line pt-9"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-primary-soft px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-primary">
            {String(index).padStart(2, "0")}
          </span>
          <h2 id={headingId} className="text-[19px] font-bold tracking-[-0.02em] text-ink">
            {title}
          </h2>
        </div>
        {trailing ? (
          <div className="text-[11.5px] font-semibold text-ink-muted">{trailing}</div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const variant = priority === "must" ? "danger" : priority === "should" ? "primary" : "neutral";
  return <Badge variant={variant}>{PRIORITY_LABELS[priority]}</Badge>;
}

export function IdChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border border-line bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-bold leading-none text-ink-muted",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CheckList({
  items,
  icon = "check",
  tone = "success",
  className,
}: {
  items: string[];
  icon?: "check" | "minus" | "dot";
  tone?: "success" | "primary" | "muted" | "amber";
  className?: string;
}) {
  const iconColor =
    tone === "success"
      ? "text-success"
      : tone === "primary"
        ? "text-primary"
        : tone === "amber"
          ? "text-warning"
          : "text-ink-muted";
  return (
    <ul className={cn("space-y-1.5", className)}>
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-2 text-[13px] leading-relaxed text-ink">
          {icon === "check" ? (
            <Check className={cn("mt-[3px] h-3.5 w-3.5 shrink-0", iconColor)} aria-hidden="true" />
          ) : icon === "minus" ? (
            <Minus className="mt-[3px] h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
          ) : (
            <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 break-words">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function SubHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
      {children}
    </h3>
  );
}
