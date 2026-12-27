// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import test from "node:test";
import assert from "node:assert/strict";
import { validateStageFiles } from "../src/core/stage_files";

const game = { id: "test_game", mode: "game", order: 1 } as const;
const lesson = { id: "test_lesson", mode: "lesson", order: 1 } as const;
const files = { "../stages/game/test_game.ts": game, "../stages/lesson/test_lesson.ts": lesson };

test("the same order is valid in different modes and fractional insertions remain valid", () => {
  assert.doesNotThrow(() =>
    validateStageFiles({
      ...files,
      "../stages/game/extra.ts": { ...game, id: "extra", order: 1.5 },
    }),
  );
});

test("a manifest must match the path the browser will import", () => {
  for (const file of [
    "../stages/game/other.ts",
    "../stages/lesson/test_game.ts",
    "../stages/game/nested/test_game.ts",
  ]) {
    assert.throws(() => validateStageFiles({ [file]: game }), /expected .*game\/test_game.ts/);
  }
});

test("duplicate ids and orders report the original stage file", () => {
  assert.throws(
    () =>
      validateStageFiles({
        ...files,
        "../stages/lesson/test_game.ts": { ...game, mode: "lesson", order: 2 },
      }),
    /duplicate Stage.id .*game\/test_game.ts/,
  );
  assert.throws(
    () => validateStageFiles({ ...files, "../stages/game/extra.ts": { ...game, id: "extra" } }),
    /duplicate game order .*game\/test_game.ts/,
  );
});

test("stage order must be positive and finite", () => {
  for (const order of [-1, 0, NaN, Infinity]) {
    assert.throws(
      () => validateStageFiles({ "../stages/game/test_game.ts": { ...game, order } }),
      /positive number/,
    );
  }
});
