// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// Verify readable results, labels and lifecycle with the real stage modules.
// Canvas pixels and responsive layout still require browser visual review.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let stage: Stage | undefined;
let context: GameContext;
let setLang: (lang: "ja" | "en") => void;
let overlayPad: typeof import("../src/lib/overlaypad");
const factories = new Map<string, () => Stage>();
let messages: Array<{ topic: string; message: string }> = [];
let scheduled: Array<() => void> = [];
let clears: Array<{ stars: number; text: string }> = [];
let hud: string[] = [];
let cameraWrites = 0;
const edgeMasks = new Set<ImageData>();
const edgePreviewPixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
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
        if (key === "putImageData")
          return (image: ImageData) => {
            if (canvas.hasAttribute("data-edge-preview"))
              edgePreviewPixels.set(canvas, new Uint8ClampedArray(image.data));
            else if (!canvas.isConnected && canvas.width === 200 && canvas.height === 150)
              cameraWrites++;
            else if (canvas.id === "game" && image.width === 200 && image.height === 150)
              edgeMasks.add(image);
          };
        if (key === "measureText") return (text: string) => ({ width: text.length * 7 });
        if (String(key).endsWith("Gradient")) return () => ({ addColorStop() {} });
        return () => {};
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(SHELL_GLOBALS);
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
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  for (const id of [
    "object_detection",
    "localization_mission",
    "mapping_mission",
    "behavior_tree",
    "tf_puzzle",
    "image_processing",
    "edge_detection",
  ]) {
    factories.set(id, (await server.ssrLoadModule(`/src/stages/lesson/${id}.ts`)).default.build);
  }
  setLang = (await server.ssrLoadModule("/src/i18n/index.ts")).setLang;
  overlayPad = await server.ssrLoadModule("/src/lib/overlaypad.ts");
});

beforeEach(() => {
  setLang("en");
  cameraWrites = 0;
  edgeMasks.clear();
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
  await browser?.dispose(server);
});

function load(id: string): Stage {
  stage = factories.get(id)!();
  stage.init(context);
  return stage;
}

test("the map clock waits for input and a retry restores the reading period", () => {
  const current = load("mapping_mission");
  for (let i = 0; i < 100; i++) current.update(0.05);
  assert.ok(hud.some((s) => s.startsWith("time:    0.0s")));
  context.keys.add("a");
  current.update(0.1);
  context.keys.clear();
  current.update(0.1);
  assert.ok(hud.some((s) => s.startsWith("time:    0.2s")));
  current.reset();
  current.update(0.1);
  assert.ok(hud.some((s) => s.startsWith("time:    0.0s")));
});

test("map progress counts only explorable cells and restores the count on reset", () => {
  const current = load("mapping_mission");
  const labels: string[] = [];
  context.ctx.fillText = (text) => {
    labels.push(text);
  };
  current.update(0.1);
  const total = Number(hud.join(" ").match(/0 \/ (\d+) cells/)?.[1]);
  assert.ok(total > 0);
  assert.ok(hud.join(" ").includes(`${total} cells left`));
  context.keys.add("w");
  for (let i = 0; i < 10; i++) current.update(0.05);
  context.keys.clear();
  const seen = Number(hud.join(" ").match(/\((\d+) \/ \d+ cells/)?.[1]);
  assert.ok(seen > 0 && seen < total);
  current.draw();
  assert.ok(labels.includes(`${total - seen} cells left`));
  assert.ok(!labels.includes("100%"));
  setLang("ja");
  current.reset();
  current.update(0.1);
  assert.ok(hud.join(" ").includes(`残り${total}マス`));
});

test("localization needs a discriminating scan, and grades the whole hold", () => {
  const current = load("localization_mission");
  context.awardStars = (stars, text) => {
    clears.push({ stars, text });
  };
  function move(key: string, frames: number) {
    if (key) context.keys.add(key);
    for (let i = 0; i < frames; i++) current.update(1 / 60);
    context.keys.clear();
  }
  move("d", 720);
  assert.equal(clears.length, 0, "spinning in place cannot identify a room");
  for (const [approach, frames, stars] of [
    [107, 0, 1],
    [82, 9, 2],
    [82, 0, 3],
  ]) {
    current.reset();
    move("a", 43);
    move("w", approach);
    move("d", 43);
    move("w", frames);
    move("", 120);
    assert.equal(clears.length, stars);
    assert.equal(clears.at(-1)?.stars, stars);
    assert.match(clears.at(-1)!.text, /Peak error during hold/);
  }
});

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
    assert.equal(
      rows[index].querySelector("span")!.textContent,
      `${index + 1} ${object.class}${object.class === "chair" ? " (false)" : ""}`,
    );
    assert.equal(rows[index].querySelector("strong")!.textContent, object.conf.toFixed(2));
  });
  current.reset();
  assert.equal(panel.querySelector('[data-value="linear"]')!.textContent, "0.00 m/s");
  assert.equal(panel.querySelector('[data-value="latency"]')!.textContent, "0.0 ms");
  assert.deepEqual(JSON.parse(panel.querySelector("pre")!.textContent!), { objects: [] });
});

