// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, themeColor } from "../core/theme";
import { stageColor } from "./stage_colors";
import { drawCanvasLabel } from "./canvas_text";

// Shared production artwork: previews and playable stages use the same actors.

export interface RaceCarAppearance {
  bodyColor: string;
  outline: string;
  accent: string;
  isPlayer: boolean;
  isPlayer2?: boolean;
}

export function drawRaceCarBody(ctx: CanvasRenderingContext2D, r: RaceCarAppearance, t: number) {
  const px = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = stageColor(c);
    ctx.fillRect(x, y, w, h);
  };
  const bob = Math.round(Math.sin((t + (r.isPlayer ? 0 : 1.7)) * 1.6));
  px(-9, 14, 19, 1, "rgba(0,0,0,0.32)");

  ctx.save();
  ctx.translate(0, bob);

  // Body (outline via 4-direction shift).
  const sil = (color: string, dx = 0, dy = 0) => {
    const row = (y: number, halfW: number) => px(-halfW + dx, y + dy, halfW * 2 + 1, 1, color);
    row(-10, 6);
    row(-9, 8);
    row(-8, 9);
    for (let y = -7; y <= 7; y++) row(y, 10);
    row(8, 9);
    row(9, 8);
    row(10, 6);
  };
  sil(r.outline, 0, -1);
  sil(r.outline, 0, 1);
  sil(r.outline, -1, 0);
  sil(r.outline, 1, 0);
  sil(r.bodyColor);
  px(-9, 7, 19, 1, "rgba(0,0,0,0.22)");

  // Eyes — humans blink, AIs stay open.
  const blink = (r.isPlayer || r.isPlayer2) && Math.sin(t * 1.5) > 0.95;
  if (blink) {
    px(2, -2, 2, 1, r.outline);
    px(2, 2, 2, 1, r.outline);
  } else {
    px(2, -3, 2, 2, r.outline);
    px(2, 1, 2, 2, r.outline);
    px(3, -3, 1, 1, "#ffffff");
    px(3, 1, 1, 1, "#ffffff");
  }
  // Forward accent.
  px(10, -1, 1, 3, r.accent);
  // Top and bottom tires (black lines).
  px(-3, -11, 6, 1, r.outline);
  px(-3, 10, 6, 1, r.outline);

  ctx.restore();
}

export function drawFollowerBuddy(ctx: CanvasRenderingContext2D, t: number, leaderTheta: number) {
  const px = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  // Pulse aura (drawn behind so it sits below the body).
  const pulse = 0.5 + 0.5 * Math.sin(t * 3);
  ctx.save();
  ctx.rotate(-leaderTheta);
  ctx.globalAlpha = 0.18 * pulse;
  ctx.strokeStyle = stageColor("#7dd3fc");
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 16 + pulse * 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = themeColor("#075f93", stageColor("rgba(125, 211, 252, 0.85)"));
  ctx.font = "700 10px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("LEADER", 0, -18);
  ctx.restore();

  // Breathing.
  const bob = Math.round(Math.sin(t * 1.6));
  ctx.save();
  ctx.translate(0, bob);

  // Silhouette outline via 4-direction shift.
  const sil = (color: string, dx = 0, dy = 0) => {
    const row = (y: number, halfW: number) => px(-halfW + dx, y + dy, halfW * 2 + 1, 1, color);
    row(-10, 6);
    row(-9, 8);
    row(-8, 9);
    for (let y = -7; y <= 7; y++) row(y, 10);
    row(8, 9);
    row(9, 8);
    row(10, 6);
  };
  sil("#0c4a6e", 0, -1);
  sil("#0c4a6e", 0, 1);
  sil("#0c4a6e", -1, 0);
  sil("#0c4a6e", 1, 0);
  sil("#7dd3fc");
  // Bottom-edge shadow.
  px(-9, 7, 19, 1, "#0c4a6e");

  // Eyes — navy, to match this robot's blue palette.
  px(2, -3, 2, 2, "#0c4a6e");
  px(2, 1, 2, 2, "#0c4a6e");
  px(3, -3, 1, 1, "#ffffff");
  px(3, 1, 1, 1, "#ffffff");
  // Forward dot.
  px(10, -1, 1, 3, "#fcd34d");

  ctx.restore();
}

export function drawSumoOpponent(
  c: CanvasRenderingContext2D,
  enemy: { x: number; y: number; theta: number },
  flash: boolean,
): void {
  c.save();
  c.translate(enemy.x, enemy.y);
  // Ground shadow.
  c.fillStyle = stageColor("rgba(0, 0, 0, 0.32)");
  c.fillRect(-9, 14, 19, 1);
  c.rotate(enemy.theta);
  // Body.
  c.fillStyle = stageColor(flash ? "#7f1d1d" : "#3d1526");
  c.strokeStyle = stageColor(flash ? "#fecaca" : "#be2949");
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(-11, -11, 22, 22, 5);
  c.fill();
  c.stroke();
  // Tires.
  c.fillStyle = stageColor("#2d2540");
  c.fillRect(-4, -13, 8, 2);
  c.fillRect(-4, 11, 8, 2);
  // Forward ram spike.
  c.fillStyle = stageColor("#be2949");
  c.beginPath();
  c.moveTo(11, -4);
  c.lineTo(17, 0);
  c.lineTo(11, 4);
  c.closePath();
  c.fill();
  // Angry eyes.
  c.fillStyle = stageColor("#fecaca");
  c.fillRect(2, -6, 4, 2);
  c.fillRect(2, 4, 4, 2);
  c.restore();
}

