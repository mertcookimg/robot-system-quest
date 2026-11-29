// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import {
  BT_ROUTE,
  BtRouteDemo,
  DEFAULT_BT_ROUTE_CONFIG,
  type BtRouteConfig,
  type BtRouteScenario,
} from "../src/lib/bt_route.ts";

const solution: BtRouteConfig = { root: "fallback", direct: "sequence", detourFirst: false };

function finish(demo: BtRouteDemo) {
  const result = demo.tick(100);
  assert.equal(result.done, true);
  assert.equal(result.active, null);
  assert.equal(result.commandedSpeed, 0);
  return result;
}

test("the default tree exposes why a true condition in Fallback skips movement", () => {
  const demo = new BtRouteDemo();
  assert.deepEqual(demo.snapshot.config, DEFAULT_BT_ROUTE_CONFIG);
  assert.deepEqual(Object.values(demo.snapshot.statuses), Array(5).fill("IDLE"));
  demo.step(); // Root.
  demo.step(); // Direct branch.
  const checked = demo.step();
  assert.equal(checked.active, "condition");
  assert.equal(checked.statuses.condition, "SUCCESS");
  assert.equal(checked.statuses.move, "IDLE");
  assert.equal(checked.arrived, false);
  const branch = demo.step();
  assert.equal(branch.statuses.direct, "SUCCESS");
  assert.equal(branch.statuses.move, "IDLE");
  assert.equal(branch.trace.at(-1)?.reason, "stop-success");
  assert.equal(branch.trace.at(-1)?.rule, "fallback");
  const root = demo.step();
  assert.equal(root.trace.at(-1)?.reason, "advance-success");
  assert.equal(root.trace.at(-1)?.next, "detour");
  assert.equal(root.statuses.root, "RUNNING");
  const result = finish(demo);
  assert.equal(result.arrived, true);
  assert.deepEqual(result.usedRoutes, ["detour"]);
  assert.equal(
    result.missionSuccess,
    false,
    "an unnecessary detour is not the requested open-route behavior",
  );
});

test("a successful BT is not automatically a completed navigation task", () => {
  const demo = new BtRouteDemo({ ...solution, direct: "fallback" }, "open");
  const result = finish(demo);
  assert.equal(result.statuses.root, "SUCCESS");
  assert.equal(result.statuses.condition, "SUCCESS");
  assert.equal(result.statuses.move, "IDLE");
  assert.equal(result.statuses.detour, "IDLE");
  assert.equal(result.arrived, false);
  assert.equal(result.missionSuccess, false);
  assert.deepEqual(result.usedRoutes, []);
  assert.equal(result.x, BT_ROUTE.start.x);
});

test("a Sequence uses the successful condition before starting a move and remembers its running child", () => {
  const demo = new BtRouteDemo(solution, "open");
  for (let n = 0; n < 5; n++) demo.step();
  const started = demo.snapshot;
  assert.equal(started.active, "move");
  assert.equal(started.statuses.condition, "SUCCESS");
  assert.equal(started.statuses.move, "RUNNING");
  assert.equal(started.statuses.direct, "RUNNING");
  assert.equal(started.statuses.root, "RUNNING");
  assert.equal(started.commandedSpeed, BT_ROUTE.speed);
  const moved = demo.step();
  assert.ok(Math.abs(moved.x - (BT_ROUTE.start.x + BT_ROUTE.speed * 0.5)) < 1e-10);
  assert.equal(moved.y, BT_ROUTE.start.y);
  assert.equal(moved.trace.filter((event) => event.kind === "condition").length, 1);
  const result = finish(demo);
  assert.equal(result.statuses.root, "SUCCESS");
  assert.equal(result.statuses.detour, "IDLE");
  assert.deepEqual(result.usedRoutes, ["move"]);
  assert.equal(result.missionSuccess, true);
});

test("a false condition stops the Sequence and Fallback advances to the safe detour", () => {
  const demo = new BtRouteDemo(solution, "blocked");
  demo.step();
  demo.step();
  const check = demo.step();
  assert.equal(check.statuses.condition, "FAILURE");
  assert.equal(check.trace.at(-1)?.reason, "blocked");
  const branch = demo.step();
  assert.equal(branch.statuses.direct, "FAILURE");
  assert.equal(branch.statuses.move, "IDLE");
  assert.equal(branch.trace.at(-1)?.reason, "stop-failure");
  const parent = demo.step();
  assert.equal(parent.statuses.root, "RUNNING");
  assert.equal(parent.trace.at(-1)?.next, "detour");
  assert.equal(parent.trace.at(-1)?.reason, "advance-failure");
  const result = finish(demo);
  assert.equal(
    result.statuses.direct,
    "FAILURE",
    "the failed branch remains visible after root success",
  );
  assert.equal(result.statuses.root, "SUCCESS");
  assert.equal(result.blockedAttempts, 0);
  assert.deepEqual(result.usedRoutes, ["detour"]);
  assert.equal(result.missionSuccess, true);
});