test("L17 renders just the last pre-step camera pose after batched updates", () => {
  const current = load("object_detection");
  current.draw();
  assert.equal(cameraWrites, 1);
  context.keys.add("d");
  current.update(1 / 60);
  current.draw();
  assert.equal(cameraWrites, 1, "the first detection frame still uses the initial pose");
  for (let i = 0; i < 6; i++) current.update(1 / 60);
  assert.equal(cameraWrites, 1);
  assert.ok(messages.some(({ topic }) => topic === "/obj_detection/objects"));
  current.draw();
  assert.equal(cameraWrites, 2);
  context.keys.clear();
  current.update(1 / 60);
  current.draw();
  assert.equal(cameraWrites, 3, "the final movement step is now visible");
  current.update(0.11);
  current.draw();
  assert.equal(cameraWrites, 3, "the stationary frame is reused");
  current.reset();
  current.draw();
  assert.equal(cameraWrites, 4, "reset restores the start view before any new input");
});

test("L17 keeps unchanged results in the DOM while publishing each message", () => {
  const current = load("object_detection");
  const panel = document.querySelector(".object-detection-readout")!;
  current.update(0.11);
  const row = panel.querySelector("li")!;
  const json = panel.querySelector("pre")!.firstChild;
  const metric = panel.querySelector('[data-value="threshold"]')!.firstChild;
  assert.match(panel.querySelector("ul")!.textContent!, /chair \(false\)/);
  current.update(0.11);
  assert.equal(messages.filter(({ topic }) => topic === "/obj_detection/objects").length, 2);
  assert.equal(panel.querySelector("li"), row);
  assert.equal(panel.querySelector("pre")!.firstChild, json);
  assert.equal(panel.querySelector('[data-value="threshold"]')!.firstChild, metric);
  setLang("ja");
  assert.match(panel.querySelector("ul")!.textContent!, /chair（誤検出）/);
});

test("L17 requires a same-model threshold comparison with a real target left", () => {
  const current = load("object_detection");
  const panel = document.querySelector(".object-detection-readout")!;
  const value = (key: string) => panel.querySelector('[data-value="' + key + '"]')!.textContent;
  function set(index: number, v: number) {
    const slider = document.querySelectorAll<HTMLInputElement>("#be-program input")[index];
    slider.value = String(v);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    current.update(0.11);
  }
  set(1, 0);
  assert.equal(value("clean"), "0 / 5");
  set(0, 4);
  set(1, 1);
  assert.equal(value("comparison"), "Pending", "discarding all boxes is not a comparison");
  context.keys.add("w");
  set(1, 0);
  context.keys.clear();
  set(1, 0.6);
  assert.equal(value("comparison"), "Pending", "the camera moved");
  set(1, 0);
  set(1, 0.6);
  assert.equal(value("comparison"), "OK");
  assert.notEqual(value("clean"), "0 / 5");
  current.reset();
  assert.equal(value("comparison"), "Pending");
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
  document.querySelector<HTMLDetailsElement>("#guided-quiz")!.open = true;
  document.getElementById("guided-quiz-1-c")!.click();
  document.getElementById("guided-quiz-2-a")!.click();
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
  current.reset();
  assert.match(document.querySelector("#guided-quiz summary")!.textContent!, /0\/2/);
});

for (const predictions of [0, 1]) {
  test(`Behavior Tree completes with ${predictions} correct predictions`, () => {
    const current = load("behavior_tree");
    if (predictions) {
      document.querySelector<HTMLDetailsElement>("#guided-quiz")!.open = true;
      document.getElementById("guided-quiz-2-a")!.click();
    }
    correctBtTree();
    runBt(current);
    btButton("scene-blocked").click();
    runBt(current);
    assert.equal(scheduled.length, 1);
    scheduled[0]();
    assert.equal(clears[0].stars, 1 + predictions);
  });
}

