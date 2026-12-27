// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Boot the actual entry point and its lazy imports. Canvas pixels and browser
// layout are outside this integration test; all shell event wiring is real.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

async function boot(t: TestContext, url: string, progress: Record<string, { stars: number }> = {}) {
  const browser = new TestBrowser({ url });
  let server: ViteDevServer | undefined;
  let manager: typeof import("../src/core/stage_manager") | undefined;
  let timers: typeof import("../src/core/stage_timers") | undefined;
  browser.requestAnimationFrame = () => 1;
  browser.cancelAnimationFrame = () => {};
  t.after(async () => {
    timers?.clearStageTimeouts();
    if (manager?.isStageReady()) manager.getCurrent().dispose();
    await browser.dispose(server);
  });
  browser.installGlobals([...SHELL_GLOBALS, "FocusEvent", "NodeFilter"]);
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  browser.HTMLCanvasElement.prototype.getContext = function () {
    const pixels = (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    });
    return new Proxy(
      { canvas: this },
      {
        get(target, key) {
          if (key === "canvas") return target.canvas;
          if (key === "measureText") return (text: string) => ({ width: text.length * 7 });
          if (key === "createImageData") return pixels;
          if (key === "getImageData")
            return (_x: number, _y: number, width: number, height: number) => pixels(width, height);
          if (String(key).startsWith("create") && String(key).endsWith("Gradient"))
            return () => ({ addColorStop() {} });
          return Reflect.get(target, key) ?? (() => {});
        },
      },
    );
  } as typeof browser.HTMLCanvasElement.prototype.getContext;
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  localStorage.setItem("robot_quest_progress_v5", JSON.stringify(progress));
  server = await createTestServer();
  await server.ssrLoadModule("/src/main.ts");
  manager = (await server.ssrLoadModule(
    "/src/core/stage_manager.ts",
  )) as typeof import("../src/core/stage_manager");
  timers = (await server.ssrLoadModule("/src/core/stage_timers.ts")) as typeof timers;
  const intro = (await server.ssrLoadModule(
    "/src/core/intro.ts",
  )) as typeof import("../src/core/intro");
  const menu = (await server.ssrLoadModule(
    "/src/core/stage_menu.ts",
  )) as typeof import("../src/core/stage_menu");
  const lesson = (await server.ssrLoadModule(
    "/src/core/lesson_modal.ts",
  )) as typeof import("../src/core/lesson_modal");
  const modes = (await server.ssrLoadModule(
    "/src/core/modes.ts",
  )) as typeof import("../src/core/modes");
  const guard = (await server.ssrLoadModule(
    "/src/lib/input_guard.ts",
  )) as typeof import("../src/lib/input_guard");
  await manager.whenStageReady();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(
    manager.isStageReady(),
    true,
    "The full entry point must finish initializing its stage",
  );
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const input = await server.ssrLoadModule("/src/core/input.ts");
  const registry = await server.ssrLoadModule("/src/core/stage_def.ts");
  return { manager, intro, menu, lesson, modes, guard, gamepad, input, registry };
}

function homeCard(mode: "game" | "lesson"): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(`.intro-mode[data-mode="${mode}"]`)!;
}

test("Home applies preset and custom MOCHI colors without starting a stage", async (t) => {
  const { intro } = await boot(t, "http://localhost/?lang=ja");
  const presets = Array.from(
    document.querySelectorAll<HTMLInputElement>("#mochi-colors .mochi-swatches input"),
  );
  const custom = document.querySelector<HTMLInputElement>("#mochi-custom")!;
  const saved = () => localStorage.getItem("robot_quest_robot_color_v1");
  assert.equal(presets.length, 6);
  assert.equal(presets[0].checked, true);
  assert.equal(custom.value, "#fef3e8");
  assert.equal(saved(), null);
  presets[3].click();
  assert.equal(saved(), presets[3].value);
  assert.equal(custom.value, presets[3].value);
  presets[3].focus();
  intro.stepTab(1);
  assert.ok(document.activeElement === custom);
  custom.value = "#073a81";
  custom.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(saved(), "#073a81");
  assert.ok(presets.every((input) => !input.checked));
  intro.stepTab(-1);
  assert.ok(document.activeElement === presets[0]);
  document.querySelector<HTMLButtonElement>("#intro-screen [data-lang=en]")!.click();
  assert.equal(custom.getAttribute("aria-label"), "Choose a custom color");
  assert.equal(custom.value, "#073a81");
  presets[0].click();
  assert.equal(saved(), "#fef3e8");
  assert.equal(intro.isShown(), true);
});

