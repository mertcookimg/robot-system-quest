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
let lesson: typeof import("../src/core/lesson_modal");
let support: typeof import("../src/learning/support");
let help: typeof import("../src/core/help");
let guard: typeof import("../src/lib/input_guard");
let input: typeof import("../src/core/input");
let gamepad: typeof import("../src/core/gamepad");
let setLang: (lang: "ja" | "en") => void;
let activeId = "feedforward_controller";
let hint = "RUNを押して動かします。";
let hintReads = 0;
let resets = 0;
let pad: Gamepad;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = {
  get id() {
    return activeId;
  },
  learningHint() {
    hintReads++;
    return { ja: hint, en: "Watch the recorded distance." };
  },
} as Stage;

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  browser.requestAnimationFrame = (callback) => {
    callback(0);
    return 0;
  };
  browser.cancelAnimationFrame = () => {};
  for (const key of [
    "window",
    "document",
    "navigator",
    "history",
    "localStorage",
    "HTMLElement",
    "HTMLButtonElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLCanvasElement",
    "Event",
    "KeyboardEvent",
    "CustomEvent",
    "IntersectionObserver",
    "ResizeObserver",
    "matchMedia",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    const value = key === "window" ? browser : Reflect.get(browser, key);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: [
        "getComputedStyle",
        "matchMedia",
        "requestAnimationFrame",
        "cancelAnimationFrame",
      ].includes(key)
        ? value.bind(browser)
        : value,
    });
  }
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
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
  await server.ssrLoadModule("/src/stages/lesson/feedforward_controller.ts");
  await server.ssrLoadModule("/src/stages/lesson/service_builder.ts");
  await server.ssrLoadModule("/src/stages/lesson/lidar_avoidance.ts");
  await server.ssrLoadModule("/src/stages/lesson/behavior_tree.ts");
  await server.ssrLoadModule("/src/stages/lesson/image_processing.ts");
  await server.ssrLoadModule("/src/stages/game/delivery.ts");
  lesson = (await server.ssrLoadModule("/src/core/lesson_modal.ts")) as typeof lesson;
  support = (await server.ssrLoadModule("/src/learning/support.ts")) as typeof support;
  help = (await server.ssrLoadModule("/src/core/help.ts")) as typeof help;
  guard = (await server.ssrLoadModule("/src/lib/input_guard.ts")) as typeof guard;
  input = (await server.ssrLoadModule("/src/core/input.ts")) as typeof input;
  gamepad = (await server.ssrLoadModule("/src/core/gamepad.ts")) as typeof gamepad;
  setLang = (await server.ssrLoadModule("/src/i18n/index.ts")).setLang;
  lesson.setupLessonModal(
    () => activeId,
    () => resets++,
    () => stage,
  );
  help.setupHelp();
  gamepad.setupGamepad({
    startGame() {},
    resetCurrentStage() {
      resets++;
    },
  });
});

beforeEach(() => {
  help.close();
  lesson.close();
  localStorage.clear();
  localStorage.setItem("robot_audio", "off");
  document.body.classList.remove("stage-menu-open", "stage-loading");
  for (const id of ["intro-screen", "clear-overlay", "allclear-screen"])
    el(id).classList.remove("show");
  activeId = "feedforward_controller";
  hint = "RUNを押して動かします。";
  hintReads = 0;
  resets = 0;
  pad = {
    id: "test",
    connected: true,
    index: 0,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  } as unknown as Gamepad;
  window.dispatchEvent(new Event("gamepaddisconnected"));
  setLang("ja");
  lesson.renderBrief("delivery");
  lesson.renderBrief(activeId);
  el("game").tabIndex = -1;
  el("game").focus();
  input.clearAll();
  input.syncKeys();
});

