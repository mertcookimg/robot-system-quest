// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Keep instructions readable, wrapping and zoomable outside the canvas at
// every size. Compact layouts also move timing here. Capture only the live
// stage canvas, never the Guide's preview canvases.
import { tx } from "../i18n";
import { isStageSimulationPaused } from "./input_guard";
import { updateText } from "./update_text";

let canvas: HTMLCanvasElement | null = null;
let compact: MediaQueryList | null = null;
let shortViewport: MediaQueryList | null = null;
let panel: HTMLElement | null = null;
let hintElement: HTMLElement | null = null;
let timerElement: HTMLElement | null = null;
let revealOnPlay = false;
let hint = "";
let timer: { elapsed: number; best?: number } | null = null;

/** Wait until the first playable frame, when the responsive layout and the
 * wrapped instructions have their actual sizes. Never follow normal scrolling. */
export function requestGameView(): void {
  revealOnPlay = true;
}

function revealGameView(): void {
  if (!revealOnPlay || !canvas || isStageSimulationPaused()) return;
  revealOnPlay = false;
  const wrap = canvas.closest<HTMLElement>(".canvas-wrap");
  const view = wrap?.ownerDocument.defaultView;
  if (!wrap || !view) return;
  const scene = wrap.getBoundingClientRect();
  if (!scene.height) return;
  const pad = wrap.ownerDocument.getElementById("touchpad")?.getBoundingClientRect();
  // In portrait, settings may sit between the sticky board and the pad.
  // Scroll past those settings only as far as the top of the pad allows.
  const stacked = pad?.height && !wrap.closest(".touch-play-row");
  const limit = stacked ? pad.top - scene.height - 16 : scene.top - 8;
  const bottom = Math.max(scene.bottom, pad?.bottom ?? 0);
  const needed = bottom + 12 - view.innerHeight;
  if (stacked && limit < 0) {
    // The previous stage may have been scrolled to the terminal, leaving the
    // new pad above or behind the sticky scene.
    view.scrollBy(0, limit);
  } else if (needed > 0) {
    // Keep an entire toolbar or status line above the board when it fits.
    const anchors = wrap.ownerDocument.querySelectorAll(".header-toolbar, #mode-tabs, #status");
    const offset = Array.from(anchors, (el) => el.getBoundingClientRect().top - 8).find(
      (top) => top >= needed,
    );
    view.scrollBy(0, Math.min(limit, offset ?? needed));
  }
}

/** Show the controls under the board without scrolling its top out of view. */
export function revealCanvasControls(wrap: HTMLElement) {
  const view = wrap.ownerDocument.defaultView;
  if (!view || !wrap.isConnected) return;
  const { top, bottom } = wrap.getBoundingClientRect();
  const offset = Math.min(top - 8, bottom + 24 - view.innerHeight);
  if (offset > 0) view.scrollBy(0, offset);
}

export function setupCanvasReadout(target: HTMLCanvasElement): void {
  panel?.remove();
  canvas = target;
  compact = target.ownerDocument.defaultView?.matchMedia("(max-width: 840px)") ?? null;
  shortViewport = target.ownerDocument.defaultView?.matchMedia("(max-height: 640px)") ?? null;
  panel = target.ownerDocument.createElement("div");
  panel.className = "canvas-readout";
  panel.hidden = true;
  timerElement = target.ownerDocument.createElement("p");
  timerElement.className = "canvas-readout-time";
  hintElement = target.ownerDocument.createElement("p");
  hintElement.className = "canvas-readout-hint";
  panel.append(timerElement, hintElement);
  target.after(panel);
  clearCanvasReadout();
}

export function beginCanvasReadoutFrame(): void {
  hint = "";
  timer = null;
}

/** True means wrapping HTML instructions replace this canvas text. */
export function reportCanvasHint(ctx: CanvasRenderingContext2D, text: string): boolean {
  if (!canvas || ctx.canvas !== canvas) return false;
  hint = text;
  return true;
}

/** True means the compact HTML readout replaces this canvas timer. */
export function reportCanvasTimer(
  ctx: CanvasRenderingContext2D,
  elapsed: number,
  best?: number,
): boolean {
  if (!canvas || ctx.canvas !== canvas) return false;
  timer = { elapsed, best };
  return !!(compact?.matches || shortViewport?.matches);
}

function setText(element: HTMLElement, text: string): void {
  updateText(element, text);
  if (element.hidden !== !text) element.hidden = !text;
}

function renderReadout(): void {
  if (!panel || !hintElement || !timerElement) return;
  const showTimer = !!(compact?.matches || shortViewport?.matches) && timer !== null;
  if (!hint && !showTimer) {
    if (!panel.hidden) panel.hidden = true;
    setText(hintElement, "");
    setText(timerElement, "");
    return;
  }
  // No live region: a running timer must not continuously interrupt speech.
  const timeText =
    showTimer && timer
      ? `${tx("時間", "Time")} ${timer.elapsed.toFixed(1)} s${timer.best == null ? "" : ` · ${tx("ベスト", "Best")} ${timer.best.toFixed(2)} s`}`
      : "";
  setText(timerElement, timeText);
  setText(hintElement, hint);
  if (panel.hidden) panel.hidden = false;
}

export function endCanvasReadoutFrame(): void {
  renderReadout();
  revealGameView();
}

export function clearCanvasReadout(): void {
  revealOnPlay = false;
  beginCanvasReadoutFrame();
  if (panel) panel.hidden = true;
  if (hintElement) setText(hintElement, "");
  if (timerElement) setText(timerElement, "");
}
