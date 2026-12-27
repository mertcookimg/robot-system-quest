// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Single keydown dispatcher. Each open overlay is a "consumer" with priority:
// the first one to claim the event gets it, and the event never reaches the
// game key handler. The order below is intentional and mirrors how the UI
// stacks visually.

import * as input from "./input";
import { ui } from "./dom";
import * as intro from "./intro";
import * as help from "./help";
import * as lessonModal from "./lesson_modal";
import * as allclear from "./allclear";
import * as clearOverlay from "./clear_overlay";
import * as stageMenu from "./stage_menu";
import * as crash from "./crash";
import { isNavpadActive, onNavpadKeyDown, onNavpadKeyUp } from "../lib/navpad";
import { isStageInteractionBlocked, ownsNativeKey, setupInputGuard } from "../lib/input_guard";
import { releaseStageInputs } from "./input_reset";
import { isCancelledTouchKey } from "../lib/touch_keys";

interface Deps {
  getCurrentStageId: () => string;
  resetCurrentStage: () => void;
}

const PREVENT_KEYS = [
  "w",
  "a",
  "s",
  "d",
  "x",
  "shift",
  " ",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "r",
];

/** Home, the picker and both results use the same horizontal navigation. */
function handleChoice(
  event: KeyboardEvent,
  move: (dir: -1 | 1) => void,
  confirm: () => void,
): boolean {
  switch (event.key) {
    case "ArrowLeft":
    case "ArrowRight":
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
      return true;
    case " ":
    case "Enter":
      event.preventDefault();
      confirm();
      return true;
    default:
      return false;
  }
}

function handleMenuKey(e: KeyboardEvent): void {
  if (handleChoice(e, stageMenu.stepHorizontal, stageMenu.confirm)) return;
  switch (e.key) {
    case "Tab":
      e.preventDefault();
      stageMenu.stepTab(e.shiftKey ? -1 : 1);
      break;
    case "ArrowUp":
    case "ArrowDown":
      e.preventDefault();
      stageMenu.stepVertical(e.key === "ArrowUp" ? -1 : 1);
      break;
    case "Escape":
      e.preventDefault();
      stageMenu.closeMenu();
      break;
  }
}

function handleDialog(e: KeyboardEvent, deps: Deps): boolean {
  if (!ui.mochiPanel.hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      ui.mochiToggle.click();
    }
    return true;
  }
  if (intro.isShown()) {
    if (e.key === "Tab") {
      e.preventDefault();
      intro.stepTab(e.shiftKey ? -1 : 1);
    } else if (
      !ownsNativeKey(e) &&
      !(e.target as Element | null)?.closest?.(
        "[data-language-switcher], [data-theme-switcher], a[href]",
      )
    ) {
      handleChoice(e, intro.stepFocus, intro.confirm);
    }
    return true;
  }
  if (lessonModal.isOpen()) {
    if (!ownsNativeKey(e) && ["Enter", " ", "Escape"].includes(e.key)) {
      e.preventDefault();
      lessonModal.dismiss(deps.getCurrentStageId());
    }
    return true;
  }
  if (help.isOpen()) {
    if (e.key === "Escape") {
      e.preventDefault();
      help.close();
    }
    return true;
  }
  if (stageMenu.isOpen()) {
    handleMenuKey(e);
    return true;
  }

  if (
    allclear.isOpen() &&
    (ownsNativeKey(e) || handleChoice(e, allclear.stepFocus, allclear.confirmFocus))
  )
    return true;
  // Auto-repeat after a builder button disappears must not dismiss a new result.
  if (e.repeat && e.key === "Enter" && document.querySelector(".builder-controls")) {
    e.preventDefault();
    return true;
  }
  if (clearOverlay.isOpen()) {
    if ((e.target as HTMLElement | null)?.closest?.("#clear-community") && ownsNativeKey(e))
      return true;
    if (handleChoice(e, clearOverlay.stepFocus, clearOverlay.confirmFocus)) return true;
  }
  // Results own restart even if the stage is paused. Escape remains global.
  if ((clearOverlay.isOpen() || allclear.isOpen()) && e.key.toLowerCase() === "r") {
    restart(e, deps);
    return true;
  }
  return false;
}

function restart(e: KeyboardEvent, deps: Deps): void {
  e.preventDefault();
  if (e.repeat) return;
  clearOverlay.close("restart");
  allclear.hide();
  crash.clearCrashOverlay();
  deps.resetCurrentStage();
}

export function setupKeyboard(deps: Deps): void {
  setupInputGuard(releaseStageInputs);
  window.addEventListener("keydown", (e) => {
    // Leave OS and browser shortcuts alone, including Alt+Left while browsing stages.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (handleDialog(e, deps)) {
      // Confirming may synchronously close the dialog. Stage listeners on the
      // same window must not receive its handled key after the stage resumes.
      if (e.defaultPrevented) e.stopImmediatePropagation();
      return;
    }

    // A slider owns the arrow keys until the learner returns to driving.
    const target = e.target as HTMLElement | null;
    if (e.key === "Escape" && target?.matches?.('input[type="range"]')) {
      e.preventDefault();
      target.blur();
      return;
    }
    // Native buttons/links keep Enter and Space; text controls keep their keys.
    if (ownsNativeKey(e)) return;

    if (e.key === "Escape") {
      if (!isStageInteractionBlocked() && isNavpadActive() && onNavpadKeyDown(e.key)) {
        e.preventDefault();
        return;
      }
      help.close();
      clearOverlay.close();
      crash.dismissCrashOverlay();
      return;
    }
    if (e.key === "?" || e.key === "/") {
      help.open();
      return;
    }

    if (isStageInteractionBlocked()) return;
    // Once driving resumes, Space must stop the robot, not reopen the picker.
    const k = e.key.toLowerCase();
    if (PREVENT_KEYS.includes(k)) {
      if (e.target === ui.mochiToggle) ui.mochiToggle.blur();
      e.preventDefault();
    }
    // Stages sample held keys each frame, including joint controls and Enter.
    // A repeat must not re-arm a key cleared by an emergency stop or dialog.
    if (e.repeat) {
      if (isNavpadActive() && e.key === "Enter") e.preventDefault();
      return;
    }
    input.updateKeySource(e, k);
    if (isNavpadActive() && onNavpadKeyDown(e.key)) {
      e.preventDefault();
      return;
    }

    // Space = emergency stop: drop all keyboard-held drive keys.
    if (k === " ") {
      input.clearKb();
      return;
    }

    if (k === "r") return restart(e, deps);
    input.setKbKey(k, true);
  });

  window.addEventListener("keyup", (e) => {
    const k = e.key.toLowerCase();
    if (input.updateKeySource(e, k)) return;
    onNavpadKeyUp(e.key, isCancelledTouchKey(e));
    // macOS does not send keyup for letter keys released while Cmd is held,
    // so a drive key pressed before Cmd could stay "held". Drop them all.
    if (e.key === "Meta") {
      input.clearKb();
      return;
    }
    input.setKbKey(k, false);
  });
}
