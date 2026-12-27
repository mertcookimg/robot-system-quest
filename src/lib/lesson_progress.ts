// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { updateText } from "./update_text";

/** Keep experiment progress above the activity, beside the three-star goal. */
export function setLessonProgress(steps: string[], next: string): void {
  const target = document.getElementById("lesson-star-target");
  if (!target) return;
  let progress = target.querySelector<HTMLElement>(".lesson-progress");
  if (!steps.length && !next) {
    progress?.remove();
    return;
  }
  if (!progress) {
    progress = document.createElement("div");
    progress.className = "lesson-progress";
    progress.setAttribute("role", "status");
    target.insertBefore(progress, target.querySelector("details"));
  }
  if (progress.childElementCount !== steps.length + 1) {
    progress.replaceChildren(
      ...steps.map(() => document.createElement("span")),
      document.createElement("p"),
    );
  }
  steps.forEach((step, i) => updateText(progress!.children[i] as HTMLElement, step));
  updateText(progress.lastElementChild as HTMLElement, next);
}
