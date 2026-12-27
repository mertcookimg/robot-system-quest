// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";

type Rating = 1 | 2 | 3;
type Goals = readonly [string, string, string];

// The stage checks task completion before grading. Thresholds are inclusive,
// ordered from two stars to three. Use the precision shown on the result card.
const times = {
  param_tuner: [32, 5],
  lidar_avoidance: [75, 7.5],
  mapping_mission: [90, 21],
  edge_detection: [45, 18],
  object_detection: [35, 9.5],
  joint_teleop: [36, 6],
  ik_reach: [32, 6],
} as const;
type TimedLesson = keyof typeof times;
const blockLimits = [5, 3] as const;
const missionTime = 4.8;
const maxSortingMistakes = 2;
const perfectSortTime = 13;
const localizationLimits = [0.12, 0.06] as const;
const scanMatch = [95, 97, 100] as const;
const twoStarLocations = 3;
export const GOAL_SPACING_M = 1;
export const EXPERT_GOAL_SPACING_M = 3;
export const NAV_GOAL_COUNT = 5;
export const MAP_TIME_LIMIT = 120;
export const MIN_SCAN_MATCH = scanMatch[0] / 100;

function atMost(value: number, [two, three]: readonly [number, number]): Rating {
  return value <= three ? 3 : value <= two ? 2 : 1;
}

export function timedLessonStars(id: TimedLesson, seconds: number): Rating {
  return atMost(Number(seconds.toFixed(2)), times[id]);
}

export function cameraStars(
  id: "edge_detection" | "object_detection",
  seconds: number,
  compared: boolean,
  allClean = true,
): Rating {
  if (!allClean) return 1;
  const timed = timedLessonStars(id, seconds);
  return timed === 3 && !compared ? 2 : timed;
}

export function missionStars(executedBlocks: number, seconds: number): Rating {
  if (executedBlocks > blockLimits[0]) return 1;
  return executedBlocks <= blockLimits[1] && Number(seconds.toFixed(2)) <= missionTime ? 3 : 2;
}

export function sortingStars(mistakes: number, seconds: number): Rating {
  if (mistakes > maxSortingMistakes) return 1;
  return mistakes === 0 && Number(seconds.toFixed(2)) <= perfectSortTime ? 3 : 2;
}

export function localizationStars(errorMetres: number): Rating {
  return atMost(Number(errorMetres.toFixed(2)), localizationLimits);
}

export function calibrationStars(match: number): Rating | 0 {
  return match >= scanMatch[2] / 100
    ? 3
    : match >= scanMatch[1] / 100
      ? 2
      : match >= MIN_SCAN_MATCH
        ? 1
        : 0;
}

export function navigationStars(spacedGoals: number, expertGoals: number): Rating {
  if (spacedGoals < twoStarLocations) return 1;
  return expertGoals >= NAV_GOAL_COUNT ? 3 : 2;
}

// World coordinates in the triangle exercises use 100 px per metre.
export const triangleLimits = [
  { vertex: 20, path: 14 },
  { vertex: 12, path: 8 },
  { vertex: 2.5, path: 1 },
] as const;

export function triangleStars(cornerPx: number, pathPx: number, closurePx: number): Rating | 0 {
  const worst = Math.max(cornerPx, closurePx);
  const fits = (level: number) =>
    worst <= triangleLimits[level].vertex && pathPx <= triangleLimits[level].path;
  return fits(2) ? 3 : fits(1) ? 2 : fits(0) ? 1 : 0;
}

function timedGoals(id: TimedLesson, task: string, clock: string): Goals {
  const label = (s: number) => tx(`${clock}${s}秒以内`, `${clock} ≤ ${s} s`);
  const [two, three] = times[id];
  return [task, label(two), label(three)];
}

