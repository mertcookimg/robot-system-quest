// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { mountCardDemos } from "./card_demo_loader";

let dispose: (() => void) | undefined;

/** Cards and both guide dialogs show the same stage-specific gameplay preview. */
export function startDemo(stageId: string): void {
  stopDemo();
  const canvas = document.getElementById("lesson-demo-canvas") as HTMLCanvasElement | null;
  if (!canvas?.parentElement) return;
  const hadClass = canvas.classList.contains("card-demo");
  const previousStage = canvas.dataset.stageDemo;
  canvas.classList.add("card-demo");
  canvas.dataset.stageDemo = stageId;
  const unmount = mountCardDemos(canvas.parentElement);
  dispose = () => {
    unmount();
    if (!hadClass) canvas.classList.remove("card-demo");
    if (previousStage === undefined) delete canvas.dataset.stageDemo;
    else canvas.dataset.stageDemo = previousStage;
  };
}

export function stopDemo(): void {
  dispose?.();
  dispose = undefined;
}
