// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { comparePolicies } from "../src/lib/reinforcement/comparison";
import {
  RL_EPISODES,
  RL_MAX_STEPS,
  RL_STARTS,
  createReinforcementTrainer,
  evaluateReinforcement,
  type RewardPreset,
} from "../src/lib/reinforcement_model";

function trainedPolicy(preset: RewardPreset) {
  const trainer = createReinforcementTrainer(preset);
  trainer.step(RL_EPISODES);
  return trainer.snapshot();
}

test("the initial baseline uses the chosen reward rule and retains the entire evaluation", () => {
  const policy = trainedPolicy("bonus");
  const comparison = comparePolicies(policy);
  const [before, after] = comparison.sides;
  assert.equal(comparison.previous, false);
  assert.equal(before.policy.episodes, 0);
  assert.equal(before.policy.preset, policy.preset);
  assert.equal(comparison.differentRewards, false);
  assert.equal(comparison.bonusLoop, true);
  assert.deepEqual(comparison.previewMoves, [16, 16, 16]);
  assert.ok(after.runs.every((run) => run.steps === RL_MAX_STEPS));
  const expected = RL_STARTS.map((start) => evaluateReinforcement(policy, start));
  assert.deepEqual(after.runs, expected);
  assert.equal(
    after.meanReturn,
    expected.reduce((sum, run) => sum + run.return, 0) / expected.length,
  );
  assert.equal(
    after.bonusVisits,
    expected.reduce((sum, run) => sum + run.bonusVisits, 0),
  );
});

test("each side keeps its own reward rule and short runs end the preview at the last move", () => {
  const goal = trainedPolicy("goal");
  const bonus = trainedPolicy("bonus");
  const comparison = comparePolicies(goal, bonus);
  assert.equal(comparison.previous, true);
  assert.equal(comparison.differentRewards, true);
  assert.equal(comparison.bonusLoop, false);
  assert.deepEqual(
    comparison.sides.map((side) => side.reached),
    [0, RL_STARTS.length],
  );
  for (const [index, policy] of [bonus, goal].entries()) {
    const side = comparison.sides[index];
    assert.equal(side.policy, policy);
    assert.deepEqual(
      side.runs,
      RL_STARTS.map((start) => evaluateReinforcement(policy, start)),
    );
  }
  assert.deepEqual(comparePolicies(goal, goal).previewMoves, [8, 6, 8]);
});
