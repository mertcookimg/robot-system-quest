// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Per-stage first-visit introduction. Lessons can reopen it from inline support.
// "Seen" state is per stage id, persisted to localStorage.

import { sfx } from "./audio";
import { $, ui } from "./dom";
import { revealCanvasControls } from "../lib/canvas_readout";
import { starGoals, starGoalsMarkup } from "../lib/star_goals";
import { lessonStarTip } from "../lib/lesson_stars";
import { t, tx, onLangChange } from "../i18n";
import { StorageKeys, loadJsonForUpdate, saveJson } from "./storage";
import { getDiagram, getStageMode, getStageCode, getStage } from "./stage_def";
import { startDemo, stopDemo } from "./lesson_demo";
import { cancelStageTimeout, setStageTimeout, type StageTimeout } from "./stage_timers";
import { nextDialogControl, setDialogVisible, restoreDialogFocus } from "./modal_visibility";
import { focusGuidedQuiz } from "../lib/lesson_quiz";
import {
  revealLessonGoals,
  renderLearningSupport,
  renderLessonTerms,
  renderLessonVideoLink,
  setupLearningSupport,
} from "../learning/support";
import type { Stage } from "../types";

function loadSeen(): string[] | undefined {
  return loadJsonForUpdate(
    StorageKeys.lessonSeen,
    [],
    (value): value is string[] =>
      Array.isArray(value) && value.every((stageId) => typeof stageId === "string"),
  );
}

/** Tracks whether the current open() was triggered by the first-visit
 * auto-open (vs. a manual request for the diagram or guide). When non-null,
 * dismissing the modal also resets the stage so the timer starts at 0
 * the moment the player presses START. */
let autoOpenedFor: string | null = null;
let pendingAutoOpen: StageTimeout | null = null;
let onAutoDismiss: (() => void) | null = null;
let focusBeforeOpen: HTMLElement | null = null;

function cancelPendingAutoOpen(): void {
  if (pendingAutoOpen === null) return;
  cancelStageTimeout(pendingAutoOpen);
  pendingAutoOpen = null;
}

function markSeen(stageId: string): void {
  const seen = loadSeen();
  if (!seen || seen.includes(stageId)) return;
  saveJson(StorageKeys.lessonSeen, [...seen, stageId]);
}

function hasContent(stageId: string): boolean {
  const key = `${stageId}.lesson.title`;
  return t(key) !== key;
}

export function isOpen(): boolean {
  return ui.lessonModal.classList.contains("show");
}

/** Native actions that are currently available in this dialog. */
export function lessonControls(): HTMLElement[] {
  return Array.from(ui.lessonModal.querySelectorAll<HTMLElement>("a[href], button")).filter(
    (control) => {
      if (control.matches(":disabled") || control.closest("[hidden], [inert]")) return false;
      for (let element: HTMLElement | null = control; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return false;
        if (element === ui.lessonModal) break;
      }
      return true;
    },
  );
}

/** Keep the task visible after the intro modal is dismissed. */
export function renderBrief(stageId: string): void {
  const game = getStageMode(stageId) === "game";
  const lesson = !game && hasContent(stageId);
  ui.lessonBrief.hidden = !lesson;
  const goals = starGoalsMarkup(stageId, game);
  const helpGoals = document.getElementById("help-star-goals");
  if (helpGoals) helpGoals.innerHTML = goals;
  const briefGoals = document.getElementById("brief-star-goals");
  if (briefGoals) briefGoals.innerHTML = lesson ? goals : "";
  const target = lesson ? starGoals(stageId)?.[2] : undefined;
  $("lesson-star-target").hidden = !target;
  $("lesson-star-text").textContent = target ?? "";
  const tip = $("lesson-star-tip");
  tip.textContent = lessonStarTip(stageId);
  tip.hidden = !tip.textContent;
  renderLearningSupport(stageId);
  if (!lesson) return;

  ui.lessonBriefNumber.textContent = getStageCode(stageId);
  document.getElementById("lesson-brief-subtitle")!.textContent = t(`${stageId}.lesson.title`);
  ui.lessonBriefFirst.textContent = t(`${stageId}.lesson.first`);
  ui.lessonBriefGoal.textContent = t(`${stageId}.lesson.goal`);
}

