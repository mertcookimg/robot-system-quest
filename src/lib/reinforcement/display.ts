// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, themeColor, withA } from "../../core/theme";
import { tx } from "../../i18n";
import { clearBackground, drawRobotBody } from "../draw";
import { stageColor } from "../stage_colors";
import {
  RL_WIDTH,
  RL_HEIGHT,
  RL_STARTS,
  RL_GOAL,
  RL_BONUS,
  RL_EPISODES,
  isReinforcementCellOpen,
  type GridPosition,
  type ReinforcementPolicy as Policy,
  type ReinforcementRun as Run,
} from "../reinforcement_model";
import { PREVIEW_STEP_SECONDS, type Comparison } from "./comparison";

type Scene =
  | {
      kind: "comparison";
      result: Comparison;
      trial: number;
      frame: number;
      playing: boolean;
      details: boolean;
      elapsed: number;
    }
  | { kind: "ready" | "training" | "trained"; sample?: Run; episode: number };

export const actionArrows = { up: "↑", right: "→", down: "↓", left: "←" } as const;
const same = (a: GridPosition, b: GridPosition) => a.x === b.x && a.y === b.y;

const tileColors = { wall: "#475569", goal: "#cbe9df", bonus: "#f6e5be", open: "#e8eff7" };

// The policy topic and the canvas use the same grid and direction symbols.
const grid = Array.from({ length: RL_HEIGHT }, (_, y) =>
  Array.from({ length: RL_WIDTH }, (_, x) => {
    const position = { x, y };
    const kind = !isReinforcementCellOpen(position)
      ? "wall"
      : same(position, RL_GOAL)
        ? "goal"
        : same(position, RL_BONUS)
          ? "bonus"
          : "open";
    return { position, kind } as const;
  }),
);

export function policyRows(policy: Policy): string[] {
  return grid.map((row) =>
    row
      .map(({ position, kind }) =>
        kind === "goal" ? "G" : kind === "wall" ? "#" : actionArrows[policy(position)],
      )
      .join(""),
  );
}

export function comparisonLabel(comparison: Comparison, index: number): string {
  if (index === 0) return comparison.previous ? tx("前回", "Previous") : tx("学習前", "Before");
  return comparison.previous ? tx("今回", "Current") : tx("学習後", "After training");
}

