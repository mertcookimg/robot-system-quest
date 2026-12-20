// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// The playable explanations and Guide share the same recordings and chapters.
import type { Lang } from "../i18n";

export const LESSON_VIDEO_IDS: Record<Lang, string> = { ja: "bnmi8m8xSAs", en: "eAEYLMIAbHA" };

// Chapter times in seconds from each edition's YouTube description.
export const LESSON_CHAPTER_STARTS: Readonly<Record<string, Record<Lang, number>>> = {
  pubsub_builder: { ja: 0, en: 0 },
  service_builder: { ja: 61, en: 64 },
  action_builder: { ja: 147, en: 152 },
  param_tuner: { ja: 207, en: 213 },
  feedforward_controller: { ja: 261, en: 266 },
  feedforward_mission: { ja: 327, en: 332 },
  feedback_controller: { ja: 387, en: 395 },
  feedback_mission: { ja: 465, en: 474 },
  lidar_avoidance: { ja: 528, en: 540 },
  tf_puzzle: { ja: 594, en: 607 },
  mapping_mission: { ja: 659, en: 668 },
  localization_mission: { ja: 731, en: 742 },
  navigation: { ja: 796, en: 800 },
  behavior_tree: { ja: 861, en: 866 },
  image_processing: { ja: 941, en: 946 },
  edge_detection: { ja: 1019, en: 1022 },
  object_detection: { ja: 1110, en: 1107 },
  joint_teleop: { ja: 1191, en: 1189 },
  ik_reach: { ja: 1252, en: 1249 },
  pick_place: { ja: 1317, en: 1317 },
  imitation_learning: { ja: 1377, en: 1378 },
  reinforcement_learning: { ja: 1532, en: 1533 },
  vla_lab: { ja: 1608, en: 1610 },
  world_model: { ja: 1678, en: 1679 },
};

export function getLessonChapterStart(id: string, lang: Lang): number | undefined {
  return LESSON_CHAPTER_STARTS[id]?.[lang];
}

export function getLessonVideo(id: string, lang: Lang): { href: string; time: string } | undefined {
  const start = getLessonChapterStart(id, lang);
  if (start === undefined) return;
  return {
    href: `https://www.youtube.com/watch?v=${LESSON_VIDEO_IDS[lang]}&t=${start}s`,
    time: `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`,
  };
}
