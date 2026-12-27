// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Menu metadata is available immediately; playable modules load on selection.
import "./core/stage_catalog";
import { getStages as getRegisteredStages, getStageModes, getStageMode } from "./core/stage_def";

import { shake, ui } from "./core/dom";
import { applyThemeVars } from "./core/theme";
import { setupThemeSwitchers } from "./core/theme_switcher";
import { setupAudio, sfx } from "./core/audio";
import { setupGhostToggle } from "./core/ghost";
import { setupToast } from "./core/toast";
import { setupAmbient } from "./core/ambient";
import { setupCrash } from "./core/crash";
import { renderStageList } from "./core/intro";
import { setupHeader } from "./core/header";
import { DEFAULT_STAGE, openInitialStage, setupHomeNavigation } from "./core/home_navigation";
import { setupIntroRobot } from "./core/intro_robot";
import { setupRobotColorPicker } from "./core/robot_color_picker";
import { setupHelp } from "./core/help";
import { setupLessonModal } from "./core/lesson_modal";
import { setupAllClear, show as showAllClear } from "./core/allclear";
import { setupClearOverlay } from "./core/clear_overlay";
import { setupModes } from "./core/modes";
import { stageDisplayName } from "./core/stage_labels";
import { setupStageMenu } from "./core/stage_menu";
import { setupTerminal } from "./core/terminal_ui";
import { setupKeyboard } from "./core/keyboard";
import { setupGamepad } from "./core/gamepad";
import { setupBlockpad } from "./lib/blockpad";
import { setNavpadCanvas } from "./lib/navpad";
import { setupTouchpad } from "./lib/touchpad";
import { setupCanvasTouch } from "./lib/canvas_touch";
import { setupTouchCalloutGuard } from "./lib/touch_callout";
import { isStageInteractionBlocked } from "./lib/input_guard";
import { requestGameView, setupCanvasReadout } from "./lib/canvas_readout";
import {
  setStages,
  buildGameContext,
  loadStage,
  loadNextStage,
  resetCurrent,
  getCurrentId,
  isStageReady,
  getCurrent,
  getStages,
  refreshStageLabels,
} from "./core/stage_manager";
import { startLoop } from "./core/loop";
import { onLangChange } from "./i18n";
import { setupAnalytics } from "./core/analytics";

setupAnalytics();
setupTouchCalloutGuard();

// Apply theme and language before anything paints.
applyThemeVars();
setupThemeSwitchers();
setupHeader();

setupAudio(ui.audioToggle);
setupGhostToggle(ui.ghostToggle, () => sfx.click());
ui.ghostToggle.addEventListener("mouseenter", () => sfx.hover());

setupToast(ui.toastContainer);
setupAmbient(ui.ambient);
setupCrash({
  overlay: ui.crashOverlay,
  sub: ui.crashSub,
  shake,
  onReset: resetCurrent,
});

setupHomeNavigation();
const refreshIntroRobot = setupIntroRobot();
setupRobotColorPicker(refreshIntroRobot);
setupHelp();
setupLessonModal(getCurrentId, resetCurrent, getCurrent);
setupAllClear(() => loadStage(DEFAULT_STAGE));

// The registry and context must be ready before opening any stage.
const stages = getRegisteredStages();
setStages(stages);
renderStageList(stages, getStageModes());

const ctx2d = ui.canvas.getContext("2d")!;
buildGameContext(ui.canvas, ctx2d);
setupCanvasReadout(ui.canvas);

setupModes({ stages, getCurrentStageId: getCurrentId });
setupStageMenu({ getCurrentStageId: getCurrentId, loadStage });
setupClearOverlay({
  onRestart: resetCurrent,
  onNext: loadNextStage,
  showAllClear: () => showAllClear(getStages()),
});

setupTerminal({
  getConcept: () => (isStageReady() ? getCurrent().ros2 : undefined),
  getStageName: () => (isStageReady() ? stageDisplayName(getCurrent()) : "—"),
});

onLangChange(refreshStageLabels);

const controls = { getCurrentStageId: getCurrentId, resetCurrentStage: resetCurrent };
setupKeyboard(controls);
setupGamepad(controls);
setupBlockpad();
setNavpadCanvas(ui.canvas);
setupCanvasTouch(ui.canvas);
setupTouchpad();

// Rotation and switching between tablet and phone layouts can hide the
// pad. Recheck only at layout changes, never during ordinary scrolling.
if (document.getElementById("touchpad")) {
  const revealControls = () => {
    if (isStageReady() && getStageMode(getCurrentId()) === "game" && !isStageInteractionBlocked()) {
      requestGameView();
    }
  };
  window.matchMedia("(orientation: landscape)").addEventListener("change", revealControls);
  window.matchMedia("(max-width: 480px)").addEventListener("change", revealControls);
}

openInitialStage();
startLoop();
