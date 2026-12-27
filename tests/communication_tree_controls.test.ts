// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, LAB_GLOBALS } from "./helpers/browser";
import { setLang } from "../src/i18n/index.ts";
import { setupCanvasTouch } from "../src/lib/canvas_touch.ts";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let context: GameContext;
let stage: Stage;
const keys = new Set<string>();
const text = (selector: string) => document.querySelector(selector)!.textContent!;
const readout = () => text(".builder-readout");

before(() => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(LAB_GLOBALS);
});
beforeEach(() => {
  setLang("en");
  keys.clear();
  document.body.innerHTML = '<canvas width="800" height="500"></canvas><div id="overlay"></div>';
  const canvas = document.querySelector("canvas")!;
  // Hit-testing uses the displayed size, including narrow touch layouts.
  canvas.getBoundingClientRect = () => new browser.DOMRect(0, 0, 320, 200);
  const noop = () => {};
  context = {
    canvas,
    overlay: document.getElementById("overlay"),
    keys,
    setStatus: noop,
    setHud: noop,
    setTimeout: noop,
    publish: noop,
    sfx: new Proxy({}, { get: () => noop }),
    ghost: new Proxy({}, { get: () => noop }),
  } as unknown as GameContext;
});
afterEach(() => stage?.dispose());
after(async () => {
  await browser.dispose();
});

test("L1 shows the next port and supports keyboard cancellation and reconnection", async () => {
  stage = (await import("../src/stages/lesson/pubsub_builder.ts")).makePubsub();
  stage.init(context);
  const press = (key: string) => {
    keys.add(key);
    stage.update(0.02);
    keys.delete(key);
    stage.update(0.02);
  };
  assert.match(readout(), /← →.*Enter/);
  press("enter");
  assert.match(readout(), /right circle/);
  press("backspace");
  assert.match(readout(), /Tap both circles/);
  press("enter");
  press("arrowright");
  press("enter");
  assert.match(readout(), /Velocity.*0\.8/);
  press("backspace");
  assert.match(readout(), /Tap both circles/);
});

test("L2 touch guidance identifies the opposite lower port and survives language changes", async () => {
  stage = (await import("../src/stages/lesson/service_builder.ts")).makeService();
  setupCanvasTouch(context.canvas);
  stage.init(context);
  const tap = (clientX: number, clientY: number) => {
    for (const type of ["pointerdown", "pointerup"])
      context.canvas.dispatchEvent(
        new browser.PointerEvent(type, {
          pointerId: 1,
          pointerType: "touch",
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
        }),
      );
  };
  tap(188, 34);
  assert.match(readout(), /lower circles/);
  tap(188, 68);
  assert.match(readout(), /left circle/);
  setLang("ja");
  assert.match(readout(), /左の丸/);
  tap(132, 68);
  assert.match(text(".builder-action"), /距離を聞く/);
});

test("L3 shows the destination during a drag and the Goal control after release", async () => {
  stage = (await import("../src/stages/lesson/action_builder.ts")).makeAction();
  stage.init(context);
  context.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 132, clientY: 68 }));
  assert.match(readout(), /right circle/);
  context.canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 188, clientY: 68 }));
  assert.match(text(".builder-action"), /Send Goal/);
});

test("L14 explains paused editing and leads to the other scenario without revising a passing tree", async () => {
  stage = (await import("../src/stages/lesson/behavior_tree.ts")).makeBtEditor();
  stage.init(context);
  const click = (id: string) => document.getElementById("bt-" + id)!.click();
  const edit = (id: string, value: string) => {
    const input = document.getElementById("bt-" + id + "-type") as HTMLSelectElement;
    assert.equal(input.disabled, false);
    input.value = value;
    input.dispatchEvent(new Event("change"));
  };
  click("run");
  assert.match(text(".bt-edit-hint"), /Pause to edit/);
  stage.update(30);
  assert.match(text("#bt-scene-open .bt-scene-result"), /Not met/);
  edit("root", "fallback");
  edit("direct", "sequence");
  assert.match(text(".bt-message"), /press Run to test/);
  click("run");
  stage.update(30);
  assert.match(text("#bt-scene-blocked .bt-scene-result"), /Select next/);
  assert.match(text(".bt-task"), /Blocked passage.*Run/);
  click("scene-blocked");
  assert.match(text(".bt-message"), /unchanged.*Run/);
  setLang("ja");
  assert.match(text(".bt-message"), /木はそのまま.*実行する/);
  assert.match(text(".bt-edit-hint"), /再判定/);
  click("run");
  stage.update(30);
  assert.match(text(".bt-message"), /両方の場面を達成/);
});
