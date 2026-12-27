// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Exercise asynchronous stage transitions against the real manager, loop and DOM.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, SHELL_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let registry: typeof import("../src/core/stage_def");
let manager: typeof import("../src/core/stage_manager");
let loop: typeof import("../src/core/loop");
let timers: typeof import("../src/core/stage_timers");
let ui: (typeof import("../src/core/dom"))["ui"];
let nextId = 0;
let rafId = 0;
const raf = new Map<number, FrameRequestCallback>();

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(SHELL_GLOBALS, {
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = ++rafId;
      raf.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => raf.delete(id),
  });
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  registry = (await server.ssrLoadModule("/src/core/stage_def.ts")) as typeof registry;
  manager = (await server.ssrLoadModule("/src/core/stage_manager.ts")) as typeof manager;
  loop = (await server.ssrLoadModule("/src/core/loop.ts")) as typeof loop;
  timers = (await server.ssrLoadModule("/src/core/stage_timers.ts")) as typeof timers;
  ui = (await server.ssrLoadModule("/src/core/dom.ts")).ui;
  manager.setStages([stageFixture().stage]);
  const terminal = await server.ssrLoadModule("/src/core/terminal_ui.ts");
  terminal.setupTerminal({
    getConcept: () => manager.getCurrent().ros2,
    getStageName: manager.getCurrentId,
  });
  manager.buildGameContext(
    ui.canvas,
    new Proxy({}, { get: () => () => {} }) as CanvasRenderingContext2D,
  );
});

let frameTime = 0;
beforeEach((t) => {
  frameTime = performance.now();
  t.mock.method(performance, "now", () => frameTime);
  for (const element of [
    ui.introScreen,
    ui.lessonModal,
    ui.helpModal,
    ui.clearOverlay,
    ui.allclearScreen,
  ]) {
    element.classList.remove("show");
  }
  document.body.classList.remove("stage-menu-open", "stage-loading");
  ui.canvas.tabIndex = 0;
  ui.canvas.focus();
  raf.clear();
});

afterEach(() => {
  if (manager.isStageReady()) manager.getCurrent().dispose();
  timers.clearStageTimeouts();
  raf.clear();
});

after(async () => {
  await browser?.dispose(server);
});

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function stageFixture() {
  const id = `loading-fixture-${++nextId}`;
  const calls = { init: 0, update: 0, draw: 0, reset: 0, dispose: 0 };
  const stage: Stage = {
    id,
    name: id,
    lesson: "",
    lessonCmd: "",
    init(context) {
      calls.init++;
      context.overlay.textContent = `Loaded ${id}`;
    },
    update() {
      assert.ok(calls.init > 0);
      calls.update++;
    },
    draw() {
      assert.ok(calls.init > 0);
      calls.draw++;
    },
    reset() {
      assert.ok(calls.init > 0);
      calls.reset++;
    },
    dispose() {
      assert.ok(calls.init > 0, "An uninitialized stage must never be disposed");
      calls.dispose++;
    },
  };
  return { stage, calls };
}

function lazyFixture() {
  const fixture = stageFixture();
  const attempts: ReturnType<typeof deferred>[] = [];
  registry.registerStageLoader(
    {
      id: fixture.stage.id,
      mode: "game",
      order: nextId,
      ja: { name: fixture.stage.name, lesson: "" },
      en: { name: fixture.stage.name, lesson: "" },
    },
    () => {
      const attempt = deferred();
      attempts.push(attempt);
      return attempt.promise;
    },
  );
  const handle = registry.getStages().find((stage) => stage.id === fixture.stage.id)!;
  const register = () =>
    registry.defineStage({ mode: "game", order: nextId, build: () => fixture.stage });
  return { ...fixture, handle, attempts, register };
}

function frame(milliseconds = 1000 / 60): void {
  frameTime += milliseconds;
  const callbacks = [...raf.values()];
  raf.clear();
  assert.ok(callbacks.length > 0);
  callbacks.forEach((callback) => callback(performance.now()));
}

test("initial loading never disposes or ticks an uninitialized stage", async () => {
  const lazy = lazyFixture();
  manager.setStages([lazy.handle]);
  const loading = manager.loadStage(lazy.handle.id);
  assert.equal(manager.isStageReady(), false);
  assert.equal(ui.canvasWrap.getAttribute("aria-busy"), "true");
  assert.ok(ui.stageOverlay.querySelector(".stage-loading-message"));
  loop.startLoop();
  frame();
  // The module may register synchronously before its import promise settles.
  lazy.register();
  frame();
  assert.deepEqual(lazy.calls, { init: 0, update: 0, draw: 0, reset: 0, dispose: 0 });
  lazy.attempts[0].resolve();
  await loading;
  assert.equal(manager.isStageReady(), true);
  assert.equal(ui.canvasWrap.getAttribute("aria-busy"), "false");
  assert.equal(document.body.classList.contains("stage-loading"), false);
  frame();
  assert.deepEqual(lazy.calls, { init: 1, update: 1, draw: 1, reset: 0, dispose: 0 });
});

