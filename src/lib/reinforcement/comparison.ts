// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import {
  RL_STARTS,
  createReinforcementTrainer,
  evaluateReinforcement,
  type ReinforcementPolicy,
} from "../reinforcement_model";

const PREVIEW_MOVES = 16;
export const PREVIEW_STEP_SECONDS = 0.18;

function evaluatePolicy(policy: ReinforcementPolicy) {
  const runs = RL_STARTS.map((start) => evaluateReinforcement(policy, start));
  return {
    policy,
    runs,
    reached: runs.filter((run) => run.success).length,
    meanReturn: runs.reduce((sum, run) => sum + run.return, 0) / runs.length,
    bonusVisits: runs.reduce((sum, run) => sum + run.bonusVisits, 0),
  };
}

/** The replay can be shortened or skipped without changing the full evaluation. */
export function comparePolicies(current: ReinforcementPolicy, previous?: ReinforcementPolicy) {
  const baseline = previous ?? createReinforcementTrainer(current.preset).snapshot();
  const before = evaluatePolicy(baseline);
  const after = evaluatePolicy(current);
  return {
    previous: !!previous,
    sides: [before, after],
    differentRewards: baseline.preset !== current.preset,
    bonusLoop: after.runs.some((run) => !run.success && run.bonusVisits > 3),
    previewMoves: RL_STARTS.map((_, i) =>
      Math.min(PREVIEW_MOVES, Math.max(before.runs[i].steps, after.runs[i].steps)),
    ),
  } as const;
}

export type Comparison = ReturnType<typeof comparePolicies>;
