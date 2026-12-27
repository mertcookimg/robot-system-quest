// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Per-stage best-time leaderboard. Top 10 are persisted, top 5 surface in UI.

import { StorageKeys, loadStageRecords, saveJson } from "./storage";

type Rankings = Record<string, number[]>;

const MAX_KEEP = 10;
const DISPLAY_COUNT = 5;

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function load(): Rankings | undefined {
  return loadStageRecords(
    StorageKeys.rankings,
    (times): times is number[] =>
      Array.isArray(times) && times.length <= MAX_KEEP && times.every(isTime),
  );
}

export interface SaveResult {
  /** One-based position of this run, or zero if the run wasn't saved. */
  rank: number;
  isBest: boolean;
  top: number[];
}

/** Return exactly the rows the results screen should display, even if
 * persistence fails. Place a tie after the original run to keep its ghost. */
export function saveTime(stageId: string, time: number): SaveResult {
  const all = load();
  const previous = all?.[stageId] ?? [];
  const unchanged = { rank: 0, isBest: false, top: previous.slice(0, DISPLAY_COUNT) };
  if (!all || !isTime(time)) return unchanged;

  const times = [...previous, time].sort((a, b) => a - b);
  const rank = times.lastIndexOf(time) + 1;
  if (rank > MAX_KEEP) return unchanged;
  all[stageId] = times.slice(0, MAX_KEEP);
  if (!saveJson(StorageKeys.rankings, all)) return unchanged;
  return { rank, isBest: rank === 1, top: times.slice(0, DISPLAY_COUNT) };
}

export function getTopTimes(stageId: string, n = DISPLAY_COUNT): number[] {
  const all = load();
  return (all?.[stageId] ?? []).slice(0, n);
}

export function getBestTime(stageId: string): number | undefined {
  return getTopTimes(stageId, 1)[0];
}
