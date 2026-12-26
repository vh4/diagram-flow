import { Position, getSmoothStepPath } from "@xyflow/react";
import {
  NODE_DEFS,
  NODE_HEIGHT,
  NODE_WIDTH,
  getOutputLabel,
  isBranchType,
  type FlowDocument,
  type FlowNode,
  type FlowNodeType,
  type NodeDef,
  type PlaybackPlan,
} from "@wb/flow-core";

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 30;
const BITRATE = 6_000_000;

const COLORS = {
  canvas: "#eef2fa",
  surface: "#ffffff",
  stage: "#fbfcff",
  ink: "#0f172a",
  inkSoft: "#475569",
  muted: "#64748b",
  line: "#e2e8f2",
  lineSoft: "#e8edf6",
  dot: "#dce4f2",
  primary: "#3b6ff5",
  primaryDark: "#2454d8",
  primarySoft: "#f4f7ff",
  violet: "#7c5cfc",
  success: "#16a36a",
  danger: "#e0454b",
  warning: "#f97316",
  edgeIdle: "#8a96aa",
} as const;

const STAGE = { x: 40, y: 104, w: 1272, h: 940 };
const STAGE_CX = STAGE.x + STAGE.w / 2;
const STAGE_CY = STAGE.y + STAGE.h / 2;
const STAGE_BORDER = "rgba(203,213,225,0.78)";
const ALERT = {
  x: 1348,
  y: 124,
  w: 520,
  maxH: 900,
  minH: 372,
  radius: 26,
  padX: 32,
  padTop: 32,
  padBottom: 26,
};
const ALERT_CONTENT_X = ALERT.x + ALERT.padX;
const ALERT_CONTENT_W = ALERT.w - ALERT.padX * 2;
const ALERT_TOP_ROW_Y = ALERT.y + ALERT.padTop;
const ALERT_ICON_SIZE = 56;
const ALERT_TITLE_TOP = ALERT_TOP_ROW_Y + ALERT_ICON_SIZE + 26;
const ALERT_DIVIDER_GAP = 18;
const ALERT_DESC_GAP = 20;
const ALERT_FOOTER_GAP = 26;
const ALERT_TRACK_H = 6;
const ALERT_BOTTOM_PAD = 26;

const NODE_DRAW_W = 336;
const NODE_DRAW_H = 104;
const NODE_RADIUS = 18;
const NODE_PAD = 16;
const NODE_ICON_TILE = 46;
const NODE_ICON_GAP = 12;
const NODE_TITLE_FONT = 20;
const NODE_SUBTITLE_FONT = 14;
const WORLD_X_SCALE = 1.38;
const WORLD_Y_SCALE = 1.2;
const VIEW_FIT_PAD_X = 64;
const VIEW_FIT_PAD_Y = 64;
const MIN_OVERVIEW_ZOOM = 0.86;
const MAX_OVERVIEW_ZOOM = 1.12;
const FOLLOW_ZOOM = 1;
const MINIMAP = { w: 236, h: 158, margin: 18 };

interface DetailLayout {
  titleFont: number;
  titleLines: string[];
  titleLineHeight: number;
  descFont: number;
  descLines: string[];
  descLineHeight: number;
  descEmpty: boolean;
  subtitle: string;
  titleTop: number;
  descTop: number;
  cardHeight: number;
}

interface SceneNode {
  node: FlowNode;
  type: FlowNodeType;
  def: NodeDef;
  worldX: number;
  worldY: number;
  w: number;
  h: number;
  titleLines: string[];
  subtitle: string;
  titleFont: number;
  subtitleFont: number;
  iconTile: number;
  iconGlyph: number;
  detail: DetailLayout;
}

interface SceneEdge {
  id: string;
  sourceId: string;
  targetId: string;
  path: Path2D;
  length: number;
  labelX: number;
  labelY: number;
  targetX: number;
  targetY: number;
  label?: string;
  tone?: "true" | "false";
}

interface SceneBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

interface SceneView {
  mode: "overview" | "follow";
  zoom: number;
  centerX: number;
  centerY: number;
}

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface Scene {
  title: string;
  plan: PlaybackPlan;
  font: string;
  nodes: Map<string, SceneNode>;
  orderedNodes: SceneNode[];
  edges: SceneEdge[];
  nodeOrder: string[];
  bounds: SceneBounds;
  view: SceneView;
  base: HTMLCanvasElement;
}

