// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { pointToSegmentDistance } from "./walls";
import { triangleLimits, triangleStars } from "./lesson_stars";
import { getTheme, theme, withA } from "../core/theme";

import { stageColor } from "./stage_colors";

import type { GameContext } from "../types";
import { tx } from "../i18n";

export const TRIANGLE_SIDE_M = 1.4;
export const TRIANGLE_SIDE_PX = 140;
export const TRIANGLE_START = { x: 300, y: 340, theta: 0 };

export const TRIANGLE_VERTICES = [
  { x: TRIANGLE_START.x, y: TRIANGLE_START.y, label: "START" },
  { x: TRIANGLE_START.x + TRIANGLE_SIDE_PX, y: TRIANGLE_START.y, label: "B" },
  {
    x: TRIANGLE_START.x + TRIANGLE_SIDE_PX / 2,
    y: TRIANGLE_START.y - TRIANGLE_SIDE_PX * Math.sin(Math.PI / 3),
    label: "C",
  },
] as const;

// Each gate crosses the middle of one side. Count net crossings so driving
// out and back along a side cannot substitute for driving the missing side.
const gates = TRIANGLE_VERTICES.map((a, i) => {
  const b = TRIANGLE_VERTICES[(i + 1) % 3];
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2;
  const project = (px: number, py: number) => (px - x) * (b.x - a.x) + (py - y) * (b.y - a.y);
  return { x, y, project };
});

export function drawTriangleCourse(ctx: CanvasRenderingContext2D): void {
  const [a, b, c] = TRIANGLE_VERTICES;

  ctx.save();
  ctx.lineJoin = "round";
  ctx.strokeStyle = withA(theme.ok, getTheme() === "light" ? 0.72 : 0.38);
  ctx.lineWidth = 8;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
  ctx.stroke();

  ctx.strokeStyle = stageColor("rgba(7, 95, 147, 0.8)");
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.stroke();
  ctx.setLineDash([]);

  for (const vertex of TRIANGLE_VERTICES) {
    ctx.beginPath();
    ctx.arc(vertex.x, vertex.y, vertex.label === "START" ? 9 : 7, 0, Math.PI * 2);
    ctx.fillStyle = withA(theme.scrim, 0.95);
    ctx.fill();
    ctx.strokeStyle = stageColor(vertex.label === "START" ? "#925b00" : "#087764");
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = stageColor(vertex.label === "START" ? "#925b00" : "#087764");
    ctx.font = "700 12px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText(vertex.label, vertex.x, vertex.y - 16);
  }

  ctx.fillStyle = theme.fgMid;
  ctx.font = "700 12px ui-monospace, monospace";
  ctx.fillText(`${TRIANGLE_SIDE_M.toFixed(1)} m`, (a.x + b.x) / 2, a.y + 25);
  ctx.fillStyle = theme.warn;
  ctx.fillText("TURN 120°", b.x + 48, b.y - 20);
  ctx.restore();
}

export interface TriangleResult {
  success: boolean;
  stars: number;
  cornerErrorPx: number;
  pathErrorPx: number;
  closureErrorPx: number;
  missingVertices: string[];
}

// 1 px is 1 cm. Measure to the nearest millimetre for both grading and feedback.
const measuredPx = (px: number) => Math.round(px * 10) / 10;
const metres = (px: number) => (px / 100).toFixed(Number.isInteger(px) ? 2 : 3);

export class TriangleTracker {
  private previous = { x: TRIANGLE_START.x, y: TRIANGLE_START.y };
  private travelledPx = 0;
  private minB = Number.POSITIVE_INFINITY;
  private minC = Number.POSITIVE_INFINITY;
  private crossings = gates.map(() => 0);
  private pathErrorTotal = 0;

  reset(x = TRIANGLE_START.x, y = TRIANGLE_START.y): void {
    this.previous = { x, y };
    this.travelledPx = 0;
    this.minB = Number.POSITIVE_INFINITY;
    this.minC = Number.POSITIVE_INFINITY;
    this.crossings.fill(0);
    this.pathErrorTotal = 0;
  }

  observe(x: number, y: number): void {
    const { x: px, y: py } = this.previous;
    const step = Math.hypot(x - px, y - py);
    if (step === 0) return;
    this.previous = { x, y };
    this.travelledPx += step;
    const [, b, c] = TRIANGLE_VERTICES;
    this.minB = Math.min(this.minB, pointToSegmentDistance(b.x, b.y, px, py, x, y));
    this.minC = Math.min(this.minC, pointToSegmentDistance(c.x, c.y, px, py, x, y));

    let outlineError = Infinity;
    for (const [i, gate] of gates.entries()) {
      const from = gate.project(px, py),
        to = gate.project(x, y);
      if ((from < 0 && to >= 0) || (from >= 0 && to < 0)) {
        const t = from / (from - to);
        const offset = Math.hypot(px + t * (x - px) - gate.x, py + t * (y - py) - gate.y);
        if (measuredPx(offset) <= triangleLimits[0].vertex) this.crossings[i] += to > from ? 1 : -1;
      }
      const v = TRIANGLE_VERTICES[i],
        w = TRIANGLE_VERTICES[(i + 1) % 3];
      const error = pointToSegmentDistance((px + x) / 2, (py + y) / 2, v.x, v.y, w.x, w.y);
      outlineError = Math.min(outlineError, error);
    }
    // Weight by distance: slowing down on a good edge must not hide a detour.
    this.pathErrorTotal += outlineError * step;
  }

