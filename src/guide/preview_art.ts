// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getTheme, theme, withA } from "../core/theme";
import { DEFAULT_ROBOT_COLOR } from "../core/robot_color";
import { clearBackground, drawGrid, drawRobotBody } from "../lib/draw";

/** All previews share one composition, independent of their CSS or pixel size. */
export type PreviewRenderer = (ctx: CanvasRenderingContext2D, t: number) => void;
export type PreviewPoint = [number, number];

export function palette() {
  const light = getTheme() === "light";
  return {
    bg: theme.canvasBg,
    surface: theme.canvasPanel,
    raised: theme.floor,
    ink: theme.fg,
    muted: theme.fgDim,
    line: theme.lineSoft,
    blue: theme.accent,
    teal: theme.ok,
    purple: theme.accent2,
    amber: theme.warn,
    rose: theme.danger,
    shadow: light ? "#233f5d" : "#020913",
  };
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function panel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string,
  radius = 8,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function line(
  ctx: CanvasRenderingContext2D,
  points: PreviewPoint[],
  color: string,
  width = 1,
  dash: number[] = [],
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.restore();
}

export function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

export function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  color = palette().muted,
  size = 9,
  align: CanvasTextAlign = "center",
): void {
  ctx.save();
  ctx.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
  ctx.restore();
}

const robotFrames = new Map<string, HTMLCanvasElement>();

function robotFrame(time: number): HTMLCanvasElement | undefined {
  const key = `${Math.round(Math.sin(time * 1.6))}:${Math.sin(time * 1.5) > 0.95}`;
  const cached = robotFrames.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.translate(16, 16);
  drawRobotBody(ctx, 0, time, DEFAULT_ROBOT_COLOR);
  robotFrames.set(key, canvas);
  return canvas;
}

/** Use the exact gameplay sprite, including its original colors and animation. */
export function bot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle = 0,
  _color = palette().blue,
  scale = 1,
  time = 0,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  // Rasterize the production pixel art at its native resolution first. Scaling
  // separate one-pixel vector rows creates pale seams at fractional card sizes.
  const frame = robotFrame(time);
  if (frame) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, -16, -16);
  } else drawRobotBody(ctx, 0, time, DEFAULT_ROBOT_COLOR);
  ctx.restore();
}

/** Parcel / obstacle with a top seam and a shallow raised edge. */
export function box(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size = 14,
  color = palette().amber,
): void {
  const p = palette();
  panel(ctx, x - size / 2 + 1, y - size / 2 + 3, size, size, withA(p.shadow, 0.22), undefined, 3);
  panel(ctx, x - size / 2, y - size / 2, size, size, color, undefined, 3);
  line(
    ctx,
    [
      [x, y - size / 2 + 1],
      [x, y + size / 2 - 1],
    ],
    withA(p.bg, 0.45),
    2,
  );
  line(
    ctx,
    [
      [x - size / 2 + 3, y - size / 2 + 3],
      [x + size / 2 - 3, y - size / 2 + 3],
    ],
    withA("#ffffff", 0.3),
    1,
  );
}

export function beacon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number,
  color = palette().teal,
): void {
  const phase = (((t % 2.4) + 2.4) % 2.4) / 2.4;
  dot(ctx, x, y, 13, withA(color, 0.1));
  ctx.beginPath();
  ctx.arc(x, y, 13 + phase * 9, 0, Math.PI * 2);
  ctx.strokeStyle = withA(color, (1 - phase) * 0.4);
  ctx.lineWidth = 1;
  ctx.stroke();
  dot(ctx, x, y, 4, color);
  dot(ctx, x, y, 1.5, palette().surface);
}

export function trail(
  ctx: CanvasRenderingContext2D,
  points: PreviewPoint[],
  color: string,
  t: number,
  width = 2,
): void {
  line(ctx, points, withA(color, 0.14), width + 5);
  ctx.save();
  ctx.lineDashOffset = -t * 12;
  line(ctx, points, withA(color, 0.7), width, [3, 6]);
  ctx.restore();
}

export function drawPreviewBackground(
  ctx: CanvasRenderingContext2D,
  width = 320,
  height = 160,
  _lesson = false,
): void {
  clearBackground(ctx, width, height);
  const scale = Math.min(width / 320, height / 160);
  ctx.save();
  ctx.translate((width - 320 * scale) / 2, (height - 160 * scale) / 2);
  ctx.scale(scale, scale);
  drawGrid(ctx, 320, 160);
  ctx.restore();
}
