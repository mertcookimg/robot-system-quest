// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { fixedStep } from "../src/lib/fixed_step";
import { ik, fk, COURSE_TARGETS } from "../src/lib/arm";
import { cameraWallDepth } from "../src/lib/camera_mission";
import { cameraStars } from "../src/lib/lesson_stars";

test("different display frequencies advance exactly the same simulation clock", () => {
  for (const frequency of [30, 50, 59.94, 60, 120, 144]) {
    const ticks: number[] = [];
    const clock = fixedStep((seconds) => ticks.push(seconds));
    const frames = Math.floor(frequency * 10);
    for (let i = 0; i < frames; i++) clock.update(1 / frequency);
    clock.update(10 - frames / frequency);
    assert.equal(ticks.length, 600);
    assert.ok(ticks.every((s) => s === 1 / 60));
    clock.update(1 / 120);
    clock.reset();
    clock.update(1 / 120);
    assert.equal(ticks.length, 600, "a restart cannot inherit the previous remainder");
  }
});

test("the commanded elbow bend stays continuous across the centerline", () => {
  for (const sign of [false, true]) {
    const a = ik(399, 252, sign);
    const b = ik(400, 252, sign);
    const c = ik(401, 252, sign);
    for (const pose of [a, c]) {
      assert.ok(Math.abs(pose.q1 - b.q1) < 0.01);
      assert.ok(Math.abs(pose.q2 - b.q2) < 0.01);
    }
    for (const { x, y } of COURSE_TARGETS) {
      const { q1, q2 } = ik(x, y, sign);
      const { ee } = fk(q1, q2);
      assert.ok(Math.hypot(ee.x - x, ee.y - y) < 1e-6);
    }
  }
});

test("a camera ray stops at the nearest wall, including axis-aligned rays", () => {
  assert.equal(cameraWallDepth(60, 60, 0, 1), 436);
  assert.equal(cameraWallDepth(60, 120, 1, 0), 70);
  assert.ok(cameraWallDepth(60, 225, 70, 185) < 1, "the pillar hides the cone");
  assert.ok(cameraWallDepth(130, 225, 0, 185) > 1, "the cone is visible from the aisle");
});

test("speed alone cannot earn expert camera scores", () => {
  assert.equal(cameraStars("edge_detection", 18, false), 2);
  assert.equal(cameraStars("edge_detection", 18, true), 3);
  assert.equal(cameraStars("object_detection", 5, true, false), 1);
  assert.equal(cameraStars("object_detection", 9.5, false, true), 2);
  assert.equal(cameraStars("object_detection", 9.5, true, true), 3);
  assert.equal(cameraStars("object_detection", 9.51, true, true), 2);
});