export function lessonStarGoals(id: string): Goals | undefined {
  switch (id) {
    case "param_tuner":
    case "lidar_avoidance":
      return timedGoals(
        id,
        tx("衝突せずゴールに到達", "Reach the goal without a collision"),
        tx("実行開始から", "Run time"),
      );
    case "feedforward_controller":
    case "feedback_controller": {
      const label = ({ vertex, path }: (typeof triangleLimits)[number]) =>
        tx(
          `頂点と終点のずれ${vertex}cm以内、辺からの平均ずれ${path}cm以内`,
          `Corners and finish within ${vertex} cm, mean edge error ≤ ${path} cm`,
        );
      return [
        tx("3辺を一周し、", "Trace all three sides. ") + label(triangleLimits[0]),
        label(triangleLimits[1]),
        label(triangleLimits[2]),
      ];
    }
    case "feedforward_mission":
    case "feedback_mission": {
      const label = (n: number) => tx(`${n}ブロック以内で到達`, `Use at most ${n} blocks`);
      return [
        tx("壁を避けてゴールに到達", "Avoid the walls and reach the goal"),
        label(blockLimits[0]),
        tx(
          `${blockLimits[1]}ブロック以内で実行${missionTime}秒以内`,
          `At most ${blockLimits[1]} blocks and a run time of ${missionTime} s or less`,
        ),
      ];
    }
    case "tf_puzzle": {
      const label = (n: number) =>
        tx(`スキャンの一致率${n}%以上`, `Match at least ${n}% of scan points`);
      return [
        label(scanMatch[0]),
        label(scanMatch[1]),
        tx(`スキャンの一致率${scanMatch[2]}%`, `Match ${scanMatch[2]}% of scan points`),
      ];
    }
    case "mapping_mission":
      return timedGoals(
        id,
        tx(`${MAP_TIME_LIMIT}秒以内に全マスを観測`, `Map every cell in ${MAP_TIME_LIMIT} s`),
        tx("走行・旋回・範囲変更の開始から", "From first drive, turn or range change"),
      );
    case "localization_mission": {
      const label = (m: number) =>
        tx(`保持中の最大誤差${m.toFixed(2)}m以内`, `Peak error during hold ≤ ${m.toFixed(2)} m`);
      return [
        tx(
          "部屋の違いを観測し、収束を1.5秒保持",
          "Distinguish the rooms and hold convergence for 1.5 s",
        ),
        label(localizationLimits[0]),
        label(localizationLimits[1]),
      ];
    }
    case "navigation": {
      const label = (n: number, spacing: number) =>
        tx(
          `互いに${spacing}m以上離れた${n}地点に到達`,
          `Reach ${n} locations at least ${spacing} m apart`,
        );
      return [
        tx(`目標に${NAV_GOAL_COUNT}回到達`, `Reach ${NAV_GOAL_COUNT} goals`),
        label(twoStarLocations, GOAL_SPACING_M),
        label(NAV_GOAL_COUNT, EXPERT_GOAL_SPACING_M),
      ];
    }
    case "edge_detection":
    case "object_detection": {
      const [complete, two, three] = timedGoals(
        id,
        tx("全対象を検出してゴールに到達", "Detect every target and reach the goal"),
        tx("走行・旋回の合計", "Driving and turning time"),
      );
      if (id === "edge_detection") {
        return [
          complete,
          two,
          tx("固定画像で設定を比較し、", "Compare settings on one frozen frame. ") + three,
        ];
      }
      return [
        complete,
        tx("誤検出のない画像で各対象を捕捉し、", "Capture each target without false positives. ") +
          two,
        tx(
          "全対象を誤検出なしで捕捉。停止中に閾値だけで誤検出を除き、",
          "All five clean. While stopped, filter out a false box and retain a target. ",
        ) + three,
      ];
    }
    case "joint_teleop":
    case "ik_reach":
      return timedGoals(
        id,
        tx("手先で全目標を順に保持", "Hold the tip at each target in order"),
        tx("最初の操作から", "Time from first input"),
      );
    case "pick_place":
      return [
        tx("荷物を6個仕分ける", "Sort all six parcels"),
        tx(`ミス${maxSortingMistakes}回以内`, `At most ${maxSortingMistakes} mistakes`),
        tx(`ミスなしで${perfectSortTime}秒以内`, `No mistakes in ${perfectSortTime} s or less`),
      ];
  }
}
