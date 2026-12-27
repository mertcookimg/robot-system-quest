// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import {
  countGameStars,
  explorationStars,
  gameStarGoals,
  lowestDifficulty,
  racingStars,
  rescueStars,
  soccerStars,
  sumoStars,
  tagStars,
  tennisStars,
  timedGameStars,
} from "../src/lib/game_stars";

for (const [id, two, three] of [
  ["delivery", 35, 6],
  ["follower", 18, 10.5],
  ["patrol", 45, 10],
] as const) {
  test(id + " uses inclusive limits at the precision shown on the scorecard", () => {
    assert.equal(timedGameStars(id, three), 3);
    assert.equal(timedGameStars(id, three + 0.001), 3);
    assert.equal(timedGameStars(id, three + 0.01), 2);
    assert.equal(timedGameStars(id, two), 2);
    assert.equal(timedGameStars(id, two + 0.01), 1);
    const goals = gameStarGoals(id)!;
    assert.ok(goals[1].includes(String(two)));
    assert.ok(goals[2].includes(String(three)));
  });
}

for (const [id, slow, fast, minimum, high] of [
  ["lidar_explorer", 90, 16.5, 25, 84],
  ["treasure_map", 95, 17, 50, 95],
] as const) {
  test(id + " requires time and the displayed battery or map percentage together", () => {
    assert.equal(explorationStars(id, fast, high), 3);
    assert.equal(explorationStars(id, fast, high - 0.4), 3);
    assert.equal(explorationStars(id, fast, high - 0.6), 2);
    assert.equal(explorationStars(id, fast + 0.01, high), 2);
    assert.equal(explorationStars(id, slow, minimum), 2);
    assert.equal(explorationStars(id, slow + 0.01, high), 1);
    assert.equal(explorationStars(id, fast, minimum - 1), 1);
  });
}

test("racing requires both a win and a fast finish for the top rating", () => {
  assert.deepEqual(
    [1, 2, 3].map((place) => racingStars(place, 16)),
    [3, 2, 1],
  );
  assert.equal(racingStars(1, 16.01), 2);
});

test("rescue requires all three bots within the time goal for three stars", () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((count) => rescueStars(count, 21)),
    [0, 1, 2, 3],
  );
  assert.equal(rescueStars(3, 21.01), 2);
});

test("soccer requires participation in a winning goal and all three for a Hard shutout", () => {
  assert.equal(soccerStars("hard", -1, 2), 0);
  assert.equal(soccerStars("hard", 0, 2), 0);
  assert.equal(soccerStars("easy", 3, 1), 1);
  assert.equal(soccerStars("normal", 3, 0), 0);
  assert.equal(soccerStars("normal", 3, 1), 2);
  assert.equal(soccerStars("hard", 1, 3), 2);
  assert.equal(soccerStars("hard", 2, 3), 2);
  assert.equal(soccerStars("hard", 3, 0), 0);
  assert.equal(soccerStars("hard", 3, 2), 2);
  assert.equal(soccerStars("hard", 3, 3), 3);
  const reduced = lowestDifficulty("hard", "easy");
  assert.equal(soccerStars(lowestDifficulty(reduced, "hard"), 3, 3), 1);
  assert.equal(soccerStars(lowestDifficulty("normal", "hard"), 2, 3), 2);
});

test("only Hard requires four band crossings for the highest rating", () => {
  for (const crossings of [0, 4, 5]) {
    assert.equal(tagStars("easy", crossings), 1);
    assert.equal(tagStars("normal", crossings), 2);
  }
  assert.equal(tagStars("hard", 3), 2);
  assert.equal(tagStars("hard", 4), 3);
  assert.equal(tagStars("hard", 5), 3);
});

test("sumo time thresholds and difficulty caps apply independently", () => {
  assert.equal(sumoStars("easy", 2), 1);
  assert.equal(sumoStars("normal", 2), 2);
  assert.equal(sumoStars("normal", 20.01), 1);
  assert.equal(sumoStars("hard", 0.9), 3);
  assert.equal(sumoStars("hard", 0.91), 2);
  assert.equal(sumoStars("hard", 20), 2);
  assert.equal(sumoStars("hard", 20.01), 1);
});

for (const [id, two, three] of [
  ["battery_rush", 3, 8],
  ["robo_kitchen", 3, 10],
] as const) {
  test(id + " requires a completed task and promotes at both targets", () => {
    assert.equal(countGameStars(id, 0), 0);
    assert.equal(countGameStars(id, 1), 1);
    assert.equal(countGameStars(id, two - 1), 1);
    assert.equal(countGameStars(id, two), 2);
    assert.equal(countGameStars(id, three - 1), 2);
    assert.equal(countGameStars(id, three), 3);
    assert.equal(countGameStars(id, three + 1), 3);
  });
}

test("tennis requires a 2–0 win on Hard for three stars", () => {
  assert.equal(tennisStars("hard", 1), 2);
  assert.equal(tennisStars("hard", 0), 0);
  const levels = ["easy", "normal", "hard"] as const;
  assert.deepEqual(
    levels.map((l) => tennisStars(l, -1)),
    [0, 0, 0],
  );
  assert.deepEqual(
    levels.map((l) => tennisStars(l, 2)),
    [1, 2, 3],
  );
});