test("the header MOCHI picker syncs with Home and pauses the current stage without restarting it", async (t) => {
  const { manager, guard } = await boot(t, "http://localhost/?lang=ja");
  localStorage.setItem("robot_quest_lesson_seen_v1", JSON.stringify(["delivery"]));
  const home = document.querySelectorAll<HTMLInputElement>("#mochi-colors .mochi-swatches input");
  const homeCustom = document.querySelector<HTMLInputElement>("#mochi-custom")!;
  const toggle = document.querySelector<HTMLButtonElement>("#mochi-toggle")!;
  const panel = document.getElementById("mochi-panel")!;
  const header = panel.querySelectorAll<HTMLInputElement>(".mochi-swatches input");
  const custom = panel.querySelector<HTMLInputElement>('input[type="color"]')!;
  function checkPanel(open: boolean) {
    assert.equal(panel.hidden, !open);
    assert.equal(toggle.getAttribute("aria-expanded"), String(open));
    assert.equal(guard.isStageSimulationPaused(), open);
  }

  home[1].click();
  assert.match(toggle.title, /色/);
  document.querySelector<HTMLButtonElement>("#intro-screen [data-lang=en]")!.click();
  assert.match(toggle.title, /color/i);
  homeCard("game").click();
  await manager.whenStageReady();
  const stage = manager.getCurrent();
  const init = t.mock.method(stage, "init");
  const reset = t.mock.method(stage, "reset");
  checkPanel(false);
  toggle.click();
  checkPanel(true);
  assert.notEqual(header[1].name, home[1].name);
  assert.ok(header[1].checked && home[1].checked);
  assert.equal(custom.value, home[1].value);
  header[4].click();
  assert.ok(header[4].checked && home[4].checked);
  assert.equal(homeCustom.value, header[4].value);
  assert.equal(custom.value, header[4].value);
  checkPanel(true);

  custom.focus();
  custom.value = "#153ba9";
  custom.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(homeCustom.value, "#153ba9");
  assert.equal(localStorage.getItem("robot_quest_robot_color_v1"), "#153ba9");
  assert.ok([...home, ...header].every((input) => !input.checked));
  checkPanel(true);
  custom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  checkPanel(false);
  assert.ok(document.activeElement === toggle);

  toggle.click();
  checkPanel(true);
  assert.equal(custom.value, "#153ba9");
  document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  document.body.click();
  checkPanel(false);
  // Clicking a blank part of the palette can move keyboard focus to the page.
  toggle.click();
  (document.activeElement as HTMLElement).blur();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  checkPanel(false);
  assert.ok(document.activeElement === toggle);
  toggle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowUp" }));
  assert.ok(document.activeElement !== toggle, "Space should stop driving after a movement key");
  toggle.click();
  checkPanel(true);
  toggle.click();
  checkPanel(false);
  assert.ok(manager.getCurrent() === stage);
  assert.equal(init.mock.callCount(), 0);
  assert.equal(reset.mock.callCount(), 0);
});

test("Home boots the full catalog while loading only Delivery and keeping the root URL", async (t) => {
  const { manager, intro, lesson } = await boot(t, "http://localhost/");
  assert.equal(intro.isShown(), true);
  assert.equal(manager.getCurrentId(), "delivery");
  assert.equal(manager.getStages().length, 38);
  assert.equal(document.getElementById("intro-stage-count")!.textContent, "38");
  assert.equal(document.querySelectorAll(".stage-pill").length, 14);
  assert.equal(location.hash, "");
  assert.deepEqual(
    manager
      .getStages()
      .filter((stage) => stage.ros2)
      .map((stage) => stage.id),
    ["delivery"],
  );
  assert.equal(lesson.isOpen(), false);
  homeCard("game").click();
  await manager.whenStageReady();
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(intro.isShown(), false);
  assert.equal(lesson.isOpen(), true, "Starting a first visit must offer its briefing");
});

