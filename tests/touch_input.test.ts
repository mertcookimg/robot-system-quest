// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let touchpad: typeof import("../src/lib/touchpad");
let nav: typeof import("../src/lib/navpad");
let players: typeof import("../src/lib/two_player");
let input: typeof import("../src/core/input");
let canvas: HTMLCanvasElement;
const events: string[] = [];

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(SHELL_GLOBALS);
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 2 });
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  await loadPageBody();
  server = await createTestServer();
  const keyboard = await server.ssrLoadModule("/src/core/keyboard.ts");
  nav = (await server.ssrLoadModule("/src/lib/navpad.ts")) as typeof nav;
  players = (await server.ssrLoadModule("/src/lib/two_player.ts")) as typeof players;
  input = (await server.ssrLoadModule("/src/core/input.ts")) as typeof input;
  touchpad = (await server.ssrLoadModule("/src/lib/touchpad.ts")) as typeof touchpad;
  const canvasTouch = await server.ssrLoadModule("/src/lib/canvas_touch.ts");
  canvas = document.querySelector<HTMLCanvasElement>("#game")!;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
  keyboard.setupKeyboard({ getCurrentStageId: () => "navigation", resetCurrentStage() {} });
  players.setActive(true);
  nav.setNavpadCanvas(canvas);
  touchpad.setupTouchpad();
  canvasTouch.setupCanvasTouch(canvas);
  for (const type of ["mousedown", "mouseup", "mouseleave"]) {
    canvas.addEventListener(type, () => events.push(type));
  }
});

beforeEach(() => {
  window.dispatchEvent(new Event("blur"));
  window.dispatchEvent(new Event("focus"));
  nav.deactivateNavpad();
  touchpad.setTouchpadStage("delivery");
  document.querySelector<HTMLButtonElement>(".touchpad-switcher button")!.click();
  events.length = 0;
});

after(async () => {
  players.setActive(false);
  await browser.dispose(server);
});

function touch(selector: string, type: string, pointerId = 1) {
  document.querySelector(selector)!.dispatchEvent(
    new browser.PointerEvent(type, {
      pointerId,
      pointerType: "touch",
      bubbles: true,
      cancelable: true,
      clientX: 50,
      clientY: 50,
    }),
  );
}

function hardware(type: string, key = "w", repeat = false) {
  window.dispatchEvent(new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true }));
}

function assertForward(expected: boolean) {
  input.syncKeys();
  assert.equal(input.getKeys().has("w"), expected, "Drive controls");
  assert.equal(players.pollP1().fwd, expected, "Local match controls");
}

test("a held drive key cannot restart movement after Space until pressed again", () => {
  for (const key of ["w", "ArrowUp", "ArrowLeft", "Shift"]) {
    const held = () => {
      input.syncKeys();
      return input.getKeys().has(key.toLowerCase());
    };
    hardware("keydown", key);
    assert.equal(held(), true);
    hardware("keydown", " ");
    hardware("keyup", " ");
    hardware("keydown", key, true);
    assert.equal(held(), false, key);
    hardware("keyup", key);
    hardware("keydown", key);
    assert.equal(held(), true);
    hardware("keyup", key);
  }
});

test("after input is cleared, repeating Enter cannot start another Navigation goal", async () => {
  const { releaseStageInputs } = await server.ssrLoadModule("/src/core/input_reset.ts");
  nav.activateNavpad();
  hardware("keydown", "Enter");
  nav.pollNavpad(null, 1 / 60);
  releaseStageInputs();
  hardware("keydown", "Enter", true);
  nav.pollNavpad(null, 1 / 60);
  hardware("keyup", "Enter");
  nav.pollNavpad(null, 1 / 60);
  assert.deepEqual(events, ["mousedown", "mouseleave"]);
});

test("layout switches release only touch inputs, preserving hardware movement", () => {
  hardware("keydown");
  touch(".touch-boost", "pointerdown");
  document.querySelector<HTMLButtonElement>(".touchpad-switcher button:last-child")!.click();
  assertForward(true);
  assert.equal(players.pollP1().boost, false);
  hardware("keyup");
  assertForward(false);
});

