// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Stage clear overlay: results, Restart/Next, and optional community sharing.
// Keyboard and gamepad traversal follow the same visible controls.

import { sfx } from "./audio";
import { ui, shake } from "./dom";
import { spawnConfetti } from "./ambient";
import { recordCompletion } from "./completion";
import { toast } from "./toast";
import { getLang, onLangChange, t, tx } from "../i18n";
import { getLessonLearning } from "../learning/lessons";
import * as allclear from "./allclear";
import type { ClearOptions, Stage } from "../types";
import { cancelStageTimeout, setStageTimeout, type StageTimeout } from "./stage_timers";
import { trackStageComplete } from "./analytics";
import { getStageCode, getStageMode, nextStageId, type Mode } from "./stage_def";
import { restoreDialogFocus, setDialogVisible } from "./modal_visibility";
import { createResultControls } from "./result_controls";
import { starGoals, starGoalsMarkup } from "../lib/star_goals";

type Focus = "restart" | "next";
export type ClearOverlayCloseReason = "dismiss" | "restart" | "next" | "allclear";
let allclearTimeout: StageTimeout | null = null;
let pendingShowTimeout: StageTimeout | null = null;
let focusBeforeOpen: HTMLElement | null = null;
let completionSlot: Comment | null = null;
/** True when the open result just completed every stage for the first time. */
let nextShowsAllClear = false;
let nextLesson: { currentId: string; nextId: string } | null = null;
let communityMode: Mode | null = null;
let nextStar: { id: string; earned: number } | null = null;

function renderNextStar(): void {
  document.getElementById("clear-next-star")?.remove();
  ui.restartBtn.removeAttribute("aria-describedby");
  ui.restartBtn.textContent =
    nextStar && getStageMode(nextStar.id) === "lesson"
      ? tx("★3に再挑戦", "Try for 3 stars")
      : "Retry";
  if (!nextStar) return;
  const { id, earned } = nextStar;
  const note = document.createElement("div");
  note.id = "clear-next-star";
  if (getStageMode(id) === "lesson") {
    // A one-star clear should also explain how to earn the third star.
    note.innerHTML = starGoalsMarkup(id, false, earned);
    if (!note.childElementCount) return;
    ui.restartBtn.setAttribute("aria-describedby", note.id);
  } else {
    const target = starGoals(id)?.[earned];
    if (!target) return;
    note.textContent = tx(
      `★${earned + 1}を目指すには　${target}`,
      `For ${earned + 1} stars · ${target}`,
    );
  }
  const rankings = ui.clearStats.querySelector(".rankings");
  ui.clearStats.insertBefore(note, rankings ?? ui.clearStats.querySelector("#clear-next-lesson"));
}

const results = createResultControls({
  dialog: ui.clearOverlay,
  scrollArea: ui.clearStats,
  actions: [ui.restartBtn, ui.nextBtn],
  defaultAction: ui.nextBtn,
  communityId: "clear-community",
});
export const { stepFocus } = results;

function cancelAllClearTransition(): void {
  if (allclearTimeout === null) return;
  cancelStageTimeout(allclearTimeout);
  allclearTimeout = null;
}

function newRecordLabel(): string {
  return `★ ${t("ui.toast.newrecord")} ★`;
}

function renderNextLesson(): void {
  document.getElementById("clear-next-lesson")?.remove();
  ui.nextBtn.removeAttribute("aria-describedby");
  if (!nextLesson) return;
  const learning = getLessonLearning(nextLesson.currentId, getLang());
  const target = getLessonLearning(nextLesson.nextId, getLang());
  if (!target || learning?.next?.id !== nextLesson.nextId) return;
  const note = document.createElement("div");
  note.id = "clear-next-lesson";
  note.className = "clear-next-lesson";
  const title = document.createElement("strong");
  title.textContent = `${tx("次に学ぶ", "Learn next")}: ${getStageCode(nextLesson.nextId)} ${target.purpose}`;
  const reason = document.createElement("p");
  reason.textContent = learning.next.reason;
  note.append(title, reason);
  ui.clearStats.append(note);
  ui.nextBtn.setAttribute("aria-describedby", note.id);
}