test("a Guide direct link boots its lazy lesson and consumes only the direct-open query", async (t) => {
  const { manager, intro, modes } = await boot(
    t,
    "http://localhost/?direct=stage&lang=ja#navigation",
  );
  assert.equal(intro.isShown(), false);
  assert.equal(manager.getCurrentId(), "navigation");
  assert.equal(modes.getMode(), "lesson");
  assert.equal(document.querySelectorAll(".stage-pill").length, 24);
  assert.equal(manager.getStages().length, 38);
  assert.equal(new URLSearchParams(location.search).has("direct"), false);
  assert.equal(new URLSearchParams(location.search).get("lang"), "ja");
  assert.equal(location.hash, "#navigation");
  assert.equal(document.documentElement.lang, "ja");
  assert.deepEqual(
    manager
      .getStages()
      .filter((stage) => stage.ros2)
      .map((stage) => stage.id),
    ["navigation"],
  );
});

test("the first-visit quiz shortcut, retry and return use the current Lesson's controls", async (t) => {
  const { manager, lesson, guard, gamepad } = await boot(
    t,
    "http://localhost/?direct=stage&lang=ja#pubsub_builder",
  );
  const reset = t.mock.method(manager.getCurrent(), "reset");
  await new Promise((resolve) => setTimeout(resolve, 250));
  const quiz = document.querySelector<HTMLDetailsElement>("#guided-quiz")!;
  const open = document.getElementById("lesson-open-quiz")!;
  const retry = document.getElementById("quiz-retry")!;
  assert.equal(lesson.isOpen(), true);
  assert.ok(lesson.lessonControls().includes(open));
  open.click();
  assert.equal(reset.mock.callCount(), 1);
  assert.equal(quiz.open, true);
  assert.ok(document.activeElement === quiz.querySelector("summary"));
  assert.equal(guard.isStageInteractionBlocked(), true);
  assert.equal(retry.hidden, true);
  document.getElementById("guided-quiz-1-b")!.click();
  assert.equal(retry.hidden, false);
  retry.click();
  assert.equal(reset.mock.callCount(), 2);
  assert.equal(quiz.open, true);
  assert.equal(retry.hidden, true);
  assert.equal(quiz.querySelector('[aria-pressed="true"]'), null);
  document.getElementById("guided-quiz-1-a")!.click();
  document.getElementById("guided-quiz-2-c")!.click();
  document.getElementById("quiz-return")!.click();
  assert.equal(quiz.open, false);
  assert.equal(guard.isStageInteractionBlocked(), false);
  assert.ok(document.activeElement === document.getElementById("game"));
  lesson.open(manager.getCurrentId());
  open.click();
  assert.match(quiz.querySelector("summary")!.textContent!, /全問正解/);
  const pad = { buttons: [{ pressed: false }, { pressed: true }], axes: [0, 0] };
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  gamepad.poll();
  assert.equal(quiz.open, false);
  assert.equal(reset.mock.callCount(), 2, "reviewing a completed quiz preserves its answers");
  await manager.loadStage("navigation");
  lesson.open(manager.getCurrentId());
  assert.equal(open.hidden, true);
  assert.equal(quiz.isConnected, false);
});

