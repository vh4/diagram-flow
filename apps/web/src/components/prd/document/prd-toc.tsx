"use client";

import {
  PRD_SECTION_GROUPS,
  PRD_SECTION_KEYS,
  PRD_SECTION_LABELS,
  extractPrdMarkdownHeadings,
  type PrdSectionKey,
} from "@wb/prd-core";
import { cn } from "@/lib/utils";

export function PrdToc({
  markdown,
  activeKey,
  onNavigate,
  className,
}: {
  markdown?: string;
  activeKey: string | null;
  onNavigate: (key: PrdSectionKey | string) => void;
  className?: string;
}) {
  if (markdown && markdown.trim().length > 0) {
    const headings = extractPrdMarkdownHeadings(markdown);
    if (headings.length > 0) {
      return (
        <nav aria-label="Document contents" className={cn("p-4", className)}>
          <p className="mb-3 px-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink-muted">
            Contents
          </p>
          <ul className="space-y-0.5">
            {headings.map((heading) => {
              const active = activeKey === heading.id;
              return (
                <li key={heading.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(heading.id)}
                    aria-current={active ? "location" : undefined}
                    className={cn(
                      "relative flex w-full items-start rounded-lg py-1.5 pr-2 text-left text-[12px] leading-snug transition-colors focus-visible:ring-2 focus-visible:ring-primary/40",
                      heading.level === 3 ? "pl-5 text-[11.5px]" : "pl-2.5",
                      active
                        ? "bg-primary-soft font-semibold text-primary"
                        : "font-medium text-ink-muted hover:bg-muted hover:text-ink",
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1 left-0 w-[2px] rounded-full bg-primary"
                      />
                    ) : null}
                    <span className="min-w-0 flex-1">{heading.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      );
    }
  }

  const numberByKey = new Map<string, number>(
    PRD_SECTION_KEYS.map((key, index) => [key, index + 1]),
  );

  return (
    <nav aria-label="Document contents" className={cn("p-4", className)}>
      <p className="mb-3 px-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink-muted">
        Contents
      </p>
      <div className="space-y-4">
        {PRD_SECTION_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1 px-2 text-[10px] font-bold uppercase tracking-[0.07em] text-ink-muted/70">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.keys.map((key) => {
                const active = activeKey === key;
                const number = numberByKey.get(key) ?? 0;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => onNavigate(key)}
                      aria-current={active ? "location" : undefined}
                      className={cn(
                        "relative flex w-full items-center gap-2 rounded-lg py-1.5 pl-2.5 pr-2 text-left text-[12px] leading-snug transition-colors focus-visible:ring-2 focus-visible:ring-primary/40",
                        active
                          ? "bg-primary-soft font-semibold text-primary"
                          : "font-medium text-ink-muted hover:bg-muted hover:text-ink",
                      )}
                    >
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-1 left-0 w-[2px] rounded-full bg-primary"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "w-4 shrink-0 font-mono text-[10px] tabular-nums",
                          active ? "text-primary" : "text-ink-muted/60",
                        )}
                      >
                        {String(number).padStart(2, "0")}
                      </span>
                      <span className="min-w-0 flex-1">{PRD_SECTION_LABELS[key]}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
