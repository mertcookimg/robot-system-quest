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

/** A suggestion for the next attempt, separate from the actual scoring rule. */
export function lessonStarTip(id: string): string {
  switch (id) {
    case "param_tuner":
      return tx(
        "max_speedとaccelで速さを調整。曲がりきれないときはturn_gainを上げてみよう。",
        "Tune speed with max_speed and accel. Try increasing turn_gain if you overshoot turns.",
      );
    case "feedforward_controller":
      return tx(
        "時間制限はありません。直進は速度×秒数で1.4m、左旋回は角速度×秒数で約2.094rad（120°）に。",
        "No time limit. Aim for 1.4 m per side (speed × time) and 120° per left turn (angular speed × time ≈ 2.094 rad).",
      );
    case "feedforward_mission":
      return tx(
        "上の通路を直進→右旋回→直進。右に曲がるときのangularは負の値です。",
        "Go straight across the top, turn right, then go straight. Use a negative angular speed for a right turn.",
      );
    case "feedback_controller":
      return tx(
        "時間制限はありません。1.4mの直進と120°の左旋回を3回繰り返してみよう。",
        "No time limit. Try repeating a 1.4 m move and a 120° left turn three times.",
      );
    case "feedback_mission":
      return tx(
        "上の通路を直進→右に90°旋回→直進。velocityとyawrateで速さを調整しよう。",
        "Go straight across the top, turn right 90°, then go straight. Tune velocity and yawrate for speed.",
      );
    case "lidar_avoidance":
      return tx(
        "thresholdで避け始める距離を決め、fwd_speedとturn_speedで速さを調整しよう。",
        "Set the avoidance distance with threshold. Tune fwd_speed and turn_speed for speed.",
      );
    case "mapping_mission":
      return tx(
        "壁の裏側へ回り込んで未観測のマスを減らそう。停止中も時間は進みます。",
        "Drive around walls to uncover unseen cells. The clock keeps running when stopped.",
      );
    case "localization_mission":
      return tx(
        "★の壁や上の通路へ進み、青い粒子が集まったら停止して推定位置を確認しよう。",
        "Move toward the ★ wall or upper corridor. When the blue particles cluster, stop and check the estimate.",
      );
    case "navigation":
      return tx(
        "四隅と中央の空き場所を狙ってみよう。直前の目標だけでなく、全地点との距離が大切です。",
        "Try open spaces near the corners and center. Check the distance to every earlier goal.",
      );
    case "edge_detection":
      return tx(
        "「画像を固定して比べる」→「細かな変化も拾う」を試そう。固定中は対象を捕捉できません。",
        "Try Freeze image to compare, then Pick up fine changes. Captures resume when you return to driving.",
      );
    case "object_detection":
      return tx(
        "「停止中の比較」がOKになったら残りの対象へ。RUNを押すと最初からになります。",
        "Once Filter comparison reads OK, drive to the remaining targets. RUN restarts the task.",
      );
    case "joint_teleop":
      return tx(
        "①の目安は肩109°・肘−46°。← と ↑ を一緒に押し、先に ← を離そう。",
        "For ①, aim for 109° at the shoulder and −46° at the elbow. Hold ← and ↑ together, then release ← first.",
      );
    case "ik_reach":
      return tx(
        "カーソルを目標に置いたら、手先が追いつくまで待とう。",
        "Keep the cursor on the target while the arm tip catches up.",
      );
    case "pick_place":
      return tx(
        "実習開始と同時に計時。荷物と同じ文字のドックで放そう。取り逃しや放す場所の間違いはミスです。",
        "The clock starts with the lesson. Release each parcel at the matching letter. Escaped parcels and wrong drops count as mistakes.",
      );
    default:
      return "";
  }
}

// The three-star target is also shown on its own during play.
function timedGoals(id: TimedLesson, task: string, clock: string, challenge = task): Goals {
  const [two, three] = times[id];
  return [
    task,
    tx(`${clock}${two}秒以内`, `${clock} ≤ ${two} s`),
    tx(`${challenge}。${clock}${three}秒以内`, `${challenge}. ${clock} ≤ ${three} s`),
  ];
}

