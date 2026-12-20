// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Robot System Quest — entry point.
//
// Responsibilities here are intentionally narrow: collect every stage via
// generated menu metadata and lazy stage imports,
// initialize the core modules in the right order, wire the cross-module
// callbacks, and start the loop. All real logic lives in src/core.

// Menu metadata is available immediately; playable modules load on selection.
import "./core/stage_catalog";
import { getStages as getRegisteredStages, getStageModes } from "./core/stage_def";

import { ui } from "./core/dom";
import { applyThemeVars } from "./core/theme";
import { setupThemeSwitchers } from "./core/theme_switcher";
import { setupAudio } from "./core/audio";
import { setupGhostToggle } from "./core/ghost";
import { setupToast } from "./core/toast";
import { setupAmbient } from "./core/ambient";
import { setupCrash } from "./core/crash";
import {
  setupIntro,
  show as showIntro,
  start as startIntro,
  renderStageList,
  isShown as isIntroShown,
} from "./core/intro";
import { setupIntroRobot } from "./core/intro_robot";
import { setupRobotColorPicker } from "./core/robot_color_picker";
import { setupHelp, isOpen as isHelpOpen } from "./core/help";
import { setupLessonModal } from "./core/lesson_modal";
import { setupAllClear, show as showAllClear, isOpen as isAllClearOpen } from "./core/allclear";
import { setupClearOverlay } from "./core/clear_overlay";
import {
  setupModes,
  isLessonStage,
  setMode,
  setModeView,
  isGameStage,
  hasClearedStageIn,
  resumeStageId,
  type Mode,
} from "./core/modes";
import { stageDisplayName } from "./core/stage_labels";
import * as lessonModal from "./core/lesson_modal";
import { setupStageMenu, openMenu } from "./core/stage_menu";
import { setupTerminal } from "./core/terminal_ui";
import { setupKeyboard } from "./core/keyboard";
import { setupGamepad } from "./core/gamepad";
import { setupBlockpad } from "./lib/blockpad";
import { setNavpadCanvas } from "./lib/navpad";
import { setupTouchpad } from "./lib/touchpad";
import { setupCanvasTouch } from "./lib/canvas_touch";
import { setupTouchCalloutGuard } from "./lib/touch_callout";
import { setupCanvasReadout } from "./lib/canvas_readout";
import { shake } from "./core/dom";
import {
  setStages,
  buildGameContext,
  loadStage,
  loadNextStage,
  resetCurrent,
  getCurrentId,
  getCurrent,
  getStages,
  isStageReady,
  whenStageReady,
} from "./core/stage_manager";
import { startLoop } from "./core/loop";
import { sfx } from "./core/audio";
import { getLang, onLangChange } from "./i18n";
import { setupLanguageSwitchers } from "./i18n/language_switcher";
import type { Stage } from "./types";
import { setupAnalytics, trackStageExit, trackStageStart } from "./core/analytics";

setupAnalytics();
setupTouchCalloutGuard();

// 0. Apply the background theme tokens to :root before anything paints.
applyThemeVars();
setupThemeSwitchers();

// 1. Set up language choices and refresh language-dependent links.
function refreshLangLabel(): void {
  const lang = getLang();
  const headerLabel = (element: HTMLElement, ja: string, en: string): void => {
    (element.querySelector<HTMLElement>("[data-header-label]") ?? element).textContent =
      lang === "ja" ? ja : en;
  };
  headerLabel(ui.homeToggle, "ホーム", "Home");
  headerLabel(ui.helpToggle, "操作ヘルプ", "Help");
  const learningGuide = document.querySelector<HTMLElement>(".header-nav .robotics-guide-link");
  if (learningGuide) headerLabel(learningGuide, "学習ガイド", "Learning guide");
  for (const [selector, ja, en] of [
    [".header-nav", "画面移動", "Navigation"],
    [".header-preferences", "表示と言語", "Appearance and language"],
    [".header-tools", "プレイ設定", "Play settings"],
  ])
    document.querySelector(selector)?.setAttribute("aria-label", lang === "ja" ? ja : en);
  ui.homeToggle.title = lang === "ja" ? "ホーム / 概要へ戻る" : "Back to Home overview";
  const authorLink = document.getElementById("intro-author-link") as HTMLAnchorElement | null;
  const authorUrl =
    lang === "ja" ? "https://mertcookimg.github.io/" : "https://mertcookimg.github.io/en/";
  for (const id of ["brand-author", "footer-author"]) {
    const a = document.getElementById(id) as HTMLAnchorElement | null;
    if (a) a.href = authorUrl;
  }
  if (authorLink) authorLink.href = authorUrl;
}
refreshLangLabel();
setupLanguageSwitchers(() => sfx.click());
onLangChange(refreshLangLabel);

// 2. Audio + ghost (state-bearing, persisted).
setupAudio(ui.audioToggle);
setupGhostToggle(ui.ghostToggle, () => sfx.click());
ui.ghostToggle.addEventListener("mouseenter", () => sfx.hover());

// 3. Toast + ambient background canvas + crash overlay.
setupToast(ui.toastContainer);
setupAmbient(ui.ambient);
setupCrash({
  overlay: ui.crashOverlay,
  sub: ui.crashSub,
  shake,
  onReset: resetCurrent,
});

