// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, withA } from "../core/theme";
import { tx } from "../i18n";
import { ARM, fk, type Pt } from "./arm";
import { JOINT_KEYS } from "./joint_keys";

// The arm can reach up to y=170. Keep guidance above it and below the timer.
export function drawJointGuide(
  c: CanvasRenderingContext2D,
  q1: number,
  q2: number,
  shoulder: number,
  elbow: number,
) {
  c.save();
  c.textBaseline = "middle";
  c.textAlign = "center";
  function drawJoint(
    { x, plus, minus }: (typeof JOINT_KEYS)[number],
    pivot: Pt,
    color: string,
    name: string,
    angle: number,
    direction: number,
  ) {
    c.fillStyle = color;
    c.font = "bold 30px system-ui, sans-serif";
    c.fillText(name, x, 47);
    c.font = "bold 28px ui-monospace, monospace";
    c.fillText(Math.round((angle * 180) / Math.PI) + "°", x, 87);
    c.font = "bold 40px system-ui, sans-serif";
    for (const sign of [1, -1]) {
      const active = direction * sign > 0;
      const keyX = x - sign * 75;
      c.fillStyle = active ? color : withA(color, 0.09);
      c.beginPath();
      c.roundRect(keyX - 64, 111, 128, 48, 10);
      c.fill();
      c.fillStyle = active ? theme.onAccent : color;
      c.fillText(sign > 0 ? plus.symbol : minus.symbol, keyX, 135);
    }
    c.strokeStyle = color;
    c.lineWidth = direction ? 6 : 4;
    c.beginPath();
    c.arc(pivot.x, pivot.y, 16, 0, Math.PI * 2);
    c.stroke();
    if (!direction) return;
    // Screen y grows downward, so a positive joint command turns counterclockwise.
    const sign = Math.sign(direction);
    c.save();
    c.translate(pivot.x, pivot.y);
    c.scale(sign, 1);
    c.lineCap = "round";
    c.beginPath();
    c.arc(0, 0, 40, -0.25, -Math.PI + 0.25, true);
    c.stroke();
    c.beginPath();
    c.moveTo(-50, -20);
    c.lineTo(-39, -7);
    c.lineTo(-25, -17);
    c.stroke();
    c.restore();
  }
  drawJoint(JOINT_KEYS[0], ARM.base, theme.accent, tx("肩", "Shoulder"), q1, shoulder);
  drawJoint(JOINT_KEYS[1], fk(q1, q2).elbow, theme.accent2, tx("肘", "Elbow"), q2, elbow);
  c.restore();
}

/** Cue the next action using the physical tip, never just the cursor. */
export function drawTipPrompt(c: CanvasRenderingContext2D, text: string, color: string) {
  c.save();
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.fillStyle = color;
  c.font = "bold 30px system-ui, sans-serif";
  c.fillText(text, 400, 90, 750);
  c.restore();
}

export function drawTipCursor(c: CanvasRenderingContext2D, { x, y }: Pt, outside: boolean) {
  c.save();
  c.translate(x, y);
  c.strokeStyle = outside ? theme.danger : theme.warn;
  c.lineWidth = 3;
  c.beginPath();
  c.arc(0, 0, 11, 0, Math.PI * 2);
  for (const sign of [-1, 1]) {
    c.moveTo(18 * sign, 0);
    c.lineTo(5 * sign, 0);
    c.moveTo(0, 18 * sign);
    c.lineTo(0, 5 * sign);
  }
  c.stroke();
  c.restore();
}
