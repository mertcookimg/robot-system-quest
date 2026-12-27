// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { tx } from "../i18n";
import type { Difficulty } from "./match_controls";

type Stars = 1 | 2 | 3;
type Goals = readonly [string, string, string];

// Timed stages already require reaching their goal. Score at the precision
// shown in the results so the displayed time determines the rating.
const times = {
  delivery: [35, 6],
  follower: [18, 10.5],
  patrol: [45, 10],
  sumo_battle: [20, 0.9],
} as const;
const exploration = {
  lidar_explorer: [
    { seconds: 90, percent: 25 },
    { seconds: 16.5, percent: 84 },
  ],
  treasure_map: [
    { seconds: 95, percent: 50 },
    { seconds: 17, percent: 95 },
  ],
} as const;
const targets = {
  battery_rush: [1, 3, 8],
  robo_kitchen: [1, 3, 10],
  robo_baseball: [1, 3500, 14000],
} as const;
const difficultyStars = { easy: 1, normal: 2, hard: 3 } as const;
const raceTime = 16;
const rescueTime = 21;
export const BAND_CROSSINGS = 4;

function resultSeconds(seconds: number) {
  return Number(seconds.toFixed(2));
}

export function timedGameStars(id: keyof typeof times, seconds: number): Stars {
  const [two, three] = times[id];
  const time = resultSeconds(seconds);
  return time <= three ? 3 : time <= two ? 2 : 1;
}

export function explorationStars(
  id: keyof typeof exploration,
  seconds: number,
  percent: number,
): Stars {
  const [two, three] = exploration[id];
  const time = resultSeconds(seconds);
  const value = Math.round(percent);
  const reaches = (goal: typeof two | typeof three) =>
    time <= goal.seconds && value >= goal.percent;
  return reaches(three) ? 3 : reaches(two) ? 2 : 1;
}

/** No completed task means a retry, even after the timer or last pitch. */
export function countGameStars(id: keyof typeof targets, score: number): 0 | Stars {
  const [one, two, three] = targets[id];
  return score >= three ? 3 : score >= two ? 2 : score >= one ? 1 : 0;
}

export function rescueStars(rescued: number, seconds: number): Stars | 0 {
  if (rescued < 1) return 0;
  if (rescued === 1) return 1;
  return rescued === 3 && resultSeconds(seconds) <= rescueTime ? 3 : 2;
}

export function racingStars(position: number, seconds: number): Stars {
  if (position === 1 && resultSeconds(seconds) <= raceTime) return 3;
  return position <= 2 ? 2 : 1;
}

/** Strength changes are live in soccer. Only count levels used during play. */
export function lowestDifficulty(soFar: Difficulty, current: Difficulty): Difficulty {
  return difficultyStars[current] < difficultyStars[soFar] ? current : soFar;
}

export function soccerStars(level: Difficulty, margin: number, goalsInvolved: number): Stars | 0 {
  if (margin <= 0 || goalsInvolved < 1) return 0;
  if (level === "hard" && margin === 3 && goalsInvolved === 3) return 3;
  return level === "easy" ? 1 : 2;
}

export function tagStars(level: Difficulty, crossings: number): Stars {
  return level === "hard" && crossings < BAND_CROSSINGS ? 2 : difficultyStars[level];
}

export function sumoStars(level: Difficulty, seconds: number): Stars {
  const speed = timedGameStars("sumo_battle", seconds);
  const cap = difficultyStars[level];
  return speed < cap ? speed : cap;
}

export function tennisStars(level: Difficulty, margin: number): Stars | 0 {
  if (margin <= 0) return 0;
  return level === "hard" && margin < 2 ? 2 : difficultyStars[level];
}

const within = (s: number) => tx(`${s}秒以内`, `Within ${s}s`);

function timedGoals(goal: string, [two, three]: readonly [number, number]): Goals {
  return [goal, within(two), within(three)];
}

