// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Owns the lifetime of the selected stage, from loading through disposal.

import { replaceUrl } from "../lib/history";
import type { Stage, GameContext } from "../types";
import { sfx } from "./audio";
import { ui } from "./dom";
import * as topicMonitor from "./topic_monitor";
import * as terminalUi from "./terminal_ui";
import * as ghost from "./ghost";
import * as crash from "./crash";
import { createGameContext } from "./game_context";
import * as clearOverlay from "./clear_overlay";
import * as modes from "./modes";
import * as stageMenu from "./stage_menu";
import * as lessonModal from "./lesson_modal";
import * as intro from "./intro";
import * as help from "./help";
import * as allclear from "./allclear";
import { getStageCode, getStageMode, nextStageId, prepareStage } from "./stage_def";
import { hideStageLoad, refreshStageLoadLabels, showStageLoad } from "./stage_load_view";
import { clearBlockpadHighlights } from "../lib/blockpad";
import { activateNavpad, deactivateNavpad } from "../lib/navpad";
import { clearStageTimeouts } from "./stage_timers";
import { trackStageReset, trackStageStart } from "./analytics";
import { resetTouchpadLayout, setTouchpadStage } from "../lib/touchpad";
import { stageDisplayName } from "./stage_labels";
import { clearCanvasReadout, requestGameView } from "../lib/canvas_readout";
import { releaseStageInputs } from "./input_reset";
import { fixedStep } from "../lib/fixed_step";

let stages: Stage[] = [];
let current: Stage;
let phase: "inactive" | "initializing" | "ready" = "inactive";
let gameContext: GameContext;
// A request identifies one selection, including repeat visits to the same ID.
// Superseding it releases waiters even when its import is still pending.
let activeLoad: { settled: Promise<void>; finish: () => void } | undefined;

function beginLoad() {
  activeLoad?.finish();
  let finish!: () => void;
  const settled = new Promise<void>((resolve) => {
    finish = resolve;
  });
  activeLoad = { settled, finish };
  return activeLoad;
}

export function isStageReady(): boolean {
  return phase === "ready";
}

/** Follow later selections until the latest attempt settles, including errors. */
export async function whenStageReady(): Promise<void> {
  let observed: typeof activeLoad;
  do {
    observed = activeLoad;
    await observed?.settled;
  } while (observed !== activeLoad);
}

/** Run once on success of this selection only. UI actions from an earlier
 * visit must not follow a replacement load, even if it loads the same stage. */
export function onSelectedStageReady(action: (id: string) => void): void {
  const request = activeLoad;
  if (!request) return;
  void request.settled.then(() => {
    if (request === activeLoad && isStageReady()) action(current.id);
  });
}

export function getStages(): readonly Stage[] {
  return stages;
}

export function getCurrent(): Stage {
  return current;
}

// The renderer and input pollers run at display frequency. Physics, sensor
// updates and scored clocks see the same time slices on every display.
const simulation = fixedStep((seconds) => {
  if (isStageReady() && !crash.isCrashing()) current.update(seconds);
});

export function updateCurrent(dt: number): void {
  simulation.update(dt);
}

export function getCurrentId(): string {
  return current.id;
}

export function setStages(list: Stage[]): void {
  activeLoad?.finish();
  activeLoad = undefined;
  stages = list;
  current = stages[0];
  phase = "inactive";
}

export function buildGameContext(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): GameContext {
  gameContext = createGameContext(canvas, ctx, {
    getCurrent,
    getStages,
    resetCurrent,
    renderSelector: modes.renderSelector,
  });
  return gameContext;
}

