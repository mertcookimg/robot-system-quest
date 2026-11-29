// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// Verify readable results, labels and lifecycle with the real stage modules.
// Canvas pixels and responsive layout still require browser visual review.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import { createServer, type ViteDevServer } from "vite";
import type { GameContext, Stage } from "../src/types";

let browser: Window;
let server: ViteDevServer;
let stage: Stage | undefined;
let context: GameContext;
let setLang: (lang: "ja" | "en") => void;
let overlayPad: typeof import("../src/lib/overlaypad");
const factories = new Map<string, () => Stage>();
const descriptors = new Map<string, PropertyDescriptor | undefined>();
let messages: Array<{ topic: string; message: string }> = [];
let scheduled: Array<() => void> = [];
let clears: Array<{ stars: number; text: string }> = [];
let hud: string[] = [];
function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const pixels = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  return new Proxy(
    { canvas },
    {
      get(target, key) {
        if (key in target) return Reflect.get(target, key);
        if (key === "getImageData")
          return (_x: number, _y: number, w: number, h: number) => pixels(w, h);
        if (key === "createImageData") return pixels;
        if (key === "measureText") return (text: string) => ({ width: text.length * 7 });
        if (String(key).endsWith("Gradient")) return () => ({ addColorStop() {} });
        return () => {};
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of [
    "window",
    "document",
    "navigator",
    "location",
    "history",
    "localStorage",
    "Element",
    "HTMLElement",
    "HTMLButtonElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLCanvasElement",
    "Event",
    "CustomEvent",
    "MouseEvent",
    "KeyboardEvent",
    "MutationObserver",
    "ResizeObserver",
    "IntersectionObserver",
    "DOMRect",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "getComputedStyle",
    "matchMedia",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    let value = key === "window" ? browser : Reflect.get(browser, key);
    if (
      ["requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "matchMedia"].includes(
        key,
      )
    )
      value = value.bind(browser);
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  Object.defineProperty(browser.HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get() {
      return this.hidden || this.style.display === "none" ? null : this.parentElement;
    },
  });
  browser.HTMLCanvasElement.prototype.getContext = function () {
    return canvasContext(this as unknown as HTMLCanvasElement);
  } as typeof browser.HTMLCanvasElement.prototype.getContext;
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  document.body.innerHTML = html
    .match(/<body[^>]*>([\s\S]*?)<\/body>/i)![1]
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  localStorage.setItem("robot_audio", "off");
  server = await createServer({
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  for (const id of ["object_detection", "behavior_tree", "tf_puzzle", "image_processing"]) {
    factories.set(id, (await server.ssrLoadModule(`/src/stages/lesson/${id}.ts`)).default.build);
  }
  setLang = (await server.ssrLoadModule("/src/i18n/index.ts")).setLang;
  overlayPad = await server.ssrLoadModule("/src/lib/overlaypad.ts");
});

beforeEach(() => {
  setLang("en");
  messages = [];
  scheduled = [];
  clears = [];
  hud = [];
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  canvas.width = 800;
  canvas.height = 500;
  const noop = () => {};
  context = {
    canvas,
    ctx: canvasContext(canvas),
    keys: new Set<string>(),
    overlay: document.getElementById("stage-overlay")!,
    setStatus: noop,
    setHud: (lines: string[]) => {
      hud = lines;
    },
    showClear: (stars: number, text: string) => clears.push({ stars, text }),
    awardStars: noop,
    setTimeout: (callback: () => void) => scheduled.push(callback),
    shake: noop,
    crash: noop,
    publish: (topic: string, message: string) => messages.push({ topic, message }),
    sfx: new Proxy({}, { get: () => noop }),
    ghost: new Proxy({}, { get: () => noop }),
    getBestTime: () => undefined,
  } as unknown as GameContext;
});

afterEach(() => {
  stage?.dispose();
  stage = undefined;
});

after(async () => {
  await server?.close();
  await browser?.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function load(id: string): Stage {
  stage = factories.get(id)!();
  stage.init(context);
  return stage;
}

test("detection results match the published message, update units and reset", () => {
  const current = load("object_detection");
  const panel = document.querySelector<HTMLElement>(".object-detection-readout")!;
  assert.ok(panel);
  assert.equal(panel.querySelector('[data-value="threshold"]')!.textContent, "0.45");
  context.keys.add("w");
  current.update(0.11);
  const message = messages.findLast((entry) => entry.topic === "/obj_detection/objects")!.message;
  const expected = JSON.parse(message.slice(message.indexOf("{")));
  assert.deepEqual(JSON.parse(panel.querySelector("pre")!.textContent!), expected);
  assert.equal(
    panel.querySelectorAll("li:not(.object-detection-empty)").length,
    expected.objects.length,
  );
  assert.match(panel.querySelector('[data-value="linear"]')!.textContent!, /0\.55 m\/s/);
  assert.match(panel.querySelector('[data-value="angular"]')!.textContent!, /rad\/s/);
  const rows = [...panel.querySelectorAll("li:not(.object-detection-empty)")];
  expected.objects.forEach((object: { class: string; conf: number }, index: number) => {
    assert.equal(rows[index].querySelector("span")!.textContent, `${index + 1} ${object.class}`);
    assert.equal(rows[index].querySelector("strong")!.textContent, object.conf.toFixed(2));
  });
  current.reset();
  assert.equal(panel.querySelector('[data-value="linear"]')!.textContent, "0.00 m/s");
  assert.equal(panel.querySelector('[data-value="latency"]')!.textContent, "0.0 ms");
  assert.deepEqual(JSON.parse(panel.querySelector("pre")!.textContent!), { objects: [] });
});

test("detection JSON stays open across updates and language changes, then scene is restored", () => {
  const canvasWrap = document.getElementById("canvas-wrap")!;
  const originalParent = canvasWrap.parentElement;
  const current = load("object_detection");
  const panel = document.querySelector<HTMLElement>(".object-detection-readout")!;
  const details = panel.querySelector("details")!;
  details.open = true;
  details.querySelector("summary")!.focus();
  current.update(0.11);
  setLang("ja");
  assert.equal(details.open, true);
  assert.equal(document.activeElement, details.querySelector("summary"));
  assert.equal(panel.querySelector("h3")!.textContent, "検出結果");
  assert.ok(!canvasWrap.contains(panel), "Readout must not enlarge the sticky canvas wrapper");
  current.dispose();
  stage = undefined;
  assert.equal(canvasWrap.parentElement, originalParent);
  assert.equal(document.querySelector(".object-detection-view"), null);
  assert.equal(document.querySelector(".object-detection-readout"), null);
  setLang("en");
  assert.equal(
    panel.querySelector("h3")!.textContent,
    "検出結果",
    "Language listener must be disposed",
  );
});

function btStatus(node: string): string | undefined {
  return document.querySelector<HTMLElement>(`[data-bt-node="${node}"]`)?.dataset.status;
}
function btButton(id: string): HTMLButtonElement {
  return document.getElementById(`bt-${id}`) as HTMLButtonElement;
}
function btSelect(id: "root" | "direct"): HTMLSelectElement {
  return document.getElementById(`bt-${id}-type`) as HTMLSelectElement;
}
function setBtRule(id: "root" | "direct", rule: "sequence" | "fallback"): void {
  btSelect(id).value = rule;
  btSelect(id).dispatchEvent(new Event("change"));
}
function correctBtTree(): void {
  setBtRule("root", "fallback");
  setBtRule("direct", "sequence");
}
function latestBtEvent(): Record<string, unknown> {
  return JSON.parse(messages.findLast((entry) => entry.topic === "/bt/active_node")!.message);
}
function runBt(current: Stage): void {
  btButton("run").click();
  current.update(30);
}
function passedBt(scene: "open" | "blocked"): boolean {
  return btButton(`scene-${scene}`).dataset.passed === "true";
}

test("Behavior Tree exposes two labeled parent nodes and preserves edits during language changes", () => {
  load("behavior_tree");
  const panel = document.getElementById("bt-recovery-panel")!;
  assert.equal(panel.querySelectorAll("select").length, 2);
  assert.equal(panel.querySelectorAll("[data-bt-node]").length, 5);
  assert.equal(btSelect("root").value, "sequence");
  assert.equal(btSelect("direct").value, "fallback");
  for (const id of ["root", "direct"] as const) {
    assert.equal(btSelect(id).labels?.[0].htmlFor, btSelect(id).id);
    assert.equal(btSelect(id).options.length, 2);
    assert.ok(btSelect(id).getAttribute("aria-label"));
  }
  setBtRule("root", "fallback");
  btSelect("root").focus();
  const englishLabel = btSelect("root").getAttribute("aria-label");
  setLang("ja");
  assert.equal(document.activeElement?.id, "bt-root-type");
  assert.equal(btSelect("root").value, "fallback");
  assert.notEqual(btSelect("root").getAttribute("aria-label"), englishLabel);
});

test("Behavior Tree step reveals one decision and does not auto-advance until Run", () => {
  const current = load("behavior_tree");
  assert.equal(document.querySelectorAll(".bt-trace li").length, 0);
  btButton("step").click();
  assert.equal(document.querySelectorAll(".bt-trace li").length, 1);
  assert.equal(btStatus("root"), "RUNNING");
  assert.equal(btStatus("condition"), "IDLE");
  const firstEvent = latestBtEvent();
  const firstTime = document.querySelector(".bt-elapsed")!.textContent;
  current.update(30);
  assert.deepEqual(latestBtEvent(), firstEvent);
  assert.equal(document.querySelector(".bt-elapsed")!.textContent, firstTime);
  btButton("step").click();
  assert.equal(btStatus("direct"), "RUNNING");
  btButton("step").click();
  assert.equal(btStatus("condition"), "SUCCESS");
  assert.equal(btStatus("move"), "IDLE");
  assert.equal(latestBtEvent().arrived, false);
  assert.equal(scheduled.length, 0);
});

test("Behavior Tree trace attributes an advancing result to the child while its parent is still running", () => {
  load("behavior_tree");
  correctBtTree();
  for (let i = 0; i < 4; i++) btButton("step").click();
  assert.equal(btStatus("condition"), "SUCCESS");
  assert.equal(btStatus("direct"), "RUNNING");
  assert.equal(btStatus("root"), "RUNNING");
  assert.equal(btStatus("move"), "IDLE");
  const trace = document.querySelector(".bt-trace")!;
  assert.equal(trace.lastElementChild!.textContent, "Passage clear? · SUCCESS → Move direct");
  assert.doesNotMatch(trace.textContent!, /(?:Direct branch|Route selector) · SUCCESS/);
  setLang("ja");
  assert.equal(trace.lastElementChild!.textContent, "通路が空いている？ · SUCCESS → 直進する");
  assert.doesNotMatch(trace.textContent!, /(?:直進の枝|経路を選ぶ親) · SUCCESS/);
});

test("Behavior Tree explains failure after arrival as continued sequence evaluation in the blocked scene", () => {
  const current = load("behavior_tree");
  setBtRule("direct", "sequence");
  btButton("swap").click();
  btButton("scene-blocked").click();
  runBt(current);
  assert.equal(latestBtEvent().scenario, "blocked");
  assert.equal(latestBtEvent().arrived, true);
  assert.equal(btStatus("detour"), "SUCCESS");
  assert.equal(btStatus("condition"), "FAILURE");
  assert.equal(btStatus("root"), "FAILURE");
  const message = document.querySelector(".bt-message")!;
  assert.match(message.textContent!, /arrived.*Sequence continued.*condition failed/);
  assert.doesNotMatch(message.textContent!, /clear passage/);
  setLang("ja");
  assert.match(message.textContent!, /到着後もSequence.*条件不成立/);
  assert.doesNotMatch(message.textContent!, /空いている通路/);
  assert.equal(passedBt("blocked"), false);
  assert.equal(scheduled.length, 0);
});

test("Behavior Tree distinguishes a successful condition from achieving the navigation task", () => {
  const current = load("behavior_tree");
  setBtRule("root", "fallback");
  runBt(current);
  assert.equal(btStatus("condition"), "SUCCESS");
  assert.equal(btStatus("root"), "SUCCESS");
  assert.equal(btStatus("move"), "IDLE");
  assert.equal(btStatus("detour"), "IDLE");
  assert.equal(latestBtEvent().arrived, false);
  assert.equal(latestBtEvent().missionSuccess, false);
  assert.equal(latestBtEvent().active, null);
  assert.equal(passedBt("open"), false);
  assert.equal(scheduled.length, 0);
});

test("Behavior Tree must pass both scenarios with the same tree before awarding completion", () => {
  const current = load("behavior_tree");
  correctBtTree();
  runBt(current);
  assert.equal(btStatus("root"), "SUCCESS");
  assert.equal(btStatus("condition"), "SUCCESS");
  assert.equal(btStatus("move"), "SUCCESS");
  assert.equal(btStatus("detour"), "IDLE");
  assert.equal(passedBt("open"), true);
  assert.equal(passedBt("blocked"), false);
  assert.equal(scheduled.length, 0);
  btButton("scene-blocked").click();
  assert.equal(
    passedBt("open"),
    true,
    "changing the scenario preserves evidence for the same tree",
  );
  assert.equal(btStatus("root"), "IDLE");
  runBt(current);
  current.draw();
  assert.equal(btStatus("condition"), "FAILURE");
  assert.equal(btStatus("direct"), "FAILURE");
  assert.equal(btStatus("move"), "IDLE", "the false condition must prevent blocked movement");
  assert.equal(btStatus("detour"), "SUCCESS");
  assert.equal(btStatus("root"), "SUCCESS");
  assert.equal(passedBt("blocked"), true);
  assert.equal(latestBtEvent().missionSuccess, true);
  assert.equal(latestBtEvent().active, null);
  assert.match(messages.findLast((entry) => entry.topic === "/cmd_vel")!.message, /x:\s+0\.00/);
  assert.equal(scheduled.length, 1);
  scheduled[0]();
  assert.equal(clears.length, 1);
  assert.equal(clears[0].stars, 3);
  current.update(30);
  assert.equal(scheduled.length, 1);
});

test("Behavior Tree changing a parent or branch order invalidates previous scenario checks", () => {
  const current = load("behavior_tree");
  correctBtTree();
  runBt(current);
  btButton("scene-blocked").click();
  runBt(current);
  const completion = scheduled[0];
  setBtRule("direct", "fallback");
  assert.equal(passedBt("open"), false);
  assert.equal(passedBt("blocked"), false);
  assert.equal(btStatus("root"), "IDLE");
  completion();
  assert.equal(clears.length, 0);
  correctBtTree();
  btButton("scene-open").click();
  runBt(current);
  assert.equal(passedBt("open"), true);
  btButton("swap").click();
  assert.equal(document.getElementById("bt-recovery-panel")!.dataset.detourFirst, "true");
  assert.equal(passedBt("open"), false);
  runBt(current);
  assert.equal(latestBtEvent().arrived, true);
  assert.equal(btStatus("detour"), "SUCCESS");
  assert.equal(btStatus("condition"), "IDLE");
  assert.equal(
    latestBtEvent().missionSuccess,
    false,
    "detouring on a clear route does not meet this task",
  );
});

test("Behavior Tree pause freezes movement and reports zero velocity, then resumes the same action", () => {
  const current = load("behavior_tree");
  correctBtTree();
  btButton("run").click();
  current.update(3);
  assert.equal(latestBtEvent().active, "move");
  assert.equal(btStatus("move"), "RUNNING");
  assert.equal(btSelect("root").disabled, true);
  assert.equal(btButton("step").disabled, true);
  btButton("run").click();
  assert.equal(latestBtEvent().paused, true);
  assert.equal(btSelect("root").disabled, false);
  assert.match(messages.findLast((entry) => entry.topic === "/cmd_vel")!.message, /x:\s+0\.00/);
  const pausedTime = document.querySelector(".bt-elapsed")!.textContent;
  const pausedEvent = latestBtEvent();
  current.update(30);
  assert.equal(document.querySelector(".bt-elapsed")!.textContent, pausedTime);
  assert.deepEqual(latestBtEvent(), pausedEvent);
  btButton("run").click();
  current.update(30);
  assert.equal(passedBt("open"), true);
});

test("Behavior Tree language changes retain focus and execution; editing while paused starts fresh", async () => {
  const current = load("behavior_tree");
  await Promise.resolve();
  correctBtTree();
  btButton("run").click();
  current.update(3);
  btButton("run").focus();
  const before = latestBtEvent();
  setLang("ja");
  assert.equal(document.activeElement?.id, "bt-run");
  assert.equal(btStatus("move"), "RUNNING");
  assert.deepEqual(latestBtEvent(), before);
  assert.equal(btSelect("root").value, "fallback");
  btButton("run").click();
  btSelect("direct").focus();
  setLang("en");
  assert.equal(document.activeElement?.id, "bt-direct-type");
  setBtRule("direct", "fallback");
  assert.equal(btStatus("root"), "IDLE");
  assert.equal(document.querySelector(".bt-elapsed")!.textContent, "0.0 s");
  assert.equal(document.querySelectorAll(".bt-trace li").length, 0);
  assert.equal(document.activeElement?.id, "bt-direct-type");
});

test("Behavior Tree reset and disposal cancel pending completion and restore both shared overlays", () => {
  const wrap = document.getElementById("canvas-wrap")!;
  const completion = document.getElementById("clear-overlay")!;
  const wrapParent = wrap.parentNode;
  const wrapNext = wrap.nextSibling;
  const completionParent = completion.parentNode;
  const completionNext = completion.nextSibling;
  const current = load("behavior_tree");
  const panel = document.getElementById("bt-recovery-panel")!;
  assert.equal(context.canvas.height, 520);
  assert.equal(wrap.parentElement?.className, "bt-scene-mount");
  assert.equal(completion.parentElement === document.body, true);
  assert.equal(panel.contains(completion), false);
  correctBtTree();
  runBt(current);
  btButton("scene-blocked").click();
  runBt(current);
  const callback = scheduled[0];
  btButton("reset").click();
  callback();
  assert.equal(clears.length, 0);
  assert.equal(btStatus("root"), "IDLE");
  assert.equal(wrap.parentElement?.className, "bt-scene-mount");
  runBt(current);
  const afterRetry = scheduled[1];
  const oldTitle = panel.querySelector(".bt-scene-title")!.textContent;
  current.dispose();
  stage = undefined;
  afterRetry();
  assert.equal(clears.length, 0);
  assert.equal(wrap.parentNode === wrapParent, true);
  assert.equal(wrap.nextSibling === wrapNext, true);
  assert.equal(completion.parentNode === completionParent, true);
  assert.equal(completion.nextSibling === completionNext, true);
  assert.equal(context.canvas.height, 500);
  assert.equal(document.getElementById("bt-recovery-panel"), null);
  assert.equal(overlayPad.isOverlayPadActive(), false);
  setLang("ja");
  assert.equal(panel.querySelector(".bt-scene-title")!.textContent, oldTitle);
});

test("Behavior Tree re-entry restores a fresh tree and never duplicates the shared scene", () => {
  const wrap = document.getElementById("canvas-wrap")!;
  const parent = wrap.parentNode;
  let current = load("behavior_tree");
  correctBtTree();
  runBt(current);
  current.dispose();
  stage = undefined;
  current = load("behavior_tree");
  assert.equal(document.querySelectorAll("#canvas-wrap").length, 1);
  assert.equal(document.querySelectorAll("#clear-overlay").length, 1);
  assert.equal(document.querySelectorAll("#bt-recovery-panel").length, 1);
  assert.equal(btSelect("root").value, "sequence");
  assert.equal(btSelect("direct").value, "fallback");
  assert.equal(btStatus("root"), "IDLE");
  assert.equal(passedBt("open"), false);
  assert.equal(passedBt("blocked"), false);
  current.dispose();
  stage = undefined;
  assert.equal(wrap.parentNode === parent, true);
  assert.equal(
    [...parent!.childNodes].some(
      (node) => node.nodeType === 8 && node.nodeValue === "bt-scene-slot",
    ),
    false,
  );
});

test("Behavior Tree gamepad can edit both parents, step, run and pause without entering completion buttons", async () => {
  const current = load("behavior_tree");
  await Promise.resolve();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { axes: [0, 0], buttons } as unknown as Gamepad;
  const press = (index: number) => {
    buttons[index].pressed = true;
    overlayPad.pollOverlayPad(pad, () => {});
    buttons[index].pressed = false;
    overlayPad.pollOverlayPad(pad, () => {});
  };
  assert.equal(document.activeElement?.id, "bt-step");
  for (let i = 0; i < 5; i++) press(13);
  assert.equal(document.activeElement?.id, "bt-root-type");
  press(0);
  assert.equal(overlayPad.isOverlayListOpen(), true);
  press(13);
  press(0);
  assert.equal(btSelect("root").value, "fallback");
  press(13);
  assert.equal(document.activeElement?.id, "bt-direct-type");
  press(0);
  press(13);
  press(0);
  assert.equal(btSelect("direct").value, "sequence");
  press(13);
  assert.equal(document.activeElement?.id, "bt-swap");
  press(13);
  assert.equal(document.activeElement?.id, "bt-step");
  press(0);
  const stepEvent = latestBtEvent();
  current.update(30);
  assert.deepEqual(latestBtEvent(), stepEvent);
  press(13);
  assert.equal(document.activeElement?.id, "bt-run");
  press(0);
  current.update(3);
  assert.equal(btStatus("move"), "RUNNING");
  press(0);
  assert.equal(latestBtEvent().paused, true);
});

test("TF controls retain labels, update values and localize their instructions", () => {
  const current = load("tf_puzzle");
  const panel = document.getElementById("tf-puzzle-panel")!;
  const sliders = [...panel.querySelectorAll<HTMLInputElement>('input[type="range"]')];
  assert.equal(sliders.length, 3);
  sliders.forEach((slider) => assert.ok(slider.closest("label")));
  sliders[0].value = "12";
  sliders[0].dispatchEvent(new Event("input"));
  assert.equal(panel.querySelector(".slider-val")!.textContent, "12 px");
  setLang("ja");
  assert.match(panel.querySelector(".tf-puzzle-reminder")!.textContent!, /合わせよう/);
  current.reset();
  assert.equal(sliders[0].value, "0");
});

test("a long image-processing pipeline retains every block in flowing text and is cleaned up", () => {
  const current = load("image_processing");
  const addBlur = document.querySelector<HTMLButtonElement>('[data-add="gaussian_blur"]')!;
  assert.ok(addBlur);
  for (let i = 0; i < 12; i++) addBlur.click();
  current.draw();
  const summary = document.querySelector<HTMLElement>(".image-processing-pipeline")!;
  assert.equal(summary.textContent!.match(/gaussian_blur\(/g)?.length, 13);
  assert.match(summary.textContent!, /canny\(low=15, high=45\)/);
  assert.equal(summary.style.whiteSpace, "pre-wrap");
  assert.equal(summary.style.overflowWrap, "anywhere");
  assert.ok(!document.getElementById("canvas-wrap")!.contains(summary));
  current.dispose();
  stage = undefined;
  assert.equal(document.querySelector(".image-processing-pipeline"), null);
});
