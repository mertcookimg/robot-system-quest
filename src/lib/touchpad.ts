// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getLang, onLangChange } from "../i18n";
import { bindTouchGesture, cancelTouchGestures } from "./touch_gesture";
import { dispatchTouchKey } from "./touch_keys";
import { mountTouchpadLayout } from "./touchpad_layout";

// Virtual controls for keyboard-less devices. Inputs are translated into the
// same KeyboardEvents used by the physical keyboard path, so every stage keeps
// one input pipeline.

type MoveKey = "w" | "a" | "s" | "d";
type TouchLayout = "dpad" | "joystick";

const STORE_KEY = "robot_quest_touch_layout_v1";
const NAV_MOVE_KEYS: Record<string, string> = {
  w: "ArrowUp",
  a: "ArrowLeft",
  s: "ArrowDown",
  d: "ArrowRight",
};

let touchpad: ReturnType<typeof createTouchpad> | undefined;

/** Restore each stage's layout before it disposes its own camera/workbench UI. */
export function resetTouchpadLayout(): void {
  touchpad?.reset();
}

export function setTouchpadStage(stageId: string): void {
  // Release against the previous stage's mapping before switching keys.
  cancelTouchGestures();
  touchpad?.setStage(stageId);
}

function hasElbowControl(stage?: string) {
  return stage === "ik_reach" || stage === "pick_place" || stage === "robo_kitchen";
}

function sendKey(key: string, down: boolean, cancelled = false): void {
  // Navigation moves a goal cursor through the arrow-key route. All other
  // stages keep their driving/joint keys, for both D-PAD and joystick layouts.
  const stage = touchpad?.root.dataset.stage;
  if (stage === "navigation") key = NAV_MOVE_KEYS[key] ?? key;
  if (key === "Shift" && hasElbowControl(stage)) key = "e";
  if (
    key === " " &&
    (stage === "robo_kitchen" || stage === "pick_place" || stage === "swarm_rescue")
  )
    key = "Enter";
  dispatchTouchKey(key, down, cancelled);
}

function holdButton(label: string, key: string, className: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `touch-button ${className}`;
  button.textContent = label;

  bindTouchGesture(button, {
    start() {
      button.classList.add("pressed");
      sendKey(key, true);
    },
    end(_event, cancelled) {
      button.classList.remove("pressed");
      sendKey(key, false, cancelled);
    },
  });
  return button;
}

function createDpad(): HTMLElement {
  const dpad = document.createElement("div");
  dpad.className = "touch-dpad";
  dpad.setAttribute("aria-label", "Directional pad");
  dpad.append(
    holdButton("▲", "w", "touch-up"),
    holdButton("◀", "a", "touch-left"),
    holdButton("▶", "d", "touch-right"),
    holdButton("▼", "s", "touch-down"),
  );
  return dpad;
}

function createJointPad() {
  const element = document.createElement("div");
  element.className = "touch-joint-zone";

  function makeJointGroup(className: string, upKey: string, downKey: string) {
    const group = document.createElement("div");
    group.className = `touch-joint-group ${className}`;
    const label = document.createElement("strong");
    label.className = "touch-joint-label";
    const up = holdButton("＋", upKey, "touch-joint-button");
    const down = holdButton("−", downKey, "touch-joint-button");
    group.append(label, up, down);
    return { element: group, label, up, down };
  }

  const shoulder = makeJointGroup("touch-joint-shoulder", "w", "s");
  const elbow = makeJointGroup("touch-joint-elbow", "i", "k");
  const utility = document.createElement("div");
  utility.className = "touch-joint-utility";
  const precision = holdButton("SLOW", "Shift", "touch-joint-precision");
  const reset = holdButton("RESET", "r", "touch-joint-reset");
  utility.append(precision, reset);
  element.append(shoulder.element, elbow.element, utility);

  function refreshLanguage(ja: boolean) {
    shoulder.label.textContent = ja ? "肩 q1" : "SHOULDER q1";
    elbow.label.textContent = ja ? "肘 q2" : "ELBOW q2";
    precision.textContent = ja ? "ゆっくり" : "SLOW";
    reset.textContent = ja ? "リセット" : "RESET";
    shoulder.up.setAttribute("aria-label", ja ? "肩を正方向へ動かす" : "Increase shoulder");
    shoulder.down.setAttribute("aria-label", ja ? "肩を負方向へ動かす" : "Decrease shoulder");
    elbow.up.setAttribute("aria-label", ja ? "肘を正方向へ動かす" : "Increase elbow");
    elbow.down.setAttribute("aria-label", ja ? "肘を負方向へ動かす" : "Decrease elbow");
    precision.setAttribute(
      "aria-label",
      ja ? "押している間ゆっくり動かす" : "Hold for precise movement",
    );
    reset.setAttribute("aria-label", ja ? "Lessonをリセット" : "Reset the lesson");
  }
  return { element, refreshLanguage };
}

