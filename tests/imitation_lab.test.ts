// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { Drive, laneDelta, timeInLane } from "../src/lib/imitation/drive";
import { ImitationLab } from "../src/lib/imitation/lab";
import {
  BC_EPOCHS,
  IMITATION_DT,
  IMITATION_TESTS,
  collectTeacherDemo,
  collectRecoveryDemos,
  evaluateImitation,
  makeLearnerRobot,
} from "../src/lib/imitation_model";

function trainedLab() {
  const lab = new ImitationLab();
  lab.experiment.data = lab.experiment.data.append(collectTeacherDemo(), "manual");
  train(lab);
  return lab;
}

function train(lab: ImitationLab) {
  assert.ok(lab.allowed("train"));
  lab.startTraining();
  assert.equal(lab.panel, "learn");
  for (let frame = 0; frame < BC_EPOCHS; frame++) {
    const model = lab.stepTraining();
    if (model) return model;
  }
  assert.fail("training did not finish");
}

function compare(lab: ImitationLab, speed = 1) {
  assert.ok(lab.allowed("compare"));
  lab.startComparison();
  const events = [];
  for (let i = 0; i < 800; i++) {
    const event = lab.drive.advance(0.1, speed, 0, () => {});
    if (event) events.push(event);
    if (event === "evaluation-complete") break;
  }
  assert.deepEqual(events, [
    "course-complete",
    "next-course",
    "course-complete",
    "next-course",
    "evaluation-complete",
  ]);
  lab.completeComparison();
  assert.equal(lab.panel, "test");
  assert.ok(lab.allowed("finish"));
  return lab.experiment.result!;
}

for (const steering of [[0], [-1, 0], [1, 0], [-1, 1]]) {
  test(`three stars require both directions in the retained manual samples (${steering})`, () => {
    const lab = new ImitationLab();
    const exp = lab.experiment;
    const samples = collectTeacherDemo().map((sample, i) => ({
      ...sample,
      action: steering[i % steering.length],
    }));
    exp.data = exp.data.append(samples, "manual");
    train(lab);
    compare(lab);
    exp.milestones.answer(true);
    exp.data = exp.data.append(collectRecoveryDemos(), "recovery").select("recovery", true);
    train(lab);
    compare(lab);
    exp.milestones.answer(false);
    assert.equal(exp.milestones.reflection, true);
    assert.equal(exp.milestones.stars, steering.includes(-1) && steering.includes(1) ? 3 : 2);
  });
}

test("manual drives use the recording clock regardless of the comparison speed", () => {
  const drive = new Drive();
  const samples: number[] = [];
  for (let i = 0; i < 12; i++)
    drive.advance(IMITATION_DT, 2, i < 4 ? -1 : 1, (source, tick) => {
      assert.equal(source, "manual");
      samples.push(tick);
    });
  assert.deepEqual(samples, [0, 3, 6, 9]);
  assert.deepEqual(drive.actions, [-1, -1, 1, 1]);
  assert.equal(drive.robots[0].ticks, 12);
});

test("playback speed changes neither condition ordering nor either policy's driving result", () => {
  const lab = trainedLab();
  const slow = compare(lab, 0.5);
  const fast = compare(lab, 2);
  assert.deepEqual(slow.runs, fast.runs);
  assert.equal(slow.entrants[0].role, "initial");
  const { initialPolicy, policy } = fast.entrants[1].model;
  for (const [i, p] of [initialPolicy, policy].entries()) {
    const expected = IMITATION_TESTS.map(({ course, offset }) =>
      evaluateImitation(p, course, offset),
    );
    assert.deepEqual(fast.runs[i], expected);
  }
});

test("changing selected examples requires retraining, and stopping a fit retains the last model", () => {
  const lab = trainedLab();
  const initial = compare(lab);
  const exp = lab.experiment;
  exp.data = exp.data.append(collectRecoveryDemos(), "recovery");
  assert.ok(lab.allowed("finish"), "unselected recovery samples do not invalidate evaluation");
  exp.data = exp.data.select("recovery", true);
  assert.equal(lab.panel, "data");
  assert.equal(lab.allowed("finish"), false);
  assert.equal(lab.allowed("compare"), false);
  lab.startTraining();
  lab.stepTraining();
  lab.stop();
  assert.equal(exp.current, initial.entrants[1].model);
  assert.equal(exp.previous, undefined);
  exp.data = exp.data.select("recovery", false);
  assert.ok(lab.allowed("finish"));

  exp.data = exp.data.select("recovery", true);
  const newer = train(lab);
  assert.equal(newer.revision, 2);
  assert.equal(exp.selected, "previous");
  assert.equal(lab.allowed("finish"), false);
  const comparison = compare(lab);
  assert.deepEqual(comparison.entrants[0], { role: "previous", model: initial.entrants[1].model });
  assert.equal(comparison.entrants[1].model, newer);
});

test("reset and undo restore completed work without resuming interrupted trials or fits", () => {
  const lab = trainedLab();
  lab.experiment.recorded = [-1, 1, 0];
  lab.experiment.selected = "replay";
  const result = compare(lab);
  assert.equal(result.entrants[0].role, "replay");
  const snapshot = lab.experiment;
  lab.startComparison();
  lab.drive.advance(0.1, 1, 0, () => {});
  lab.reset(true);
  assert.equal(lab.mode, "idle");
  assert.equal(lab.experiment.current, undefined);
  assert.equal(lab.experiment.result, undefined);
  assert.deepEqual(lab.experiment.recorded, [-1, 1, 0]);
  assert.ok(lab.allowed("train"));
  lab.undoReset();
  assert.equal(lab.experiment, snapshot);
  assert.equal(lab.experiment.result, result);
  assert.equal(lab.drive.robots[0].ticks, 0);
  assert.equal(lab.allowed("undo-reset"), false);

  lab.experiment.data = lab.experiment.data.append(collectTeacherDemo(), "manual");
  lab.startTraining();
  lab.stepTraining();
  lab.reset(false);
  assert.equal(lab.experiment.data.samples.length, 0);
  assert.equal(lab.allowed("train"), false);
  lab.undoReset();
  assert.equal(lab.training, undefined);
  assert.equal(lab.mode, "idle");
  assert.equal(lab.experiment, snapshot);
  assert.ok(lab.allowed("train"));
});

test("reported lane differences subtract the displayed values at one decimal place", () => {
  const a = { ...makeLearnerRobot(), ticks: 3000, outsideSeconds: 5.04 };
  const b = { ...a, outsideSeconds: 5.06 };
  assert.equal(timeInLane([a]).toFixed(1), "95.0");
  assert.equal(timeInLane([b]).toFixed(1), "94.9");
  assert.equal(laneDelta([a], [b]), -0.1);
  assert.equal(timeInLane([makeLearnerRobot()]), 0);
});