function explorationGoals(id: keyof typeof exploration, goal: string, metric: string): Goals {
  const [two, three] = exploration[id];
  const target = ({ seconds, percent }: typeof two | typeof three) =>
    tx(`${seconds}秒以内・${metric}${percent}%以上`, `Within ${seconds}s, ${metric} ≥ ${percent}%`);
  return [goal, target(two), target(three)];
}

function countGoals(id: keyof typeof targets, label: (n: number) => string): Goals {
  const [one, two, three] = targets[id];
  return [label(one), label(two), label(three)];
}

/** Cumulative targets for a single-player run. Local matches never save stars. */
export function gameStarGoals(id: string): Goals | undefined {
  switch (id) {
    case "delivery":
      return timedGoals(tx("荷物を届ける", "Deliver the parcel"), times.delivery);
    case "follower":
      return timedGoals(tx("累計8秒追走する", "Follow actively for 8s total"), times.follower);
    case "lidar_explorer":
      return explorationGoals(
        id,
        tx("データ3個を集めて脱出", "Collect 3 data items and exit"),
        tx("電池", "battery"),
      );
    case "patrol":
      return timedGoals(tx("端末3基を操作して脱出", "Hack 3 terminals and escape"), times.patrol);
    case "racing":
      return [
        tx("3周完走", "Finish 3 laps"),
        tx("2位以内", "Top 2"),
        tx(`${raceTime}秒以内に1位で完走`, `Finish 1st within ${raceTime}s`),
      ];
    case "robo_soccer":
      return [
        tx("1得点以上に参加して3点先取", "Take part in a goal and win first to 3"),
        tx("ふつう以上で1得点以上に参加して勝利", "Join a goal and win on Normal or Hard"),
        tx("強めで全3得点に参加して3対0で勝利", "Join all 3 goals and win 3–0 on Hard"),
      ];
    case "treasure_map":
      return explorationGoals(
        id,
        tx("宝箱3個を集めて脱出", "Collect 3 chests and exit"),
        tx("探索率", "map coverage"),
      );
    case "tag_chase":
      return [
        tx("30秒逃げ切る", "Survive 30s"),
        tx("ふつう以上で逃げ切る", "Survive on Normal or Hard"),
        tx(
          `強めで上下の帯の間を${BAND_CROSSINGS}回横断して逃げ切る`,
          `Survive on Hard and cross between bands ${BAND_CROSSINGS} times`,
        ),
      ];
    case "sumo_battle": {
      const [two, three] = times.sumo_battle;
      return [
        tx("押し出し勝ち", "Win by ring-out"),
        tx(`NORMAL以上で${two}秒以内`, `Normal or Hard within ${two}s`),
        tx(`HARDで${three}秒以内`, `Hard within ${three}s`),
      ];
    }
    case "battery_rush":
      return countGoals(id, (n) =>
        tx(`${n}件配達`, `Deliver ${n} ${n === 1 ? "parcel" : "parcels"}`),
      );
    case "robo_kitchen":
      return countGoals(id, (n) => tx(`${n}皿完成`, `Serve ${n} ${n === 1 ? "dish" : "dishes"}`));
    case "swarm_rescue":
      return [
        tx("1体を連れ帰る", "Rescue 1 bot"),
        tx("2体を連れ帰る", "Rescue 2 bots"),
        tx(`${rescueTime}秒以内に全3体を連れ帰る`, `Rescue all 3 bots within ${rescueTime}s`),
      ];
    case "robo_baseball":
      return countGoals(id, (n) =>
        n === 1 ? tx("1安打以上", "At least 1 hit") : tx(`${n}点以上`, `${n}+ points`),
      );
    case "robo_tennis":
      return [
        tx("2ゲーム先取で勝利", "First to 2 games"),
        tx("Lv.2以上で勝利", "Win on Normal or Hard"),
        tx("Lv.3で2対0で勝利", "Win 2–0 on Hard"),
      ];
  }
}