test("Behavior Tree changing a parent or branch order invalidates previous scenario checks", () => {
  const current = load("behavior_tree");
  document.querySelector<HTMLDetailsElement>("#guided-quiz")!.open = true;
  document.getElementById("guided-quiz-1-a")!.click();
  const answer = document.getElementById("guided-quiz-1-c")!;
  correctBtTree();
  runBt(current);
  btButton("scene-blocked").click();
  runBt(current);
  const completion = scheduled[0];
  assert.equal(answer.getAttribute("aria-disabled"), "true");
  setBtRule("direct", "fallback");
  assert.equal(answer.getAttribute("aria-disabled"), "false");
  answer.click();
  document.getElementById("guided-quiz-2-a")!.click();
  assert.match(document.querySelector("#guided-quiz summary")!.textContent!, /2\/2.*★2/);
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
  assert.equal(passedBt("open"), false);
  assert.equal(passedBt("blocked"), false);
  runBt(current);
  assert.equal(scheduled.length, 1, "a fresh attempt needs both scenarios again");
  btButton("scene-open").click();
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
  assert.match(panel.querySelector(".tf-puzzle-reminder")!.textContent!, /壁から5px以内/);
  current.reset();
  assert.equal(sliders[0].value, "0");
});

test("TF explains partial matches before auto-clear and locks a perfect match immediately", () => {
  const current = load("tf_puzzle");
  const sliders = document.querySelectorAll<HTMLInputElement>("#tf-puzzle-panel input");
  const progress = document.querySelector<HTMLElement>("#lesson-star-target .lesson-progress")!;
  const adjust = (i: number, value: number) => {
    sliders[i].value = String(value);
    sliders[i].dispatchEvent(new Event("input"));
  };
  assert.match(progress.textContent!, /95%.*1 s/);
  adjust(0, 11);
  adjust(1, 8);
  adjust(2, -24);
  current.update(0.75);
  assert.match(progress.textContent!, /95\.5%.*Unmatched 3\/67.*★1/);
  adjust(0, 12);
  current.update(0.75);
  assert.equal(scheduled.length, 0, "a slider edit restarts the one-second hold");
  assert.match(progress.textContent!, /97\.0%.*Unmatched 2\/67.*★2/);
  setLang("ja");
  assert.match(progress.textContent!, /あと2点で★3.*1秒.*★2で確定/);
  current.update(0.25);
  scheduled.shift()!();
  assert.equal(clears[0].stars, 2);
  assert.match(progress.textContent!, /★2でクリア/);

  current.reset();
  assert.match(progress.textContent!, /95%以上.*1秒/);
  adjust(0, 14);
  adjust(1, 8);
  adjust(2, -22);
  current.update(0.01);
  scheduled.shift()!();
  assert.equal(clears[1].stars, 3);
  assert.match(progress.textContent!, /100\.0%.*★3でクリア/);
  assert.ok(hud.some((line) => line.includes("100.0%") && line.includes("★3 100%")));
  current.dispose();
  stage = undefined;
  assert.equal(progress.isConnected, false);
});

function imagePanel(): HTMLElement {
  const panel = document.getElementById("image-basics-lab");
  assert.ok(panel);
  return panel;
}

function imageMode(mode: "pixels" | "rgb" | "gray" | "noise"): void {
  imagePanel().querySelector<HTMLButtonElement>(`[data-mode="${mode}"]`)!.click();
}

function imageStrength(strength: number): void {
  imagePanel().querySelector<HTMLButtonElement>(`[data-strength="${strength}"]`)!.click();
}

function latestImageResult(): {
  mode: string;
  sigma: number;
  pixel: [number, number];
  before: number[];
  after: number[];
  compared: { weak: boolean; strong: boolean };
} {
  const message = messages.findLast((entry) => entry.topic === "/image_processing/result")!.message;
  const payload = JSON.parse(message.replace(/^std_msgs\/msg\/String\s+data:\s*/, ""));
  return typeof payload === "string" ? JSON.parse(payload) : payload;
}

