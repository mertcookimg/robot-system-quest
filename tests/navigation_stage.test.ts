// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0
// Exercise the real navigation stage through pointer events and simulated time.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TestBrowser } from "./helpers/browser";
import { createTestServer, type ViteDevServer } from "./helpers/vite";
import type { GameContext, Stage } from "../src/types";

let browser: TestBrowser;
let server: ViteDevServer;
let makeStage: () => Stage;
let stage: Stage;
let canvas: HTMLCanvasElement;
let delivered = 0;
let simulatedTime = 0;
let status = "";
let labels: string[] = [];
let pose = { x: 80, y: 80, theta: 0 };
let recordedTimes: number[] = [];
let awards: Array<{ stars: number; stats: string }> = [];
let published: Array<{ topic: string; message: string }> = [];

before(async () => {
  browser = new TestBrowser({ url: "http://localhost/" });
  browser.installGlobals([
    "window",
    "document",
    "localStorage",
    "HTMLElement",
    "MouseEvent",
    "DOMRect",
  ]);
  server = await createTestServer();
  makeStage = (await server.ssrLoadModule("/src/stages/lesson/navigation.ts")).makeNav2Goal;
  (await server.ssrLoadModule("/src/i18n/index.ts")).setLang("en");
});

beforeEach(() => {
  document.body.innerHTML = '<canvas width="800" height="500"></canvas><div id="overlay"></div>';
  canvas = document.querySelector("canvas")!;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
  delivered = 0;
  simulatedTime = 0;
  status = "";
  pose = { x: 80, y: 80, theta: 0 };
  recordedTimes = [];
  awards = [];
  published = [];
  const noop = () => {};
  const context = {
    canvas,
    ctx: new Proxy(
      { canvas },
      {
        get(target, key) {
          if (key in target) return Reflect.get(target, key);
          if (key === "fillText") return (text: string) => labels.push(text);
          if (key === "measureText") return (text: string) => ({ width: text.length * 7 });
          return noop;
        },
      },
    ),
    getBestTime: () => undefined,
    overlay: document.getElementById("overlay")!,
    keys: new Set<string>(),
    setStatus: (text: string) => (status = text),
    setHud: noop,
    showClear: (stars: number, stats: string) => awards.push({ stars, stats }),
    setTimeout: (callback: () => void) => callback(),
    shake: noop,
    publish: (topic: string, message: string) => published.push({ topic, message }),
    sfx: { click: noop, bump: noop, clear: noop, deliver: () => delivered++ },
    ghost: {
      startRecording: noop,
      draw: noop,
      recordPose: (time: number, x: number, y: number, theta: number) => {
        pose = { x, y, theta };
        recordedTimes.push(time);
      },
    },
  } as unknown as GameContext;
  stage = makeStage();
  stage.init(context);
});

afterEach(() => stage?.dispose());
after(async () => {
  await browser?.dispose(server);
});

function sendGoal(x: number, y: number, theta = 0): void {
  canvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: x, clientY: y }));
  canvas.dispatchEvent(
    new MouseEvent("mouseup", {
      button: 0,
      clientX: x + Math.cos(theta) * 50,
      clientY: y + Math.sin(theta) * 50,
    }),
  );
}

function frames(count: number): void {
  for (let i = 0; i < count; i++) {
    simulatedTime += 1 / 60;
    stage.update(1 / 60);
  }
}

function untilReached(count: number): void {
  for (let i = 0; i < 2400 && delivered < count; i++) frames(1);
  assert.equal(delivered, count, `Goal ${count} should finish; last status: ${status}`);
}

test("a same-position goal rotates to its requested heading before it counts", () => {
  sendGoal(80, 80, Math.PI / 2);
  frames(1);
  assert.equal(delivered, 0);
  assert.ok(pose.theta > 0 && pose.theta < Math.PI / 2);
  assert.equal(pose.x, 80);
  assert.equal(pose.y, 80);
  untilReached(1);
  assert.ok(Math.abs(pose.theta - Math.PI / 2) < 0.07);
  assert.equal(awards.length, 0);
});

test("already-satisfied goals do not add progress, including repeated completed poses", () => {
  for (let i = 0; i < 5; i++) {
    sendGoal(80, 80, 0);
    frames(1);
  }
  assert.equal(delivered, 0);
  assert.match(status, /already reached/);
  sendGoal(80, 80, Math.PI / 2);
  untilReached(1);
  for (let i = 0; i < 5; i++) {
    sendGoal(80, 80, Math.PI / 2);
    frames(1);
  }
  assert.equal(delivered, 1);
  assert.equal(awards.length, 0);
});

test("a same-cell goal just outside position tolerance has a valid movement segment", () => {
  sendGoal(89.99, 89.99, Math.PI / 4);
  untilReached(1);
  assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.y) && Number.isFinite(pose.theta));
  assert.ok(Math.hypot(pose.x - 89.99, pose.y - 89.99) < 14);
  assert.ok(Math.abs(pose.theta - Math.PI / 4) < 0.07);
  assert.ok(
    published.some((entry) => entry.topic === "/plan" && /waypoints:2/.test(entry.message)),
  );
});

