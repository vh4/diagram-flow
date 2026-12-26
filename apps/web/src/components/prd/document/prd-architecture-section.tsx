"use client";

import { useState } from "react";
import { ArrowRight, ChevronDown, Rocket, ShieldCheck } from "lucide-react";
import type { ApiEndpoint, DataModelEntity, PrdArchitecture } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CheckList, SubHeading, PrdSection } from "./prd-shared";

const METHOD_STYLES: Record<ApiEndpoint["method"], string> = {
  GET: "border-[#c9d8ff] bg-primary-soft text-primary",
  POST: "border-[#b7e6d0] bg-success-soft text-[#0f7a50]",
  PUT: "border-[#f3d9a4] bg-warning-soft text-[#8a5208]",
  PATCH: "border-[#ddd0fb] bg-[#f1ebff] text-[#6d3fd1]",
  DELETE: "border-[#f5c2c4] bg-danger-soft text-danger",
};

function MethodBadge({ method }: { method: ApiEndpoint["method"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 w-[62px] shrink-0 items-center justify-center rounded-md border font-mono text-[10.5px] font-bold leading-none",
        METHOD_STYLES[method] ?? METHOD_STYLES.GET,
      )}
    >
      {method}
    </span>
  );
}

function AuthBadge({ auth }: { auth: ApiEndpoint["auth"] }) {
  if (auth === "public") return <Badge variant="success">Public</Badge>;
  if (auth === "optional") return <Badge variant="neutral">Auth optional</Badge>;
  return <Badge variant="amber">Auth required</Badge>;
}

function DataEntityCard({
  entity,
  expandAll,
}: {
  entity: DataModelEntity;
  expandAll: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expandAll || expanded || entity.fields.length <= 8;
  const fields = visible ? entity.fields : entity.fields.slice(0, 8);

  return (
    <article className="prd-avoid-break rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-mono text-[13.5px] font-bold tracking-[-0.01em] text-ink">
          {entity.entity}
        </h3>
        <span className="text-[11px] font-medium text-ink-muted">
          {entity.fields.length} {entity.fields.length === 1 ? "field" : "fields"}
        </span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">{entity.description}</p>

      <div className="mt-3 overflow-x-auto scroll-thin rounded-lg border border-line">
        <table className="w-full min-w-[360px] text-left text-[12px]">
          <thead className="bg-muted">
            <tr>
              <th className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Field
              </th>
              <th className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Type
              </th>
              <th className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Notes
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {fields.map((field) => (
              <tr key={field.name} className="prd-avoid-break">
                <td className="px-2.5 py-2 font-mono text-[11.5px] font-semibold text-ink">
                  {field.name}
                </td>
                <td className="px-2.5 py-2 font-mono text-[11.5px] text-ink-muted">{field.type}</td>
                <td className="px-2.5 py-2 text-[12px] leading-relaxed text-ink-muted">
                  {field.notes ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!expandAll && entity.fields.length > 8 ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="mt-2.5 inline-flex items-center gap-1 rounded-lg text-[12px] font-semibold text-primary transition-colors hover:text-primary-dark focus-visible:ring-2 focus-visible:ring-primary/40 print:hidden"
        >
          {expanded ? "Show fewer fields" : `Show all ${entity.fields.length} fields`}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} />
        </button>
      ) : null}

      {entity.relationships.length > 0 ? (
        <div className="mt-3 border-t border-line pt-3">
          <SubHeading>Relationships</SubHeading>
          <ul className="space-y-1.5">
            {entity.relationships.map((relationship, index) => (
              <li
                key={index}
                className="flex items-start gap-1.5 text-[12.5px] leading-relaxed text-ink-muted"
              >
                <ArrowRight className="mt-[3px] h-3.5 w-3.5 shrink-0 text-primary/70" />
                <span className="min-w-0 flex-1 break-words">{relationship}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

export function ArchitectureSection({
  architecture,
  expandAll = false,
}: {
  architecture: PrdArchitecture;
  expandAll?: boolean;
}) {
  return (
    <PrdSection sectionKey="architecture" index={8} title="Architecture & stack">
      <p className="max-w-[72ch] text-[13px] leading-relaxed text-ink">{architecture.overview}</p>

      <div className="mt-5">
        <SubHeading>Tech stack</SubHeading>
        <div className="overflow-x-auto scroll-thin rounded-xl border border-line bg-white">
          <table className="w-full min-w-[520px] text-left text-[12.5px] print:min-w-0">
            <thead className="bg-muted">
              <tr>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Layer
                </th>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Choice
                </th>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Why
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {architecture.techStack.map((item, index) => (
                <tr key={index} className="prd-avoid-break">
                  <td className="px-3 py-2.5 align-top font-semibold text-ink">{item.layer}</td>
                  <td className="px-3 py-2.5 align-top font-semibold text-primary">{item.choice}</td>
                  <td className="px-3 py-2.5 align-top leading-relaxed text-ink-muted">{item.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-5">
        <SubHeading>System components</SubHeading>
        <div className="grid gap-3 sm:grid-cols-2">
          {architecture.components.map((component, index) => (
            <article
              key={index}
              className="prd-avoid-break rounded-xl border border-line bg-white p-4"
            >
              <h3 className="text-[13.5px] font-bold tracking-[-0.01em] text-ink">{component.name}</h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">
                {component.responsibility}
              </p>
              {component.interactsWith.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                    Interacts with
                  </span>
                  {component.interactsWith.map((name, chipIndex) => (
                    <span
                      key={chipIndex}
                      className="rounded-full border border-line bg-muted px-2 py-0.5 text-[11px] font-semibold text-ink-muted"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>

      <div className="mt-5">
        <SubHeading>Data model</SubHeading>
        <div className="space-y-3">
          {architecture.dataModel.map((entity) => (
            <DataEntityCard key={entity.entity} entity={entity} expandAll={expandAll} />
          ))}
        </div>
      </div>

      <div className="mt-5">
        <SubHeading>API endpoints</SubHeading>
        <div className="overflow-x-auto scroll-thin rounded-xl border border-line bg-white">
          <table className="w-full min-w-[620px] text-left text-[12.5px] print:min-w-0">
            <thead className="bg-muted">
              <tr>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Method
                </th>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Endpoint
                </th>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Purpose
                </th>
                <th className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                  Access
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {architecture.apiEndpoints.map((endpoint, index) => (
                <tr key={index} className="prd-avoid-break">
                  <td className="px-3 py-2.5 align-top">
                    <MethodBadge method={endpoint.method} />
                  </td>
                  <td className="px-3 py-2.5 align-top font-mono text-[11.5px] font-semibold break-all text-ink">
                    {endpoint.path}
                  </td>
                  <td className="px-3 py-2.5 align-top leading-relaxed text-ink-muted">
                    {endpoint.purpose}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <AuthBadge auth={endpoint.auth} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <div className="prd-avoid-break rounded-xl border border-line bg-white p-4">
          <h3 className="mb-2.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            Security notes
          </h3>
          <CheckList items={architecture.securityNotes} tone="primary" />
        </div>
        <div className="prd-avoid-break rounded-xl border border-line bg-white p-4">
          <h3 className="mb-2.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <Rocket className="h-3.5 w-3.5" />
            </span>
            Deployment notes
          </h3>
          <CheckList items={architecture.deploymentNotes} tone="primary" />
        </div>
      </div>
    </PrdSection>
  );
}