// 4. Modal screens.

/** Show the first-visit lesson popup for the current stage if not yet seen. */
function openFirstVisitBriefing(): void {
  if (!isStageReady()) return;
  const id = getCurrentId();
  lessonModal.maybeAutoOpen(id, isGameStage(id), {
    introOpen: isIntroShown(),
    allclearOpen: isAllClearOpen(),
    helpOpen: isHelpOpen(),
  });
}

// Home → GAME / LESSON: a newcomer to the mode starts its first stage at once.
// A returning player (at least one stage of the mode cleared) gets the stage
// menu instead, focused on where to continue.
let homeMenuMode: Mode | null = null;

setupIntro({
  onSelectMode: (mode) => {
    if (!hasClearedStageIn(mode)) {
      homeMenuMode = null;
      setMode(mode);
      return;
    }
    homeMenuMode = mode;
    setModeView(mode);
    const target = resumeStageId(mode, getCurrentId());
    if (target !== getCurrentId()) loadStage(target);
  },
  // After the intro fades out, kick the first-visit lesson popup for the
  // current stage (if not yet seen). Without this, the popup is suppressed
  // because intro was on screen when the stage initially loaded.
  onDismiss: () => {
    const wasReady = isStageReady();
    const menuMode = homeMenuMode;
    homeMenuMode = null;
    void whenStageReady().then(() => {
      if (!isStageReady() || isIntroShown()) return;
      const id = getCurrentId();
      if (wasReady) trackStageStart(id, isGameStage(id) ? "game" : "lesson");
      if (!menuMode) {
        if (wasReady) openFirstVisitBriefing();
        return;
      }
      // Do not return focus to the hidden Home card when the menu closes.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      openMenu(menuMode, { onClose: openFirstVisitBriefing });
    });
  },
});
setupRobotColorPicker();
setupIntroRobot();
setupHelp();
setupLessonModal(getCurrentId, resetCurrent, getCurrent);
setupAllClear(() => loadStage("delivery"));

// 5. Stage list — generated metadata with lazily loaded implementations.
const stages: Stage[] = getRegisteredStages();
setStages(stages);
renderStageList(stages, getStageModes());

// 6. Build GameContext (must happen before loadStage).
const ctx2d = ui.canvas.getContext("2d")!;
buildGameContext(ui.canvas, ctx2d);
setupCanvasReadout(ui.canvas);

// 7. Modes / stage selector / stage menu.
setupModes({
  stages,
  getCurrentStageId: getCurrentId,
  loadStage,
});
setupStageMenu({
  getCurrentStageId: getCurrentId,
  loadStage,
});

// 8. Clear overlay buttons.
setupClearOverlay({
  onRestart: resetCurrent,
  onNext: loadNextStage,
  showAllClear: () => showAllClear(getStages()),
});

// 9. Terminal.
setupTerminal({
  getConcept: () => {
    const id = getCurrentId();
    return getStages().find((s) => s.id === id)?.ros2;
  },
  getStageName: () => {
    const stage = getStages().find((s) => s.id === getCurrentId());
    return stage ? stageDisplayName(stage) : "—";
  },
});

// 10. Input dispatchers.
setupKeyboard({
  getCurrentStageId: getCurrentId,
  resetCurrentStage: resetCurrent,
  startGame: startIntro,
  restartFromAllClear: () => loadStage("delivery"),
});
setupGamepad({
  startGame: startIntro,
  resetCurrentStage: resetCurrent,
});
ui.homeToggle.addEventListener("click", () => {
  trackStageExit();
  showIntro();
  sfx.click();
});

// 11. Boot the libs that are not core/.
setupBlockpad();
setNavpadCanvas(ui.canvas);
setupCanvasTouch(ui.canvas);
setupTouchpad();

// 12. Initial stage from URL hash, falling back to delivery.
const explicitHash = location.hash.replace("#", "");
const initial = explicitHash || "delivery";
const directStageOpen = new URLSearchParams(location.search).get("direct") === "stage";

// Keep the tab and stage selector aligned with a stage opened from a URL,
// including direct links from the learning guide.
if (explicitHash) setModeView(isLessonStage(initial) ? "lesson" : "game");

// Normal visits still open Home. Guide links carry `?direct=stage`, which
// intentionally skips Home and opens the selected Game/Lesson immediately.
if (!directStageOpen) showIntro();
const initialLoad = loadStage(initial);

// Consume the one-shot direct-open flag. A later reload of the same stage
// returns to the normal Home-first behavior.
if (directStageOpen) {
  const url = new URL(location.href);
  url.searchParams.delete("direct");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
}

// `loadStage` calls `history.replaceState(...#${id})` which would append
// `#delivery` to the URL even when the user just opened "/". If the visitor
// did NOT specify a stage in the URL, restore "/" so the intro screen looks
// like a clean landing page (no surprise hash change).
if (!explicitHash) {
  void initialLoad.then(() => {
    if (getCurrentId() === initial) {
      history.replaceState(null, "", location.pathname + location.search);
    }
  });
}

// 13. Off we go.
startLoop();
console.log("[Robot System Quest] booted");
