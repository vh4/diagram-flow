"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  History,
  Loader2,
  XCircle,
} from "lucide-react";
import { PRD_SECTION_LABELS } from "@wb/prd-core";
import { Button } from "@/components/ui/button";
import type { PrdProposalDTO } from "@/lib/api/prd-types";
import { usePrdWorkspaceStore } from "@/lib/store/prd-workspace-store";
import { cn, formatRelativeTime } from "@/lib/utils";

type ProposalView =
  | "pending"
  | "applied-initial"
  | "applied-revision"
  | "discarded"
  | "superseded"
  | "stale"
  | "invalid";

function closeDrawerIfMobile() {
  if (typeof window !== "undefined" && window.innerWidth < 1024) {
    usePrdWorkspaceStore.getState().setMobileChatOpen(false);
  }
}

function StatusDot({ view }: { view: ProposalView }) {
  const base = "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg";
  if (view === "applied-initial" || view === "applied-revision") {
    return (
      <span className={cn(base, "bg-success-soft text-success")}>
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (view === "pending") {
    return (
      <span className={cn(base, "bg-primary-soft text-primary")}>
        <Clock3 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (view === "stale" || view === "invalid") {
    return (
      <span className={cn(base, "bg-warning-soft text-warning")}>
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (view === "discarded") {
    return (
      <span className={cn(base, "bg-muted text-ink-muted")}>
        <XCircle className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={cn(base, "bg-muted text-ink-muted")}>
      <History className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

export function PrdProposalCard({ proposal }: { proposal: PrdProposalDTO }) {
  const flags = usePrdWorkspaceStore((state) => state.proposalFlags);
  const pendingProposalId = usePrdWorkspaceStore((state) => state.pendingProposalId);
  const documentDto = usePrdWorkspaceStore((state) => state.document);
  const applyProposal = usePrdWorkspaceStore((state) => state.applyProposal);
  const discardProposal = usePrdWorkspaceStore((state) => state.discardProposal);
  const requestScroll = usePrdWorkspaceStore((state) => state.requestScroll);

  const flag = flags[proposal.id];
  const anyActionInFlight = Object.values(flags).some(
    (item) => item.applying || item.discarding,
  );
  const applying = Boolean(flag?.applying);
  const discarding = Boolean(flag?.discarding);
  const disabled = anyActionInFlight;

  let view: ProposalView;
  if (flag?.stale) view = "stale";
  else if (flag?.invalid) view = "invalid";
  else if (proposal.status === "pending") {
    view = proposal.id === pendingProposalId || !pendingProposalId ? "pending" : "superseded";
  } else if (proposal.status === "applied") {
    view = proposal.appliedRevision === 1 ? "applied-initial" : "applied-revision";
  } else if (proposal.status === "discarded") view = "discarded";
  else view = "superseded";

  const statusLabel =
    view === "pending"
      ? "Proposed changes"
      : view === "applied-initial"
        ? "PRD created"
        : view === "applied-revision"
          ? "Applied"
          : view === "discarded"
            ? "Discarded"
            : view === "superseded"
              ? "Replaced by newer proposal"
              : view === "stale"
                ? "Out of date"
                : "Couldn't validate draft";

  const appliedRevision = proposal.appliedRevision ?? documentDto?.revision ?? null;
  const visibleSections = proposal.changedSections.slice(0, 4);
  const hiddenCount = proposal.changedSections.length - visibleSections.length;

  const handleApply = () => {
    void applyProposal(proposal.id);
  };

  const handleDiscard = () => {
    void discardProposal(proposal.id);
  };

  const viewDocument = () => {
    requestScroll("cover");
    closeDrawerIfMobile();
  };

  const viewChanges = () => {
    const first = proposal.changedSections[0] ?? "overview";
    requestScroll(first);
    closeDrawerIfMobile();
  };

  return (
    <section
      className={cn(
        "prd-avoid-break rounded-xl border p-3.5",
        view === "applied-initial" || view === "applied-revision"
          ? "border-[#b7e6d0] bg-[#f7fdfa]"
          : view === "pending"
            ? "border-primary/30 bg-white shadow-[0_1px_2px_rgba(16,24,40,.04)]"
            : view === "stale" || view === "invalid"
              ? "border-[#f3d9a4] bg-[#fffbf2]"
              : "border-line bg-muted/40",
      )}
      aria-label={`Proposal: ${proposal.summary}`}
    >
      <div className="flex items-start gap-2.5">
        <StatusDot view={view} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h4 className="text-[12.5px] font-bold tracking-[-0.01em] text-ink">{statusLabel}</h4>
            <span className="text-[11px] font-medium text-ink-muted">
              {formatRelativeTime(proposal.createdAt)}
            </span>
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink">{proposal.summary}</p>
        </div>
      </div>

      {proposal.changedSections.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-[38px]">
          {visibleSections.map((key) => (
            <span
              key={key}
              className="rounded-full border border-line bg-white px-2 py-[3px] text-[10.5px] font-semibold leading-none text-ink-muted"
            >
              {PRD_SECTION_LABELS[key]}
            </span>
          ))}
          {hiddenCount > 0 ? (
            <span className="rounded-full border border-line bg-white px-2 py-[3px] text-[10.5px] font-semibold leading-none text-ink-muted">
              +{hiddenCount} more
            </span>
          ) : null}
        </div>
      ) : null}

      {view === "pending" ? (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-[11.5px] leading-relaxed text-ink-muted">
            Your current document is unchanged until you apply.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={handleApply}
              loading={applying}
              disabled={disabled && !applying}
              aria-label={`Apply proposal: ${proposal.summary}`}
            >
              Apply
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleDiscard}
              loading={discarding}
              disabled={disabled && !discarding}
              aria-label="Discard proposal"
            >
              Discard
            </Button>
          </div>
        </div>
      ) : null}

      {view === "applied-initial" ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-[38px]">
          <span className="text-[11.5px] font-semibold text-[#0f7a50]">
            Applied as revision 1
          </span>
          <Button variant="secondary" size="sm" onClick={viewDocument}>
            View document
          </Button>
        </div>
      ) : null}

      {view === "applied-revision" ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-[38px]">
          <span className="text-[11.5px] font-semibold text-[#0f7a50]">
            Now at revision {appliedRevision ?? proposal.baseRevision + 1}
          </span>
          <Button variant="secondary" size="sm" onClick={viewChanges}>
            View changes
          </Button>
        </div>
      ) : null}

      {view === "stale" ? (
        <div className="mt-3 border-t border-[#f3d9a4] pt-3">
          <p className="text-[11.5px] leading-relaxed text-[#8a5208]">
            This proposal is out of date because the document changed. Discard it and ask again.
          </p>
          <div className="mt-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleDiscard}
              loading={discarding}
              disabled={disabled && !discarding}
              aria-label="Discard proposal"
            >
              Discard
            </Button>
          </div>
        </div>
      ) : null}

      {view === "invalid" ? (
        <p className="mt-2.5 pl-[38px] text-[11.5px] leading-relaxed text-[#8a5208]">
          The assistant&apos;s draft didn&apos;t pass validation, so nothing was changed. Try
          rephrasing your request.
        </p>
      ) : null}

      {view === "discarded" ? (
        <p className="mt-2 pl-[38px] text-[11.5px] text-ink-muted">
          Nothing was changed. Your document is still at revision {documentDto?.revision ?? proposal.baseRevision}.
        </p>
      ) : null}

      {view === "superseded" ? (
        <p className="mt-2 pl-[38px] text-[11.5px] text-ink-muted">
          A newer proposal replaced this one. Nothing was changed by it.
        </p>
      ) : null}
    </section>
  );
}

export function PrdProposalPlaceholder() {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-muted/50 px-3.5 py-3 text-[12px] text-ink-muted">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      Saving proposal…
    </div>
  );
}