export function isOpen(): boolean {
  return ui.clearOverlay.classList.contains("show");
}

export function setFocus(target: Focus): void {
  if (results.focus(target === "restart" ? ui.restartBtn : ui.nextBtn)) sfx.click();
}

export function confirmFocus(): void {
  sfx.click();
  results.confirmFocus();
}

export function close(reason: ClearOverlayCloseReason = "dismiss"): void {
  if (pendingShowTimeout !== null) {
    cancelStageTimeout(pendingShowTimeout);
    pendingShowTimeout = null;
  }
  const wasOpen = isOpen();
  const restoreFocus = focusBeforeOpen;
  focusBeforeOpen = null;
  cancelAllClearTransition();
  ui.clearOverlay.classList.remove("show");
  setDialogVisible(ui.clearOverlay, false);
  completionSlot?.replaceWith(ui.clearOverlay);
  completionSlot = null;
  results.clear();
  if (!wasOpen) return;
  // A stage may re-enable its completed results before focus returns to it.
  ui.clearOverlay.dispatchEvent(
    new window.CustomEvent("clear-overlay-close", { detail: { reason } }),
  );
  if (reason === "dismiss") restoreDialogFocus(restoreFocus);
}

interface ShowDeps {
  current: Stage;
  stages: readonly Stage[];
  onRenderSelector: () => void;
}

