"use client";

import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Database,
  FileCode2,
  GitBranch,
  Layers,
  ListChecks,
  Rocket,
  ShieldCheck,
  Users,
  Workflow,
} from "lucide-react";
import { extractPrdMarkdownHeadings } from "@wb/prd-core";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PrdMermaidBlock } from "./prd-mermaid-block";

const INLINE_RE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g;

const METHOD_STYLES: Record<string, string> = {
  GET: "border-[#c9d8ff] bg-primary-soft text-primary",
  POST: "border-[#b7e6d0] bg-success-soft text-[#0f7a50]",
  PUT: "border-[#f3d9a4] bg-warning-soft text-[#8a5208]",
  PATCH: "border-[#ddd0fb] bg-[#f1ebff] text-[#6d3fd1]",
  DELETE: "border-[#f5c2c4] bg-danger-soft text-danger",
};

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  INLINE_RE.lastIndex = 0;
  let match = INLINE_RE.exec(text);
  while (match !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold text-ink">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${key++}`}
          className="rounded-md border border-line bg-muted px-1.5 py-0.5 font-mono text-[0.83em] font-medium text-[#1f2937]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`i-${key++}`} className="italic text-ink/90">
          {token.slice(1, -1)}
        </em>,
      );
    }
    last = match.index + token.length;
    match = INLINE_RE.exec(text);
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function stripInlineFormatting(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  };

  return (
    <div className="prd-avoid-break my-3 overflow-hidden rounded-xl border border-line bg-[#0f172a] shadow-[0_1px_2px_rgba(16,24,40,.06)]">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.04] px-3.5 py-2 print:hidden">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-300">
          <FileCode2 className="h-3 w-3 text-slate-400" aria-hidden="true" />
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="scroll-thin overflow-x-auto p-4 font-mono text-[12px] leading-relaxed text-slate-100 print:bg-[#f6f8fc] print:text-[#1f2937]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface MetaPair {
  label: string;
  value: string;
}

interface FeatureCardItem {
  title: string;
  details: string[];
}

type DocBlock =
  | { kind: "heading"; level: number; text: string; id?: string }
  | { kind: "paragraph"; text: string }
  | { kind: "hr" }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: FeatureCardItem[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "code"; language: string; code: string };

