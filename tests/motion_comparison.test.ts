// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { setLang } from "../src/i18n/index.ts";
import { MotionComparison, timedMotionCommand } from "../src/lib/motion_comparison.ts";
import {
  pollBlockpad,
  setupBlockpad,
  clearBlockpadHighlights,
  consumeBlockpadButtons,
} from "../src/lib/blockpad.ts";
import type { GameContext, Stage } from "../src/types";

let browser: Window;
let context: GameContext;
let stage: Stage | undefined;
let factory: Record<string, () => Stage>;
let extraComparison: MotionComparison | undefined;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of [
    "window",
    "document",
    "navigator",
    "localStorage",
    "Node",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLButtonElement",
    "Event",
    "MutationObserver",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: key === "window" ? browser : Reflect.get(browser, key),
    });
  }
  Object.defineProperty(browser.HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get() {
      return this.hidden || this.style.display === "none" ? null : this.parentElement;
    },
  });
  factory = {
    ff: (await import("../src/stages/lesson/feedforward_controller.ts")).makeFeedforwardController,
    ffMission: (await import("../src/stages/lesson/feedforward_mission.ts")).makeFeedforwardMission,
    fb: (await import("../src/stages/lesson/feedback_controller.ts")).makeFeedbackController,
    fbMission: (await import("../src/stages/lesson/feedback_mission.ts")).makeFeedbackMission,
  };
});

