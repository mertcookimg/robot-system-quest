// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { theme, withA } from "../core/theme";
import { tx } from "../i18n";

export type VisionPreview = "edge_detection" | "object_detection";

function label(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  color = theme.fgMid,
  size = 9,
) {
  c.fillStyle = color;
  c.font = `600 ${size}px system-ui, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillText(value, x, y);
}

function arrow(c: CanvasRenderingContext2D, x: number, y: number) {
  c.strokeStyle = theme.accent2;
  c.lineWidth = 1.3;
  c.beginPath();
  c.moveTo(x - 6, y);
  c.lineTo(x + 5, y);
  c.moveTo(x + 1, y - 4);
  c.lineTo(x + 5, y);
  c.lineTo(x + 1, y + 4);
  c.stroke();
}

// Matching schematic inputs and boundaries, not a screenshot of detector output.
function edgeScene(c: CanvasRenderingContext2D, outline: boolean) {
  c.fillStyle = withA(theme.fg, 0.12);
  c.strokeStyle = theme.accent2;
  c.lineWidth = 1.2;
  c.beginPath();
  c.rect(13, 19, 34, 30);
  if (outline) c.stroke();
  else c.fill();

  c.fillStyle = withA(theme.fg, 0.4);
  c.beginPath();
  c.arc(76, 33, 16, 0, Math.PI * 2);
  if (outline) c.stroke();
  else c.fill();

  // A second brightness boundary inside the rectangle.
  c.fillStyle = withA(theme.fg, 0.28);
  if (!outline) c.fillRect(13, 34, 34, 15);
  else {
    c.beginPath();
    c.moveTo(13, 34);
    c.lineTo(47, 34);
    c.stroke();
  }
}

function edges(c: CanvasRenderingContext2D, width: number, height: number, time: number) {
  const panelWidth = Math.min(116, (width - 44) / 2);
  const panelHeight = Math.min(height - 31, (panelWidth * 62) / 106);
  const scale = Math.min(panelWidth / 106, panelHeight / 62);
  const left = width / 2 - 15 - panelWidth;
  const right = width / 2 + 15;
  const top = 18 + (height - 31 - panelHeight) / 2;
  label(c, tx("画像", "IMAGE"), left + panelWidth / 2, 12, theme.accent);
  label(c, tx("エッジ", "EDGES"), right + panelWidth / 2, 12, theme.accent2);
  [left, right].forEach((x, i) => {
    c.fillStyle = withA(i ? theme.accent2 : theme.accent, 0.045);
    c.strokeStyle = withA(i ? theme.accent2 : theme.accent, 0.24);
    c.lineWidth = 0.8;
    c.beginPath();
    c.roundRect(x, top, panelWidth, panelHeight, 5);
    c.fill();
    c.stroke();
    c.save();
    c.translate(x + (panelWidth - 106 * scale) / 2, top + (panelHeight - 62 * scale) / 2);
    c.scale(scale, scale);
    edgeScene(c, i === 1);
    c.restore();
  });
  // The same scan position relates the input to its boundaries.
  const scan = (Math.sin(time * 0.85) + 1) / 2;
  c.strokeStyle = withA(theme.accent, 0.5);
  c.lineWidth = 1;
  [left, right].forEach((x) => {
    const scanX = x + 5 + scan * (panelWidth - 10);
    c.beginPath();
    c.moveTo(scanX, top + 4);
    c.lineTo(scanX, top + panelHeight - 4);
    c.stroke();
  });
  arrow(c, width / 2, top + panelHeight / 2);
  label(
    c,
    tx("明るさの境目を取り出す", "Extract brightness boundaries"),
    width / 2,
    height - 2,
    theme.fgDim,
    8,
  );
}

function object(c: CanvasRenderingContext2D, kind: number, x: number, y: number, size: number) {
  c.save();
  c.translate(x, y);
  c.scale(size / 32, size / 32);
  const color = [theme.accent, theme.warn, theme.ok][kind];
  c.fillStyle = withA(color, 0.24);
  c.strokeStyle = color;
  c.lineWidth = 1.2;
  c.beginPath();
  if (kind === 0) {
    // A package with a seam, clearly distinct from its detection rectangle.
    c.rect(-14, -13, 28, 26);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(-14, -5);
    c.lineTo(14, -5);
    c.moveTo(0, -13);
    c.lineTo(0, 13);
    c.stroke();
  } else if (kind === 1) {
    c.arc(0, 0, 14, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.beginPath();
    c.ellipse(0, 0, 5, 14, -0.4, 0, Math.PI * 2);
    c.stroke();
  } else {
    c.moveTo(0, -16);
    c.lineTo(14, 12);
    c.lineTo(-14, 12);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(-8, 0);
    c.lineTo(8, 0);
    c.moveTo(-17, 16);
    c.lineTo(17, 16);
    c.stroke();
  }
  c.restore();
}

function objects(c: CanvasRenderingContext2D, width: number, height: number, time: number) {
  const threshold = [0.3, 0.6, 0.85, 0.6][Math.floor(time / 3.2) % 4];
  const size = Math.min(30, (width - 42) / 7, (height - 39) * 0.62);
  const centerY = (height + 9) / 2;
  const half = size * 0.72;
  const names = [tx("箱", "BOX"), tx("ボール", "BALL"), tx("コーン", "CONE")];
  const scores = [0.92, 0.76, 0.44];
  scores.forEach((score, i) => {
    const x = (width * (i + 0.5)) / 3;
    object(c, i, x, centerY, size);
    // The object remains in the image when the score filter removes its box.
    if (score < threshold) return;
    const color = [theme.accent, theme.warn, theme.ok][i];
    c.strokeStyle = withA(color, 0.7);
    c.lineWidth = 0.75;
    c.strokeRect(x - half, centerY - half, half * 2, half * 2);
    // Emphasize the corners without obscuring the object itself.
    c.lineWidth = 1.7;
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) {
        const xx = x + dx * half,
          yy = centerY + dy * half;
        c.beginPath();
        c.moveTo(xx - dx * 5, yy);
        c.lineTo(xx, yy);
        c.lineTo(xx, yy - dy * 5);
        c.stroke();
      }
    label(c, `${names[i]} ${score.toFixed(2)}`, x, centerY - half - 5, color);
  });
  label(
    c,
    `${tx("検出例", "EXAMPLE")} · ${tx("採用基準", "Threshold")} ≥ ${threshold.toFixed(2)}`,
    width / 2,
    height - 2,
    theme.fgDim,
    8,
  );
}

export function drawVisionPreview(
  c: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  id: VisionPreview,
) {
  c.save();
  c.fillStyle = theme.canvasBg;
  c.fillRect(0, 0, width, height);
  c.strokeStyle = withA(theme.accent2, 0.06);
  c.lineWidth = 1;
  for (let x = 8.5; x < width; x += 16) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, height);
    c.stroke();
  }
  for (let y = 8.5; y < height; y += 16) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(width, y);
    c.stroke();
  }
  if (id === "object_detection") objects(c, width, height, time);
  else edges(c, width, height, time);
  c.restore();
}
