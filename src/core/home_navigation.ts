// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { replaceUrl } from "../lib/history";
import { trackStageExit, trackStageStart } from "./analytics";
import { sfx } from "./audio";
import { ui } from "./dom";
import * as intro from "./intro";
import { setModeView } from "./modes";
import { loadProgress, chooseModeStart } from "./progress";
import { getStageMode, modeIds, type Mode } from "./stage_def";
import {
  getCurrentId,
  isStageReady,
  loadStage,
  openFirstVisitBriefing,
  onSelectedStageReady,
} from "./stage_manager";
import { isOpen as isMenuOpen, openMenu } from "./stage_menu";

export const DEFAULT_STAGE = "delivery";

export function setupHomeNavigation(): void {
  let menuMode: Mode | undefined;

  intro.setupIntro({
    onSelectMode(mode) {
      const progress = loadProgress();
      const start = chooseModeStart(modeIds(mode), getCurrentId(), progress);
      menuMode = start?.showMenu ? mode : undefined;
      if (!start) return;
      setModeView(mode, progress);
      if (start.stageId !== getCurrentId()) void loadStage(start.stageId);
    },
    onDismiss() {
      const wasReady = isStageReady();
      const mode = menuMode;
      menuMode = undefined;
      onSelectedStageReady((id) => {
        if (intro.isShown()) return;

        // A load that finished behind Home skipped analytics and the briefing.
        // A pending load handles both when it finishes.
        if (wasReady) trackStageStart(id, getStageMode(id) ?? "lesson");
        if (isMenuOpen()) return;
        if (mode) {
          // Never return focus to a hidden Home card when closing the menu.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          openMenu(mode, { onClose: openFirstVisitBriefing });
        } else if (wasReady) {
          openFirstVisitBriefing();
        }
      });
    },
  });

  ui.homeToggle.addEventListener("click", () => {
    trackStageExit();
    intro.show();
    sfx.click();
  });
}

export function openInitialStage(): void {
  const url = new URL(location.href);
  const stageId = url.hash.slice(1);
  if (stageId) setModeView(getStageMode(stageId) ?? "game");

  // A Guide link skips Home once. Preserve unrelated query parameters.
  if (url.searchParams.get("direct") === "stage") {
    url.searchParams.delete("direct");
    replaceUrl(url.pathname + url.search + url.hash);
  } else {
    intro.show();
  }

  // A plain visit keeps its original URL, even if a later selection finishes first.
  void loadStage(stageId || DEFAULT_STAGE, { updateHash: !!stageId });
}
