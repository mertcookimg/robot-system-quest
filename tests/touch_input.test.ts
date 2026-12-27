// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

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
  for (const key of ["w", "ArrowUp", "Shift", "i", "k"]) {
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
  assert.equal(pad.querySelector(elbow)!.getAttribute("aria-label"), "肘を正方向へ動かす");
  touch(elbow, "pointerdown");
  input.syncKeys();
  assert.ok(input.getKeys().has("i"));
  touchpad.setTouchpadStage("delivery");
  input.syncKeys();
  assert.equal(input.getKeys().has("i"), false);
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