function createJoystick(): HTMLElement {
  const base = document.createElement("div");
  base.className = "touch-joystick";
  base.setAttribute("role", "application");
  base.setAttribute("aria-label", "Virtual joystick");

  const knob = document.createElement("div");
  knob.className = "touch-joystick-knob";
  base.appendChild(knob);

  const held = new Set<MoveKey>();
  function setDirection(key: MoveKey, pressed: boolean) {
    if (held.has(key) === pressed) return;
    if (pressed) held.add(key);
    else held.delete(key);
    sendKey(key, pressed);
  }

  function applyPosition(x: number, y: number, threshold: number) {
    setDirection("w", y < -threshold);
    setDirection("a", x < -threshold);
    setDirection("s", y > threshold);
    setDirection("d", x > threshold);
  }

  const update = (event: PointerEvent) => {
    const rect = base.getBoundingClientRect();
    const radius = rect.width * 0.32;
    const rawX = event.clientX - (rect.left + rect.width / 2);
    const rawY = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(rawX, rawY);
    const scale = distance > radius ? radius / distance : 1;
    const x = rawX * scale;
    const y = rawY * scale;
    knob.style.transform = `translate(${x}px, ${y}px)`;

    applyPosition(x, y, radius * 0.28);
  };

  bindTouchGesture(base, {
    start(event) {
      base.classList.add("active");
      update(event);
    },
    move: update,
    end() {
      knob.style.transform = "translate(0, 0)";
      applyPosition(0, 0, 0);
      base.classList.remove("active");
    },
  });
  return base;
}

function readLayout(): TouchLayout {
  try {
    return localStorage.getItem(STORE_KEY) === "joystick" ? "joystick" : "dpad";
  } catch {
    return "dpad";
  }
}

function createToolbar(root: HTMLElement) {
  const toolbar = document.createElement("div");
  toolbar.className = "touchpad-toolbar";
  const title = document.createElement("strong");
  title.className = "touchpad-title";

  const switcher = document.createElement("div");
  switcher.className = "touchpad-switcher";
  switcher.setAttribute("role", "group");
  const dpadToggle = document.createElement("button");
  dpadToggle.type = "button";
  dpadToggle.textContent = "✥ D-PAD";
  const joystickToggle = document.createElement("button");
  joystickToggle.type = "button";
  joystickToggle.textContent = "◉ JOY";
  switcher.append(dpadToggle, joystickToggle);
  toolbar.append(title, switcher);

  const setLayout = (layout: TouchLayout) => {
    cancelTouchGestures();
    root.dataset.layout = layout;
    dpadToggle.classList.toggle("active", layout === "dpad");
    joystickToggle.classList.toggle("active", layout === "joystick");
    dpadToggle.setAttribute("aria-pressed", String(layout === "dpad"));
    joystickToggle.setAttribute("aria-pressed", String(layout === "joystick"));
    try {
      localStorage.setItem(STORE_KEY, layout);
    } catch {
      // Controls still work when storage is unavailable.
    }
  };
  dpadToggle.addEventListener("click", () => setLayout("dpad"));
  joystickToggle.addEventListener("click", () => setLayout("joystick"));

  setLayout(readLayout());

  function refreshLanguage(ja: boolean) {
    title.textContent = ja ? "タッチ操作" : "TOUCH CONTROLS";
    switcher.setAttribute("aria-label", ja ? "移動操作の種類" : "Movement control style");
    dpadToggle.setAttribute(
      "aria-label",
      ja ? "矢印キー型に切り替える" : "Use directional buttons",
    );
    joystickToggle.setAttribute(
      "aria-label",
      ja ? "ジョイスティック型に切り替える" : "Use joystick",
    );
  }
  return { element: toolbar, refreshLanguage };
}

function createTouchpad() {
  const root = document.createElement("section");
  root.id = "touchpad";
  root.className = "touchpad";

  const toolbar = createToolbar(root);
  const controls = document.createElement("div");
  controls.className = "touchpad-controls";
  const moveZone = document.createElement("div");
  moveZone.className = "touch-move-zone";
  moveZone.append(createDpad(), createJoystick());
  const jointPad = createJointPad();

  const actions = document.createElement("div");
  actions.className = "touch-actions";
  const confirm = holdButton("OK", " ", "touch-ok");
  const boost = holdButton("BOOST", "Shift", "touch-boost");
  actions.append(
    boost,
    confirm,
    holdButton("✕", "Escape", "touch-cancel"),
    holdButton("R", "r", "touch-reset"),
  );
  controls.append(moveZone, jointPad.element, actions);
  root.append(toolbar.element, controls);

  function refreshActionLabel() {
    const ja = getLang() === "ja";
    boost.textContent = hasElbowControl(root.dataset.stage) ? (ja ? "肘反転" : "FLIP") : "BOOST";
    confirm.textContent =
      root.dataset.stage === "robo_soccer" ? (getLang() === "ja" ? "キック" : "KICK") : "OK";
  }

  function refreshLanguage() {
    const ja = getLang() === "ja";
    root.setAttribute("aria-label", ja ? "画面上のタッチ操作" : "On-screen touch controls");
    refreshActionLabel();
    toolbar.refreshLanguage(ja);
    jointPad.refreshLanguage(ja);
  }
  refreshLanguage();
  onLangChange(refreshLanguage);
  const layout = mountTouchpadLayout(root);
  return {
    root,
    reset: layout.reset,
    setStage(stageId: string) {
      root.dataset.stage = stageId;
      refreshActionLabel();
      layout.syncStage();
    },
  };
}

export function setupTouchpad(): void {
  const isTouch =
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0 ||
    matchMedia("(pointer: coarse)").matches;
  if (isTouch) touchpad = createTouchpad();
}