test("Escape lets a learner drive again after adjusting a range", () => {
  const slider = document.createElement("input");
  slider.type = "range";
  document.body.append(slider);
  slider.focus();
  const arrow = new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true });
  slider.dispatchEvent(arrow);
  assert.equal(arrow.defaultPrevented, false);
  input.syncKeys();
  assert.equal(input.getKeys().has("arrowup"), false);
  slider.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.notEqual(document.activeElement, slider);
  hardware("keydown", "ArrowUp");
  input.syncKeys();
  assert.ok(input.getKeys().has("arrowup"));
  hardware("keyup", "ArrowUp");
  slider.remove();
});

test("losing focus cancels a keyboard-held Navigation control without sending the goal", () => {
  touchpad.setTouchpadStage("navigation");
  nav.activateNavpad();
  nav.pollNavpad(null, 1 / 60);
  events.length = 0;
  const send = document.querySelector<HTMLButtonElement>(".touch-ok")!;
  send.focus();
  const start = () =>
    send.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
  start();
  nav.pollNavpad(null, 1 / 60);
  send.blur();
  nav.pollNavpad(null, 1 / 60);
  assert.deepEqual(events, ["mousedown", "mouseleave"]);
  assert.ok(!send.classList.contains("pressed"));
  send.focus();
  start();
  window.dispatchEvent(new Event("blur"));
  assert.ok(!send.classList.contains("pressed"));
  send.blur();
});

test("touch controls offer only the actions available in each Lesson", () => {
  const pad = document.getElementById("touchpad")!;
  for (const id of ["tf_puzzle", "behavior_tree", "image_processing"]) {
    touchpad.setTouchpadStage(id);
    assert.equal(pad.style.display, "none", id);
  }
  for (const [id, actions] of [
    ["mapping_mission", ["reset"]],
    ["localization_mission", ["reset"]],
    ["navigation", ["ok", "cancel", "reset"]],
    ["edge_detection", ["boost", "reset"]],
    ["object_detection", ["boost", "reset"]],
    ["ik_reach", ["boost", "reset"]],
    ["pick_place", ["boost", "ok", "reset"]],
    ["delivery", ["boost", "ok", "cancel", "reset"]],
  ] as const) {
    touchpad.setTouchpadStage(id);
    assert.equal(pad.style.display, "", id);
    assert.deepEqual(
      [...pad.querySelectorAll(".touch-actions button:not([hidden])")].map((b) =>
        b.classList[1].slice(6),
      ),
      actions,
      id,
    );
  }
});

test("joint keycaps and larger buttons can be held together and released independently", () => {
  touchpad.setTouchpadStage("joint_teleop");
  const press = (x: number, pointerId: number, type = "pointerdown") =>
    canvas.dispatchEvent(
      new browser.PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: "touch",
        button: 0,
        clientX: x,
        clientY: 135,
        pointerId,
      }),
    );
  const held = (expected: string[]) => {
    input.syncKeys();
    assert.deepEqual([...input.getKeys()].sort(), expected);
  };
  press(120, 1);
  press(530, 2);
  held(["arrowleft", "arrowup"]);
  touch(".touch-joint-shoulder button", "pointerdown", 3);
  press(120, 1, "pointerup");
  held(["arrowleft", "arrowup"]);
  press(530, 2, "pointercancel");
  held(["arrowleft"]);
  touch(".touch-joint-shoulder button", "pointerup", 3);
  held([]);
  press(270, 4);
  press(680, 5);
  held(["arrowdown", "arrowright"]);
  touchpad.setTouchpadStage("delivery");
  held([]);
  press(120, 6);
  held([]);
  press(120, 6, "pointerup");
});

function armScene(stage: Stage) {
  const labels: string[] = [];
  const keys = new Set<string>();
  const noop = () => {};
  const ctx = new Proxy(
    {
      canvas,
      fillText: (text: string) => labels.push(text),
      measureText: (text: string) => ({ width: text.length * 8 }),
    },
    { get: (object, prop) => Reflect.get(object, prop) ?? noop },
  );
  stage.init({
    canvas,
    ctx,
    keys,
    setStatus: noop,
    setHud: noop,
    awardStars: noop,
    publish: noop,
    shake: noop,
    getBestTime: noop,
    sfx: new Proxy({}, { get: () => noop }),
  } as unknown as GameContext);
  const draw = () => {
    labels.length = 0;
    stage.draw();
    return labels.join(" ");
  };
  const move = (x: number, y: number) =>
    canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y }));
  return { keys, draw, move };
}

