// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import {
  IMITATION_DT,
  IMITATION_TESTS,
  LANE_START,
  LANE_FINISH,
  RECORD_INTERVAL_TICKS,
  makeLearnerRobot,
  observeLearner,
  stepLearner,
  replayAction,
  imitationSuccess,
  type LearnerRobot,
  type Observation,
} from "../imitation_model";
import type { Comparison, Entrants } from "./experiment";

export const timeInLane = (runs: LearnerRobot[]): number => {
  const duration = runs.reduce((sum, r) => sum + r.ticks * IMITATION_DT, 0);
  return duration
    ? Math.max(
        0,
        Math.min(100, 100 * (1 - runs.reduce((sum, r) => sum + r.outsideSeconds, 0) / duration)),
      )
    : 0;
};
export const successes = (runs: LearnerRobot[]): number => runs.filter(imitationSuccess).length;

// Match the displayed precision of the individual results before subtracting.
export function laneDelta(before: LearnerRobot[], after: LearnerRobot[]): number {
  const a = Number(timeInLane(before).toFixed(1));
  const b = Number(timeInLane(after).toFixed(1));
  return Number((b - a).toFixed(1));
}

export type SampleHandler = (
  source: "manual" | "current",
  tick: number,
  observation: Observation,
  action: number,
) => void;

type DriveEvent = "next-course" | "course-complete" | "evaluation-complete" | "recording-complete";

/** Advances one recording or all comparison courses using the same fixed simulation tick. */
export class Drive {
  readonly actions: number[] = [];
  readonly runs: Comparison["runs"] = [[], []];
  robots = [makeLearnerRobot()];
  trails: [number, number][][] = [[]];
  testIndex = 0;
  course = 0;
  private accumulator = 0;
  private betweenCases = 0;
  private done = false;

  constructor(readonly entrants?: Entrants) {
    if (entrants) this.startCourse();
  }

  get view() {
    return this.entrants ? "compare" : "manual";
  }

  get progress() {
    const fraction = (this.robots[0].x - LANE_START) / (LANE_FINISH - LANE_START);
    return this.entrants ? (this.testIndex + fraction) / IMITATION_TESTS.length : fraction;
  }

  private startCourse() {
    const test = IMITATION_TESTS[this.testIndex];
    this.course = test.course;
    this.robots = [
      makeLearnerRobot(test.course, test.offset),
      makeLearnerRobot(test.course, test.offset),
    ];
    this.trails = [[], []];
    this.accumulator = 0;
    this.betweenCases = 0;
  }

  private driveManual(action: number, sample: SampleHandler) {
    const robot = this.robots[0];
    if (robot.ticks % RECORD_INTERVAL_TICKS === 0) {
      sample("manual", robot.ticks, observeLearner(robot, this.course), action);
      this.actions.push(action);
    }
    stepLearner(robot, action, this.course);
  }

  private driveModels(entrants: Entrants, sample: SampleHandler) {
    entrants.forEach((entrant, i) => {
      const robot = this.robots[i];
      if (entrant.role === "replay") {
        stepLearner(robot, replayAction(entrant.actions, robot.ticks), this.course);
        return;
      }
      const observation = observeLearner(robot, this.course);
      const policy =
        entrant.role === "initial" ? entrant.model.initialPolicy : entrant.model.policy;
      const action = policy(observation);
      if (entrant.role === "current") sample("current", robot.ticks, observation, action);
      stepLearner(robot, action, this.course);
    });
  }

  advance(
    dt: number,
    speed: number,
    steering: number,
    sample: SampleHandler,
  ): DriveEvent | undefined {
    if (this.done) return;
    if (this.betweenCases > 0) {
      this.betweenCases -= dt;
      if (this.betweenCases > 0) return;
      this.testIndex++;
      this.startCourse();
      return "next-course";
    }

    this.accumulator += dt * (this.entrants ? speed : 1);
    while (this.accumulator >= IMITATION_DT) {
      this.accumulator -= IMITATION_DT;
      if (this.entrants) this.driveModels(this.entrants, sample);
      else this.driveManual(steering, sample);
      const first = this.robots[0];
      if (first.ticks % RECORD_INTERVAL_TICKS === 0)
        this.robots.forEach((r, i) => this.trails[i].push([r.x, r.y]));
      if (first.x < LANE_FINISH) continue;
      if (this.entrants) {
        this.robots.forEach((r, i) => this.runs[i].push({ ...r }));
        if (this.testIndex + 1 < IMITATION_TESTS.length) {
          this.betweenCases = 1;
          return "course-complete";
        }
      }
      this.done = true;
      return this.entrants ? "evaluation-complete" : "recording-complete";
    }
  }
}