test("rotations at one location earn one star and the clock covers all five goals", () => {
  for (let i = 0; i < 5; i++) {
    frames(30);
    sendGoal(80, 80, i % 2 === 0 ? Math.PI / 2 : 0);
    untilReached(i + 1);
  }
  assert.equal(awards.length, 1);
  assert.equal(awards[0].stars, 1);
  assert.ok(awards[0].stats.includes(`<b>${simulatedTime.toFixed(2)} s</b>`));
  assert.ok(simulatedTime > 10);
  assert.ok(recordedTimes.every((time, index) => index === 0 || time >= recordedTimes[index - 1]));
  sendGoal(180, 80);
  frames(1);
  assert.equal(delivered, 5);
  stage.reset();
  frames(1);
  assert.ok(recordedTimes.at(-1)! < 0.02);
  assert.deepEqual(pose, { x: 80, y: 80, theta: 0 });
  sendGoal(80, 80, 0);
  frames(1);
  assert.match(status, /already reached/);
});

for (const [places, stars] of [
  [3, 2],
  [5, 2],
] as const) {
  test(`five arrivals at ${places} spaced destinations earn ${stars} stars`, () => {
    const stops = [
      [180, 65],
      [360, 50],
      [505, 195],
      [615, 268],
      [728, 404],
    ];
    for (let i = 0; i < 5; i++) {
      const [x, y] = stops[Math.min(i, places - 1)];
      sendGoal(x, y, i >= places && i % 2 === 1 ? Math.PI / 2 : 0);
      untilReached(i + 1);
    }
    assert.equal(awards.length, 1);
    assert.equal(awards[0].stars, stars);
    stage.reset();
    delivered = 0;
    for (let i = 0; i < 5; i++) {
      sendGoal(80, 80, i % 2 === 0 ? Math.PI / 2 : 0);
      untilReached(i + 1);
    }
    assert.equal(awards[1].stars, 1);
  });
}

test("first goal explains the press, previews invalid positions, and tracks the release", () => {
  const hint = () => {
    labels = [];
    stage.draw();
    return labels.join(" ");
  };
  assert.match(hint(), /Drag.*Enter/);
  canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: 260, clientY: 150 }));
  assert.match(hint(), /obstacle/);
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 180, clientY: 80 }));
  canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: 260, clientY: 150 }));
  assert.match(hint(), /Aim.*release to send/);
  assert.equal(published.length, 0);
  canvas.dispatchEvent(new MouseEvent("mouseup", { clientX: 260, clientY: 150 }));
  assert.match(hint(), /Driving automatically/);
  untilReached(1);
  assert.match(hint(), /1\/5.*next goal/);
});

test("the goal preview measures from the drag start to the nearest earlier destination", () => {
  const preview = (x: number, y: number) => {
    canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y }));
    labels = [];
    stage.draw();
    return labels.join(" ");
  };
  sendGoal(70, 45);
  untilReached(1);
  assert.match(preview(369, 45), /2\.99 m.*at least 3 m/);
  canvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 370, clientY: 45 }));
  assert.match(preview(80, 45), /3\.00 m.*OK for ★3/);
  canvas.dispatchEvent(new MouseEvent("mouseleave"));
  assert.equal(published.filter((message) => message.topic === "/goal_pose").length, 1);

  sendGoal(400, 40);
  untilReached(2);
  assert.match(preview(70, 150), /1\.05 m.*at least 3 m/);
  assert.ok(labels.includes("1") && labels.includes("2"));
  assert.match(preview(260, 150), /obstacle/);
  sendGoal(380, 40, Math.PI / 2);
  untilReached(3);
  assert.match(preview(70, 450), /Reach 5 to finish.*reset.*★3/);
  stage.reset();
  assert.doesNotMatch(preview(70, 450), /Nearest previous goal|reset to try/);
});

test("five destinations separated by at least three metres earn three stars", () => {
  const stops = [
    [50, 450],
    [70, 45],
    [400, 40],
    [725, 115],
    [725, 450],
  ];
  for (const [index, [x, y]] of stops.entries()) {
    sendGoal(x, y);
    untilReached(index + 1);
  }
  assert.equal(awards.length, 1);
  assert.equal(awards[0].stars, 3);
  assert.match(awards[0].stats, /Locations ≥ 3 m apart <b>5/);
});

for (const order of [
  [130, 60, 200],
  [60, 200, 130],
]) {
  test(
    "navigation counts the widest subset regardless of arrival order " + order.join(", "),
    () => {
      for (const [i, x] of order.entries()) {
        sendGoal(x, 80);
        untilReached(i + 1);
      }
      sendGoal(80, 240);
      untilReached(4);
      sendGoal(80, 240, 1);
      untilReached(5);
      assert.equal(awards[0].stars, 2);
      assert.match(awards[0].stats, /Locations ≥ 1 m apart <b>3/);
    },
  );
}

test("replacing an active goal only counts the destination actually reached", () => {
  sendGoal(180, 80, 0);
  frames(10);
  assert.ok(pose.x > 80);
  sendGoal(80, 180, Math.PI / 2);
  untilReached(1);
  assert.ok(Math.hypot(pose.x - 80, pose.y - 180) < 14);
  assert.ok(Math.abs(pose.theta - Math.PI / 2) < 0.07);
  assert.equal(awards.length, 0);
});

test("an invalid replacement leaves the accepted goal running", () => {
  sendGoal(180, 80, 0);
  frames(10);
  sendGoal(260, 150, 0);
  assert.match(status, /obstacle/);
  untilReached(1);
  assert.ok(Math.hypot(pose.x - 180, pose.y - 80) < 14);
  assert.equal(published.filter((entry) => entry.topic === "/goal_pose").length, 1);
});