export function open(stageId: string): void {
  if (!hasContent(stageId)) return;
  cancelPendingAutoOpen();
  const game = getStageMode(stageId) === "game";
  ui.lessonModal.dataset.kind = game ? "game" : "lesson";
  ui.lessonModal.classList.toggle(
    "builder-intro",
    autoOpenedFor === stageId && !!ui.stageOverlay.querySelector(".builder-controls"),
  );
  // GAME stages use a mission-briefing layout:
  //   - Large stage badge (G1/G2/...)
  //   - Stage name (Delivery / Racing / ...) as the main title
  //   - Original lesson title as a smaller subtitle
  // LESSON stages identify the exercise and show its current experiment.
  const badge = document.getElementById("lesson-stage-badge");
  const subtitle = document.getElementById("lesson-subtitle");
  const eyebrow = ui.lessonModal.querySelector<HTMLElement>("#lesson-eyebrow");
  const lessonTitle = t(`${stageId}.lesson.title`);
  if (game) {
    if (badge) badge.textContent = getStageCode(stageId);
    ui.lessonTitle.textContent = (getStage(stageId)?.name ?? stageId).toUpperCase();
    if (subtitle) subtitle.textContent = lessonTitle;
    if (eyebrow) eyebrow.textContent = "MISSION";
  } else {
    if (badge) badge.textContent = "";
    ui.lessonTitle.textContent = lessonTitle;
    if (subtitle) subtitle.textContent = "";
    if (eyebrow) eyebrow.textContent = `${getStageCode(stageId)} · LESSON`;
  }
  ui.lessonLearn.textContent = t(`${stageId}.lesson.learn`);
  ui.lessonGoal.textContent = t(`${stageId}.lesson.goal`);
  const quiz = ui.lessonBrief.querySelector<HTMLElement>("#guided-quiz");
  const shortcut = $("lesson-open-quiz");
  shortcut.hidden = game || !quiz;
  shortcut.textContent = quiz?.classList.contains("lab-quiz")
    ? tx("振り返りクイズ", "Reflection quiz")
    : tx("応用クイズへ", "Open quiz");
  const introGoals = document.getElementById("intro-star-goals");
  if (introGoals) introGoals.innerHTML = starGoalsMarkup(stageId, game);
  ui.lessonFirst.textContent = t(`${stageId}.lesson.first`);
  ui.lessonDiagram.innerHTML = getDiagram(stageId);
  const terms = document.getElementById("lesson-intro-terms")!;
  renderLessonTerms(terms, stageId, true);
  renderLessonVideoLink(
    document.getElementById("lesson-intro-video") as HTMLAnchorElement,
    stageId,
  );
  document.getElementById("lesson-terms-section")!.hidden = game || !terms.childElementCount;
  const opening = !isOpen();
  if (opening) focusBeforeOpen = document.activeElement as HTMLElement | null;
  const card = ui.lessonModal.querySelector<HTMLElement>(".lesson-card");
  if (opening && card) card.scrollTop = 0;
  ui.lessonModal.classList.add("show");
  setDialogVisible(ui.lessonModal, true);
  requestAnimationFrame(() => {
    if (!isOpen()) return;
    // Language changes should keep the learner on the same native action.
    if (opening || !lessonControls().includes(document.activeElement as HTMLElement))
      ui.lessonClose.focus({ preventScroll: true });
    // Start long guides at the heading, including after a previously scrolled visit.
    if (opening && card) card.scrollTop = 0;
  });
  startDemo(stageId);
}

export function close(): void {
  cancelPendingAutoOpen();
  autoOpenedFor = null;
  ui.lessonModal.classList.remove("show");
  setDialogVisible(ui.lessonModal, false);
  stopDemo();
  const restore = focusBeforeOpen;
  focusBeforeOpen = null;
  restoreDialogFocus(restore);
}

