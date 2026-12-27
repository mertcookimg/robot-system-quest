// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Gamepad input for the navigation stage. navigation uses canvas click+drag to
// send a goal pose, so on the pad side we maintain a "virtual cursor" and
// dispatch synthesized MouseEvents to the canvas for preview and submission.

import { primaryGamepad } from "./stage_gamepads";
import { isStageInteractionBlocked } from "./input_guard";

const STICK_DEAD = 0.15;
const DPAD_SPEED = 330; // canvas px/second (digital), matching 5.5 px at 60 Hz
const STICK_MAX_SPEED = 540; // canvas px/second (analog full deflection)

let canvasEl: HTMLCanvasElement | null = null;
let cursorEl: HTMLElement | null = null;
let active = false;
let cursorX = 0;
let cursorY = 0;
let dragging = false;
let prevAction = false; // pad A or keyboard Space/Enter
let prevB = false;
let initialized = false;
const heldKbArrows = new Set<string>();
const heldActions = new Set<string>();
let padActionHeld = false;

function ensureCursorEl() {
  if (cursorEl) return;
  cursorEl = document.createElement("div");
  cursorEl.id = "pad-cursor";
  document.body.appendChild(cursorEl);
}

export function setNavpadCanvas(c: HTMLCanvasElement) {
  canvasEl = c;
}

export function isNavpadActive(): boolean {
  return active;
}

export function activateNavpad() {
  if (!canvasEl) return;
  ensureCursorEl();
  if (!initialized) {
    cursorX = canvasEl.width / 2;
    cursorY = canvasEl.height / 2;
    initialized = true;
  }
  active = true;
}

export function deactivateNavpad() {
  active = false;
  cancelNavpadInput();
}

function cancelDrag(): void {
  if (dragging) dispatchCanvasMouseEvent("mouseleave");
  dragging = false;
}

export function cancelNavpadInput(pad = primaryGamepad()): void {
  cancelDrag();
  // Closing a dialog must not turn its held A press into a new canvas goal.
  padActionHeld = pad?.buttons[0]?.pressed ?? false;
  prevAction = padActionHeld;
  prevB = pad?.buttons[1]?.pressed ?? false;
  heldActions.clear();
  heldKbArrows.clear();
  if (cursorEl) cursorEl.style.display = "none";
}

// Returns true when navpad consumed the event (caller should preventDefault).
export function onNavpadKeyDown(key: string): boolean {
  if (!active || isStageInteractionBlocked()) return false;
  if (key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight") {
    heldKbArrows.add(key);
    return true;
  }
  if (key === " " || key === "Enter") {
    heldActions.add(key);
    return true;
  }
  if (key === "Escape" && dragging) {
    cancelDrag();
    return true;
  }
  return false;
}

export function onNavpadKeyUp(key: string, cancelled = false) {
  heldKbArrows.delete(key);
  // Rotation and pointer loss cancel immediately unless another device owns the drag.
  if (heldActions.delete(key) && cancelled && heldActions.size === 0 && !padActionHeld) {
    cancelDrag();
    prevAction = false;
  }
}

function dispatchCanvasMouseEvent(type: "mousedown" | "mousemove" | "mouseup" | "mouseleave") {
  if (!canvasEl) return;
  const rect = canvasEl.getBoundingClientRect();
  const scaleX = rect.width / canvasEl.width;
  const scaleY = rect.height / canvasEl.height;
  const clientX = rect.left + cursorX * scaleX;
  const clientY = rect.top + cursorY * scaleY;
  canvasEl.dispatchEvent(
    new MouseEvent(type, {
      clientX,
      clientY,
      button: 0,
      buttons: dragging ? 1 : 0,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function updateCursorDOM() {
  if (!cursorEl || !canvasEl) return;
  cursorEl.style.display = "block";
  cursorEl.classList.toggle("dragging", dragging);
  const rect = canvasEl.getBoundingClientRect();
  const scaleX = rect.width / canvasEl.width;
  const scaleY = rect.height / canvasEl.height;
  cursorEl.style.left = rect.left + window.scrollX + cursorX * scaleX + "px";
  cursorEl.style.top = rect.top + window.scrollY + cursorY * scaleY + "px";
}

export function pollNavpad(pad: Gamepad | null, dt: number): void {
  if (!active || !canvasEl) return;
  if (isStageInteractionBlocked()) {
    cancelNavpadInput(pad);
    return;
  }

  let dx = 0,
    dy = 0;

  // Pad input
  if (pad) {
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const mag = Math.hypot(ax, ay);
    if (mag > STICK_DEAD) {
      const t = (mag - STICK_DEAD) / (1 - STICK_DEAD);
      const speed = t * t * STICK_MAX_SPEED;
      dx += (ax / mag) * speed;
      dy += (ay / mag) * speed;
    }
    if (pad.buttons[14]?.pressed) dx -= DPAD_SPEED;
    if (pad.buttons[15]?.pressed) dx += DPAD_SPEED;
    if (pad.buttons[12]?.pressed) dy -= DPAD_SPEED;
    if (pad.buttons[13]?.pressed) dy += DPAD_SPEED;
  }

  // Keyboard arrow keys (added to the pad input).
  if (heldKbArrows.has("ArrowLeft")) dx -= DPAD_SPEED;
  if (heldKbArrows.has("ArrowRight")) dx += DPAD_SPEED;
  if (heldKbArrows.has("ArrowUp")) dy -= DPAD_SPEED;
  if (heldKbArrows.has("ArrowDown")) dy += DPAD_SPEED;

  dx *= dt;
  dy *= dt;

  cursorX = Math.max(0, Math.min(canvasEl.width, cursorX + dx));
  cursorY = Math.max(0, Math.min(canvasEl.height, cursorY + dy));

  // Action button: gamepad A, or keyboard Space/Enter. We evaluate the three
  // mouse phases in independent `if`s rather than else-if so a same-frame
  // press-and-release still fires mousedown → mousemove → mouseup in order
  // (else-if would drop the mouseup if motion happens on the release frame).
  padActionHeld = pad?.buttons[0]?.pressed ?? false;
  const action = padActionHeld || heldActions.size > 0;
  if (action && !prevAction) {
    dragging = true;
    dispatchCanvasMouseEvent("mousedown");
  }
  // Show obstacles and spacing before pressing A/Enter, just as on mouse hover.
  if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
    dispatchCanvasMouseEvent("mousemove");
  }
  if (!action && prevAction && dragging) {
    dispatchCanvasMouseEvent("mouseup");
    dragging = false;
  }
  prevAction = action;

  // B button cancels an in-progress drag via mouseleave. Keyboard Escape is
  // handled in onNavpadKeyDown.
  const bPressed = pad?.buttons[1]?.pressed ?? false;
  if (bPressed && !prevB) cancelDrag();
  prevB = bPressed;

  updateCursorDOM();
}
