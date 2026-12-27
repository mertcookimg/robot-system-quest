// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser, DOM_GLOBALS, loadPageBody } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let modes: typeof import("../src/core/modes");
let manager: typeof import("../src/core/stage_manager");
let timers: typeof import("../src/core/stage_timers");
let setLang: (lang: "ja" | "en") => void;
const fixtures = ["game", "lesson"].map((mode) => ({
  id: `footer-${mode}`,
  name: `Footer ${mode}`,
  lesson: "Fixture concept",
  lessonCmd: "",
  init() {},
  reset() {},
  update() {},
  draw() {},
  dispose() {},
})) as Stage[];

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  const reducedMotion = browser.matchMedia("(prefers-reduced-motion: reduce)");
  Object.defineProperty(reducedMotion, "matches", { value: true });
  browser.matchMedia = (() => reducedMotion) as typeof browser.matchMedia;
  browser.HTMLCanvasElement.prototype.getContext = (() =>
    null) as typeof browser.HTMLCanvasElement.prototype.getContext;
  browser.installGlobals([
    ...DOM_GLOBALS,
    "history",
    "Element",
    "HTMLInputElement",
    "HTMLSelectElement",
    "MutationObserver",
    "IntersectionObserver",
    "ResizeObserver",
    "matchMedia",
  ]);
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  await loadPageBody();
  localStorage.setItem("robot_audio", "off");
  server = await createTestServer();
  await server.ssrLoadModule("/src/core/stage_catalog.ts");
  const registry = await server.ssrLoadModule("/src/core/stage_def.ts");
  fixtures.forEach((stage, index) =>
    registry.defineStage({
      mode: index === 0 ? "game" : "lesson",
      order: 999,
      build: () => stage,
    }),
  );
  ({ setLang } = await server.ssrLoadModule("/src/i18n/index.ts"));
  modes = (await server.ssrLoadModule("/src/core/modes.ts")) as typeof modes;
  manager = (await server.ssrLoadModule("/src/core/stage_manager.ts")) as typeof manager;
  timers = (await server.ssrLoadModule("/src/core/stage_timers.ts")) as typeof timers;
  const stages = registry.getStages();
  manager.setStages(stages);
  manager.buildGameContext(
    document.getElementById("game") as HTMLCanvasElement,
    {} as CanvasRenderingContext2D,
  );
  modes.setupModes({
    stages,
    getCurrentStageId: manager.getCurrentId,
  });
});

after(async () => {
  timers.clearStageTimeouts();
  await browser?.dispose(server);
});

test("all five local multiplayer games advertise keyboard and gamepads in JA and EN", () => {
  const expected = ["racing", "robo_soccer", "tag_chase", "sumo_battle", "robo_tennis"].sort();
  modes.setModeView("game");
  for (const lang of ["ja", "en"] as const) {
    setLang(lang);
    const badges = [...document.querySelectorAll<HTMLElement>(".multiplayer-badge")];
    assert.deepEqual(
      badges
        .map(
          (badge) =>
            badge.closest(".stage-pill")!.querySelector<HTMLElement>("[data-stage-demo]")!.dataset
              .stageDemo,
        )
        .sort(),
      expected,
    );
    for (const badge of badges) {
      assert.equal(badge.textContent, lang === "ja" ? "2P 対戦" : "LOCAL 2P");
      const label = badge.closest(".stage-pill")!.getAttribute("aria-label")!;
      assert.match(label, lang === "ja" ? /キーボード.*ゲームパッド/ : /keyboard.*gamepads/);
      assert.ok(label.includes(badge.title));
    }
  }
});

test("all game cards retain descriptions when switching between English and Japanese", () => {
  const fixtureIds = new Set(fixtures.map(({ id }) => id));
  let previous = new Map<string, string>();
  modes.setModeView("game");
  for (const lang of ["en", "ja", "en"] as const) {
    setLang(lang);
    const cards = [...document.querySelectorAll<HTMLElement>(".stage-pill")].filter(
      (card) => !fixtureIds.has(card.dataset.stageId!),
    );
    assert.equal(cards.length, 14, "Every playable game is represented");
    const current = new Map<string, string>();
    for (const card of cards) {
      const id = card.dataset.stageId!;
      const description = card.querySelector<HTMLElement>(".lesson")?.textContent.trim() ?? "";
      assert.ok(description.length > 0, `${id} has a visible-text description in ${lang}`);
      if (lang === "en")
        assert.doesNotMatch(description, /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u);
      if (previous.has(id))
        assert.notEqual(description, previous.get(id), `${id} follows the selected language`);
      current.set(id, description);
    }
    previous = current;
  }
});

test("footer follows the loaded Game or Lesson, even while browsing the opposite menu", async () => {
  const label = document.getElementById("stage-mode-label")!;
  await manager.loadStage("footer-game");
  assert.equal(label.textContent, "Game");
  modes.setModeView("lesson");
  assert.equal(label.textContent, "Game", "Menu browsing does not change the playing stage");
  await manager.loadStage("footer-lesson");
  assert.equal(label.textContent, "Lesson");
  modes.setModeView("game");
  assert.equal(label.textContent, "Lesson");
  await manager.loadStage("footer-game");
  assert.equal(label.textContent, "Game");
});
