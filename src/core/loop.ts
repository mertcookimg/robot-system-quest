// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Main requestAnimationFrame loop. Polls input, ticks the current stage,
// renders the topic monitor + ambient layer.

import * as input from "./input";
import * as gamepad from "./gamepad";
import * as topicMonitor from "./topic_monitor";
import * as ambient from "./ambient";
import * as intro from "./intro";
import * as crash from "./crash";
import * as stageManager from "./stage_manager";
import { stageInputState, withStageInputSuppressed } from "../lib/input_guard";
import { releaseStageInputs } from "./input_reset";
import { beginCanvasReadoutFrame, endCanvasReadoutFrame } from "../lib/canvas_readout";
import { ui } from "./dom";
import { isNavpadActive, pollNavpad } from "../lib/navpad";
import { refreshLearningHint } from "../learning/support";
import { refreshLessonGraph } from "../learning/lesson_graph";

const MAX_DT = 0.05;

export function startLoop(): void {
  let last = performance.now();
  function tick(): void {
    const now = performance.now();
    const dt = Math.min(MAX_DT, (now - last) / 1000);
    last = now;

    // Wrap stage ticks in try/catch — a single throwing stage shouldn't
    // freeze the canvas or desync overlays. The rAF is requeued either way.
    try {
      const before = stageInputState();
      const pad = gamepad.poll(dt);

      // Only a pad action can change the active UI during this synchronous poll.
      // A press used to close a dialog is consumed for the whole frame.
      const after = pad ? stageInputState() : before;
      const gated = before !== "playing" || after !== "playing";
      const paused = before === "paused" || after === "paused";
      if (gated) releaseStageInputs();

      // Navpad runs even with no gamepad (keyboard-only). Polled outside
      // gamepad.poll() so it gets called every frame.
      if (!gated && isNavpadActive()) pollNavpad(pad, dt);

      input.syncKeys();

      const stage = stageManager.getCurrent();
      // Terminal inspection keeps timers, autonomous motion and topics live.
      // Its controls still own all player input, including the dismissal frame.
      if (stageManager.isStageReady() && !paused && !crash.consumeHitStop(dt)) {
        withStageInputSuppressed(gated, () => stageManager.updateCurrent(dt));
      }
      // Home covers the entire game. Keep polling its controls, but leave
      // the canvases underneath alone until they become visible again.
      const home = intro.isShown();
      if (!home && !document.hidden) {
        beginCanvasReadoutFrame();
        refreshLearningHint();
        refreshLessonGraph();
        try {
          if (stageManager.isStageReady()) stage.draw();
        } finally {
          endCanvasReadoutFrame();
        }
        topicMonitor.render(ui.topic);
      }
      ambient.tick(dt, home);
    } catch (err) {
      console.error("[tick] error:", err);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
