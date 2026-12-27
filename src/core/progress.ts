// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Per-stage star rating (0..3). Stored as "highest ever achieved", never decreases.

import { StorageKeys, isRecord, loadStageRecords, saveJson } from "./storage";

export type Progress = Record<string, { stars: number }>;

export function isStarCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3;
}

function readProgress(): Progress | undefined {
  return loadStageRecords(
    StorageKeys.progress,
    (entry): entry is Progress[string] => isRecord(entry) && isStarCount(entry.stars),
  );
}

export function loadProgress(): Progress {
  return readProgress() ?? {};
}

/** Use one snapshot for both the personal best and the first all-clear transition.
 * Only successful writes can trigger a new best or an all-clear. */
export function recordProgress(stageId: string, stars: number, stageIds: readonly string[]) {
  const progress = readProgress();
  const previous = progress?.[stageId]?.stars ?? 0;
  if (!progress || !isStarCount(stars) || stars <= previous) {
    return { isNewStarBest: false, completedAllNow: false };
  }
  progress[stageId] = { stars };
  const saved = saveJson(StorageKeys.progress, progress);
  const completedAllNow =
    saved &&
    previous === 0 &&
    stageIds.includes(stageId) &&
    stageIds.every((id) => (progress[id]?.stars ?? 0) > 0);
  return { isNewStarBest: saved, completedAllNow };
}

/** Pick both the destination and the Home menu policy from one snapshot.
 * Keep an unfinished activity in this mode, otherwise try the first gap.
 * On a complete run, keep the current activity or return to the first. */
export function chooseModeStart(ids: readonly string[], currentId: string, progress: Progress) {
  if (!ids.length) return undefined;
  const cleared = (id: string) => (progress[id]?.stars ?? 0) > 0;
  const inMode = ids.includes(currentId);
  const stageId =
    inMode && !cleared(currentId)
      ? currentId
      : (ids.find((id) => !cleared(id)) ?? (inMode ? currentId : ids[0]));
  return { stageId, showMenu: ids.some(cleared) };
}

/** Returns true when a new personal best was saved. */
export function saveProgress(stageId: string, stars: number): boolean {
  return recordProgress(stageId, stars, []).isNewStarBest;
}

export function totalStars(stageIds: readonly string[], progress = loadProgress()): number {
  return stageIds.reduce((acc, id) => acc + (progress[id]?.stars ?? 0), 0);
}