after(async () => {
  await server.close();
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("lesson context is compact; state hints run only when requested and stay current", () => {
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(el<HTMLDetailsElement>("lesson-instructions").open, false);
  assert.ok(el("lesson-observe").textContent);
  const reads = hintReads;
  support.refreshLearningHint();
  assert.equal(hintReads, reads);
  el("lesson-brief-guide").click();
  assert.equal(el("lesson-current-hint").textContent, hint);
  hint = "先頭ブロックの結果を記録しました。";
  support.refreshLearningHint();
  assert.equal(el("lesson-current-hint").textContent, hint);
  assert.equal(resets, 0);
});

test("deeper explanations are optional, localize in place and reset when changing lessons", () => {
  activeId = "service_builder";
  lesson.renderBrief(activeId);
  const details = el<HTMLDetailsElement>("lesson-deepening");
  const summary = details.querySelector("summary")!;
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(details.hidden, false);
  assert.equal(details.open, false);
  assert.match(el("lesson-deepening-text").textContent!, /Executor/i);
  lesson.open(activeId);
  assert.doesNotMatch(el("lesson-learn").textContent!, /Executor|call_async/);
  lesson.close();

  el("lesson-brief-guide").click();
  assert.ok(support.learningSupportControls().includes(summary));
  summary.focus();
  summary.click();
  assert.equal(details.open, true);
  const japanese = el("lesson-deepening-text").textContent;
  setLang("en");
  assert.equal(details.open, true);
  assert.equal(document.activeElement, summary);
  assert.notEqual(el("lesson-deepening-text").textContent, japanese);
  assert.match(el("lesson-deepening-text").textContent!, /Executor/i);

  activeId = "feedforward_controller";
  lesson.renderBrief(activeId);
  assert.equal(details.open, false);
  assert.equal(el("lesson-support").hidden, true);
  assert.doesNotMatch(el("lesson-deepening-text").textContent!, /Executor/i);
  activeId = "delivery";
  lesson.renderBrief(activeId);
  assert.equal(details.hidden, true);
  assert.equal(el("lesson-deepening-text").textContent, "");
  assert.equal(resets, 0);
});

test("lesson introductions localize their flow and dispose the matching gameplay preview", () => {
  activeId = "service_builder";
  lesson.open(activeId);
  const diagram = el("lesson-diagram");
  const canvas = el<HTMLCanvasElement>("lesson-demo-canvas");
  assert.equal(diagram.querySelectorAll(".lesson-flow-step").length, 3);
  const japanese = diagram.textContent;
  assert.equal(canvas.dataset.stageDemo, activeId);
  setLang("en");
  assert.notEqual(
    diagram.textContent,
    japanese,
    "Diagram labels follow a language change in place",
  );
  assert.equal(diagram.querySelectorAll(".lesson-flow-step").length, 3);
  assert.equal(canvas.dataset.stageDemo, activeId);
  lesson.close();
  assert.equal(canvas.dataset.stageDemo, undefined, "Closing removes the active preview");
  assert.equal(resets, 0, "A manually opened guide must preserve the experiment");
});

test("a manual explanation cancels its delayed first-visit prompt without resetting the experiment", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  lesson.maybeAutoOpen(activeId, false, {
    introOpen: false,
    allclearOpen: false,
    helpOpen: false,
  });
  t.mock.timers.tick(100);
  el("lesson-brief-guide").click();
  el("lesson-diagram-open").click();
  lesson.dismiss(activeId);
  assert.equal(resets, 0);
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false, "The dismissed explanation must not reopen on its timer");
});

test("leaving a lesson cancels a pending prompt; a fresh automatic prompt resets only once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const blockers = { introOpen: false, allclearOpen: false, helpOpen: false };
  lesson.maybeAutoOpen(activeId, false, blockers);
  lesson.close();
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false, "Closing during a stage change cancels its introduction");

  lesson.maybeAutoOpen(activeId, false, blockers);
  t.mock.timers.tick(220);
  assert.equal(lesson.isOpen(), true);
  setLang("en");
  lesson.dismiss(activeId);
  assert.equal(resets, 1, "The automatic introduction still starts the experiment at zero");
  lesson.maybeAutoOpen(activeId, false, blockers);
  t.mock.timers.tick(500);
  assert.equal(lesson.isOpen(), false, "An already seen introduction stays dismissed");
  assert.equal(resets, 1);
});

