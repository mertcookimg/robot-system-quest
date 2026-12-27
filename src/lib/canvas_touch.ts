// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Makes existing canvas mouse interactions work reliably with direct touch.
// Pointer capture keeps a drag alive even when the finger leaves the canvas,
// which is required by wiring, goal placement, arm, and image-processing stages.

import { bindTouchGesture } from "./touch_gesture";

const TOUCH_MOUSE_SOURCE = 42;

/** A tap sets the cursor but must not trigger the gripper before the arm moves. */
export function isCanvasTouch(event: MouseEvent): boolean {
  return event.detail === TOUCH_MOUSE_SOURCE;
}

/**
 * Return a canvas-space radius that stays finger-friendly after the canvas is
 * scaled down on a coarse-pointer device.
 */
export function canvasInteractionRadius(
  canvas: HTMLCanvasElement,
  defaultRadius: number,
  minimumCssRadius: number,
): number {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function" ||
    !window.matchMedia("(any-pointer: coarse)").matches
  ) {
    return defaultRadius;
  }
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return defaultRadius;
  const canvasPerCssPixel = Math.max(canvas.width / rect.width, canvas.height / rect.height);
  return Math.max(defaultRadius, minimumCssRadius * canvasPerCssPixel);
}

function dispatchMouse(
  canvas: HTMLCanvasElement,
  type: "mousedown" | "mousemove" | "mouseup" | "mouseleave",
  event: PointerEvent,
): void {
  canvas.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: event.clientX,
      clientY: event.clientY,
      button: 0,
      buttons: type === "mouseup" || type === "mouseleave" ? 0 : 1,
      detail: TOUCH_MOUSE_SOURCE,
      view: window,
    }),
  );
}

export function setupCanvasTouch(canvas: HTMLCanvasElement): void {
  canvas.classList.add("touch-interactive");

  // Mobile browsers can treat a long press on a canvas as an image download
  // request. The canvas is an operation surface here, so suppress that native
  // menu without affecting context menus elsewhere in the page.
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  bindTouchGesture(canvas, {
    accept: (event) => event.pointerType !== "mouse",
    start(event) {
      // Mouse-driven stages often update their cursor in `mousemove` and act
      // on it in `mousedown`. Sync the touch position first so a tap never
      // acts on the previous cursor position.
      dispatchMouse(canvas, "mousemove", event);
      dispatchMouse(canvas, "mousedown", event);
    },
    move(event) {
      event.preventDefault();
      dispatchMouse(canvas, "mousemove", event);
    },
    end(event, cancelled) {
      event.preventDefault();
      dispatchMouse(canvas, cancelled ? "mouseleave" : "mouseup", event);
    },
  });
}