export function drawRescueVictim(
  c: CanvasRenderingContext2D,
  v: { x: number; y: number; carried: boolean },
  i: number,
): void {
  c.fillStyle = stageColor("#925b00");
  c.strokeStyle = stageColor("#0a0f1f");
  c.lineWidth = 2;
  c.beginPath();
  c.arc(v.x, v.y, 10, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = theme.panel;
  c.font = "900 10px monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("☺", v.x, v.y + 1);
  if (!v.carried) {
    c.fillStyle = stageColor("#925b00");
    c.font = "700 8px monospace";
    drawCanvasLabel(c, `BOT ${i + 1}`, v.x, v.y - 17);
  }
}

export function drawPatrolEnemy(
  ctx: CanvasRenderingContext2D,
  e: { x: number; y: number; theta: number },
  disabled: boolean,
  animTime: number,
) {
  // Shadow.
  ctx.save();
  ctx.fillStyle = stageColor("rgba(0, 0, 0, 0.45)");
  ctx.beginPath();
  ctx.ellipse(e.x, e.y + 18, 22, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Body.
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.theta);

  // Outer shell.
  ctx.fillStyle = stageColor(disabled ? "#374151" : "#7f1d1d");
  ctx.beginPath();
  ctx.roundRect(-20, -14, 40, 28, 6);
  ctx.fill();

  // Main body.
  const grad = ctx.createLinearGradient(0, -12, 0, 12);
  if (disabled) {
    grad.addColorStop(0, stageColor("#9ca3af"));
    grad.addColorStop(1, stageColor("#374151"));
  } else {
    grad.addColorStop(0, stageColor("#fecaca"));
    grad.addColorStop(0.5, stageColor("#dc2626"));
    grad.addColorStop(1, stageColor("#7f1d1d"));
  }
  ctx.fillStyle = stageColor(grad);
  ctx.beginPath();
  ctx.roundRect(-17, -12, 34, 24, 5);
  ctx.fill();
  ctx.strokeStyle = stageColor(disabled ? "#6b7280" : "#be2949");
  ctx.lineWidth = 1;
  ctx.stroke();

  // Central core.
  if (!disabled) {
    const corePulse = 0.6 + 0.4 * Math.sin(animTime * 5);
    ctx.fillStyle = stageColor(`rgba(220, 38, 38, ${0.5 * corePulse})`);
    ctx.fillRect(-12, -9, 24, 14);
    ctx.fillStyle = stageColor("#be2949");
    ctx.beginPath();
    ctx.arc(0, -2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = stageColor("#fff");
    ctx.beginPath();
    ctx.arc(0, -2, 1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = stageColor("#6b7280");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-5, -6);
    ctx.lineTo(5, 4);
    ctx.moveTo(5, -6);
    ctx.lineTo(-5, 4);
    ctx.stroke();
  }

  // Wheels.
  ctx.fillStyle = stageColor("#edf3fb");
  ctx.fillRect(-20, -14, 4, 5);
  ctx.fillRect(16, -14, 4, 5);
  ctx.fillRect(-20, 9, 4, 5);
  ctx.fillRect(16, 9, 4, 5);

  // Front sensor.
  if (!disabled) {
    ctx.fillStyle = stageColor("#d8e2ef");
    ctx.beginPath();
    ctx.arc(13, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = stageColor("#be2949");
    ctx.beginPath();
    ctx.arc(13, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export type KitchenFood = "bun" | "patty" | "cheese" | "lettuce" | "tomato";

export const KITCHEN_FOOD: Record<KitchenFood, { color: string; label: string }> = {
  bun: { color: "#f6c66b", label: "BUN" },
  patty: { color: "#9a5b42", label: "MEAT" },
  cheese: { color: "#facc15", label: "CHEESE" },
  lettuce: { color: "#4ade80", label: "LETTUCE" },
  tomato: { color: "#be2949", label: "TOMATO" },
};

export function drawKitchenFood(
  c: CanvasRenderingContext2D,
  kind: KitchenFood,
  x: number,
  y: number,
  scale = 1,
  angle = 0,
) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(scale, scale);
  const col = KITCHEN_FOOD[kind].color;
  c.fillStyle = stageColor(col);
  c.strokeStyle = stageColor("#0a0f1f");
  c.lineWidth = 2.5;
  if (kind === "bun") {
    c.beginPath();
    c.roundRect(-16, -9, 32, 18, 9);
    c.fill();
    c.stroke();
    c.fillStyle = stageColor("#fff3");
    for (const sx of [-8, 0, 8]) c.fillRect(sx - 1, -5, 3, 2);
  } else if (kind === "cheese") {
    c.beginPath();
    c.moveTo(-17, -8);
    c.lineTo(17, -8);
    c.lineTo(13, 9);
    c.lineTo(-15, 7);
    c.closePath();
    c.fill();
    c.stroke();
  } else if (kind === "lettuce") {
    c.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = i % 2 ? 12 : 17;
      const px = Math.cos(a) * r,
        py = Math.sin(a) * r * 0.55;
      i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath();
    c.fill();
    c.stroke();
  } else {
    c.beginPath();
    c.roundRect(-16, -8, 32, 16, 6);
    c.fill();
    c.stroke();
  }
  c.restore();
}