test("wrong branch semantics attempt the blocked movement before recovery, so arrival alone is insufficient", () => {
  const demo = new BtRouteDemo({ ...solution, direct: "fallback" }, "blocked");
  let snapshot = demo.snapshot;
  while (snapshot.statuses.move !== "FAILURE") snapshot = demo.step();
  assert.equal(snapshot.x, BT_ROUTE.stopX);
  assert.equal(snapshot.y, BT_ROUTE.goal.y);
  assert.equal(snapshot.commandedSpeed, 0);
  assert.equal(snapshot.blockedAttempts, 1);
  const result = finish(demo);
  assert.equal(result.arrived, true);
  assert.equal(result.statuses.root, "SUCCESS");
  assert.deepEqual(result.usedRoutes, ["move", "detour"]);
  assert.equal(result.missionSuccess, false);
});

test("already being at the goal completes a later navigation action without faking movement or failure", () => {
  const demo = new BtRouteDemo({ ...solution, root: "sequence" }, "open");
  const result = finish(demo);
  assert.deepEqual(result.usedRoutes, ["move"]);
  assert.equal(result.statuses.detour, "SUCCESS");
  assert.equal(
    result.trace.find((event) => event.node === "detour" && event.kind === "action")?.reason,
    "already-arrived",
  );
  assert.equal(result.missionSuccess, true);
  const blocked = finish(new BtRouteDemo({ ...solution, root: "sequence" }, "blocked"));
  assert.equal(blocked.statuses.root, "FAILURE");
  assert.equal(blocked.statuses.detour, "IDLE");
  assert.equal(
    blocked.missionSuccess,
    false,
    "the same Sequence configuration fails the blocked scene",
  );
});

test("a detour after a blocked move retreats along the approach before following the upper lane", () => {
  const demo = new BtRouteDemo({ ...solution, direct: "fallback" }, "blocked");
  let snapshot = demo.snapshot;
  while (snapshot.statuses.detour !== "RUNNING") snapshot = demo.step();
  assert.equal(snapshot.x, BT_ROUTE.stopX);
  assert.equal(snapshot.y, BT_ROUTE.start.y);
  assert.equal(snapshot.heading, Math.PI, "the first detour command points back down the approach");
  assert.deepEqual(snapshot.usedRoutes, ["move", "detour"]);

  snapshot = demo.tick(0.5);
  assert.ok(Math.abs(snapshot.x - (BT_ROUTE.stopX - BT_ROUTE.speed * 0.5)) < 1e-10);
  assert.equal(snapshot.y, BT_ROUTE.start.y);
  snapshot = demo.tick((snapshot.x - BT_ROUTE.start.x) / BT_ROUTE.speed);
  assert.equal(snapshot.x, BT_ROUTE.start.x);
  assert.equal(snapshot.y, BT_ROUTE.start.y);
  assert.equal(snapshot.heading, -Math.PI / 2);

  snapshot = demo.tick((BT_ROUTE.start.y - BT_ROUTE.detourY) / BT_ROUTE.speed);
  assert.equal(snapshot.x, BT_ROUTE.start.x);
  assert.equal(snapshot.y, BT_ROUTE.detourY);
  assert.equal(snapshot.heading, 0);
  snapshot = demo.tick((BT_ROUTE.goal.x - BT_ROUTE.start.x) / BT_ROUTE.speed);
  assert.equal(snapshot.x, BT_ROUTE.goal.x);
  assert.equal(snapshot.y, BT_ROUTE.detourY);
  assert.equal(snapshot.heading, Math.PI / 2);
  snapshot = demo.tick((BT_ROUTE.goal.y - BT_ROUTE.detourY) / BT_ROUTE.speed);
  assert.equal(snapshot.arrived, true);
  assert.equal(snapshot.commandedSpeed, 0);
  assert.equal(snapshot.blockedAttempts, 1);
  assert.deepEqual(snapshot.usedRoutes, ["move", "detour"]);

  demo.reset();
  while (!demo.snapshot.done) {
    const position = demo.tick(0.01);
    assert.ok(
      Math.abs(position.y - BT_ROUTE.start.y) < 1e-10 ||
        Math.abs(position.x - BT_ROUTE.start.x) < 1e-10 ||
        Math.abs(position.y - BT_ROUTE.detourY) < 1e-10 ||
        Math.abs(position.x - BT_ROUTE.goal.x) < 1e-10,
      "every sampled pose lies on a passage, with no diagonal through the central wall",
    );
  }
});