test("Lessons retain inline explanations without a separate header guide in either mode", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    activeId = "feedforward_controller";
    lesson.renderBrief(activeId);
    assert.equal(document.getElementById("lesson-toggle"), null);
    assert.equal(el("lesson-brief").hidden, false);
    assert.equal(el("help-toggle").hidden, false);
    assert.equal(document.querySelector<HTMLElement>(".robotics-guide-link")!.hidden, false);

    el("lesson-brief-guide").click();
    el("lesson-diagram-open").focus();
    el("lesson-diagram-open").click();
    assert.equal(lesson.isOpen(), true);
    assert.ok(el("lesson-diagram").childElementCount);
    lesson.dismiss(activeId);
    assert.equal(document.activeElement, el("lesson-diagram-open"));
    assert.equal(resets, 0);

    activeId = "delivery";
    lesson.renderBrief(activeId);
    assert.equal(document.getElementById("lesson-toggle"), null);
    assert.equal(el("lesson-brief").hidden, true);
  }
});

test("switching modes and languages preserves focus on available header controls", () => {
  activeId = "delivery";
  lesson.renderBrief(activeId);
  el("help-toggle").focus();
  activeId = "feedforward_controller";
  lesson.renderBrief(activeId);
  assert.equal(document.activeElement, el("help-toggle"));
  setLang("en");
  assert.equal(document.activeElement, el("help-toggle"));
});

test("Game introductions still open on the first visit without a header guide button", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  activeId = "delivery";
  lesson.renderBrief(activeId);
  lesson.maybeAutoOpen(activeId, false, {
    introOpen: false,
    allclearOpen: false,
    helpOpen: false,
  });
  t.mock.timers.tick(220);
  assert.equal(lesson.isOpen(), true);
  assert.equal(el("lesson-modal").dataset.kind, "game");
  lesson.dismiss(activeId);
  assert.equal(resets, 1, "Dismissing the initial Game explanation starts its timer at zero");
});

test("predict/check is optional; answer and disclosures reset on lesson change", () => {
  el("lesson-brief-guide").click();
  el<HTMLDetailsElement>("lesson-question-details").open = true;
  assert.equal(el("lesson-answer").hidden, true);
  el("lesson-answer-toggle").click();
  assert.equal(el("lesson-answer").hidden, false);
  setLang("en");
  assert.equal(el("lesson-support").hidden, false);
  assert.equal(el("lesson-answer").hidden, false);
  assert.match(el("lesson-current-hint").textContent!, /recorded distance/);
  assert.equal(
    el<HTMLAnchorElement>("lesson-video-link").href,
    "https://www.youtube.com/watch?v=k5dfFVgThU8&t=285s",
  );
  activeId = "lidar_avoidance";
  lesson.renderBrief(activeId);
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(el("lesson-answer").hidden, true);
  assert.equal(el<HTMLDetailsElement>("lesson-question-details").open, false);
});

test("full term names appear in the introduction and can be reread from the lesson", () => {
  activeId = "lidar_avoidance";
  lesson.renderBrief(activeId);
  lesson.open(activeId);
  assert.equal(el("lesson-terms-section").hidden, false);
  assert.match(el("lesson-intro-terms").textContent!, /Light Detection and Ranging/);
  lesson.dismiss(activeId);
  el("lesson-brief-guide").click();
  assert.match(el("lesson-support-terms").textContent!, /Light Detection and Ranging/);
  assert.equal(resets, 0, "reopening explanations does not reset an experiment");
});

test("image basics introduces the experiment before term names while keeping its glossary accessible", () => {
  activeId = "image_processing";
  for (const lang of ["ja", "en"] as const) {
    lesson.close();
    setLang(lang);
    lesson.renderBrief(activeId);
    lesson.open(activeId);
    assert.equal(el("lesson-terms-section").hidden, true);
    assert.equal(el("lesson-intro-terms").childElementCount, 0);
    lesson.dismiss(activeId);
    el("lesson-brief-guide").click();
    assert.match(el("lesson-support-terms").textContent!, /picture element/);
    assert.match(el("lesson-support-terms").textContent!, /Red, Green, Blue/);
    assert.match(el("lesson-support-terms").textContent!, /Gaussian smoothing/);
  }
  assert.equal(resets, 0);
});