test("image basics introduces pixels before RGB, localizes and restores the normal stage layout", () => {
  const wrap = document.getElementById("canvas-wrap")!;
  const oldDisplay = wrap.style.display;
  const parent = wrap.parentElement;
  const current = load("image_processing");
  assert.equal(wrap.style.display, "none");
  assert.equal(document.getElementById("block-editor")!.style.display, "none");
  assert.equal(imagePanel().querySelectorAll("[data-mode]").length, 4);
  assert.match(imagePanel().textContent!, /pixel/i);
  const introduction = () =>
    [...imagePanel().querySelectorAll(".ib-intro, .ib-explanation")]
      .map((element) => element.textContent)
      .join(" ");
  assert.doesNotMatch(introduction(), /RGB|Red.*Green.*Blue/);
  assert.doesNotMatch(imagePanel().textContent!, /F1|Canny/);
  assert.ok(
    !wrap.contains(imagePanel()),
    "The lesson controls must remain visible outside the hidden canvas",
  );
  setLang("ja");
  assert.match(imagePanel().textContent!, /画素/);
  assert.doesNotMatch(introduction(), /RGB/);
  setLang("en");
  assert.match(imagePanel().textContent!, /pixel/i);
  assert.equal(document.querySelectorAll("#image-basics-lab").length, 1);
  current.dispose();
  stage = undefined;
  assert.equal(document.getElementById("image-basics-lab"), null);
  assert.equal(wrap.style.display, oldDisplay);
  assert.equal(wrap.parentElement, parent);
  setLang("ja");
  assert.equal(
    document.getElementById("image-basics-lab"),
    null,
    "Disposed listeners must not recreate the lesson",
  );
});

test("RGB sliders and colour presets change the created colour without rewriting the source", () => {
  load("image_processing");
  imageMode("rgb");
  assert.match(imagePanel().textContent!, /RGB/);
  assert.match(imagePanel().textContent!, /Red/);
  assert.match(imagePanel().textContent!, /Green/);
  assert.match(imagePanel().textContent!, /Blue/);
  const source = latestImageResult().before;
  const channels = ["r", "g", "b"].map((channel) =>
    imagePanel().querySelector<HTMLInputElement>(`#image-${channel}`)!,
  );
  for (const slider of channels) {
    assert.ok(slider);
    assert.equal(slider.type, "range");
    assert.equal(slider.min, "0");
    assert.equal(slider.max, "255");
    assert.equal(slider.step, "1");
    assert.ok(imagePanel().querySelector(`label[for="${slider.id}"]`));
  }
  const preset = (name: string) =>
    imagePanel().querySelector<HTMLButtonElement>(`[data-color="${name}"]`)!.click();
  preset("black");
  assert.deepEqual(latestImageResult().after, [0, 0, 0]);
  channels[0].value = "255";
  channels[0].dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual(latestImageResult().after, [255, 0, 0]);
  channels[1].value = "255";
  channels[1].dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual(latestImageResult().after, [255, 255, 0]);
  preset("white");
  assert.deepEqual(latestImageResult().after, [255, 255, 255]);
  assert.deepEqual(
    channels.map((slider) => slider.valueAsNumber),
    [255, 255, 255],
  );
  preset("yellow");
  assert.deepEqual(latestImageResult().after, [255, 255, 0]);
  assert.deepEqual(latestImageResult().before, source);
  imageMode("gray");
  assert.equal(imagePanel().querySelector<HTMLElement>(".ib-gray-example")!.hidden, false);
  assert.match(imagePanel().querySelector("[data-made-gray-value]")!.textContent!, /225/);
  assert.equal(
    imagePanel()
      .querySelector<HTMLElement>("[data-made-colour]")!
      .style.background.replace(/\s/g, ""),
    "rgb(255,255,0)",
  );
  assert.equal(
    imagePanel()
      .querySelector<HTMLElement>("[data-made-gray]")!
      .style.background.replace(/\s/g, ""),
    "rgb(225,225,225)",
  );
  imageMode("pixels");
  assert.deepEqual(latestImageResult().before, source);
  assert.deepEqual(latestImageResult().after, source);
});

test("created RGB colour and focused control survive language changes and returning from grayscale", () => {
  load("image_processing");
  imageMode("rgb");
  for (const [channel, value] of [
    ["r", 35],
    ["g", 128],
    ["b", 220],
  ] as const) {
    const slider = imagePanel().querySelector<HTMLInputElement>(`#image-${channel}`)!;
    slider.value = String(value);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }
  imagePanel().querySelector<HTMLInputElement>("#image-g")!.focus();
  const sample = latestImageResult();
  setLang("ja");
  assert.equal(imagePanel().dataset.mode, "rgb");
  assert.equal(document.activeElement?.id, "image-g");
  assert.match(imagePanel().textContent!, /赤/);
  for (const [channel, value] of [
    ["r", 35],
    ["g", 128],
    ["b", 220],
  ] as const) {
    assert.equal(
      imagePanel().querySelector<HTMLInputElement>(`#image-${channel}`)!.valueAsNumber,
      value,
    );
  }
  imageMode("gray");
  imageMode("rgb");
  assert.deepEqual(latestImageResult().before, sample.before);
  assert.deepEqual(latestImageResult().after, [35, 128, 220]);
  setLang("en");
  assert.equal(imagePanel().querySelector<HTMLInputElement>("#image-b")!.valueAsNumber, 220);
  assert.equal(document.querySelectorAll("#image-basics-lab").length, 1);
});