test("joint controls share arrows with the D-pad and preserve independent sticks", async (t) => {
  const { manager, lesson, gamepad, input } = await boot(
    t,
    "http://localhost/?direct=stage#joint_teleop",
  );
  lesson.dismiss(manager.getCurrentId());
  // happy-dom does not compute layout for the hidden block editor.
  Object.defineProperty(document.getElementById("block-editor"), "offsetParent", { value: null });
  const pad = {
    buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
    axes: [0, 0, 0, 0],
  };
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  const active = () => {
    gamepad.poll();
    input.syncKeys();
    manager.getCurrent().update(1 / 60);
    return [...document.querySelectorAll(".touch-joint-button.engaged kbd")].map(
      (el) => el.textContent,
    );
  };
  const key = (type: string, key: string) =>
    window.dispatchEvent(new KeyboardEvent(type, { key, cancelable: true }));
  for (const old of ["w", "s", "i", "k"]) {
    key("keydown", old);
    assert.deepEqual(active(), []);
    key("keyup", old);
  }
  assert.equal(key("keydown", "ArrowLeft"), false, "prevent page scrolling");
  key("keydown", "ArrowUp");
  assert.deepEqual(active(), ["←", "↑"]);
  key("keyup", "ArrowLeft");
  assert.deepEqual(active(), ["↑"]);
  key("keyup", "ArrowUp");
  assert.deepEqual(active(), []);

  pad.axes[1] = -1;
  assert.deepEqual(active(), ["←"]);
  pad.axes[3] = 1;
  assert.deepEqual(active(), ["←", "↓"]);
  pad.axes.fill(0);
  pad.buttons[12].pressed = pad.buttons[15].pressed = true;
  assert.deepEqual(active(), ["→", "↑"]);
});

test("each playable Lesson puts one quiz above the activity and removes the previous stage's progress", async (t) => {
  const { manager, lesson, registry } = await boot(
    t,
    "http://localhost/?direct=stage&lang=ja#pubsub_builder",
  );
  const scored = new Set([
    "pubsub_builder",
    "service_builder",
    "action_builder",
    "behavior_tree",
    "image_processing",
    "imitation_learning",
    "reinforcement_learning",
  ]);
  const progress = new Set([
    "tf_puzzle",
    "imitation_learning",
    "reinforcement_learning",
    "vla_lab",
    "world_model",
  ]);
  const target = document.getElementById("lesson-star-target")!;
  const open = document.getElementById("lesson-open-quiz")!;
  const lessons: string[] = registry.modeIds("lesson");
  assert.equal(lessons.length, 24);
  for (const id of lessons) {
    await manager.loadStage(id);
    assert.equal(manager.isStageReady(), true, id);
    lesson.open(id);
    assert.equal(open.hidden, !scored.has(id), id);
    lesson.close();
    assert.equal(target.querySelectorAll("details").length, 1, id);
    assert.equal(target.querySelectorAll(".lesson-progress").length, Number(progress.has(id)), id);
    const quiz = target.querySelector("details")!;
    assert.equal(quiz.open, false, id);
    assert.equal(quiz.id, scored.has(id) ? "guided-quiz" : "lesson-question-details", id);
    assert.equal(quiz.closest("[hidden]"), null, id);
    quiz.open = true;
    if (!scored.has(id)) {
      assert.match(quiz.querySelector("summary")!.textContent!, /星の評価には影響しません/, id);
      document.getElementById("lesson-answer-toggle")!.click();
      assert.equal(document.getElementById("lesson-answer")!.hidden, false, id);
      const restart = document.getElementById("lesson-check-restart")!;
      assert.equal(restart.hidden, id !== "pick_place", id);
      if (!restart.hidden) {
        const reset = t.mock.method(manager.getCurrent(), "reset");
        restart.click();
        assert.equal(reset.mock.callCount(), 1);
        assert.equal(quiz.open, false);
      }
    }
    if (quiz.open)
      target.querySelector<HTMLButtonElement>("#quiz-return, #lesson-check-return")!.click();
    assert.equal(quiz.open, false, id);
  }
  await manager.loadStage("delivery");
  assert.equal(target.hidden, true);
  assert.equal(target.querySelector(".lesson-progress, #guided-quiz"), null);
});