export interface ExportPreviewVideoInput {
  document: FlowDocument;
  title: string;
  plan: PlaybackPlan;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface ExportPreviewVideoResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function easeOutCubic(value: number): number {
  const t = 1 - clamp(value, 0, 1);
  return 1 - t * t * t;
}

function easeInOutCubic(value: number): number {
  const t = clamp(value, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const value = hex.trim().replace("#", "");
  if (value.length !== 6) return null;
  const parsed = Number.parseInt(value, 16);
  if (!Number.isFinite(parsed)) return null;
  return { r: (parsed >> 16) & 255, g: (parsed >> 8) & 255, b: parsed & 255 };
}

function hexToRgba(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(59,111,245,${alpha})`;
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
}

function mixHex(hex: string, target: string, amount: number): string {
  const from = hexToRgb(hex);
  const to = hexToRgb(target);
  if (!from || !to) return target;
  const t = clamp(amount, 0, 1);
  const r = Math.round(from.r + (to.r - from.r) * t);
  const g = Math.round(from.g + (to.g - from.g) * t);
  const b = Math.round(from.b + (to.b - from.b) * t);
  return `rgb(${r},${g},${b})`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (text.length === 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}…`;
    if (ctx.measureText(candidate).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  if (low <= 0) return "…";
  return `${text.slice(0, low).trimEnd()}…`;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r/g, "").split("\n");
  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      if (lines.length > 0) lines.push("");
      continue;
    }
    let current = "";
    for (const rawWord of trimmed.split(/\s+/)) {
      let word = rawWord;
      while (ctx.measureText(word).width > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxWidth) cut -= 1;
        if (current) {
          lines.push(current);
          current = "";
        }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      if (!word) continue;
      const candidate = current ? `${current} ${word}` : word;
      if (!current || ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [""];
}

function formatClock(ms: number): string {
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function createPathMeasurer(): { measure: (d: string) => number; dispose: () => void } {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.style.left = "-9999px";
  svg.style.top = "-9999px";
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.appendChild(path);
  document.body.appendChild(svg);
  return {
    measure(d: string): number {
      path.setAttribute("d", d);
      const length = path.getTotalLength();
      return Number.isFinite(length) && length > 0 ? length : 1;
    },
    dispose(): void {
      svg.remove();
    },
  };
}

function computeDetailLayout(
  measureCtx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  description: string,
  font: string,
): DetailLayout {
  let titleFont = 30;
  let titleLines: string[] = [];
  for (; titleFont >= 24; titleFont -= 2) {
    measureCtx.font = `700 ${titleFont}px ${font}`;
    titleLines = wrapText(measureCtx, title, ALERT_CONTENT_W);
    if (titleLines.length <= 3) break;
  }
  if (titleLines.length > 3) {
    titleFont = 24;
    measureCtx.font = `700 ${titleFont}px ${font}`;
    titleLines = wrapText(measureCtx, title, ALERT_CONTENT_W);
    titleLines = titleLines.slice(0, 3);
    titleLines[2] = truncateText(measureCtx, titleLines[2] ?? "", ALERT_CONTENT_W);
  }
  titleFont = Math.min(30, Math.max(24, titleFont));
  const titleLineHeight = Math.round(titleFont * 1.25);
  const titleTop = ALERT_TITLE_TOP;
  const descTop =
    titleTop + titleLines.length * titleLineHeight + ALERT_DIVIDER_GAP + 1.5 + ALERT_DESC_GAP;
  const maxDescBottom =
    ALERT.y + ALERT.maxH - (ALERT_BOTTOM_PAD + ALERT_TRACK_H + 14 + 8 + ALERT_FOOTER_GAP);
  const descMaxHeight = Math.max(24, maxDescBottom - descTop);
  const descEmpty = description.trim().length === 0;
  const descText = descEmpty ? "No description provided for this step yet." : description.trim();

  let descFont = 21;
  let descLines: string[] = [];
  let descLineHeight = Math.round(descFont * 1.55);
  for (; descFont >= 16; descFont -= 1) {
    measureCtx.font = `400 ${descFont}px ${font}`;
    descLineHeight = Math.round(descFont * 1.55);
    descLines = wrapText(measureCtx, descText, ALERT_CONTENT_W);
    if (descLines.length * descLineHeight <= descMaxHeight) break;
  }
  if (descFont < 16) {
    descFont = 16;
    measureCtx.font = `400 ${descFont}px ${font}`;
    descLineHeight = Math.round(descFont * 1.55);
    descLines = wrapText(measureCtx, descText, ALERT_CONTENT_W);
    const maxLines = Math.max(1, Math.floor(descMaxHeight / descLineHeight));
    if (descLines.length > maxLines) {
      descLines = descLines.slice(0, maxLines);
      descLines[maxLines - 1] = truncateText(measureCtx, descLines[maxLines - 1] ?? "", ALERT_CONTENT_W);
    }
  }

  measureCtx.font = `500 16px ${font}`;
  const subtitleText = truncateText(measureCtx, subtitle, ALERT_CONTENT_W - ALERT_ICON_SIZE - 16 - 58);
  const descBottom = descTop + descLines.length * descLineHeight;
  const cardHeight = clamp(
    descBottom + ALERT_FOOTER_GAP + 14 + 8 + ALERT_TRACK_H + ALERT_BOTTOM_PAD - ALERT.y,
    ALERT.minH,
    ALERT.maxH,
  );

  return {
    titleFont,
    titleLines,
    titleLineHeight,
    descFont,
    descLines,
    descLineHeight,
    descEmpty,
    subtitle: subtitleText,
    titleTop,
    descTop,
    cardHeight,
  };
}

function createScene(
  input: ExportPreviewVideoInput,
  font: string,
  measure: (d: string) => number,
): Scene {
  const { document: flowDocument, title, plan } = input;
  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = 32;
  measureCanvas.height = 32;
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) throw new Error("Canvas 2D isn't available in this browser.");

  const worldCenters = new Map<string, { x: number; y: number }>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of flowDocument.nodes) {
    const x = (node.position.x + NODE_WIDTH / 2) * WORLD_X_SCALE;
    const y = (node.position.y + NODE_HEIGHT / 2) * WORLD_Y_SCALE;
    worldCenters.set(node.id, { x, y });
    minX = Math.min(minX, x - NODE_DRAW_W / 2);
    minY = Math.min(minY, y - NODE_DRAW_H / 2);
    maxX = Math.max(maxX, x + NODE_DRAW_W / 2);
    maxY = Math.max(maxY, y + NODE_DRAW_H / 2);
  }
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const bounds: SceneBounds = {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };

  const textW = NODE_DRAW_W - NODE_PAD * 2 - NODE_ICON_TILE - NODE_ICON_GAP;
  const nodes = new Map<string, SceneNode>();
  const orderedNodes: SceneNode[] = [];
  for (const node of flowDocument.nodes) {
    const center = worldCenters.get(node.id)!;
    const type = (NODE_DEFS[node.type] ? node.type : "action") as FlowNodeType;
    const def = NODE_DEFS[type];
    const rawTitle = (node.data.title ?? "").trim() || def.label;
    const rawSubtitle = (node.data.subtitle ?? "").trim() || def.defaultSubtitle;

    measureCtx.font = `600 ${NODE_TITLE_FONT}px ${font}`;
    let titleLines = wrapText(measureCtx, rawTitle, textW);
    if (titleLines.length > 2) {
      titleLines = titleLines.slice(0, 2);
      titleLines[1] = truncateText(measureCtx, titleLines[1] ?? "", textW);
    }
    measureCtx.font = `500 ${NODE_SUBTITLE_FONT}px ${font}`;
    const subtitle = truncateText(measureCtx, rawSubtitle, textW);
    const detail = computeDetailLayout(measureCtx, rawTitle, rawSubtitle, node.data.description ?? "", font);

    const sceneNode: SceneNode = {
      node,
      type,
      def,
      worldX: center.x,
      worldY: center.y,
      w: NODE_DRAW_W,
      h: NODE_DRAW_H,
      titleLines,
      subtitle,
      titleFont: NODE_TITLE_FONT,
      subtitleFont: NODE_SUBTITLE_FONT,
      iconTile: NODE_ICON_TILE,
      iconGlyph: Math.round(NODE_ICON_TILE * 0.27),
      detail,
    };
    nodes.set(node.id, sceneNode);
    orderedNodes.push(sceneNode);
  }

  const nodeById = new Map(flowDocument.nodes.map((node) => [node.id, node]));
  const edges: SceneEdge[] = [];
  for (const edge of flowDocument.edges) {
    const source = worldCenters.get(edge.source);
    const target = worldCenters.get(edge.target);
    if (!source || !target) continue;
    const sourceY = source.y + NODE_DRAW_H / 2;
    const targetY = target.y - NODE_DRAW_H / 2;
    const gapY = Math.max(0, targetY - sourceY);
    const offset = Math.max(18, Math.min(42, gapY * 0.4 || 28));
    const [d, labelX, labelY] = getSmoothStepPath({
      sourceX: source.x,
      sourceY,
      sourcePosition: Position.Bottom,
      targetX: target.x,
      targetY,
      targetPosition: Position.Top,
      borderRadius: 20,
      offset,
    });
    const sourceNode = nodeById.get(edge.source);
    let label: string | undefined;
    let tone: "true" | "false" | undefined;
    if (sourceNode && isBranchType(sourceNode.type)) {
      label =
        getOutputLabel(sourceNode, edge.sourceHandle) ??
        (edge.sourceHandle === "true" ? "Yes" : edge.sourceHandle === "false" ? "No" : undefined);
      if (sourceNode.type === "decision") {
        if (edge.sourceHandle === "true") tone = "true";
        else if (edge.sourceHandle === "false") tone = "false";
      }
    }
    edges.push({
      id: edge.id,
      sourceId: edge.source,
      targetId: edge.target,
      path: new Path2D(d),
      length: measure(d),
      labelX,
      labelY,
      targetX: target.x,
      targetY: targetY - 1,
      label,
      tone,
    });
  }

  const fitZoom = Math.min(
    (STAGE.w - VIEW_FIT_PAD_X * 2) / bounds.width,
    (STAGE.h - VIEW_FIT_PAD_Y * 2) / bounds.height,
  );
  const view: SceneView =
    fitZoom >= MIN_OVERVIEW_ZOOM
      ? {
          mode: "overview",
          zoom: Math.min(fitZoom, MAX_OVERVIEW_ZOOM),
          centerX: bounds.cx,
          centerY: bounds.cy,
        }
      : { mode: "follow", zoom: FOLLOW_ZOOM, centerX: bounds.cx, centerY: bounds.cy };

  const base = document.createElement("canvas");
  base.width = WIDTH;
  base.height = HEIGHT;
  const baseCtx = base.getContext("2d");
  if (!baseCtx) throw new Error("Canvas 2D isn't available in this browser.");
  drawChrome(baseCtx, title, plan, font);

  return { title, plan, font, nodes, orderedNodes, edges, nodeOrder: plan.order, bounds, view, base };
}

function drawBrandGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.arc(cx - 7, cy - 7, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + 7, cy - 7, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy + 7, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy - 5);
  ctx.lineTo(cx + 5, cy - 5);
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  ctx.restore();
}

function drawBellGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.56, cy + size * 0.26);
  ctx.quadraticCurveTo(cx - size * 0.48, cy, cx - size * 0.44, cy - size * 0.25);
  ctx.quadraticCurveTo(cx - size * 0.38, cy - size * 0.68, cx, cy - size * 0.76);
  ctx.quadraticCurveTo(cx + size * 0.38, cy - size * 0.68, cx + size * 0.44, cy - size * 0.25);
  ctx.quadraticCurveTo(cx + size * 0.48, cy, cx + size * 0.56, cy + size * 0.26);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.72, cy + size * 0.32);
  ctx.lineTo(cx + size * 0.72, cy + size * 0.32);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy + size * 0.62, size * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawChrome(
  ctx: CanvasRenderingContext2D,
  title: string,
  plan: PlaybackPlan,
  font: string,
): void {
  ctx.save();
  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, "#edf2fc");
  background.addColorStop(0.52, "#f6f8fd");
  background.addColorStop(1, "#eef2fa");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const glowLeft = ctx.createRadialGradient(120, -60, 0, 120, -60, 640);
  glowLeft.addColorStop(0, "rgba(59,111,245,0.18)");
  glowLeft.addColorStop(1, "rgba(59,111,245,0)");
  ctx.fillStyle = glowLeft;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const glowRight = ctx.createRadialGradient(1780, 1040, 0, 1780, 1040, 640);
  glowRight.addColorStop(0, "rgba(124,92,252,0.14)");
  glowRight.addColorStop(1, "rgba(124,92,252,0)");
  ctx.fillStyle = glowRight;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Brand mark
  ctx.save();
  ctx.shadowColor = "rgba(59,111,245,0.34)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  const markGradient = ctx.createLinearGradient(44, 24, 86, 66);
  markGradient.addColorStop(0, "#5b84ff");
  markGradient.addColorStop(1, "#2f5fe6");
  ctx.fillStyle = markGradient;
  roundRectPath(ctx, 44, 24, 42, 42, 13);
  ctx.fill();
  ctx.restore();
  drawBrandGlyph(ctx, 65, 45);

  // Workspace title
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = COLORS.muted;
  ctx.font = `700 12px ${font}`;
  ctx.fillText("WORKFLOW BUILDER", 100, 27);
  ctx.fillStyle = COLORS.ink;
  ctx.font = `700 30px ${font}`;
  const displayTitle = truncateText(ctx, title.trim() || "Untitled flow", 1420);
  ctx.fillText(displayTitle, 100, 44);

  // Meta pill
  const metaText = `${plan.order.length} steps · ${formatClock(plan.totalMs)}`;
  ctx.font = `700 14px ${font}`;
  const metaWidth = ctx.measureText(metaText).width;
  const pillW = 16 + 8 + 8 + metaWidth + 18;
  const pillH = 38;
  const pillX = WIDTH - 44 - pillW;
  const pillY = 31;
  ctx.save();
  ctx.shadowColor = "rgba(15,23,42,0.08)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = "rgba(255,255,255,0.86)";
  roundRectPath(ctx, pillX, pillY, pillW, pillH, 19);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, pillX, pillY, pillW, pillH, 19);
  ctx.stroke();
  ctx.strokeStyle = STAGE_BORDER;
  ctx.lineWidth = 1.2;
  roundRectPath(ctx, pillX, pillY, pillW, pillH, 19);
  ctx.stroke();
  ctx.fillStyle = COLORS.primary;
  ctx.beginPath();
  ctx.arc(pillX + 20, pillY + pillH / 2, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.inkSoft;
  ctx.textBaseline = "middle";
  ctx.fillText(metaText, pillX + 34, pillY + pillH / 2 + 0.5);

  // Stage panel
  ctx.save();
  ctx.shadowColor = "rgba(24,39,75,0.10)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  const stageGradient = ctx.createLinearGradient(STAGE.x, STAGE.y, STAGE.x + STAGE.w, STAGE.y + STAGE.h);
  stageGradient.addColorStop(0, "#fcfdff");
  stageGradient.addColorStop(1, "#f7f9ff");
  ctx.fillStyle = stageGradient;
  roundRectPath(ctx, STAGE.x, STAGE.y, STAGE.w, STAGE.h, 26);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = STAGE_BORDER;
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, STAGE.x, STAGE.y, STAGE.w, STAGE.h, 26);
  ctx.stroke();

  // Dot grid clipped to stage
  ctx.save();
  roundRectPath(ctx, STAGE.x, STAGE.y, STAGE.w, STAGE.h, 26);
  ctx.clip();
  ctx.fillStyle = COLORS.dot;
  ctx.beginPath();
  for (let y = STAGE.y + 22; y < STAGE.y + STAGE.h; y += 28) {
    for (let x = STAGE.x + 22; x < STAGE.x + STAGE.w; x += 28) {
      ctx.moveTo(x + 1.1, y);
      ctx.arc(x, y, 1.1, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawNodeGlyph(
  ctx: CanvasRenderingContext2D,
  type: FlowNodeType,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (type) {
    case "trigger": {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.42, cy - r * 0.68);
      ctx.lineTo(cx + r * 0.78, cy);
      ctx.lineTo(cx - r * 0.42, cy + r * 0.68);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "decision": {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.34, cy + r * 0.02);
      ctx.lineTo(cx - r * 0.06, cy + r * 0.3);
      ctx.lineTo(cx + r * 0.36, cy - r * 0.28);
      ctx.stroke();
      break;
    }
    case "conditional": {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "parallel": {
      ctx.beginPath();
      ctx.moveTo(cx, cy + r);
      ctx.lineTo(cx, cy);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - r * 0.82, cy - r * 0.82);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + r * 0.82, cy - r * 0.82);
      ctx.stroke();
      break;
    }
    case "merge": {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.82, cy - r * 0.82);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + r * 0.82, cy - r * 0.82);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy + r * 0.9);
      ctx.stroke();
      break;
    }
    case "delay": {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.45);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + r * 0.42, cy + r * 0.18);
      ctx.stroke();
      break;
    }
    case "loop": {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, Math.PI * 0.3, Math.PI * 1.78);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.52, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.92, cy - r * 0.36);
      ctx.lineTo(cx + r * 0.38, cy - r * 0.22);
      ctx.stroke();
      break;
    }
    case "sub_process": {
      roundRectPath(ctx, cx - r * 0.95, cy - r * 0.75, r * 1.9, r * 1.5, r * 0.25);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.55, cy - r * 0.75);
      ctx.lineTo(cx - r * 0.55, cy + r * 0.75);
      ctx.moveTo(cx + r * 0.55, cy - r * 0.75);
      ctx.lineTo(cx + r * 0.55, cy + r * 0.75);
      ctx.stroke();
      break;
    }
    case "exception": {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.95);
      ctx.lineTo(cx + r * 0.98, cy + r * 0.82);
      ctx.lineTo(cx - r * 0.98, cy + r * 0.82);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.34);
      ctx.lineTo(cx, cy + r * 0.24);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.56, Math.max(1.4, r * 0.11), 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "notification": {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.55, cy + r * 0.45);
      ctx.quadraticCurveTo(cx - r * 0.55, cy - r * 0.75, cx, cy - r * 0.85);
      ctx.quadraticCurveTo(cx + r * 0.55, cy - r * 0.75, cx + r * 0.55, cy + r * 0.45);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.8, cy + r * 0.45);
      ctx.lineTo(cx + r * 0.8, cy + r * 0.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.82, Math.max(1.8, r * 0.16), 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "user_task": {
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.38, r * 0.36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.95, r * 0.78, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      break;
    }
    case "action":
    default: {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.75, cy);
      ctx.lineTo(cx - r * 0.18, cy + r * 0.55);
      ctx.lineTo(cx + r * 0.82, cy - r * 0.55);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function nodeStateAt(plan: PlaybackPlan, id: string, t: number, activeId: string | null): "idle" | "visited" | "active" {
  if (id === activeId) return "active";
  const run = plan.nodeRuns[id];
  if (run && t >= run.endMs) return "visited";
  return "idle";
}

function activeNodeAt(plan: PlaybackPlan, t: number): string | null {
  if (plan.order.length === 0) return null;
  let latest = plan.order[0];
  for (const id of plan.order) {
    const run = plan.nodeRuns[id];
    if (run && t >= run.startMs) latest = id;
    else break;
  }
  return latest;
}

function edgeStateAt(
  plan: PlaybackPlan,
  id: string,
  t: number,
): { state: "idle" | "visited" | "active"; progress: number } {
  const run = plan.edgeRuns[id];
  if (run) {
    if (t >= run.startMs && t < run.endMs) {
      return {
        state: "active",
        progress: (t - run.startMs) / Math.max(1, run.endMs - run.startMs),
      };
    }
    if (t >= run.endMs) return { state: "visited", progress: 1 };
  }
  return { state: "idle", progress: 0 };
}

function worldToScreen(worldX: number, worldY: number, camera: Camera): { x: number; y: number } {
  return {
    x: STAGE_CX + (worldX - camera.x) * camera.zoom,
    y: STAGE_CY + (worldY - camera.y) * camera.zoom,
  };
}

function clampCamera(scene: Scene, x: number, y: number, zoom: number): Camera {
  const halfW = STAGE.w / (2 * zoom);
  const halfH = STAGE.h / (2 * zoom);
  const margin = 70;
  const bounds = scene.bounds;
  const cx =
    bounds.width + margin * 2 <= halfW * 2
      ? bounds.cx
      : clamp(x, bounds.minX - margin + halfW, bounds.maxX + margin - halfW);
  const cy =
    bounds.height + margin * 2 <= halfH * 2
      ? bounds.cy
      : clamp(y, bounds.minY - margin + halfH, bounds.maxY + margin - halfH);
  return { x: cx, y: cy, zoom };
}

function cameraAt(scene: Scene, t: number, activeId: string | null): Camera {
  const { view } = scene;
  if (view.mode === "overview") {
    return { x: view.centerX, y: view.centerY, zoom: view.zoom };
  }

  let activeEdge: SceneEdge | null = null;
  for (const edge of scene.edges) {
    const run = scene.plan.edgeRuns[edge.id];
    if (!run || t < run.startMs || t >= run.endMs) continue;
    if (!activeEdge || edge.sourceId === activeId) {
      activeEdge = edge;
      if (edge.sourceId === activeId) break;
    }
  }

  let focusX: number | undefined;
  let focusY: number | undefined;
  if (activeEdge) {
    const run = scene.plan.edgeRuns[activeEdge.id];
    const from =
      (activeId ? scene.nodes.get(activeId) : undefined) ?? scene.nodes.get(activeEdge.sourceId);
    const to = scene.nodes.get(activeEdge.targetId);
    if (run && from && to) {
      const progress = easeInOutCubic(
        (t - run.startMs) / Math.max(1, run.endMs - run.startMs),
      );
      focusX = from.worldX + (to.worldX - from.worldX) * progress;
      focusY = from.worldY + (to.worldY - from.worldY) * progress;
    }
  }
  if (focusX === undefined || focusY === undefined) {
    const active = activeId ? scene.nodes.get(activeId) : undefined;
    focusX = active?.worldX ?? scene.bounds.cx;
    focusY = active?.worldY ?? scene.bounds.cy;
  }
  return clampCamera(scene, focusX, focusY, FOLLOW_ZOOM);
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - size * 0.72, y - size * 1.42);
  ctx.lineTo(x + size * 0.72, y - size * 1.42);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawNode(
  ctx: CanvasRenderingContext2D,
  sn: SceneNode,
  state: "idle" | "visited" | "active",
  activeElapsed: number,
  font: string,
): void {
  const w = sn.w;
  const h = sn.h;
  const x = sn.worldX - w / 2;
  const y = sn.worldY - h / 2;
  let scale = 1;
  if (state === "active") {
    const enter = clamp(activeElapsed / 360, 0, 1);
    const pop = Math.sin(enter * Math.PI) * 0.045;
    const breatheStart = 360;
    const breathe =
      activeElapsed > breatheStart
        ? 0.012 * (0.5 - 0.5 * Math.cos(((activeElapsed - breatheStart) / 1600) * Math.PI * 2))
        : 0;
    scale = 1 + pop + breathe;
  }

  ctx.save();
  if (state === "idle") ctx.globalAlpha *= 0.74;
  if (scale !== 1) {
    ctx.translate(sn.worldX, sn.worldY);
    ctx.scale(scale, scale);
    ctx.translate(-sn.worldX, -sn.worldY);
  }

  if (state === "active") {
    const phase = (Math.max(0, activeElapsed) % 1600) / 1600;
    const expand = 6 + phase * 20;
    ctx.save();
    ctx.globalAlpha = 0.42 * (1 - phase);
    ctx.strokeStyle = COLORS.primary;
    ctx.lineWidth = 3;
    roundRectPath(
      ctx,
      x - expand,
      y - expand,
      w + expand * 2,
      h + expand * 2,
      NODE_RADIUS + expand,
    );
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.shadowColor = "rgba(59,111,245,0.26)";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = COLORS.primarySoft;
    roundRectPath(ctx, x, y, w, h, NODE_RADIUS);
    ctx.fill();
    ctx.restore();
  } else {
    ctx.fillStyle = state === "visited" ? COLORS.primarySoft : COLORS.surface;
    roundRectPath(ctx, x, y, w, h, NODE_RADIUS);
    ctx.fill();
  }

  ctx.strokeStyle = state === "idle" ? COLORS.line : COLORS.primary;
  ctx.lineWidth = state === "active" ? 3 : state === "visited" ? 2.2 : 1.5;
  roundRectPath(ctx, x, y, w, h, NODE_RADIUS);
  ctx.stroke();

  const tileX = x + NODE_PAD;
  const tileY = y + (h - sn.iconTile) / 2;
  ctx.fillStyle = sn.def.accentSoft;
  roundRectPath(ctx, tileX, tileY, sn.iconTile, sn.iconTile, 12);
  ctx.fill();
  drawNodeGlyph(ctx, sn.type, tileX + sn.iconTile / 2, tileY + sn.iconTile / 2, sn.iconGlyph, sn.def.accent);

  const textX = tileX + sn.iconTile + NODE_ICON_GAP;
  const titleLH = Math.round(sn.titleFont * 1.22);
  const subtitleLH = Math.round(sn.subtitleFont * 1.25);
  const gap = Math.max(2, Math.round(sn.titleFont * 0.16));
  const lines = sn.titleLines.length > 0 ? sn.titleLines : [sn.def.label];
  const blockH = lines.length * titleLH + gap + subtitleLH;
  let textY = y + (h - blockH) / 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = COLORS.ink;
  ctx.font = `600 ${sn.titleFont}px ${font}`;
  for (const line of lines) {
    ctx.fillText(line, textX, textY);
    textY += titleLH;
  }
  textY += gap;
  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 ${sn.subtitleFont}px ${font}`;
  ctx.fillText(sn.subtitle, textX, textY);

  ctx.restore();
}

function drawEdge(
  ctx: CanvasRenderingContext2D,
  edge: SceneEdge,
  state: "idle" | "active" | "visited",
  progress: number,
): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (state === "active") {
    ctx.strokeStyle = "rgba(59,111,245,0.30)";
    ctx.lineWidth = 4;
    ctx.stroke(edge.path);

    const drawProgress = clamp(progress, 0, 1);
    if (drawProgress > 0) {
      ctx.save();
      ctx.strokeStyle = COLORS.primary;
      ctx.lineWidth = 4;
      ctx.setLineDash([edge.length, edge.length]);
      ctx.lineDashOffset = edge.length * (1 - drawProgress);
      ctx.stroke(edge.path);
      ctx.restore();
    }

    const comet = Math.max(28, edge.length * 0.12);
    ctx.save();
    ctx.strokeStyle = "#6b96ff";
    ctx.lineWidth = 6;
    ctx.shadowColor = "rgba(59,111,245,0.75)";
    ctx.shadowBlur = 16;
    ctx.setLineDash([comet, edge.length + comet]);
    ctx.lineDashOffset = -drawProgress * edge.length;
    ctx.stroke(edge.path);
    ctx.restore();

    drawArrowHead(ctx, edge.targetX, edge.targetY, 12, COLORS.primary, 0.45 + 0.55 * drawProgress);
  } else if (state === "visited") {
    ctx.strokeStyle = COLORS.primary;
    ctx.lineWidth = 2.8;
    ctx.stroke(edge.path);
    drawArrowHead(ctx, edge.targetX, edge.targetY, 11, COLORS.primary, 1);
  } else {
    ctx.globalAlpha *= 0.5;
    ctx.strokeStyle = COLORS.edgeIdle;
    ctx.lineWidth = 2.2;
    ctx.stroke(edge.path);
    drawArrowHead(ctx, edge.targetX, edge.targetY, 10, COLORS.edgeIdle, 1);
  }
  ctx.restore();
}

function drawEdgeLabel(
  ctx: CanvasRenderingContext2D,
  edge: SceneEdge,
  state: "idle" | "active" | "visited",
  camera: Camera,
  font: string,
): void {
  if (!edge.label) return;
  const pos = worldToScreen(edge.labelX, edge.labelY, camera);
  if (
    pos.x < STAGE.x - 240 ||
    pos.x > STAGE.x + STAGE.w + 240 ||
    pos.y < STAGE.y - 80 ||
    pos.y > STAGE.y + STAGE.h + 80
  ) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = state === "active" ? 1 : state === "visited" ? 0.92 : 0.58;
  ctx.font = `600 16px ${font}`;
  const text = truncateText(ctx, edge.label, 220);
  const textW = ctx.measureText(text).width;
  const hasIcon = Boolean(edge.tone);
  const iconSize = 20;
  const iconGap = hasIcon ? 8 : 0;
  const padX = 14;
  const pillW = padX * 2 + (hasIcon ? iconSize + iconGap : 0) + textW;
  const pillH = 32;
  const x = pos.x - pillW / 2;
  const y = pos.y - pillH / 2;

  ctx.shadowColor = state === "active" ? "rgba(59,111,245,0.22)" : "rgba(16,24,40,0.10)";
  ctx.shadowBlur = state === "active" ? 14 : 8;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = state === "idle" ? "rgba(255,255,255,0.92)" : COLORS.surface;
  roundRectPath(ctx, x, y, pillW, pillH, 16);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = state === "active" ? COLORS.primary : COLORS.line;
  ctx.lineWidth = state === "active" ? 2 : 1.5;
  roundRectPath(ctx, x, y, pillW, pillH, 16);
  ctx.stroke();

  let textX = x + padX;
  if (hasIcon) {
    const cx = textX + iconSize / 2;
    const cy = y + pillH / 2;
    ctx.fillStyle = edge.tone === "true" ? COLORS.success : COLORS.danger;
    ctx.beginPath();
    ctx.arc(cx, cy, iconSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (edge.tone === "true") {
      ctx.moveTo(cx - 4.2, cy);
      ctx.lineTo(cx - 1.2, cy + 3);
      ctx.lineTo(cx + 4.4, cy - 2.8);
    } else {
      ctx.moveTo(cx - 3.6, cy - 3.6);
      ctx.lineTo(cx + 3.6, cy + 3.6);
      ctx.moveTo(cx + 3.6, cy - 3.6);
      ctx.lineTo(cx - 3.6, cy + 3.6);
    }
    ctx.stroke();
    textX += iconSize + iconGap;
  }

  ctx.fillStyle = state === "active" ? COLORS.ink : COLORS.inkSoft;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `600 16px ${font}`;
  ctx.fillText(text, textX, y + pillH / 2 + 0.5);
  ctx.restore();
}

function drawMinimap(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  activeId: string | null,
  camera: Camera,
  font: string,
): void {
  const { w, h, margin } = MINIMAP;
  const x = STAGE.x + margin;
  const y = STAGE.y + STAGE.h - margin - h;
  const content = { x: x + 12, y: y + 28, w: w - 24, h: h - 40 };
  const inner = { x: content.x + 4, y: content.y + 4, w: content.w - 8, h: content.h - 8 };
  const bounds = scene.bounds;
  const scaleX = inner.w / Math.max(1, bounds.width);
  const scaleY = inner.h / Math.max(1, bounds.height);
  const mapPoint = (worldX: number, worldY: number): { x: number; y: number } => ({
    x: inner.x + (worldX - bounds.minX) * scaleX,
    y: inner.y + (worldY - bounds.minY) * scaleY,
  });

  ctx.save();
  ctx.shadowColor = "rgba(16,24,40,0.16)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 7;
  ctx.fillStyle = "rgba(255,255,255,0.97)";
  roundRectPath(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, x, y, w, h, 16);
  ctx.stroke();

  ctx.fillStyle = COLORS.primary;
  ctx.beginPath();
  ctx.arc(x + 17, y + 18, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.muted;
  ctx.font = `700 10px ${font}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("FLOW MAP", x + 27, y + 18.5);
  const step = activeId ? (scene.plan.stepNumber[activeId] ?? 1) : 1;
  ctx.textAlign = "right";
  ctx.fillText(`${step}/${scene.plan.order.length}`, x + w - 14, y + 18.5);

  ctx.fillStyle = "#f8fafe";
  roundRectPath(ctx, content.x, content.y, content.w, content.h, 8);
  ctx.fill();
  ctx.save();
  roundRectPath(ctx, content.x, content.y, content.w, content.h, 8);
  ctx.clip();

  const rects = new Map<string, { x: number; y: number; w: number; h: number; cx: number; cy: number }>();
  for (const sn of scene.orderedNodes) {
    const center = mapPoint(sn.worldX, sn.worldY);
    const rw = Math.max(5, sn.w * scaleX);
    const rh = Math.max(3.5, sn.h * scaleY);
    rects.set(sn.node.id, {
      x: center.x - rw / 2,
      y: center.y - rh / 2,
      w: rw,
      h: rh,
      cx: center.x,
      cy: center.y,
    });
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const edge of scene.edges) {
    const from = rects.get(edge.sourceId);
    const to = rects.get(edge.targetId);
    if (!from || !to) continue;
    const { state } = edgeStateAt(scene.plan, edge.id, t);
    ctx.strokeStyle =
      state === "active" ? COLORS.primary : state === "visited" ? "#8ba8ff" : "#cfd7e4";
    ctx.lineWidth = state === "active" ? 1.8 : state === "visited" ? 1.4 : 1;
    const startY = from.y + from.h;
    const endY = to.y;
    const midY = (startY + endY) / 2;
    ctx.beginPath();
    if (endY >= startY) {
      ctx.moveTo(from.cx, startY);
      ctx.lineTo(from.cx, midY);
      ctx.lineTo(to.cx, midY);
      ctx.lineTo(to.cx, endY);
    } else {
      ctx.moveTo(from.cx, from.cy);
      ctx.lineTo(to.cx, to.cy);
    }
    ctx.stroke();
  }

  for (const sn of scene.orderedNodes) {
    const rect = rects.get(sn.node.id);
    if (!rect) continue;
    const state = nodeStateAt(scene.plan, sn.node.id, t, activeId);
    ctx.fillStyle =
      state === "active" ? COLORS.primary : state === "visited" ? "#8ba8ff" : "#d9e0ec";
    roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, Math.min(3.5, rect.w / 2, rect.h / 2));
    ctx.fill();
    if (state === "active") {
      ctx.strokeStyle = "#1e4bc4";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  const viewCenter = mapPoint(camera.x, camera.y);
  const viewW = (STAGE.w / camera.zoom) * scaleX;
  const viewH = (STAGE.h / camera.zoom) * scaleY;
  ctx.fillStyle = "rgba(59,111,245,0.10)";
  ctx.strokeStyle = COLORS.primary;
  ctx.lineWidth = 2;
  roundRectPath(ctx, viewCenter.x - viewW / 2, viewCenter.y - viewH / 2, viewW, viewH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

function drawAlertNotification(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  activeId: string | null,
  activeElapsed: number,
  progress: number,
): void {
  if (!activeId) return;
  const sn = scene.nodes.get(activeId);
  if (!sn) return;
  const detail = sn.detail;
  const font = scene.font;
  const step = scene.plan.stepNumber[activeId] ?? 1;
  const total = scene.plan.order.length;
  const accent = sn.def.accent;
  const accentSoft = sn.def.accentSoft;
  const cardX = ALERT.x;
  const cardY = ALERT.y;
  const cardW = ALERT.w;
  const cardH = detail.cardHeight;
  const radius = ALERT.radius;
  // Keep the card partially visible on its first frame so step changes never flash blank.
  const enter =
    0.35 + 0.65 * easeOutCubic(clamp((activeElapsed + 120) / 420, 0, 1));

  ctx.save();
  ctx.globalAlpha = enter;
  ctx.translate((1 - enter) * 22, (1 - enter) * 16);

  // Layered toast stack behind the active alert.
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  roundRectPath(ctx, cardX + 8, cardY + 9, cardW, cardH, radius);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.10);
  ctx.lineWidth = 1.2;
  roundRectPath(ctx, cardX + 8, cardY + 9, cardW, cardH, radius);
  ctx.stroke();

  // Alert card surface
  ctx.save();
  ctx.shadowColor = "rgba(15,23,42,0.16)";
  ctx.shadowBlur = 38;
  ctx.shadowOffsetY = 14;
  const cardGradient = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
  cardGradient.addColorStop(0, mixHex(accent, "#ffffff", 0.90));
  cardGradient.addColorStop(0.42, "#ffffff");
  cardGradient.addColorStop(1, "#ffffff");
  ctx.fillStyle = cardGradient;
  roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = hexToRgba(accent, 0.28);
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.stroke();

  // Accent rail
  ctx.fillStyle = accent;
  roundRectPath(ctx, cardX + 0.75, cardY + 28, 4, cardH - 56, 2);
  ctx.fill();

  // Icon tile
  ctx.fillStyle = accentSoft;
  roundRectPath(ctx, ALERT_CONTENT_X, ALERT_TOP_ROW_Y, ALERT_ICON_SIZE, ALERT_ICON_SIZE, 16);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.18);
  ctx.lineWidth = 1.2;
  roundRectPath(ctx, ALERT_CONTENT_X, ALERT_TOP_ROW_Y, ALERT_ICON_SIZE, ALERT_ICON_SIZE, 16);
  ctx.stroke();
  drawNodeGlyph(
    ctx,
    sn.type,
    ALERT_CONTENT_X + ALERT_ICON_SIZE / 2,
    ALERT_TOP_ROW_Y + ALERT_ICON_SIZE / 2,
    ALERT_ICON_SIZE * 0.27,
    accent,
  );

  // Step label with live pulse + subtitle
  const headerX = ALERT_CONTENT_X + ALERT_ICON_SIZE + 16;
  const pulse = (Math.max(0, activeElapsed) % 1700) / 1700;
  const dotX = headerX + 5;
  const dotY = ALERT_TOP_ROW_Y + 11;
  ctx.save();
  ctx.globalAlpha *= 0.22 * (1 - pulse);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 5 + pulse * 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = accent;
  ctx.font = `700 14px ${font}`;
  ctx.fillText(`STEP ${step} OF ${total}`, headerX + 16, ALERT_TOP_ROW_Y + 11.5);
  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 16px ${font}`;
  ctx.fillText(detail.subtitle, headerX, ALERT_TOP_ROW_Y + 38);

  // Bell alert badge
  const bellR = 21;
  const bellCx = ALERT_CONTENT_X + ALERT_CONTENT_W - bellR;
  const bellCy = ALERT_TOP_ROW_Y + 28;
  ctx.fillStyle = accentSoft;
  ctx.beginPath();
  ctx.arc(bellCx, bellCy, bellR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.22);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  drawBellGlyph(ctx, bellCx, bellCy, 18, accent);
  const notifyX = bellCx + bellR - 4;
  const notifyY = bellCy - bellR + 4;
  ctx.save();
  ctx.shadowColor = hexToRgba(COLORS.warning, 0.45);
  ctx.shadowBlur = 8;
  ctx.fillStyle = COLORS.warning;
  ctx.beginPath();
  ctx.arc(notifyX, notifyY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(notifyX, notifyY, 5, 0, Math.PI * 2);
  ctx.stroke();

  // Title
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = COLORS.ink;
  ctx.font = `700 ${detail.titleFont}px ${font}`;
  let y = detail.titleTop;
  for (const line of detail.titleLines) {
    ctx.fillText(line, ALERT_CONTENT_X, y);
    y += detail.titleLineHeight;
  }

  // Divider
  y += ALERT_DIVIDER_GAP;
  ctx.fillStyle = COLORS.lineSoft;
  ctx.fillRect(ALERT_CONTENT_X, Math.round(y), ALERT_CONTENT_W, 1.5);

  // Description
  let descY = detail.descTop;
  ctx.fillStyle = detail.descEmpty ? "#94a3b8" : COLORS.inkSoft;
  ctx.font = `400 ${detail.descFont}px ${font}`;
  for (const line of detail.descLines) {
    if (line) ctx.fillText(line, ALERT_CONTENT_X, descY);
    descY += detail.descLineHeight;
  }

  // Footer progress
  const cardBottom = cardY + cardH;
  const trackY = cardBottom - ALERT_BOTTOM_PAD - ALERT_TRACK_H;
  const footerLabelY = trackY - 14;
  ctx.textBaseline = "middle";
  ctx.font = `700 10px ${font}`;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = "left";
  ctx.fillText("PLAYBACK PROGRESS", ALERT_CONTENT_X, footerLabelY);
  ctx.font = `700 11px ${font}`;
  ctx.fillStyle = COLORS.inkSoft;
  ctx.textAlign = "right";
  ctx.fillText(`${Math.round(clamp(progress, 0, 1) * 100)}%`, ALERT_CONTENT_X + ALERT_CONTENT_W, footerLabelY);

  ctx.fillStyle = "#e9eef7";
  roundRectPath(ctx, ALERT_CONTENT_X, trackY, ALERT_CONTENT_W, ALERT_TRACK_H, ALERT_TRACK_H / 2);
  ctx.fill();
  const fillW = clamp(progress, 0, 1) * ALERT_CONTENT_W;
  if (fillW > 0.5) {
    const fillGradient = ctx.createLinearGradient(ALERT_CONTENT_X, 0, ALERT_CONTENT_X + ALERT_CONTENT_W, 0);
    fillGradient.addColorStop(0, COLORS.primary);
    fillGradient.addColorStop(1, "#708cff");
    ctx.fillStyle = fillGradient;
    roundRectPath(
      ctx,
      ALERT_CONTENT_X,
      trackY,
      fillW,
      ALERT_TRACK_H,
      Math.min(ALERT_TRACK_H / 2, fillW / 2),
    );
    ctx.fill();
    if (progress < 0.999) {
      ctx.save();
      ctx.fillStyle = COLORS.primary;
      ctx.shadowColor = "rgba(59,111,245,0.55)";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(ALERT_CONTENT_X + fillW, trackY + ALERT_TRACK_H / 2, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawFrame(ctx: CanvasRenderingContext2D, scene: Scene, t: number): void {
  const { plan, font } = scene;
  ctx.drawImage(scene.base, 0, 0);
  const activeId = activeNodeAt(plan, t);
  const progress = clamp(t / plan.totalMs, 0, 1);
  const camera = cameraAt(scene, t, activeId);
  const activeRun = activeId ? plan.nodeRuns[activeId] : undefined;
  const activeElapsed = activeRun ? Math.max(0, t - activeRun.startMs) : 0;

  ctx.save();
  roundRectPath(ctx, STAGE.x, STAGE.y, STAGE.w, STAGE.h, 26);
  ctx.clip();

  // World-space edges and nodes under one camera transform.
  ctx.save();
  ctx.translate(STAGE_CX, STAGE_CY);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  for (const edge of scene.edges) {
    const edgeState = edgeStateAt(plan, edge.id, t);
    drawEdge(ctx, edge, edgeState.state, edgeState.progress);
  }
  for (const sn of scene.orderedNodes) {
    const run = plan.nodeRuns[sn.node.id];
    if (!run) continue;
    const state = nodeStateAt(plan, sn.node.id, t, activeId);
    const activeElapsed = state === "active" ? Math.max(0, t - run.startMs) : 0;
    drawNode(ctx, sn, state, activeElapsed, font);
  }
  ctx.restore();

  // Labels stay readable at a fixed screen size.
  for (const edge of scene.edges) {
    const edgeState = edgeStateAt(plan, edge.id, t);
    drawEdgeLabel(ctx, edge, edgeState.state, camera, font);
  }

  if (scene.view.mode === "follow") {
    drawMinimap(ctx, scene, t, activeId, camera, font);
  }
  ctx.restore();

  // Keep the stage outline crisp above clipped content.
  ctx.save();
  ctx.strokeStyle = STAGE_BORDER;
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, STAGE.x, STAGE.y, STAGE.w, STAGE.h, 26);
  ctx.stroke();
  ctx.restore();

  drawAlertNotification(ctx, scene, activeId, activeElapsed, progress);
}

export function previewVideoFilename(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "flow"}-preview.mp4`;
}

export async function exportPreviewVideo(input: ExportPreviewVideoInput): Promise<ExportPreviewVideoResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Video export only runs in the browser.");
  }
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    throw new Error("This browser can't encode MP4 video. Try Chrome, Edge, or Safari.");
  }
  if (input.signal?.aborted) throw new DOMException("Export canceled", "AbortError");

  const fontFamily = getComputedStyle(document.body).fontFamily || "sans-serif";
  if (document.fonts) {
    try {
      await document.fonts.ready;
    } catch {
      // Font readiness is best effort; canvas falls back to system fonts.
    }
  }

  const measurer = createPathMeasurer();
  let scene: Scene;
  try {
    scene = createScene(input, fontFamily, measurer.measure);
  } finally {
    measurer.dispose();
  }

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas 2D isn't available in this browser.");

  const mb = await import("mediabunny");
  const format = new mb.Mp4OutputFormat({ fastStart: "in-memory" });
  const quality = new mb.Quality({ bitrate: BITRATE, bitrateMode: "variable" });
  const codec = await mb.getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), {
    width: WIDTH,
    height: HEIGHT,
    quality,
    frameRate: FPS,
  });
  if (!codec) throw new Error("This browser can't encode H.264 MP4 video. Try Chrome, Edge, or Safari.");

  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const videoSource = new mb.CanvasSource(canvas, {
    codec,
    quality,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(videoSource, { frameRate: FPS });
  output.setMetadataTags({
    title: input.title.trim() || "Workflow preview",
  });

  const durationMs = Math.max(1, input.plan.totalMs);
  const totalFrames = Math.max(1, Math.ceil((durationMs / 1000) * FPS));

  await output.start();
  try {
    for (let i = 0; i < totalFrames; i += 1) {
      if (input.signal?.aborted) throw new DOMException("Export canceled", "AbortError");
      const timestamp = i / FPS;
      const t = timestamp * 1000;
      drawFrame(ctx, scene, t);
      await videoSource.add(timestamp, 1 / FPS);
      if (input.signal?.aborted) throw new DOMException("Export canceled", "AbortError");
      if (input.onProgress && (i % 4 === 0 || i === totalFrames - 1)) {
        input.onProgress((i + 1) / totalFrames);
      }
    }
    await output.finalize();
  } catch (error) {
    if (output.state === "started" || output.state === "finalizing") {
      try {
        await output.cancel();
      } catch {
        // Output may already be torn down by an encoder error.
      }
    }
    throw error;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }

  const buffer = target.buffer;
  if (!buffer) throw new Error("Couldn't finish the MP4 video.");
  const blob = new Blob([buffer], { type: "video/mp4" });
  input.onProgress?.(1);

  return {
    blob,
    filename: previewVideoFilename(input.title),
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    durationMs,
  };
}