test("image basics compares smoothing strengths against a fixed input and keeps the slider in sync", () => {
  const current = load("image_processing");
  imageMode("noise");
  const slider = imagePanel().querySelector<HTMLInputElement>("#image-smoothing")!;
  assert.equal(slider.min, "0");
  assert.equal(slider.max, "3");
  assert.equal(slider.step, "0.1");
  imageStrength(0);
  const unfiltered = latestImageResult();
  assert.equal(unfiltered.mode, "noise");
  assert.deepEqual(unfiltered.before, unfiltered.after);
  imageStrength(1);
  assert.equal(slider.valueAsNumber, 1);
  const weak = latestImageResult();
  imageStrength(3);
  assert.equal(slider.valueAsNumber, 3);
  const strong = latestImageResult();
  assert.deepEqual(weak.before, unfiltered.before);
  assert.deepEqual(strong.before, unfiltered.before);
  assert.equal(strong.sigma, 3);
  assert.deepEqual(strong.compared, { weak: true, strong: true });
  imageStrength(1);
  assert.deepEqual(latestImageResult().after, weak.after);
  slider.value = "1.7";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(latestImageResult().sigma, 1.7);
  current.draw();
  current.dispose();
  stage = undefined;
  current.init(context);
  stage = current;
  imageMode("noise");
  imageStrength(0);
  assert.deepEqual(latestImageResult().before, unfiltered.before);
});

test("image basics requires all four views and both smoothing comparisons before finishing", () => {
  const current = load("image_processing");
  const finish = () => imagePanel().querySelector<HTMLButtonElement>("#image-finish")!;
  assert.equal(finish().disabled, true);
  imageMode("noise");
  imageStrength(1);
  imageStrength(3);
  assert.equal(finish().disabled, true, "A noise comparison alone does not cover grayscale");
  imageMode("gray");
  imageMode("noise");
  assert.equal(finish().disabled, true, "The RGB introduction must also have been visited");
  imageMode("rgb");
  const unchanged = imagePanel().querySelector<HTMLInputElement>("#image-r")!;
  unchanged.dispatchEvent(new Event("input"));
  imageMode("noise");
  assert.equal(finish().disabled, true, "visiting RGB without changing the colour is insufficient");
  assert.match(imagePanel().querySelector(".ib-progress")!.textContent!, /RGB/);
  imageMode("rgb");
  unchanged.value = "128";
  unchanged.dispatchEvent(new Event("input"));
  imageMode("noise");
  assert.equal(finish().disabled, false);
  finish().click();
  finish().click();
  for (const callback of scheduled.splice(0)) callback();
  assert.equal(clears.length, 1);
  assert.doesNotMatch(clears[0].text, /F1|Canny/);
  assert.equal(clears[0].stars, 1);
  current.reset();
  assert.equal(finish().disabled, true);
  assert.deepEqual(latestImageResult().compared, { weak: false, strong: false });
});

test("image basics scores predictions without bypassing the smoothing comparison", () => {
  const current = load("image_processing");
  for (const predictions of [2, 1]) {
    current.reset();
    document.querySelector<HTMLDetailsElement>("#guided-quiz")!.open = true;
    document.getElementById("guided-quiz-1-a")!.click();
    if (predictions === 2) document.getElementById("guided-quiz-2-c")!.click();
    const finish = imagePanel().querySelector<HTMLButtonElement>("#image-finish")!;
    imageMode("rgb");
    imagePanel().querySelector<HTMLButtonElement>('[data-color="yellow"]')!.click();
    imageMode("gray");
    imageMode("noise");
    imageStrength(1);
    assert.equal(finish.disabled, true);
    imageStrength(3);
    assert.equal(finish.disabled, false);
    finish.click();
    assert.deepEqual(
      clears.splice(0).map((clear) => clear.stars),
      [1 + predictions],
    );
  }
});

test("image basics supports keyboard pixel inspection without moving to another view", () => {
  const current = load("image_processing");
  const canvas = imagePanel().querySelector<HTMLCanvasElement>('canvas[data-image="before"]')!;
  assert.ok(canvas);
  canvas.focus();
  const before = latestImageResult();
  canvas.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
  );
  current.update(0.1);
  assert.equal(latestImageResult().pixel[0], before.pixel[0] + 1);
  assert.equal(latestImageResult().pixel[1], before.pixel[1]);
  assert.equal(latestImageResult().mode, "pixels");
  canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true }));
  current.update(0.1);
  assert.deepEqual(latestImageResult().pixel, before.pixel);
});