/** Close + mark seen + click sound. Use when the user dismisses the modal. */
export function dismiss(stageId: string): void {
  if (!isOpen()) return;
  const wasAuto = autoOpenedFor === stageId;
  autoOpenedFor = null;
  close();
  markSeen(stageId);
  sfx.click();
  // If this was the first-visit auto-open, restart the stage so the
  // 220ms head-start before the modal appeared doesn't show up on the
  // timer / state when the player begins.
  if (wasAuto) {
    onAutoDismiss?.();
    if (ui.stageOverlay.querySelector(".builder-controls")) revealCanvasControls(ui.canvasWrap);
    else revealLessonGoals();
  }
}

/**
 * Auto-open on stage load if (a) the stage has lesson content, (b) it has
 * not been seen yet, and (c) no other modal is in the way. Both GAME and
 * LESSON stages get the first-visit explainer; the modal serves as a
 * "what is this stage about?" intro regardless of category.
 */
export function maybeAutoOpen(
  stageId: string,
  isGame: boolean,
  blockers: { introOpen: boolean; allclearOpen: boolean; helpOpen: boolean },
): void {
  if (!hasContent(stageId)) return;
  if (blockers.introOpen || blockers.allclearOpen || blockers.helpOpen) return;
  if (isOpen()) return;
  if (loadSeen()?.includes(stageId)) {
    if (!isGame) revealLessonGoals();
    return;
  }
  cancelPendingAutoOpen();
  // Slight delay so it does not collide with stage transition animation.
  const tryOpen = () => {
    pendingAutoOpen = null;
    if (isOpen() || loadSeen()?.includes(stageId)) return;
    // The graph or another dialog may have opened during the delay. Keep that UI
    // in charge; Home/menu dismissal can offer the unseen briefing again.
    if (
      document.querySelector(
        "#intro-screen.show, #help-modal.show, #allclear-screen.show, " +
          "#clear-overlay.show, body.stage-menu-open, #lesson-graph:not([hidden])",
      )
    )
      return;
    // Closing the color picker doesn't reload the stage or request a new briefing.
    if (!ui.mochiPanel.hidden) {
      pendingAutoOpen = setStageTimeout(tryOpen, 100);
      return;
    }
    // Only an introduction that actually opens automatically should reset
    // the experiment on dismissal; a manual explanation preserves its state.
    autoOpenedFor = stageId;
    open(stageId);
  };
  pendingAutoOpen = setStageTimeout(tryOpen, 220);
}

export function setupLessonModal(
  getCurrentStageId: () => string,
  resetStage?: () => void,
  getCurrentStage?: () => Stage | undefined,
): void {
  onAutoDismiss = resetStage ?? null;
  setDialogVisible(ui.lessonModal, isOpen());
  setupLearningSupport(
    () => {
      autoOpenedFor = null;
      open(getCurrentStageId());
      sfx.click();
    },
    getCurrentStage,
    resetStage,
  );
  $("lesson-open-quiz").addEventListener("click", () => {
    // The first-visit reset closes all quiz questions. Open them afterwards.
    dismiss(getCurrentStageId());
    focusGuidedQuiz();
  });
  ui.lessonClose.addEventListener("click", () => dismiss(getCurrentStageId()));
  ui.lessonModal.addEventListener("click", (e) => {
    if (e.target === ui.lessonModal) dismiss(getCurrentStageId());
  });
  ui.lessonModal.addEventListener("keydown", (e) => {
    if (!isOpen()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dismiss(getCurrentStageId());
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      nextDialogControl(lessonControls(), e.shiftKey ? -1 : 1)?.focus();
    }
  });
  // Re-render in the new language if it's currently open.
  onLangChange(() => {
    if (!document.body.classList.contains("stage-loading")) renderBrief(getCurrentStageId());
    if (isOpen()) {
      const wasAuto = autoOpenedFor; // preserve flag across re-render
      open(getCurrentStageId());
      autoOpenedFor = wasAuto;
    }
  });
}
