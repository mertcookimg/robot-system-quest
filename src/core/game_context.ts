// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { GameContext, Stage } from "../types";
import { drawGhost } from "../lib/draw";
import { sfx } from "./audio";
import * as clearOverlay from "./clear_overlay";
import * as crash from "./crash";
import { ui, shake } from "./dom";
import * as ghost from "./ghost";
import { getKeys } from "./input";
import { getBestTime } from "./rankings";
import { setStageTimeout } from "./stage_timers";
import { setStatus, setHud } from "./status";
import { publish } from "./topic_monitor";

interface StageAccess {
  getCurrent(): Stage;
  getStages(): readonly Stage[];
  resetCurrent(): void;
  renderSelector(): void;
}

/** One context is shared by the mounted stages. Read live state for queries,
 * but capture the completed attempt before scheduling its result. */
export function createGameContext(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  stages: StageAccess,
): GameContext {
  const resultContext = () => ({
    current: stages.getCurrent(),
    stages: stages.getStages(),
    onRenderSelector: stages.renderSelector,
  });

  return {
    canvas,
    ctx,
    keys: getKeys(),
    overlay: ui.stageOverlay,
    setStatus,
    setHud,
    showClear: (stars, statsHtml, options) =>
      clearOverlay.show(stars, statsHtml, resultContext(), options),
    awardStars(stars, statsHtml, delayMs = 700, options) {
      const completed = resultContext();
      const score = { ...options };
      setStageTimeout(() => {
        sfx.clear();
        clearOverlay.show(stars, statsHtml, completed, score);
      }, delayMs);
    },
    setTimeout: setStageTimeout,
    shake,
    crash: crash.trigger,
    resetStage: stages.resetCurrent,
    publish,
    sfx,
    ghost: {
      startRecording: ghost.startRecording,
      recordPose: ghost.recordPose,
      getPose: ghost.getPose,
      hasReplay: ghost.hasReplay,
      draw(ctx, t, animTime) {
        const pose = ghost.getPose(t);
        if (pose) drawGhost(ctx, pose, animTime);
      },
    },
    getBestTime: (stageId) => getBestTime(stageId ?? stages.getCurrent().id),
  };
}
