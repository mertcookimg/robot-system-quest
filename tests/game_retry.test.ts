// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import type { GameContext, Stage } from "../src/types";
import { DOM_GLOBALS, TestBrowser } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

let browser: TestBrowser;
let server: ViteDevServer;

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals(DOM_GLOBALS);
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  server = await createTestServer();
  (await server.ssrLoadModule("/src/i18n/index.ts")).setLang("en");
});

after(async () => {
  await browser?.dispose(server);
});

for (const [id, reason] of [
  ["lidar_explorer", /battery/i],
  ["battery_rush", /parcel/i],
  ["robo_kitchen", /dish/i],
  ["swarm_rescue", /robot/i],
  ["robo_baseball", /no hits/i],
  ["robo_tennis", /lost/i],
] as const) {
  test(id + " ends a scoreless solo attempt with one retry and no award", async (t) => {
    const game: Stage = (
      await server.ssrLoadModule("/src/stages/game/" + id + ".ts")
    ).default.build();
    t.after(() => game.dispose());
    document.body.innerHTML = '<canvas width="800" height="500"></canvas><div id="overlay"></div>';
    const failures: string[] = [];
    const noop = () => {};
    const unexpected = () => assert.fail("A scoreless game must not open a clear screen");
    game.init({
      canvas: document.querySelector("canvas")!,
      ctx: {} as CanvasRenderingContext2D,
      keys: new Set(),
      overlay: document.getElementById("overlay")!,
      setStatus: noop,
      setHud: noop,
      showClear: unexpected,
      awardStars: unexpected,
      setTimeout: (callback) => callback(),
      crash: (reason) => failures.push(reason ?? ""),
      shake: noop,
      publish: noop,
      getBestTime: () => undefined,
      ghost: {
        startRecording: noop,
        recordPose: noop,
        getPose: () => undefined,
        hasReplay: () => false,
        draw: noop,
      },
      sfx: new Proxy({} as GameContext["sfx"], { get: () => noop }),
    });
    if (id === "robo_tennis") {
      // Serve only when the aiming marker is at its outer extreme. Double
      // faults lose the service game, then let the opponent's serves past.
      for (let i = 1; i <= 6000 && !failures.length; i++) {
        const swing = Math.sin((i / 60) * 2.6) > 0.97;
        if (swing) window.dispatchEvent(new browser.KeyboardEvent("keydown", { key: "e" }));
        game.update(1 / 60);
        if (swing) window.dispatchEvent(new browser.KeyboardEvent("keyup", { key: "e" }));
      }
    } else if (id === "lidar_explorer") {
      // At rest the robot consumes 0.2% per second.
      game.update(500);
    } else if (id === "robo_baseball") {
      for (let i = 0; i < 500 && !failures.length; i++) game.update(0.1);
    } else {
      // Jump directly to expiry with no deliveries, dishes or rescued bots.
      game.update(id === "swarm_rescue" ? 150 : 75);
    }
    game.update(1 / 60);
    assert.equal(failures.length, 1);
    assert.match(failures[0], reason);
    game.reset();
    game.update(1 / 60);
    assert.equal(failures.length, 1, "Reset must forget the finished attempt");
  });
}
