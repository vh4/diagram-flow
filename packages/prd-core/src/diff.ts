import {
  PRD_SECTION_KEYS,
  PRD_SECTION_LABELS,
  type PrdDocumentV1,
  type PrdSectionKey,
} from "./types";

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const aRecord = a as Record<string, unknown>;
    const bRecord = b as Record<string, unknown>;
    const aKeys = Object.keys(aRecord);
    const bKeys = Object.keys(bRecord);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => Object.prototype.hasOwnProperty.call(bRecord, key) && deepEqual(aRecord[key], bRecord[key]));
  }
  return false;
}

export function diffPrdSections(
  previous: PrdDocumentV1 | null,
  next: PrdDocumentV1,
): PrdSectionKey[] {
  if (!previous) return [...PRD_SECTION_KEYS];
  const changed: PrdSectionKey[] = [];
  for (const key of PRD_SECTION_KEYS) {
    if (!deepEqual(previous[key], next[key])) changed.push(key);
  }
  return changed;
}

export function changedSectionLabels(keys: PrdSectionKey[]): string[] {
  const selected = new Set(keys);
  return PRD_SECTION_KEYS.filter((key) => selected.has(key)).map((key) => PRD_SECTION_LABELS[key]);
}