test("out-of-order imports initialize only the latest selected stage", async () => {
  const base = stageFixture();
  const older = lazyFixture();
  const latest = lazyFixture();
  manager.setStages([base.stage, older.handle, latest.handle]);
  await manager.loadStage(base.stage.id);
  const olderLoad = manager.loadStage(older.handle.id);
  const latestLoad = manager.loadStage(latest.handle.id);
  assert.equal(base.calls.dispose, 1);
  latest.register();
  latest.attempts[0].resolve();
  await latestLoad;
  older.register();
  older.attempts[0].resolve();
  await olderLoad;
  assert.equal(manager.getCurrentId(), latest.handle.id);
  assert.equal(ui.stageOverlay.textContent, `Loaded ${latest.handle.id}`);
  assert.equal(location.hash, `#${latest.handle.id}`);
  assert.equal(older.calls.init, 0);
  assert.equal(older.calls.dispose, 0);
  assert.equal(latest.calls.init, 1);
  assert.equal(latest.calls.dispose, 0);
});

test("readiness follows a new completed selection without waiting for an obsolete import", async () => {
  const older = lazyFixture();
  const latest = lazyFixture();
  manager.setStages([older.handle, latest.handle]);
  const olderLoad = manager.loadStage(older.handle.id);
  let ready = false;
  const readiness = manager.whenStageReady().then(() => {
    ready = true;
  });
  const latestLoad = manager.loadStage(latest.handle.id);
  latest.register();
  latest.attempts[0].resolve();
  await latestLoad;
  // All promise callbacks settle before the next event-loop turn.
  await new Promise<void>((resolve) => setImmediate(resolve));
  const readyBeforeObsoleteFinished = ready;
  older.register();
  older.attempts[0].resolve();
  await olderLoad;
  await readiness;
  assert.equal(readyBeforeObsoleteFinished, true);
  assert.equal(manager.getCurrentId(), latest.handle.id);
  assert.equal(latest.calls.init, 1);
  assert.equal(older.calls.init, 0);
});

test("a failed import offers Retry and the same selection can subsequently load", async (t) => {
  const lazy = lazyFixture();
  const errors = t.mock.method(console, "error", () => {});
  manager.setStages([lazy.handle]);
  const loading = manager.loadStage(lazy.handle.id);
  lazy.attempts[0].reject(new Error("network failure"));
  await loading;
  assert.equal(manager.isStageReady(), false);
  assert.equal(ui.canvasWrap.getAttribute("aria-busy"), "false");
  const retry = ui.stageOverlay.querySelector<HTMLButtonElement>("button");
  assert.ok(retry);
  assert.equal(errors.mock.callCount(), 1);
  retry.click();
  assert.equal(lazy.attempts.length, 2, "Retry must initiate another import attempt");
  assert.equal(ui.canvasWrap.getAttribute("aria-busy"), "true");
  lazy.register();
  lazy.attempts[1].resolve();
  await manager.whenStageReady();
  assert.equal(manager.isStageReady(), true);
  assert.equal(lazy.calls.init, 1);
  assert.equal(lazy.calls.dispose, 0);
  assert.equal(ui.stageOverlay.textContent, `Loaded ${lazy.handle.id}`);
});

test("a late rejection cannot replace the newer stage with a loading error", async (t) => {
  const older = lazyFixture();
  const cached = stageFixture();
  const errors = t.mock.method(console, "error", () => {});
  manager.setStages([older.handle, cached.stage]);
  const olderLoad = manager.loadStage(older.handle.id);
  await manager.loadStage(cached.stage.id);
  older.attempts[0].reject(new Error("obsolete import failure"));
  await olderLoad;
  assert.equal(manager.isStageReady(), true);
  assert.equal(manager.getCurrentId(), cached.stage.id);
  assert.equal(ui.stageOverlay.textContent, `Loaded ${cached.stage.id}`);
  assert.equal(errors.mock.callCount(), 0);
});

test("returning to an imported stage initializes synchronously without another import", async () => {
  const lazy = lazyFixture();
  const other = stageFixture();
  manager.setStages([lazy.handle, other.stage]);
  const loading = manager.loadStage(lazy.handle.id);
  lazy.register();
  lazy.attempts[0].resolve();
  await loading;
  await manager.loadStage(other.stage.id);
  assert.equal(lazy.calls.dispose, 1);
  const reloaded = manager.loadStage(lazy.handle.id);
  assert.equal(manager.isStageReady(), true, "A cached stage must be ready in the calling turn");
  assert.equal(lazy.calls.init, 2);
  assert.equal(lazy.attempts.length, 1);
  assert.equal(other.calls.dispose, 1);
  assert.equal(document.body.classList.contains("stage-loading"), false);
  await reloaded;
});

