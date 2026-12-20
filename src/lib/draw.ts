// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Common Canvas-2D drawing utilities shared by every stage.
import { W, H, type Particle } from "../types";
import { DEFAULT_ROBOT_COLOR, getRobotColor, robotDetails } from "../core/robot_color";
import { getTheme, theme, withA } from "../core/theme";
import { reportCanvasHint, reportCanvasTimer } from "./canvas_readout";
import { rosAngularFromCanvas } from "./control_math";
import { stageColor } from "./stage_colors";
import { wrapCanvasText } from "./canvas_text";

/** Fill the whole canvas with the active theme's backdrop color. */
export function clearBackground(ctx: CanvasRenderingContext2D, width = W, height = H) {
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, width, height);
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  width = W,
  height = H,
  color = withA(theme.fgDim, 0.13),
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 50) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 50) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

export function drawZone(
  ctx: CanvasRenderingContext2D,
  zone: { x: number; y: number; r: number },
  color: string,
  label: string,
  animTime: number,
) {
  color = stageColor(color);
  const light = getTheme() === "light";
  const pulse = 0.7 + 0.3 * Math.sin(animTime * 3);
  ctx.save();
  // Double ring.
  ctx.strokeStyle = color;
  ctx.lineWidth = light ? 2.5 : 1.5;
  ctx.globalAlpha = light ? 1 : 0.85;
  ctx.beginPath();
  ctx.arc(zone.x, zone.y, zone.r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = light ? 0.55 + 0.2 * pulse : 0.4 * pulse;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(zone.x, zone.y, zone.r * (1.2 + 0.15 * pulse), 0, Math.PI * 2);
  ctx.stroke();
  // Center fill.
  ctx.globalAlpha = 0.12 * pulse;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(zone.x, zone.y, zone.r * 0.85, 0, Math.PI * 2);
  ctx.fill();
  // Center dot.
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(zone.x, zone.y, 2.5, 0, Math.PI * 2);
  ctx.fill();
  // Label.
  ctx.font = "700 12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  const halfLabel = ctx.measureText(label).width / 2;
  const labelX = Math.max(
    halfLabel + 6,
    Math.min((ctx.canvas?.width || W) - halfLabel - 6, zone.x),
  );
  const above = zone.y - zone.r - 12;
  const labelY = above >= 12 ? above : zone.y + zone.r + 14;
  ctx.fillText(label, labelX, Math.min((ctx.canvas?.height || H) - 12, labelY));
  ctx.restore();
}

/** Overlap solid rectangles so rotation and fractional scaling cannot open
 * hairline gaps between pixel rows. The outline extends one pixel on each side. */
export function drawRobotShell(ctx: CanvasRenderingContext2D, outline: string, body: string) {
  ctx.fillStyle = outline;
  ctx.fillRect(-11, -7, 23, 15);
  ctx.fillRect(-10, -8, 21, 17);
  ctx.fillRect(-9, -9, 19, 19);
  ctx.fillRect(-8, -10, 17, 21);
  ctx.fillRect(-6, -11, 13, 23);
  ctx.fillStyle = body;
  ctx.fillRect(-10, -7, 21, 15);
  ctx.fillRect(-9, -8, 19, 17);
  ctx.fillRect(-8, -9, 17, 19);
  ctx.fillRect(-6, -10, 13, 21);
}

export function drawRobotBody(
  ctx: CanvasRenderingContext2D,
  bumpFlash = 0,
  animTime = 0,
  color = getRobotColor(),
) {
  const hurt = bumpFlash > 0;
  const custom = !hurt && color !== DEFAULT_ROBOT_COLOR ? robotDetails(color) : undefined;
  const OUT = hurt ? "#5e1f3e" : (custom?.outline ?? "#2d2540");
  const BODY = hurt ? "#fda4af" : color;
  const BODY_LO = hurt ? "#fb7185" : (custom?.shade ?? "#e8d5c4");
  const ACCENT = hurt ? "#fb7185" : (custom?.marker ?? "#7dd3fc");
  const CHEEK = hurt ? "#fb7185" : (custom?.cheek ?? "#f7a8c4");

  const px = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };

  // Breathing: bob the body 1px up/down. The ground shadow doesn't bob.
  const bob = Math.round(Math.sin(animTime * 1.6));

  // -- Ground shadow (single line, doesn't move).
  px(-9, 14, 19, 1, "rgba(0, 0, 0, 0.32)");

  ctx.save();
  ctx.translate(0, bob);

  drawRobotShell(ctx, OUT, BODY);
  // One-line shadow at the bottom edge.
  px(-9, 7, 19, 1, BODY_LO);

  // -- Side tires (left and right, kept simple).
  px(-3, -11, 6, 1, OUT);
  px(-3, 10, 6, 1, OUT);

  // -- Forward marker (cyan 1px dot on the +x side).
  px(10, -1, 1, 3, ACCENT);

  // -- Face (small, biased toward the front).
  const blinkPhase = Math.sin(animTime * 1.5);
  const blinking = blinkPhase > 0.95;

  if (blinking) {
    // Closed eyes (- -).
    px(2, -2, 2, 1, OUT);
    px(2, 2, 2, 1, OUT);
  } else {
    // Pupils (2x2).
    px(2, -3, 2, 2, OUT);
    px(2, 1, 2, 2, OUT);
    // 1px highlight.
    const highlight = custom?.highlight ?? "#ffffff";
    px(3, -3, 1, 1, highlight);
    px(3, 1, 1, 1, highlight);
  }

  // -- Cheeks (1x1 pink dots).
  px(6, -1, 1, 1, CHEEK);
  px(6, 1, 1, 1, CHEEK);

  // -- Smiling mouth (small 3-pixel arc).
  px(7, 0, 1, 1, OUT);
  px(8, 1, 1, 1, OUT);

  ctx.restore();
}

