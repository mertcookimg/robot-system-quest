// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { setupCardDemos } from "../guide/card_demos";

let pendingFrame = 0;
let generation = 0;
let dispose: (() => void) | undefined;
let restoreCanvas: (() => void) | undefined;

/** Cards and both guide dialogs show the same stage-specific gameplay preview. */
export function startDemo(stageId: string): void {
  stopDemo();
  const canvas = document.getElementById("lesson-demo-canvas") as HTMLCanvasElement | null;
  if (!canvas?.parentElement) return;
  const current = generation;
  const hadClass = canvas.classList.contains("card-demo");
  const previousStage = canvas.dataset.stageDemo;
  canvas.classList.add("card-demo");
  canvas.dataset.stageDemo = stageId;
  restoreCanvas = () => {
    if (!hadClass) canvas.classList.remove("card-demo");
    if (previousStage === undefined) delete canvas.dataset.stageDemo;
    else canvas.dataset.stageDemo = previousStage;
  };
  // Wait for the opened dialog's dimensions, including in reduced-motion mode.
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    if (current !== generation || !canvas.isConnected || !canvas.parentElement) return;
    dispose = setupCardDemos(canvas.parentElement);
  });
}

export function stopDemo(): void {
  generation++;
  if (pendingFrame) cancelAnimationFrame(pendingFrame);
  pendingFrame = 0;
  dispose?.();
  dispose = undefined;
  restoreCanvas?.();
  restoreCanvas = undefined;
}