export function show(
  stars: number,
  statsHtml: string,
  deps: ShowDeps,
  options: ClearOptions = {},
): void {
  if (pendingShowTimeout !== null) {
    cancelStageTimeout(pendingShowTimeout);
    pendingShowTimeout = null;
  }
  // A delayed result must not take input away from a higher, still-visible
  // dialog. Keep its completed score until that UI closes, without saving it
  // repeatedly. Stage changes, resets and close() cancel this pending result.
  if (
    !ui.mochiPanel.hidden ||
    document.querySelector(
      "#intro-screen.show, #lesson-modal.show, #help-modal.show, " +
        "#allclear-screen.show, body.stage-menu-open",
    )
  ) {
    const resultOptions = { ...options };
    pendingShowTimeout = setStageTimeout(() => {
      pendingShowTimeout = null;
      show(stars, statsHtml, deps, resultOptions);
    }, 100);
    return;
  }
  cancelAllClearTransition();
  if (!isOpen()) {
    const active = document.activeElement;
    focusBeforeOpen = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  trackStageComplete(deps.current.id, stars);

  const { rank, isBest, top, isNewStarBest, completedAllNow } = recordCompletion(
    deps.current.id,
    deps.stages,
    stars,
    options,
  );
  const time = options.timeSeconds ?? 0;

  // Local match results must never look like a saved solo achievement.
  ui.stars.replaceChildren();
  if (options.record === false) {
    ui.stars.innerHTML =
      '<span class="match-note i18n-ja">2P対戦の結果は星や記録に反映されません</span>' +
      '<span class="match-note i18n-en">2P matches do not count toward stars or records</span>';
  } else {
    for (let i = 0; i < 3; i++) {
      const span = document.createElement("span");
      span.className = i < stars ? "star on" : "star";
      span.textContent = "★";
      span.style.animationDelay = `${i * 0.18}s`;
      ui.stars.appendChild(span);
    }
  }

  let html = statsHtml;
  if (isBest) {
    html = `<div class="new-record">${newRecordLabel()}</div>` + html;
  }
  if (top.length > 0) {
    html += `<div class="rankings">
      <h4>BEST TIMES</h4>
      ${top
        .map(
          (tt, i) => `
        <div class="row ${rank === i + 1 ? "current" : ""}">
          <span class="rk">#${i + 1}</span>
          <span>${tt.toFixed(2)} s</span>
        </div>`,
        )
        .join("")}
    </div>`;
  }
  ui.clearStats.innerHTML = html;
  nextStar =
    options.record !== false && stars > 0 && stars < 3
      ? { id: deps.current.id, earned: stars }
      : null;
  renderNextStar();
  ui.clearStats.scrollTop = 0;
  // Results can be taller than the game canvas, especially with rankings or
  // mobile layouts. Escape its clipping/transform without disturbing a lab's
  // existing body-level completion lifecycle.
  if (ui.clearOverlay.parentElement !== document.body) {
    completionSlot = document.createComment("clear-overlay-slot");
    ui.clearOverlay.before(completionSlot);
    document.body.append(ui.clearOverlay);
  }
  setDialogVisible(ui.clearOverlay, true);
  ui.clearOverlay.classList.add("show");

  nextShowsAllClear = completedAllNow;
  const mode = getStageMode(deps.current.id);
  communityMode = mode ?? "game";
  results.renderCommunity(communityMode);
  const nextId = nextStageId(deps.stages, deps.current.id);
  const isModeEnd = mode !== undefined && !nextId;
  nextLesson =
    mode === "lesson" && !completedAllNow && nextId ? { currentId: deps.current.id, nextId } : null;
  renderNextLesson();
  const [nextJa, nextEn] = completedAllNow
    ? ["全クリアを見る", "View all clear"]
    : isModeEnd
      ? mode === "lesson"
        ? ["レッスン一覧へ", "Lesson list"]
        : ["ゲーム一覧へ", "Game list"]
      : ["次へ →", "Next →"];
  ui.nextBtn.innerHTML = `<span class="i18n-ja">${nextJa}</span><span class="i18n-en">${nextEn}</span>`;
  results.focus();
  shake();
  if (isNewStarBest) deps.onRenderSelector();
  spawnConfetti(stars === 3 ? 90 : 50);

  if (isNewStarBest) {
    toast(
      stars === 3 ? t("ui.toast.perfect") : t("ui.toast.starsupd"),
      `${deps.current.name}: ${stars}★`,
    );
  } else if (isBest) {
    toast(t("ui.toast.newrecord"), `${time.toFixed(2)}s`);
  }

  // If this clear completed every stage, transition to the all-clear screen.
  if (completedAllNow) {
    allclearTimeout = setStageTimeout(() => {
      allclearTimeout = null;
      if (!isOpen()) return;
      close("allclear");
      allclear.show(deps.stages);
      ui.allclearRestart.focus({ preventScroll: true });
    }, 2400);
  }
}

interface WireDeps {
  onRestart: () => void;
  onNext: () => void;
  showAllClear: () => void;
}

export function setupClearOverlay(deps: WireDeps): void {
  onLangChange(() => {
    if (!isOpen()) return;
    const record = ui.clearStats.querySelector(".new-record");
    if (record) record.textContent = newRecordLabel();
    renderNextStar();
    renderNextLesson();
    if (communityMode) results.renderCommunity(communityMode);
  });
  ui.clearOverlay.setAttribute("role", "dialog");
  ui.clearOverlay.setAttribute("aria-modal", "true");
  const title = ui.clearOverlay.querySelector<HTMLElement>(".card-title");
  if (title) {
    if (!title.id) title.id = "clear-overlay-title";
    ui.clearOverlay.setAttribute("aria-labelledby", title.id);
  }
  setDialogVisible(ui.clearOverlay, isOpen());
  results.setup();
  for (const eventName of ["focusin", "pointerdown", "click"] as const) {
    ui.clearOverlay.addEventListener(eventName, (event) => {
      if ((event.target as HTMLElement)?.closest("#clear-community")) cancelAllClearTransition();
    });
  }
  ui.restartBtn.addEventListener("click", () => {
    sfx.click();
    close("restart");
    deps.onRestart();
  });
  ui.nextBtn.addEventListener("click", () => {
    sfx.click();
    const showAllClear = nextShowsAllClear;
    close("next");
    if (showAllClear) {
      deps.showAllClear();
      ui.allclearRestart.focus({ preventScroll: true });
      return;
    }
    deps.onNext();
  });
}
