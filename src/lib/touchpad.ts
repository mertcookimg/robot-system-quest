// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getLang, onLangChange } from "../i18n";
import { bindHoldButton, bindTouchGesture, cancelTouchGestures } from "./touch_gesture";
import { dispatchTouchKey } from "./touch_keys";
import { mountTouchpadLayout } from "./touchpad_layout";
import { JOINT_KEYS, jointKeyAt } from "./joint_keys";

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
  // Shoulder and elbow controls also double as a keyboard map on a PC.
  if (!touchpad && stageId === "joint_teleop") touchpad = createTouchpad(true);
  touchpad?.setStage(stageId);
}

export function showJointInput(shoulder: number, elbow: number, precise: boolean): void {
  touchpad?.jointPad.showInput(shoulder, elbow, precise);
}

function hasElbowControl(stage?: string) {
  return stage === "ik_reach" || stage === "pick_place" || stage === "robo_kitchen";
}

function sendKey(key: string, down: boolean, cancelled = false): void {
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

  bindHoldButton(button, (down, cancelled) => {
    button.classList.toggle("pressed", down);
    sendKey(key, down, cancelled);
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

function createJointPad(root: HTMLElement) {
  const element = document.createElement("div");
  element.className = "touch-joint-zone";
  const canvas = document.querySelector<HTMLCanvasElement>("#game");
  function hit(event: PointerEvent) {
    if (!canvas || root.dataset.stage !== "joint_teleop") return;
    const rect = canvas.getBoundingClientRect();
    return jointKeyAt(
      ((event.clientX - rect.left) * canvas.width) / rect.width,
      ((event.clientY - rect.top) * canvas.height) / rect.height,
    );
  }
  canvas?.addEventListener("pointermove", (event) => {
    if (root.dataset.stage === "joint_teleop") canvas.style.cursor = hit(event) ? "pointer" : "";
  });

  function makeJointGroup(className: string, { plus, minus }: (typeof JOINT_KEYS)[number]) {
    const group = document.createElement("div");
    group.className = `touch-joint-group ${className}`;
    const label = document.createElement("strong");
    label.className = "touch-joint-label";
    function jointButton({ key, symbol }: typeof plus) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "touch-button touch-joint-button";
      const cap = document.createElement("kbd");
      cap.textContent = symbol;
      button.append(cap);
      button.setAttribute("aria-keyshortcuts", key);
      // Two fingers may hold the same direction on the board and pad.
      let held = 0;
      function change(down: boolean, cancelled: boolean) {
        held += down ? 1 : -1;
        if (held === (down ? 1 : 0)) sendKey(key, down, cancelled);
      }
      bindHoldButton(button, change);
      if (canvas)
        bindTouchGesture(canvas, {
          accept: (event) => event.button === 0 && hit(event) === key,
          start: () => change(true, false),
          end: (_event, cancelled) => change(false, cancelled),
        });
      return button;
    }
    const increase = jointButton(plus);
    const decrease = jointButton(minus);
    group.append(label, increase, decrease);
    return { element: group, label, increase, decrease };
  }

  const shoulder = makeJointGroup("touch-joint-shoulder", JOINT_KEYS[0]);
  const elbow = makeJointGroup("touch-joint-elbow", JOINT_KEYS[1]);
  const utility = document.createElement("div");
  utility.className = "touch-joint-utility";
  const precision = holdButton("SLOW", "Shift", "touch-joint-precision");
  const reset = holdButton("RESET", "r", "touch-joint-reset");
  utility.append(precision, reset);
  element.append(shoulder.element, elbow.element, utility);

  function refreshLanguage(ja: boolean) {
    shoulder.label.textContent = ja ? "肩 · 腕全体" : "Shoulder";
    elbow.label.textContent = ja ? "肘 · 肘から先" : "Elbow";
    precision.textContent = ja ? "Shift ゆっくり" : "Shift Slow";
    reset.textContent = ja ? "R リセット" : "R Reset";
    shoulder.increase.setAttribute(
      "aria-label",
      ja ? "左矢印で肩を反時計回りに回す" : "Left arrow: turn shoulder counterclockwise",
    );
    shoulder.decrease.setAttribute(
      "aria-label",
      ja ? "右矢印で肩を時計回りに回す" : "Right arrow: turn shoulder clockwise",
    );
    elbow.increase.setAttribute(
      "aria-label",
      ja ? "上矢印で肘を反時計回りに回す" : "Up arrow: turn elbow counterclockwise",
    );
    elbow.decrease.setAttribute(
      "aria-label",
      ja ? "下矢印で肘を時計回りに回す" : "Down arrow: turn elbow clockwise",
    );
    precision.setAttribute(
      "aria-label",
      ja ? "押している間ゆっくり動かす" : "Hold for precise movement",
    );
    reset.setAttribute("aria-label", ja ? "Lessonをリセット" : "Reset the lesson");
  }
  function showInput(q1: number, q2: number, slow: boolean) {
    shoulder.increase.classList.toggle("engaged", q1 > 0);
    shoulder.decrease.classList.toggle("engaged", q1 < 0);
    elbow.increase.classList.toggle("engaged", q2 > 0);
    elbow.decrease.classList.toggle("engaged", q2 < 0);
    precision.classList.toggle("engaged", slow);
  }
  return { element, refreshLanguage, showInput };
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

function createTouchpad(jointsOnly = false) {
  const root = document.createElement("section");
  root.id = "touchpad";
  root.className = "touchpad";

  const toolbar = createToolbar(root);
  const controls = document.createElement("div");
  controls.className = "touchpad-controls";
  const moveZone = document.createElement("div");
  moveZone.className = "touch-move-zone";
  moveZone.append(createDpad(), createJoystick());
  const jointPad = createJointPad(root);

  const actions = document.createElement("div");
  actions.className = "touch-actions";
  const confirm = holdButton("OK", " ", "touch-ok");
  const boost = holdButton("BOOST", "Shift", "touch-boost");
  const cancel = holdButton("✕", "Escape", "touch-cancel");
  const reset = holdButton("R", "r", "touch-reset");
  actions.append(boost, confirm, cancel, reset);
  controls.append(moveZone, jointPad.element, actions);
  root.append(toolbar.element, controls);

  function refreshActionLabel() {
    const ja = getLang() === "ja";
    const stage = root.dataset.stage;
    const mapping = stage === "mapping_mission" || stage === "localization_mission";
    const camera = stage === "edge_detection" || stage === "object_detection";
    const navigation = stage === "navigation";
    const sorting = stage === "pick_place";
    const reaching = stage === "ik_reach";
    const lesson = mapping || camera || navigation || sorting || reaching;
    root.toggleAttribute("data-lesson-pad", lesson);
    boost.hidden = mapping || navigation;
    confirm.hidden = mapping || camera || reaching;
    cancel.hidden = lesson && !navigation;
    boost.textContent = hasElbowControl(stage)
      ? ja
        ? "肘反転"
        : lesson
          ? "Flip elbow"
          : "FLIP"
      : camera && ja
        ? "加速"
        : "BOOST";
    reset.textContent = lesson ? (ja ? "リセット" : "Reset") : "R";
    cancel.textContent = navigation ? (ja ? "取消" : "Cancel") : "✕";
    confirm.textContent = sorting
      ? ja
        ? "つかむ／放す"
        : "Grab / drop"
      : navigation
        ? ja
          ? "離すと送信"
          : "Release to send"
        : stage === "robo_soccer"
          ? ja
            ? "キック"
            : "KICK"
          : "OK";
  }

  function refreshLanguage() {
    const ja = getLang() === "ja";
    root.setAttribute("aria-label", ja ? "画面上の操作ボタン" : "On-screen controls");
    refreshActionLabel();
    toolbar.refreshLanguage(ja);
    jointPad.refreshLanguage(ja);
  }
  refreshLanguage();
  onLangChange(refreshLanguage);
  const layout = mountTouchpadLayout(root, jointsOnly);
  return {
    root,
    jointPad,
    reset: layout.reset,
    setStage(stageId: string) {
      root.dataset.stage = stageId;
      jointPad.showInput(0, 0, false);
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