function leaveStage(): void {
  simulation.reset();
  releaseStageInputs();
  clearCanvasReadout();
  lessonModal.close();
  crash.clearCrashOverlay();
  resetTouchpadLayout();
  // init may have installed listeners before throwing. Imports alone own
  // no stage resources, so only dispose once init has actually been entered.
  const needsDispose = phase !== "inactive";
  phase = "inactive";
  if (needsDispose) {
    try {
      current.dispose();
    } catch (error) {
      console.error(`[stage] failed to dispose ${current.id}:`, error);
    }
  }
  topicMonitor.clearLog();
  ui.stageOverlay.replaceChildren();
  ui.stageOverlay.style.cssText = "";
  clearOverlay.close();
  clearBlockpadHighlights();
  deactivateNavpad();
  clearStageTimeouts();
}

export async function loadStage(id: string, { updateHash = true } = {}): Promise<void> {
  const request = beginLoad();
  try {
    leaveStage();
    current = stages.find((stage) => stage.id === id) ?? stages[0];
    const preparation = prepareStage(current);
    // Cached stages must initialize in the calling turn.
    if (preparation) {
      showStageLoad(gameContext.ctx);
      await preparation;
      if (request !== activeLoad) return;
    }
    finishStageLoad(updateHash);
  } catch (error) {
    if (request !== activeLoad) return;
    console.error("[stage] load failed:", error);
    leaveStage();
    showStageLoad(gameContext.ctx, () => {
      if (request === activeLoad) void loadStage(current.id, { updateHash });
    });
  } finally {
    request.finish();
  }
}

function finishStageLoad(updateHash: boolean): void {
  hideStageLoad();
  ghost.loadGhostFor(current.id);
  ghost.startRecording();
  phase = "initializing";
  current.init(gameContext);
  phase = "ready";
  releaseStageInputs();
  setTouchpadStage(current.id);
  const mode = getStageMode(current.id);
  if (!intro.isShown()) trackStageStart(current.id, mode ?? "lesson");
  if (current.id === "navigation") activateNavpad();
  refreshStageLabels();
  lessonModal.renderBrief(current.id);
  terminalUi.resetForStage();
  if (updateHash) replaceUrl(`#${current.id}`);
  if (mode && !stageMenu.isOpen()) modes.setModeView(mode);
  modes.refreshActiveStage();
  sfx.click();
  openFirstVisitBriefing();
}

export function refreshStageLabels(): void {
  if (!isStageReady()) return refreshStageLoadLabels();
  const mode = getStageMode(current.id);
  const footerMode = document.getElementById("stage-mode-label");
  if (footerMode) footerMode.textContent = mode === "game" ? "Game" : "Lesson";
  ui.lessonLabel.textContent =
    current.lesson && mode === "lesson"
      ? `${getStageCode(current.id)} ${current.lesson}`
      : current.lesson;
  // Only advertise commands that have a truthful result inside this browser
  // simulation. Mutating real-ROS commands stay out until a stage implements
  // an actual in-game effect for them.
  ui.lessonCmd.textContent = terminalUi.recommendedCommand();
  ui.topicLabel.textContent = `stage: ${stageDisplayName(current)}`;
}

export function openFirstVisitBriefing(): void {
  if (!isStageReady()) return;
  const game = getStageMode(current.id) === "game";
  if (game) requestGameView();
  lessonModal.maybeAutoOpen(current.id, game, {
    introOpen: intro.isShown(),
    allclearOpen: allclear.isOpen(),
    helpOpen: help.isOpen(),
  });
}

export function loadNextStage(): void {
  const mode = getStageMode(current.id);
  const next = nextStageId(stages, current.id);
  if (next) {
    void loadStage(next);
  } else if (mode) {
    stageMenu.openMenu(mode);
    ui.stageSelector.querySelector<HTMLButtonElement>(".stage-pill.active")?.focus();
  }
}

export function resetCurrent(): void {
  simulation.reset();
  if (!isStageReady()) {
    void loadStage(current.id);
    return;
  }
  releaseStageInputs();
  clearCanvasReadout();
  trackStageReset(current.id, getStageMode(current.id) ?? "lesson");
  clearOverlay.close("restart");
  clearStageTimeouts();
  crash.clearCrashOverlay();
  topicMonitor.clearLog();
  current.reset();
  releaseStageInputs();
  terminalUi.resetForStage();
}
