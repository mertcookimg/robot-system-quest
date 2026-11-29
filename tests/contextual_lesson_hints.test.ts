// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { setLang } from "../src/i18n/index.ts";
import type { GameContext, Stage } from "../src/types";

let browser: Window;
let context: GameContext;
let stage: Stage | undefined;
let factories: Record<string, () => Stage>;
let events: string[];
const descriptors = new Map<string, PropertyDescriptor | undefined>();
before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of [
    "window",
    "document",
    "navigator",
    "localStorage",
    "HTMLElement",
    "Event",
    "MouseEvent",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: key === "window" ? browser : Reflect.get(browser, key),
    });
  }
  factories = {
    pubsub: (await import("../src/stages/lesson/pubsub_builder.ts")).makePubsub,
    service: (await import("../src/stages/lesson/service_builder.ts")).makeService,
    action: (await import("../src/stages/lesson/action_builder.ts")).makeAction,
    params: (await import("../src/stages/lesson/param_tuner.ts")).makeParamTuner,
  };
});
beforeEach(() => {
  document.body.innerHTML = `<canvas width="800" height="500"></canvas><div id="overlay"></div>
    <div id="block-editor"><div class="be-palette"><p id="be-palette-hint"></p></div><ol id="be-program"></ol>
    <p id="be-status"></p><p id="be-program-hint"></p><button id="be-run"></button><button id="be-stop"></button><button id="be-clear"></button></div>`;
  setLang("en");
  events = [];
  const noop = () => {};
  const canvas = document.querySelector("canvas")!;
  canvas.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 500,
    width: 800,
    height: 500,
    toJSON: noop,
  });
  context = {
    canvas,
    ctx: {},
    overlay: document.getElementById("overlay"),
    keys: new Set(),
    setStatus: noop,
    setHud: noop,
    publish: (topic: string, message: string) => events.push(topic + " " + message),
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
});
after(async () => {
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});
function load(id: string) {
  stage = factories[id]();
  stage.init(context);
  stage.reset();
  return stage;
}
function startConnect() {
  context.canvas.dispatchEvent(
    new MouseEvent("mousedown", { clientX: 330, clientY: 170, bubbles: true }),
  );
}
function endConnect() {
  context.canvas.dispatchEvent(
    new MouseEvent("mouseup", { clientX: 470, clientY: 170, bubbles: true }),
  );
}
function advance(seconds: number) {
  for (let i = 0; i < seconds / 0.05; i++) stage!.update(0.05);
}
test("Pub/Sub guidance follows selected endpoint, connection and actual completion without changing state", () => {
  const s = load("pubsub");
  assert.match(s.learningHint!().en, /Not connected/);
  startConnect();
  assert.match(s.learningHint!().en, /One endpoint/);
  endConnect();
  advance(0.3);
  assert.match(s.learningHint!().en, /repeatedly/);
  const snapshot = [...events];
  for (let i = 0; i < 10; i++) s.learningHint!();
  assert.deepEqual(events, snapshot);
  advance(10);
  assert.match(s.learningHint!().en, /reached/);
  s.reset();
  assert.match(s.learningHint!().ja, /まだ接続/);
});
test("Service guidance separates connecting from requesting and reports actual CALL count", () => {
  const s = load("service");
  startConnect();
  endConnect();
  advance(0.1);
  assert.match(s.learningHint!().en, /Connecting alone does not send/);
  assert.match(s.learningHint!().en, /Calls so far: 0/);
  const call = [...context.overlay.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    b.textContent?.includes("CALL"),
  );
  assert.ok(call);
  call.click();
  assert.match(s.learningHint!().en, /Calls so far: 1/);
  assert.ok(events.some((e) => e.includes("/service/events")));
});
test("Action guidance identifies automatic Goal and Feedback as this lesson's behavior", () => {
  const s = load("action");
  assert.match(s.learningHint!().en, /In this lesson/);
  startConnect();
  assert.match(s.learningHint!().en, /One endpoint/);
  endConnect();
  advance(0.5);
  assert.match(s.learningHint!().en, /Feedback/);
  assert.ok(events.some((e) => e.includes("goal_accepted")));
  advance(10);
  assert.match(s.learningHint!().en, /returned a Result/);
});
test("Parameter guidance distinguishes missing block, ready, running and stopped states", () => {
  const s = load("params");
  assert.match(s.learningHint!().en, /Press RUN/);
  document.getElementById("be-run")!.click();
  advance(0.1);
  assert.match(s.learningHint!().en, /running/);
  document.getElementById("be-stop")!.click();
  assert.match(s.learningHint!().en, /Press RUN/);
  document.getElementById("be-clear")!.click();
  assert.match(s.learningHint!().en, /no settings block/);
});