beforeEach(() => {
  document.body.innerHTML = `<canvas width="800" height="500"></canvas><div id="overlay"></div>
    <div id="block-editor"><div class="be-palette"><p id="be-palette-hint"></p></div>
    <div class="be-program-wrap"><ol id="be-program"></ol></div><p id="be-status"></p><p id="be-program-hint"></p>
    <button id="be-run"></button><button id="be-stop"></button><button id="be-clear"></button></div>`;
  setLang("en");
  clearBlockpadHighlights();
  const noop = () => {};
  context = {
    canvas: document.querySelector("canvas")!,
    ctx: {},
    overlay: document.getElementById("overlay")!,
    keys: new Set(),
    setStatus: noop,
    setHud: noop,
    publish: noop,
    shake: noop,
    getBestTime: () => undefined,
    setTimeout: noop,
    showClear: noop,
    sfx: new Proxy({}, { get: () => noop }),
    ghost: new Proxy({}, { get: () => noop }),
  } as unknown as GameContext;
});
afterEach(() => {
  stage?.dispose();
  stage = undefined;
  extraComparison?.dispose();
  extraComparison = undefined;
});
after(async () => {
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});
function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
function param(key: string, value: number) {
  const input = el<HTMLInputElement>(`be-param-0-${key}`);
  assert.ok(input, key);
  input.value = String(value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
function runFor(seconds: number) {
  el("be-run").click();
  for (let i = 0; i < Math.ceil(seconds / 0.01); i++) stage!.update(0.01);
}
function resultRow(label: string): string[] {
  const row = [...document.querySelectorAll("#motion-comparison tr")].find(
    (row) => row.querySelector("th")?.textContent === label,
  );
  assert.ok(row, label);
  return [...row.querySelectorAll("td")].map((cell) => cell.textContent!);
}

for (const name of ["ff", "ffMission"])
  test(`${name}: changed velocity is compared against actual first-block motion`, () => {
    stage = factory[name]();
    stage.init(context);
    param("duration", 0.5);
    param("linear", 0.2);
    runFor(0.6);
    assert.match(el("motion-comparison").textContent!, /0.10 m/);
    assert.equal(el("be-compare").hidden, true);
    el("be-stop").click();
    param("linear", 0.4);
    runFor(0.6);
    assert.equal(el("be-compare").hidden, false);
    assert.equal(el("motion-comparison-detail").hidden, true);
    el("be-compare").click();
    assert.deepEqual(resultRow("Linear velocity command"), ["0.20 m/s", "0.40 m/s"]);
    assert.deepEqual(resultRow("Travelled distance"), ["0.10 m", "0.20 m"]);
    assert.deepEqual(resultRow("Motion time"), ["0.50 s", "0.50 s"]);
    assert.match(stage.learningHint!().en, /Compare with previous/);
  });

for (const name of ["fb", "fbMission"])
  test(`${name}: feedback keeps the distance target while motion time changes`, () => {
    stage = factory[name]();
    stage.init(context);
    param("distance", 0.2);
    param("velocity", 0.2);
    runFor(1.2);
    el("be-stop").click();
    param("velocity", 0.4);
    runFor(0.7);
    el("be-stop").click();
    assert.deepEqual(resultRow("Target distance"), ["0.20 m", "0.20 m"]);
    const distances = resultRow("Travelled distance").map(parseFloat);
    assert.ok(distances.every((n) => n >= 0.2 && n <= 0.21));
    const times = resultRow("Motion time").map(parseFloat);
    assert.ok(times[0] > times[1] * 1.8);
  });

test("reset retains completed observations; interrupted/live-edited blocks do not replace them; CLEAR and exit erase them", () => {
  stage = factory.ff();
  stage.init(context);
  param("duration", 0.5);
  param("linear", 0.2);
  runFor(0.6);
  el("be-stop").click();
  stage.reset();
  assert.match(el("motion-comparison").textContent!, /0.10 m/);
  el("be-run").click();
  stage.update(0.1);
  el("be-stop").click();
  assert.equal(el("be-compare").hidden, true);
  assert.match(stage.learningHint!().en, /interrupted/);
  el("be-run").click();
  stage.update(0.1);
  param("linear", 0.6);
  for (let i = 0; i < 70; i++) stage.update(0.01);
  el("be-stop").click();
  assert.equal(el("be-compare").hidden, true);
  assert.match(el("motion-comparison").textContent!, /0.10 m/);
  el("be-clear").click();
  assert.doesNotMatch(el("motion-comparison").textContent!, /0.10 m/);
  assert.match(stage.learningHint!().en, /empty/);
  stage.dispose();
  stage = undefined;
  assert.equal(document.getElementById("motion-comparison"), null);
});

test("collisions do not turn a partial first block into a comparison sample", () => {
  stage = factory.ffMission();
  stage.init(context);
  param("linear", 0.2);
  param("duration", 0.3);
  runFor(0.4);
  el("be-stop").click();
  param("linear", 4);
  param("duration", 20);
  runFor(3);
  assert.equal(el("be-compare").hidden, true);
  assert.match(el("motion-comparison").textContent!, /0.06 m/);
});

test("right turns have ROS-negative angles in all four stages", () => {
  for (const name of ["ff", "ffMission", "fb", "fbMission"]) {
    stage = factory[name]();
    stage.init(context);
    el("be-clear").click();
    const ff = name.startsWith("ff");
    document
      .querySelector<HTMLButtonElement>(`[data-add="${ff ? "cmd_vel" : "turn_right"}"]`)!
      .click();
    if (ff) {
      param("linear", 0);
      param("angular", -1);
      param("duration", 0.5);
    } else {
      param("angle", 30);
      param("yawrate", 1);
    }
    runFor(0.8);
    assert.match(el("motion-comparison").textContent!, /-\d+\.\d°/, name);
    runFor(0.8);
    const result = resultRow("Accumulated turn").map(parseFloat);
    assert.ok(
      result.every((angle) => angle < 0),
      name,
    );
    if (!ff) assert.deepEqual(resultRow("Target turn magnitude"), ["30.00 °", "30.00 °"]);
    stage.dispose();
    stage = undefined;
  }
});

test("changed start pose resets the baseline and language switches preserve observations and disclosure", () => {
  const comparison = (extraComparison = new MotionComparison(100));
  comparison.mount();
  const command = timedMotionCommand(0.5, 0, 1);
  const record = (x: number, endX: number) => {
    comparison.begin(command, { x, y: 0, theta: 0 });
    comparison.observe({ x: endX, y: 0, theta: 0 }, 1);
    comparison.finish();
  };
  record(0, 50);
  record(10, 60);
  assert.equal(el("be-compare").hidden, true);
  assert.match(el("motion-comparison").textContent!, /baseline/);
  record(10, 60);
  el("be-compare").click();
  el("be-compare").focus();
  setLang("ja");
  assert.equal(el("motion-comparison-detail").hidden, false);
  assert.equal(document.activeElement, el("be-compare"));
  assert.deepEqual(resultRow("走行距離（結果）"), ["0.50 m", "0.50 m"]);
});

test("gamepad can enter and close comparison without leaking held Start into CLEAR", () => {
  stage = factory.ff();
  stage.init(context);
  setupBlockpad();
  param("duration", 0.2);
  runFor(0.3);
  el("be-stop").click();
  runFor(0.3);
  el("be-stop").click();
  const pad = (buttons: number[]) =>
    ({
      axes: [0, 0],
      buttons: Array.from({ length: 16 }, (_, i) => ({
        pressed: buttons.includes(i),
        value: buttons.includes(i) ? 1 : 0,
        touched: false,
      })),
    }) as Gamepad;
  const press = (...buttons: number[]) => {
    pollBlockpad(pad([]));
    pollBlockpad(pad(buttons));
  };
  el("be-param-0-linear").focus();
  press(13);
  press(13); // second program row, then comparison
  assert.equal(el("be-compare").classList.contains("bp-focus"), true);
  press(0);
  assert.equal(el("motion-comparison-detail").hidden, false);
  const rows = document.querySelectorAll(".be-block").length;
  press(1, 9);
  pollBlockpad(pad([9]));
  assert.equal(document.querySelectorAll(".be-block").length, rows);
  assert.equal(el("motion-comparison-detail").hidden, true);
});

test("controls consumed by help do not become fresh CLEAR or direction presses on return", (t) => {
  t.mock.method(performance, "now", () => 1000);
  stage = factory.ff();
  stage.init(context);
  setupBlockpad();
  el("be-param-0-linear").focus();
  const pad = (buttons: number[]) =>
    ({
      axes: [0, 0],
      buttons: Array.from({ length: 16 }, (_, i) => ({
        pressed: buttons.includes(i),
        value: buttons.includes(i) ? 1 : 0,
        touched: false,
      })),
    }) as Gamepad;
  consumeBlockpadButtons(pad([1, 9, 13]));
  pollBlockpad(pad([9, 13]));
  assert.equal(
    document.querySelectorAll(".be-block").length,
    2,
    "Start held while dismissing help cannot clear the program",
  );
  assert.equal(
    document.activeElement?.id,
    "be-param-0-linear",
    "Held Down cannot jump into the next row on return",
  );
  pollBlockpad(pad([]));
  pollBlockpad(pad([13]));
  assert.equal(
    document.querySelector(".be-block.bp-focus")?.querySelector("input")?.id,
    "be-param-1-linear",
    "A fresh Down press still works",
  );
});

test("negative yaw-rate inputs record each controller's actual signed command", () => {
  for (const name of ["fb", "fbMission"]) {
    for (const kind of ["turn_left", "turn_right"]) {
      stage = factory[name]();
      stage.init(context);
      el("be-clear").click();
      document.querySelector<HTMLButtonElement>(`[data-add="${kind}"]`)!.click();
      param("angle", 30);
      param("yawrate", -1);
      runFor(0.8);
      runFor(0.8);
      const direction = kind === "turn_left" ? 1 : -1;
      const expected = direction * (name === "fbMission" ? 1 : -1);
      assert.deepEqual(
        resultRow("Angular velocity command"),
        [`${expected.toFixed(2)} rad/s`, `${expected.toFixed(2)} rad/s`],
        `${name} ${kind}`,
      );
      assert.ok(
        resultRow("Accumulated turn").every((value) => Math.sign(parseFloat(value)) === expected),
        `${name} ${kind} motion follows the recorded command`,
      );
      stage.dispose();
      stage = undefined;
    }
  }
});