  private completedLap(): boolean {
    return this.crossings.every((n) => n > 0) || this.crossings.every((n) => n < 0);
  }

  progress(): string {
    const distancePct = (this.travelledPx / (TRIANGLE_SIDE_PX * 3)) * 100;
    const crossed = this.crossings.filter((n) => n !== 0).length;
    return `${Math.min(((crossed + 0.5) * 100) / 3, 100, distancePct).toFixed(0)}%`;
  }

  result(x: number, y: number): TriangleResult {
    const [a] = TRIANGLE_VERTICES;
    const closureErrorPx = measuredPx(Math.hypot(x - a.x, y - a.y));
    const minB = measuredPx(this.minB);
    const minC = measuredPx(this.minC);
    const missingVertices = [
      ...(minB <= triangleLimits[0].vertex ? [] : ["B"]),
      ...(minC <= triangleLimits[0].vertex ? [] : ["C"]),
    ];
    const cornerErrorPx = Math.max(minB, minC);
    const pathErrorPx =
      this.travelledPx > 0
        ? measuredPx(this.pathErrorTotal / this.travelledPx)
        : Number.POSITIVE_INFINITY;
    const stars = this.completedLap()
      ? triangleStars(cornerErrorPx, pathErrorPx, closureErrorPx)
      : 0;
    const success = stars > 0;

    return { success, stars, cornerErrorPx, pathErrorPx, closureErrorPx, missingVertices };
  }
}

export function finishTriangleLesson(
  g: GameContext,
  result: TriangleResult,
  elapsed: number,
  blockCount: number,
): boolean {
  if (!result.success) {
    let message: string;
    if (result.missingVertices.length > 0) {
      const vertices = result.missingVertices.join("・");
      message = tx(
        `未通過の頂点: ${vertices} — ガイドに沿って各頂点の${metres(triangleLimits[0].vertex)} m以内を通りましょう`,
        `Missed vertices: ${result.missingVertices.join(", ")} — follow the guide within ${metres(triangleLimits[0].vertex)} m of each vertex`,
      );
    } else if (
      !Number.isFinite(result.pathErrorPx) ||
      result.pathErrorPx > triangleLimits[0].path
    ) {
      message = Number.isFinite(result.pathErrorPx)
        ? tx(
            `経路の平均ずれ ${metres(result.pathErrorPx)} m — 三角形の辺に沿って、${metres(triangleLimits[0].path)} m以内を目指しましょう`,
            `Average path error ${metres(result.pathErrorPx)} m — follow the triangle edges; aim for ${metres(triangleLimits[0].path)} m or less`,
          )
        : tx(
            "経路を確認できません — ガイドの3辺に沿って走行しましょう",
            "No path to evaluate — drive along all three guide edges",
          );
    } else if (
      !Number.isFinite(result.closureErrorPx) ||
      result.closureErrorPx > triangleLimits[0].vertex
    ) {
      message = Number.isFinite(result.closureErrorPx)
        ? tx(
            `始点からのずれ ${metres(result.closureErrorPx)} m — STARTの${metres(triangleLimits[0].vertex)} m以内で停止しましょう`,
            `Start-point error ${metres(result.closureErrorPx)} m — finish within ${metres(triangleLimits[0].vertex)} m of START`,
          )
        : tx(
            "帰還位置を確認できません — 再実行してください",
            "Cannot evaluate the finish position — run again",
          );
    } else {
      message = tx(
        `三角形の周回が未完了です — 各辺の中点から${triangleLimits[0].vertex}cm以内を通り、同じ向きに一周しましょう`,
        `Triangle lap incomplete — pass within ${triangleLimits[0].vertex} cm of each midpoint in a single direction around the course`,
      );
    }
    g.setStatus(message, "var(--warn)");
    return false;
  }

  g.awardStars(
    result.stars,
    `Shape error <b>${metres(result.pathErrorPx)} m</b><br>` +
      `Corners     <b>${metres(result.cornerErrorPx)} m</b><br>` +
      `Closure     <b>${metres(result.closureErrorPx)} m</b><br>` +
      `Blocks      <b>${blockCount}</b><br>` +
      `Time        <b>${elapsed.toFixed(2)} s</b>`,
    undefined,
    { timeSeconds: elapsed },
  );
  return true;
}