interface SectionGroup {
  heading: (DocBlock & { kind: "heading" }) | null;
  sectionNumber: number;
  blocks: DocBlock[];
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function parseMarkdown(markdown: string): DocBlock[] {
  const headingsMeta = extractPrdMarkdownHeadings(markdown);
  let headingCursor = 0;

  const blocks: DocBlock[] = [];
  let paragraph: string[] = [];
  let ul: string[] = [];
  let ol: FeatureCardItem[] = [];
  let table: string[] = [];
  let fence: { language: string; lines: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
  };
  const flushUl = () => {
    if (ul.length > 0) {
      blocks.push({ kind: "ul", items: ul });
      ul = [];
    }
  };
  const flushOl = () => {
    if (ol.length > 0) {
      blocks.push({ kind: "ol", items: ol });
      ol = [];
    }
  };
  const flushTable = () => {
    if (table.length === 0) return;
    const lines = table;
    table = [];
    if (lines.length >= 2) {
      const headers = splitRow(lines[0]);
      const sep = splitRow(lines[1]);
      if (sep.length === headers.length && sep.every((cell) => /^:?-{2,}:?$/.test(cell))) {
        blocks.push({ kind: "table", headers, rows: lines.slice(2).map(splitRow) });
        return;
      }
    }
    blocks.push({ kind: "paragraph", text: lines.join(" ") });
  };
  const flushAll = () => {
    flushParagraph();
    flushUl();
    flushOl();
    flushTable();
  };

  for (const rawLine of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const trimmedEnd = rawLine.trimEnd();
    const fenceMatch = /^\s*```([\w+-]*)\s*$/.exec(trimmedEnd);
    if (fence) {
      if (fenceMatch) {
        blocks.push({ kind: "code", language: fence.language, code: fence.lines.join("\n") });
        fence = null;
      } else {
        fence.lines.push(rawLine);
      }
      continue;
    }
    if (fenceMatch) {
      flushAll();
      fence = { language: (fenceMatch[1] ?? "").toLowerCase(), lines: [] };
      continue;
    }
    const trimmed = trimmedEnd.trim();
    if (!trimmed) {
      flushParagraph();
      flushTable();
      // Keep ordered list open if the next non-empty line is a bullet belonging to that feature.
      continue;
    }
    if (/^---+$/.test(trimmed)) {
      flushAll();
      blocks.push({ kind: "hr" });
      continue;
    }
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 1) {
      flushParagraph();
      flushUl();
      flushOl();
      table.push(trimmed);
      continue;
    }
    flushTable();
    const headingMatch = /^(#{1,4})\s+(.+?)\s*$/.exec(trimmed);
    if (headingMatch) {
      flushAll();
      const level = headingMatch[1].length;
      const id = level === 2 || level === 3 ? headingsMeta[headingCursor++]?.id : undefined;
      blocks.push({ kind: "heading", level, text: headingMatch[2], id });
      continue;
    }
    const numberedMatch = /^\s*\d+[.)]\s+(.*)$/.exec(rawLine);
    if (numberedMatch) {
      flushParagraph();
      flushUl();
      ol.push({ title: numberedMatch[1].trim(), details: [] });
      continue;
    }
    const bulletMatch = /^\s*[-*•]\s+(.*)$/.exec(rawLine);
    if (bulletMatch) {
      flushParagraph();
      if (ol.length > 0) {
        ol[ol.length - 1]!.details.push(bulletMatch[1].trim());
      } else {
        ul.push(bulletMatch[1].trim());
      }
      continue;
    }
    flushUl();
    flushOl();
    paragraph.push(trimmed);
  }

  if (fence) {
    blocks.push({ kind: "code", language: fence.language, code: fence.lines.join("\n") });
  }
  flushAll();
  return blocks;
}

function groupBySection(blocks: DocBlock[]): {
  intro: DocBlock[];
  sections: SectionGroup[];
} {
  const startIndex = blocks[0]?.kind === "heading" && blocks[0].level === 1 ? 1 : 0;
  const intro: DocBlock[] = [];
  const sections: SectionGroup[] = [];
  let current: SectionGroup | null = null;
  let counter = 0;

  for (const block of blocks.slice(startIndex)) {
    if (block.kind === "hr") continue;
    if (block.kind === "heading" && block.level === 2) {
      counter += 1;
      current = { heading: block, sectionNumber: counter, blocks: [] };
      sections.push(current);
      continue;
    }
    if (current) current.blocks.push(block);
    else intro.push(block);
  }
  return { intro, sections };
}

function parseMetaPairs(blocks: DocBlock[]): { pairs: MetaPair[]; rest: DocBlock[] } {
  const pairs: MetaPair[] = [];
  const rest: DocBlock[] = [];
  const metaRe = /^\*\*([^*:]+):\*\*\s*(.+)$/;
  for (const block of blocks) {
    if (block.kind === "paragraph") {
      const m = metaRe.exec(block.text.trim());
      if (m?.[1] && m?.[2]) {
        pairs.push({ label: m[1].trim(), value: m[2].trim() });
        continue;
      }
    }
    rest.push(block);
  }
  return { pairs, rest };
}

function cleanSectionTitle(text: string): string {
  return stripInlineFormatting(text).replace(/^\d+\.\s*/, "").trim();
}

function subHeadingIcon(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes("problem") || lower.includes("masalah")) {
    return { Icon: AlertCircle, cls: "bg-warning-soft text-warning" };
  }
  if (lower.includes("rbac") || lower.includes("role") || lower.includes("akses")) {
    return { Icon: Users, cls: "bg-primary-soft text-primary" };
  }
  if (lower.includes("feature") || lower.includes("fitur") || lower.includes("scope")) {
    return { Icon: ListChecks, cls: "bg-success-soft text-success" };
  }
  if (lower.includes("non-functional") || lower.includes("nfr") || lower.includes("keamanan")) {
    return { Icon: ShieldCheck, cls: "bg-[#f1ebff] text-[#6d3fd1]" };
  }
  if (lower.includes("sequence")) {
    return { Icon: GitBranch, cls: "bg-primary-soft text-primary" };
  }
  if (lower.includes("database") || lower.includes("erd") || lower.includes("tabel")) {
    return { Icon: Database, cls: "bg-[#f1ebff] text-[#6d3fd1]" };
  }
  if (lower.includes("api") || lower.includes("endpoint") || lower.includes("request")) {
    return { Icon: Layers, cls: "bg-success-soft text-success" };
  }
  if (lower.includes("stack") || lower.includes("implementasi") || lower.includes("rekomendasi")) {
    return { Icon: Rocket, cls: "bg-primary-soft text-primary" };
  }
  if (lower.includes("flow") || lower.includes("diagram")) {
    return { Icon: Workflow, cls: "bg-success-soft text-success" };
  }
  return null;
}

function isApiTable(headers: string[]): boolean {
  const h = headers.map((item) => item.toLowerCase());
  return h.length >= 2 && h[0]?.includes("method") && (h[1]?.includes("endpoint") || h[1]?.includes("path"));
}

function SemanticTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  const apiMode = isApiTable(headers);
  return (
    <div className="prd-avoid-break anim-fade-up scroll-thin my-3.5 overflow-x-auto rounded-2xl border border-line bg-white shadow-[0_2px_10px_rgba(16,24,40,.03)]">
      <table className="w-full min-w-[440px] border-collapse text-[12.5px] leading-relaxed">
        <thead className="bg-muted/90">
          <tr>
            {headers.map((header, i) => (
              <th
                key={i}
                className="border-b border-line px-4 py-3 text-left text-[10.5px] font-bold uppercase tracking-[0.07em] text-ink-muted"
              >
                {stripInlineFormatting(header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, ri) => (
            <tr key={ri} className="prd-avoid-break transition-colors hover:bg-primary-soft/25">
              {headers.map((_, ci) => {
                const rawCell = row[ci] ?? "";
                const plain = stripInlineFormatting(rawCell).toUpperCase();
                if (apiMode && ci === 0 && METHOD_STYLES[plain]) {
                  return (
                    <td key={ci} className="px-4 py-3 align-top">
                      <span
                        className={cn(
                          "inline-flex h-6 w-[66px] items-center justify-center rounded-lg border font-mono text-[10.5px] font-bold leading-none shadow-[0_1px_2px_rgba(16,24,40,.04)]",
                          METHOD_STYLES[plain],
                        )}
                      >
                        {plain}
                      </span>
                    </td>
                  );
                }
                if (apiMode && ci === 1) {
                  return (
                    <td key={ci} className="px-4 py-3 align-top font-mono text-[12px] font-semibold text-ink">
                      {stripInlineFormatting(rawCell)}
                    </td>
                  );
                }
                if (apiMode && ci === headers.length - 1 && headers.length >= 4) {
                  return (
                    <td key={ci} className="px-4 py-3 align-top">
                      <Badge variant="neutral">{stripInlineFormatting(rawCell)}</Badge>
                    </td>
                  );
                }
                return (
                  <td key={ci} className="px-4 py-3 align-top text-ink/90">
                    {renderInline(rawCell)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function isDatabaseTableList(items: string[]): boolean {
  if (items.length < 3) return false;
  const matched = items.filter((item) => /^\*\*`?[a-z_][a-z0-9_&\s]*`?\*\*:/i.test(item.trim())).length;
  return matched >= Math.ceil(items.length * 0.7);
}

function DatabaseEntitiesGrid({ items }: { items: string[] }) {
  return (
    <div className="my-3 grid gap-3 sm:grid-cols-2">
      {items.map((item, idx) => {
        const m = /^\*\*`?([^`*]+)`?\*\*:\s*(.+)$/.exec(item.trim());
        if (!m?.[1] || !m?.[2]) {
          return (
            <div key={idx} className="rounded-xl border border-line bg-white p-3.5 text-[12.5px]">
              {renderInline(item)}
            </div>
          );
        }
        const tableName = m[1].trim();
        const cols = m[2]
          .split(/,\s*(?![^()]*\))/)
          .map((c) => c.trim())
          .filter(Boolean);
        return (
          <article
            key={`${tableName}-${idx}`}
            className="prd-avoid-break anim-fade-up rounded-2xl border border-line bg-white p-4 shadow-[0_2px_8px_rgba(16,24,40,.03)] transition-all hover:border-[#c9d8ff] hover:shadow-[0_6px_18px_-8px_rgba(59,111,245,.18)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f1ebff] text-[#6d3fd1]">
                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <h4 className="truncate font-mono text-[12.5px] font-bold text-ink">{tableName}</h4>
              </div>
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                {cols.length} cols
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
              {cols.map((col, ci) => (
                <span
                  key={ci}
                  className="rounded-md border border-line bg-muted/75 px-2 py-0.5 font-mono text-[10.5px] leading-snug text-ink/90"
                >
                  {renderInline(col)}
                </span>
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function FeatureCardsGrid({ items }: { items: FeatureCardItem[] }) {
  const hasDetails = items.some((item) => item.details.length > 0);
  if (!hasDetails) {
    return (
      <ol className="my-3 grid gap-2.5 sm:grid-cols-2">
        {items.map((item, i) => (
          <li
            key={i}
            className="prd-avoid-break flex items-start gap-2.5 rounded-xl border border-line bg-white p-3.5 text-[13px] leading-relaxed text-ink shadow-[0_1px_2px_rgba(16,24,40,.03)]"
          >
            <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary-soft font-mono text-[10.5px] font-bold text-primary">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span className="min-w-0 flex-1">{renderInline(item.title)}</span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <div className="my-3.5 grid gap-3 md:grid-cols-2">
      {items.map((item, i) => (
        <article
          key={i}
          className="prd-avoid-break anim-fade-up rounded-2xl border border-line bg-white p-4 shadow-[0_2px_8px_rgba(16,24,40,.03)] transition-all hover:border-[#c9d8ff] hover:shadow-[0_6px_18px_-8px_rgba(59,111,245,.18)]"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary-soft font-mono text-[10.5px] font-bold text-primary">
              {String(i + 1).padStart(2, "0")}
            </span>
            <h4 className="min-w-0 flex-1 text-[13.5px] font-bold leading-snug tracking-[-0.01em] text-ink">
              {renderInline(item.title)}
            </h4>
          </div>
          {item.details.length > 0 ? (
            <ul className="mt-3 space-y-1.5 border-t border-line pt-2.5">
              {item.details.map((detail, di) => (
                <li key={di} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-muted">
                  <Check className="mt-[3px] h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{renderInline(detail)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function renderBlock(block: DocBlock, key: string) {
  switch (block.kind) {
    case "heading": {
      if (block.level === 3) {
        const iconMeta = subHeadingIcon(block.text);
        return (
          <h3
            key={key}
            id={block.id}
            className="scroll-mt-[84px] mt-5 mb-2 flex items-center gap-2 text-[14.5px] font-bold tracking-[-0.015em] text-ink"
          >
            {iconMeta ? (
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg",
                  iconMeta.cls,
                )}
              >
                <iconMeta.Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : null}
            <span>{stripInlineFormatting(block.text)}</span>
          </h3>
        );
      }
      return (
        <h4
          key={key}
          className="mt-4 mb-1.5 text-[12px] font-bold uppercase tracking-[0.06em] text-ink-muted"
        >
          {stripInlineFormatting(block.text)}
        </h4>
      );
    }
    case "paragraph":
      return (
        <p key={key} className="my-2 text-[13.5px] leading-[1.7] text-ink/90">
          {renderInline(block.text)}
        </p>
      );
    case "ul":
      if (isDatabaseTableList(block.items)) {
        return <DatabaseEntitiesGrid key={key} items={block.items} />;
      }
      return (
        <ul key={key} className="my-2.5 space-y-2 rounded-xl border border-line bg-muted/40 p-4">
          {block.items.map((item, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink/90">
              <span
                className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
    case "ol":
      return <FeatureCardsGrid key={key} items={block.items} />;
    case "table":
      return <SemanticTable key={key} headers={block.headers} rows={block.rows} />;
    case "code":
      if (block.language === "mermaid") {
        return <PrdMermaidBlock key={key} chart={block.code} />;
      }
      return <CodeBlock key={key} language={block.language} code={block.code} />;
    default:
      return null;
  }
}

export function PrdMarkdownDocument({ markdown }: { markdown: string }) {
  const blocks = parseMarkdown(markdown);
  const { intro, sections } = groupBySection(blocks);
  const { pairs: metaPairs, rest: introRest } = parseMetaPairs(intro);

  return (
    <article className="mt-6 text-[13.5px] leading-relaxed text-ink">
      {metaPairs.length > 0 ? (
        <dl className="prd-avoid-break grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3">
          {metaPairs.map((pair, idx) => (
            <div
              key={`${pair.label}-${idx}`}
              className={cn(
                "bg-muted/50 px-4 py-3",
                metaPairs.length === 3 && idx === 2 && "sm:col-span-3",
              )}
            >
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.07em] text-ink-muted">
                {pair.label}
              </dt>
              <dd className="mt-1 text-[13px] font-medium leading-relaxed text-ink">
                {renderInline(pair.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {introRest.map((block, i) => renderBlock(block, `intro-${i}`))}

      {sections.map((section) => {
        const headingId = section.heading?.id ?? `md-sec-${section.sectionNumber}`;
        const title = section.heading ? cleanSectionTitle(section.heading.text) : "Section";
        return (
          <section
            key={headingId}
            aria-labelledby={headingId}
            className="prd-scroll-section mt-9 border-t border-line pt-8"
          >
            <div className="mb-4 flex flex-wrap items-center gap-2.5">
              <span className="rounded-md bg-primary-soft px-2 py-0.5 font-mono text-[10.5px] font-bold text-primary">
                {String(section.sectionNumber).padStart(2, "0")}
              </span>
              <h2
                id={headingId}
                className="scroll-mt-[84px] text-[19px] font-bold tracking-[-0.02em] text-ink"
              >
                {title}
              </h2>
            </div>
            <div>
              {section.blocks.map((block, bi) =>
                renderBlock(block, `${headingId}-${bi}`),
              )}
            </div>
          </section>
        );
      })}
    </article>
  );
}
