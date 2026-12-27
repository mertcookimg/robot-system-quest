// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { stageDisplayLesson, stageDisplayName } from "../core/stage_labels";
import { getLang } from "../i18n";
import { escapeHtml } from "./dom";
import { gameVideoFor } from "./game_videos";
import { lessonVideoFor } from "./lesson_videos";
import { guideText as gt } from "./localization";
import { playHref, type GuideStage } from "./stages";

type Placement = "card" | "dialog";

export function stageConcept(stage: GuideStage): string {
  return getLang() === "ja"
    ? stageDisplayLesson(stage)
    : (stage.ros2?.title ?? stage.lesson ?? "Robot System");
}

export function playLink(stage: GuideStage, placement: Placement): string {
  const { id, mode } = stage;
  const card = placement === "card";
  const label = card
    ? mode === "game"
      ? gt("Gameを開く", "Open Game")
      : gt("Lessonを開く", "Open Lesson")
    : mode === "game"
      ? gt("このGameで遊ぶ", "Play this Game")
      : gt("このLessonを始める", "Start this Lesson");
  const aria = card ? `aria-label="${escapeHtml(`${label}: ${stageDisplayName(stage)}`)}"` : "";
  return `<a class="${card ? "stage-open-button" : "dialog-play"}"
    href="${escapeHtml(playHref(id))}" data-lang-link
    data-guide-play-stage="${escapeHtml(id)}" data-stage-mode="${mode}" ${aria}>
    ${escapeHtml(label)} <span${card ? "" : ' aria-hidden="true"'}>↗</span>
  </a>`;
}

export function videoLink(stage: GuideStage, placement: Placement): string {
  const { id, mode } = stage;
  const video = mode === "lesson" ? lessonVideoFor(id) : gameVideoFor(id);
  if (!video) return "";
  const card = placement === "card";
  const label = gt(
    "動画で見る",
    card ? (mode === "game" ? "Watch game" : "Watch lesson") : "Watch video",
  );
  const name = stageDisplayName(stage);
  const aria = card
    ? ""
    : `aria-label="${escapeHtml(
        gt(
          `動画で見る：${name} — YouTube ${video.time}から（別タブ）`,
          `Watch video: ${name} — YouTube from ${video.time} (new tab)`,
        ),
      )}"`;
  return `<a class="${card ? "stage" : "dialog"}-video-link"
    href="${escapeHtml(video.href)}" target="_blank" rel="noopener noreferrer" ${aria}>
    <span aria-hidden="true">▶</span> <span class="video-link-label">${escapeHtml(label)}</span>
    <span class="video-link-meta"><time>${escapeHtml(video.time)}</time><span aria-hidden="true">↗</span></span>
  </a>`;
}
