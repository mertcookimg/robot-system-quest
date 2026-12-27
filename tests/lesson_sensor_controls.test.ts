// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let stage: Stage;
let setLang: (lang: "ja" | "en") => void;
const keys = new Set<string>();
const labels: string[] = [];
const noop = () => {};
const el = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
  document.querySelector<T>(selector)!;

// Run the stages against the page shell. Collect only text from their drawing commands.
before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(SHELL_GLOBALS);
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  const pixels = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  browser.HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return new Proxy(
      {
        canvas: this,
        fillText: (text: string) => labels.push(text),
        measureText: (text: string) => ({ width: text.length * 7 }),
        createImageData: pixels,
        getImageData: (_x: number, _y: number, w: number, h: number) => pixels(w, h),
        createLinearGradient: () => ({ addColorStop: noop }),
        createRadialGradient: () => ({ addColorStop: noop }),
      },
      { get: (o, k) => Reflect.get(o, k) ?? noop },
    );
  } as unknown as typeof browser.HTMLCanvasElement.prototype.getContext;
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  setLang = (await server.ssrLoadModule("/src/i18n/index.ts")).setLang;
});

async function load(id: string) {
  setLang("en");
  const canvas = el<HTMLCanvasElement>("#game");
  const stub = new Proxy({}, { get: () => noop });
  stage = (await server.ssrLoadModule(`/src/stages/lesson/${id}.ts`)).default.build();
  stage.init({
    canvas,
    ctx: canvas.getContext("2d"),
    keys,
    overlay: el("#stage-overlay"),
    sfx: stub,
    ghost: stub,
    getBestTime: noop,
    setStatus: noop,
    setHud: noop,
    setTimeout: noop,
    shake: noop,
    publish: noop,
    awardStars: noop,
    showClear: noop,
    crash: noop,
  } as unknown as GameContext);
}
afterEach(() => {
  keys.clear();
  stage?.dispose();
});
after(async () => {
  await browser?.dispose(server);
});

function hint() {
  labels.length = 0;
  stage.draw();
  return labels.join(" ");
}
function drive(key: string, frames: number) {
  if (key) keys.add(key);
  for (let i = 0; i < frames; i++) stage.update(1 / 60);
  keys.clear();
}
function setValue(input: HTMLInputElement, value: number) {
  input.value = String(value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

test("TF tells the user which direction each slider changes and when to stop", async () => {
  await load("tf_puzzle");
  const inputs = [...document.querySelectorAll<HTMLInputElement>("#tf-puzzle-panel input")];
  assert.match(hint(), /tx.*ty.*yaw/);
  assert.match(inputs[1].getAttribute("aria-label")!, /down/);
  inputs[1].focus();
  setLang("ja");
  assert.equal(document.activeElement, inputs[1]);
  assert.match(inputs[1].getAttribute("aria-label")!, /下/);
  [11, 8, -24].forEach((v, i) => setValue(inputs[i], v));
  assert.match(hint(), /1秒/);
  stage.reset();
  assert.match(hint(), /txで左右/);
});

test("mapping guides range editing, return to drive, a collision and reset", async () => {
  await load("mapping_mission");
  assert.match(hint(), /drive forward/);
  const slider = el<HTMLInputElement>(".overlay-slider input");
  slider.focus();
  setValue(slider, 180);
  assert.match(hint(), /180px.*Esc/);
  setLang("ja");
  assert.equal(document.activeElement, slider);
  assert.match(el(".overlay-note").textContent!, /壁の裏/);
  slider.blur();
  drive("s", 30);
  assert.match(hint(), /壁に接触/);
  stage.reset();
  assert.match(hint(), /計測開始/);
});

test("localization explains the hold, then removes it on global relocalization", async () => {
  await load("localization_mission");
  assert.match(hint(), /turn left/);
  drive("a", 43);
  drive("w", 82);
  drive("d", 43);
  assert.match(hint(), /Release the controls/);
  const scatter = el(".overlay-choice-button");
  setLang("ja");
  assert.match(scatter.textContent!, /まき直す/);
  scatter.click();
  assert.match(hint(), /上の通路/);
  assert.doesNotMatch(hint(), /あと.*秒待とう/);
});

test("the last image experiment links back to the missed action and preserves focus", async () => {
  await load("image_processing");
  el('[data-mode="gray"]').click();
  el('button[data-mode="noise"]').click();
  el('[data-strength="1"]').click();
  const preset = el('[data-strength="3"]');
  preset.click();
  preset.focus();
  assert.match(el(".ib-progress").textContent!, /3\/4.*RGB/);
  assert.equal(el("#image-finish").disabled, true);
  setLang("ja");
  assert.equal(document.activeElement, el('[data-strength="3"]'));
  assert.match(el("#image-next").textContent!, /色をつくる/);
  el("#image-next").click();
  el('[data-color="yellow"]').click();
  el("#image-next").click();
  assert.equal(el("#image-finish").hidden, false);
  assert.equal(el("#image-finish").disabled, false);
  assert.match(el(".ib-progress").textContent!, /4\/4/);
  stage.reset();
  assert.match(el(".ib-progress").textContent!, /1\/4/);
});

test("the edge comparison confirms a changed frame, not just clicking the active preset", async () => {
  await load("edge_detection");
  el("#edge-freeze").click();
  el('[data-edge-preset="standard"]').click();
  const state = el("#edge-frame-state");
  assert.match(state.textContent!, /another preset/);
  el('[data-edge-preset="selective"]').click();
  assert.match(state.textContent!, /Comparison complete/);
  setLang("ja");
  assert.match(state.textContent!, /走行に戻る/);
  stage.reset();
  assert.doesNotMatch(state.textContent!, /比較完了/);
});

test("detection results adjust the program's threshold without restarting the run", async () => {
  await load("object_detection");
  const input = el<HTMLInputElement>('#be-program input[aria-label="threshold"]');
  const value = el('[data-value="threshold"]');
  const increase = el('.object-detection-filter [data-step="1"]');
  const decrease = el('.object-detection-filter [data-step="-1"]');
  assert.equal(input.value, "0.45");
  increase.click();
  assert.equal(input.value, "0.5");
  stage.update(0.11);
  assert.equal(value.textContent, "0.50");
  setValue(input, 0.95);
  increase.click();
  increase.click();
  assert.equal(input.value, "1");
  setLang("ja");
  assert.match(decrease.getAttribute("aria-label")!, /下げる/);
  decrease.click();
  stage.update(0.11);
  assert.equal(value.textContent, "0.95");
  el("#be-clear").click();
  stage.update(0.11);
  assert.equal(el(".object-detection-filter").hidden, true);
});

test("object detection distinguishes a lost target from a successful comparison", async () => {
  await load("object_detection");
  const [model, threshold] = document.querySelectorAll<HTMLInputElement>("#be-program input");
  assert.match(el(".be-operation-hint").textContent!, /RUN restarts/);
  setValue(model, 7);
  assert.equal(model.value, "4");
  setValue(threshold, 0);
  stage.update(0.11);
  assert.match(hint(), /Raise only threshold/);
  setValue(threshold, 2);
  assert.equal(threshold.value, "1");
  stage.update(0.11);
  assert.match(hint(), /lower threshold/);
  setValue(threshold, 0.6);
  stage.update(0.11);
  assert.match(hint(), /Compared/);
  setLang("ja");
  assert.match(hint(), /比較完了/);
  stage.reset();
  assert.doesNotMatch(hint(), /比較完了/);
});
