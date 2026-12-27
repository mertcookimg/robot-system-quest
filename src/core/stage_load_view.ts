// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import { closeLearningSupport } from "../learning/support";
import { ui } from "./dom";
import { setHud, setStatus } from "./status";
import { resetForStage } from "./terminal_ui";

/** Loading and Retry occupy the same space. Keep the focused button alive
 * when the language changes and remove the previous stage's instructions. */
export function showStageLoad(ctx: CanvasRenderingContext2D, retry?: () => void): void {
  document.body.classList.add("stage-loading");
  ui.canvasWrap.setAttribute("aria-busy", String(!retry));
  ctx.clearRect(0, 0, ui.canvas.width, ui.canvas.height);
  setHud([]);
  closeLearningSupport();
  ui.lessonBrief.hidden = true;
  document.getElementById("help-star-goals")?.replaceChildren();
  ui.lessonLabel.textContent = "";
  ui.lessonCmd.textContent = "";
  ui.topicLabel.textContent = "";
  const modeLabel = document.getElementById("stage-mode-label");
  if (modeLabel) modeLabel.textContent = "--";
  resetForStage();

  const message = document.createElement("p");
  message.className = "stage-loading-message";
  message.append(document.createElement("span"));
  if (retry) {
    const button = document.createElement("button");
    button.type = "button";
    button.addEventListener("click", retry, { once: true });
    message.append(document.createElement("br"), button);
  }
  ui.stageOverlay.replaceChildren(message);
  refreshStageLoadLabels();
}

export function refreshStageLoadLabels(): void {
  const message = ui.stageOverlay.querySelector(".stage-loading-message");
  const label = message?.querySelector("span");
  if (!message || !label) return;
  const retry = message.querySelector("button");
  if (!retry) {
    label.textContent = tx("ステージを読み込んでいます…", "Loading stage…");
    setStatus(label.textContent);
    return;
  }
  label.textContent = tx(
    "ステージを読み込めませんでした。再試行するか、別のステージを選んでください。",
    "Could not load this stage. Retry or choose another stage.",
  );
  retry.textContent = tx("再試行", "Retry");
  setStatus(tx("読み込みに失敗しました", "Stage loading failed"), "var(--warn)");
}

export function hideStageLoad(): void {
  document.body.classList.remove("stage-loading");
  ui.canvasWrap.setAttribute("aria-busy", "false");
  ui.stageOverlay.replaceChildren();
}
