// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// The playable explanations and Guide share the same recordings and chapters.
import type { Lang } from "../i18n";

export const LESSON_VIDEO_IDS: Record<Lang, string> = { ja: "YJ34tb8ADns", en: "k5dfFVgThU8" };
export const LESSON_CHAPTER_STARTS: Readonly<Record<string, number>> = {
  pubsub_builder: 0,
  service_builder: 67,
  action_builder: 139,
  param_tuner: 206,
  feedforward_controller: 285,
  feedforward_mission: 356,
  feedback_controller: 426,
  feedback_mission: 491,
  lidar_avoidance: 552,
  tf_puzzle: 612,
  mapping_mission: 673,
  localization_mission: 735,
  navigation: 795,
  image_processing: 858,
  edge_detection: 921,
  object_detection: 991,
  behavior_tree: 1064,
  joint_teleop: 1134,
  ik_reach: 1199,
  pick_place: 1262,
  imitation_learning: 1333,
  reinforcement_learning: 1433,
  vla_lab: 1495,
  world_model: 1555,
};

export function getLessonVideo(id: string, lang: Lang): { href: string; time: string } | undefined {
  const start = LESSON_CHAPTER_STARTS[id];
  if (start === undefined) return;
  return {
    href: `https://www.youtube.com/watch?v=${LESSON_VIDEO_IDS[lang]}&t=${start}s`,
    time: `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`,
  };
}

/** Flag chapters that still show an earlier exercise. */
export function getLessonVideoNote(id: string, lang: Lang): string | undefined {
  if (id === "service_builder")
    return lang === "ja" ? "旧版の動画（ランプ操作）" : "Earlier video (lamp control)";
  if (id !== "behavior_tree") return;
  return lang === "ja" ? "旧版の動画（ルール編集）" : "Earlier video (rule editor)";
}