test("video links use the lesson chapter and edition without embedding a player", async () => {
  const { getLessonVideo, LESSON_CHAPTER_STARTS } = await server.ssrLoadModule(
    "/src/learning/lesson_videos.ts",
  );
  assert.equal(Object.keys(LESSON_CHAPTER_STARTS).length, 24);
  const guide = await server.ssrLoadModule("/src/guide/lesson_videos.ts");
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    for (const id of Object.keys(LESSON_CHAPTER_STARTS)) {
      assert.deepEqual(getLessonVideo(id, lang), guide.lessonVideoFor(id));
    }
  }
  setLang("ja");
  lesson.open(activeId);
  assert.equal(
    el<HTMLAnchorElement>("lesson-intro-video").href,
    "https://www.youtube.com/watch?v=YJ34tb8ADns&t=285s",
  );
  assert.equal(el<HTMLAnchorElement>("lesson-intro-video").target, "_blank");
  assert.equal(el<HTMLAnchorElement>("lesson-intro-video").rel, "noopener");
  assert.equal(document.querySelector("#lesson-modal iframe, #lesson-support iframe"), null);
  assert.equal(getLessonVideo("delivery", "ja"), undefined);
  assert.equal(document.getElementById("lesson-related-link"), null);
  assert.equal(document.getElementById("lesson-review-toggle"), null);
});

test("Behavior Tree video links identify the earlier rule editor and clear that label on other lessons", () => {
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    activeId = "behavior_tree";
    lesson.renderBrief(activeId);
    lesson.open(activeId);
    for (const id of ["lesson-intro-video", "lesson-video-link"]) {
      const link = el<HTMLAnchorElement>(id);
      const expected = lang === "ja" ? "旧版の動画（ルール編集）" : "Earlier video (rule editor)";
      assert.ok(link.textContent!.includes(expected), `${lang}: ${id}: ${link.textContent}`);
      assert.ok(link.getAttribute("aria-label")!.includes(expected));
      assert.equal(new URL(link.href).searchParams.get("t"), "1064s");
    }
    activeId = "feedforward_controller";
    lesson.renderBrief(activeId);
    lesson.open(activeId);
    for (const id of ["lesson-intro-video", "lesson-video-link"]) {
      assert.doesNotMatch(el(id).textContent!, /旧版|Earlier|rule editor/);
      assert.equal(new URL(el<HTMLAnchorElement>(id).href).searchParams.get("t"), "285s");
    }
  }
});

test("support owns manual input without pausing automatic motion; Escape returns to the canvas", () => {
  el("lesson-brief-guide").focus();
  el("lesson-brief-guide").click();
  assert.equal(guard.isStageInteractionBlocked(), true);
  assert.equal(guard.isStageSimulationPaused(), false);
  el("lesson-question-details")
    .querySelector("summary")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(document.activeElement, el("game"));
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(guard.isStageInteractionBlocked(), false);
});

test("changing lessons moves focus out of support that becomes hidden", () => {
  el("lesson-brief-guide").click();
  el<HTMLDetailsElement>("lesson-question-details").open = true;
  el("lesson-answer-toggle").focus();
  activeId = "lidar_avoidance";
  lesson.renderBrief(activeId);
  assert.equal(el("lesson-support").hidden, true);
  assert.equal(document.activeElement, el("lesson-brief-guide"));
  el("lesson-brief-guide").click();
  el("lesson-diagram-open").focus();
  activeId = "delivery";
  lesson.renderBrief(activeId);
  assert.equal(document.activeElement, el("game"));
});

test("gamepad users can enter help, reach inline support, and dismiss without restarting", () => {
  help.open();
  assert.equal(document.activeElement, el("help-learning-open"));
  (pad.buttons[0] as { pressed: boolean }).pressed = true;
  gamepad.poll();
  assert.equal(help.isOpen(), false);
  assert.equal(el("lesson-support").hidden, false);
  assert.equal(document.activeElement, el("lesson-brief-guide"));
  (pad.buttons[0] as { pressed: boolean }).pressed = false;
  gamepad.poll();
  (pad.buttons[13] as { pressed: boolean }).pressed = true;
  gamepad.poll();
  assert.equal(document.activeElement?.tagName, "SUMMARY");
  (pad.buttons[13] as { pressed: boolean }).pressed = false;
  gamepad.poll();
  (pad.buttons[1] as { pressed: boolean }).pressed = true;
  (pad.buttons[9] as { pressed: boolean }).pressed = true;
  gamepad.poll();
  gamepad.poll();
  assert.equal(document.activeElement, el("game"));
  assert.equal(resets, 0);
});
