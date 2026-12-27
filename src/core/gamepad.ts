// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Poll once per frame. A screen that handles input owns the entire frame,
// even when a button closes it and exposes another consumer underneath.

import { nextDialogControl } from "./modal_visibility";
import { primaryGamepad } from "../lib/stage_gamepads";
import { padDirections, sampleButtons } from "../lib/pad_controls";
import * as input from "./input";
import * as intro from "./intro";
import * as help from "./help";
import * as lessonModal from "./lesson_modal";
import * as allclear from "./allclear";
import * as clearOverlay from "./clear_overlay";
import * as stageMenu from "./stage_menu";
import * as crash from "./crash";
import { ui } from "./dom";
import { setStatusForGamepad } from "./status";
import { tx } from "../i18n";
import { isBlockpadCapturingGamepad, pollBlockpad, consumeBlockpadButtons } from "../lib/blockpad";
import { isNavpadActive } from "../lib/navpad";
import {
  activateOverlayPad,
  deactivateOverlayPad,
  isOverlayListOpen,
  isOverlayPadActive,
  isOverlayPadAvailable,
  pollOverlayPad,
  consumeOverlayPadButtons,
} from "../lib/overlaypad";
import * as terminalUi from "./terminal_ui";
import { sfx } from "./audio";
import { getCurrentId } from "./stage_manager";
import { isActive as isDirectPlayerInputActive } from "../lib/two_player";
import { isPageInactive, isTerminalFocused, isLessonBriefFocused } from "../lib/input_guard";
import { learningSupportControls, returnToLesson } from "../learning/support";

const STICK_DEAD = 0.35;
let primary: Gamepad | undefined;
let previousButtons: boolean[] = [];
type DirectionOwner = "intro" | "dialog" | "allclear" | "clear" | "palette" | "menu";
type Move = (direction: -1 | 1) => void;
let previousDirection:
  { owner: DirectionOwner; held: ReturnType<typeof padDirections> } | undefined;

interface Deps {
  resetCurrentStage: () => void;
}
let deps: Deps | null = null;

function clearHistory(): void {
  primary = undefined;
  input.clearPad();
  previousButtons = [];
  previousDirection = undefined;
  consumeBlockpadButtons(null);
  consumeOverlayPadButtons(null);
}

export function setupGamepad(d: Deps): void {
  deps = d;
  window.addEventListener("gamepadconnected", (e) => {
    setStatusForGamepad(`${tx("🎮 ゲームパッド接続", "🎮 Gamepad connected")}: ${e.gamepad.id}`);
  });
  window.addEventListener("gamepaddisconnected", (e) => {
    // Unplugging P2 must not turn P1's held buttons into fresh presses.
    if (!e.gamepad || e.gamepad.index === primary?.index) clearHistory();
  });
}

function readFrame(pad: Gamepad, dt: number) {
  const { edge, held } = sampleButtons(pad, previousButtons);
  previousButtons = held;
  const last = previousDirection;
  previousDirection = undefined;

  // Stick and D-pad share one press per direction, scoped to the active UI.
  function step(owner: DirectionOwner, horizontal: Move | null, vertical?: Move): void {
    const held = padDirections(pad);
    const previous = last?.owner === owner ? last.held : undefined;
    previousDirection = { owner, held };
    if (held.left && !previous?.left) horizontal?.(-1);
    if (held.right && !previous?.right) horizontal?.(1);
    if (held.up && !previous?.up) vertical?.(-1);
    if (held.down && !previous?.down) vertical?.(1);
  }

  return { pad, dt, edge, step, a: edge(0), b: edge(1), start: edge(9) };
}
type PadFrame = ReturnType<typeof readFrame>;

/** Held directions scroll long dialog content at a refresh-rate independent speed. */
function scrollDialog(pad: Gamepad, target: HTMLElement | null, dt: number): void {
  if (!target) return;
  const digital =
    Number(pad.buttons[13]?.pressed ?? false) - Number(pad.buttons[12]?.pressed ?? false);
  const axis = pad.axes[1] ?? 0;
  const direction = digital || (Math.abs(axis) > STICK_DEAD ? Math.max(-1, Math.min(1, axis)) : 0);
  if (!direction) return;
  const seconds = Number.isFinite(dt) ? Math.max(0, Math.min(0.05, dt)) : 0;
  target.scrollTop = Math.max(
    0,
    Math.min(
      target.scrollHeight - target.clientHeight,
      target.scrollTop + direction * 420 * seconds,
    ),
  );
}

function pollDialogActions({ step, a }: PadFrame, controls: HTMLElement[]): void {
  step("dialog", (direction) => nextDialogControl(controls, direction)?.focus());
  if (!a) return;
  // A dialog may be opened just before its initial animation-frame focus.
  const focused = document.activeElement as HTMLElement;
  (controls.includes(focused) ? focused : controls.at(-1))?.click();
}

/** The controls with priority over the stage menu and terminal shortcuts. */
function pollDialogs(frame: PadFrame): boolean {
  const { pad, dt, edge, step, a, b, start } = frame;
  if (isPageInactive()) return true;
  if (!ui.mochiPanel.hidden) {
    if (b) ui.mochiToggle.click();
  } else if (intro.isShown()) {
    step("intro", intro.stepFocus);
    if (a || start) intro.confirm();
  } else if (lessonModal.isOpen()) {
    scrollDialog(pad, ui.lessonModal.querySelector(".lesson-card"), dt);
    if (b || start) lessonModal.dismiss(getCurrentId());
    else pollDialogActions(frame, lessonModal.lessonControls());
  } else if (help.isOpen()) {
    scrollDialog(pad, ui.helpModal.querySelector(".help-card"), dt);
    if (b || edge(11)) help.close();
    else pollDialogActions(frame, help.helpControls());
  } else if (allclear.isOpen()) {
    scrollDialog(pad, ui.allclearStars, dt);
    step("allclear", allclear.stepFocus);
    if (a || start) allclear.confirmFocus();
  } else if (clearOverlay.isOpen()) {
    scrollDialog(pad, ui.clearStats, dt);
    if (b) clearOverlay.close();
    else {
      step("clear", clearOverlay.stepFocus);
      if (a || start) clearOverlay.confirmFocus();
    }
  } else if (crash.isCrashing()) {
    if (b || start) crash.dismissCrashOverlay();
  } else {
    return false;
  }
  return true;
}

