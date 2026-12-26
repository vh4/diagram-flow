"use client";

import { AlertTriangle } from "lucide-react";
import type { ImpactLevel, Risk } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { IdChip, PrdSection } from "./prd-shared";

const LEVEL_LABELS: Record<ImpactLevel, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

function LevelBadge({ level }: { level: ImpactLevel }) {
  const variant = level === "high" ? "danger" : level === "medium" ? "amber" : "success";
  return <Badge variant={variant}>{LEVEL_LABELS[level]}</Badge>;
}

export function RisksSection({ risks }: { risks: Risk[] }) {
  return (
    <PrdSection
      sectionKey="risks"
      index={13}
      title="Risks"
      trailing={`${risks.length} ${risks.length === 1 ? "risk" : "risks"}`}
    >
      {risks.length === 0 ? (
        <p className="text-[13px] text-ink-muted">No risks were identified for this scope.</p>
      ) : (
        <>
          <div className="space-y-3 sm:hidden">
            {risks.map((risk) => (
              <article
                key={risk.id}
                className="prd-avoid-break rounded-xl border border-line bg-white p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-danger-soft text-danger">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <IdChip>{risk.id}</IdChip>
                      <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-ink">
                        {risk.risk}
                      </p>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
                        <span className="font-bold uppercase tracking-[0.05em]">Impact</span>
                        <LevelBadge level={risk.impact} />
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
                        <span className="font-bold uppercase tracking-[0.05em]">Likelihood</span>
                        <LevelBadge level={risk.likelihood} />
                      </span>
                    </div>
                    <p className="mt-2.5 border-t border-line pt-2.5 text-[12.5px] leading-relaxed text-ink-muted">
                      <span className="font-semibold text-ink">Mitigation:</span> {risk.mitigation}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="hidden overflow-x-auto scroll-thin rounded-xl border border-line bg-white sm:block">
            <table className="w-full min-w-[680px] text-left text-[12.5px] print:min-w-0">
              <thead className="bg-muted">
                <tr>
                  <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                    Risk
                  </th>
                  <th className="w-[96px] px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                    Impact
                  </th>
                  <th className="w-[110px] px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                    Likelihood
                  </th>
                  <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                    Mitigation
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {risks.map((risk) => (
                  <tr key={risk.id} className="prd-avoid-break">
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-start gap-2">
                        <IdChip className="mt-0.5">{risk.id}</IdChip>
                        <span className="text-[13px] font-semibold leading-snug text-ink">
                          {risk.risk}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <LevelBadge level={risk.impact} />
                    </td>
                    <td className="px-3 py-3 align-top">
                      <LevelBadge level={risk.likelihood} />
                    </td>
                    <td className="px-3 py-3 align-top leading-relaxed text-ink-muted">
                      {risk.mitigation}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </PrdSection>
  );
}
