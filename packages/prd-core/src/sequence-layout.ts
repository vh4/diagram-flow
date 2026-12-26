import {
  PRD_MAX_BLOCK_LABEL_LINES,
  PRD_MAX_LABEL_LINES,
  PRD_MAX_NOTE_LINES,
  PRD_MAX_PARTICIPANT_NAME_LINES,
  type ParticipantKind,
  type SequenceDiagram,
  type SequenceStep,
} from "./types";

export const SEQ_COL_WIDTH = 184;
export const SEQ_BOX_WIDTH = 156;
export const SEQ_HEADER_HEIGHT = 44;
export const SEQ_SIDE_PADDING = 24;
export const SEQ_FIRST_ROW_Y = 72;
export const SEQ_MESSAGE_ROW_HEIGHT = 46;
export const SEQ_SELF_MESSAGE_ROW_HEIGHT = 62;
export const SEQ_NOTE_PADDING = 10;
export const SEQ_BLOCK_HEADER_HEIGHT = 30;
export const SEQ_BLOCK_INNER_PADDING = 12;
export const SEQ_BRANCH_SEPARATOR_HEIGHT = 26;
export const SEQ_BOTTOM_PADDING = 16;
export const SEQ_MIN_LABEL_GAP = 96;
export const SEQ_MIN_WIDTH = 640;
export const SEQ_MIN_BLOCK_WIDTH = 220;
export const SEQ_HEADER_TOP = 16;
export const SEQ_FONT_SIZE = 11;

const CHAR_WIDTH = 6.2;
const LINE_HEIGHT = 13;

export interface SequenceLayoutParticipant {
  id: string;
  name: string;
  kind: ParticipantKind;
  index: number;
  centerX: number;
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  nameLines: string[];
}

export interface SequenceLayoutMessage {
  kind: "message";
  from: string;
  to: string;
  style: "sync" | "async" | "return";
  self: boolean;
  x1: number;
  x2: number;
  lineY: number;
  labelLines: string[];
  labelX: number;
  labelY: number;
  labelAnchor: "start" | "middle" | "end";
  loopDirection: 1 | -1;
  loopTop: number;
  loopBottom: number;
}

export interface SequenceLayoutNote {
  kind: "note";
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;
  lines: string[];
  lineHeight: number;
}

export interface SequenceLayoutConditionRow {
  y: number;
  divider: boolean;
  x1: number;
  x2: number;
  lines: string[];
  labelX: number;
  labelY: number;
}

export interface SequenceLayoutBlock {
  kind: "block";
  variant: "alt" | "opt" | "loop";
  frameX: number;
  frameY: number;
  frameWidth: number;
  frameHeight: number;
  tag: string;
  labelLines: string[];
  labelX: number;
  labelY: number;
  conditions: SequenceLayoutConditionRow[];
}

export type SequenceLayoutItem = SequenceLayoutMessage | SequenceLayoutNote | SequenceLayoutBlock;

export interface SequenceLifeline {
  x: number;
  y1: number;
  y2: number;
}

export interface SequenceLayout {
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  participants: SequenceLayoutParticipant[];
  lifelines: SequenceLifeline[];
  items: SequenceLayoutItem[];
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const budget = Math.max(6, Math.floor(maxChars));
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [""];
  const words = normalized.split(" ");
  const lines: string[] = [];
  let current = "";

  const pushChunked = (word: string) => {
    let rest = word;
    while (rest.length > budget) {
      if (current) {
        lines.push(current);
        current = "";
        if (lines.length >= maxLines) return;
      }
      lines.push(rest.slice(0, budget - 1) + "…");
      rest = rest.slice(budget - 1);
      if (lines.length >= maxLines) return;
    }
    current = rest;
  };

  for (const word of words) {
    if (lines.length >= maxLines) break;
    if (word.length > budget) {
      pushChunked(word);
      continue;
    }
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= budget) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === 0) lines.push("");
  const truncated = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    const last = truncated[maxLines - 1] ?? "";
    truncated[maxLines - 1] = `${last.slice(0, Math.max(1, budget - 2))}…`;
  }
  return truncated;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function collectParticipantIds(steps: SequenceStep[], out: Set<string>): void {
  for (const step of steps) {
    if (step.kind === "message") {
      out.add(step.from);
      out.add(step.to);
    } else if (step.kind === "note") {
      out.add(step.participant);
    } else if (step.kind === "alt") {
      for (const branch of step.branches) collectParticipantIds(branch.steps, out);
    } else {
      collectParticipantIds(step.steps, out);
    }
  }
}