test("image basics maps touch positions and the magnified grid to the selected pixel", () => {
  load("image_processing");
  const before = imagePanel().querySelector<HTMLCanvasElement>('canvas[data-image="before"]')!;
  const after = imagePanel().querySelector<HTMLCanvasElement>('canvas[data-image="after"]')!;
  for (const canvas of [before, after]) {
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 220, 160);
  }
  before.dispatchEvent(
    new browser.PointerEvent("pointerdown", {
      pointerType: "touch",
      clientX: 40,
      clientY: 60,
      bubbles: true,
    }),
  );
  assert.deepEqual(latestImageResult().pixel, [40, 60]);
  // The view is scaled to half its drawing dimensions; this is the next cell to the right.
  after.dispatchEvent(
    new browser.PointerEvent("pointerdown", {
      pointerType: "touch",
      clientX: 125,
      clientY: 80,
      bubbles: true,
    }),
  );
  assert.deepEqual(latestImageResult().pixel, [41, 60]);
  before.dispatchEvent(
    new browser.PointerEvent("pointerdown", {
      pointerType: "touch",
      clientX: 0,
      clientY: 0,
      bubbles: true,
    }),
  );
  before.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  assert.deepEqual(latestImageResult().pixel, [0, 0], "Pixel inspection stays inside the image");
});

test("image basics permits gamepad pixel inspection while its controls remain navigable", () => {
  const current = load("image_processing");
  const pad = {
    id: "image-basics-test-pad",
    index: 0,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 1, -1],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  } as unknown as Gamepad;
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  try {
    const before = latestImageResult();
    current.update(0.1);
    assert.deepEqual(latestImageResult().pixel, [before.pixel[0] + 1, before.pixel[1] - 1]);
    assert.equal(overlayPad.isOverlayPadActive(), true);
  } finally {
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  }
});

function edgePanel(): HTMLElement {
  const panel = document.getElementById("edge-controls");
  assert.ok(panel);
  return panel;
}

function edgeControl<T extends HTMLElement = HTMLButtonElement>(selector: string): T {
  const control = edgePanel().querySelector<T>(selector);
  assert.ok(control, selector);
  return control;
}

function edgeImageSummary(): {
  frame: number;
  frozen: boolean;
  sigma: number;
  low: number;
  high: number;
} {
  const message = messages.findLast((entry) => entry.topic === "/image_raw")?.message;
  assert.ok(message);
  const match = /frame:(\d+) frozen:(true|false) sigma:([\d.]+) low:(\d+) high:(\d+)/.exec(message);
  assert.ok(match, message);
  return {
    frame: Number(match[1]),
    frozen: match[2] === "true",
    sigma: Number(match[3]),
    low: Number(match[4]),
    high: Number(match[5]),
  };
}

function edgeVelocity(): string {
  const message = messages.findLast((entry) => entry.topic === "/cmd_vel")?.message;
  assert.ok(message);
  return message;
}

function edgeObservation(): string[] {
  return hud.filter((line) => /^(time|pose|targets):/.test(line));
}

test("edge samples reuse a stationary image but keep the live sensor clock running", () => {
  const current = load("edge_detection");
  current.update(0.11);
  current.draw();
  const first = edgeImageSummary().frame;
  for (let i = 0; i < 12; i++) {
    current.update(1 / 60);
    current.draw();
  }
  assert.ok(edgeImageSummary().frame > first);
  assert.equal(cameraWrites, 1);
  assert.equal(edgeMasks.size, 1);

  edgeControl('[data-edge-preset="fine"]').click();
  current.update(0.11);
  current.draw();
  assert.equal(edgeImageSummary().low, 15);
  assert.equal(cameraWrites, 1, "threshold changes reuse the sensor pixels");
  assert.equal(edgeMasks.size, 1);
  current.reset();
  assert.equal(cameraWrites, 2, "a fresh run invalidates the camera");
});

test("a visible edge target still gets each physics sample between draws", () => {
  const current = load("edge_detection");
  edgeControl('[data-edge-preset="selective"]').click();
  // RED stays in view as the robot moves a few pixels toward it.
  context.keys.add("w");
  for (let i = 0; i < 3; i++) current.update(1 / 60);
  assert.equal(cameraWrites, 3, "the first sample reuses the reset frame");
  current.draw();
  assert.equal(cameraWrites, 3, "drawing reuses the latest scored image");
});