test("returning Home waits for its next lazy stage and keeps the briefing behind the stage menu", async (t) => {
  const { manager, intro, menu, lesson } = await boot(t, "http://localhost/", {
    delivery: { stars: 1 },
  });
  assert.equal(manager.getCurrentId(), "delivery");
  homeCard("game").click();
  assert.equal(intro.isShown(), false);
  assert.equal(manager.getCurrentId(), "follower");
  assert.equal(manager.isStageReady(), false, "The next stage must be imported on demand");
  await manager.whenStageReady();
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(manager.getCurrentId(), "follower");
  assert.equal(menu.isOpen(), true);
  assert.equal(lesson.isOpen(), false, "The delayed first-visit briefing must not cover the menu");
  assert.deepEqual(
    manager
      .getStages()
      .filter((stage) => stage.ros2)
      .map((stage) => stage.id),
    ["delivery", "follower"],
  );
  menu.closeMenu();
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(lesson.isOpen(), true, "Closing the menu must offer the deferred briefing");
  assert.equal(document.getElementById("lesson-title")!.textContent, "FOLLOWER");
});

test("language changes refresh the current stage caption without reloading", async (t) => {
  const { manager } = await boot(t, "http://localhost/?lang=ja");
  const caption = document.getElementById("topic-label")!;
  assert.match(caption.textContent!, /配達ミッション/);
  const stage = manager.getCurrent();
  document.querySelector<HTMLButtonElement>("#intro-screen [data-lang=en]")!.click();
  assert.equal(caption.textContent, `stage: ${stage.name}`);
  assert.equal(manager.getCurrent(), stage);
});

test("holding A from Home cannot immediately confirm the returning player's stage menu", async (t) => {
  const { manager, menu, gamepad } = await boot(t, "http://localhost/", { delivery: { stars: 3 } });
  const pad = { buttons: [{ pressed: true }], axes: [0, 0] };
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  gamepad.poll();
  await manager.whenStageReady();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(manager.getCurrentId(), "follower");
  assert.equal(menu.isOpen(), true);
  gamepad.poll();
  assert.equal(menu.isOpen(), true, "The same A press belongs to Home");
  pad.buttons[0].pressed = false;
  gamepad.poll();
  pad.buttons[0].pressed = true;
  gamepad.poll();
  assert.equal(menu.isOpen(), false, "A new press can select the highlighted stage");
});

test("Home uses a single progress snapshot for the menu and resume target", async (t) => {
  const { manager, menu } = await boot(t, "http://localhost/", { delivery: { stars: 2 } });
  const read = localStorage.getItem.bind(localStorage);
  let progressReads = 0;
  t.mock.method(localStorage, "getItem", (key: string) => {
    if (key === "robot_quest_progress_v5" && ++progressReads > 1) return null;
    return read(key);
  });
  homeCard("game").click();
  await manager.whenStageReady();
  assert.equal(manager.getCurrentId(), "follower");
  assert.equal(menu.isOpen(), true);
  assert.equal(progressReads, 1);
});

test("Home cannot reopen the old mode over a newer selection", async (t) => {
  const { manager, menu, modes } = await boot(t, "http://localhost/", { delivery: { stars: 1 } });
  homeCard("game").click();
  assert.equal(manager.getCurrentId(), "follower");
  assert.equal(manager.isStageReady(), false);
  menu.selectStage("navigation");
  await manager.whenStageReady();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(manager.getCurrentId(), "navigation");
  assert.equal(modes.getMode(), "lesson");
  assert.equal(menu.isOpen(), false);
});

test("returning to the same stage ID does not revive a superseded Home request", async (t) => {
  const { manager, menu } = await boot(t, "http://localhost/", { delivery: { stars: 1 } });
  homeCard("game").click();
  assert.equal(manager.getCurrentId(), "follower");
  menu.selectStage("delivery");
  menu.selectStage("follower");
  await manager.whenStageReady();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(manager.getCurrentId(), "follower");
  assert.equal(manager.isStageReady(), true);
  assert.equal(menu.isOpen(), false, "The explicit selection owns the screen");
});

test("returning to Home starts its scrollable card at the top", async (t) => {
  const { intro } = await boot(t, "http://localhost/");
  const card = document.querySelector<HTMLElement>(".intro-card")!;
  card.scrollTop = 440;
  intro.start();
  document.getElementById("home-toggle")!.click();
  assert.equal(card.scrollTop, 0);
  assert.ok(document.activeElement === homeCard("game"));
});