test("a blocked history update leaves the selected stage ready and playable", async (t) => {
  const fixture = stageFixture();
  manager.setStages([fixture.stage]);
  t.mock.method(history, "replaceState", () => {
    throw new DOMException("blocked", "SecurityError");
  });
  await manager.loadStage(fixture.stage.id);
  assert.equal(manager.isStageReady(), true);
  assert.equal(document.body.classList.contains("stage-loading"), false);
  assert.equal(ui.stageOverlay.querySelector(".stage-loading-message"), null);
  manager.resetCurrent();
  assert.equal(fixture.calls.reset, 1);
});

test("a partial init is disposed and its timers and listeners cannot leak into Retry", async (t) => {
  const { stage, calls } = stageFixture();
  const errors = t.mock.method(console, "error", () => {});
  let leaked = 0;
  const onInput = () => leaked++;
  const { init, dispose } = stage;
  stage.init = (context) => {
    init(context);
    if (calls.init === 1) {
      window.addEventListener("fixture-input", onInput);
      context.setTimeout(onInput, 0);
      context.overlay.style.display = "none";
      throw new Error("partial init");
    }
  };
  stage.dispose = () => {
    window.removeEventListener("fixture-input", onInput);
    dispose();
  };
  manager.setStages([stage]);
  await manager.loadStage(stage.id);
  assert.equal(manager.isStageReady(), false);
  assert.equal(calls.dispose, 1);
  assert.equal(ui.stageOverlay.style.display, "");
  ui.stageOverlay.querySelector("button")!.click();
  await manager.whenStageReady();
  window.dispatchEvent(new Event("fixture-input"));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(leaked, 0);
  assert.equal(manager.isStageReady(), true);
  assert.equal(calls.init, 2);
  assert.equal(calls.dispose, 1);
  assert.equal(errors.mock.callCount(), 1);
});

test("a broken dispose is reported but cannot strand the next selection", async (t) => {
  const previous = stageFixture();
  const next = stageFixture();
  const errors = t.mock.method(console, "error", () => {});
  previous.stage.dispose = () => {
    throw new Error("failed to detach");
  };
  manager.setStages([previous.stage, next.stage]);
  await manager.loadStage(previous.stage.id);
  await manager.loadStage(next.stage.id);
  assert.equal(manager.getCurrentId(), next.stage.id);
  assert.equal(manager.isStageReady(), true);
  assert.equal(next.calls.init, 1);
  assert.equal(errors.mock.callCount(), 1);
});

test("pending and failed imports clear stale stage UI and translate Retry in place", async (t) => {
  const { setLang } = await server.ssrLoadModule("/src/i18n/index.ts");
  const previous = stageFixture();
  const lazy = lazyFixture();
  t.mock.method(console, "error", () => {});
  manager.setStages([previous.stage, lazy.handle]);
  await manager.loadStage(previous.stage.id);
  ui.lessonBrief.hidden = false;
  ui.info.textContent = "previous HUD";
  setLang("en");
  ui.terminalInput.value = "previous command";
  const loading = manager.loadStage(lazy.handle.id);
  assert.equal(ui.lessonBrief.hidden, true);
  assert.equal(ui.info.textContent, "");
  assert.equal(ui.terminalInput.value, "");
  assert.equal(ui.lessonCmd.textContent, "");
  assert.equal(ui.topicLabel.textContent, "");
  setLang("ja");
  manager.refreshStageLabels();
  assert.match(ui.stageOverlay.textContent!, /読み込んでいます/);
  lazy.attempts[0].reject(new Error("offline"));
  await loading;
  const retry = ui.stageOverlay.querySelector("button")!;
  retry.focus();
  assert.equal(retry.textContent, "再試行");
  setLang("en");
  manager.refreshStageLabels();
  assert.ok(document.activeElement === retry);
  assert.equal(retry.textContent, "Retry");
  assert.match(ui.status.textContent!, /failed/);
});

test("blocked gamepad access cannot interrupt stage changes or keyboard-only frames", async (t) => {
  const first = stageFixture();
  const next = stageFixture();
  manager.setStages([first.stage, next.stage]);
  const errors = t.mock.method(console, "error", () => {});
  const descriptor = Object.getOwnPropertyDescriptor(navigator, "getGamepads")!;
  t.after(() => Object.defineProperty(navigator, "getGamepads", descriptor));
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value() {
      throw new DOMException("gamepads disabled", "SecurityError");
    },
  });
  await manager.loadStage(first.stage.id);
  loop.startLoop();
  frame();
  await manager.loadStage(next.stage.id);
  frame();
  assert.equal(first.calls.update, 1);
  assert.equal(first.calls.dispose, 1);
  assert.equal(next.calls.update, 1);
  assert.equal(errors.mock.callCount(), 0);
});
