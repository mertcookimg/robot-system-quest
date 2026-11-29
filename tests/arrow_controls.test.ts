// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test, { after, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createServer, type ViteDevServer } from "vite";
import type { GameContext, GhostPose, Stage } from "../src/types";
import { readTeleop } from "../src/lib/teleop";

let browser: Window;
let server: ViteDevServer;
let stage: Stage | undefined;
let pose: GhostPose;
const factories = new Map<string, () => Stage>();
const descriptors = new Map<string, PropertyDescriptor | undefined>();
const labels = new Map<string, { x: number; y: number }>();
const messages = new Map<string, string>();
let hud: string[] = [];

before(async () => {
  browser = new Window({ url: "http://localhost/" });
  for (const key of ["window", "document", "navigator", "localStorage", "HTMLElement"]) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: key === "window" ? browser : Reflect.get(browser, key),
    });
  }
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [] });
  server = await createServer({
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  for (const id of ["racing", "tag_chase", "robo_tennis"]) {
    const module = await server.ssrLoadModule(`/src/stages/game/${id}.ts`);
    factories.set(id, module.default.build);
  }
  (await server.ssrLoadModule("/src/i18n/index.ts")).setLang("en");
});

afterEach(() => {
  stage?.dispose();
  stage = undefined;
});

after(async () => {
  await server?.close();
  await browser?.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function key(value: string, down = true): void {
  window.dispatchEvent(new browser.KeyboardEvent(down ? "keydown" : "keyup", { key: value }));
}

function frames(count: number): void {
  for (let n = 0; n < count; n++) stage!.update(1 / 60);
}

function start(id: string, twoPlayers = false): void {
  stage?.dispose();
  document.body.innerHTML = '<canvas width="800" height="500"></canvas><div id="overlay"></div>';
  labels.clear();
  messages.clear();
  hud = [];
  pose = { x: 0, y: 0, theta: 0 };
  const noop = () => {};
  const ctx = new Proxy(
    {},
    {
      get(target, property) {
        if (property in target) return Reflect.get(target, property);
        if (property === "measureText") return (text: string) => ({ width: text.length * 7 });
        if (String(property).endsWith("Gradient")) return () => ({ addColorStop: noop });
        if (property === "fillText")
          return (text: string, x: number, y: number) => labels.set(text, { x, y });
        return noop;
      },
    },
  ) as CanvasRenderingContext2D;
  stage = factories.get(id)!();
  stage.init({
    canvas: document.querySelector("canvas")!,
    ctx,
    overlay: document.getElementById("overlay")!,
    keys: new Set<string>(),
    setStatus: noop,
    setHud: (lines) => (hud = lines),
    showClear: noop,
    awardStars: noop,
    setTimeout: noop,
    shake: noop,
    crash: noop,
    publish: (topic, message) => messages.set(topic, message),
    getBestTime: () => undefined,
    sfx: new Proxy({} as GameContext["sfx"], { get: () => noop }),
    ghost: {
      startRecording: noop,
      recordPose: (_t, x, y, theta) => (pose = { x, y, theta }),
      getPose: () => undefined,
      hasReplay: () => false,
      draw: noop,
    },
  });
  if (twoPlayers) {
    key("2");
    frames(1);
    key("2", false);
  }
  // Wait through each game's normal countdown. Tennis needs an actual serve
  // before the server is free to move, otherwise a parity test would be vacuous.
  frames(id === "racing" ? 220 : id === "tag_chase" ? 146 : 60);
  if (id === "robo_tennis") {
    key("e");
    frames(1);
    key("e", false);
    assert.ok(hud.includes("RALLY  1"), "Start a real rally before testing movement");
  }
}

function playerPose(id: string, twoPlayers = false): GhostPose {
  if (id !== "robo_tennis") return { ...pose };
  stage!.draw();
  const label = labels.get(twoPlayers ? "P1" : "YOU");
  assert.ok(label, "Read the actual player's position from its rendered label");
  return { ...label, theta: 0 };
}

const aliases = [
  ["w", "ArrowUp"],
  ["s", "ArrowDown"],
  ["a", "ArrowLeft"],
  ["d", "ArrowRight"],
] as const;

test("shared teleoperation gives both key sets identical directions, including opposing holds", () => {
  for (const [wasd, arrow] of aliases) {
    assert.deepEqual(readTeleop(new Set([wasd])), readTeleop(new Set([arrow.toLowerCase()])));
  }
  assert.deepEqual(
    readTeleop(new Set(["w", "s", "a", "d"])),
    readTeleop(new Set(["arrowup", "arrowdown", "arrowleft", "arrowright"])),
  );
});

for (const id of ["racing", "tag_chase", "robo_tennis"]) {
  test(`${id}: single-player arrows move and turn exactly like WASD`, () => {
    for (const [wasd, arrow] of aliases) {
      const results: GhostPose[] = [];
      for (const control of [wasd, arrow]) {
        start(id);
        const initial = playerPose(id);
        key(control);
        frames(8);
        key(control, false);
        const actual = playerPose(id);
        assert.notDeepEqual(actual, initial, `${control} must produce actual movement or turning`);
        results.push(actual);
      }
      assert.deepEqual(results[0], results[1], `${wasd} and ${arrow} must have equal effects`);
    }
  });

  test(`${id}: two-player arrows remain assigned to P2 only`, () => {
    start(id, true);
    const initial = playerPose(id, true);
    const p2Initial = id === "robo_tennis" ? labels.get("P2") : messages.get("/p2/pose");
    key("ArrowUp");
    frames(8);
    key("ArrowUp", false);
    assert.deepEqual(playerPose(id, true), initial, "P2's arrow keys must not also move P1");
    if (id === "robo_tennis") {
      assert.notDeepEqual(labels.get("P2"), p2Initial, "The second player moves");
    } else if (id === "racing") {
      assert.match(messages.get("/p2/cmd_vel")!, /linear\.x:\s+(?!0\.00)[\d.]+/);
    } else {
      assert.notEqual(messages.get("/p2/pose"), p2Initial, "The second player moves");
    }
  });
}