function pollLearningSupport({ pad, dt, edge, a, b }: PadFrame): void {
  const up = edge(12);
  const down = edge(13);
  if (up || down) {
    const controls = learningSupportControls();
    const index = controls.indexOf(document.activeElement as HTMLElement);
    const target = controls[Math.max(0, Math.min(controls.length - 1, index + (up ? -1 : 1)))];
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }
  const stick = pad.axes[1] ?? 0;
  if (Math.abs(stick) > STICK_DEAD) window.scrollBy(0, stick * 420 * dt);
  if (b) returnToLesson();
  else if (a) (document.activeElement as HTMLElement)?.click();
}

function pollMenuAndTools(frame: PadFrame): boolean {
  const { edge, step, a, b } = frame;
  if (edge(8)) {
    // Select
    if (stageMenu.isOpen()) {
      stageMenu.closeMenu();
      return true;
    }
    stageMenu.openMenu();
  }
  if (stageMenu.isOpen()) {
    step("menu", stageMenu.stepHorizontal, stageMenu.stepVertical);
    if (a) stageMenu.confirm();
    if (b) stageMenu.closeMenu();
    return true;
  }

  if (edge(10)) {
    // L3
    sfx.click();
    terminalUi.togglePadPalette();
    if (!terminalUi.isPadPaletteOpen()) return true;
  }
  if (terminalUi.isPadPaletteOpen()) {
    step("palette", null, (direction) => {
      sfx.hover();
      terminalUi.paletteMove(direction);
    });
    if (a) {
      sfx.click();
      terminalUi.paletteExec();
    }
    if (b) {
      sfx.click();
      terminalUi.resumeStageControls();
    }
    return true;
  }

  if (edge(11)) {
    // R3
    sfx.click();
    help.open();
    return true;
  }
  if (isTerminalFocused()) {
    if (b) terminalUi.resumeStageControls();
    return true;
  }
  if (isLessonBriefFocused()) {
    pollLearningSupport(frame);
    return true;
  }
  return false;
}

function pollStage(frame: PadFrame, { resetCurrentStage }: Deps): void {
  const { pad, a, b, start } = frame;
  if (isBlockpadCapturingGamepad()) {
    pollBlockpad(pad, () => sfx.click());
    return;
  }

  if (isOverlayPadActive()) {
    if (pollOverlayPad(pad, () => sfx.click())) {
      deactivateOverlayPad();
      setStatusForGamepad(tx("🎮 ゲーム操作へ戻りました", "🎮 Back to stage controls"));
    }
    // A select-list owns Start while the player is picking a value.
    if (start && !isOverlayListOpen()) resetCurrentStage();
    return;
  }
  if (isOverlayPadAvailable() && a && !isDirectPlayerInputActive()) {
    activateOverlayPad();
    sfx.click();
    setStatusForGamepad(
      tx(
        "🎮 SETTINGS — 十字キーで選択 / Aで決定 / Bで戻る",
        "🎮 SETTINGS — D-pad to select / A confirm / B back",
      ),
    );
    return;
  }

  // Navigation's virtual cursor runs in the loop, including on keyboard-only frames.
  if (isNavpadActive()) {
    if (start) resetCurrentStage();
    return;
  }
  // L18 maps left-stick Y to shoulder rotation without remapping the D-pad.
  const axes = getCurrentId() === "joint_teleop" ? [pad.axes[1] ?? 0, 0] : pad.axes;
  const { up, down, left, right } = padDirections(pad, STICK_DEAD, axes);
  const boost = [4, 5, 6, 7].some((index) => pad.buttons[index]?.pressed);
  input.setPadKey("w", up);
  input.setPadKey("s", down);
  input.setPadKey("a", left);
  input.setPadKey("d", right);
  input.setPadKey("arrowup", up);
  input.setPadKey("arrowdown", down);
  input.setPadKey("arrowleft", left);
  input.setPadKey("arrowright", right);
  input.setPadKey("shift", boost);
  input.setPadKey("x", boost);
  if (a) input.clearAll(); // emergency stop
  if (b) {
    help.close();
    clearOverlay.close();
    crash.dismissCrashOverlay();
  }
  if (start) resetCurrentStage();
}

export function poll(dt = 1 / 60): Gamepad | null {
  const pad = primaryGamepad();
  if (primary && (!pad || primary.index !== pad.index || primary.id !== pad.id)) clearHistory();
  if (!pad) return null;
  primary = pad;
  if (!deps) return pad;
  const frame = readFrame(pad, dt);
  input.clearPad();
  if (
    pollDialogs(frame) ||
    pollMenuAndTools(frame) ||
    document.body.classList.contains("stage-loading")
  ) {
    // Dismissal can rebuild a panel. Consume the press on the new controls too.
    consumeBlockpadButtons(pad);
    consumeOverlayPadButtons(pad);
  } else {
    pollStage(frame, deps);
  }
  return pad;
}
