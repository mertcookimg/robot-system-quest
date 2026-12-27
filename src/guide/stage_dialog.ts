// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { replaceUrl } from "../lib/history";
import { trackGuideOpen, trackGuidePlayClick } from "../core/analytics";
import { startDemo, stopDemo } from "../core/lesson_demo";
import { byId } from "./dom";
import { stageArticle } from "./stage_article";
import { getStage, type GuideStage } from "./stages";

function setStageQuery(stageId?: string): void {
  const url = new URL(location.href);
  if (stageId) url.searchParams.set("stage", stageId);
  else url.searchParams.delete("stage");
  replaceUrl(url.pathname + url.search + url.hash);
}

export function setupStageDialog(dialog: HTMLDialogElement): void {
  const dialogContent = byId("dialog-content");
  let demoStartFrame: number | undefined;

  function stopStageDemo(): void {
    if (demoStartFrame !== undefined) cancelAnimationFrame(demoStartFrame);
    demoStartFrame = undefined;
    stopDemo();
  }

  function openStage(stage: GuideStage, syncUrl = true): void {
    stopStageDemo();
    const { mode } = stage;
    dialog.className = `stage-dialog stage-dialog--${mode}`;
    dialogContent.innerHTML = stageArticle(stage);
    dialog.showModal();
    dialog.scrollTop = 0;
    dialogContent.scrollTop = 0;
    byId("dialog-stage-title").focus({ preventScroll: true });
    trackGuideOpen(stage.id, mode);
    if (syncUrl) setStageQuery(stage.id);
    if (mode === "game") {
      demoStartFrame = requestAnimationFrame(() => {
        demoStartFrame = undefined;
        if (dialog.open) startDemo(stage.id);
      });
    }
  }

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const playLink = event.target.closest<HTMLAnchorElement>("[data-guide-play-stage]");
    if (playLink?.dataset.guidePlayStage) {
      const mode = playLink.dataset.stageMode === "lesson" ? "lesson" : "game";
      trackGuidePlayClick(playLink.dataset.guidePlayStage, mode);
    }

    const button = event.target.closest<HTMLButtonElement>("[data-stage-id]");
    if (!button || event.defaultPrevented) return;
    const stage = getStage(button.dataset.stageId ?? "");
    if (!stage) return;
    // Pointer clicks don't always focus buttons. Give showModal() the
    // correct focus to restore when the native dialog closes.
    button.focus({ preventScroll: true });
    openStage(stage);
  });

  byId("dialog-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    // A queued close event from an earlier dialog must not close a newly opened guide.
    if (dialog.open) return;
    stopStageDemo();
    setStageQuery();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  const initialStage = getStage(new URLSearchParams(location.search).get("stage") ?? "");
  if (initialStage) openStage(initialStage, false);
}
