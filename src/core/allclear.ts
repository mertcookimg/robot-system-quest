// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// "All stages cleared" screen. Shows total stars and lets the player loop
// back to stage 1.

import { sfx } from "./audio";
import { ui } from "./dom";
import { spawnConfetti } from "./ambient";
import { loadProgress, totalStars } from "./progress";
import { starsMarkup } from "./stage_labels";
import { t, tx, onLangChange } from "../i18n";
import type { Stage } from "../types";
import { setDialogVisible, restoreDialogFocus } from "./modal_visibility";
import { createResultControls } from "./result_controls";

let refreshSummary: (() => void) | undefined;
let previousFocus: HTMLElement | null = null;
const results = createResultControls({
  dialog: ui.allclearScreen,
  scrollArea: ui.allclearStars,
  actions: [ui.allclearRestart],
  defaultAction: ui.allclearRestart,
  communityId: "allclear-community",
});
export const { stepFocus, confirmFocus } = results;

export function isOpen(): boolean {
  return ui.allclearScreen.classList.contains("show");
}

export function show(stages: readonly Stage[]): void {
  if (!isOpen()) previousFocus = document.activeElement as HTMLElement | null;
  const progress = loadProgress();
  const max = stages.length * 3;
  const total = totalStars(
    stages.map((stage) => stage.id),
    progress,
  );
  const rows = document.createDocumentFragment();
  const titles = stages.map((stage) => {
    const row = document.createElement("div");
    row.className = "stage-result";
    const title = document.createElement("h4");
    const rating = document.createElement("div");
    rating.className = "ss";
    rating.innerHTML = starsMarkup(progress[stage.id]?.stars ?? 0);
    row.append(title, rating);
    rows.append(row);
    return title;
  });
  ui.allclearStars.replaceChildren(rows);
  ui.allclearStars.scrollTop = 0;

  // Keep the same results and scroll position when switching language.
  refreshSummary = () => {
    titles.forEach((title, index) => {
      title.textContent = stages[index].name;
    });
    ui.allclearStats.innerHTML =
      `<b>${total} / ${max}</b> ${tx("スター", "stars")}` +
      (total === max ? "  ・ " + t("ui.toast.perfect") : "");
    results.renderCommunity("allclear");
  };
  refreshSummary();
  ui.allclearScreen.classList.add("show");
  setDialogVisible(ui.allclearScreen, true);
  results.focus();
  sfx.victory();
  spawnConfetti(220);
}

export function hide(): void {
  refreshSummary = undefined;
  ui.allclearScreen.classList.remove("show");
  setDialogVisible(ui.allclearScreen, false);
  results.clear();
  restoreDialogFocus(previousFocus);
  previousFocus = null;
}

export function setupAllClear(onRestart: () => void): void {
  onLangChange(() => refreshSummary?.());
  ui.allclearScreen.setAttribute("role", "dialog");
  ui.allclearScreen.setAttribute("aria-modal", "true");
  ui.allclearScreen.setAttribute("aria-labelledby", "allclear-title");
  setDialogVisible(ui.allclearScreen, isOpen());
  results.setup();
  ui.allclearRestart.addEventListener("click", () => {
    if (!isOpen()) return;
    sfx.click();
    hide();
    onRestart();
  });
}
