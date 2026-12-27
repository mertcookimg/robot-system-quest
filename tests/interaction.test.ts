// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Exercise the real shell routing against the app DOM. Canvas pixels and
// physical controller drivers are outside this deterministic integration test.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let input: typeof import("../src/core/input");
let twoPlayer: typeof import("../src/lib/two_player");
let stageGamepads: typeof import("../src/lib/stage_gamepads");
let nav: typeof import("../src/lib/navpad");
let arm: typeof import("../src/lib/armpad");
let help: typeof import("../src/core/help");
let lesson: typeof import("../src/core/lesson_modal");
let menu: typeof import("../src/core/stage_menu");
let clear: typeof import("../src/core/clear_overlay");
let terminal: typeof import("../src/core/terminal_ui");
let loop: typeof import("../src/core/loop");
let manager: typeof import("../src/core/stage_manager");
let timers: typeof import("../src/core/stage_timers");
let ui: (typeof import("../src/core/dom"))["ui"];
let current: Stage;
let actualStage: Stage | undefined;
let makeBaseball: (typeof import("../src/stages/game/robo_baseball"))["makeRoboBaseball"];
let makeTennis: (typeof import("../src/stages/game/robo_tennis"))["makeRoboTennis"];
let makePubsub: (typeof import("../src/stages/lesson/pubsub_builder"))["makePubsub"];
let pageHidden = false;
let pads: Array<Gamepad | null> = [];
let updates = 0;
let elapsed = 0;
let draws = 0;
let actions = 0;
let forwardFrames = 0;
let rawInputFrames = 0;
let nexts = 0;
let restarts = 0;
let allClears = 0;
let canvasDowns = 0;
let canvasUps = 0;
let canvasLeaves = 0;
let rafId = 0;
const raf = new Map<number, FrameRequestCallback>();

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals([...SHELL_GLOBALS, "FocusEvent"], {
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = ++rafId;
      raf.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => raf.delete(id),
  });
  Object.defineProperty(document, "hidden", { configurable: true, get: () => pageHidden });
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => pads });
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 1 });
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  ui = (await server.ssrLoadModule("/src/core/dom.ts")).ui;
  input = (await server.ssrLoadModule("/src/core/input.ts")) as typeof input;
  twoPlayer = (await server.ssrLoadModule("/src/lib/two_player.ts")) as typeof twoPlayer;
  stageGamepads = (await server.ssrLoadModule(
    "/src/lib/stage_gamepads.ts",
  )) as typeof stageGamepads;
  nav = (await server.ssrLoadModule("/src/lib/navpad.ts")) as typeof nav;
  arm = (await server.ssrLoadModule("/src/lib/armpad.ts")) as typeof arm;
  help = (await server.ssrLoadModule("/src/core/help.ts")) as typeof help;
  menu = (await server.ssrLoadModule("/src/core/stage_menu.ts")) as typeof menu;
  clear = (await server.ssrLoadModule("/src/core/clear_overlay.ts")) as typeof clear;
  terminal = (await server.ssrLoadModule("/src/core/terminal_ui.ts")) as typeof terminal;
  manager = (await server.ssrLoadModule("/src/core/stage_manager.ts")) as typeof manager;
  timers = (await server.ssrLoadModule("/src/core/stage_timers.ts")) as typeof timers;
  loop = (await server.ssrLoadModule("/src/core/loop.ts")) as typeof loop;
  makeBaseball = (await server.ssrLoadModule("/src/stages/game/robo_baseball.ts")).makeRoboBaseball;
  makeTennis = (await server.ssrLoadModule("/src/stages/game/robo_tennis.ts")).makeRoboTennis;
  makePubsub = (await server.ssrLoadModule("/src/stages/lesson/pubsub_builder.ts")).makePubsub;
  current = {
    id: "navigation",
    name: "Navigation",
    lesson: "",
    lessonCmd: "",
    ros2: {
      title: "Fixture",
      summary: "",
      msgTypes: [],
      cli: [],
      realWorld: "",
      state: { nodes: [], topics: [] },
    },
    init() {},
    reset() {},
    dispose() {},
    update(dt) {
      updates++;
      elapsed += dt;
      const direct = twoPlayer.pollP1();
      if (direct.actionEdge) actions++;
      if (direct.fwd) forwardFrames++;
      if (
        stageGamepads
          .readStageGamepads()
          .some(
            (pad) =>
              pad && (pad.axes.some(Boolean) || pad.buttons.some((button) => button.pressed)),
          )
      )
        rawInputFrames++;
    },
    draw() {
      draws++;
    },
  };
  manager.setStages([current]);
  manager.buildGameContext(ui.canvas, {} as CanvasRenderingContext2D);
  menu.setupStageMenu({ getCurrentStageId: () => current.id, loadStage() {} });
  terminal.setupTerminal({
    getConcept: () => manager.getCurrent().ros2,
    getStageName: () => manager.getCurrent().name,
  });
  clear.setupClearOverlay({
    onRestart() {
      restarts++;
    },
    onNext() {
      nexts++;
    },
    showAllClear() {
      allClears++;
    },
  });
  const keyboard = await server.ssrLoadModule("/src/core/keyboard.ts");
  keyboard.setupKeyboard({
    getCurrentStageId: () => current.id,
    resetCurrentStage() {
      restarts++;
    },
  });
  lesson = (await server.ssrLoadModule("/src/core/lesson_modal.ts")) as typeof lesson;
  lesson.setupLessonModal(
    () => manager.getCurrentId(),
    undefined,
    () => manager.getCurrent(),
  );
  help.setupHelp();
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  gamepad.setupGamepad({ resetCurrentStage() {} });
  const touchpad = await server.ssrLoadModule("/src/lib/touchpad.ts");
  touchpad.setupTouchpad();
  const canvasTouch = await server.ssrLoadModule("/src/lib/canvas_touch.ts");
  canvasTouch.setupCanvasTouch(ui.canvas);
  nav.setNavpadCanvas(ui.canvas);
  ui.canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
  ui.canvas.tabIndex = 0;
  ui.canvas.addEventListener("mousedown", () => canvasDowns++);
  ui.canvas.addEventListener("mouseup", () => canvasUps++);
  ui.canvas.addEventListener("mouseleave", () => canvasLeaves++);
});

let frameTime = 0;
beforeEach((t) => {
  frameTime = performance.now();
  t.mock.method(performance, "now", () => frameTime);
  manager.setStages([current]);
  pads = [];
  pageHidden = false;
  localStorage.clear();
  localStorage.setItem("robot_audio", "off");
  timers.clearStageTimeouts();
  clear.close();
  menu.closeMenu();
  help.close();
  lesson.close();
  terminal.closePadPalette();
  terminal.resetForStage();
  document.body.classList.remove("stage-menu-open");
  for (const element of [ui.introScreen, ui.lessonModal, ui.allclearScreen])
    element.classList.remove("show");
  nav.deactivateNavpad();
  arm.reset();
  twoPlayer.setActive(false);
  twoPlayer.setActive(true);
  window.dispatchEvent(new Event("gamepaddisconnected"));
  window.dispatchEvent(new Event("focus"));
  ui.canvas.focus();
  input.clearAll();
  input.syncKeys();
  void manager.loadStage(current.id);
  updates =
    elapsed =
    draws =
    actions =
    forwardFrames =
    rawInputFrames =
    nexts =
    restarts =
    allClears =
    canvasDowns =
    canvasUps =
    canvasLeaves =
      0;
  raf.clear();
  loop.startLoop();
});

afterEach(() => {
  actualStage?.dispose();
  actualStage = undefined;
  timers.clearStageTimeouts();
  raf.clear();
  twoPlayer.setActive(false);
  nav.deactivateNavpad();
  document.getElementById("interaction-test-button")?.remove();
});

after(async () => {
  await browser?.dispose(server);
});