test("a detour from the initial pose skips the zero-length return segment and commands upward motion", () => {
  const demo = new BtRouteDemo(solution, "blocked");
  let snapshot = demo.snapshot;
  while (snapshot.statuses.detour !== "RUNNING") snapshot = demo.step();
  assert.equal(snapshot.heading, -Math.PI / 2);
  assert.equal(snapshot.commandedSpeed, BT_ROUTE.speed);
  snapshot = demo.tick(0.5);
  assert.equal(snapshot.x, BT_ROUTE.start.x);
  assert.ok(Math.abs(snapshot.y - (BT_ROUTE.start.y - BT_ROUTE.speed * 0.5)) < 1e-10);
  assert.deepEqual(snapshot.usedRoutes, ["detour"]);
});

test("all eight editable trees are executable; only one satisfies both scene objectives", () => {
  const both: BtRouteConfig[] = [];
  for (const root of ["sequence", "fallback"] as const) {
    for (const direct of ["sequence", "fallback"] as const) {
      for (const detourFirst of [false, true]) {
        const config = { root, direct, detourFirst };
        const open = finish(new BtRouteDemo(config, "open"));
        const blocked = finish(new BtRouteDemo(config, "blocked"));
        if (open.missionSuccess && blocked.missionSuccess) both.push(config);
        assert.ok(open.trace.length > 0 && blocked.trace.length > 0);
        assert.ok(open.elapsed < 30 && blocked.elapsed < 30);
      }
    }
  }
  assert.deepEqual(both, [solution]);
});

test("stepping and continuous frames reach the same states, poses, routes and evaluation order", () => {
  for (const root of ["sequence", "fallback"] as const) {
    for (const direct of ["sequence", "fallback"] as const) {
      for (const detourFirst of [false, true]) {
        for (const scenario of ["open", "blocked"] as BtRouteScenario[]) {
          const config = { root, direct, detourFirst };
          const reference = finish(new BtRouteDemo(config, scenario));
          for (const dt of [0.01, 1 / 30, 0.7, 3, null]) {
            const demo = new BtRouteDemo(config, scenario);
            let result = demo.snapshot;
            for (let n = 0; n < 4000 && !result.done; n++)
              result = dt === null ? demo.step() : demo.tick(dt);
            assert.equal(result.done, true);
            assert.deepEqual(result.statuses, reference.statuses);
            assert.deepEqual(result.usedRoutes, reference.usedRoutes);
            assert.equal(result.missionSuccess, reference.missionSuccess);
            assert.equal(result.blockedAttempts, reference.blockedAttempts);
            assert.ok(Math.abs(result.elapsed - reference.elapsed) < 1e-8);
            assert.ok(Math.hypot(result.x - reference.x, result.y - reference.y) < 1e-8);
            assert.deepEqual(
              result.trace.map(({ time: _time, ...event }) => event),
              reference.trace.map(({ time: _time, ...event }) => event),
            );
          }
        }
      }
    }
  }
});

test("invalid dt and post-completion ticks cannot change state; snapshots and configs are isolated", () => {
  const config = { ...solution };
  const demo = new BtRouteDemo(config, "open");
  config.root = "sequence";
  const initial = demo.snapshot;
  for (const dt of [0, -1, NaN, Infinity]) assert.deepEqual(demo.tick(dt), initial);
  initial.config.root = "sequence";
  initial.statuses.root = "FAILURE";
  initial.usedRoutes.push("detour");
  assert.equal(demo.snapshot.config.root, "fallback");
  assert.equal(demo.snapshot.statuses.root, "IDLE");
  assert.deepEqual(demo.snapshot.usedRoutes, []);
  const result = finish(demo);
  assert.deepEqual(demo.tick(10), result);
  assert.deepEqual(demo.step(), result);
  result.trace[0].node = "detour";
  assert.equal(demo.snapshot.trace[0].node, "root");
});

test("reset preserves or replaces the tree and scene and clears outcomes, motion and trace", () => {
  const demo = new BtRouteDemo(solution, "blocked");
  finish(demo);
  const reset = demo.reset();
  assert.deepEqual(reset.config, solution);
  assert.equal(reset.scenario, "blocked");
  assert.equal(reset.elapsed, 0);
  assert.equal(reset.x, BT_ROUTE.start.x);
  assert.equal(reset.y, BT_ROUTE.start.y);
  assert.equal(reset.done, false);
  assert.equal(reset.missionSuccess, false);
  assert.deepEqual(reset.trace, []);
  assert.deepEqual(reset.usedRoutes, []);
  assert.deepEqual(Object.values(reset.statuses), Array(5).fill("IDLE"));
  demo.reset({ ...solution, detourFirst: true }, "open");
  assert.equal(finish(demo).missionSuccess, false);
});
