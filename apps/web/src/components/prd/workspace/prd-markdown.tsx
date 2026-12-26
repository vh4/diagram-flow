"use client";

import type { ReactNode } from "react";

const INLINE_PATTERN = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;

function renderInline(text: string): ReactNode[] {
  const output: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  INLINE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null = INLINE_PATTERN.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      output.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      output.push(<strong key={`b-${key++}`}>{match[1]}</strong>);
    } else if (match[2] !== undefined) {
      output.push(<code key={`c-${key++}`}>{match[2]}</code>);
    }
    lastIndex = match.index + match[0].length;
    match = INLINE_PATTERN.exec(text);
  }
  if (lastIndex < text.length) {
    output.push(text.slice(lastIndex));
  }
  return output;
}

type MarkdownBlock =
  | { kind: "paragraph"; content: string }
  | { kind: "list"; items: string[] }
  | { kind: "ordered"; items: string[] }
  | { kind: "heading"; level: number; content: string }
  | { kind: "code"; language: string; content: string }
  | { kind: "table"; headers: string[]; rows: string[][] };

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function parseBlocks(text: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let ordered: string[] = [];
  let tableLines: string[] = [];
  let code: { language: string; lines: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", content: paragraph.join(" ") });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length > 0) {
      blocks.push({ kind: "list", items: list });
      list = [];
    }
  };
  const flushOrdered = () => {
    if (ordered.length > 0) {
      blocks.push({ kind: "ordered", items: ordered });
      ordered = [];
    }
  };
  const flushTable = () => {
    if (tableLines.length === 0) return;
    const lines = tableLines;
    tableLines = [];
    if (lines.length >= 2) {
      const headers = splitTableRow(lines[0]);
      const separator = splitTableRow(lines[1]);
      if (separator.length === headers.length && separator.every((cell) => /^:?-{2,}:?$/.test(cell))) {
        blocks.push({
          kind: "table",
          headers,
          rows: lines.slice(2).map(splitTableRow),
        });
        return;
      }
    }
    blocks.push({ kind: "paragraph", content: lines.join(" ") });
  };

  for (const rawLine of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trimEnd();
    const fence = /^\s*```([\w+-]*)\s*$/.exec(line);
    if (code) {
      if (fence) {
        blocks.push({ kind: "code", language: code.language, content: code.lines.join("\n") });
        code = null;
      } else {
        code.lines.push(rawLine);
      }
      continue;
    }
    if (fence) {
      flushParagraph();
      flushList();
      flushOrdered();
      flushTable();
      code = { language: fence[1] ?? "", lines: [] };
      continue;
    }
    if (line.trim() === "") {
      flushParagraph();
      flushList();
      flushOrdered();
      flushTable();
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 1) {
      flushParagraph();
      flushList();
      flushOrdered();
      tableLines.push(trimmed);
      continue;
    }
    flushTable();
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      flushList();
      flushOrdered();
      blocks.push({ kind: "heading", level: heading[1].length, content: heading[2] });
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      flushOrdered();
      list.push(bullet[1]);
      continue;
    }
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      flushParagraph();
      flushList();
      ordered.push(numbered[1]);
      continue;
    }
    flushList();
    flushOrdered();
    paragraph.push(trimmed);
  }
  if (code) {
    blocks.push({ kind: "code", language: code.language, content: code.lines.join("\n") });
  }
  flushParagraph();
  flushList();
  flushOrdered();
  flushTable();
  return blocks;
}

export function PrdMarkdown({
  text,
  caret = false,
  className,
}: {
  text: string;
  caret?: boolean;
  className?: string;
}) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) {
    return caret ? (
      <div className="wb-md text-[13px] leading-relaxed text-ink">
        <p>
          <span className="wb-caret" aria-hidden="true" />
        </p>
      </div>
    ) : null;
  }
  return (
    <div className={`wb-md break-words text-[13px] leading-relaxed text-ink ${className ?? ""}`}>
      {blocks.map((block, blockIndex) => {
        const isLastBlock = blockIndex === blocks.length - 1;
        if (block.kind === "paragraph") {
          return (
            <p key={blockIndex}>
              {renderInline(block.content)}
              {caret && isLastBlock ? <span className="wb-caret" aria-hidden="true" /> : null}
            </p>
          );
        }
        if (block.kind === "heading") {
          return (
            <h4 key={blockIndex} className={block.level <= 2 ? "wb-md-heading" : "wb-md-subheading"}>
              {renderInline(block.content)}
              {caret && isLastBlock ? <span className="wb-caret" aria-hidden="true" /> : null}
            </h4>
          );
        }
        if (block.kind === "code") {
          return (
            <pre key={blockIndex} data-language={block.language || undefined}>
              <code>{block.content}</code>
            </pre>
          );
        }
        if (block.kind === "table") {
          return (
            <div key={blockIndex} className="wb-md-table-wrap scroll-thin">
              <table>
                <thead>
                  <tr>
                    {block.headers.map((header, headerIndex) => (
                      <th key={headerIndex}>{renderInline(header)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {block.headers.map((_, cellIndex) => (
                        <td key={cellIndex}>{renderInline(row[cellIndex] ?? "")}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === "ordered") {
          return (
            <ol key={blockIndex}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  {renderInline(item)}
                  {caret && isLastBlock && itemIndex === block.items.length - 1 ? (
                    <span className="wb-caret" aria-hidden="true" />
                  ) : null}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <ul key={blockIndex}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                {renderInline(item)}
                {caret && isLastBlock && itemIndex === block.items.length - 1 ? (
                  <span className="wb-caret" aria-hidden="true" />
                ) : null}
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