test("the two joint indicators follow physical movement, precision mode and reset", async (t) => {
  const { makeJointTeleop } = await server.ssrLoadModule("/src/stages/lesson/joint_teleop.ts");
  const stage: Stage = makeJointTeleop();
  touchpad.setTouchpadStage(stage.id);
  const { keys, draw } = armScene(stage);
  t.after(() => stage.dispose());
  assert.match(draw(), /100°.*-90°/);
  keys.add("arrowleft");
  keys.add("arrowdown");
  stage.update(0.1);
  assert.match(draw(), /111°.*-101°/);
  const active = () =>
    [...document.querySelectorAll(".touch-joint-button.engaged kbd")].map((el) => el.textContent);
  assert.deepEqual(active(), ["←", "↓"]);
  keys.clear();
  keys.add("arrowright");
  keys.add("arrowup");
  keys.add("shift");
  stage.update(0.1);
  assert.match(draw(), /107°.*-97°/);
  assert.deepEqual(active(), ["→", "↑"]);
  keys.clear();
  stage.update(0.1);
  assert.deepEqual(active(), []);
  assert.match(draw(), /107°.*-97°/);
  stage.reset();
  assert.match(draw(), /100°.*-90°/);
});

test("the first joint tip gives a reachable example using ← and ↑, releasing ← first", async (t) => {
  const { lessonStarTip } = await server.ssrLoadModule("/src/lib/lesson_stars.ts");
  const { fk, COURSE_TARGETS, REACH_RADIUS } = await server.ssrLoadModule("/src/lib/arm.ts");
  const { getLang, setLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  const previous = getLang();
  t.after(() => setLang(previous));
  for (const lang of ["ja", "en"]) {
    setLang(lang);
    const tip: string = lessonStarTip("joint_teleop").replaceAll("−", "-");
    assert.match(tip, /←.*↑.*←/);
    const [shoulder, elbow] = Array.from(tip.matchAll(/(-?\d+)°/g), (m) => Number(m[1]));
    // Both keys increase the angle at the same rate from the starting pose.
    assert.ok(shoulder > 100 && shoulder - 100 < elbow + 90);
    const { ee } = fk((shoulder * Math.PI) / 180, (elbow * Math.PI) / 180);
    const first = COURSE_TARGETS[0];
    assert.ok(Math.hypot(ee.x - first.x, ee.y - first.y) <= REACH_RADIUS);
  }
});

test("IK only suggests an elbow flip when the other solution can reach the cursor", async (t) => {
  const { makeIkReach } = await server.ssrLoadModule("/src/stages/lesson/ik_reach.ts");
  const stage: Stage = makeIkReach();
  const { move, draw } = armScene(stage);
  t.after(() => stage.dispose());
  move(400, 380);
  stage.update(0.05);
  assert.match(draw(), /届く範囲|within reach/);
  move(400, 190);
  stage.update(0.05);
  assert.match(draw(), /そのまま|Hold still/);
  for (let i = 0; i < 30; i++) stage.update(0.05);
  assert.match(draw(), /目標 2|target 2/);
});

test("sorting cues follow the real tip through grab, carry and drop", async (t) => {
  const { makePickPlace } = await server.ssrLoadModule("/src/stages/lesson/pick_place.ts");
  const stage: Stage = makePickPlace();
  const { move, keys, draw } = armScene(stage);
  t.after(() => stage.dispose());
  move(193, 346);
  stage.update(1);
  assert.match(draw(), /今、A をつかもう|Grab A now/);
  keys.add("enter");
  stage.update(0.01);
  assert.match(draw(), /ドック A|dock A/);
  move(245, 235);
  keys.clear();
  stage.update(0.01);
  assert.doesNotMatch(draw(), /今、A で放そう|Release at A/);
  stage.update(1);
  assert.match(draw(), /今、A で放そう|Release at A/);
  keys.add("enter");
  stage.update(0.01);
  assert.doesNotMatch(draw(), /今、A で放そう|Release at A/);
});

test("changing stage or language updates the touch labels without replacing controls", async (t) => {
  const language = await server.ssrLoadModule("/src/i18n/index.ts");
  const previous = language.getLang();
  t.after(() => language.setLang(previous));
  const pad = document.getElementById("touchpad")!;
  const [dpad, joystick] = pad.querySelectorAll<HTMLButtonElement>(".touchpad-switcher button");
  const action = pad.querySelector(".touch-ok")!;
  language.setLang("en");
  joystick.click();
  touchpad.setTouchpadStage("robo_soccer");
  assert.equal(action.textContent, "KICK");
  assert.equal(joystick.getAttribute("aria-label"), "Use joystick");
  language.setLang("ja");
  assert.equal(action.textContent, "キック");
  assert.equal(joystick.getAttribute("aria-label"), "ジョイスティック型に切り替える");
  touchpad.setTouchpadStage("joint_teleop");
  assert.equal(action.textContent, "OK");
  const elbow = ".touch-joint-elbow .touch-joint-button";
  assert.equal(
    pad.querySelector(elbow)!.getAttribute("aria-label"),
    "上矢印で肘を反時計回りに回す",
  );
  assert.equal(pad.querySelector(elbow)!.getAttribute("aria-keyshortcuts"), "ArrowUp");
  touch(elbow, "pointerdown");
  input.syncKeys();
  assert.ok(input.getKeys().has("arrowup"));
  touchpad.setTouchpadStage("delivery");
  input.syncKeys();
  assert.equal(input.getKeys().has("arrowup"), false);
  assert.equal(joystick.isConnected, true);
  assert.equal(joystick.getAttribute("aria-pressed"), "true");
  assert.equal(dpad.getAttribute("aria-pressed"), "false");
});

test("arm touch controls flip the elbow and confirm independently of emergency stop", () => {
  for (const id of ["ik_reach", "pick_place", "robo_kitchen"]) {
    touchpad.setTouchpadStage(id);
    touch(".touch-boost", "pointerdown");
    input.syncKeys();
    assert.ok(input.getKeys().has("e"), id);
    touch(".touch-boost", "pointerup");
    input.syncKeys();
    assert.equal(input.getKeys().has("e"), false);
  }
  for (const id of ["pick_place", "robo_kitchen", "swarm_rescue"]) {
    touchpad.setTouchpadStage(id);
    touch(".touch-ok", "pointerdown");
    input.syncKeys();
    assert.ok(input.getKeys().has("enter"), id);
    touch(".touch-ok", "pointerup");
    input.syncKeys();
    assert.equal(input.getKeys().has("enter"), false);
  }
});

test("the block editor replaces driving controls except on camera missions", async (t) => {
  const editor = document.getElementById("block-editor")!;
  const dock = document.getElementById("stage-controls-dock")!;
  const pad = document.getElementById("touchpad")!;
  const original = editor.style.display;
  t.after(() => {
    editor.style.display = original;
    touchpad.setTouchpadStage("delivery");
  });
  touchpad.setTouchpadStage("feedforward_controller");
  editor.style.display = "block";
  await browser.happyDOM.waitUntilComplete();
  assert.equal(pad.style.display, "none");
  assert.equal(dock.nextElementSibling, editor);

  touchpad.setTouchpadStage("object_detection");
  assert.equal(pad.style.display, "");
  assert.equal(dock.nextElementSibling, pad);
  assert.equal(pad.nextElementSibling, editor);

  touchpad.setTouchpadStage("feedforward_controller");
  editor.style.display = "none";
  await browser.happyDOM.waitUntilComplete();
  assert.equal(pad.style.display, "");
});

test("a short layout restores the focused switch and both DOM slots around a hidden stage", (t) => {
  t.after(() => browser.happyDOM.setWindowSize({ width: 1024, height: 768 }));
  const pad = document.getElementById("touchpad")!;
  const scene = document.getElementById("canvas-wrap")!;
  const switcher = pad.querySelector<HTMLButtonElement>(".touchpad-switcher button")!;
  const sceneNext = scene.nextSibling;
  const padNext = pad.nextSibling;
  switcher.focus();
  browser.happyDOM.setWindowSize({ width: 844, height: 390 });
  assert.equal(document.activeElement, switcher);
  assert.equal(scene.parentElement, pad.parentElement);
  assert.equal(document.querySelectorAll(".touch-play-row").length, 1);
  touchpad.setTouchpadStage("pubsub_builder");
  assert.equal(pad.style.display, "none");
  assert.equal(document.querySelector(".touch-play-row"), null);
  assert.equal(scene.nextSibling, sceneNext);
  assert.equal(pad.nextSibling, padNext);
  touchpad.setTouchpadStage("delivery");
  switcher.focus();
  touchpad.resetTouchpadLayout();
  touchpad.resetTouchpadLayout();
  assert.equal(pad.style.display, "");
  assert.equal(document.activeElement, switcher);
  assert.equal(scene.nextSibling, sceneNext);
  assert.equal(pad.nextSibling, padNext);
});

for (const first of ["keyboard", "touch"]) {
  test(`holding W on both devices keeps moving when ${first} releases first`, () => {
    hardware("keydown");
    touch(".touch-up", "pointerdown");
    assertForward(true);
    const release = (keyboard: boolean) =>
      keyboard ? hardware("keyup") : touch(".touch-up", "pointerup");
    release(first === "keyboard");
    assertForward(true);
    release(first !== "keyboard");
    assertForward(false);
  });
}

for (const interruption of ["pointercancel", "lostpointercapture"]) {
  test(`Navigation cancels the goal when OK loses its finger via ${interruption}`, () => {
    touchpad.setTouchpadStage("navigation");
    nav.activateNavpad();
    touch(".touch-ok", "pointerdown");
    nav.pollNavpad(null, 1 / 60);
    touch(".touch-ok", interruption);
    nav.pollNavpad(null, 1 / 60);
    assert.deepEqual(events, ["mousedown", "mouseleave"]);
    touch(".touch-ok", "pointerdown", 2);
    nav.pollNavpad(null, 1 / 60);
    touch(".touch-ok", "pointerup", 2);
    nav.pollNavpad(null, 1 / 60);
    assert.deepEqual(events.slice(2), ["mousedown", "mouseup"]);
  });
}

for (const release of ["pointerup", "pointercancel"]) {
  test(`Navigation waits for physical Enter after touch OK ends via ${release}`, () => {
    touchpad.setTouchpadStage("navigation");
    nav.activateNavpad();
    hardware("keydown", "Enter");
    touch(".touch-ok", "pointerdown");
    nav.pollNavpad(null, 1 / 60);
    touch(".touch-ok", release);
    nav.pollNavpad(null, 1 / 60);
    assert.deepEqual(events, ["mousedown"]);
    hardware("keyup", "Enter");
    nav.pollNavpad(null, 1 / 60);
    assert.deepEqual(events, ["mousedown", "mouseup"]);
  });
}

test("losing touch OK preserves a Navigation drag still held by physical Space", () => {
  touchpad.setTouchpadStage("navigation");
  nav.activateNavpad();
  hardware("keydown", " ");
  touch(".touch-ok", "pointerdown");
  nav.pollNavpad(null, 1 / 60);
  touch(".touch-ok", "pointercancel");
  nav.pollNavpad(null, 1 / 60);
  assert.equal(events.includes("mouseleave"), false);
  hardware("keyup", " ");
  nav.pollNavpad(null, 1 / 60);
  assert.equal(events.at(-1), "mouseup");
});

test("a backgrounded canvas forgets its active finger before the next tap", () => {
  touch("#game", "pointerdown");
  window.dispatchEvent(new Event("blur"));
  window.dispatchEvent(new Event("focus"));
  touch("#game", "pointerdown", 2);
  touch("#game", "pointerup", 1);
  touch("#game", "pointerup", 2);
  assert.deepEqual(events, ["mousedown", "mouseleave", "mousedown", "mouseup"]);
});

test("tablet rotation cancels a canvas drag and the pad even when both layouts stay stacked", () => {
  browser.happyDOM.setWindowSize({ width: 768, height: 1024 });
  touch("#game", "pointerdown");
  touch(".touch-up", "pointerdown", 2);
  assertForward(true);
  browser.happyDOM.setWindowSize({ width: 1024, height: 768 });
  touch("#game", "pointerup");
  assertForward(false);
  assert.deepEqual(events, ["mousedown", "mouseleave"]);
});

test("a release outside the control works when the browser cannot capture the pointer", (t) => {
  const button = document.querySelector<HTMLElement>(".touch-up")!;
  t.mock.method(button, "setPointerCapture", () => {
    throw new Error("Pointer capture unavailable");
  });
  touch(".touch-up", "pointerdown");
  assertForward(true);
  touch("body", "pointerup", 2);
  assertForward(true);
  touch("body", "pointerup");
  assertForward(false);
});

test("a stage reset cancels the drag and forgets ownership before the next touch", async () => {
  const { releaseStageInputs } = await server.ssrLoadModule("/src/core/input_reset.ts");
  hardware("keydown");
  touch("#game", "pointerdown");
  releaseStageInputs();
  touch("#game", "pointerup");
  assert.deepEqual(events, ["mousedown", "mouseleave"]);
  touch(".touch-up", "pointerdown", 2);
  assertForward(true);
  touch(".touch-up", "pointerup", 2);
  assertForward(false);
  hardware("keyup");
});
