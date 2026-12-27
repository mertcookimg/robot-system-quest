// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { cancelTouchGestures } from "./touch_gesture";

// These lessons supply task-specific controls instead of the general driving pad.
const NO_TOUCHPAD_STAGES = new Set([
  "pubsub_builder",
  "service_builder",
  "action_builder",
  "behavior_tree",
  "tf_puzzle",
  "image_processing",
  "imitation_learning",
  "reinforcement_learning",
  "vla_lab",
  "world_model",
]);
const BLOCK_EDITOR_DRIVE_STAGES = new Set(["edge_detection", "object_detection"]);

function moveWithFocus(move: () => void): void {
  const focused = document.activeElement as HTMLElement | null;
  cancelTouchGestures();
  move();
  if (
    focused?.isConnected &&
    document.activeElement !== focused &&
    !focused.closest("[inert], [hidden]")
  ) {
    focused.focus({ preventScroll: true });
  }
}

/** The scene may belong to a camera view, while the pad stays in the shell.
 * Leave a marker in each parent so restoring never relies on their DOM order. */
function placeSideBySide(scene: HTMLElement, pad: HTMLElement): () => void {
  const sceneSlot = document.createComment("touch-scene-slot");
  const padSlot = document.createComment("touch-pad-slot");
  const row = document.createElement("div");
  row.className = "touch-play-row";
  moveWithFocus(() => {
    scene.before(sceneSlot, row);
    pad.before(padSlot);
    row.append(scene, pad);
    document.body.classList.add("short-touch-layout");
  });
  return () => {
    moveWithFocus(() => {
      sceneSlot.replaceWith(scene);
      padSlot.replaceWith(pad);
      row.remove();
      document.body.classList.remove("short-touch-layout");
    });
  };
}

/** Mount once. Stages keep the same controls, including their focus and listeners. */
export function mountTouchpadLayout(root: HTMLElement, jointsOnly = false) {
  const scene = document.getElementById("canvas-wrap");
  const anchor = document.getElementById("stage-controls-dock") ?? scene;
  const editor = document.getElementById("block-editor");
  const shortScreen = window.matchMedia("(min-width: 560px) and (max-height: 520px)");
  let restore: (() => void) | undefined;

  function reset() {
    restore?.();
    restore = undefined;
  }

  function syncRow() {
    if (scene && shortScreen.matches && root.style.display !== "none") {
      restore ??= placeSideBySide(scene, root);
    } else {
      reset();
    }
  }

  function syncStage() {
    reset();
    const stage = root.dataset.stage ?? "";
    const editing = editor && editor.style.display !== "none";
    const driving = BLOCK_EDITOR_DRIVE_STAGES.has(stage);
    const hidden =
      (jointsOnly && stage !== "joint_teleop") ||
      NO_TOUCHPAD_STAGES.has(stage) ||
      (editing && !driving);
    root.style.display = hidden ? "none" : "";
    if (!jointsOnly && editing && anchor) {
      // Camera lessons need the driving pad before the editor. Other block
      // lessons place the editor immediately below the scene controls.
      if (driving) anchor.after(root, editor);
      else anchor.after(editor);
    }
    syncRow();
  }

  anchor?.after(root);
  if (editor) {
    new MutationObserver(syncStage).observe(editor, {
      attributes: true,
      attributeFilter: ["style"],
    });
  }
  shortScreen.addEventListener("change", syncRow);
  syncStage();
  return { reset, syncStage };
}
