"use client";

import { useId, useMemo } from "react";
import {
  layoutSequenceDiagram,
  type ParticipantKind,
  type SequenceDiagram,
  type SequenceLayout,
  type SequenceLayoutBlock,
  type SequenceLayoutMessage,
  type SequenceLayoutNote,
  type SequenceLayoutParticipant,
  type SequenceStep,
} from "@wb/prd-core";
import { cn } from "@/lib/utils";

const KIND_STYLE: Record<ParticipantKind, { fill: string; stroke: string }> = {
  actor: { fill: "#EEF3FF", stroke: "#C7D7FF" },
  client: { fill: "#EFF8FF", stroke: "#C4E1FB" },
  service: { fill: "#EEF1FF", stroke: "#C9D2FF" },
  database: { fill: "#F4F0FF", stroke: "#D9CEFB" },
  external: { fill: "#FFF6E8", stroke: "#F2D8AE" },
};

const MESSAGE_COLOR = "#475467";
const RETURN_COLOR = "#667085";
const TEXT_MUTED = "#475467";
const TEXT_INK = "#101828";

function countLeafSteps(steps: SequenceStep[]): number {
  let count = 0;
  for (const step of steps) {
    if (step.kind === "message" || step.kind === "note") count += 1;
    else if (step.kind === "alt") {
      for (const branch of step.branches) count += countLeafSteps(branch.steps);
    } else count += countLeafSteps(step.steps);
  }
  return count;
}

export function sequenceStepCount(diagram: SequenceDiagram): number {
  return countLeafSteps(diagram.steps);
}

function SvgLines({
  lines,
  x,
  y,
  lineHeight,
  className,
}: {
  lines: string[];
  x: number;
  y: number;
  lineHeight: number;
  className?: string;
}) {
  return (
    <>
      {lines.map((line, index) => (
        <tspan key={index} x={x} y={y + index * lineHeight}>
          {line}
        </tspan>
      ))}
    </>
  );
}

function ParticipantBox({ participant }: { participant: SequenceLayoutParticipant }) {
  const palette = KIND_STYLE[participant.kind] ?? KIND_STYLE.service;
  const lineCount = participant.nameLines.length;
  const firstBaseline =
    lineCount <= 1
      ? participant.boxY + participant.boxHeight / 2 + 4
      : participant.boxY + 20;
  return (
    <g>
      <rect
        x={participant.boxX}
        y={participant.boxY}
        width={participant.boxWidth}
        height={participant.boxHeight}
        rx={9}
        fill={palette.fill}
        stroke={palette.stroke}
        strokeWidth={1}
      />
      <text
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
        fill={TEXT_INK}
        fontFamily="var(--font-sans)"
      >
        <SvgLines
          lines={participant.nameLines}
          x={participant.centerX}
          y={firstBaseline}
          lineHeight={13}
        />
      </text>
    </g>
  );
}

function MessageShape({
  item,
  layout,
  uid,
}: {
  item: SequenceLayoutMessage;
  layout: SequenceLayout;
  uid: string;
}) {
  const isReturn = item.style === "return";
  const stroke = isReturn ? RETURN_COLOR : MESSAGE_COLOR;
  const dash = isReturn ? "5 4" : undefined;
  const marker = item.style === "sync" ? `url(#${uid}-sync)` : `url(#${uid}-open)`;
  const label = (
    <text
      textAnchor={item.labelAnchor}
      fontSize={layout.fontSize}
      fontWeight={500}
      fill={TEXT_MUTED}
      fontFamily="var(--font-sans)"
    >
      <SvgLines
        lines={item.labelLines}
        x={item.labelX}
        y={item.labelY}
        lineHeight={layout.lineHeight}
      />
    </text>
  );

  if (item.self) {
    const dir = item.loopDirection;
    const r = 5;
    const x1 = item.x1;
    const x2 = item.x2;
    const top = item.loopTop;
    const bottom = item.loopBottom;
    const path =
      dir === 1
        ? `M ${x1} ${top} L ${x2 - r} ${top} Q ${x2} ${top} ${x2} ${top + r} L ${x2} ${bottom - r} Q ${x2} ${bottom} ${x2 - r} ${bottom} L ${x1} ${bottom}`
        : `M ${x1} ${top} L ${x2 + r} ${top} Q ${x2} ${top} ${x2} ${top + r} L ${x2} ${bottom - r} Q ${x2} ${bottom} ${x2 + r} ${bottom} L ${x1} ${bottom}`;
    return (
      <g>
        <path
          d={path}
          fill="none"
          stroke={stroke}
          strokeWidth={1.5}
          strokeDasharray={dash}
          strokeLinecap="round"
          strokeLinejoin="round"
          markerEnd={marker}
        />
        {label}
      </g>
    );
  }

  return (
    <g>
      <line
        x1={item.x1}
        y1={item.lineY}
        x2={item.x2}
        y2={item.lineY}
        stroke={stroke}
        strokeWidth={1.5}
        strokeDasharray={dash}
        markerEnd={marker}
      />
      {label}
    </g>
  );
}