function text(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size = 20,
  color = "#172b4d",
): void {
  c.fillStyle = stageColor(color);
  c.font = `600 ${size}px system-ui, sans-serif`;
  c.textAlign = "center";
  c.fillText(value, x, y);
}
function board(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  cell: number,
  run: Run | undefined,
  at: number,
  color: string,
  policy?: Policy,
): void {
  for (const cells of grid) {
    for (const { position: p, kind } of cells) {
      const { x: col, y: row } = p;
      c.fillStyle = stageColor(tileColors[kind]);
      c.fillRect(x + col * cell + 1, y + row * cell + 1, cell - 2, cell - 2);
      c.strokeStyle = themeColor("#8194ae", "#3b506d");
      c.lineWidth = 1;
      c.strokeRect(x + col * cell + 1, y + row * cell + 1, cell - 2, cell - 2);
      if (kind === "goal") {
        const gx = x + (col + 0.34) * cell,
          gy = y + (row + 0.22) * cell;
        c.strokeStyle = stageColor("#28664c");
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(gx, gy);
        c.lineTo(gx, gy + cell * 0.56);
        c.stroke();
        c.fillStyle = stageColor("#087764");
        c.beginPath();
        c.moveTo(gx, gy);
        c.lineTo(gx + cell * 0.4, gy + cell * 0.15);
        c.lineTo(gx, gy + cell * 0.3);
        c.fill();
      } else if (kind === "bonus")
        text(c, "★", x + (col + 0.5) * cell, y + (row + 0.66) * cell, cell * 0.48, "#925b00");
      else if (policy && kind !== "wall") {
        const arrow = actionArrows[policy(p)];
        text(c, arrow, x + (col + 0.5) * cell, y + (row + 0.65) * cell, cell * 0.36, "#586a82");
      }
    }
  }
  const position = Math.min(Math.floor(at), run?.steps ?? 0);
  const path = run?.path ?? [RL_STARTS[0]];
  c.strokeStyle = stageColor(color);
  c.lineWidth = 3;
  c.beginPath();
  for (let i = 0; i <= position; i++) {
    const a = x + (path[i].x + 0.5) * cell,
      b = y + (path[i].y + 0.5) * cell;
    if (!i) c.moveTo(a, b);
    else c.lineTo(a, b);
  }
  c.stroke();
  const p = path[position];
  const next = path[position + 1] ?? p;
  const fraction = Math.min(1, at - position);
  const rx = x + (p.x + (next.x - p.x) * fraction + 0.5) * cell,
    ry = y + (p.y + (next.y - p.y) * fraction + 0.5) * cell;
  const previousPosition = path[position - 1] ?? p;
  const stationary = same(next, p);
  const dx = stationary ? p.x - previousPosition.x : next.x - p.x;
  const dy = stationary ? p.y - previousPosition.y : next.y - p.y;
  c.save();
  c.translate(rx, ry);
  c.rotate(dx || dy ? Math.atan2(dy, dx) : 0);
  c.scale(cell / 36, cell / 36);
  drawRobotBody(c, 0, at * PREVIEW_STEP_SECONDS);
  c.restore();
}
export function drawScene(c: CanvasRenderingContext2D, scene: Scene, paused: boolean): void {
  clearBackground(c);
  if (scene.kind === "comparison") {
    const { result, trial, frame, playing, details, elapsed } = scene;
    const moves = result.previewMoves[trial];
    const at = Math.min(moves, frame + (playing ? elapsed / PREVIEW_STEP_SECONDS : 0));
    text(c, tx(`同じ開始地点 ${trial + 1} / 3`, `Same start ${trial + 1} / 3`), 400, 47, 25);
    result.sides.forEach(({ policy, runs }, i) => {
      const x = 35 + i * 395;
      const color = i ? "#075f93" : "#6d42b5";
      text(c, comparisonLabel(result, i), x + 168, 94, 23, color);
      const run = runs[trial];
      board(c, x, 120, 48, run, at, color, details ? policy : undefined);
      text(c, `${Math.min(frame, run.steps)} ${tx("手", "moves")}`, x + 168, 396, 21);
      if (frame >= run.steps)
        text(
          c,
          run.success ? tx("ゴール到達", "Goal reached") : tx("打切り", "Move limit"),
          x + 168,
          429,
          22,
          run.success ? "#087764" : "#925b00",
        );
      else if (!playing) text(c, tx("続きは省略", "Rest omitted"), x + 168, 429, 22, "#925b00");
    });
    text(
      c,
      tx(
        `最初の${moves}手を抜粋。全3地点の結果は下へ`,
        `First ${moves} moves. All 3 results are below.`,
      ),
      400,
      478,
      19,
    );
  } else {
    text(
      c,
      scene.kind === "training"
        ? tx("試して、報酬から学ぶ", "Try actions. Learn from rewards.")
        : tx("旗のゴールへ行けるかな？", "Can the robot reach the flag?"),
      400,
      48,
      27,
    );
    const { sample } = scene;
    board(c, 204, 92, 56, sample, sample?.steps ?? 0, "#075f93");
    text(
      c,
      scene.kind === "training"
        ? tx(
            `直近の1試行 · ${scene.episode}/${RL_EPISODES}`,
            `Latest trial · ${scene.episode}/${RL_EPISODES}`,
          )
        : tx("旗 = ゴール ／ ★ = 寄り道", "Flag = goal / ★ = detour"),
      400,
      415,
      23,
    );
    text(
      c,
      scene.kind === "training"
        ? tx("軌跡は実際の学習記録です", "Path from an actual training trial")
        : scene.kind === "trained"
          ? tx("学習完了。「動きを見る」を押そう", "Learning complete. Choose Watch the robots.")
          : tx("操作パネルから学習を始めます", "Start learning in the control panel"),
      400,
      458,
      20,
    );
  }
  if (paused) {
    c.fillStyle = withA(theme.scrim, 0.75);
    c.fillRect(240, 205, 320, 68);
    text(c, tx("一時停止中", "Paused"), 400, 249, 28, "#172b4d");
  }
}
