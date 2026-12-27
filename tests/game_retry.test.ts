// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test, { after, before, type TestContext } from "node:test";
import type { GameContext, Stage } from "../src/types";
import { DOM_GLOBALS, TestBrowser } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";

let browser: TestBrowser;
let server: ViteDevServer;

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals([...DOM_GLOBALS, "MouseEvent", "DOMRect"]);
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  server = await createTestServer();
  (await server.ssrLoadModule("/src/i18n/index.ts")).setLang("en");
});

after(async () => {
  await browser?.dispose(server);
});

async function startGame(t: TestContext, id: string) {
  const game: Stage = (
    await server.ssrLoadModule("/src/stages/game/" + id + ".ts")
  ).default.build();
  t.after(() => game.dispose());
  document.body.innerHTML = '<canvas width="800" height="500"></canvas><div id="overlay"></div>';
  const canvas = document.querySelector("canvas")!;
  const failures: string[] = [];
  const awards: number[] = [];
  const keys = new Set<string>();
  const messages = new Map<string, string>();
  const noop = () => {};
  const award = (stars: number) => {
    awards.push(stars);
  };
  game.init({
    canvas,
    ctx: {} as CanvasRenderingContext2D,
    keys,
    overlay: document.getElementById("overlay")!,
    setStatus: noop,
    setHud: noop,
    showClear: award,
    awardStars: award,
    setTimeout: (callback) => callback(),
    crash: (reason) => failures.push(reason ?? ""),
    shake: noop,
    publish: (topic, value) => messages.set(topic, value),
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
  function frames(count: number, ...held: string[]) {
    keys.clear();
    for (const key of held) keys.add(key);
    for (let i = 0; i < count; i++) game.update(1 / 60);
  }
  return { game, canvas, failures, awards, messages, frames };
}

for (const [id, reason] of [
  ["lidar_explorer", /battery/i],
  ["battery_rush", /parcel/i],
  ["robo_kitchen", /dish/i],
  ["swarm_rescue", /robot/i],
  ["robo_baseball", /no hits/i],
  ["robo_tennis", /lost/i],
] as const) {
  test(id + " ends a scoreless solo attempt with one retry and no award", async (t) => {
    const { game, failures, awards } = await startGame(t, id);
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
    assert.deepEqual(awards, []);
  });
}

test("follower never rewards parking or spinning as the leader passes", async (t) => {
  const { frames, failures, awards } = await startGame(t, "follower");
  frames(60 * 60);
  frames(60 * 60, "a");
  assert.deepEqual(failures, []);
  assert.deepEqual(awards, []);
});

for (const [id, hz] of [
  ["lidar_explorer", 7],
  ["treasure_map", 8],
] as const) {
  test(id + " keeps the LiDAR cadence and map identical on retry", async (t) => {
    const { game, messages, frames } = await startGame(t, id);
    function firstSecond() {
      const scans = [];
      for (let frame = 1; frame <= 60; frame++) {
        messages.clear();
        if (frame <= 20) frames(1, "w");
        else frames(1);
        if (messages.has("/scan")) scans.push([frame, messages.get("/scan"), messages.get("/map")]);
      }
      return scans;
    }
    const scans = firstSecond();
    assert.equal(scans.length, hz);
    frames(5);
    game.reset();
    assert.deepEqual(firstSecond(), scans);
  });
}

test("a soccer win by autonomous teammates alone offers a retry", async (t) => {
  const { frames, failures, awards } = await startGame(t, "robo_soccer");
  frames(60 * 45);
  assert.deepEqual(awards, []);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /join a scoring play/i);
});

test("Hard sumo needs steering and starts the clock on movement", async (t) => {
  const { game, frames, failures, awards } = await startGame(t, "sumo_battle");
  const hard = [...document.querySelectorAll("button")].find((b) =>
    /hard/i.test(b.textContent ?? ""),
  );
  assert.ok(hard);
  hard.click();
  frames(120, "w", "shift");
  assert.deepEqual(awards, []);
  assert.equal(failures.length, 1);
  game.reset();
  frames(180);
  frames(6, "d", "w", "shift");
  frames(60, "w", "shift");
  assert.deepEqual(awards, [3]);
});

test("battery rush visits every destination once per round, including on retries", async () => {
  const { deliveryRound } = await server.ssrLoadModule("/src/stages/game/battery_rush.ts");
  for (const previous of [undefined, 0, 1, 2, 3]) {
    const order = deliveryRound(previous);
    assert.notEqual(order[0], previous);
    assert.deepEqual([...order].sort(), [0, 1, 2, 3]);
  }
});

test("rescue OK cycles once per press and returns to the scout after reset", async (t) => {
  const { game, frames, messages } = await startGame(t, "swarm_rescue");
  for (const role of ["CARRIER", "RELAY", "SCOUT", "CARRIER"]) {
    frames(32, "enter");
    assert.ok(messages.get("/swarm/status")?.includes("active=" + role));
    frames(2);
  }
  game.reset();
  frames(18);
  assert.match(messages.get("/swarm/status")!, /active=SCOUT/);
});

test("kitchen taps move the arm without releasing food at its previous position", async (t) => {
  const { canvas, frames, messages } = await startGame(t, "robo_kitchen");
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
  const { setupCanvasTouch } = await server.ssrLoadModule("/src/lib/canvas_touch.ts");
  setupCanvasTouch(canvas);
  function tap(x: number, y: number) {
    for (const type of ["pointerdown", "pointerup"]) {
      canvas.dispatchEvent(
        new browser.PointerEvent(type, {
          pointerId: 1,
          pointerType: "touch",
          clientX: x,
          clientY: y,
          bubbles: true,
        }),
      );
    }
  }
  tap(250, 350);
  frames(93);
  frames(1, "enter");
  frames(18);
  assert.match(messages.get("/joint_states")!, /gripper_closed: true/);
  tap(400, 215);
  frames(50);
  assert.match(messages.get("/joint_states")!, /gripper_closed: true/);
  frames(1, "enter");
  frames(18);
  assert.match(messages.get("/kitchen/order")!, /layer=2/);
});
