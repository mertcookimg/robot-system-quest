// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { getLang, t, tx } from "../i18n";
import { ui, $ } from "../core/dom";
import { releaseStageInputs } from "../core/input_reset";
import { resumeStageControls } from "../core/terminal_ui";
import { getLessonLearning } from "./lessons";
import { getGlossaryTerm } from "./glossary";
import { getLessonVideo, getLessonVideoNote } from "./lesson_videos";
import { closeLessonGraph, setupLessonGraph } from "./lesson_graph";
import type { Stage } from "../types";

let stageId = "";
let currentStage: (() => Stage | undefined) | undefined;
const support = () => $("lesson-support");

/** Share full term names and optional definitions with the introduction and Guide. */
export function renderLessonTerms(target: HTMLElement, id: string, namesOnly = false): void {
  const learning = getLessonLearning(id, getLang());
  const terms = (namesOnly ? (learning?.introTerms ?? learning?.terms) : learning?.terms) ?? [];
  target.replaceChildren();
  for (const key of terms) {
    const term = getGlossaryTerm(key, getLang());
    if (!term) continue;
    if (namesOnly) {
      const name = document.createElement("span");
      name.textContent = term.short === term.full ? term.full : `${term.short}（${term.full}）`;
      target.append(name);
      continue;
    }
    const dt = document.createElement("dt");
    dt.textContent = term.short === term.full ? term.full : `${term.short} — ${term.full}`;
    const dd = document.createElement("dd");
    dd.textContent = term.meaning;
    target.append(dt, dd);
  }
}

export function currentLearningHint(): string {
  const learning = getLessonLearning(stageId, getLang());
  if (!learning) return "";
  const stage = currentStage?.();
  return stage?.id === stageId && stage.learningHint
    ? stage.learningHint()[getLang()]
    : t(`${stageId}.lesson.first`);
}

export function refreshLearningHint(): void {
  if (!stageId || support().hidden || ui.lessonBrief.hidden) return;
  const text = currentLearningHint();
  const hint = $("lesson-current-hint");
  if (hint.textContent !== text) hint.textContent = text;
}

export function renderLessonVideoLink(target: HTMLAnchorElement, id: string): void {
  const video = getLessonVideo(id, getLang());
  target.hidden = !video;
  if (!video) {
    target.removeAttribute("href");
    return;
  }
  target.href = video.href;
  const note = getLessonVideoNote(id, getLang());
  target.textContent = `${note ?? tx("動画で見る", "Watch video")} · ${video.time} ↗`;
  target.setAttribute(
    "aria-label",
    note
      ? tx(
          `${note}をYouTubeで${video.time}から見る（別タブ）`,
          `${note} on YouTube from ${video.time} (new tab)`,
        )
      : tx(
          `このLessonのYouTube解説を${video.time}から見る（別タブ）`,
          `Watch this lesson on YouTube from ${video.time} (new tab)`,
        ),
  );
}

function renderAnswerButton(): void {
  const open = !$("lesson-answer").hidden;
  const button = $("lesson-answer-toggle");
  button.setAttribute("aria-expanded", String(open));
  button.textContent = open
    ? tx("説明を閉じる", "Hide explanation")
    : tx("説明を見る", "Show explanation");
}

export function renderLearningSupport(id: string): void {
  const returnFocus = stageId !== id && ui.lessonBrief.contains(document.activeElement);
  if (stageId !== id) {
    closeLearningSupport();
    ui.lessonBrief
      .querySelectorAll<HTMLDetailsElement>("details")
      .forEach((el) => (el.open = false));
    $("lesson-answer").hidden = true;
    $("lesson-answer-toggle").setAttribute("aria-expanded", "false");
    $("lesson-current-hint").textContent = "";
  }
  stageId = id;
  const learning = getLessonLearning(id, getLang());
  const detailsKey = `${id}.lesson.details`;
  const detailsText = t(detailsKey);
  const deepening = $<HTMLDetailsElement>("lesson-deepening");
  deepening.hidden = !learning || !detailsText || detailsText === detailsKey;
  if (deepening.hidden) deepening.open = false;
  $("lesson-deepening-text").textContent = deepening.hidden ? "" : detailsText;
  if (returnFocus) {
    const target = learning && !ui.lessonBrief.hidden ? ui.lessonBriefGuide : ui.canvas;
    if (target === ui.canvas) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
  if (!learning) return;
  ui.lessonBriefTitle.textContent = learning.purpose;
  $("lesson-observe").textContent = tx("見るところ：", "Watch: ") + learning.observe;
  $("lesson-question").textContent = learning.question;
  $("lesson-answer").textContent = learning.answer;
  renderAnswerButton();
  renderLessonVideoLink($<HTMLAnchorElement>("lesson-video-link"), id);
  renderLessonTerms($("lesson-support-terms"), id);
  refreshLearningHint();
}

export function closeLearningSupport(): void {
  closeLessonGraph();
  support().hidden = true;
  ui.lessonBriefGuide.setAttribute("aria-expanded", "false");
}

export function learningSupportControls(): HTMLElement[] {
  return Array.from(
    ui.lessonBrief.querySelectorAll<HTMLElement>("button, a[href], summary"),
  ).filter((el) => {
    if (el.closest("[hidden]")) return false;
    for (
      let ancestor = el.parentElement;
      ancestor && ancestor !== ui.lessonBrief;
      ancestor = ancestor.parentElement
    ) {
      if (
        ancestor.tagName === "DETAILS" &&
        !ancestor.hasAttribute("open") &&
        ancestor.querySelector("summary") !== el
      )
        return false;
    }
    return true;
  });
}

/** Exposed through R3/Help for learners who use only a gamepad. */
export function focusLearningSupport(): void {
  if (ui.lessonBrief.hidden) return;
  support().hidden = false;
  ui.lessonBriefGuide.setAttribute("aria-expanded", "true");
  releaseStageInputs();
  refreshLearningHint();
  ui.lessonBriefGuide.focus();
  ui.lessonBrief.scrollIntoView({ block: "start", behavior: "instant" });
}

export function setupLearningSupport(
  openDiagram: () => void,
  getCurrentStage?: () => Stage | undefined,
): void {
  currentStage = getCurrentStage;
  setupLessonGraph(() => {
    const stage = currentStage?.();
    return stage?.id === stageId ? stage : undefined;
  });
  ui.lessonBriefGuide.addEventListener("click", () => {
    const expanded = support().hidden;
    support().hidden = !expanded;
    ui.lessonBriefGuide.setAttribute("aria-expanded", String(expanded));
    releaseStageInputs();
    refreshLearningHint();
  });
  $("lesson-diagram-open").addEventListener("click", openDiagram);
  $("lesson-answer-toggle").addEventListener("click", () => {
    const answer = $("lesson-answer");
    answer.hidden = !answer.hidden;
    renderAnswerButton();
  });
  ui.lessonBrief.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeLearningSupport();
    releaseStageInputs();
    resumeStageControls();
  });
}
