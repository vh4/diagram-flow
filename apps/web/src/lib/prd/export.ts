"use client";

import { markdownFilename, prdDocumentToMarkdown, type PrdDocumentV1 } from "@wb/prd-core";

export function buildPrdMarkdown(document: PrdDocumentV1): { content: string; filename: string } {
  return {
    content: prdDocumentToMarkdown(document),
    filename: markdownFilename(document.meta.title),
  };
}

export function downloadPrdMarkdown(document: PrdDocumentV1): string {
  const { content, filename } = buildPrdMarkdown(document);
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  window.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
  return filename;
}
