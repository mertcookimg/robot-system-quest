// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, DOM_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

let browser: TestBrowser;
let server: ViteDevServer;
let intro: typeof import("../src/core/intro");
let menu: typeof import("../src/core/stage_menu");
let clear: typeof import("../src/core/clear_overlay");
let input: typeof import("../src/core/input");
let ui: (typeof import("../src/core/dom"))["ui"];

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(
    [
      ...DOM_GLOBALS,
      "HTMLButtonElement",
      "HTMLCanvasElement",
      "Event",
      "CustomEvent",
      "KeyboardEvent",
      "MutationObserver",
      "getComputedStyle",
      "matchMedia",
    ],
    { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} },
  );
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  ui = (await server.ssrLoadModule("/src/core/dom.ts")).ui;
  intro = (await server.ssrLoadModule("/src/core/intro.ts")) as typeof intro;
  menu = (await server.ssrLoadModule("/src/core/stage_menu.ts")) as typeof menu;
  clear = (await server.ssrLoadModule("/src/core/clear_overlay.ts")) as typeof clear;
  input = (await server.ssrLoadModule("/src/core/input.ts")) as typeof input;
  menu.setupStageMenu({ getCurrentStageId: () => "first", loadStage() {} });
  intro.setupIntro({ onSelectMode() {} });
  (await server.ssrLoadModule("/src/core/keyboard.ts")).setupKeyboard({
    getCurrentStageId: () => "first",
    resetCurrentStage() {},
  });
});

beforeEach(() => {
  menu.closeMenu();
  intro.start();
  clear.close();
  input.clearAll();
  input.syncKeys();
  for (const element of document.querySelectorAll<HTMLElement>("[inert]")) element.inert = false;
  ui.stageSelector.innerHTML =
    '<button class="stage-pill" data-stage-id="first">First</button>' +
    '<button class="stage-pill" data-stage-id="second">Second</button>';
  ui.canvas.focus();
});

after(async () => {
  await browser?.dispose(server);
});

function key(value: string, modifiers: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key: value,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  document.activeElement!.dispatchEvent(event);
  return event;
}

for (const surface of ["home", "lesson picker", "results"] as const) {
  test(`browser shortcuts leave ${surface} selection and focus unchanged`, () => {
    if (surface === "home") intro.show();
    else if (surface === "lesson picker") menu.openMenu();
    else {
      ui.clearOverlay.classList.add("show");
      clear.setFocus("next");
    }
    const initialFocus = document.activeElement;
    for (const modifiers of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      const event = key("ArrowLeft", modifiers);
      assert.equal(event.defaultPrevented, false, "Browser shortcuts must remain available");
      assert.equal(document.activeElement, initialFocus, "The app must not change selection");
      input.syncKeys();
      assert.equal(input.getKeys().size, 0);
    }
    assert.equal(key("ArrowLeft").defaultPrevented, true);
    assert.notEqual(document.activeElement, initialFocus, "Unmodified navigation must still work");
  });
}