// === Ghost (best run replay) ===
export function drawGhost(
  ctx: CanvasRenderingContext2D,
  pose: { x: number; y: number; theta: number },
  animTime: number,
) {
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.theta);

  // Flicker for a ghostly feel.
  const flicker = 0.6 + 0.1 * Math.sin(animTime * 8);

  // Pixel-art ghost: outline only, in purple.
  const px = (x: number, y: number, w: number, h: number) => ctx.fillRect(x, y, w, h);

  ctx.globalAlpha = 0.85 * flicker;
  ctx.fillStyle = theme.accent2;
  // Silhouette outline.
  px(-6, -10, 13, 1);
  px(-6, 9, 13, 1);
  px(-8, -9, 17, 1);
  px(-8, 8, 17, 1);
  px(-9, -8, 19, 1);
  px(-9, 7, 19, 1);
  px(-10, -7, 1, 15);
  px(10, -7, 1, 15);

  // Face.
  ctx.globalAlpha = 0.9 * flicker;
  px(2, -3, 2, 2);
  px(2, 1, 2, 2);

  // GHOST label.
  ctx.globalAlpha = 0.85 * flicker;
  ctx.font = "700 6.5px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.rotate(-pose.theta);
  ctx.fillText("GHOST", 0, 18);

  ctx.restore();
}

export function drawRobotLabel(_ctx: CanvasRenderingContext2D) {
  // Retro & simple finish — the body itself communicates enough that we
  // skip a model-number label.
}

export function drawTimer(ctx: CanvasRenderingContext2D, elapsed: number, best?: number) {
  if (reportCanvasTimer(ctx, elapsed, best)) return;
  ctx.save();
  const w = 110;
  const h = best != null ? 42 : 26;
  const x = W - w - 12;
  const y = 12;

  ctx.fillStyle = withA(theme.scrim, 0.85);
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();

  // TIME
  ctx.fillStyle = theme.accent;
  ctx.font = "600 12px ui-monospace, monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const timeY = best != null ? y + 12 : y + h / 2;
  ctx.fillText(`${elapsed.toFixed(2)}s`, x + w - 10, timeY);
  ctx.fillStyle = theme.fgDim;
  ctx.font = "9px ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.fillText("TIME", x + 10, timeY + 1);

  // BEST
  if (best != null) {
    const bestY = y + 30;
    ctx.fillStyle = theme.warn;
    ctx.font = "600 11px ui-monospace, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${best.toFixed(2)}s`, x + w - 10, bestY);
    ctx.fillStyle = theme.fgDim;
    ctx.font = "9px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText("BEST", x + 10, bestY + 1);
  }
  ctx.restore();
}

export function drawHint(ctx: CanvasRenderingContext2D, text: string) {
  if (reportCanvasHint(ctx, text)) return;
  ctx.save();
  ctx.fillStyle = theme.fgDim;
  ctx.font = "12px ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const lines = wrapCanvasText(ctx, text, (ctx.canvas?.width || W) - 28);
  const y = (ctx.canvas?.height || H) - 14 - (lines.length - 1) * 17;
  lines.forEach((line, i) => ctx.fillText(line, 14, y + i * 17));
  ctx.restore();
}

export function updateParticles(particles: Particle[], dt: number) {
  for (const p of particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    if (particles[i].age >= particles[i].life) particles.splice(i, 1);
  }
}

export function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]) {
  for (const p of particles) {
    const t = 1 - p.age / p.life;
    ctx.globalAlpha = t;
    ctx.fillStyle = stageColor(p.color);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * t, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function spawnBurst(
  particles: Particle[],
  x: number,
  y: number,
  color: string,
  count = 28,
  speed = 220,
) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const s = speed * (0.5 + Math.random() * 0.7);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0.6 + Math.random() * 0.5,
      age: 0,
      color,
      size: 2 + Math.random() * 3,
    });
  }
}

/**
 * Twist message text. `ang` must already follow REP-103 (counter-clockwise
 * positive); stages that integrate a canvas heading use fmtCanvasTwist.
 */
export function fmtTwist(lin: number, ang: number): string {
  const l = lin.toFixed(2).padStart(6, " ");
  const a = ang.toFixed(2).padStart(6, " ");
  return `geometry_msgs/msg/Twist linear.x:${l} angular.z:${a}`;
}

/**
 * Twist message text for a robot driven in canvas coordinates. The canvas Y
 * axis points down, so its clockwise-positive angular velocity is negated to
 * publish the REP-103 angular.z (left turn = positive).
 */
export function fmtCanvasTwist(lin: number, canvasAng: number): string {
  return fmtTwist(lin, rosAngularFromCanvas(canvasAng));
}

// Export the palette for factory use.
export const COLORS = {
  get ACCENT() {
    return theme.accent;
  },
  get ACCENT_2() {
    return theme.accent2;
  },
  get FG_DIM() {
    return theme.fgDim;
  },
  // Image-output beds and physical outlines retain their dark value.
  BG_DARK: "#172b4d",
  get FG() {
    return theme.fg;
  },
  get ON_ACCENT() {
    return theme.onAccent;
  },
  get OK() {
    return theme.ok;
  },
  get WARN() {
    return theme.warn;
  },
  get DANGER() {
    return theme.danger;
  },
};
