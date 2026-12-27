// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setLang } from "../src/i18n";
import { gameStarGoals } from "../src/lib/game_stars";
import { guidedStarGoals } from "../src/lib/guided_stars";
import { labStarGoals } from "../src/lib/lab_stars";
import {
  calibrationStars,
  cameraStars,
  lessonStarGoals,
  localizationStars,
  missionStars,
  navigationStars,
  sortingStars,
  timedLessonStars,
  triangleStars,
} from "../src/lib/lesson_stars";
import { starGoals, starGoalsMarkup } from "../src/lib/star_goals";

test("every catalog entry has exactly one rubric with three distinct goals in both languages", () => {
  const catalog = JSON.parse(
    readFileSync(new URL("../src/core/stages.generated.json", import.meta.url), "utf8"),
  );
  for (const { id, mode } of catalog) {
    setLang("ja");
    const sources = [gameStarGoals, guidedStarGoals, labStarGoals, lessonStarGoals];
    assert.equal(sources.filter((read) => read(id)).length, 1, id);
    const ja = starGoals(id)!;
    setLang("en");
    const en = starGoals(id)!;
    for (const labels of [ja, en]) {
      assert.equal(new Set(labels).size, 3, id);
      assert.ok(
        labels.every((s) => s.trim() && !/undefined|NaN/.test(s)),
        id,
      );
    }
    assert.notDeepEqual(ja, en, id);
    assert.doesNotMatch(en.join(" "), /[ぁ-んァ-ヶ一-龯]/);
    assert.equal(starGoalsMarkup(id, mode === "game").match(/<dt /g)?.length, 3, id);
  }
  assert.equal(starGoalsMarkup("unregistered", false), "");
});

for (const [id, two, three] of [
  ["param_tuner", 32, 5],
  ["lidar_avoidance", 75, 7.5],
  ["mapping_mission", 90, 21],
  ["edge_detection", 45, 18],
  ["object_detection", 35, 9.5],
  ["joint_teleop", 36, 6],
  ["ik_reach", 32, 6],
] as const) {
  test(id + " grades on the displayed hundredth of a second", () => {
    assert.equal(timedLessonStars(id, two + 0.01), 1);
    assert.equal(timedLessonStars(id, two), 2);
    assert.equal(timedLessonStars(id, three + 0.01), 2);
    assert.equal(timedLessonStars(id, three + 0.001), 3);
    assert.equal(timedLessonStars(id, three), 3);
  });
}

test("triangle precision is limited by the worst corner, path average or closing position", () => {
  for (const [v, p, stars] of [
    [20, 14, 1],
    [12, 8, 2],
    [2.5, 1, 3],
  ] as const) {
    assert.equal(triangleStars(v, p, v), stars);
    assert.equal(triangleStars(v + 0.1, p, v), stars - 1);
    assert.equal(triangleStars(v, p + 0.1, v), stars - 1);
    assert.equal(triangleStars(v, p, v + 0.1), stars - 1);
  }
});

test("TF and localization score accuracy independently of time spent reading", () => {
  assert.deepEqual([0.94, 0.95, 0.969, 0.97, 0.999, 1].map(calibrationStars), [0, 1, 1, 2, 2, 3]);
  assert.deepEqual([0.33, 0.13, 0.12, 0.07, 0.06, 0].map(localizationStars), [1, 1, 2, 2, 3, 3]);
});

test("the shortest program and a perfect sort also require an expert time for three stars", () => {
  assert.equal(missionStars(3, 4.81), 2);
  assert.equal(sortingStars(0, 13.01), 2);
  assert.equal(navigationStars(5, 4), 2);
});

test("successful tasks reward short programs, spaced destinations and careful sorting", () => {
  assert.deepEqual(
    [6, 5, 4, 3].map((blocks) => missionStars(blocks, 4.8)),
    [1, 2, 2, 3],
  );
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((n) => navigationStars(n, n)),
    [1, 1, 2, 2, 3],
  );
  assert.deepEqual(
    [3, 2, 1, 0].map((n) => sortingStars(n, 13)),
    [1, 2, 2, 3],
  );
});
