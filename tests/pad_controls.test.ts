// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { makePanelInput } from "../src/lib/pad_controls";

const timing = { delayMs: 360, intervalMs: 80, fastAfter: 3, fastIntervalMs: 35 };

function pad(pressed: number[] = [], axes = [0, 0]): Gamepad {
  return {
    axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })),
  } as Gamepad;
}

test("a stick and D-pad share a direction's repeat timer and accelerate only after the delay", () => {
  const panel = makePanelInput(timing);
  const stick = pad([], [0, -1]);
  const dpad = pad([12]);
  assert.equal(panel.poll(stick, 0).steps.up, 1);
  assert.equal(panel.poll(dpad, 359).steps.up, 0);
  assert.equal(panel.poll(dpad, 360).steps.up, 2);
  assert.equal(panel.poll(stick, 439).steps.up, 0);
  assert.equal(panel.poll(stick, 440).steps.up, 3);
  assert.equal(panel.poll(stick, 475).steps.up, 4);
  panel.poll(pad(), 476);
  assert.equal(panel.poll(stick, 477).steps.up, 1);
});

test("consumed directions stay silent through panel changes and long holds until released", () => {
  const panel = makePanelInput(timing);
  const held = pad([0, 9, 13]);
  panel.consume(held);
  panel.pause();
  const resumed = panel.poll(held, 10_000);
  assert.equal(resumed.steps.down, 0);
  assert.equal(resumed.edge(9), false);
  assert.equal(resumed.edge(0), false);
  panel.poll(pad([9]), 10_001);
  const fresh = panel.poll(held, 10_002);
  assert.equal(fresh.steps.down, 1);
  assert.equal(fresh.edge(0), true);
  assert.equal(fresh.edge(9), false, "Start was never released");
  panel.consume(null);
  assert.equal(panel.poll(held, 10_003).edge(9), true, "A new controller has its own edges");
});
