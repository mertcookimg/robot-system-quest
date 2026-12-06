// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
import test, { before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import { createServer, type ViteDevServer } from "vite";
import type { Stage } from "../src/types";

let browser: Window;
let server: ViteDevServer;
let modes: typeof import("../src/core/modes");
let menu: typeof import("../src/core/stage_menu");
let language: typeof import("../src/i18n");
let clear: typeof import("../src/core/clear_overlay");
let stages: Stage[];
let selected = "pubsub_builder";
let loaded: string[] = [];
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const element = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const cards = () => [...document.querySelectorAll<HTMLButtonElement>(".stage-pill")];

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of [
    "window",
    "document",
    "navigator",
    "location",
    "history",
    "localStorage",
    "HTMLElement",
    "HTMLButtonElement",
    "HTMLCanvasElement",
    "Event",
    "CustomEvent",
    "KeyboardEvent",
    "IntersectionObserver",
    "ResizeObserver",
    "MutationObserver",
    "getComputedStyle",
    "matchMedia",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    let value = key === "window" ? browser : Reflect.get(browser, key);
    if (["getComputedStyle", "matchMedia"].includes(key)) value = value.bind(browser);
    if (key === "requestAnimationFrame") value = () => 0;
    if (key === "cancelAnimationFrame") value = () => {};
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  HTMLCanvasElement.prototype.getContext = (() =>
    null) as typeof HTMLCanvasElement.prototype.getContext;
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
  await server.ssrLoadModule("/src/core/stage_catalog.ts");
  stages = (await server.ssrLoadModule("/src/core/stage_def.ts")).getStages();
  modes = (await server.ssrLoadModule("/src/core/modes.ts")) as typeof modes;
  menu = (await server.ssrLoadModule("/src/core/stage_menu.ts")) as typeof menu;
  language = (await server.ssrLoadModule("/src/i18n/index.ts")) as typeof language;
  clear = (await server.ssrLoadModule("/src/core/clear_overlay.ts")) as typeof clear;
  const deps = {
    stages,
    getCurrentStageId: () => selected,
    loadStage: (id: string) => {
      loaded.push(id);
      selected = id;
    },
  };
  modes.setupModes(deps);
  menu.setupStageMenu(deps);
  clear.setupClearOverlay({ onRestart() {}, onNext() {}, showAllClear() {} });
});
beforeEach(() => {
  menu.closeMenu();
  clear.close();
  localStorage.clear();
  localStorage.setItem("robot_audio", "off");
  language.setLang("ja");
  selected = "pubsub_builder";
  loaded = [];
  for (const id of ["intro-screen", "lesson-modal", "help-modal", "allclear-screen"])
    element(id).classList.remove("show");
  modes.setModeView("lesson");
});
after(async () => {
  await server?.close();
  await browser?.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("all lessons form one continuous card grid with short categories and formal names", () => {
  assert.equal(cards().length, 24);
  assert.equal(document.querySelectorAll(".stage-group-title").length, 0);
  assert.equal(document.querySelectorAll(".stage-card-category").length, 24);
  assert.equal(cards()[0].querySelector(".stage-card-category")!.textContent, "通信・設定");
  for (let index = 0; index < cards().length - 1; index++) {
    assert.equal(
      cards()[index].nextElementSibling,
      cards()[index + 1],
      "No category heading may interrupt the grid",
    );
  }
  assert.deepEqual(
    cards().map((card) => card.dataset.stageId),
    [...modes.getLessonIds()],
  );
  assert.deepEqual(
    cards()
      .slice(12, 15)
      .map((card) => card.dataset.stageId),
    ["navigation", "behavior_tree", "image_processing"],
  );
  assert.match(cards()[0].querySelector(".lesson")!.textContent!, /Pub\/Sub/);
  assert.doesNotMatch(cards()[0].querySelector(".name")!.textContent!, /Builder/);
  assert.match(document.querySelector(".stage-route-note")!.textContent!, /L1/);
  language.setLang("en");
  assert.equal(cards()[0].querySelector(".stage-card-category")!.textContent, "Communication");
  for (const card of cards())
    assert.ok(card.querySelector(".stage-card-category")!.textContent!.length <= 14);
  cards().at(-1)!.click();
  assert.equal(selected, "world_model");
  modes.setModeView("game");
  assert.equal(cards().length, 14);
  assert.equal(document.querySelectorAll(".stage-group-title").length, 0);
  assert.equal(document.querySelectorAll(".stage-card-category").length, 0);
});

test("language changes retain the selected lesson and native focus", () => {
  menu.openMenu("lesson");
  cards()[6].focus();
  language.setLang("en");
  assert.equal((document.activeElement as HTMLElement).dataset.stageId, "feedback_controller");
  assert.match(document.querySelector(".stage-route-note")!.textContent!, /numbered order/);
  menu.confirm();
  assert.equal(selected, "feedback_controller");
});

for (const method of ["click", "confirm"] as const) {
  test(`${method} keeps the current experiment and loads another lesson without its old briefing`, () => {
    let resumed = 0;
    const activate = (id: string): void => {
      const card = cards().find((item) => item.dataset.stageId === id)!;
      card.focus();
      if (method === "click") card.click();
      else menu.confirm();
    };
    menu.openMenu("lesson", { onClose: () => resumed++ });
    activate("pubsub_builder");
    assert.equal(menu.isOpen(), false);
    assert.deepEqual(loaded, [], "Returning to the current card must not reset its experiment");
    assert.equal(selected, "pubsub_builder");
    assert.equal(resumed, 1, "The current lesson can still offer its unseen briefing on return");
    menu.closeMenu();
    assert.equal(resumed, 1, "The return callback runs only once");

    menu.openMenu("lesson", { onClose: () => resumed++ });
    activate("service_builder");
    assert.equal(menu.isOpen(), false);
    assert.deepEqual(loaded, ["service_builder"]);
    assert.equal(selected, "service_builder");
    assert.equal(resumed, 1, "A new lesson must not schedule the previous lesson's briefing");
  });
}

test("vertical navigation follows rendered rows including short rows", () => {
  menu.openMenu("lesson");
  const positions = [
    [0, 0],
    [100, 0],
    [200, 0],
    [0, 100],
    [0, 230],
    [100, 230],
    [200, 230],
  ];
  cards().forEach((card, index) => {
    const point = positions[index] ?? [0, 1000 + index * 100];
    card.getBoundingClientRect = () =>
      ({
        left: point[0],
        top: point[1],
        width: 90,
        height: 90,
        right: point[0] + 90,
        bottom: point[1] + 90,
        x: point[0],
        y: point[1],
        toJSON() {},
      }) as DOMRect;
  });
  cards()[2].focus();
  menu.stepVertical(1);
  assert.equal(document.activeElement, cards()[3]);
  menu.stepVertical(1);
  assert.equal(document.activeElement, cards()[4]);
  menu.stepVertical(-1);
  assert.equal(document.activeElement, cards()[3]);
});

test("completion explains only the next available lesson and removes stale guidance", () => {
  const show = (id: string) =>
    clear.show(1, "Result", {
      current: stages.find((stage) => stage.id === id)!,
      stages,
      onRenderSelector() {},
    });
  show("feedforward_controller");
  assert.match(element("clear-next-lesson").textContent!, /L6/);
  assert.equal(element("next-stage").getAttribute("aria-describedby"), "clear-next-lesson");
  language.setLang("en");
  assert.match(element("clear-next-lesson").textContent!, /Learn next/);
  assert.deepEqual(
    [...element("clear-overlay").querySelectorAll(".actions > button")].map((button) => button.id),
    ["restart", "next-stage"],
    "Lesson guidance keeps Retry and Next as the primary completion actions",
  );
  show("navigation");
  assert.match(element("clear-next-lesson").textContent!, /L14/);
  assert.match(
    element("clear-next-lesson").textContent!,
    /Choose straight motion or a detour from a condition/,
  );
  show("behavior_tree");
  assert.match(element("clear-next-lesson").textContent!, /L15/);
  assert.match(element("clear-next-lesson").textContent!, /cells and colours form an image/);
  assert.doesNotMatch(element("clear-next-lesson").textContent!, /extract edges/);
  show("world_model");
  assert.equal(document.getElementById("clear-next-lesson"), null);
  assert.equal(element("next-stage").hasAttribute("aria-describedby"), false);
  show("delivery");
  assert.equal(document.getElementById("clear-next-lesson"), null);
});