test("edge rendering skips intermediate views when no target needs scoring", () => {
  const current = load("edge_detection");
  context.keys.add("d");
  // Turn from the start toward the empty left wall.
  current.update(Math.PI / 3.2);
  for (let i = 0; i < 3; i++) current.update(1 / 60);
  const beforeDraw = cameraWrites;
  current.draw();
  assert.equal(beforeDraw, 1, "no target requires an intermediate image");
  assert.equal(cameraWrites, 2);
  current.draw();
  assert.equal(cameraWrites, 2);
  edgeControl("#edge-freeze").click();
  const frozen = cameraWrites;
  edgeControl('[data-edge-preset="selective"]').click();
  current.update(0.11);
  current.draw();
  assert.equal(cameraWrites, frozen);
  assert.ok(hud.some((line) => line.includes("compare: OK")));
});

test("edge lesson introduces brightness changes with usable defaults and optional numeric controls", () => {
  const current = load("edge_detection");
  assert.equal(document.getElementById("block-editor")!.style.display, "none");
  assert.equal(edgePanel().querySelectorAll("[data-edge-preset]").length, 3);
  assert.equal(edgeControl('[data-edge-preset="standard"]').getAttribute("aria-pressed"), "true");
  assert.equal(edgeControl("#edge-details").hidden, true);
  assert.equal(edgeControl("#edge-details-toggle").getAttribute("aria-expanded"), "false");
  assert.match(edgeControl(".ec-connection").textContent!, /L15/);
  assert.match(edgeControl(".ec-connection").textContent!, /brightness.*edges/i);
  assert.doesNotMatch(edgeControl(".ec-connection").textContent!, /Canny|low|high/);
  assert.equal(overlayPad.isOverlayPadAvailable(), true);
  assert.equal(overlayPad.isOverlayPadActive(), false);
  context.keys.add("w");
  current.update(0.11);
  assert.match(edgeVelocity(), /linear\.x:0\.55/);
  assert.deepEqual(
    { ...edgeImageSummary(), frame: 0 },
    { frame: 0, frozen: false, sigma: 1, low: 35, high: 90 },
  );
});

test("edge presets compare the same frozen image without changing smoothing", () => {
  const current = load("edge_detection");
  const slider = edgeControl<HTMLInputElement>("#edge-sigma");
  slider.value = "1.7";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  edgeControl("#edge-freeze").click();
  current.update(0.11);
  const frame = edgeImageSummary().frame;
  const canvas = edgeControl<HTMLCanvasElement>('[data-edge-preview="input"]');
  const pixels = edgePreviewPixels.get(canvas);
  assert.ok(pixels && pixels.some((value, index) => index % 4 !== 3 && value > 0));
  assert.equal(edgeControl(".ec-preview").hidden, false);
  assert.equal(document.getElementById("canvas-wrap")!.style.display, "none");
  for (const [preset, low, high] of [
    ["fine", 15, 35],
    ["selective", 100, 220],
    ["standard", 35, 90],
  ] as const) {
    edgeControl(`[data-edge-preset="${preset}"]`).click();
    current.update(0.11);
    assert.deepEqual(edgeImageSummary(), { frame, frozen: true, sigma: 1.7, low, high });
    assert.equal(slider.valueAsNumber, 1.7);
    assert.equal(edgeControl<HTMLInputElement>("#edge-low").valueAsNumber, low);
    assert.equal(edgeControl<HTMLInputElement>("#edge-high").valueAsNumber, high);
    assert.deepEqual(
      edgePreviewPixels.get(canvas),
      pixels,
      "Only the detection criterion changes, not the camera frame or preprocessing",
    );
    assert.equal(edgePanel().querySelectorAll('[data-edge-preset][aria-pressed="true"]').length, 1);
  }
});

test("fixed-frame comparison pauses movement, mission time and target capture until released", () => {
  const current = load("edge_detection");
  context.keys.add("w");
  current.update(0.11);
  edgeControl("#edge-freeze").click();
  current.update(0.11);
  const frozenFrame = edgeImageSummary().frame;
  const observation = edgeObservation();
  assert.equal(observation.length, 3);
  const captures = messages.filter((entry) => entry.topic === "/scan_target").length;
  for (const preset of ["fine", "selective", "standard"]) {
    edgeControl(`[data-edge-preset="${preset}"]`).click();
    current.update(0.5);
    assert.equal(edgeImageSummary().frame, frozenFrame);
    assert.deepEqual(edgeObservation(), observation);
    assert.match(edgeVelocity(), /linear\.x:0\.00 angular\.z:0\.00/);
    assert.equal(messages.filter((entry) => entry.topic === "/scan_target").length, captures);
  }
  edgeControl("#edge-freeze").click();
  current.update(0.11);
  assert.equal(edgeImageSummary().frozen, false);
  assert.ok(edgeImageSummary().frame > frozenFrame);
  assert.match(
    edgeVelocity(),
    /linear\.x:0\.00/,
    "Holding a drive key while unfreezing must not launch the robot",
  );
  context.keys.clear();
  current.update(0.11);
  context.keys.add("w");
  current.update(0.11);
  assert.match(edgeVelocity(), /linear\.x:0\.55/);
});