export function lessonStarGoals(id: string): Goals | undefined {
  switch (id) {
    case "param_tuner":
    case "lidar_avoidance":
      return timedGoals(
        id,
        id === "param_tuner"
          ? tx(
              "経由点を順に通り、コーンに当たらずゴール",
              "Follow the waypoints in order and reach the goal without hitting cones",
            )
          : tx("衝突せずゴールに到達", "Reach the goal without a collision"),
        tx("RUNを押してから", "Time from RUN"),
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
        tx("三角形チャレンジで一周し、", "In Triangle challenge, trace all three sides. ") +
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
          `置くブロックは合計${blockLimits[1]}個以内。壁を避けてRUNから${missionTime}秒以内にゴール`,
          `Use at most ${blockLimits[1]} blocks. Avoid the walls and reach the goal within ${missionTime} s of pressing RUN`,
        ),
      ];
    }
    case "tf_puzzle": {
      const label = (n: number) =>
        tx(`スキャンの一致率${n}%以上`, `Match at least ${n}% of scan points`);
      return [
        label(scanMatch[0]),
        label(scanMatch[1]),
        tx(
          `スライダーで測定点を壁に合わせ、一致率を${scanMatch[2]}%にする`,
          `Adjust the sliders until ${scanMatch[2]}% of scan points match the walls`,
        ),
      ];
    }
    case "mapping_mission":
      return timedGoals(
        id,
        tx(`${MAP_TIME_LIMIT}秒以内に全マスを観測`, `Map every cell in ${MAP_TIME_LIMIT} s`),
        tx(
          "最初の走行・旋回・スキャン範囲変更から",
          "Time from first move, turn or scan range change",
        ),
        tx("全マスを観測して地図を100%にする", "Map every cell for 100% coverage"),
      );
    case "localization_mission": {
      const [two, three] = localizationLimits.map((m) => m.toFixed(2));
      return [
        tx(
          "部屋の違いを観測し、収束を1.5秒保持",
          "Distinguish the rooms and hold convergence for 1.5 s",
        ),
        tx(`保持中の最大誤差${two}m以内`, `Peak error during hold ≤ ${two} m`),
        tx(
          `1マス以上進んで部屋の違いを観測し、推定位置のずれが${three}m以内の状態を1.5秒保つ`,
          `Move at least one tile to tell the rooms apart. Keep the position estimate within ${three} m of the robot for 1.5 s`,
        ),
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
        tx(
          `全${NAV_GOAL_COUNT}地点に到達。毎回、それまでの全目標から${EXPERT_GOAL_SPACING_M}m以上離す`,
          `Reach ${NAV_GOAL_COUNT} goals. Keep each goal at least ${EXPERT_GOAL_SPACING_M} m from every earlier goal`,
        ),
      ];
    }
    case "edge_detection":
    case "object_detection": {
      const edge = id === "edge_detection";
      const [complete, two, three] = timedGoals(
        id,
        tx("全対象を検出してゴールに到達", "Detect every target and reach the goal"),
        tx("走行・旋回は合計", "Driving and turning time"),
        edge
          ? tx(
              "画像を固定し、設定を変えて線の変化を確認。走行に戻り、全対象の輪郭を捉えてゴール",
              "Freeze the image and adjust settings until the edges change. Resume driving, capture all outlines and reach the goal",
            )
          : tx(
              "停止中にthresholdだけを上げ、対象の枠を残して誤検出を消す。全対象を誤検出なしで捉えてゴール",
              "Stop and raise only the threshold to remove false boxes while keeping a target. Capture each target without false boxes and reach the goal",
            ),
      );
      if (edge) return [complete, two, three];
      return [
        complete,
        tx("誤検出のない画像で各対象を捕捉し、", "Capture each target without false positives. ") +
          two,
        three,
      ];
    }
    case "joint_teleop":
    case "ik_reach":
      return timedGoals(
        id,
        tx("手先で全目標を順に保持", "Hold the tip at each target in order"),
        id === "joint_teleop"
          ? tx("関節を動かしてから", "Time from first joint movement")
          : tx("カーソル移動か肘の切り替えから", "Time from first cursor move or elbow flip"),
        tx(
          "手先を①〜⑥の順に合わせて各0.3秒保つ",
          "Hold the arm tip on targets 1–6 in order for 0.3 s each",
        ),
      );
    case "pick_place":
      return [
        tx("荷物を6個仕分ける", "Sort all six parcels"),
        tx(`ミス${maxSortingMistakes}回以内`, `At most ${maxSortingMistakes} mistakes`),
        tx(
          `開始から${perfectSortTime}秒以内に荷物6個をミスなく仕分ける`,
          `Sort all six parcels without a mistake within ${perfectSortTime} s of the start`,
        ),
      ];
  }
}
