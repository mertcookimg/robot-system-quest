// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { ClearOptions, Stage } from "../types";
import { saveCurrentAsBest } from "./ghost";
import { isStarCount, recordProgress } from "./progress";
import { saveTime } from "./rankings";

/** Called once a deferred result can actually be shown. Only a single-player
 * attempt contributes to progress, the leaderboard or the best replay. */
export function recordCompletion(
  id: string,
  stages: readonly Stage[],
  stars: number,
  { record = true, timeSeconds = 0 }: ClearOptions,
) {
  if (!record || !isStarCount(stars) || stars === 0) {
    return { rank: 0, isBest: false, top: [], isNewStarBest: false, completedAllNow: false };
  }
  // Never parse localized result text to infer a ranking time.
  const ranking = saveTime(id, timeSeconds);
  if (ranking.isBest) saveCurrentAsBest(id);
  const progress = recordProgress(
    id,
    stars,
    stages.map((stage) => stage.id),
  );
  return { ...ranking, ...progress };
}