export function layoutSequenceDiagram(diagram: SequenceDiagram): SequenceLayout {
  const participants = diagram.participants;
  const count = participants.length;
  const width = Math.max(SEQ_MIN_WIDTH, count * SEQ_COL_WIDTH + SEQ_SIDE_PADDING * 2);
  const columnsStart = (width - count * SEQ_COL_WIDTH) / 2;
  const centerById = new Map<string, number>();
  const indexById = new Map<string, number>();

  const layoutParticipants: SequenceLayoutParticipant[] = participants.map((participant, index) => {
    const centerX = columnsStart + index * SEQ_COL_WIDTH + SEQ_COL_WIDTH / 2;
    centerById.set(participant.id, centerX);
    indexById.set(participant.id, index);
    const available = SEQ_BOX_WIDTH - 16;
    return {
      id: participant.id,
      name: participant.name,
      kind: participant.kind,
      index,
      centerX,
      boxX: centerX - SEQ_BOX_WIDTH / 2,
      boxY: SEQ_HEADER_TOP,
      boxWidth: SEQ_BOX_WIDTH,
      boxHeight: SEQ_HEADER_HEIGHT,
      nameLines: wrapText(participant.name, available / CHAR_WIDTH, PRD_MAX_PARTICIPANT_NAME_LINES),
    };
  });

  const items: SequenceLayoutItem[] = [];
  let cursorY = SEQ_FIRST_ROW_Y;

  const layoutSteps = (steps: SequenceStep[], startY: number, depth: number): number => {
    let cursor = startY;
    for (const step of steps) {
      if (step.kind === "message") {
        const fromX = centerById.get(step.from) ?? 0;
        const toX = centerById.get(step.to) ?? 0;
        const self = step.from === step.to;
        if (self) {
          const direction: 1 | -1 = fromX + 48 <= width - SEQ_SIDE_PADDING ? 1 : -1;
          const lineY = cursor + 24;
          const loopBottom = cursor + 42;
          const labelMaxWidth = 150;
          const labelLines = wrapText(step.label, labelMaxWidth / CHAR_WIDTH, PRD_MAX_LABEL_LINES);
          items.push({
            kind: "message",
            from: step.from,
            to: step.to,
            style: step.style,
            self: true,
            x1: fromX,
            x2: fromX + 40 * direction,
            lineY,
            labelLines,
            labelX: fromX + direction * 48,
            labelY: cursor + 30,
            labelAnchor: direction === 1 ? "start" : "end",
            loopDirection: direction,
            loopTop: lineY,
            loopBottom,
          });
          cursor += SEQ_SELF_MESSAGE_ROW_HEIGHT;
        } else {
          const lineY = cursor + SEQ_MESSAGE_ROW_HEIGHT - 4;
          const availableWidth = Math.max(SEQ_MIN_LABEL_GAP, Math.abs(toX - fromX) - 12);
          const labelLines = wrapText(step.label, availableWidth / CHAR_WIDTH, PRD_MAX_LABEL_LINES);
          items.push({
            kind: "message",
            from: step.from,
            to: step.to,
            style: step.style,
            self: false,
            x1: fromX,
            x2: toX,
            lineY,
            labelLines,
            labelX: (fromX + toX) / 2,
            labelY: lineY - 9 - (labelLines.length - 1) * LINE_HEIGHT,
            labelAnchor: "middle",
            loopDirection: 1,
            loopTop: lineY,
            loopBottom: lineY,
          });
          cursor += SEQ_MESSAGE_ROW_HEIGHT;
        }
        continue;
      }

      if (step.kind === "note") {
        const centerX = centerById.get(step.participant) ?? 0;
        const noteWidth = Math.min(SEQ_COL_WIDTH * 1.5, width - SEQ_SIDE_PADDING * 2);
        let noteX = centerX + 10;
        if (noteX + noteWidth > width - SEQ_SIDE_PADDING) {
          noteX = Math.max(SEQ_SIDE_PADDING, centerX - 10 - noteWidth);
        }
        noteX = clamp(noteX, SEQ_SIDE_PADDING, width - SEQ_SIDE_PADDING - noteWidth);
        const lines = wrapText(step.text, (noteWidth - SEQ_NOTE_PADDING * 2) / CHAR_WIDTH, PRD_MAX_NOTE_LINES);
        const noteHeight = SEQ_NOTE_PADDING * 2 + lines.length * 14;
        items.push({
          kind: "note",
          x: noteX,
          y: cursor + 2,
          width: noteWidth,
          height: noteHeight,
          padding: SEQ_NOTE_PADDING,
          lines,
          lineHeight: 14,
        });
        cursor += noteHeight + 8;
        continue;
      }

      const nextDepth = depth + 1;
      const referenced = new Set<string>();
      if (step.kind === "alt") {
        for (const branch of step.branches) collectParticipantIds(branch.steps, referenced);
      } else {
        collectParticipantIds(step.steps, referenced);
      }
      const indices = [...referenced]
        .map((id) => indexById.get(id))
        .filter((value): value is number => value !== undefined);
      if (indices.length === 0) {
        indices.push(0);
      }
      const leftCenter = centerById.get(participants[Math.min(...indices)].id) ?? 0;
      const rightCenter = centerById.get(participants[Math.max(...indices)].id) ?? 0;
      let frameLeft = leftCenter - 16;
      let frameRight = rightCenter + 16;
      if (frameRight - frameLeft < SEQ_MIN_BLOCK_WIDTH) {
        const mid = (frameLeft + frameRight) / 2;
        frameLeft = mid - SEQ_MIN_BLOCK_WIDTH / 2;
        frameRight = mid + SEQ_MIN_BLOCK_WIDTH / 2;
      }
      const inset = (nextDepth - 1) * 8;
      frameLeft = clamp(frameLeft + inset, 8, width - 8 - 160);
      frameRight = clamp(frameRight - inset, frameLeft + 160, width - 8);
      const frameX = frameLeft;
      const frameWidth = frameRight - frameLeft;
      const frameY = cursor;

      const block: SequenceLayoutBlock = {
        kind: "block",
        variant: step.kind,
        frameX,
        frameY,
        frameWidth,
        frameHeight: 0,
        tag: step.kind,
        labelLines: [],
        labelX: frameX + 42,
        labelY: frameY + 19,
        conditions: [],
      };
      items.push(block);

      const innerPadding = SEQ_BLOCK_INNER_PADDING;
      const labelMaxChars = Math.max(8, (frameWidth - 54) / CHAR_WIDTH);
      const labelWrapped = wrapText(step.label, labelMaxChars, PRD_MAX_BLOCK_LABEL_LINES);
      const limited = labelWrapped.join(" ").slice(0, 40);
      block.labelLines = wrapText(limited, labelMaxChars, PRD_MAX_BLOCK_LABEL_LINES);

      let contentY = frameY + SEQ_BLOCK_HEADER_HEIGHT + innerPadding;
      if (step.kind === "alt") {
        step.branches.forEach((branch, branchIndex) => {
          const rowY = contentY;
          const lines = wrapText(
            `[${branch.condition}]`,
            Math.max(8, (frameWidth - 30) / CHAR_WIDTH),
            2,
          );
          block.conditions.push({
            y: rowY,
            divider: branchIndex > 0,
            x1: frameX + 1,
            x2: frameX + frameWidth - 1,
            lines,
            labelX: frameX + 18,
            labelY: rowY + 18,
          });
          contentY = rowY + SEQ_BRANCH_SEPARATOR_HEIGHT;
          contentY = layoutSteps(branch.steps, contentY, nextDepth);
        });
        block.frameHeight = contentY - frameY + innerPadding;
        cursor = frameY + block.frameHeight + 10;
      } else {
        contentY = layoutSteps(step.steps, contentY, nextDepth);
        block.frameHeight = contentY - frameY + innerPadding;
        cursor = frameY + block.frameHeight + 10;
      }
    }
    return cursor;
  };

  cursorY = layoutSteps(diagram.steps, cursorY, 0);
  const height = Math.max(180, Math.ceil(cursorY + SEQ_BOTTOM_PADDING));
  const lifelines: SequenceLifeline[] = layoutParticipants.map((participant) => ({
    x: participant.centerX,
    y1: participant.boxY + participant.boxHeight,
    y2: height - SEQ_BOTTOM_PADDING,
  }));

  return {
    width,
    height,
    fontSize: SEQ_FONT_SIZE,
    lineHeight: LINE_HEIGHT,
    participants: layoutParticipants,
    lifelines,
    items,
  };
}
