// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { canMoveTo, canTravel } from "../src/lib/walls.ts";

const walls = [{ x: 100, y: 100, w: 20, h: 200 }];

test("a swept circle cannot cross a wall between two clear endpoints", () => {
  const start = { x: 50, y: 200 };
  assert.ok(canMoveTo(walls, 700, 200, 14));
  assert.ok(!canTravel(walls, start, 700, 200, 14));
  assert.ok(!canTravel(walls, { x: 700, y: 200 }, start.x, start.y, 14));
  assert.ok(!canTravel(walls, start, NaN, 200, 14));
  assert.ok(!canTravel(walls, start, Number.MAX_VALUE, 200, 14));
});

test("a swept circle preserves rounded corner clearance and tangential travel", () => {
  // Two parallel segments pass the upper left corner at 12.73 and 14.14 px.
  assert.ok(!canTravel(walls, { x: 82, y: 100 }, 100, 82, 14));
  assert.ok(canTravel(walls, { x: 80, y: 100 }, 100, 80, 14));
  assert.ok(canTravel(walls, { x: 50, y: 86 }, 200, 86, 14));
});
