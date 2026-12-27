// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser } from "./helpers/browser";

let browser: TestBrowser;
let readout: typeof import("../src/lib/canvas_readout");
let drawing: typeof import("../src/lib/draw");
let language: typeof import("../src/i18n");
let compact = true;
let canvas: HTMLCanvasElement;
let context: CanvasRenderingContext2D;
let canvasText: string[];
let viewportMatchMedia: TestBrowser["matchMedia"];

function makeContext(target: HTMLCanvasElement): CanvasRenderingContext2D {
  return new Proxy(
    { canvas: target },
    {
      get(object, key) {
        if (key in object) return Reflect.get(object, key);
        if (key === "fillText") return (text: string) => canvasText.push(text);
        if (key === "measureText") return (text: string) => ({ width: [...text].length * 7 });
        return () => {};
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(["window", "document", "navigator", "localStorage"]);
  viewportMatchMedia = browser.matchMedia.bind(browser);
  browser.matchMedia = () =>
    ({
      get matches() {
        return compact;
      },
    }) as MediaQueryList;
  readout = await import("../src/lib/canvas_readout");
  drawing = await import("../src/lib/draw");
  language = await import("../src/i18n");
});

beforeEach(() => {
  document.body.innerHTML = '<div class="canvas-wrap"><canvas id="game"></canvas></div>';
  canvas = document.getElementById("game") as HTMLCanvasElement;
  canvasText = [];
  context = makeContext(canvas);
  compact = true;
  language.setLang("en");
  readout.setupCanvasReadout(canvas);
  readout.beginCanvasReadoutFrame();
});

after(async () => {
  await browser?.dispose();
});

const panel = () => document.querySelector<HTMLElement>(".canvas-readout")!;

test("compact scenes render actual hints and timing as normal text without duplicate canvas text", () => {
  drawing.drawHint(context, "Move <left> & stop");
  drawing.drawTimer(context, 12.34, 9.87);
  readout.endCanvasReadoutFrame();
  assert.equal(canvas.nextElementSibling, panel());
  assert.equal(panel().hidden, false);
  assert.equal(panel().querySelector(".canvas-readout-hint")!.textContent, "Move <left> & stop");
  assert.equal(
    panel().querySelector(".canvas-readout-time")!.textContent,
    "Time 12.3 s · Best 9.87 s",
  );
  assert.equal(panel().querySelector("left"), null, "Hints must not be interpreted as HTML");
  assert.deepEqual(canvasText, []);
  assert.equal(panel().hasAttribute("aria-live"), false, "Timer updates must not interrupt speech");
});

test("each scene frame removes obsolete hints and a stage with no readout leaves no empty panel", () => {
  drawing.drawHint(context, "Old instructions");
  drawing.drawTimer(context, 5, 4);
  readout.endCanvasReadoutFrame();
  readout.beginCanvasReadoutFrame();
  drawing.drawTimer(context, 6);
  readout.endCanvasReadoutFrame();
  assert.equal(panel().querySelector<HTMLElement>(".canvas-readout-hint")!.hidden, true);
  assert.equal(panel().textContent, "Time 6.0 s");
  readout.beginCanvasReadoutFrame();
  readout.endCanvasReadoutFrame();
  assert.equal(panel().hidden, true);
  assert.equal(panel().textContent, "");
});

test("clearing on restart or stage navigation immediately removes the prior scene readout", () => {
  drawing.drawHint(context, "Previous game");
  drawing.drawTimer(context, 15);
  readout.endCanvasReadoutFrame();
  readout.clearCanvasReadout();
  assert.equal(panel().hidden, true);
  assert.equal(panel().textContent, "");
  drawing.drawHint(context, "New game");
  readout.endCanvasReadoutFrame();
  assert.equal(panel().textContent, "New game");
});

test("Guide and menu preview canvases cannot replace the live stage's readout", () => {
  drawing.drawHint(context, "Live game");
  const preview = document.createElement("canvas");
  drawing.drawHint(makeContext(preview), "Preview only");
  drawing.drawTimer(makeContext(preview), 30);
  readout.endCanvasReadoutFrame();
  assert.equal(panel().textContent, "Live game");
  assert.ok(canvasText.includes("Preview only"));
  assert.ok(canvasText.includes("30.00s"));
});

test("desktop instructions wrap in HTML while resizing moves only timing out of the canvas", () => {
  compact = false;
  drawing.drawHint(context, "Desktop hint");
  drawing.drawTimer(context, 1);
  readout.endCanvasReadoutFrame();
  assert.equal(panel().hidden, false);
  assert.equal(panel().querySelector(".canvas-readout-hint")!.textContent, "Desktop hint");
  assert.equal(panel().querySelector<HTMLElement>(".canvas-readout-time")!.hidden, true);
  assert.equal(canvasText.includes("Desktop hint"), false);
  assert.ok(canvasText.includes("1.00s"));

  canvasText = [];
  compact = true;
  language.setLang("ja");
  readout.beginCanvasReadoutFrame();
  drawing.drawHint(context, "操作の説明");
  drawing.drawTimer(context, 2, 1.23);
  readout.endCanvasReadoutFrame();
  assert.equal(panel().hidden, false);
  assert.match(panel().textContent!, /時間 2.0 s · ベスト 1.23 s/);
  assert.match(panel().textContent!, /操作の説明/);
  assert.deepEqual(canvasText, []);
  assert.equal(document.querySelectorAll(".canvas-readout").length, 1);
});

test("long instructions remain complete outside the desktop scene without leaving empty space", () => {
  compact = false;
  const longHint =
    "Follow the route, stop at the marked position, then adjust the heading. ".repeat(8);
  drawing.drawHint(context, longHint);
  readout.endCanvasReadoutFrame();
  assert.equal(panel().querySelector(".canvas-readout-hint")!.textContent, longHint);
  assert.deepEqual(canvasText, []);
  readout.beginCanvasReadoutFrame();
  drawing.drawTimer(context, 3);
  readout.endCanvasReadoutFrame();
  assert.equal(panel().hidden, true, "Desktop timing alone uses its existing canvas badge");
});

test("short desktop viewports also show time as readable HTML", (t) => {
  t.mock.method(browser, "matchMedia", viewportMatchMedia);
  browser.happyDOM.setWindowSize({ width: 1280, height: 480 });
  readout.setupCanvasReadout(canvas);
  readout.beginCanvasReadoutFrame();
  drawing.drawTimer(context, 8.5, 7.25);
  readout.endCanvasReadoutFrame();
  assert.equal(
    panel().querySelector(".canvas-readout-time")!.textContent,
    "Time 8.5 s · Best 7.25 s",
  );
  assert.deepEqual(canvasText, [], "A height-limited canvas must not be the only timer readout");
});

test("the first playable game frame reveals the stacked touchpad exactly once", (t) => {
  const scroll = t.mock.method(browser, "scrollBy", () => {});
  browser.happyDOM.setWindowSize({ width: 390, height: 844 });
  const wrap = canvas.closest<HTMLElement>(".canvas-wrap")!;
  const pad = document.createElement("div");
  pad.id = "touchpad";
  wrap.after(pad);
  wrap.getBoundingClientRect = () => new browser.DOMRect(12, 404, 366, 307);
  pad.getBoundingClientRect = () => new browser.DOMRect(12, 722, 366, 239);
  document.body.classList.add("stage-menu-open");
  readout.requestGameView();
  readout.endCanvasReadoutFrame();
  assert.equal(scroll.mock.callCount(), 0, "A menu still owns the screen");
  document.body.classList.remove("stage-menu-open");
  readout.endCanvasReadoutFrame();
  assert.deepEqual(scroll.mock.calls[0]?.arguments, [0, 129]);
  readout.endCanvasReadoutFrame();
  assert.equal(scroll.mock.callCount(), 1, "Normal page scrolling is untouched");
});

test("short landscape frames keep the board and controls in the same row", (t) => {
  const scroll = t.mock.method(browser, "scrollBy", () => {});
  browser.happyDOM.setWindowSize({ width: 844, height: 390 });
  const wrap = canvas.closest<HTMLElement>(".canvas-wrap")!;
  const row = document.createElement("div");
  row.className = "touch-play-row";
  const pad = document.createElement("div");
  pad.id = "touchpad";
  document.body.append(row);
  row.append(wrap, pad);
  wrap.getBoundingClientRect = () => new browser.DOMRect(121, 303, 312, 265);
  pad.getBoundingClientRect = () => new browser.DOMRect(542, 329, 280, 214);
  readout.requestGameView();
  readout.endCanvasReadoutFrame();
  assert.deepEqual(scroll.mock.calls[0]?.arguments, [0, 190]);
  readout.requestGameView();
  readout.clearCanvasReadout();
  readout.endCanvasReadoutFrame();
  assert.equal(scroll.mock.callCount(), 1, "A different stage cancels the pending reveal");
});

test("restoring portrait reveals controls scrolled behind a sticky board", (t) => {
  const scroll = t.mock.method(browser, "scrollBy", () => {});
  browser.happyDOM.setWindowSize({ width: 390, height: 844 });
  const wrap = canvas.closest<HTMLElement>(".canvas-wrap")!;
  const pad = document.createElement("div");
  pad.id = "touchpad";
  wrap.after(pad);
  wrap.getBoundingClientRect = () => new browser.DOMRect(12, 8, 366, 307);
  pad.getBoundingClientRect = () => new browser.DOMRect(12, 63, 366, 253);
  readout.requestGameView();
  readout.endCanvasReadoutFrame();
  assert.deepEqual(scroll.mock.calls[0]?.arguments, [0, -260]);
});