function NoteShape({ item, layout }: { item: SequenceLayoutNote; layout: SequenceLayout }) {
  return (
    <g>
      <rect
        x={item.x}
        y={item.y}
        width={item.width}
        height={item.height}
        rx={6}
        fill="#FFF8E6"
        stroke="#F0D6A0"
        strokeWidth={1}
      />
      <path
        d={`M ${item.x + item.width - 11} ${item.y} L ${item.x + item.width} ${item.y + 11} L ${item.x + item.width - 11} ${item.y + 11} Z`}
        fill="#F0D6A0"
      />
      <text
        fontSize={10.5}
        fontWeight={500}
        fill="#6B4E16"
        fontFamily="var(--font-sans)"
      >
        <SvgLines
          lines={item.lines}
          x={item.x + item.padding}
          y={item.y + item.padding + 11}
          lineHeight={item.lineHeight || layout.lineHeight}
        />
      </text>
    </g>
  );
}

function BlockBackground({ block }: { block: SequenceLayoutBlock }) {
  return (
    <rect
      x={block.frameX}
      y={block.frameY}
      width={block.frameWidth}
      height={block.frameHeight}
      rx={10}
      fill="rgba(246, 248, 252, 0.82)"
    />
  );
}

function BlockFrame({ block }: { block: SequenceLayoutBlock }) {
  const tagWidth = block.tag.length > 3 ? 36 : 30;
  const tagX = block.frameX + 8;
  const tagY = block.frameY + 7;
  return (
    <g>
      <rect
        x={block.frameX}
        y={block.frameY}
        width={block.frameWidth}
        height={block.frameHeight}
        rx={10}
        fill="none"
        stroke="#C3CEDF"
        strokeWidth={1}
      />
      <rect x={tagX} y={tagY} width={tagWidth} height={17} rx={4} fill="#EAF0FF" stroke="#D6E2FF" />
      <text
        x={tagX + tagWidth / 2}
        y={tagY + 12}
        textAnchor="middle"
        fontSize={8.5}
        fontWeight={700}
        letterSpacing="0.06em"
        fill="#2C5BD9"
        fontFamily="var(--font-sans)"
        style={{ textTransform: "uppercase" }}
      >
        {block.tag.toUpperCase()}
      </text>
      <text fontSize={10.5} fontWeight={600} fill="#344054" fontFamily="var(--font-sans)">
        <SvgLines lines={block.labelLines} x={block.labelX} y={block.labelY} lineHeight={12.5} />
      </text>
      {block.conditions.map((condition, index) => (
        <g key={index}>
          {condition.divider ? (
            <line
              x1={condition.x1}
              y1={condition.y}
              x2={condition.x2}
              y2={condition.y}
              stroke="#C7D0E0"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
          ) : null}
          <text fontSize={10} fontWeight={600} fill="#344054" fontFamily="var(--font-sans)">
            <SvgLines
              lines={condition.lines}
              x={condition.labelX}
              y={condition.labelY}
              lineHeight={12}
            />
          </text>
        </g>
      ))}
    </g>
  );
}

export function SequenceDiagramSvg({
  diagram,
  fluid = false,
  className,
  ariaLabel,
}: {
  diagram: SequenceDiagram;
  fluid?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const layout = useMemo(() => layoutSequenceDiagram(diagram), [diagram]);
  const blocks = useMemo(
    () => layout.items.filter((item): item is SequenceLayoutBlock => item.kind === "block"),
    [layout],
  );
  const leaves = useMemo(
    () =>
      layout.items.filter(
        (item): item is SequenceLayoutMessage | SequenceLayoutNote =>
          item.kind === "message" || item.kind === "note",
      ),
    [layout],
  );
  const label =
    ariaLabel ??
    `${diagram.title}. Sequence diagram with ${diagram.participants.length} participants and ${sequenceStepCount(diagram)} steps. Switch to Steps for a text list of the sequence.`;

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={fluid ? undefined : layout.width}
      height={fluid ? undefined : layout.height}
      preserveAspectRatio="xMidYMin meet"
      className={cn("block", fluid ? "h-auto w-full" : "max-w-none", className)}
      style={{ fontFamily: "var(--font-sans)" }}
      data-prd-sequence={diagram.id}
    >
      <defs>
        <marker
          id={`${uid}-sync`}
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={7}
          markerHeight={7}
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 Z" fill={MESSAGE_COLOR} />
        </marker>
        <marker
          id={`${uid}-open`}
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={8}
          markerHeight={8}
          orient="auto-start-reverse"
        >
          <path
            d="M 1 1 L 9 5 L 1 9"
            fill="none"
            stroke={MESSAGE_COLOR}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      <rect x={0} y={0} width={layout.width} height={layout.height} fill="#FFFFFF" />

      {blocks.map((block, index) => (
        <BlockBackground key={`bg-${index}`} block={block} />
      ))}

      {layout.lifelines.map((lifeline, index) => (
        <line
          key={`life-${index}`}
          x1={lifeline.x}
          y1={lifeline.y1}
          x2={lifeline.x}
          y2={lifeline.y2}
          stroke="#B7C1D3"
          strokeWidth={1.2}
          strokeDasharray="4 4"
        />
      ))}

      {layout.participants.map((participant) => (
        <ParticipantBox key={participant.id} participant={participant} />
      ))}

      {leaves.map((item, index) =>
        item.kind === "note" ? (
          <NoteShape key={`note-${index}`} item={item} layout={layout} />
        ) : (
          <MessageShape key={`msg-${index}`} item={item} layout={layout} uid={uid} />
        ),
      )}

      {blocks.map((block, index) => (
        <BlockFrame key={`frame-${index}`} block={block} />
      ))}
    </svg>
  );
}