test("edge detail sliders retain valid threshold ordering and controls survive language changes", () => {
  const current = load("edge_detection");
  const panel = edgePanel();
  edgeControl("#edge-details-toggle").click();
  const low = edgeControl<HTMLInputElement>("#edge-low");
  const high = edgeControl<HTMLInputElement>("#edge-high");
  assert.equal(low.type, "range");
  assert.equal(high.type, "range");
  low.value = "1000";
  low.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(low.valueAsNumber, 89);
  high.value = "1";
  high.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(high.valueAsNumber, 90);
  assert.equal(low.max, String(high.valueAsNumber - 1));
  assert.equal(high.min, String(low.valueAsNumber + 1));
  assert.equal(edgePanel().querySelectorAll('[data-edge-preset][aria-pressed="true"]').length, 0);
  edgeControl("#edge-freeze").click();
  low.focus();
  setLang("ja");
  assert.equal(edgePanel(), panel, "Language refresh must not recreate controls or lose focus");
  assert.equal(document.activeElement, low);
  assert.equal(edgeControl("#edge-details").hidden, false);
  assert.equal(edgeControl("#edge-details-toggle").getAttribute("aria-expanded"), "true");
  assert.match(edgeControl("#edge-freeze").textContent!, /走行に戻る/);
  assert.match(edgeControl(".ec-threshold-explanation").textContent!, /明るさ自体ではなく/);
  current.update(0.11);
  assert.deepEqual(
    { ...edgeImageSummary(), frame: 0 },
    { frame: 0, frozen: true, sigma: 1, low: 89, high: 90 },
  );
  setLang("en");
  assert.match(
    edgeControl(".ec-threshold-explanation").textContent!,
    /not to pixel brightness itself/,
  );
});

test("edge settings capture keyboard and gamepad adjustment without driving", () => {
  const current = load("edge_detection");
  context.keys.add("w");
  edgeControl<HTMLInputElement>("#edge-sigma").focus();
  current.update(0.11);
  assert.match(edgeVelocity(), /linear\.x:0\.00/);
  (document.activeElement as HTMLElement).blur();
  overlayPad.activateOverlayPad();
  assert.equal(overlayPad.isOverlayPadActive(), true);
  current.update(0.11);
  assert.match(edgeVelocity(), /linear\.x:0\.00/);
  overlayPad.deactivateOverlayPad();
  current.update(0.11);
  assert.match(edgeVelocity(), /linear\.x:0\.55/);
});

test("edge reset resumes live comparison with settings retained and disposal restores layout", () => {
  const wrap = document.getElementById("canvas-wrap")!;
  const oldDisplay = wrap.style.display;
  const current = load("edge_detection");
  edgeControl('[data-edge-preset="selective"]').click();
  const sigma = edgeControl<HTMLInputElement>("#edge-sigma");
  sigma.value = "2.3";
  sigma.dispatchEvent(new Event("input", { bubbles: true }));
  edgeControl("#edge-freeze").click();
  current.reset();
  current.update(0.11);
  assert.equal(wrap.style.display, oldDisplay);
  assert.equal(edgeControl(".ec-preview").hidden, true);
  assert.deepEqual(
    { ...edgeImageSummary(), frame: 0 },
    { frame: 0, frozen: false, sigma: 2.3, low: 100, high: 220 },
  );
  assert.match(
    hud.find((line) => line.startsWith("time:"))!,
    /0\.00 s/,
  );
  edgeControl("#edge-freeze").click();
  const oldPanel = edgePanel();
  const oldTitle = oldPanel.querySelector("h3")!.textContent;
  overlayPad.activateOverlayPad();
  current.dispose();
  stage = undefined;
  assert.equal(wrap.style.display, oldDisplay);
  assert.equal(document.getElementById("edge-controls"), null);
  assert.equal(overlayPad.isOverlayPadActive(), false);
  assert.equal(overlayPad.isOverlayPadAvailable(), false);
  setLang("ja");
  assert.equal(
    oldPanel.querySelector("h3")!.textContent,
    oldTitle,
    "Disposed language listeners must not update detached controls",
  );
});