test("gamepad directions scroll long guides and help without moving the stage", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const lesson = await server.ssrLoadModule("/src/core/lesson_modal.ts");
  const { registerLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  registerLang({ en: { "navigation.lesson.title": "Navigation guide" } });
  for (const modal of [
    {
      element: ui.helpModal,
      selector: ".help-card",
      open: help.open,
      close: help.close,
      closeButton: 1,
    },
    {
      element: ui.lessonModal,
      selector: ".lesson-card",
      open: () => lesson.open(current.id),
      close: lesson.close,
      closeButton: 0,
    },
  ]) {
    const card = modal.element.querySelector<HTMLElement>(modal.selector)!;
    Object.defineProperty(card, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(card, "scrollHeight", { configurable: true, value: 1200 });
    modal.open();
    const before = updates;
    card.scrollTop = 0;
    pad([13]);
    for (let i = 0; i < 60; i++) gamepad.poll(1 / 60);
    assert.equal(card.scrollTop, 420);
    pad([], [0, 1, 0, 0]);
    for (let i = 0; i < 144; i++) gamepad.poll(1 / 144);
    assert.ok(Math.abs(card.scrollTop - 840) < 0.01);
    pad([12]);
    for (let i = 0; i < 120; i++) gamepad.poll(1 / 60);
    assert.equal(card.scrollTop, 0);
    frame();
    assert.equal(updates, before);
    assert.equal(canvasDowns, 0);
    pad();
    gamepad.poll();
    pad([modal.closeButton]);
    frame();
    assert.equal(modal.element.classList.contains("show"), false);
    // The dismissal press must not become an action on the next stage frame.
    frame();
    assert.equal(actions, 0);
    modal.close();
    pad();
    gamepad.poll();
    Reflect.deleteProperty(card, "clientHeight");
    Reflect.deleteProperty(card, "scrollHeight");
  }
});

test("lesson video links keep native keyboard activation and join the visible focus cycle", async () => {
  const lesson = await server.ssrLoadModule("/src/core/lesson_modal.ts");
  const { getLang, setLang, registerLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  const originalLang = getLang();
  registerLang({
    en: { "navigation.lesson.title": "Navigation guide" },
    ja: { "navigation.lesson.title": "ナビゲーションの説明" },
  });
  const link = document.getElementById("lesson-intro-video") as HTMLAnchorElement;
  try {
    setLang("en");
    lesson.open(current.id);
    frame();
    assert.equal(link.hidden, false);
    assert.equal(link.href, "https://www.youtube.com/watch?v=eAEYLMIAbHA&t=800s");
    assert.equal(document.activeElement, ui.lessonClose);
    key("Tab", "keydown", ui.lessonClose);
    assert.equal(document.activeElement, link);
    assert.equal(key("Enter", "keydown", link).defaultPrevented, false);
    assert.equal(key(" ", "keydown", link).defaultPrevented, false);
    assert.equal(lesson.isOpen(), true, "Native link keys must not dismiss the explanation");
    key("Tab", "keydown", link);
    assert.equal(document.activeElement, ui.lessonClose);
    ui.lessonClose.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.equal(document.activeElement, link);
    setLang("ja");
    frame();
    assert.equal(document.activeElement, link, "Changing language preserves the selected action");
    assert.equal(link.href, "https://www.youtube.com/watch?v=bnmi8m8xSAs&t=796s");

    link.style.display = "none";
    ui.lessonClose.focus();
    key("Tab", "keydown", ui.lessonClose);
    assert.equal(document.activeElement, ui.lessonClose, "CSS-hidden links are excluded");
    link.style.display = "";
    link.hidden = true;
    key("Tab", "keydown", ui.lessonClose);
    assert.equal(document.activeElement, ui.lessonClose, "Unavailable links are excluded");
  } finally {
    link.style.display = "";
    lesson.close();
    setLang(originalLang);
  }
});

test("lesson gamepad selects video with left/right, activates once, and retains close shortcuts", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const lesson = await server.ssrLoadModule("/src/core/lesson_modal.ts");
  const link = document.getElementById("lesson-intro-video") as HTMLAnchorElement;
  let opened = 0;
  const captureClick = (event: Event) => {
    event.preventDefault();
    opened++;
  };
  link.addEventListener("click", captureClick);
  try {
    lesson.open(current.id);
    frame();
    pad([14]);
    gamepad.poll();
    assert.equal(document.activeElement, link);
    gamepad.poll();
    assert.equal(document.activeElement, link, "Holding a direction selects only once");
    pad();
    gamepad.poll();
    pad([0]);
    gamepad.poll();
    gamepad.poll();
    assert.equal(opened, 1);
    assert.equal(lesson.isOpen(), true, "Watching video leaves the current explanation available");
    assert.equal(actions, 0);
    pad();
    gamepad.poll();
    pad([], [1, 0, 0, 0]);
    gamepad.poll();
    assert.equal(document.activeElement, ui.lessonClose, "The stick also selects native actions");
    pad();
    gamepad.poll();
    pad([0]);
    frame();
    assert.equal(lesson.isOpen(), false, "A activates the selected close button");
    frame();
    assert.equal(actions, 0, "Dismissal stays consumed on return to the stage");

    for (const button of [1, 9]) {
      pad();
      gamepad.poll();
      lesson.open(current.id);
      frame();
      link.focus();
      pad([button]);
      frame();
      assert.equal(lesson.isOpen(), false, "B and Start close even while the video is selected");
      frame();
      assert.equal(actions, 0);
    }
  } finally {
    link.removeEventListener("click", captureClick);
    lesson.close();
  }
});

test("Escape closes the explanation without cancelling a completed lesson waiting behind it", async (t) => {
  const { registerLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  registerLang({
    en: { "navigation.lesson.title": "Navigation guide" },
    ja: { "navigation.lesson.title": "ナビゲーションの説明" },
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  lesson.open(current.id);
  clear.show(
    2,
    "Completed while reading",
    { current, stages: [current], onRenderSelector() {} },
    { record: false },
  );
  assert.equal(clear.isOpen(), false);
  key("Escape", "keydown", ui.lessonClose);
  assert.equal(lesson.isOpen(), false);
  t.mock.timers.tick(100);
  assert.equal(clear.isOpen(), true, "The same Escape must not cancel the waiting result");
  assert.match(ui.clearStats.textContent!, /Completed while reading/);
});

function frame(milliseconds = 1000 / 60): void {
  frameTime += milliseconds;
  const callbacks = [...raf.values()];
  raf.clear();
  assert.ok(callbacks.length > 0, "The actual shell loop must remain scheduled");
  callbacks.forEach((callback) => callback(performance.now()));
}

function key(
  value: string,
  kind: "keydown" | "keyup" = "keydown",
  target: EventTarget = ui.canvas,
): KeyboardEvent {
  const event = new KeyboardEvent(kind, { key: value, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function pad(buttons: number[] = [], axes = [0, 0, 0, 0]): Gamepad {
  const controller = {
    id: "test controller",
    index: 0,
    connected: true,
    mapping: "standard",
    timestamp: 0,
    axes,
    buttons: Array.from({ length: 17 }, (_, index) => ({
      pressed: buttons.includes(index),
      touched: buttons.includes(index),
      value: buttons.includes(index) ? 1 : 0,
    })),
  } as Gamepad;
  pads = [controller];
  return controller;
}

function touch(target: Element, type: string, x = 100, y = 100): void {
  target.dispatchEvent(
    new browser.PointerEvent(type, {
      pointerType: "touch",
      pointerId: 1,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function loadActualStage(
  stage: Stage,
  contextOverrides: Partial<CanvasRenderingContext2D> = {},
): string[] {
  const drawing = {
    canvas: ui.canvas,
    measureText: (value: string) => ({ width: value.length * 7 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    ...contextOverrides,
  };
  const context = new Proxy(drawing, {
    get: (target, key) => Reflect.get(target, key) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  const publications: string[] = [];
  const game = manager.buildGameContext(ui.canvas, context);
  const publish = game.publish;
  game.publish = (topic, message) => {
    publications.push(topic);
    publish(topic, message);
  };
  manager.setStages([current, stage]);
  manager.loadStage(stage.id);
  actualStage = stage;
  timers.clearStageTimeouts();
  twoPlayer.setActive(false);
  ui.canvas.focus();
  return publications;
}

test("Navigation completion owns Enter and Retry, while all-clear also retains R", () => {
  nav.activateNavpad();
  clear.show(1, "Time <b>2.00 s</b>", {
    current,
    stages: [current, { ...current, id: "next-stage" }],
    onRenderSelector() {},
  });
  assert.ok(document.activeElement === ui.nextBtn);
  const event = key("Enter", "keydown", ui.nextBtn);
  nav.pollNavpad(null, 1 / 60);
  assert.equal(event.defaultPrevented, true);
  assert.equal(nexts, 1);
  assert.equal(clear.isOpen(), false);
  assert.equal(canvasDowns, 0, "Completion confirmation must not create a navigation goal");
  clear.show(1, "Time <b>2.00 s</b>", {
    current,
    stages: [current, { ...current, id: "next-stage" }],
    onRenderSelector() {},
  });
  key("r", "keydown", ui.nextBtn);
  assert.equal(restarts, 1);
  assert.equal(clear.isOpen(), false);
  ui.allclearScreen.classList.add("show");
  key("r");
  assert.equal(restarts, 2);
  assert.equal(ui.allclearScreen.classList.contains("show"), false);
});

test("an unrecorded 2P result keeps P1's best time and stars untouched", async () => {
  const rankings = (await server.ssrLoadModule(
    "/src/core/rankings.ts",
  )) as typeof import("../src/core/rankings");
  const progress = (await server.ssrLoadModule(
    "/src/core/progress.ts",
  )) as typeof import("../src/core/progress");
  const deps = { current, stages: [current], onRenderSelector() {} };

  clear.show(2, "Winner <b>P2</b><br>Time <b>2.10 s</b>", deps, {
    record: false,
    timeSeconds: 2.1,
  });
  assert.equal(clear.isOpen(), true, "The match result is still shown");
  assert.match(ui.stars.textContent!, /2P/);
  assert.equal(ui.stars.querySelector(".star"), null);
  assert.deepEqual(rankings.getTopTimes(current.id, 5), []);
  assert.equal(progress.loadProgress()[current.id], undefined);
  assert.equal(ui.clearStats.querySelector(".rankings"), null);
  clear.close();

  clear.show(3, "Time <b>5.00 s</b>", deps, { timeSeconds: 5 });
  assert.equal(ui.stars.querySelectorAll(".star.on").length, 3);
  assert.equal(ui.stars.querySelector(".match-note"), null);
  assert.deepEqual(rankings.getTopTimes(current.id, 5), [5]);
  assert.equal(progress.loadProgress()[current.id]?.stars, 3);
  clear.close();

  clear.show(1, "Winner <b>P2</b><br>Time <b>1.00 s</b>", deps, { record: false, timeSeconds: 1 });
  assert.deepEqual(rankings.getTopTimes(current.id, 5), [5], "A 2P time never becomes a record");
  assert.equal(progress.loadProgress()[current.id]?.stars, 3);
});

test("long completion results escape the canvas clip, scroll by keyboard and restore their DOM slot", () => {
  const originalNodes = [...ui.canvasWrap.childNodes];
  const deps = { current, stages: [current], onRenderSelector() {} };
  const stats = Array.from({ length: 30 }, (_, i) => `Result ${i}: <b>complete</b>`).join("<br>");
  clear.show(3, stats, deps, { record: false });
  assert.equal(ui.clearOverlay.parentElement, document.body);
  assert.equal(ui.clearStats.querySelectorAll("b").length, 30);
  assert.equal(document.activeElement, ui.nextBtn);
  const down = key("PageDown", "keydown", ui.nextBtn);
  assert.equal(down.defaultPrevented, true);
  assert.ok(ui.clearStats.scrollTop > 0, "Results can be read without moving the action focus");
  assert.equal(document.activeElement, ui.nextBtn);
  key("Home", "keydown", ui.nextBtn);
  assert.equal(ui.clearStats.scrollTop, 0);
  ui.clearStats.scrollTop = 120;
  clear.close();
  assert.deepEqual([...ui.canvasWrap.childNodes], originalNodes);
  clear.show(1, "Another result", deps, { record: false });
  assert.equal(ui.clearStats.scrollTop, 0, "A new result opens at its beginning");
  ui.nextBtn.click();
  assert.equal(clear.isOpen(), false);
  assert.equal(nexts, 1);
  assert.deepEqual([...ui.canvasWrap.childNodes], originalNodes);
});

test("only the clear that first completes every stage leads to the all-clear screen", async () => {
  const progress = (await server.ssrLoadModule(
    "/src/core/progress.ts",
  )) as typeof import("../src/core/progress");
  const other = { ...current, id: "other-stage" };
  const deps = { current, stages: [current, other], onRenderSelector() {} };
  progress.saveProgress(other.id, 3);

  clear.show(1, "Time <b>4.00 s</b>", deps);
  assert.match(ui.nextBtn.textContent ?? "", /View all clear/);
  ui.nextBtn.click();
  assert.equal(allClears, 1, "Completing the set shows the all-clear screen");
  assert.equal(nexts, 0);

  // Replaying any stage after 100% must continue to the next stage.
  clear.show(3, "Time <b>3.00 s</b>", deps);
  assert.doesNotMatch(ui.nextBtn.textContent ?? "", /View all clear/);
  ui.nextBtn.click();
  assert.equal(allClears, 1);
  assert.equal(nexts, 1);
});

test("all-clear lets keyboard users read all 38 results and resets its scroll on reopening", async () => {
  const allclear = await server.ssrLoadModule("/src/core/allclear.ts");
  allclear.setupAllClear(() => {});
  const stages = Array.from({ length: 38 }, (_, i) => ({ ...current, id: `review-${i}` }));
  allclear.show(stages);
  ui.allclearRestart.focus();
  assert.equal(ui.allclearStars.children.length, 38);
  const down = key("PageDown", "keydown", ui.allclearRestart);
  assert.equal(down.defaultPrevented, true);
  assert.ok(ui.allclearStars.scrollTop > 0);
  assert.equal(document.activeElement, ui.allclearRestart);
  allclear.hide();
  allclear.show(stages);
  assert.equal(ui.allclearStars.scrollTop, 0);
  allclear.hide();
});

test("holding R resets once instead of on every auto-repeat", () => {
  key("r");
  for (let i = 0; i < 5; i++) {
    ui.canvas.dispatchEvent(
      new KeyboardEvent("keydown", { key: "r", repeat: true, bubbles: true, cancelable: true }),
    );
  }
  assert.equal(restarts, 1);
  key("r", "keyup");
  key("r");
  assert.equal(restarts, 2, "A fresh press resets again");
});

test("Ctrl/Cmd/Alt shortcuts keep their native behavior and never hold a drive key", () => {
  for (const modifier of ["ctrlKey", "metaKey", "altKey"] as const) {
    const event = new KeyboardEvent("keydown", {
      key: "d",
      [modifier]: true,
      bubbles: true,
      cancelable: true,
    });
    ui.canvas.dispatchEvent(event);
    input.syncKeys();
    assert.equal(event.defaultPrevented, false, `${modifier}+D must reach the browser`);
    assert.equal(input.getKeys().has("d"), false);
    assert.equal(twoPlayer.pollP1().right, false);
  }
  const reload = new KeyboardEvent("keydown", {
    key: "r",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  ui.canvas.dispatchEvent(reload);
  assert.equal(reload.defaultPrevented, false, "Ctrl+R must still reload the page");
  assert.equal(restarts, 0);
});

test("releasing Cmd drops drive keys whose keyup macOS never sends", () => {
  key("d");
  input.syncKeys();
  assert.equal(input.getKeys().has("d"), true);
  assert.equal(twoPlayer.pollP1().right, true);
  key("Meta");
  key("Meta", "keyup");
  input.syncKeys();
  assert.equal(input.getKeys().has("d"), false);
  assert.equal(twoPlayer.pollP1().right, false);
});

test("confirming a menu cannot also trigger a match action, even on key repeat", () => {
  for (const [value, poll] of [
    [" ", twoPlayer.pollP1],
    ["Enter", twoPlayer.pollP2],
  ] as const) {
    menu.openMenu();
    assert.equal(key(value).defaultPrevented, true);
    assert.equal(menu.isOpen(), false);
    assert.equal(poll().action, false, "The menu owns the dismissal key");
    ui.canvas.dispatchEvent(
      new KeyboardEvent("keydown", { key: value, bubbles: true, repeat: true }),
    );
    assert.equal(poll().action, false, "Holding the dismissal key cannot trigger an action");
    key(value, "keyup");
    key(value);
    assert.equal(poll().actionEdge, true, "A fresh key press still controls the player");
    key(value, "keyup");
  }
});

test("match shortcuts are owned by the mounted match and ignore repeats and browser shortcuts", () => {
  const toggle = (options: KeyboardEventInit = {}) =>
    ui.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true, ...options }));
  toggle();
  assert.equal(twoPlayer.pollToggleEdge(), true);
  assert.equal(twoPlayer.pollToggleEdge(), false);
  for (const modifier of ["ctrlKey", "metaKey", "altKey", "repeat"]) {
    toggle({ [modifier]: true });
    assert.equal(twoPlayer.pollToggleEdge(), false, modifier);
  }
  toggle();
  twoPlayer.setActive(false);
  toggle();
  twoPlayer.setActive(true);
  assert.equal(twoPlayer.pollToggleEdge(), false, "Queued toggles cannot cross a stage change");
  toggle();
  assert.equal(twoPlayer.pollToggleEdge(), true);
});

test("focused stage buttons retain Space and Enter without triggering direct player actions", () => {
  const button = document.createElement("button");
  button.id = "interaction-test-button";
  button.textContent = "Start trial";
  ui.stageOverlay.appendChild(button);
  button.focus();
  for (const value of [" ", "Enter"]) {
    const event = key(value, "keydown", button);
    assert.equal(event.defaultPrevented, false, "Native button activation must remain available");
    assert.equal(twoPlayer.pollP1().action, false);
    assert.equal(twoPlayer.pollP2().action, false);
    key(value, "keyup", button);
  }
});

test("blur and hidden documents release shared keys and both direct-player key sets", () => {
  for (const interruption of ["blur", "hidden"] as const) {
    key("w");
    key("ArrowUp");
    input.syncKeys();
    assert.equal(input.getKeys().has("w"), true);
    assert.equal(twoPlayer.pollP1().fwd, true);
    assert.equal(twoPlayer.pollP2().fwd, true);
    if (interruption === "blur") window.dispatchEvent(new Event("blur"));
    else {
      pageHidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
    }
    assert.equal(input.getKeys().size, 0);
    assert.equal(twoPlayer.pollP1().fwd, false);
    assert.equal(twoPlayer.pollP2().fwd, false);
    const before = updates;
    frame();
    assert.equal(updates, before, "An inactive page must not advance game physics");
    pageHidden = false;
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(twoPlayer.pollP1().fwd, false, "Focus must not restore an old held key");
    key("w");
    assert.equal(twoPlayer.pollP1().fwd, true, "A fresh press must work after returning");
    key("w", "keyup");
    key("ArrowUp", "keyup");
  }
});

for (const hz of [30, 60, 120, 144]) {
  test("rendering at " + hz + " Hz keeps the same simulation time and input", () => {
    key("w");
    for (let i = 0; i < hz; i++) frame(1000 / hz);
    key("w", "keyup");
    assert.equal(draws, hz);
    assert.equal(updates, 60);
    assert.equal(forwardFrames, 60);
    assert.ok(Math.abs(elapsed - 1) < 1e-9);
  });
}

test("Home and hidden tabs suspend scene painting until the game is visible", () => {
  ui.introScreen.classList.add("show");
  frame();
  frame();
  assert.equal(draws, 0);
  assert.equal(updates, 0);
  ui.introScreen.classList.remove("show");
  frame();
  assert.equal(draws, 1);
  pageHidden = true;
  frame();
  assert.equal(draws, 1);
  pageHidden = false;
  frame();
  assert.equal(draws, 2);
  assert.equal(updates, 2);
});

test("help and stage menu pause updates while drawing continues", () => {
  const cases = [
    { name: "help", open: () => help.open(), close: () => help.close() },
    { name: "stage menu", open: () => menu.openMenu(), close: () => menu.closeMenu() },
  ];
  for (const item of cases) {
    pads = [];
    ui.canvas.focus();
    frame();
    const before = updates;
    const drawnBefore = draws;
    item.open();
    const controller = pad([12], [0, -1, 1, 0]);
    frame();
    assert.equal(updates, before, `${item.name} must pause stage updates`);
    assert.ok(draws > drawnBefore, `${item.name} must preserve scene rendering`);
    assert.equal(twoPlayer.pollP1().fwd, false, `${item.name} must block raw gamepad readers`);
    arm.poll();
    assert.equal(arm.rightStickX(), 0);
    nav.activateNavpad();
    nav.pollNavpad(controller, 1 / 60);
    assert.equal(canvasDowns, 0);
    nav.deactivateNavpad();
    pads = [];
    item.close();
    ui.canvas.focus();
    frame();
    assert.equal(updates, before + 1, `${item.name} must allow resuming after close`);
  }
});

test("terminal input, command controls and palette keep time running while capturing player input", () => {
  const cases = [
    ...["terminal-input", "terminal-command-select", "terminal-command-run"].map((id) => ({
      name: id,
      open: () => document.getElementById(id)!.focus(),
    })),
    { name: "palette", open: () => terminal.openPadPalette() },
  ];
  for (const item of cases) {
    item.open();
    const target = document.activeElement!;
    for (const value of ["w", "a", "s", "d"]) key(value, "keydown", target);
    ui.terminalInput.value = "ros2 topic list";
    key("Enter", "keydown", target);
    if (item.name === "terminal-command-run") (target as HTMLButtonElement).click();
    const controller = pad([0, 12], [0, -1, 1, 0]);
    const before = updates;
    const timeBefore = elapsed;
    const drawnBefore = draws;
    frame(50);
    assert.equal(updates, before + 3, `${item.name} must keep the lesson updating`);
    assert.ok(elapsed > timeBefore, `${item.name} must keep lesson time advancing`);
    assert.ok(draws > drawnBefore, `${item.name} must keep rendering`);
    assert.equal(actions, 0, `${item.name} must consume Enter and gamepad A`);
    assert.equal(forwardFrames, 0, `${item.name} must capture WASD and gamepad movement`);
    assert.equal(
      rawInputFrames,
      0,
      `${item.name} must also neutralize raw gamepad axes and buttons`,
    );
    assert.equal(input.getKeys().size, 0);
    assert.equal(twoPlayer.pollP1().fwd, false);
    arm.poll();
    assert.equal(arm.rightStickX(), 0);
    assert.equal(arm.buttonEdge(0), false);
    nav.activateNavpad();
    nav.pollNavpad(controller, 1 / 60);
    assert.equal(canvasDowns, 0);
    nav.deactivateNavpad();
    for (const value of ["w", "a", "s", "d", "Enter"]) key(value, "keyup", target);
    pads = [];
    terminal.closePadPalette();
    ui.canvas.focus();
  }
});

test("the first touch control press exits terminal capture and moves Navigation's cursor", () => {
  nav.pollNavpad(null, 0);
  const cursorY = () => parseFloat(document.getElementById("pad-cursor")!.style.top);
  const joystick = document.querySelector<HTMLElement>(".touch-joystick")!;
  joystick.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  for (const owner of [
    "terminal-input",
    "terminal-command-select",
    "terminal-command-run",
    "palette",
  ]) {
    for (const selector of [".touch-up", ".touch-joystick", ".touch-cancel"]) {
      if (owner === "palette") terminal.openPadPalette();
      else document.getElementById(owner)!.focus();
      const button = document.querySelector<HTMLElement>(selector)!;
      const before = updates;
      const positionBefore = cursorY();
      touch(button, "pointerdown", 50, 0);
      assert.ok(document.activeElement === ui.canvas, `${owner}: ${selector} restores focus`);
      assert.equal(terminal.isPadPaletteOpen(), false);
      frame();
      assert.equal(updates, before + 1, "Returning to controls must not pause a simulation tick");
      assert.equal(
        cursorY() < positionBefore,
        selector !== ".touch-cancel",
        `${owner}: the same first gesture must move the goal cursor`,
      );
      const positionAfter = cursorY();
      touch(button, "pointerup", 50, 0);
      frame();
      assert.equal(cursorY(), positionAfter, "Releasing touch must stop the goal cursor");
    }
  }
});

test("hover, unrelated clicks and background gestures do not release terminal capture", () => {
  ui.terminalInput.focus();
  touch(ui.canvas, "pointermove");
  touch(document.body, "pointerdown");
  assert.ok(document.activeElement === ui.terminalInput);

  const interruptions = [
    { open: () => help.open(), close: () => help.close() },
    {
      open: () => window.dispatchEvent(new Event("blur")),
      close: () => window.dispatchEvent(new Event("focus")),
    },
  ];
  for (const interruption of interruptions) {
    ui.terminalInput.focus();
    interruption.open();
    const focused = document.activeElement;
    for (const target of [ui.canvas, document.querySelector(".touch-up")!]) {
      touch(target, "pointerdown");
      assert.ok(document.activeElement === focused, "A paused surface must keep its focus");
      frame();
      assert.equal(input.getKeys().has("w"), false);
      touch(target, "pointerup");
    }
    interruption.close();
  }
});

for (const closeButton of [1, 10]) {
  test(`closing the terminal with ${closeButton === 1 ? "B" : "L3"} keeps updates live and consumes the frame's input`, () => {
    terminal.openPadPalette();
    pad();
    frame();
    const before = updates;
    pad([closeButton, 0, 12], [0, -1, 1, 0]);
    frame();
    assert.equal(terminal.isPadPaletteOpen(), false);
    assert.ok(document.activeElement === ui.canvas);
    assert.equal(updates, before + 1, "Closing the palette must not skip a simulation tick");
    assert.equal(actions, 0, "A pressed while dismissing the terminal belongs to the terminal");
    assert.equal(forwardFrames, 0, "Raw gamepad axes must stay neutral for the dismissal frame");
    assert.equal(rawInputFrames, 0, "Direct gamepad readers must also consume the dismissal frame");
    pad();
    frame();
    pad([0], [0, -1, 0, 0]);
    frame();
    assert.equal(actions, 1, "A fresh action must reach the stage after dismissal");
    assert.equal(forwardFrames, 1, "Fresh movement must reach the stage after dismissal");
  });
}

test("A used for terminal commands does not also trigger a game action and fresh presses resume", () => {
  terminal.openPadPalette();
  pad();
  frame();
  const before = ui.terminalBody.querySelectorAll(".tline-cmd").length;
  pad([0]);
  frame();
  assert.equal(updates, 2, "Terminal commands must leave simulation updates running");
  assert.equal(actions, 0);
  assert.equal(ui.terminalBody.querySelectorAll(".tline-cmd").length, before + 1);
  assert.equal(twoPlayer.pollP1().actionEdge, false);
  arm.poll();
  assert.equal(arm.buttonEdge(0), false);
  terminal.closePadPalette();
  ui.canvas.focus();
  frame();
  assert.equal(actions, 0, "A held while closing the palette must not become a new action");
  pad();
  frame();
  pad([0]);
  frame();
  assert.equal(actions, 1, "A fresh controller press must still reach the stage");
});

test("Feedforward keeps moving and publishing current odometry while the terminal is in use", async () => {
  const { makeFeedforwardController } = await server.ssrLoadModule(
    "/src/stages/lesson/feedforward_controller.ts",
  );
  const topics = (await server.ssrLoadModule(
    "/src/core/topic_monitor.ts",
  )) as typeof import("../src/core/topic_monitor");
  const lesson = makeFeedforwardController() as Stage;
  loadActualStage(lesson);
  (document.getElementById("be-run") as HTMLButtonElement).click();
  const advance = () => {
    for (let index = 0; index < 4; index++) {
      frame(50);
    }
  };
  const currentOdometry = () => topics.recentMessages("/robot/odom", 1)[0];

  ui.terminalInput.focus();
  advance();
  const first = currentOdometry();
  assert.ok(first, "The running lesson must publish odometry with terminal input focused");
  assert.match(ui.info.textContent ?? "", /mode:\s+running/);

  const select = document.getElementById("terminal-command-select") as HTMLSelectElement;
  select.focus();
  select.value = "ros2 topic echo /robot/odom";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  advance();
  const second = currentOdometry();
  assert.ok(second.ts > first.ts, "Selecting an inspection command must keep topics live");
  assert.notEqual(
    second.msg,
    first.msg,
    "Autonomous motion must continue while selecting a command",
  );

  const run = document.getElementById("terminal-command-run") as HTMLButtonElement;
  run.focus();
  advance();
  const third = currentOdometry();
  assert.ok(third.ts > second.ts, "The Run control must not pause the lesson");
  assert.notEqual(third.msg, second.msg);
  run.click();
  assert.ok(
    ui.terminalBody.textContent?.includes(third.msg),
    "Terminal echo must show odometry from the still-running lesson",
  );

  terminal.openPadPalette();
  advance();
  const fourth = currentOdometry();
  assert.ok(fourth.ts > third.ts, "The gamepad palette must keep topics live");
  assert.notEqual(fourth.msg, third.msg, "The robot must keep moving while inspecting via gamepad");
  assert.match(ui.info.textContent ?? "", /t:\s+0\.80\s*\/\s*1\.00 s/);
});

test("a visible Help dialog consumes held A while raw players, arm and Navigation remain idle", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  pad([0, 12], [0, -1, 1, -1]);
  gamepad.poll();
  help.open();
  nav.activateNavpad();
  frame();
  assert.equal(help.isOpen(), true);
  assert.equal(updates, 0);
  assert.equal(actions, 0);
  assert.equal(canvasDowns, 0);
  assert.equal(twoPlayer.pollP1().action, false);
  arm.poll();
  assert.equal(arm.buttonDown(0), false);
  assert.equal(arm.rightStickY(), 0);
  assert.equal(input.getKeys().size, 0);
});

test("opening a modal cancels a Navigation drag and held A does not start another goal on dismissal", () => {
  nav.activateNavpad();
  pad([0]);
  frame();
  assert.equal(canvasDowns, 1);
  help.open();
  frame();
  assert.equal(canvasLeaves, 1, "The interrupted drag must be cancelled");
  help.close();
  frame();
  assert.equal(canvasDowns, 1, "Held A must not silently create a new goal after dismissal");
  pad();
  frame();
  pad([0]);
  frame();
  assert.equal(canvasDowns, 2, "A fresh press may create a new goal");
  pad();
  frame();
  const releasedGoals = canvasUps;
  key("Enter");
  frame();
  assert.equal(canvasDowns, 3);
  const cancelled = canvasLeaves;
  key("Escape");
  key("Enter", "keyup");
  frame();
  assert.equal(canvasLeaves, cancelled + 1, "Escape must cancel an active keyboard drag");
  assert.equal(
    canvasUps,
    releasedGoals,
    "Releasing Enter after cancellation must not submit a goal",
  );
});

test("UI dismissal and stage reinitialization consume controller actions before play resumes", () => {
  const cases = [
    { name: "help", open: () => help.open(), closed: () => !help.isOpen(), button: 1 },
    { name: "menu", open: () => menu.openMenu(), closed: () => !menu.isOpen(), button: 1 },
    {
      name: "lesson briefing",
      open: () => lesson.open(current.id),
      closed: () => !ui.lessonModal.classList.contains("show"),
      button: 0,
    },
  ];
  for (const item of cases) {
    pad();
    ui.canvas.focus();
    frame();
    item.open();
    const before = updates;
    const beforeActions = actions;
    pad([item.button]);
    frame();
    assert.equal(item.closed(), true, `${item.name} must close through its controller button`);
    assert.equal(updates, before, `${item.name} must consume its dismissal frame`);
    frame();
    assert.equal(actions, beforeActions, `${item.name} must not leak its held button into play`);
    pad();
    frame();
  }

  const reinitializeInputs = () => {
    twoPlayer.resetEdges();
    arm.reset();
  };
  const receiving: Stage = {
    ...current,
    id: "receiving-stage",
    init: reinitializeInputs,
    reset: reinitializeInputs,
  };
  manager.setStages([current, receiving]);
  manager.buildGameContext(
    ui.canvas,
    new Proxy(
      { canvas: ui.canvas },
      { get: (target, key) => (key === "canvas" ? target.canvas : () => {}) },
    ) as unknown as CanvasRenderingContext2D,
  );
  const beforeActions = actions;
  pad([0]);
  manager.loadStage(receiving.id);
  frame();
  arm.poll();
  assert.equal(actions, beforeActions, "Stage initialization must retain the consumed A edge");
  assert.equal(arm.buttonEdge(0), false);
  manager.resetCurrent();
  frame();
  arm.poll();
  assert.equal(actions, beforeActions, "Retry must retain the consumed A edge");
  assert.equal(arm.buttonEdge(0), false);
  pad();
  frame();
  arm.poll();
  pad([0]);
  frame();
  arm.poll();
  assert.equal(actions, beforeActions + 1);
  assert.equal(arm.buttonEdge(0), true, "Fresh arm commands remain usable after reinitialization");
});

test("Select closes the stage menu without leaking held Start into block-program CLEAR", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  const { makeFeedforwardController } = await server.ssrLoadModule(
    "/src/stages/lesson/feedforward_controller.ts",
  );
  loadActualStage(makeFeedforwardController());
  blockpad.setBlockpadGamepadDisabled(false);
  const editor = document.getElementById("block-editor")!;
  const offsetParent = Object.getOwnPropertyDescriptor(editor, "offsetParent");
  // Happy DOM has no layout; expose the real editor as a visible pad target.
  Object.defineProperty(editor, "offsetParent", { configurable: true, value: document.body });
  const rows = () => document.querySelectorAll("#be-program .be-block").length;
  try {
    assert.equal(rows(), 2, "The actual lesson supplies its initial program");
    pad();
    gamepad.poll();
    menu.openMenu();
    gamepad.poll();
    assert.equal(menu.isOpen(), true);

    pad([8, 9]); // Select closes the menu while Start is also held.
    gamepad.poll();
    assert.equal(menu.isOpen(), false);
    assert.equal(rows(), 2, "The close gesture must not clear the program in the same frame");
    gamepad.poll();
    pad([9]); // Release Select; keep Start held while control returns to the editor.
    gamepad.poll();
    assert.equal(rows(), 2, "Holding Start after dismissal must remain consumed");

    menu.openMenu();
    gamepad.poll();
    key("Escape");
    assert.equal(menu.isOpen(), false);
    gamepad.poll();
    assert.equal(rows(), 2, "Closing with the keyboard also preserves held Start");

    pad();
    gamepad.poll();
    pad([9]);
    gamepad.poll();
    assert.equal(rows(), 0, "A newly pressed Start still performs CLEAR in the editor");
  } finally {
    if (offsetParent) Object.defineProperty(editor, "offsetParent", offsetParent);
    else Reflect.deleteProperty(editor, "offsetParent");
  }
});

test("Tennis pointer movement respects terminal capture, modals and inactive pages", () => {
  const tennis = makeTennis();
  const positions: number[][] = [];
  loadActualStage(tennis, { translate: (x, y) => positions.push([x, y]) });
  const pointer = (type: string, x: number, y: number) =>
    ui.canvas.dispatchEvent(
      new browser.PointerEvent(type, { pointerType: "mouse", clientX: x, clientY: y }),
    );
  const playerPosition = () => {
    positions.length = 0;
    tennis.draw();
    return positions[0];
  };
  tennis.update(1);
  pointer("pointerdown", 112, 317);
  tennis.update(0); // Serve so pointer movement is no longer locked to the baseline.
  pointer("pointermove", 160, 220);
  assert.deepEqual(playerPosition(), [160, 220]);

  ui.terminalInput.focus();
  pointer("pointermove", 300, 350);
  assert.deepEqual(playerPosition(), [160, 220], "Hovering must not interrupt terminal typing");
  assert.ok(document.activeElement === ui.terminalInput);
  pointer("pointerdown", 160, 220);
  assert.ok(document.activeElement === ui.canvas, "An explicit click returns control to the game");

  const interruptions = [
    { open: () => help.open(), close: () => help.close() },
    { open: () => menu.openMenu(), close: () => menu.closeMenu() },
    {
      open: () => window.dispatchEvent(new Event("blur")),
      close: () => window.dispatchEvent(new Event("focus")),
    },
    {
      open: () => {
        pageHidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
      },
      close: () => {
        pageHidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    },
  ];
  for (const interruption of interruptions) {
    interruption.open();
    pointer("pointermove", 300, 350);
    pointer("pointerdown", 300, 350);
    assert.deepEqual(playerPosition(), [160, 220], "Paused pointer input must not move the robot");
    interruption.close();
    ui.canvas.focus();
    frame();
    assert.deepEqual(playerPosition(), [160, 220], "Resuming must retain the paused position");
  }
  pointer("pointermove", 260, 180);
  assert.deepEqual(playerPosition(), [260, 180], "Fresh pointer movement must work after resuming");
});

test("Tennis accepts the first canvas tap after terminal inspection", () => {
  const tennis = makeTennis();
  loadActualStage(tennis);
  for (const owner of [
    "terminal-input",
    "terminal-command-select",
    "terminal-command-run",
    "palette",
  ]) {
    tennis.reset();
    tennis.update(1);
    if (owner === "palette") terminal.openPadPalette();
    else document.getElementById(owner)!.focus();
    frame();
    assert.match(ui.info.textContent ?? "", /RALLY\s+0/);
    touch(ui.canvas, "pointerdown", 112, 317);
    touch(ui.canvas, "pointerup", 112, 317);
    assert.ok(document.activeElement === ui.canvas, `${owner}: a canvas tap restores focus`);
    assert.equal(terminal.isPadPaletteOpen(), false);
    frame();
    assert.match(ui.info.textContent ?? "", /RALLY\s+1/, `${owner}: the first tap must serve`);
  }
});

test("Tennis discards pointer actions during modal and page interruptions", () => {
  const tennis = makeTennis();
  loadActualStage(tennis);
  const click = () => {
    touch(ui.canvas, "pointerdown");
    touch(ui.canvas, "pointerup");
  };
  const interruptions = [
    {
      name: "help",
      open: () => help.open(),
      close: () => help.close(),
      drawWhilePaused: true,
    },
    {
      name: "blur",
      open: () => window.dispatchEvent(new Event("blur")),
      close: () => window.dispatchEvent(new Event("focus")),
      drawWhilePaused: false,
    },
    {
      name: "hidden",
      open: () => {
        pageHidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
      },
      close: () => {
        pageHidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
      drawWhilePaused: false,
    },
  ];
  for (const interruption of interruptions) {
    for (const clickBeforePause of [false, true]) {
      tennis.reset();
      tennis.update(1); // Human serve is ready and waits for a new action.
      if (clickBeforePause) click();
      interruption.open();
      if (!clickBeforePause) click();
      if (interruption.drawWhilePaused) frame();
      interruption.close();
      ui.canvas.focus();
      frame();
      assert.match(
        ui.info.textContent ?? "",
        /RALLY\s+0/,
        `${interruption.name} must discard clicks`,
      );
      click();
      frame();
      assert.match(
        ui.info.textContent ?? "",
        /RALLY\s+1/,
        "A fresh click must serve after resuming",
      );
    }
  }
});

test("Baseball keeps pitching during terminal inspection and accepts the first returning tap", () => {
  const baseball = makeBaseball();
  const publications = loadActualStage(baseball);
  const click = () => {
    touch(ui.canvas, "pointerdown", 600, 250);
    touch(ui.canvas, "pointerup", 600, 250);
  };
  const count = (topic: string) => publications.filter((value) => value === topic).length;

  for (const queuedBeforeFocus of [false, true]) {
    baseball.reset();
    ui.canvas.focus();
    baseball.update(0.8); // Ready -> pitch, so a stale swing would publish /bat/swing.
    const swingsBefore = count("/bat/swing");
    const pitchesBefore = count("/pitch/trajectory");
    if (queuedBeforeFocus) click();
    ui.terminalInput.focus();
    key("e", "keydown", ui.terminalInput);
    key("e", "keyup", ui.terminalInput);
    for (let index = 0; index < 4; index++) {
      frame(50);
    }
    assert.ok(
      count("/pitch/trajectory") > pitchesBefore,
      "Terminal focus must keep the actual pitch simulation and topics advancing",
    );
    assert.equal(
      count("/bat/swing"),
      swingsBefore,
      queuedBeforeFocus
        ? "A queued swing must be discarded on focus"
        : "Terminal input must not swing",
    );
    click();
    assert.ok(document.activeElement === ui.canvas);
    frame(50);
    assert.equal(count("/bat/swing"), swingsBefore + 1, "A fresh canvas click must still swing");
  }
});

test("Baseball ignores briefing A, terminal typing, native buttons and browser shortcuts", () => {
  const baseball = makeBaseball();
  const publications = loadActualStage(baseball);
  baseball.update(0.8); // Advance ready -> pitch, where a swing has observable consequences.
  pad();
  frame();
  lesson.open(baseball.id);
  pad([0]);
  frame();
  assert.equal(ui.lessonModal.classList.contains("show"), false);
  frame();
  assert.equal(publications.includes("/bat/swing"), false, "Briefing A must not swing the bat");
  pad();
  frame();

  help.open();
  key("e", "keydown", ui.helpModal);
  key("e", "keyup", ui.helpModal);
  frame();
  help.close();
  ui.terminalInput.focus();
  key("e", "keydown", ui.terminalInput);
  key("e", "keyup", ui.terminalInput);
  const button = document.createElement("button");
  button.id = "interaction-test-button";
  ui.stageOverlay.appendChild(button);
  button.focus();
  assert.equal(key(" ", "keydown", button).defaultPrevented, false);
  key(" ", "keyup", button);
  ui.canvas.focus();
  frame();
  assert.equal(publications.includes("/bat/swing"), false, "UI keys must not queue a later swing");

  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    for (const value of ["e", " "]) {
      const event = new KeyboardEvent("keydown", {
        key: value,
        bubbles: true,
        cancelable: true,
        ...modifiers,
      });
      ui.canvas.dispatchEvent(event);
      assert.equal(event.defaultPrevented, false);
      frame();
      assert.equal(publications.includes("/bat/swing"), false, "Shortcuts must not swing the bat");
      key(value, "keyup");
    }
  }

  for (const interruption of ["blur", "hidden"] as const) {
    key("e");
    if (interruption === "blur") window.dispatchEvent(new Event("blur"));
    else {
      pageHidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
    }
    pageHidden = false;
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    frame();
    assert.equal(
      publications.includes("/bat/swing"),
      false,
      `${interruption} must clear a queued swing`,
    );
    key("e", "keyup");
  }

  pad([0]);
  frame();
  assert.equal(
    publications.filter((topic) => topic === "/bat/swing").length,
    1,
    "A fresh press must still swing in the actual game",
  );
});

test("Pub/Sub Builder ignores the briefing press and accepts a fresh two-port connection", () => {
  const builder = makePubsub();
  const publications = loadActualStage(builder);
  const initialStatus = ui.status.textContent;
  pad();
  frame();
  lesson.open(builder.id);
  pad([0]);
  frame();
  frame();
  assert.equal(ui.lessonModal.classList.contains("show"), false);
  assert.equal(ui.status.textContent, initialStatus, "Briefing A must not select the first port");
  assert.equal(publications.includes("/cmd_vel"), false);

  pad();
  frame();
  pad([0]);
  frame();
  assert.notEqual(ui.status.textContent, initialStatus, "Fresh A selects the output port");
  pad([15]);
  frame();
  pad([0]);
  frame();
  builder.update(0.3);
  assert.equal(
    publications.includes("/cmd_vel"),
    true,
    "Fresh navigation and confirmation must complete a working ROS connection",
  );
});

test("Pub/Sub Builder accepts a complete touch drag immediately after terminal inspection", () => {
  const builder = makePubsub();
  const publications = loadActualStage(builder);
  ui.terminalInput.focus();
  frame();
  touch(ui.canvas, "pointerdown", 330, 170);
  assert.ok(document.activeElement === ui.canvas);
  assert.equal(canvasDowns, 1, "The returning touch must reach the mouse-driven puzzle once");
  touch(ui.canvas, "pointermove", 470, 170);
  touch(ui.canvas, "pointerup", 470, 170);
  builder.update(0.3);
  assert.ok(publications.includes("/cmd_vel"), "The first drag must form a working connection");
});

test("short screens keep the scene and every touch control together, then restore portrait order", (t) => {
  t.after(() => browser.happyDOM.setWindowSize({ width: 1024, height: 768 }));
  const pad = document.getElementById("touchpad")!;
  const originalSceneParent = ui.canvasWrap.parentElement;
  const originalPadParent = pad.parentElement;
  const originalPadPrevious = pad.previousElementSibling;
  const buttons = [...pad.querySelectorAll("button")];
  ui.canvas.focus();
  for (const [width, height] of [
    [568, 300],
    [667, 375],
    [844, 390],
    [932, 430],
    [1024, 430],
  ]) {
    browser.happyDOM.setWindowSize({ width, height });
    const row = document.querySelector(".touch-play-row")!;
    assert.ok(row, `${width} × ${height} uses the short layout`);
    assert.equal(ui.canvasWrap.parentElement, row);
    assert.equal(pad.parentElement, row);
    assert.equal(
      row.children.length,
      2,
      "Readouts and parameter panels must remain outside the following row",
    );
    assert.deepEqual(
      [...pad.querySelectorAll("button")],
      buttons,
      "Resizing must preserve every control",
    );
    assert.equal(document.querySelectorAll(".touch-play-row").length, 1);
    assert.ok(document.activeElement === ui.canvas, "Resizing must retain the focused control");
  }
  browser.happyDOM.setWindowSize({ width: 390, height: 844 });
  assert.equal(document.querySelector(".touch-play-row"), null);
  assert.equal(document.body.classList.contains("short-touch-layout"), false);
  assert.equal(ui.canvasWrap.parentElement, originalSceneParent);
  assert.equal(pad.parentElement, originalPadParent);
  assert.equal(pad.previousElementSibling, originalPadPrevious);
  assert.ok(document.activeElement === ui.canvas);
});

test("rotating a held touch control releases movement and cancels a Navigation goal drag", (t) => {
  t.after(() => browser.happyDOM.setWindowSize({ width: 1024, height: 768 }));
  browser.happyDOM.setWindowSize({ width: 844, height: 390 });
  const up = document.querySelector(".touch-up")!;
  const ok = document.querySelector(".touch-ok")!;
  touch(up, "pointerdown");
  touch(ok, "pointerdown");
  nav.pollNavpad(null, 1 / 60);
  assert.equal(canvasDowns, 1);
  browser.happyDOM.setWindowSize({ width: 390, height: 844 });
  assert.equal(document.querySelector(".touch-button.pressed"), null);
  assert.equal(canvasLeaves, 1, "A drag interrupted by rotation must be cancelled");
  nav.pollNavpad(null, 1 / 60);
  const y = document.getElementById("pad-cursor")!.style.top;
  nav.pollNavpad(null, 1 / 60);
  assert.equal(document.getElementById("pad-cursor")!.style.top, y);
  assert.equal(canvasUps, 0, "Rotation must not send an unintended goal");
  touch(ok, "pointerdown");
  nav.pollNavpad(null, 1 / 60);
  touch(ok, "pointerup");
  nav.pollNavpad(null, 1 / 60);
  assert.equal(canvasDowns, 2);
  assert.equal(canvasUps, 1, "A fresh goal still works after rotation");
});

test("short layout survives camera-stage reparenting and repeated stage navigation", async (t) => {
  t.after(() => browser.happyDOM.setWindowSize({ width: 1024, height: 768 }));
  t.mock.method(browser.HTMLCanvasElement.prototype, "getContext", function () {
    const pixels = (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    });
    return new Proxy(
      { canvas: this },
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
    );
  });
  browser.happyDOM.setWindowSize({ width: 844, height: 390 });
  const camera = (
    await server.ssrLoadModule("/src/stages/lesson/object_detection.ts")
  ).default.build();
  loadActualStage(camera);
  const view = document.querySelector(".object-detection-view")!;
  const pad = document.getElementById("touchpad")!;
  const row = document.querySelector(".touch-play-row")!;
  assert.ok(view.contains(row));
  assert.ok(row.contains(ui.canvasWrap));
  assert.ok(row.contains(pad));
  assert.ok(!row.contains(document.querySelector(".object-detection-readout")));
  await manager.loadStage(current.id);
  actualStage = undefined;
  assert.equal(document.querySelector(".object-detection-view"), null);
  assert.ok(ui.canvas.isConnected);
  assert.ok(pad.isConnected, "Camera disposal must not remove the shared touchpad");
  assert.equal(document.querySelectorAll(".touch-play-row").length, 1);
  assert.equal(ui.canvasWrap.parentElement, pad.parentElement);
  await manager.loadStage(current.id);
  assert.equal(document.querySelectorAll(".touch-play-row").length, 1);
});

test("dialog and menu dismissal cannot activate or leave the underlying gamepad panel", async () => {
  const { registerLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  registerLang({
    en: { "navigation.lesson.title": "Navigation guide" },
    ja: { "navigation.lesson.title": "ナビゲーションの説明" },
  });
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const overlayPad = await server.ssrLoadModule("/src/lib/overlaypad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  blockpad.setBlockpadGamepadDisabled(true);
  const panel = document.createElement("div");
  panel.innerHTML = "<button>Step</button><button>Run</button>";
  ui.stageOverlay.append(panel);
  for (const el of [panel, ...panel.children])
    Object.defineProperty(el, "offsetParent", { configurable: true, value: document.body });
  let activations = 0;
  panel.addEventListener("click", () => activations++);
  const cases = [
    { open: () => lesson.open(current.id), buttons: [0], closed: () => !lesson.isOpen() },
    { open: () => help.open(), buttons: [1], closed: () => !help.isOpen() },
    { open: () => menu.openMenu(), buttons: [8, 0, 13], closed: () => !menu.isOpen() },
  ];
  try {
    for (const item of cases) {
      overlayPad.unregisterOverlayPad();
      overlayPad.registerOverlayPad(panel);
      await Promise.resolve();
      pad();
      gamepad.poll();
      item.open();
      gamepad.poll();
      pad(item.buttons);
      gamepad.poll();
      assert.equal(item.closed(), true);
      for (let i = 0; i < 3; i++) gamepad.poll();
      assert.equal(activations, 0, "A used by another UI must not execute Step or Run");
      assert.equal(
        overlayPad.isOverlayPadActive(),
        true,
        "B used to close help must not leave the panel",
      );
      assert.equal(
        document.activeElement,
        panel.firstElementChild,
        "Held menu directions must not move panel focus",
      );
      pad();
      gamepad.poll();
    }
    pad([0]);
    gamepad.poll();
    assert.equal(activations, 1, "A fresh press must still execute the selected command");
  } finally {
    blockpad.setBlockpadGamepadDisabled(false);
    overlayPad.unregisterOverlayPad();
    panel.remove();
  }
});

test("held UI confirmation stays consumed when the lesson recreates its gamepad panel", async () => {
  const { registerLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  registerLang({
    en: { "navigation.lesson.title": "Navigation guide" },
    ja: { "navigation.lesson.title": "ナビゲーションの説明" },
  });
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const overlayPad = await server.ssrLoadModule("/src/lib/overlaypad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  blockpad.setBlockpadGamepadDisabled(true);
  const panel = document.createElement("div");
  panel.innerHTML = "<button>Run</button>";
  ui.stageOverlay.append(panel);
  for (const el of [panel, ...panel.children])
    Object.defineProperty(el, "offsetParent", { configurable: true, value: document.body });
  let activations = 0;
  panel.addEventListener("click", () => activations++);
  try {
    overlayPad.registerOverlayPad(panel);
    await Promise.resolve();
    pad();
    gamepad.poll();
    lesson.open(current.id);
    assert.equal(lesson.isOpen(), true);
    pad([0]);
    gamepad.poll();
    overlayPad.unregisterOverlayPad(panel);
    overlayPad.registerOverlayPad(panel);
    await Promise.resolve();
    gamepad.poll();
    assert.equal(activations, 0, "Recreating controls must not revive the dismissal press");
    pad();
    gamepad.poll();
    pad([0]);
    gamepad.poll();
    assert.equal(activations, 1);
  } finally {
    blockpad.setBlockpadGamepadDisabled(false);
    overlayPad.unregisterOverlayPad();
    panel.remove();
  }
});

test("closing help preserves the gamepad select list until a fresh cancel press", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const overlayPad = await server.ssrLoadModule("/src/lib/overlaypad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  blockpad.setBlockpadGamepadDisabled(true);
  const panel = document.createElement("div");
  panel.innerHTML = "<select><option>Sequence</option><option>Fallback</option></select>";
  ui.stageOverlay.append(panel);
  for (const el of [panel, ...panel.children])
    Object.defineProperty(el, "offsetParent", { configurable: true, value: document.body });
  try {
    overlayPad.registerOverlayPad(panel);
    await Promise.resolve();
    pad();
    gamepad.poll();
    pad([0]);
    gamepad.poll();
    assert.equal(overlayPad.isOverlayListOpen(), true);
    pad();
    gamepad.poll();
    help.open();
    gamepad.poll();
    pad([1]);
    gamepad.poll();
    gamepad.poll();
    assert.equal(help.isOpen(), false);
    assert.equal(
      overlayPad.isOverlayListOpen(),
      true,
      "Closing help must not cancel the pending selection",
    );
    pad();
    gamepad.poll();
    pad([1]);
    gamepad.poll();
    assert.equal(overlayPad.isOverlayListOpen(), false);
    assert.equal(overlayPad.isOverlayPadActive(), true);
  } finally {
    blockpad.setBlockpadGamepadDisabled(false);
    overlayPad.unregisterOverlayPad();
    panel.remove();
  }
});

test("releasing panel inputs inside Help makes the first returning press fresh", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const overlayPad = await server.ssrLoadModule("/src/lib/overlaypad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  blockpad.setBlockpadGamepadDisabled(true);
  const panel = document.createElement("div");
  panel.innerHTML = "<button>Step</button><button>Run</button>";
  ui.stageOverlay.append(panel);
  for (const el of [panel, ...panel.children])
    Object.defineProperty(el, "offsetParent", { configurable: true, value: document.body });
  let activations = 0;
  panel.addEventListener("click", () => activations++);
  try {
    overlayPad.registerOverlayPad(panel);
    await Promise.resolve();
    pad();
    gamepad.poll();
    for (const button of [0, 13]) {
      pad([button]);
      gamepad.poll();
      if (button === 0) assert.equal(activations, 1);
      else assert.equal(document.activeElement, panel.lastElementChild);
      help.open();
      gamepad.poll();
      pad(); // The previous panel press is released while Help owns input.
      gamepad.poll();
      pad([1]);
      gamepad.poll();
      assert.equal(help.isOpen(), false);
      pad([button]);
      gamepad.poll();
      if (button === 0)
        assert.equal(activations, 2, "The first new A press must execute after release in Help");
      else
        assert.equal(
          document.activeElement,
          panel.firstElementChild,
          "A fresh direction must not inherit its previous repeat timer",
        );
      pad();
      gamepad.poll();
    }
  } finally {
    blockpad.setBlockpadGamepadDisabled(false);
    overlayPad.unregisterOverlayPad();
    panel.remove();
  }
});

test("a held menu shortcut stays consumed through open and close", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  pad([8]);
  gamepad.poll();
  assert.equal(menu.isOpen(), true);
  gamepad.poll();
  assert.equal(menu.isOpen(), true);
  pad();
  gamepad.poll();
  pad([8]);
  gamepad.poll();
  gamepad.poll();
  assert.equal(menu.isOpen(), false);
});

test("disconnecting a second controller cannot replay the first controller's held Select", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const first = pad([8]);
  const second = { ...first, index: 1 };
  pads = [first, second];
  gamepad.poll();
  assert.equal(menu.isOpen(), true);
  pads = [first, null];
  window.dispatchEvent(Object.assign(new Event("gamepaddisconnected"), { gamepad: second }));
  gamepad.poll();
  assert.equal(menu.isOpen(), true);
  pad();
  gamepad.poll();
  pad([8]);
  gamepad.poll();
  assert.equal(menu.isOpen(), false);
});

test("losing the gamepad releases drive keys even before a disconnect event", async (t) => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  blockpad.setBlockpadGamepadDisabled(true);
  t.after(() => blockpad.setBlockpadGamepadDisabled(false));
  nav.deactivateNavpad();
  pad([12]);
  gamepad.poll();
  input.syncKeys();
  assert.equal(input.getKeys().has("w"), true);
  pads = [null];
  gamepad.poll();
  input.syncKeys();
  assert.equal(input.getKeys().has("w"), false, "Missing controllers cannot leave drive keys held");

  const stick = pad([], [0, -1]);
  pads = [{ ...stick, buttons: [] }];
  gamepad.poll();
  input.syncKeys();
  assert.equal(input.getKeys().has("w"), true);
  pads = [];
  gamepad.poll();
  input.syncKeys();
  assert.equal(input.getKeys().has("w"), false, "An axes-only controller also releases drive keys");
});

test("a held dialog direction moves once, and a fresh press works on the next result", async () => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const show = () =>
    clear.show(1, "", { current, stages: [current], onRenderSelector() {} }, { record: false });
  show();
  pad([14]);
  gamepad.poll();
  assert.equal(document.activeElement, ui.restartBtn);
  pad([], [-1, 0]);
  gamepad.poll();
  assert.equal(document.activeElement, ui.restartBtn, "D-pad and stick hold the same direction");
  clear.close();
  pad();
  gamepad.poll();
  show();
  pad([14]);
  gamepad.poll();
  assert.equal(document.activeElement, ui.restartBtn);
});

test("a press held through loading must not act on a newly mounted settings panel", async (t) => {
  const gamepad = await server.ssrLoadModule("/src/core/gamepad.ts");
  const blockpad = await server.ssrLoadModule("/src/lib/blockpad.ts");
  const overlay = await server.ssrLoadModule("/src/lib/overlaypad.ts");
  const panel = document.createElement("div");
  const button = document.createElement("button");
  panel.append(button);
  for (const el of [panel, button])
    Object.defineProperty(el, "offsetParent", { value: document.body });
  const click = t.mock.fn();
  button.addEventListener("click", click);
  blockpad.setBlockpadGamepadDisabled(true);
  t.after(() => {
    document.body.classList.remove("stage-loading");
    blockpad.setBlockpadGamepadDisabled(false);
    overlay.unregisterOverlayPad(panel);
    panel.remove();
  });
  document.body.classList.add("stage-loading");
  pad([0]);
  gamepad.poll();
  document.body.classList.remove("stage-loading");
  ui.stageOverlay.append(panel);
  overlay.registerOverlayPad(panel);
  gamepad.poll();
  assert.equal(click.mock.callCount(), 0);
  pad();
  gamepad.poll();
  pad([0]);
  gamepad.poll();
  assert.equal(click.mock.callCount(), 1);
});
